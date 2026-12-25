import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

process.env.ENABLED_MODULES = "blog,shop,booking,club";
const { default: ClubSession } = await import("../../../src/models/club-session.model.js");
const { default: ClubEvent } = await import("../../../src/models/club-event.model.js");
const { default: ClubRegistration } = await import("../../../src/models/club-registration.model.js");
const service = await import("../../../src/services/club-event.service.js");
const { prepareStaffSessionData } = await import("../../../src/presenters/user/club.presenter.js");

// a mongoose query stand-in: every chained call returns itself, awaiting it gives the value
const query = (value) => {
  const chain = new Proxy(function () {}, {
    get: (_t, key) => (key === "then" ? (resolve, reject) => Promise.resolve(value).then(resolve, reject) : () => chain),
  });
  return chain;
};
const id = () => String(new mongoose.Types.ObjectId());
const term = (hosts) => ({ _id: id(), hosts, status: "scheduled", startsAt: new Date("2027-02-01T07:00:00Z"), registeredCount: 0, capacity: 10, event: { name: "Doručak" } });

describe("a host's own terms", () => {
  it("hides a term the person does not host", async (t) => {
    t.mock.method(ClubSession, "findById", () => query(term([{ _id: id() }])));
    t.mock.method(ClubRegistration, "find", () => query([]));
    await assert.rejects(() => service.getHostSession(id(), id()), (e) => e.statusCode === 404);
  });

  it("shows it to its host", async (t) => {
    const me = id();
    t.mock.method(ClubSession, "findById", () => query(term([{ _id: me }])));
    t.mock.method(ClubRegistration, "find", () => query([]));
    assert.equal((await service.getHostSession(id(), me)).session.hosts.length, 1);
  });

  it("does not add a term for a switched-off event", async (t) => {
    t.mock.method(ClubEvent, "findById", () => query({ _id: id(), isActive: false }));
    await assert.rejects(() => service.addHostSessions(id(), { eventId: id(), startsAt: "2027-02-01T08:00" }), (e) => e.statusCode === 400);
  });

  it("leaves a shared term to the admin", async (t) => {
    const me = id();
    t.mock.method(ClubSession, "findById", () => query(term([{ _id: me }, { _id: id() }])));
    t.mock.method(ClubRegistration, "find", () => query([]));
    await assert.rejects(() => service.deleteHostSession(id(), me), (e) => e.statusCode === 409);
  });

  it("offers only the host's own active members who are not on the list yet", () => {
    const member = (cardId, status = "active") => ({ _id: cardId, status, visitsLeft: 2, user: { firstName: "Ana", lastName: "Anić" } });
    const data = prepareStaffSessionData(
      { session: term([]), registrations: [{ _id: "r1", card: "c1", status: "registered", firstName: "Ana", lastName: "-" }] },
      [member("c1"), member("c2"), member("c3", "paused")]
    );
    assert.deepEqual(data.members.map((m) => m.value), ["c2"]);
    assert.equal(data.registrations[0].name, "Ana");
    assert.equal(data.registrations[0].canMark, true);
  });
});
