import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as eventService from "../../../src/services/club-event.service.js";
import clubService from "../../../src/services/club.service.js";
import ClubPlan from "../../../src/models/club-plan.model.js";
import ClubPayment from "../../../src/models/club-payment.model.js";
import ClubSession from "../../../src/models/club-session.model.js";
import ClubRegistration from "../../../src/models/club-registration.model.js";

const lean = (value) => () => ({ lean: async () => value });
const refused = (promise) => assert.rejects(promise, (e) => e.statusCode === 409);

const stubSession = (t, registrations) => {
  t.mock.method(ClubSession, "findById", () => ({ populate: () => ({ populate: lean({ _id: "s1", event: { _id: "e1" } }) }) }));
  t.mock.method(ClubRegistration, "find", () => ({ sort: lean(registrations) }));
};

describe("club - what may be deleted", () => {
  it("keeps a plan that was paid for", async (t) => {
    t.mock.method(ClubPlan, "findById", lean({ _id: "p1" }));
    t.mock.method(ClubPayment, "countDocuments", async () => 1);
    const remove = t.mock.method(ClubPlan, "findByIdAndDelete", lean(null));
    await refused(clubService.deletePlan("p1"));
    assert.equal(remove.mock.callCount(), 0);
  });

  it("keeps a term with people on it or with history", async (t) => {
    for (const status of ["registered", "attended", "no_show"]) {
      stubSession(t, [{ status }]);
      await refused(eventService.deleteSession("s1"));
    }
  });

  it("removes an empty term together with its cancelled sign-ups", async (t) => {
    stubSession(t, []);
    t.mock.method(ClubSession, "findOneAndDelete", lean({ _id: "s1" }));
    const removed = t.mock.method(ClubRegistration, "deleteMany", async () => ({}));
    await eventService.deleteSession("s1");
    assert.equal(removed.mock.callCount(), 1);
  });

  it("deletes a sign-up only once it is cancelled", async (t) => {
    t.mock.method(ClubRegistration, "findById", lean({ session: "s1", status: "registered" }));
    await refused(eventService.deleteRegistration("s1", "r1"));
  });
});
