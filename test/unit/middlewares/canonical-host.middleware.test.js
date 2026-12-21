import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { canonicalHostMiddleware, stripWwwHost } from "../../../src/middlewares/canonical-host.middleware.js";

function run({ hostname, host = hostname, method = "GET", originalUrl = "/blog/tag/x?limit=9", protocol = "https" }) {
  const req = { hostname, method, originalUrl, protocol, get: (h) => (h === "host" ? host : undefined) };
  const result = { redirected: null, nextCalled: false };
  const res = { redirect: (status, url) => { result.redirected = { status, url }; } };
  canonicalHostMiddleware(req, res, () => { result.nextCalled = true; });
  return result;
}

describe("canonical-host.middleware", () => {
  it("stripWwwHost skida samo vodeći www.", () => {
    assert.equal(stripWwwHost("www.beautymedica.rs"), "beautymedica.rs");
    assert.equal(stripWwwHost("WWW.beautymedica.rs"), "beautymedica.rs");
    assert.equal(stripWwwHost("beautymedica.rs"), null);
    assert.equal(stripWwwHost("shop.www.rs"), null);
    assert.equal(stripWwwHost(undefined), null);
  });

  it("www GET zahtev dobija 301 na isti put i query bez www", () => {
    const r = run({ hostname: "www.beautymedica.rs" });
    assert.equal(r.redirected.status, 301);
    assert.match(r.redirected.url, /^https?:\/\/beautymedica\.rs\/blog\/tag\/x\?limit=9$/);
    assert.equal(r.nextCalled, false);
  });

  it("zahtev na glavni domen prolazi dalje bez preusmerenja", () => {
    const r = run({ hostname: "beautymedica.rs" });
    assert.equal(r.redirected, null);
    assert.equal(r.nextCalled, true);
  });

  it("POST na www se ne preusmerava (301 bi pretvorio POST u GET)", () => {
    const r = run({ hostname: "www.beautymedica.rs", method: "POST" });
    assert.equal(r.redirected, null);
    assert.equal(r.nextCalled, true);
  });
});
