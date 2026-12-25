import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { addWeeksToInput } from "../../../src/services/club-event.service.js";
import { zonedInputToUtcDate } from "../../../src/utils/date.time.util.js";

describe("club-event.service - weekly repeat", () => {
  it("keeps the wall-clock time across the DST change", () => {
    const next = addWeeksToInput("2027-03-27T09:00", 1);
    assert.equal(next, "2027-04-03T09:00");
    assert.equal(zonedInputToUtcDate("2027-03-27T09:00", "Europe/Belgrade").toISOString(), "2027-03-27T08:00:00.000Z");
    assert.equal(zonedInputToUtcDate(next, "Europe/Belgrade").toISOString(), "2027-04-03T07:00:00.000Z");
  });
  it("crosses a month and a year", () => {
    assert.equal(addWeeksToInput("2026-12-26T09:30", 1), "2027-01-02T09:30");
  });
  it("rejects something that is not a date-time", () => {
    assert.equal(addWeeksToInput("sutra", 1), null);
  });
});
