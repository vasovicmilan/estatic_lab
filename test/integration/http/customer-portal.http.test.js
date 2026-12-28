import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createTestApp, closeTestApp, clearTestDatabase } from "../setup/test-app.js";
import { signIn } from "../../helpers/actors.js";
import { createAppointment, createCustomer, createEmployee, createOrder, createPackage, createPackagePurchase, createProduct, createService, inDays } from "../../helpers/world.js";
import Appointment from "../../../src/models/appointment.model.js";
import Order from "../../../src/models/order.model.js";
import Product from "../../../src/models/product.model.js";
import User from "../../../src/models/user.model.js";

const ADDRESS = { label: "Kuca", city: "Novi Sad", postalCode: "21000", street: "Glavna", number: "1" };

describe("customer account (HTTP)", () => {
  let app;
  let me;
  let service;
  let product;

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
    await createCustomer(); // not the first account, so nobody below becomes the admin
    me = await signIn(app, "user");
    service = await createService();
    product = await createProduct({ stock: 8 });
  }
  async function belongingsOf(user) {
    const pkg = await createPackage(service);
    return {
      appointment: await createAppointment({ user, service, status: "confirmed" }),
      order: await createOrder(user, product, { quantity: 2 }),
      purchase: await createPackagePurchase({ user, pkg, service, admin: user }),
    };
  }

  it("shows every page with the customer's own data", async () => {
    await setUp();
    const { appointment, order, purchase } = await belongingsOf(me.user);
    for (const path of [
      "", "/termini", `/termini/detalji/${appointment._id}`, "/paketi", `/paketi/detalji/${purchase._id}`, "/porudzbine", `/porudzbine/detalji/${order._id}`,
      "/adrese", "/aktivnost", "/podesavanja", "/2fa",
    ]) {
      const res = await me.get(`/nalog${path}`);
      const allowed = path === "/2fa" ? [200, 302] : [200];
      assert.ok(allowed.includes(res.status), `${path} -> ${res.status}`);
    }
    assert.match((await me.get("/nalog/termini")).text, /Relaks Masaza/);
    assert.match((await me.get(`/nalog/porudzbine/detalji/${order._id}`)).text, /Krema Za Lice/);
  });

  it("neither shows nor changes anything that belongs to someone else, on the web or the API", async () => {
    await setUp();
    const other = await createCustomer({ firstName: "Tudja", lastName: "Osoba" });
    const { appointment, order, purchase } = await belongingsOf(other);
    const api = await me.api();

    for (const path of [`/termini/detalji/${appointment._id}`, `/porudzbine/detalji/${order._id}`, `/paketi/detalji/${purchase._id}`]) {
      const res = await me.get(`/nalog${path}`);
      assert.notEqual(res.status, 200, path);
      assert.doesNotMatch(res.text || "", /Tudja/);
    }
    for (const path of [`/me/appointments/${appointment._id}`, `/me/orders/${order._id}`]) {
      assert.ok([403, 404].includes((await api.get(path)).status), path);
    }

    await me.put(`/nalog/termini/${appointment._id}/otkazi`);
    await me.put(`/nalog/termini/${appointment._id}/pomeri`, { newStartTime: inDays(5).toISOString() });
    await me.put(`/nalog/porudzbine/${order._id}/otkazi`);
    assert.ok((await api.post(`/me/appointments/${appointment._id}/cancel`, {})).status >= 400);
    assert.ok((await api.post(`/me/appointments/${appointment._id}/reschedule`, { newStartTime: inDays(5).toISOString() })).status >= 400);
    assert.ok((await api.post(`/me/orders/${order._id}/cancel`, {})).status >= 400);

    const untouched = await Appointment.findById(appointment._id);
    assert.equal(untouched.status, "confirmed");
    assert.equal(untouched.startTime.getTime(), appointment.startTime.getTime());
    assert.equal((await Order.findById(order._id)).status, "pending");
    assert.equal((await Product.findById(product._id)).variations[0].stock, 8);
    assert.equal((await api.get("/me/orders")).body.data.length, 0);
    assert.equal((await api.get("/me/appointments")).body.data.length, 0);
  });

  it("cancels an order that is still waiting and returns the goods, but not one already being packed", async () => {
    await setUp();
    const waiting = await createOrder(me.user, product, { quantity: 2 });
    await me.put(`/nalog/porudzbine/${waiting._id}/otkazi`, { reason: "Predomislio sam se" });
    const cancelled = await Order.findById(waiting._id);
    assert.equal(cancelled.status, "cancelled");
    assert.equal(cancelled.cancelledBy, "user");
    assert.equal((await Product.findById(product._id)).variations[0].stock, 10);

    const packing = await createOrder(me.user, product, { status: "processing" });
    await me.put(`/nalog/porudzbine/${packing._id}/otkazi`);
    assert.equal((await Order.findById(packing._id)).status, "processing");
  });

  it("allows cancelling a booking in time, but not at the last moment", async () => {
    await setUp();
    const soon = new Date(Date.now() + 2 * 60 * 60 * 1000);
    const late = await createAppointment({ user: me.user, service, status: "confirmed", startTime: soon });
    const early = await createAppointment({ user: me.user, service, status: "confirmed" });

    await me.put(`/nalog/termini/${late._id}/otkazi`);
    await me.put(`/nalog/termini/${early._id}/otkazi`, { reason: "Put" });
    assert.equal((await Appointment.findById(late._id)).status, "confirmed");
    assert.equal((await Appointment.findById(early._id)).status, "cancelled");
  });

  it("moves a booking to a free time, and refuses a taken or past one", async () => {
    await setUp();
    const employee = await createEmployee({ services: [service._id] });
    const mine = await createAppointment({ user: me.user, service, employee, status: "confirmed", startTime: inDays(5) });
    const taken = inDays(6);
    await createAppointment({ user: await createCustomer(), service, employee, status: "confirmed", startTime: taken });
    const move = (time) => me.put(`/nalog/termini/${mine._id}/pomeri`, { newStartTime: time.toISOString() });

    await move(taken);
    await move(new Date(Date.now() - 86400000));
    assert.equal((await Appointment.findById(mine._id)).startTime.getTime(), inDays(5).getTime());
    await move(inDays(7));
    assert.equal((await Appointment.findById(mine._id)).startTime.getTime(), inDays(7).getTime());
  });

  it("keeps the address book: add, change the default, remove, refuse an incomplete one", async () => {
    await setUp();
    const addresses = async () => (await User.findById(me.user._id)).addresses;

    await me.post("/nalog/adrese", { ...ADDRESS, city: "" });
    assert.equal((await addresses()).length, 0);

    await me.post("/nalog/adrese", { ...ADDRESS, isDefault: "true" });
    await me.post("/nalog/adrese", { ...ADDRESS, label: "Posao", number: "9" });
    let saved = await addresses();
    assert.equal(saved.length, 2);
    assert.ok(!saved[0].street.includes("Glavna"), "ulica mora biti sifrovana u bazi");
    assert.match((await me.get("/nalog/adrese")).text, /Glavna/);

    await me.put(`/nalog/adrese/${saved[1]._id}/podrazumevana`);
    saved = await addresses();
    assert.deepEqual(saved.map((a) => a.isDefault), [false, true]);

    await me.delete(`/nalog/adrese/${saved[0]._id}/ukloni`);
    assert.deepEqual((await addresses()).map((a) => a.label), ["Posao"]);
  });

  it("offers the same through the API, including the profile and the password", async () => {
    await setUp();
    const api = await me.api();
    const { appointment, order } = await belongingsOf(me.user);

    assert.equal((await api.put("/me", { firstName: "Novo", lastName: "Ime" })).status, 200);
    assert.equal((await User.findById(me.user._id)).firstName, "Novo");
    assert.equal((await api.put("/me", { firstName: "x" })).status, 400);
    await api.put("/me", { firstName: "Novo", role: "admin", status: "suspended", email: "drugi@example.com" });
    const profile = await User.findById(me.user._id);
    assert.deepEqual([profile.status, String(profile.role), profile.email], ["active", String((await User.findById(me.user._id)).role), "user@example.com"]);

    assert.equal((await api.get(`/me/orders/${order._id}`)).status, 200);
    assert.equal((await api.get(`/me/appointments/${appointment._id}`)).status, 200);
    assert.equal((await api.get("/me/activity")).status, 200);
    assert.equal((await api.post(`/me/orders/${order._id}/cancel`, {})).status, 200);
    assert.equal((await api.post(`/me/appointments/${appointment._id}/cancel`, {})).status, 200);

    const added = await api.post("/me/addresses", ADDRESS);
    assert.ok([200, 201].includes(added.status));
    const [address] = (await User.findById(me.user._id)).addresses;
    assert.equal((await api.put(`/me/addresses/${address._id}/default`, {})).status, 200);
    assert.equal((await api.delete(`/me/addresses/${address._id}`)).status, 200);

    assert.equal((await api.put("/me/set-password", { newPassword: "NovaLozinka1", confirmPassword: "NovaLozinka1" })).status >= 400, true, "nalog vec ima lozinku");
    assert.ok((await api.put("/me/password", { oldPassword: "Pogresna1", newPassword: "NovaLozinka1", confirmPassword: "NovaLozinka1" })).status >= 400);
    assert.equal((await api.put("/me/password", { oldPassword: "Lozinka1234", newPassword: "NovaLozinka1", confirmPassword: "NovaLozinka1" })).status, 200);
  });

  it("closes the account through the API and stops the token at once", async () => {
    await setUp();
    const api = await me.api();
    assert.ok((await api.delete("/me", { password: "Pogresna1" })).status >= 400);
    assert.equal((await api.delete("/me", { password: "Lozinka1234" })).status, 200);
    assert.equal((await api.get("/me")).status, 401);
  });
});
