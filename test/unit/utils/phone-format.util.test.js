import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { canonicalPhone } from "../../../src/utils/phone-format.util.js";
import { buildPhoneRecord, decryptPhone } from "../../../src/utils/phone.util.js";

describe("phone format", () => {
  it("gives one form for every way of writing the same number", () => {
    const forms = ["064 123 4567", "+381 64 123 4567", "00381 64 123-4567", "381641234567", "+381 (0)64 123 4567", "064/123-4567"];
    assert.deepEqual([...new Set(forms.map(canonicalPhone))], ["+381641234567"]);
    assert.equal(new Set(forms.map((f) => buildPhoneRecord(f).hash)).size, 1);
  });

  it("keeps foreign numbers and numbers of unknown country as they are", () => {
    assert.equal(canonicalPhone("+382 67 111 222"), "+38267111222");
    assert.equal(canonicalPhone("641234567"), "641234567");
    assert.equal(canonicalPhone(""), "");
  });

  it("stores the number as typed (only the hash is unified)", () => {
    assert.equal(decryptPhone(buildPhoneRecord("064 123 4567")), "0641234567");
  });
});
