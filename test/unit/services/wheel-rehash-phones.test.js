import { describe, it } from "node:test";
import assert from "node:assert/strict";
import leadRepo from "../../../src/repositories/lead.repository.js";
import { rehashLeadPhones } from "../../../src/services/wheel.service.js";
import { buildPhoneRecord } from "../../../src/utils/phone.util.js";
import { encrypt, sha256 } from "../../../src/utils/crypto.util.js";

// a lead as it was saved before the change: hash of the number exactly as typed
const oldLead = (_id, phone, wheel = "w1") => ({ _id, wheel, phone: { encrypted: encrypt(phone), hash: sha256(phone) } });

describe("wheel.service - rehashLeadPhones", () => {
  const leads = [
    oldLead("a", "+381641234567"),
    oldLead("b", "0641234567"),
    oldLead("c", "0659999999"),
    oldLead("d", "0641234567", "w2"),
    { _id: "e", wheel: "w1", phone: { encrypted: "garbage", hash: "x" } },
  ];

  it("writes nothing on a dry run", async (t) => {
    t.mock.method(leadRepo, "findAllLeadPhones", async () => leads);
    const write = t.mock.method(leadRepo, "setLeadPhoneHash", async () => {});
    const result = await rehashLeadPhones();
    assert.equal(write.mock.callCount(), 0);
    assert.equal(result.changed, 2);
    assert.equal(result.unreadable, 1);
    assert.deepEqual(result.duplicates, [{ id: "b", sameAs: "a" }]);
  });

  it("updates the old hashes and leaves a duplicate on the same wheel untouched", async (t) => {
    t.mock.method(leadRepo, "findAllLeadPhones", async () => leads);
    const write = t.mock.method(leadRepo, "setLeadPhoneHash", async () => {});
    await rehashLeadPhones({ apply: true });
    assert.deepEqual(write.mock.calls.map((c) => c.arguments[0]), ["c", "d"]);
    assert.equal(write.mock.calls[0].arguments[1], buildPhoneRecord("+381659999999").hash);
  });
});
