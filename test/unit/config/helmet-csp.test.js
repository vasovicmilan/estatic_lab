import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { setupHelmet } from "../../../src/config/helmet.config.js";

// Hvata middleware-e koje setupHelmet registruje i pušta zahtev kroz onaj koji postavlja CSP.
function cspHeaderFor(url = "/") {
  const middlewares = [];
  setupHelmet({ use: (fn) => middlewares.push(fn) });
  const headers = {};
  const res = { setHeader: (k, v) => { headers[k] = v; } };
  const req = { originalUrl: url, hostname: "beautymedica.rs", secure: true, headers: {} };
  // prvi je helmet(), drugi gradi CSP (preskače /api), treći je HSTS
  middlewares[1](req, res, () => {});
  return headers["Content-Security-Policy"];
}

describe("CSP (helmet.config.js)", () => {
  let saved;
  beforeEach(() => { saved = process.env.CSP_ALLOW_INLINE_SCRIPTS; delete process.env.CSP_ALLOW_INLINE_SCRIPTS; });
  afterEach(() => {
    if (saved === undefined) delete process.env.CSP_ALLOW_INLINE_SCRIPTS;
    else process.env.CSP_ALLOW_INLINE_SCRIPTS = saved;
  });

  it("script-src po podrazumevanoj vrednosti nema 'unsafe-inline'", () => {
    const csp = cspHeaderFor();
    const scriptSrc = csp.split(";").map((s) => s.trim()).find((s) => s.startsWith("script-src "));
    assert.ok(scriptSrc, "script-src postoji");
    assert.ok(!scriptSrc.includes("'unsafe-inline'"), scriptSrc);
    assert.ok(scriptSrc.includes("'self'"));
  });

  it("CSP_ALLOW_INLINE_SCRIPTS=true vraća 'unsafe-inline' (prekidač za hitan povratak)", () => {
    process.env.CSP_ALLOW_INLINE_SCRIPTS = "true";
    const scriptSrc = cspHeaderFor().split(";").map((s) => s.trim()).find((s) => s.startsWith("script-src "));
    assert.ok(scriptSrc.includes("'unsafe-inline'"));
  });

  it("object-src none, frame-ancestors i form-action ostaju ograničeni", () => {
    const csp = cspHeaderFor();
    assert.match(csp, /object-src 'none'/);
    assert.match(csp, /frame-ancestors 'self'/);
    assert.match(csp, /form-action 'self'/);
  });
});
