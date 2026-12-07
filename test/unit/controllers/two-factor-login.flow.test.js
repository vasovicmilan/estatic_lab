import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import session from "express-session";
import request from "supertest";
import userService from "../../../src/services/user.service.js";
import employeeService from "../../../src/services/employee.service.js";
import partnerService from "../../../src/services/partner.service.js";
import { hashPassword } from "../../../src/services/crypto.service.js";
import twoFactorService from "../../../src/services/two-factor.service.js";
import auditLogService from "../../../src/services/audit-log.service.js";
import * as AuthController from "../../../src/controllers/web/auth/auth.controller.js";
import * as TwoFactorController from "../../../src/controllers/web/auth/two-factor.controller.js";
import { adminMiddleware } from "../../../src/middlewares/admin.middleware.js";

// Tok prijave admina kroz prave kontrolere i pravu sesiju (MemoryStore); servisi su zamenjeni, a
// res.render vraća JSON sa nazivom šablona i podacima, pa se proverava šta bi korisnik video.

const ORIGINAL = process.env.ADMIN_2FA_REQUIRED;
const adminUser = { id: "u-admin", email: "admin@primer.rs", firstName: "Mila", lastName: "A", roleId: "r1", roleName: "admin", permissions: ["access_admin_panel"], isEmployee: false, isPartner: false, token: "t" };
let PASSWORD_HASH;
const plainUser = { ...adminUser, id: "u-plain", roleName: "user", permissions: [] };

function buildApp() {
  const app = express();
  app.use(express.urlencoded({ extended: true }));
  app.use(session({ secret: "test-secret-test-secret-test-secret", resave: false, saveUninitialized: true }));
  app.use((req, res, next) => {
    req.flash = () => {};
    res.locals.csrfToken = "csrf";
    res.render = (view, locals) => res.status(res.statusCode).json({ view, data: locals.data });
    next();
  });
  app.post("/prijava", AuthController.login);
  app.get("/prijava/2fa", TwoFactorController.challengeForm);
  app.post("/prijava/2fa", TwoFactorController.challengeSubmit);
  app.get("/nalog/2fa/kodovi", TwoFactorController.recoveryCodesPage);
  app.get("/whoami", (req, res) => res.json({ isLoggedIn: !!req.session.isLoggedIn, verified: !!req.session.twoFactorVerified, email: req.session.user?.email || null }));
  app.get("/admin/x", (req, res, next) => { req.user = req.session.isLoggedIn ? req.session.user : undefined; next(); }, adminMiddleware, (req, res) => res.send("admin ok"));
  return app;
}

function stubs(t, { user = adminUser, enrolled = true, verify = { ok: true, method: "totp" }, codes = ["aaaaa-bbbbb"] } = {}) {
  // prava authService.login(), samo su podaci iza nje zamenjeni
  t.mock.method(userService, "findUserForLogin", async () => ({
    _id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    password: PASSWORD_HASH,
    status: "active",
    role: { _id: user.roleId, name: user.roleName, permissions: user.permissions },
  }));
  t.mock.method(userService, "updateLastLogin", async () => {});
  t.mock.method(employeeService, "findEmployeeByUserId", async () => null);
  t.mock.method(partnerService, "findPartnerByUserId", async () => null);
  t.mock.method(auditLogService, "recordAuditLog", async () => {});
  t.mock.method(twoFactorService, "isEnabledForUser", async () => enrolled);
  t.mock.method(twoFactorService, "startEnrollment", async () => ({ secret: "SECRET", qrSvg: "<svg/>" }));
  t.mock.method(twoFactorService, "startEnrollmentFor", async (email, secret) => ({ secret, qrSvg: "<svg/>" }));
  const verifyMock = t.mock.method(twoFactorService, "verifyLoginCode", async () => verify);
  const confirmMock = t.mock.method(twoFactorService, "confirmEnrollment", async (id, secret, code) => (code === "123456" ? codes : null));
  return { verifyMock, confirmMock };
}

beforeEach(async () => {
  delete process.env.ADMIN_2FA_REQUIRED;
  PASSWORD_HASH = PASSWORD_HASH || (await hashPassword("x"));
});
afterEach(() => {
  if (ORIGINAL === undefined) delete process.env.ADMIN_2FA_REQUIRED;
  else process.env.ADMIN_2FA_REQUIRED = ORIGINAL;
});

