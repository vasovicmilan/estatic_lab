import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { adminMiddleware } from "../../../src/middlewares/admin.middleware.js";

const ORIGINAL = process.env.ADMIN_2FA_REQUIRED;
afterEach(() => {
  if (ORIGINAL === undefined) delete process.env.ADMIN_2FA_REQUIRED;
  else process.env.ADMIN_2FA_REQUIRED = ORIGINAL;
});

function buildReq({ session, user, method = "GET", url = "/admin/korisnici" } = {}) {
  return { session, user, method, originalUrl: url, headers: {}, flash() {} };
}
function buildRes() {
  const res = { redirectedTo: null };
  res.redirect = (url) => { res.redirectedTo = url; };
  return res;
}
const adminUser = () => ({ id: "u1", email: "a@b.rs", firstName: "A", roleName: "admin", permissions: ["access_admin_panel"] });

describe("adminMiddleware - dvostepena provera", () => {
  it("sends a web admin session that has not passed the second step to /prijava/2fa", async () => {
    delete process.env.ADMIN_2FA_REQUIRED;
    const user = adminUser();
    const session = { isLoggedIn: true, user, save: (cb) => cb() };
    const req = buildReq({ session, user });
    const res = buildRes();
    let nextCalled = false;

    adminMiddleware(req, res, () => { nextCalled = true; });
    await new Promise((r) => setTimeout(r, 5));

    assert.equal(nextCalled, false);
    assert.equal(res.redirectedTo, "/prijava/2fa");
    assert.equal(session.twoFactorPending.redirectTo, "/admin/korisnici");
    assert.equal(session.twoFactorPending.method, "session");
  });

  it("a POST never becomes the return address (it would 404 as a GET)", async () => {
    delete process.env.ADMIN_2FA_REQUIRED;
    const user = adminUser();
    const session = { isLoggedIn: true, user, save: (cb) => cb() };
    adminMiddleware(buildReq({ session, user, method: "POST", url: "/admin/korisnici/1/status" }), buildRes(), () => {});
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(session.twoFactorPending.redirectTo, "/admin");
  });

  it("lets the session through once twoFactorVerified is set", () => {
    delete process.env.ADMIN_2FA_REQUIRED;
    const user = adminUser();
    const session = { isLoggedIn: true, user, twoFactorVerified: true };
    let nextArg = "unset";
    adminMiddleware(buildReq({ session, user }), buildRes(), (arg) => { nextArg = arg; });
    assert.equal(nextArg, undefined);
  });

  it("does not gate a Bearer-token request (the token itself was only issued after the second step)", () => {
    delete process.env.ADMIN_2FA_REQUIRED;
    const user = adminUser();
    let nextArg = "unset";
    adminMiddleware(buildReq({ session: undefined, user: { ...user, via: "jwt" } }), buildRes(), (arg) => { nextArg = arg; });
    assert.equal(nextArg, undefined);
  });

  it("is skipped completely with ADMIN_2FA_REQUIRED=false", () => {
    process.env.ADMIN_2FA_REQUIRED = "false";
    const user = adminUser();
    const session = { isLoggedIn: true, user };
    let nextArg = "unset";
    adminMiddleware(buildReq({ session, user }), buildRes(), (arg) => { nextArg = arg; });
    assert.equal(nextArg, undefined);
  });
});
