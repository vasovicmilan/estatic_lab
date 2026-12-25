import { describe, it, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import Role from "../../../src/models/role.model.js";
import User from "../../../src/models/user.model.js";
import Partner from "../../../src/models/partner.model.js";
import Employee from "../../../src/models/employee.model.js";
import ClubCard from "../../../src/models/club-card.model.js";
import clubService from "../../../src/services/club.service.js";

// a mongoose query stand-in: every chained call returns itself, awaiting it gives the value
const query = (value) => {
  const q = new Proxy({}, { get: (_, key) => (key === "then" ? (ok, bad) => Promise.resolve(value).then(ok, bad) : () => q) });
  return q;
};
const person = (_id, firstName) => ({ _id, firstName, lastName: "P" });

// runs the real service and repositories, only the database is faked
describe("club referrer options", () => {
  afterEach(() => mock.restoreAll());

  const fake = () => {
    mock.method(Role, "find", () => query([{ _id: "r1" }]));
    mock.method(Partner, "find", () => query([{ userId: "partner" }]));
    mock.method(Employee, "find", () => query([{ userId: "trainer" }]));
    mock.method(User, "find", (filter) => query(filter.role ? [person("admin", "Admin"), person("trainer", "Trener")] : [person("partner", "Partner"), person("trainer", "Trener")]));
    mock.method(ClubCard, "find", () => query([{ user: person("member", "Clan") }, { user: person("admin", "Admin") }]));
  };

  it("lists the whole team and partners once", async () => {
    fake();
    const team = await clubService.listTeamReferrers();
    assert.deepEqual(team.map((t) => t.value), ["admin", "trainer", "partner"]);
    assert.match(team[2].label, /partner/);
  });

  it("adds members after the team for the admin", async () => {
    fake();
    assert.deepEqual((await clubService.listReferrerOptions()).map((t) => t.value), ["admin", "trainer", "partner", "member"]);
  });
});