describe("prijava admina sa dvostepenom proverom", () => {
  it("password alone does NOT log an admin in: the session stays anonymous until the code is accepted", async (t) => {
    stubs(t);
    const agent = request.agent(buildApp());

    const login = await agent.post("/prijava").type("form").send({ email: "admin@primer.rs", password: "x" });
    assert.equal(login.status, 302);
    assert.equal(login.headers.location, "/prijava/2fa");

    const who = await agent.get("/whoami");
    assert.equal(who.body.isLoggedIn, false);
    assert.match((await agent.get("/admin/x")).headers.location, /^\/prijava\?redirect=/, "admin pages stay closed to a half-authenticated session");
  });

  it("a correct code completes the login and marks the session as verified", async (t) => {
    stubs(t);
    const agent = request.agent(buildApp());
    await agent.post("/prijava").type("form").send({ email: "admin@primer.rs", password: "x" });

    const form = await agent.get("/prijava/2fa");
    assert.equal(form.body.view, "auth/two-factor");
    assert.equal(form.body.data.mode, "verify");

    const submit = await agent.post("/prijava/2fa").type("form").send({ code: "123456" });
    assert.equal(submit.status, 302);

    const who = await agent.get("/whoami");
    assert.deepEqual(who.body, { isLoggedIn: true, verified: true, email: "admin@primer.rs" });
    assert.equal((await agent.get("/admin/x")).text, "admin ok");
  });

  it("a wrong code shows the form again with an error and keeps the session anonymous", async (t) => {
    stubs(t, { verify: { ok: false } });
    const agent = request.agent(buildApp());
    await agent.post("/prijava").type("form").send({ email: "admin@primer.rs", password: "x" });

    const submit = await agent.post("/prijava/2fa").type("form").send({ code: "000000" });
    assert.equal(submit.status, 400);
    assert.equal(submit.body.view, "auth/two-factor");
    assert.match(submit.body.data.error, /nije ispravan/);
    assert.equal((await agent.get("/whoami")).body.isLoggedIn, false);
  });

  it("5 wrong codes cancel the challenge: the password has to be entered again", async (t) => {
    stubs(t, { verify: { ok: false } });
    const agent = request.agent(buildApp());
    await agent.post("/prijava").type("form").send({ email: "admin@primer.rs", password: "x" });

    let last;
    for (let i = 0; i < 5; i += 1) last = await agent.post("/prijava/2fa").type("form").send({ code: "000000" });
    assert.equal(last.status, 302);
    assert.equal(last.headers.location, "/prijava");
    assert.equal((await agent.get("/prijava/2fa")).headers.location, "/prijava");
  });

  it("the second-step page is not reachable without a password step first", async (t) => {
    stubs(t);
    const agent = request.agent(buildApp());
    assert.equal((await agent.get("/prijava/2fa")).headers.location, "/prijava");
    assert.equal((await agent.post("/prijava/2fa").type("form").send({ code: "123456" })).headers.location, "/prijava");
  });

  it("an account with no 2FA yet is shown the enrollment page, and only a valid first code logs it in and shows recovery codes once", async (t) => {
    const { confirmMock } = stubs(t, { enrolled: false });
    const agent = request.agent(buildApp());
    await agent.post("/prijava").type("form").send({ email: "admin@primer.rs", password: "x" });

    const form = await agent.get("/prijava/2fa");
    assert.equal(form.body.data.mode, "enroll");
    assert.equal(form.body.data.enrollment.secret, "SECRET");
    const again = await agent.get("/prijava/2fa");
    assert.equal(again.body.data.enrollment.secret, "SECRET", "refreshing the page must not change the secret");

    const bad = await agent.post("/prijava/2fa").type("form").send({ code: "000000" });
    assert.equal(bad.status, 400);
    assert.equal((await agent.get("/whoami")).body.isLoggedIn, false);

    const good = await agent.post("/prijava/2fa").type("form").send({ code: "123456" });
    assert.equal(good.headers.location, "/nalog/2fa/kodovi");
    assert.equal(confirmMock.mock.calls.at(-1).arguments[1], "SECRET");
    assert.equal((await agent.get("/whoami")).body.isLoggedIn, true);

    const codes = await agent.get("/nalog/2fa/kodovi");
    assert.equal(codes.body.view, "auth/two-factor-codes");
    assert.deepEqual(codes.body.data.codes, ["aaaaa-bbbbb"]);
    assert.equal((await agent.get("/nalog/2fa/kodovi")).headers.location, "/nalog/2fa", "codes are shown only once");
  });

  it("ordinary users are logged in straight away, without any second step", async (t) => {
    stubs(t, { user: plainUser });
    const agent = request.agent(buildApp());
    const login = await agent.post("/prijava").type("form").send({ email: "x@y.rs", password: "x" });
    assert.equal(login.headers.location, "/");
    assert.equal((await agent.get("/whoami")).body.isLoggedIn, true);
  });

  it("with ADMIN_2FA_REQUIRED=false an admin logs in with the password alone", async (t) => {
    process.env.ADMIN_2FA_REQUIRED = "false";
    stubs(t);
    const agent = request.agent(buildApp());
    const login = await agent.post("/prijava").type("form").send({ email: "admin@primer.rs", password: "x" });
    assert.equal(login.headers.location, "/");
    assert.equal((await agent.get("/whoami")).body.isLoggedIn, true);
  });

  it("an already logged-in session that is not verified is sent to the second step by the admin gate", async (t) => {
    process.env.ADMIN_2FA_REQUIRED = "false";
    stubs(t);
    const agent = request.agent(buildApp());
    await agent.post("/prijava").type("form").send({ email: "admin@primer.rs", password: "x" });
    delete process.env.ADMIN_2FA_REQUIRED; // pravilo se uključuje posle prijave (npr. deploy)

    const gate = await agent.get("/admin/x");
    assert.equal(gate.headers.location, "/prijava/2fa");

    const submit = await agent.post("/prijava/2fa").type("form").send({ code: "123456" });
    assert.equal(submit.headers.location, "/admin/x", "returns to the page that was requested");
    assert.equal((await agent.get("/admin/x")).text, "admin ok");
  });
});
