import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Types } from "mongoose";
import { mapPayoutRequestForAdminDetail, translateStatus } from "../../../src/mappers/payout-request.mapper.js";

function baseRequest(overrides = {}) {
  return {
    _id: new Types.ObjectId(),
    earnerType: "employee",
    amount: 5000,
    status: "requested",
    requestedAt: new Date(),
    ...overrides,
  };
}

describe("payout-request.mapper", () => {
  describe("translateStatus", () => {
    it("translates every known status", () => {
      assert.equal(translateStatus("requested"), "Zatraženo");
      assert.equal(translateStatus("approved"), "Odobreno");
      assert.equal(translateStatus("paid"), "Isplaćeno");
      assert.equal(translateStatus("rejected"), "Odbijeno");
    });
  });

  describe("earner name resolution", () => {
    it("resolves a populated employee's linked user name", () => {
      const request = baseRequest({
        employee: { userId: { firstName: "Marko", lastName: "Markovic" } },
      });
      assert.equal(mapPayoutRequestForAdminDetail(request).earnerName, "Marko Markovic");
    });

    it("falls back to employeeSnapshot.name when the Employee was deleted (populate resolves to null)", () => {
      const request = baseRequest({ employee: null, employeeSnapshot: { name: "Bivši Zaposleni" } });
      assert.equal(mapPayoutRequestForAdminDetail(request).earnerName, "Bivši Zaposleni");
    });

    it("prefers employeeSnapshot.name over a live populate when both are present", () => {
      const request = baseRequest({
        employee: { userId: { firstName: "Marko", lastName: "Markovic" } },
        employeeSnapshot: { name: "Neko Drugi" },
      });
      assert.equal(mapPayoutRequestForAdminDetail(request).earnerName, "Neko Drugi");
    });

    it("shows Nepoznato for an employee earner with no snapshot and no populated data", () => {
      const request = baseRequest({ employee: null });
      assert.equal(mapPayoutRequestForAdminDetail(request).earnerName, "Nepoznato");
    });

    it("resolves a populated partner's linked user name, independent of employeeSnapshot", () => {
      const request = baseRequest({
        earnerType: "partner",
        partner: { userId: { firstName: "Petar", lastName: "Petrovic" } },
      });
      assert.equal(mapPayoutRequestForAdminDetail(request).earnerName, "Petar Petrovic");
    });
  });

  describe("mapPayoutRequestForAdminDetail", () => {
    it("returns null for a null request", () => {
      assert.equal(mapPayoutRequestForAdminDetail(null), null);
    });

    it("formats amount with an RSD suffix", () => {
      const request = baseRequest({ amount: 12500 });
      assert.equal(mapPayoutRequestForAdminDetail(request).iznos, "12500 RSD");
    });
  });
});
import { mapPayoutRequestForHistory, mapPayoutRequestForAdminDetail as mapDetail } from "../../../src/mappers/payout-request.mapper.js";

describe("payout history mapping", () => {
  const base = { _id: "64b000000000000000000001", earnerType: "partner", amount: 2500, status: "paid", requestedAt: new Date("2026-12-01T10:00:00Z"), paidAt: new Date("2026-12-03T10:00:00Z"), adminNote: "Gotovina" };

  it("maps a history row with paid date, note and link", () => {
    const row = mapPayoutRequestForHistory(base);
    assert.equal(row.statusRaw, "paid");
    assert.equal(row.url, "/admin/isplate/detalji/64b000000000000000000001");
    assert.equal(row.napomena, "Gotovina");
    assert.ok(row.isplaceno);
  });

  it("has no paid date for an unpaid request", () => {
    assert.equal(mapPayoutRequestForHistory({ ...base, status: "requested", paidAt: null, adminNote: undefined }).isplaceno, null);
  });

  it("links the detail view to the partner or employee profile", () => {
    assert.equal(mapDetail({ ...base, partner: { _id: "64b0000000000000000000aa", userId: { firstName: "A", lastName: "B" } } }).earnerProfileUrl, "/admin/partneri/detalji/64b0000000000000000000aa");
    assert.equal(mapDetail({ ...base, earnerType: "employee", employee: "64b0000000000000000000bb", employeeSnapshot: { name: "Ime" } }).earnerProfileUrl, "/admin/zaposleni/detalji/64b0000000000000000000bb");
    assert.equal(mapDetail({ ...base, earnerType: "employee", employee: null, employeeSnapshot: { name: "Ime" } }).earnerProfileUrl, null);
  });
});
