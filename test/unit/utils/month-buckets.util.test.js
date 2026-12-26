import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { lastMonths } from "../../../src/utils/month-buckets.util.js";

describe("lastMonths", () => {
  it("lists months oldest first across a year boundary", () => {
    const rows = lastMonths(3, new Date("2027-01-15T12:00:00Z"));
    assert.deepEqual(rows.map((r) => r.key), ["2026-11", "2026-12", "2027-01"]);
    assert.equal(rows[0].label, "nov 26");
  });

  it("uses the business timezone at the turn of a month", () => {
    // 31.12. 23:30 UTC is already 1.1. in Belgrade
    assert.equal(lastMonths(1, new Date("2026-12-31T23:30:00Z"))[0].key, "2027-01");
  });
});
