import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import userService from "../../../src/services/user.service.js";
import employeeService from "../../../src/services/employee.service.js";
import partnerService from "../../../src/services/partner.service.js";
import twoFactorService from "../../../src/services/two-factor.service.js";
import auditLogService from "../../../src/services/audit-log.service.js";
import { hashPassword, signJwt, verifyJwt } from "../../../src/services/crypto.service.js";
import { login, verifyTwoFactor } from "../../../src/controllers/api/v1/auth.controller.js";

const ORIGINAL = process.env.ADMIN_2FA_REQUIRED;
let hash;

function dbUser(permissions) {
  return { _id: "u1", email: "admin@primer.rs", firstName: "A", lastName: "B", password: hash, status: "active", role: { _id: "r1", name: "admin", permissions } };
}
function mockData(t, permissions = ["access_admin_panel"]) {
  t.mock.method(userService, "findUserForLogin", async () => dbUser(permissions));
  t.mock.method(userService, "updateLastLogin", async () => {});
  t.mock.method(employeeService, "findEmployeeByUserId", async () => null);
  t.mock.method(partnerService, "findPartnerByUserId", async () => null);
  t.mock.method(auditLogService, "recordAuditLog", async () => {});
}
function call(handler, body) {
  return new Promise((resolve) => {
    const res = { json: (payload) => resolve({ payload }) };
    handler({ body, headers: {}, ip: "1.1.1.1" }, res, (error) => resolve({ error }));
  });
}

beforeEach(async () => {
  delete process.env.ADMIN_2FA_REQUIRED;
  hash = hash || (await hashPassword("x"));
});
afterEach(() => {
  if (ORIGINAL === undefined) delete process.env.ADMIN_2FA_REQUIRED;
  else process.env.ADMIN_2FA_REQUIRED = ORIGINAL;
});

describe("API: prijava admina sa dvostepenom proverom", () => {
  it("password alone returns a short-lived challenge and NO access token", async (t) => {
    mockData(t);
    t.mock.method(twoFactorService, "isEnabledForUser", async () => true);

    const { payload } = await call(login, { email: "admin@primer.rs", password: "x" });

    assert.equal(payload.data.twoFactorRequired, true);
    assert.equal(payload.data.token, undefined);
    const decoded = verifyJwt(payload.data.challengeToken);
    assert.equal(decoded.purpose, "2fa-challenge");
    assert.equal(decoded.permissions, undefined, "the challenge carries no permissions");
    assert.ok(decoded.exp - decoded.iat <= 300);
  });

  it("an admin without 2FA gets 403 and a pointer to the web enrollment, never a token", async (t) => {
    mockData(t);
    t.mock.method(twoFactorService, "isEnabledForUser", async () => false);
    const { error, payload } = await call(login, { email: "admin@primer.rs", password: "x" });
    assert.equal(payload, undefined);
    assert.equal(error.statusCode, 403);
    assert.match(error.message, /veb sajt/);
  });

  it("an ordinary user still gets the token directly", async (t) => {
    mockData(t, []);
    const { payload } = await call(login, { email: "x@y.rs", password: "x" });
    assert.ok(payload.data.token);
  });

  it("a valid challenge plus a correct code returns the real token", async (t) => {
    mockData(t);
    t.mock.method(twoFactorService, "verifyLoginCode", async () => ({ ok: true, method: "totp" }));
    const challengeToken = signJwt({ id: "u1", email: "admin@primer.rs", purpose: "2fa-challenge" }, { expiresIn: "5m" });

    const { payload } = await call(verifyTwoFactor, { challengeToken, code: "123456" });

    assert.ok(payload.data.token);
    assert.deepEqual(verifyJwt(payload.data.token).permissions, ["access_admin_panel"]);
  });

  it("a wrong code returns 401", async (t) => {
    mockData(t);
    t.mock.method(twoFactorService, "verifyLoginCode", async () => ({ ok: false }));
    const challengeToken = signJwt({ id: "u1", email: "admin@primer.rs", purpose: "2fa-challenge" }, { expiresIn: "5m" });
    const { error } = await call(verifyTwoFactor, { challengeToken, code: "000000" });
    assert.equal(error.statusCode, 401);
  });

  it("an ordinary access token cannot be used as a challenge", async (t) => {
    mockData(t);
    const verifyMock = t.mock.method(twoFactorService, "verifyLoginCode", async () => ({ ok: true }));
    const accessToken = signJwt({ id: "u1", email: "admin@primer.rs", permissions: ["access_admin_panel"] });
    const { error } = await call(verifyTwoFactor, { challengeToken: accessToken, code: "123456" });
    assert.equal(error.statusCode, 401);
    assert.equal(verifyMock.mock.calls.length, 0);
  });

  it("an expired or garbage challenge returns 401, a missing field returns 400", async (t) => {
    mockData(t);
    assert.equal((await call(verifyTwoFactor, { challengeToken: "nonsense", code: "123456" })).error.statusCode, 401);
    assert.equal((await call(verifyTwoFactor, { code: "123456" })).error.statusCode, 400);
  });
});
