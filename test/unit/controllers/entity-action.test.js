import { describe, it } from "node:test";
import assert from "node:assert/strict";
import auditLogService from "../../../src/services/audit-log.service.js";
import { createEntityActionFactory } from "../../../src/controllers/api/shared/entity-action.js";

function buildReqRes() {
  const req = { params: { orderId: "6ad11f919b5a514f904f6c18" }, user: { id: "u1", email: "a@b.c", roleName: "admin" }, ip: "1.1.1.1", headers: {} };
  const res = { body: null, json(payload) { this.body = payload; return this; } };
  return { req, res };
}

describe("createEntityActionFactory", () => {
  const entityAction = createEntityActionFactory({ logPrefix: "test", entityType: "Order", entityLabel: "Porudžbina", idParam: "orderId" });

  it("records a successful audit entry after the service call succeeds", async (t) => {
    const recorded = [];
    t.mock.method(auditLogService, "recordAuditLog", async (entry) => recorded.push(entry));
    const { req, res } = buildReqRes();

    await entityAction("confirm", "ORDER_CONFIRMED", async () => {}, "ok")(req, res, () => {});

    assert.equal(recorded.length, 1);
    assert.equal(recorded[0].action, "ORDER_CONFIRMED");
    assert.equal(recorded[0].success, true);
    assert.deepEqual(recorded[0].entity, { type: "Order", id: "6ad11f919b5a514f904f6c18" });
  });

  it("records a failed entry (success:false + message) when the service call throws, then passes the error on", async (t) => {
    const recorded = [];
    t.mock.method(auditLogService, "recordAuditLog", async (entry) => recorded.push(entry));
    const { req, res } = buildReqRes();
    const failure = new Error("Porudžbina je već otkazana");
    let forwarded;

    await entityAction("cancel", "ORDER_CANCELLED", async () => { throw failure; }, "ok")(req, res, (err) => { forwarded = err; });

    assert.equal(recorded.length, 1);
    assert.equal(recorded[0].action, "ORDER_CANCELLED");
    assert.equal(recorded[0].success, false);
    assert.equal(recorded[0].errorMessage, "Porudžbina je već otkazana");
    assert.equal(forwarded, failure);
  });
});

describe("entity action - reason in the audit trail", () => {
  it("records the reason on success and on failure", async (t) => {
    const recorded = [];
    t.mock.method(auditLogService, "recordAuditLog", async (entry) => recorded.push(entry));
    const action = createEntityActionFactory({ logPrefix: "test", entityType: "Order", entityLabel: "Porudžbina", idParam: "orderId" });
    const req = { params: { orderId: "1" }, user: { id: "u" }, body: { reason: "klijent odustao" } };
    const res = { json: () => {} };

    await action("cancel", "ORDER_CANCELLED", async () => {}, "ok", { bodyField: "reason" })(req, res, () => {});
    await action("cancel", "ORDER_CANCELLED", async () => { throw new Error("ne može"); }, "ok", { bodyField: "reason" })(req, res, () => {});

    const expected = { reason: { old: null, new: "klijent odustao" } };
    assert.deepEqual(recorded.map((r) => [r.success, r.changes]), [[true, expected], [false, expected]]);
  });
});
