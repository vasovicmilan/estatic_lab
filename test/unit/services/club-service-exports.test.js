import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import clubService from "../../../src/services/club.service.js";
import clubEventService from "../../../src/services/club-event.service.js";

// controllers call the services through their default export, so a function missing there is a 500
describe("club services - everything the controllers call is exported", () => {
  const files = ["admin/club/club.controller", "admin/club/club-event.controller", "public/club.controller", "user/user.controller"];
  const services = { clubService, clubEventService };

  it("has every called function", () => {
    const missing = [];
    for (const file of files) {
      const source = fs.readFileSync(new URL(`../../../src/controllers/web/${file}.js`, import.meta.url), "utf8");
      for (const [, service, name] of source.matchAll(/\b(clubService|clubEventService)\.(\w+)/g)) {
        if (name !== "js" && typeof services[service][name] !== "function") missing.push(`${file}: ${service}.${name}`);
      }
    }
    assert.deepEqual(missing, []);
  });
});
