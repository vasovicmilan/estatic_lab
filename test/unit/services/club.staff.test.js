import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { validationResult } from "express-validator";
import { validateStaffMember, validateClubCard } from "../../../src/middlewares/validators/club.validator.js";
import { prepareStaffMemberFormData, prepareStaffMembersData } from "../../../src/presenters/user/club.presenter.js";
import { prepareCardFormData } from "../../../src/presenters/admin/club/club.presenter.js";

const run = async (chain, body) => {
  const req = { body };
  for (const step of chain.slice(0, -1)) await step.run(req);
  return validationResult(req).array().map((e) => e.path);
};

describe("club cards: who brought the member", () => {
  it("is required when the admin creates a card", async () => {
    assert.ok((await run(validateClubCard, { userId: "a".repeat(24) })).includes("referredById"));
    assert.equal((await run(validateClubCard, { userId: "a".repeat(24), referredById: "b".repeat(24) })).length, 0);
  });

  it("is a required select on the admin form", () => {
    const field = prepareCardFormData({ referrers: [{ value: "1", label: "Trener" }] }).fields.find((f) => f.name === "referredById");
    assert.equal(field.required, true);
    assert.equal(field.options.length, 2);
  });

  it("validates the trainer form for a guest", async () => {
    const ok = { email: "gost@primer.rs", firstName: "Ana", lastName: "Anić", phone: "064 123 4567" };
    assert.deepEqual(await run(validateStaffMember, ok), []);
    assert.ok((await run(validateStaffMember, { ...ok, email: "x", phone: "1" })).length >= 2);
  });

  it("offers the trainer themselves and their own members", () => {
    const cards = [{ _id: "c1", number: "KL-1", status: "active", visitsLeft: 3, user: { _id: "u1", firstName: "Ana", lastName: "Anić" }, referredBy: { _id: "t1", firstName: "T", lastName: "T" } }];
    assert.deepEqual(prepareStaffMemberFormData(cards, [], "t1").referrers.map((r) => r.value), ["t1", "u1"]);
    assert.equal(prepareStaffMembersData(cards, [], "t1").members[0].broughtBy, "");
  });
});
