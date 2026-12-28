import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { createTestApp, closeTestApp, clearTestDatabase } from "../setup/test-app.js";
import { signIn, waitFor } from "../../helpers/actors.js";
import { createAppointment, createCustomer, createEmployee, createPartner, createService, inDays } from "../../helpers/world.js";
import "../../../src/events/listeners/commission.listener.js";
import Appointment from "../../../src/models/appointment.model.js";
import CommissionEntry from "../../../src/models/commission-entry.model.js";
import EmployeeCard from "../../../src/models/employee-card.model.js";
import EmployeeTimeOff from "../../../src/models/employee-time-off.model.js";
import PayoutRequest from "../../../src/models/payout-request.model.js";

const dayString = (days) => inDays(days).toLocaleDateString("sv-SE");

describe("employee and partner portals (HTTP)", () => {
  let app;
  let me;
  let employee;
  let customer;
  let service;

  before(async () => {
    app = await createTestApp();
  });
  after(async () => {
    await closeTestApp();
  });
  afterEach(async () => {
    await clearTestDatabase();
  });

  async function asEmployee(overrides = {}) {
    customer = await createCustomer();
    service = await createService();
    me = await signIn(app, "employee", { beforeLogin: async (user) => (employee = await createEmployee({ user, services: [service._id], ...overrides })) });
  }
  const booking = (overrides = {}) => createAppointment({ user: customer, service, employee, ...overrides });
  const act = (appointment, action, body) => me.put(`/moj-nalog/termini/${appointment._id}/${action}`, body);
  const statusOf = async (appointment) => (await Appointment.findById(appointment._id)).status;

  it("opens every page of the employee portal", async () => {
    await asEmployee();
    const appointment = await booking();
    for (const path of ["", "/termini", `/termini/detalji/${appointment._id}`, "/nedostupnost", "/analitika", "/analitika/zarada", "/provizije", "/isplate", "/profil", "/vizitka"]) {
      const res = await me.get(`/moj-nalog${path}`);
      assert.equal(res.status, 200, path);
    }
  });

  it("walks an appointment through confirm and complete, and the commission follows", async () => {
    await asEmployee();
    const appointment = await booking();
    await act(appointment, "zavrsi");
    assert.equal(await statusOf(appointment), "pending", "nepotvrdjen termin ne moze da se zavrsi");

    await act(appointment, "potvrdi");
    assert.equal(await statusOf(appointment), "confirmed");
    await act(appointment, "zavrsi");
    assert.equal(await statusOf(appointment), "completed");

    const entry = await waitFor(() => CommissionEntry.findOne(), "provizija zaposlenog");
    assert.equal(entry.amount, 600);
    await act(appointment, "odbij");
    assert.equal(await statusOf(appointment), "completed");
  });

  it("records the reason for a refusal and the note for a no-show", async () => {
    await asEmployee();
    const refused = await booking();
    await act(refused, "odbij", { reason: "Bolovanje" });
    assert.deepEqual([(await Appointment.findById(refused._id)).status, (await Appointment.findById(refused._id)).rejectionReason], ["rejected", "Bolovanje"]);

    const missed = await booking({ status: "confirmed", startTime: inDays(-1) });
    await act(missed, "nije-se-pojavio", { note: "Nije se javio" });
    assert.deepEqual([(await Appointment.findById(missed._id)).status, (await Appointment.findById(missed._id)).noShowNote], ["no_show", "Nije se javio"]);
    assert.equal(await CommissionEntry.countDocuments(), 0);
  });

  it("does not let an employee see or change a colleague's appointment, on the web or the API", async () => {
    await asEmployee();
    const colleague = await createEmployee({ services: [service._id] });
    const theirs = await createAppointment({ user: customer, service, employee: colleague });
    const api = await me.api();

    assert.notEqual((await me.get(`/moj-nalog/termini/detalji/${theirs._id}`)).status, 200);
    assert.ok([403, 404].includes((await api.get(`/employee/appointments/${theirs._id}`)).status));
    for (const [web, rest] of [["potvrdi", "confirm"], ["odbij", "reject"], ["zavrsi", "complete"], ["nije-se-pojavio", "no-show"]]) {
      await act(theirs, web);
      assert.ok((await api.post(`/employee/appointments/${theirs._id}/${rest}`, {})).status >= 400, rest);
    }
    await act(theirs, "pomeri", { newStartTime: inDays(9).toISOString() });
    const saved = await Appointment.findById(theirs._id);
    assert.equal(saved.status, "pending");
    assert.equal(saved.startTime.getTime(), theirs.startTime.getTime());
  });

  it("lets the employee book time off, and remove only their own", async () => {
    await asEmployee();
    await me.post("/moj-nalog/nedostupnost", { dateFrom: dayString(4), dateTo: dayString(5), reason: "godisnji" });
    await me.post("/moj-nalog/nedostupnost", { dateFrom: "nije-datum" });
    await me.post("/moj-nalog/nedostupnost", { dateFrom: dayString(8), dateTo: dayString(7) });
    const saved = await EmployeeTimeOff.find();
    assert.equal(saved.length, 1);
    assert.equal(String(saved[0].employee), String(employee._id));

    const colleague = await createEmployee();
    const theirs = await EmployeeTimeOff.create({ employee: colleague._id, startTime: inDays(4), endTime: inDays(5) });
    await me.post(`/moj-nalog/nedostupnost/${theirs._id}/ukloni`);
    assert.equal(await EmployeeTimeOff.countDocuments(), 2, "tudje odsustvo ostaje");
    await me.post(`/moj-nalog/nedostupnost/${saved[0]._id}/ukloni`);
    assert.equal(await EmployeeTimeOff.countDocuments(), 1);
  });

  it("cannot file time off in a colleague's name", async () => {
    await asEmployee();
    const colleague = await createEmployee();
    await me.post("/moj-nalog/nedostupnost", { employeeId: String(colleague._id), dateFrom: dayString(4) });
    assert.equal(await EmployeeTimeOff.countDocuments({ employee: colleague._id }), 0);
  });

  it("takes payout requests up to the balance, on the web and the API", async () => {
    await asEmployee();
    await CommissionEntry.create({ earnerType: "employee", employee: employee._id, sourceType: "appointment", baseValue: 5000, rate: 20, amount: 1000, status: "earned" });
    await CommissionEntry.create({ earnerType: "employee", employee: employee._id, sourceType: "order", baseValue: 5000, rate: 20, amount: 1000, status: "pending" });
    const api = await me.api();

    await me.post("/moj-nalog/isplata", { amount: "1001" });
    await me.post("/moj-nalog/isplata", { amount: "0" });
    assert.equal(await PayoutRequest.countDocuments(), 0, "nezaradjena provizija nije raspoloziva");
    await me.post("/moj-nalog/isplata", { amount: "700" });
    assert.equal(await PayoutRequest.countDocuments({ status: "requested" }), 1);
    assert.ok((await api.post("/employee/payouts", { amount: 301 })).status >= 400);
    assert.ok([200, 201].includes((await api.post("/employee/payouts", { amount: 300 })).status));
    assert.equal((await api.get("/employee/payouts")).body.data.length, 2);
    for (const path of ["dashboard", "analytics", "appointments", "profile", "commissions"]) assert.equal((await api.get(`/employee/${path}`)).status, 200, path);
  });

  it("publishes a business card with only what the employee chose to show", async () => {
    await asEmployee();
    const form = { displayName: "Ana A.", title: "Terapeut", bio: "Kratka bio", instagram: "ana", isPublic: "true", showBio: "true" };
    const res = await me.post("/moj-nalog/vizitka", form);
    assert.equal(res.status, 302, res.text?.slice(0, 200));
    const card = await EmployeeCard.findOne();
    assert.equal(card.displayName, "Ana A.");

    const guest = await request(app).get(`/vizitka/${card.slug}`);
    assert.equal(guest.status, card.isPublic ? 200 : 404);
    assert.doesNotMatch(guest.text, /employee@example\.com/);

    await EmployeeCard.updateOne({ _id: card._id }, { isPublic: true });
    assert.equal((await request(app).get(`/vizitka/${card.slug}`)).status, 200);
    assert.match((await request(app).get(`/vizitka/${card.slug}/kontakt.vcf`)).headers["content-type"], /vcard/);
    await EmployeeCard.updateOne({ _id: card._id }, { adminDisabled: true });
    assert.equal((await request(app).get(`/vizitka/${card.slug}`)).status, 404, "admin je iskljucio vizitku");

    await EmployeeCard.updateOne({ _id: card._id }, { adminDisabled: false });
    await me.post("/moj-nalog/vizitka/novi-link");
    assert.equal((await request(app).get(`/vizitka/${card.slug}`)).status, 200, "bez potvrde link ostaje");
    await me.post("/moj-nalog/vizitka/novi-link", { confirmRegenerate: "true" });
    assert.equal((await request(app).get(`/vizitka/${card.slug}`)).status, 404, "stari link");
    for (const format of ["svg", "png"]) assert.equal((await me.get(`/moj-nalog/vizitka/qr/${format}`)).status, 200, format);
  });

  it("gives a partner their own numbers and payout requests only", async () => {
    await createCustomer();
    let partner;
    me = await signIn(app, "partner", { beforeLogin: async (user) => (partner = await createPartner({ user })) });
    const rival = await createPartner();
    await CommissionEntry.create([
      { earnerType: "partner", partner: partner._id, sourceType: "order", baseValue: 5000, rate: 10, amount: 500, status: "earned" },
      { earnerType: "partner", partner: rival._id, sourceType: "order", baseValue: 90000, rate: 10, amount: 9000, status: "earned" },
    ]);
    for (const path of ["", "/analitika", "/provizije", "/isplate", "/katalog"]) assert.equal((await me.get(`/moj-partner-nalog${path}`)).status, 200, path);

    const api = await me.api();
    for (const path of ["dashboard", "analytics", "commissions", "payouts", "catalog"]) {
      const res = await api.get(`/partner/${path}`);
      assert.equal(res.status, 200, path);
      assert.doesNotMatch(JSON.stringify(res.body), /9000|9\.000/, path);
    }
    await me.post("/moj-partner-nalog/isplata", { amount: "501" });
    await me.post("/moj-partner-nalog/isplata", { amount: "500" });
    assert.deepEqual((await PayoutRequest.find()).map((p) => [String(p.partner), p.amount]), [[String(partner._id), 500]]);
    assert.ok((await api.post("/partner/payouts", { amount: 1 })).status >= 400);
  });
});
