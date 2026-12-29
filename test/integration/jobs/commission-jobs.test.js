import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { createTestApp, closeTestApp, clearTestDatabase } from "../setup/test-app.js";
import Order from "../../../src/models/order.model.js";
import CommissionEntry from "../../../src/models/commission-entry.model.js";
import { runOrderAutoCompletion } from "../../../src/jobs/order-jobs.js";
import { runCommissionGracePeriodSweep } from "../../../src/jobs/commission-jobs.js";
import "../../../src/models/user.model.js";
import "../../../src/models/coupon.model.js";
import "../../../src/models/partner.model.js";

function daysAgo(days) {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

function validOrder(overrides = {}) {
  return {
    user: new mongoose.Types.ObjectId(),
    contactSnapshot: { firstName: "Marko", lastName: "Markovic", email: "marko@example.com" },
    phone: { hash: "hash123", encrypted: "encrypted123" },
    address: { city: "Novi Sad", postalCode: "21000", street: "encryptedstreet", number: "encryptednum" },
    items: [{ product: new mongoose.Types.ObjectId(), variant: new mongoose.Types.ObjectId(), title: "Proizvod", variantLabel: "x", price: 2000, quantity: 1 }],
    subtotal: 2000,
    totalPrice: 2000,
    // "pending" - not "confirmed", which was never a real Order status (see
    // order-status-transitions.js's ORDER_STATUSES: pending/processing/shipped/
    // delivered/completed/cancelled/returned/refunded - "confirmed" only exists
    // on the Appointment model, a genuinely different status set)
    status: "pending",
    ...overrides,
  };
}

function pendingEntry(orderId, overrides = {}) {
  return {
    earnerType: "partner",
    partner: new mongoose.Types.ObjectId(),
    sourceType: "order",
    order: orderId,
    baseValue: 2000,
    rate: 10,
    amount: 200,
    status: "pending",
    ...overrides,
  };
}

/**
 * Integration coverage for src/jobs/commission-jobs.js - previously the job
 * wrapper itself (as opposed to the underlying service function it calls) had
 * zero test coverage. Real Order + CommissionEntry documents, real reads/writes.
 */
describe("commission-jobs", () => {
  before(async () => {
    await createTestApp();
  });

  after(async () => {
    await closeTestApp();
  });

  afterEach(async () => {
    await clearTestDatabase();
  });

  it("promotes a pending commission to earned once the order is completed", async () => {
    const order = await Order.create(validOrder({ status: "completed", createdAt: daysAgo(30), deliveredAt: daysAgo(15), completedAt: daysAgo(1) }));
    const entry = await CommissionEntry.create(pendingEntry(order._id));

    await runCommissionGracePeriodSweep();

    const updated = await CommissionEntry.findById(entry._id);
    assert.equal(updated.status, "earned");
    assert.ok(updated.earnedAt instanceof Date);
  });

  it("leaves a recent order's commission pending - still inside the grace period", async () => {
    const order = await Order.create(validOrder({ createdAt: daysAgo(1) }));
    const entry = await CommissionEntry.create(pendingEntry(order._id));

    await runCommissionGracePeriodSweep();

    const unchanged = await CommissionEntry.findById(entry._id);
    assert.equal(unchanged.status, "pending");
  });

  for (const status of ["pending", "processing", "shipped", "delivered"]) {
    it(`never earns commission by age alone while the order is "${status}"`, async () => {
      const order = await Order.create(validOrder({ status, createdAt: daysAgo(90), ...(status === "delivered" ? { deliveredAt: daysAgo(60) } : {}) }));
      const entry = await CommissionEntry.create(pendingEntry(order._id));

      await runCommissionGracePeriodSweep();

      assert.equal((await CommissionEntry.findById(entry._id)).status, "pending");
    });
  }

  it("a delivered order pays only after the nightly completion, whose window runs from delivery", async () => {
    const order = await Order.create(validOrder({ status: "delivered", createdAt: daysAgo(40), deliveredAt: daysAgo(13) }));
    const entry = await CommissionEntry.create(pendingEntry(order._id));

    await runOrderAutoCompletion();
    await runCommissionGracePeriodSweep();
    assert.equal((await CommissionEntry.findById(entry._id)).status, "pending");

    await Order.updateOne({ _id: order._id }, { deliveredAt: daysAgo(15) });
    await runOrderAutoCompletion();
    await runCommissionGracePeriodSweep();
    assert.equal((await CommissionEntry.findById(entry._id)).status, "earned");
  });

  it("earns the commission of a completed order right away if the event was missed", async () => {
    const order = await Order.create(validOrder({ status: "completed", deliveredAt: daysAgo(1), completedAt: daysAgo(0) }));
    const entry = await CommissionEntry.create(pendingEntry(order._id));

    await runCommissionGracePeriodSweep();

    assert.equal((await CommissionEntry.findById(entry._id)).status, "earned");
  });

  for (const status of ["returned", "refunded"]) {
    it(`reverses the commission of a "${status}" order even long after delivery`, async () => {
      const order = await Order.create(validOrder({ status, createdAt: daysAgo(60), deliveredAt: daysAgo(30) }));
      const entry = await CommissionEntry.create(pendingEntry(order._id));

      await runCommissionGracePeriodSweep();

      assert.equal((await CommissionEntry.findById(entry._id)).status, "reversed");
    });
  }

  it("reverses a commission whose order was cancelled during the grace period", async () => {
    const order = await Order.create(validOrder({ createdAt: daysAgo(30), status: "cancelled" }));
    const entry = await CommissionEntry.create(pendingEntry(order._id));

    await runCommissionGracePeriodSweep();

    const updated = await CommissionEntry.findById(entry._id);
    assert.equal(updated.status, "reversed");
    assert.ok(updated.reversalReason.includes("cancelled"));
  });

  it("REGRESSION: one entry throwing during resolution doesn't block the rest of the sweep", async () => {
    // an entry whose order was deleted entirely (not just cancelled) - the
    // populate comes back null, exercising the "order no longer exists" branch
    const orphanEntry = await CommissionEntry.create(pendingEntry(new mongoose.Types.ObjectId()));
    const goodOrder = await Order.create(validOrder({ status: "completed", createdAt: daysAgo(30), deliveredAt: daysAgo(15) }));
    const goodEntry = await CommissionEntry.create(pendingEntry(goodOrder._id));

    await assert.doesNotReject(() => runCommissionGracePeriodSweep());

    const updatedOrphan = await CommissionEntry.findById(orphanEntry._id);
    const updatedGood = await CommissionEntry.findById(goodEntry._id);
    assert.equal(updatedOrphan.status, "reversed"); // missing order - reversed, not a crash
    assert.equal(updatedGood.status, "earned"); // unaffected
  });

  it("does nothing (and doesn't throw) when there are no pending order commissions", async () => {
    await assert.doesNotReject(() => runCommissionGracePeriodSweep());
  });
});
