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
  let savedStyles;
  beforeEach(() => {
    saved = process.env.CSP_ALLOW_INLINE_SCRIPTS;
    savedStyles = process.env.CSP_ALLOW_INLINE_STYLES;
    delete process.env.CSP_ALLOW_INLINE_SCRIPTS;
    delete process.env.CSP_ALLOW_INLINE_STYLES;
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.CSP_ALLOW_INLINE_SCRIPTS;
    else process.env.CSP_ALLOW_INLINE_SCRIPTS = saved;
    if (savedStyles === undefined) delete process.env.CSP_ALLOW_INLINE_STYLES;
    else process.env.CSP_ALLOW_INLINE_STYLES = savedStyles;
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

  const directive = (csp, name) => csp.split(";").map((d) => d.trim()).find((d) => d.startsWith(`${name} `));

  it("style-src po podrazumevanoj vrednosti nema 'unsafe-inline'", () => {
    const styleSrc = directive(cspHeaderFor(), "style-src");
    assert.ok(styleSrc, "style-src postoji");
    assert.ok(!styleSrc.includes("'unsafe-inline'"), styleSrc);
    assert.ok(styleSrc.includes("'self'"));
    assert.ok(styleSrc.includes("https://cdn.jsdelivr.net"), "Bootstrap sa CDN-a ostaje dozvoljen");
    assert.ok(styleSrc.includes("https://fonts.googleapis.com"), "Google Fonts ostaju dozvoljeni");
  });

  it("CSP_ALLOW_INLINE_STYLES=true vraća 'unsafe-inline' za stilove (prekidač za hitan povratak)", () => {
    process.env.CSP_ALLOW_INLINE_STYLES = "true";
    assert.ok(directive(cspHeaderFor(), "style-src").includes("'unsafe-inline'"));
    assert.ok(!directive(cspHeaderFor(), "script-src").includes("'unsafe-inline'"), "skripte ostaju stroge");
  });

  it("object-src none, frame-ancestors i form-action ostaju ograničeni", () => {
    const csp = cspHeaderFor();
    assert.match(csp, /object-src 'none'/);
    assert.match(csp, /frame-ancestors 'self'/);
    assert.match(csp, /form-action 'self'/);
  });
});
