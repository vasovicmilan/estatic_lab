import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// FEATURES is read once at import, so each setting is checked in its own process
const read = (modules) => {
  const env = { ...process.env };
  if (modules === undefined) delete env.ENABLED_MODULES;
  else env.ENABLED_MODULES = modules;
  const code = `const { FEATURES } = await import("./src/config/features.config.js");
    const { ENABLED_CATEGORY_DOMAINS } = await import("./src/utils/category-domains.util.js");
    process.stdout.write(JSON.stringify({ club: FEATURES.club, domains: ENABLED_CATEGORY_DOMAINS }));`;
  return JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { env }).toString().trim().split("\n").pop());
};

describe("club module", () => {
  it("is off unless ENABLED_MODULES names it, and then hides the club domain", () => {
    const off = read(undefined);
    assert.equal(off.club, false);
    assert.ok(!off.domains.includes("club"));
  });
  it("adds the club domain when the module is on", () => {
    const on = read("blog,shop,booking,club");
    assert.equal(on.club, true);
    assert.ok(on.domains.includes("club"));
  });
});
