import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { pickPayment, visitsLeft, shouldBecomeMember, isTicked } from "../../../src/services/club.service.js";

const now = new Date("2026-12-24T08:00:00Z");
const pay = (over) => ({ status: "active", visitsTotal: 10, visitsUsed: 0, paidAt: "2026-12-01", expiresAt: null, ...over });

describe("club.service - visits", () => {
  it("counts only active, unexpired payments", () => {
    const payments = [pay({ visitsUsed: 3 }), pay({ status: "cancelled" }), pay({ expiresAt: "2026-12-01" })];
    assert.equal(visitsLeft(payments, now), 7);
  });

  it("takes from the payment that expires first, then from the oldest one", () => {
    const open = pay({ id: "open" });
    const expiring = pay({ id: "expiring", expiresAt: "2027-01-10", paidAt: "2026-12-20" });
    assert.equal(pickPayment([open, expiring], now).id, "expiring");
    assert.equal(pickPayment([pay({ id: "new", paidAt: "2026-12-10" }), open], now).id, "open");
  });

  it("returns null when nothing is left", () => {
    assert.equal(pickPayment([pay({ visitsUsed: 10 })], now), null);
  });
});

describe("club.service - role", () => {
  const member = { priority: 42 };
  it("raises a user and a partner", () => {
    assert.equal(shouldBecomeMember({ priority: 0, permissions: [] }, member), true);
    assert.equal(shouldBecomeMember({ priority: 40, permissions: [] }, member), true);
  });
  it("never touches employees, admins or back-office managers", () => {
    assert.equal(shouldBecomeMember({ priority: 50, permissions: [] }, member), false);
    assert.equal(shouldBecomeMember({ priority: 30, permissions: ["access_admin_panel"] }, member), false);
  });
});

describe("club.service - plan checkbox", () => {
  it("reads the hidden 0 + checkbox 1 pair the admin form sends", () => {
    assert.equal(isTicked(["0", "1"]), true);
    assert.equal(isTicked("0"), false);
    assert.equal(isTicked(undefined), false);
  });
});
