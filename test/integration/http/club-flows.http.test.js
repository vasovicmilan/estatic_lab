import "../setup/enable-club.js";
import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createTestApp, closeTestApp, clearTestDatabase } from "../setup/test-app.js";
import { signIn } from "../../helpers/actors.js";
import request from "supertest";
import { createCustomer, inDays } from "../../helpers/world.js";
import ClubAttendance from "../../../src/models/club-attendance.model.js";
import ClubCard from "../../../src/models/club-card.model.js";
import ClubEvent from "../../../src/models/club-event.model.js";
import ClubPayment from "../../../src/models/club-payment.model.js";
import ClubPlan from "../../../src/models/club-plan.model.js";
import ClubRegistration from "../../../src/models/club-registration.model.js";
import ClubSession from "../../../src/models/club-session.model.js";
import Role from "../../../src/models/role.model.js";
import User from "../../../src/models/user.model.js";

const localInput = (days, hour = 10) => `${inDays(days).toLocaleDateString("sv-SE")}T${String(hour).padStart(2, "0")}:00`;
const GUEST = { firstName: "Gost", lastName: "Gostic", email: "gost@example.com", phone: "0641234567", consent: "true" };
const PUBLIC = "/klub-zdrav-dorucak";

describe("club (HTTP)", () => {
  let app;
  let admin;

  before(async () => {
    app = await createTestApp();
  });
  after(async () => {
    await closeTestApp();
  });
  afterEach(async () => {
    await clearTestDatabase();
  });

  async function setUp() {
    admin = await signIn(app, "admin");
    await Role.create([
      { name: "club member", priority: 42, permissions: ["access_club"] },
      { name: "club trainer", priority: 45, permissions: ["access_club", "manage_club_schedule"] },
    ]);
  }
  const plan = (overrides = {}) => ClubPlan.create({ name: "Mesecna", price: 5000, visits: 2, validDays: 30, ...overrides });
  async function member(overrides = {}) {
    const user = await createCustomer(overrides);
    const card = await ClubCard.create({ user: user._id, number: `KL-${user._id}` });
    return { user, card };
  }
  const pay = (card, chosen, overrides = {}) =>
    ClubPayment.create({ card: card._id, plan: chosen._id, planName: chosen.name, visitsTotal: chosen.visits, amountPaid: chosen.price, expiresAt: inDays(30), recordedBy: admin.user._id, ...overrides });
  async function session({ event = {}, ...overrides } = {}) {
    const saved = await ClubEvent.create({ name: "Joga", slug: `joga-${Date.now()}-${Math.random()}`, durationMinutes: 60, capacity: 10, ...event });
    return ClubSession.create({ event: saved._id, startsAt: inDays(3), endsAt: inDays(3, 11), capacity: 10, ...overrides });
  }
  async function visitor() {
    const { getCsrfToken } = await import("../../helpers/csrf.js");
    const agent = request.agent(app);
    const { token } = await getCsrfToken(agent, "/kontakt");
    return { post: (path, body = {}) => agent.post(path).set("X-CSRF-Token", token).send(body).redirects(0), get: (path) => agent.get(path).redirects(0) };
  }
  const placesTaken = async (s) => (await ClubSession.findById(s._id)).registeredCount;

  describe("cards, payments and visits", () => {
    it("issues one card per person with the first payment, and makes them a member", async () => {
      await setUp();
      const [user, friend, chosen] = [await createCustomer(), await createCustomer(), await plan()];
      const form = { userId: String(user._id), referredById: String(friend._id), planId: String(chosen._id), amountPaid: "4500", method: "card" };

      await admin.post("/admin/klub/kartice", { ...form, referredById: String(user._id) });
      assert.equal(await ClubCard.countDocuments(), 0, "clan ne moze sam sebe da dovede");

      await admin.post("/admin/klub/kartice", form);
      await admin.post("/admin/klub/kartice", form);
      assert.equal(await ClubCard.countDocuments(), 1);
      const payment = await ClubPayment.findOne();
      assert.deepEqual([payment.amountPaid, payment.visitsTotal, payment.method], [4500, 2, "card"]);
      assert.equal((await User.findById(user._id).populate("role")).role.name, "club member");
    });

    it("takes visits off the payment that expires first, once per arrival, and stops at zero", async () => {
      await setUp();
      const { card } = await member();
      const chosen = await plan({ visits: 1 });
      const later = await pay(card, chosen, { expiresAt: inDays(60) });
      const sooner = await pay(card, chosen, { expiresAt: inDays(5) });
      const visit = () => admin.post(`/admin/klub/kartice/${card._id}/dolazak`);

      await Promise.all([visit(), visit()]);
      assert.equal(await ClubAttendance.countDocuments(), 1, "dupli klik je jedan dolazak");
      assert.equal((await ClubPayment.findById(sooner._id)).visitsUsed, 1);
      assert.equal((await ClubPayment.findById(later._id)).visitsUsed, 0);

      const backdate = () => ClubAttendance.collection.updateMany({}, { $set: { attendedAt: inDays(-1), createdAt: inDays(-1) } });
      await backdate();
      await visit();
      await backdate();
      await visit();
      assert.equal(await ClubAttendance.countDocuments(), 2, "treci dolazak nema iz cega da se skine");
    });

    it("returns the visit when it is voided, once", async () => {
      await setUp();
      const { card } = await member();
      const payment = await pay(card, await plan());
      await admin.post(`/admin/klub/kartice/${card._id}/dolazak`);
      const visit = await ClubAttendance.findOne();
      await admin.post(`/admin/klub/kartice/${card._id}/dolazak/${visit._id}/ponisti`);
      await admin.post(`/admin/klub/kartice/${card._id}/dolazak/${visit._id}/ponisti`);
      assert.equal((await ClubPayment.findById(payment._id)).visitsUsed, 0);
    });

    it("does not count a visit on a paused card or an expired payment", async () => {
      await setUp();
      const { card } = await member();
      const payment = await pay(card, await plan());
      await admin.post(`/admin/klub/kartice/${card._id}/status`, { status: "paused" });
      await admin.post(`/admin/klub/kartice/${card._id}/dolazak`);
      await admin.post(`/admin/klub/kartice/${card._id}/status`, { status: "active" });
      await ClubPayment.updateOne({ _id: payment._id }, { expiresAt: inDays(-1) });
      await admin.post(`/admin/klub/kartice/${card._id}/dolazak`);
      assert.equal(await ClubAttendance.countDocuments(), 0);
    });

    it("cancels a payment only while nothing has been used, and keeps a plan that has payments", async () => {
      await setUp();
      const { card } = await member();
      const chosen = await plan();
      const [used, unused] = [await pay(card, chosen, { visitsUsed: 1 }), await pay(card, chosen)];
      for (const p of [used, unused]) await admin.post(`/admin/klub/kartice/${card._id}/uplata/${p._id}/ponisti`);
      assert.equal((await ClubPayment.findById(used._id)).status, "active");
      assert.equal((await ClubPayment.findById(unused._id)).status, "cancelled");
      await admin.delete(`/admin/klub/planovi/${chosen._id}`);
      assert.equal(await ClubPlan.countDocuments(), 1);
    });

    it("saves a plan from the form and refuses a wrong one", async () => {
      await setUp();
      await admin.post("/admin/klub/planovi", { name: "Godisnja", price: "50000", visits: "100", validDays: "365", isActive: "true" });
      await admin.post("/admin/klub/planovi", { name: "", price: "-1", visits: "0" });
      assert.equal(await ClubPlan.countDocuments(), 1);
      const saved = await ClubPlan.findOne();
      await admin.post(`/admin/klub/planovi/${saved._id}`, { name: "Godisnja plus", price: "60000", visits: "120", isActive: "true" });
      assert.equal((await ClubPlan.findById(saved._id)).name, "Godisnja plus");
    });
  });

  describe("events and sign-ups", () => {
    it("creates an event with weekly sessions and publishes it", async () => {
      await setUp();
      await admin.post("/admin/klub/dogadjaji", { name: "Dorucak i setnja", type: "redovni", visibility: "public", durationMinutes: "90", capacity: "12", isActive: "true" });
      const event = await ClubEvent.findOne();
      assert.ok(event);
      await admin.post(`/admin/klub/dogadjaji/${event._id}/termini`, { startsAt: localInput(3), repeatWeeks: "3" });
      const sessions = await ClubSession.find().sort({ startsAt: 1 });
      assert.equal(sessions.length, 3);
      assert.equal(sessions[0].endsAt - sessions[0].startsAt, 90 * 60000);
      assert.equal(sessions[0].capacity, 12);
      assert.equal((await request(app).get(`${PUBLIC}/dogadjaji/${event.slug}`)).status, 200);
      assert.equal((await request(app).get(PUBLIC)).status, 200);

      await admin.post(`/admin/klub/dogadjaji/${event._id}/termini`, { startsAt: localInput(-3) });
      assert.equal(await ClubSession.countDocuments(), 3, "termin u proslosti");
    });

    it("signs a guest up once and lets them cancel only by confirming the emailed link", async () => {
      await setUp();
      const s = await session();
      const guest = await visitor();
      await guest.post(`${PUBLIC}/termini/${s._id}/prijava`, { ...GUEST, consent: "" });
      assert.equal(await ClubRegistration.countDocuments(), 0, "bez saglasnosti");
      await guest.post(`${PUBLIC}/termini/${s._id}/prijava`, GUEST);
      await guest.post(`${PUBLIC}/termini/${s._id}/prijava`, GUEST);
      assert.equal(await placesTaken(s), 1);

      const { cancelToken } = await ClubRegistration.findOne();
      assert.equal((await guest.get(`${PUBLIC}/odjava/${cancelToken}`)).status, 200);
      assert.equal(await placesTaken(s), 1, "samo otvaranje linka ne otkazuje");
      await guest.post(`${PUBLIC}/odjava/${cancelToken}`);
      await guest.post(`${PUBLIC}/odjava/${cancelToken}`);
      assert.equal(await placesTaken(s), 0);
    });

    it("never sells more places than there are, even when everyone clicks together", async () => {
      await setUp();
      const s = await session({ capacity: 2 });
      const guests = await Promise.all([1, 2, 3, 4, 5].map(visitor));
      await Promise.all(guests.map((g, i) => g.post(`${PUBLIC}/termini/${s._id}/prijava`, { ...GUEST, email: `gost${i}@example.com` })));
      assert.equal(await ClubRegistration.countDocuments(), 2);
      assert.equal(await placesTaken(s), 2);
    });

    it("opens a members-only event just to people with visits left", async () => {
      await setUp();
      const s = await session({ event: { visibility: "members" } });
      const guest = await visitor();
      await guest.post(`${PUBLIC}/termini/${s._id}/prijava`, GUEST);
      const person = await signIn(app, "user");
      const signUp = () => person.post(`${PUBLIC}/termini/${s._id}/prijava`);
      await signUp();
      const card = await ClubCard.create({ user: person.user._id, number: "KL-X" });
      await signUp();
      assert.equal(await ClubRegistration.countDocuments(), 0);
      await pay(card, await plan());
      await signUp();
      assert.equal(await ClubRegistration.countDocuments(), 1);

      const stranger = await signIn(app, "user", { email: "drugi@example.com" });
      const mine = await ClubRegistration.findOne();
      await stranger.post(`/nalog/klub/prijave/${mine._id}/otkazi`);
      assert.equal(await placesTaken(s), 1, "tudja prijava ostaje");
      assert.equal((await person.get("/nalog/klub")).status, 200);
      await person.post(`/nalog/klub/prijave/${mine._id}/otkazi`);
      assert.equal(await placesTaken(s), 0);
    });

    it("spends the member's visit on arrival and gives it back when the arrival is undone", async () => {
      await setUp();
      const { card } = await member();
      const payment = await pay(card, await plan());
      const s = await session();
      const base = `/admin/klub/termini/${s._id}`;
      await admin.post(`${base}/dodaj`, { cardId: String(card._id) });
      await admin.post(`${base}/dodaj`, { cardId: String(card._id) });
      const [registration, ...rest] = await ClubRegistration.find();
      assert.equal(rest.length, 0);
      const act = (action) => admin.post(`${base}/prijave/${registration._id}/${action}`);

      await act("nije-dosao");
      assert.equal((await ClubRegistration.findById(registration._id)).status, "no_show");
      await act("dosao");
      await act("dosao");
      assert.equal((await ClubPayment.findById(payment._id)).visitsUsed, 1);
      await act("otkazi");
      assert.equal((await ClubRegistration.findById(registration._id)).status, "attended", "evidentiran dolazak se ne otkazuje");
      await act("vrati");
      assert.equal((await ClubPayment.findById(payment._id)).visitsUsed, 0);
      assert.equal((await ClubRegistration.findById(registration._id)).status, "registered");
    });

    it("moves, cancels and deletes a session only as far as the sign-ups allow", async () => {
      await setUp();
      const { card } = await member();
      const s = await session();
      const base = `/admin/klub/termini/${s._id}`;
      await admin.post(`${base}/dodaj`, { cardId: String(card._id) });

      await admin.post(base, { startsAt: localInput(-1), capacity: "5" });
      assert.equal((await ClubSession.findById(s._id)).startsAt.getTime(), s.startsAt.getTime());
      await admin.post(base, { startsAt: localInput(6, 12), capacity: "5" });
      assert.equal((await ClubSession.findById(s._id)).startsAt.getTime(), inDays(6, 12).getTime());

      await admin.delete(base);
      assert.equal(await ClubSession.countDocuments(), 1, "ima prijavljenih");
      await admin.post(`${base}/otkazi`);
      assert.equal((await ClubSession.findById(s._id)).status, "cancelled");
      assert.equal((await ClubRegistration.findOne()).status, "cancelled");
      await admin.delete(base);
      assert.equal(await ClubSession.countDocuments(), 0);
    });
  });

  describe("trainer", () => {
    it("runs their own sessions, but not another trainer's", async () => {
      await setUp();
      const trainer = await signIn(app, "club trainer", { email: "trener@example.com" });
      const event = await ClubEvent.create({ name: "Joga", slug: "joga", durationMinutes: 60, capacity: 10 });
      await trainer.post("/nalog/klub/termini", { eventId: String(event._id), startsAt: localInput(3) });
      const own = await ClubSession.findOne();
      assert.deepEqual(own.hosts.map(String), [String(trainer.user._id)]);
      for (const path of ["", "/analitika", "/clanovi", "/clanovi/novi", "/termini", `/termini/${own._id}`]) {
        assert.equal((await trainer.get(`/nalog/klub${path}`)).status, 200, path);
      }

      const { card } = await member();
      const theirs = await session();
      await trainer.post(`/nalog/klub/termini/${theirs._id}/dodaj`, { cardId: String(card._id) });
      await trainer.post(`/nalog/klub/termini/${theirs._id}/obrisi`);
      assert.equal(await ClubSession.countDocuments(), 2);
      assert.equal(await placesTaken(theirs), 0);
      assert.notEqual((await trainer.get(`/nalog/klub/termini/${theirs._id}`)).status, 200);

      await trainer.post(`/nalog/klub/termini/${own._id}/obrisi`);
      assert.equal(await ClubSession.findById(own._id), null);
    });

    it("signs up a new member with a card and a payment", async () => {
      await setUp();
      const trainer = await signIn(app, "club trainer", { email: "trener@example.com" });
      const chosen = await plan();
      const form = { email: "novi@example.com", firstName: "Novi", lastName: "Clan", phone: "0641234567", planId: String(chosen._id) };
      await trainer.post("/nalog/klub/clanovi", { ...form, phone: "1" });
      assert.equal(await ClubCard.countDocuments(), 0);
      await trainer.post("/nalog/klub/clanovi", form);
      const card = await ClubCard.findOne();
      assert.equal(String(card.referredBy), String(trainer.user._id));
      assert.equal((await ClubPayment.findOne()).amountPaid, 5000);
      const renew = () => trainer.post(`/nalog/klub/clanovi/${card._id}/uplata`, { planId: String(chosen._id) });
      await renew();
      assert.equal(await ClubPayment.countDocuments(), 1, "ista uplata odmah posle prve je dupli klik");
      await ClubPayment.updateMany({}, { paidAt: inDays(-1) });
      await renew();
      assert.equal(await ClubPayment.countDocuments(), 2);
    });

    it("keeps ordinary members out of the trainer pages", async () => {
      await setUp();
      const person = await signIn(app, "club member", { email: "clan@example.com" });
      for (const path of ["/analitika", "/clanovi", "/termini"]) assert.equal((await person.get(`/nalog/klub${path}`)).status, 403, path);
    });
  });
});
