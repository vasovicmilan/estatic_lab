import { describe, it } from "node:test";
import assert from "node:assert/strict";
import redirectService from "../../../src/services/redirect.service.js";
import { STATIC_REDIRECTS } from "../../../src/config/static-redirects.config.js";

describe("static redirects", () => {
  it("resolveRedirect vraća statički unos bez upita u bazu", async () => {
    const r = await redirectService.resolveRedirect("/usluge/laserska-epilacija-lasesmooth-pro-max");
    assert.equal(r.type, "redirect");
    assert.equal(r.target, "/usluge/laserska-epilacija-lasesmooth-pro");
  });

  it("'gone' unosi nemaju target, 'redirect' unosi imaju apsolutnu putanju", () => {
    for (const [source, entry] of STATIC_REDIRECTS) {
      assert.ok(source.startsWith("/"), source);
      assert.ok(!source.includes("?"), `izvor ne sme da ima query: ${source}`);
      if (entry.type === "redirect") assert.ok(entry.target?.startsWith("/"), `target za ${source}`);
      else assert.equal(entry.type, "gone", source);
    }
  });

  it("nijedan izvor nije isto što i cilj (nema petlje)", () => {
    for (const [source, entry] of STATIC_REDIRECTS) assert.notEqual(entry.target, source);
  });

  it("cilj jednog preusmerenja nije izvor drugog (nema lanaca)", () => {
    for (const [source, entry] of STATIC_REDIRECTS) {
      if (entry.target) assert.ok(!STATIC_REDIRECTS.has(entry.target), `lanac: ${source} -> ${entry.target}`);
    }
  });
});
