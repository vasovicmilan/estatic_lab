import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

process.env.ENABLED_MODULES = "blog,shop,booking,club";
const { default: ClubCard } = await import("../../../src/models/club-card.model.js");
const { default: ClubSession } = await import("../../../src/models/club-session.model.js");
const { default: ClubRegistration } = await import("../../../src/models/club-registration.model.js");
const { eraseClubData } = await import("../../../src/services/club-privacy.service.js");

// a mongoose query stand-in: every chained call returns itself, awaiting it gives the value
const query = (value) => {
  const chain = new Proxy(function () {}, {
    get: (_t, key) => (key === "then" ? (resolve, reject) => Promise.resolve(value).then(resolve, reject) : () => chain),
  });
  return chain;
};
const id = () => new mongoose.Types.ObjectId();
const now = new Date("2026-12-26T10:00:00Z");

describe("eraseClubData", () => {
  it("cancels only upcoming sign-ups, scrubs all of them and pauses the card", async (t) => {
    const userId = id();
    const card = { _id: id(), user: userId };
    const upcoming = { _id: id(), session: id(), status: "registered" };
    const past = { _id: id(), session: id(), status: "registered" };
    const cancelled = [];
    const freed = [];
    let cardUpdate;
    let filter;
    let scrub;
    t.mock.method(ClubCard, "findOne", () => query(card));
    t.mock.method(ClubCard, "findByIdAndUpdate", (_id, data) => { cardUpdate = data; return query(card); });
    t.mock.method(ClubRegistration, "find", (f) => { filter = f; return query([upcoming, past]); });
    t.mock.method(ClubSession, "findById", (sid) =>
      query({ _id: sid, startsAt: new Date(sid === upcoming.session ? "2026-12-28T07:00:00Z" : "2026-12-01T07:00:00Z") }));
    t.mock.method(ClubRegistration, "findOneAndUpdate", (f) => { cancelled.push(f._id); return query(upcoming); });
    t.mock.method(ClubSession, "findOneAndUpdate", (f) => { freed.push(f._id); return query({}); });
    t.mock.method(ClubRegistration, "updateMany", (f, u) => { scrub = { f, u }; return query({}); });

    const result = await eraseClubData(userId, "Ana@Example.com", now);

    assert.deepEqual(result, { card: true, registrations: 2 });
    assert.deepEqual(cardUpdate, { status: "paused", notes: "" });
    assert.deepEqual(filter.$or, [{ user: userId }, { email: "ana@example.com" }]);
    assert.deepEqual(cancelled, [upcoming._id]);
    assert.deepEqual(freed, [upcoming.session]);
    assert.deepEqual(scrub.f._id.$in, [upcoming._id, past._id]);
    assert.equal(scrub.u.email, "");
    assert.equal(scrub.u.phone, null);
  });
});
