import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as service from "../../../src/services/club-event.service.js";
import { addWeeksToInput } from "../../../src/services/club-event.service.js";
import Role from "../../../src/models/role.model.js";
import User from "../../../src/models/user.model.js";
import ClubSession from "../../../src/models/club-session.model.js";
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

describe("term hosts", () => {
  const trainer = "64b000000000000000000001";
  const stubHosts = (t) => {
    t.mock.method(Role, "find", () => ({ select: () => ({ session: () => ({ lean: async () => [{ _id: "r1" }] }) }) }));
    t.mock.method(User, "find", () => ({ select: () => ({ sort: () => ({ session: () => ({ lean: async () => [{ _id: trainer, firstName: "Ana" }] }) }) }) }));
    t.mock.method(ClubSession, "findById", () => ({ populate: () => ({ populate: () => ({ lean: async () => ({ _id: "s1", event: { _id: "e1" } }) }) }) }));
  };

  it("saves several picks once each and an empty pick as no hosts", async (t) => {
    stubHosts(t);
    const saved = [];
    t.mock.method(ClubSession, "findByIdAndUpdate", (id, update) => ({ lean: async () => saved.push(update.hosts) }));
    await service.setSessionHosts("s1", [trainer, trainer]);
    await service.setSessionHosts("s1", undefined);
    assert.deepEqual(saved, [[trainer], []]);
  });

  it("refuses an account that may not run the schedule", async (t) => {
    stubHosts(t);
    await assert.rejects(() => service.setSessionHosts("s1", ["64b0000000000000000000ff"]), (e) => e.statusCode === 400);
  });
});
