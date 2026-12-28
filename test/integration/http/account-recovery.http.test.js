import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { createTestApp, closeTestApp, clearTestDatabase } from "../setup/test-app.js";
import { signIn } from "../../helpers/actors.js";
import { getCsrfToken } from "../../helpers/csrf.js";
import { ensureRole } from "../../helpers/session.js";
import eventEmitter from "../../../src/events/event.emitter.js";
import User from "../../../src/models/user.model.js";

const NEW = "NovaLozinka1";

describe("registration, confirmation and lost passwords (HTTP)", () => {
  let app;
  const mails = [];
  const events = ["user:registered", "user:password_reset_requested"];
  const listeners = events.map((name) => [name, (payload) => mails.push({ name, ...payload })]);

  before(async () => {
    app = await createTestApp();
    for (const [name, fn] of listeners) eventEmitter.on(name, fn);
  });
  after(async () => {
    for (const [name, fn] of listeners) eventEmitter.off(name, fn);
    await closeTestApp();
  });
  afterEach(async () => {
    mails.length = 0;
    await clearTestDatabase();
  });

  const register = (overrides = {}) =>
    request(app).post("/api/v1/auth/register").send({ email: "novi@example.com", password: "Lozinka1234", passwordConfirm: "Lozinka1234", firstName: "Nova", lastName: "Osoba", ...overrides });
  const login = (password, email = "novi@example.com") => request(app).post("/api/v1/auth/login").send({ email, password });
  const lastToken = (field) => mails.findLast((m) => m[field])?.[field];

  async function registered() {
    await signIn(app, "admin"); // the very first account becomes the admin
    mails.length = 0;
    const res = await register();
    assert.ok([200, 201].includes(res.status), JSON.stringify(res.body));
    return lastToken("confirmToken");
  }

  it("lets a new customer in only after the emailed link, and only once", async () => {
    const token = await registered();
    assert.ok(token);
    assert.equal((await login("Lozinka1234")).status >= 400, true, "pre potvrde");

    const page = await request(app).get(`/verifikacija/${token}`);
    assert.ok([200, 302].includes(page.status));
    assert.equal((await login("Lozinka1234")).status, 200);

    assert.equal((await request(app).get(`/api/v1/auth/verify/${token}`)).status >= 400, true, "drugi put");
  });

  it("refuses an expired or invented confirmation link", async () => {
    const token = await registered();
    await User.updateOne({ email: "novi@example.com" }, { confirmTokenExpiration: new Date(Date.now() - 1000) });
    assert.equal((await request(app).get(`/api/v1/auth/verify/${token}`)).status >= 400, true);
    assert.equal((await request(app).get("/api/v1/auth/verify/izmisljen")).status >= 400, true);
    assert.equal((await User.findOne({ email: "novi@example.com" })).confirmed, false);
  });

  it("never lets a visitor choose their own role, status or confirmation", async () => {
    await signIn(app, "admin");
    const adminRole = await ensureRole("admin");
    await register({ role: String(adminRole._id), roleName: "admin", status: "active", confirmed: true });
    const user = await User.findOne({ email: "novi@example.com" }).populate("role");
    assert.equal(user.role.name, "user");
    assert.equal(user.status, "pending");
    assert.equal(user.confirmed, false);
  });

  it("answers the same for a known and an unknown address", async () => {
    await registered();
    const known = await request(app).post("/api/v1/auth/forgot-password").send({ email: "novi@example.com" });
    const unknown = await request(app).post("/api/v1/auth/forgot-password").send({ email: "nema@example.com" });
    assert.equal(known.status, unknown.status);
    assert.deepEqual(known.body, unknown.body);
    assert.equal(mails.filter((m) => m.name === "user:password_reset_requested").length, 1);
  });

  async function resetToken(roleName = "user") {
    const person = await signIn(app, roleName, { email: "novi@example.com" });
    await request(app).post("/api/v1/auth/forgot-password").send({ email: "novi@example.com" });
    return { person, token: lastToken("resetToken") };
  }

  it("changes the password through the emailed link, once, and signs out every old session", async () => {
    await signIn(app, "admin");
    const { person, token } = await resetToken();
    const oldApi = await person.api();
    await new Promise((resolve) => setTimeout(resolve, 1100)); // JWT time has a one-second resolution

    const visitor = request.agent(app);
    const { token: csrf, response } = await getCsrfToken(visitor, `/resetovanje-lozinke/${token}`);
    assert.equal(response.status, 200);
    const send = (body) => visitor.post(`/resetovanje-lozinke/${token}`).type("form").send({ CSRFToken: csrf, ...body });

    await send({ newPassword: "slaba", confirmPassword: "slaba" });
    await send({ newPassword: NEW, confirmPassword: "Drugacija1" });
    assert.equal((await login("Lozinka1234")).status, 200, "pogresan unos ne menja lozinku");

    await send({ newPassword: NEW, confirmPassword: NEW });
    assert.equal((await login(NEW)).status, 200);
    assert.equal((await login("Lozinka1234")).status, 401);
    assert.equal((await oldApi.get("/me")).status, 401, "stari API token");

    await send({ newPassword: "TrecaLozinka1", confirmPassword: "TrecaLozinka1" });
    assert.equal((await login("TrecaLozinka1")).status, 401, "isti link drugi put");
  });

  it("refuses an expired reset link", async () => {
    await signIn(app, "admin");
    const { token } = await resetToken();
    await User.updateOne({ email: "novi@example.com" }, { resetTokenExpiration: new Date(Date.now() - 1000) });
    const res = await request(app).put(`/api/v1/auth/reset-password/${token}`).send({ newPassword: NEW, confirmPassword: NEW });
    assert.ok(res.status >= 400);
    assert.equal((await login(NEW)).status, 401);
  });

  it("does not let a suspended customer back in through a password reset", async () => {
    await signIn(app, "admin");
    const { token } = await resetToken();
    await User.updateOne({ email: "novi@example.com" }, { status: "suspended" });
    await request(app).put(`/api/v1/auth/reset-password/${token}`).send({ newPassword: NEW, confirmPassword: NEW });
    assert.equal((await login(NEW)).status >= 400, true);
    assert.equal((await User.findOne({ email: "novi@example.com" })).status, "suspended");
  });

  it("asks for the current password before changing it in the account settings", async () => {
    await signIn(app, "admin");
    const person = await signIn(app, "user", { email: "novi@example.com" });
    await person.put("/nalog/podesavanja/lozinka", { oldPassword: "Pogresna123", newPassword: NEW, confirmPassword: NEW });
    assert.equal((await login(NEW)).status, 401);
    await person.put("/nalog/podesavanja/lozinka", { oldPassword: "Lozinka1234", newPassword: NEW, confirmPassword: NEW });
    assert.equal((await login(NEW)).status, 200);
  });

  it("closes the account only with the right password, and ends the session", async () => {
    await signIn(app, "admin");
    const person = await signIn(app, "user", { email: "novi@example.com" });
    await person.put("/nalog/podesavanja/deaktiviraj", { password: "Pogresna123" });
    assert.equal((await person.get("/nalog")).status, 200);

    const closed = await person.put("/nalog/podesavanja/deaktiviraj", { password: "Lozinka1234" });
    assert.equal(closed.status, 302);
    assert.match((await person.agent.get(closed.headers.location)).text, /Vaš nalog je deaktiviran/);
    assert.equal((await person.get("/nalog")).status, 302);
    assert.equal((await User.findOne({ email: "novi@example.com" })).status, "inactive");

    assert.equal((await login("Lozinka1234")).status, 200, "nova prijava ponovo otvara nalog");
    assert.equal((await User.findOne({ email: "novi@example.com" })).status, "active");
  });

  it("cuts off a suspended customer who is already signed in on the API", async () => {
    await signIn(app, "admin");
    const person = await signIn(app, "user", { email: "novi@example.com" });
    const api = await person.api();
    assert.equal((await api.get("/me")).status, 200);
    await User.updateOne({ email: "novi@example.com" }, { status: "suspended" });
    assert.equal((await api.get("/me")).status, 401);
  });
});
