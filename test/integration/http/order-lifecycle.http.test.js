import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createTestApp, closeTestApp, clearTestDatabase } from "../setup/test-app.js";
import { signIn, waitFor } from "../../helpers/actors.js";
import { createCustomer, createOrder, createPartner, createProduct, createTemporaryOrder, inDays } from "../../helpers/world.js";
import "../../../src/events/listeners/commission.listener.js";
import mongoose from "mongoose";
import { getBalance, recordPayoutByAdmin, requestPayout } from "../../../src/services/payout-request.service.js";
import PayoutRequest from "../../../src/models/payout-request.model.js";
import AuditLog from "../../../src/models/audit-log.model.js";
import CommissionEntry from "../../../src/models/commission-entry.model.js";
import Coupon from "../../../src/models/coupon.model.js";
import Order from "../../../src/models/order.model.js";
import Product from "../../../src/models/product.model.js";
import TemporaryOrder from "../../../src/models/temporary-order.model.js";
import { processGracePeriodCommissions } from "../../../src/services/commission.service.js";

const stockOf = async (product) => (await Product.findById(product._id)).variations[0].stock;
const statusOf = async (order) => (await Order.findById(order._id)).status;

describe("orders in the admin panel (HTTP)", () => {
  let app;
  let admin;
  let customer;
  let product;

  before(async () => {
    app = await createTestApp();
  });
  after(async () => {
    await closeTestApp();
  });
  afterEach(async () => {
    await clearTestDatabase();
  });

  async function setUp({ stock = 8 } = {}) {
    admin = await signIn(app, "admin");
    customer = await createCustomer();
    product = await createProduct({ stock });
  }
  const step = (order, action, body) => admin.put(`/admin/porudzbine/${order._id}/${action}`, body);

  it("walks an order from new to completed, stamping every step and leaving the stock alone", async () => {
    await setUp();
    const order = await createOrder(customer, product, { quantity: 2 });

    for (const [action, status, stamp] of [
      ["obradi", "processing", "processingAt"],
      ["posalji", "shipped", "shippedAt"],
      ["dostavi", "delivered", "deliveredAt"],
      ["zavrsi", "completed", "completedAt"],
    ]) {
      const res = await step(order, action);
      assert.equal(res.status, 302);
      const saved = await Order.findById(order._id);
      assert.equal(saved.status, status);
      assert.ok(saved[stamp], stamp);
    }
    assert.equal(await stockOf(product), 8);
    assert.equal(await AuditLog.countDocuments({ "entity.type": "Order", success: true }), 4);
  });

  it("refuses to skip a step and records the failed attempt", async () => {
    await setUp();
    const order = await createOrder(customer, product);

    for (const action of ["posalji", "dostavi", "zavrsi", "vrati", "refundiraj", "ponovo-otvori"]) {
      await step(order, action);
      assert.equal(await statusOf(order), "pending", action);
    }
    assert.equal(await AuditLog.countDocuments({ "entity.type": "Order", success: false }), 6);
    assert.equal(await stockOf(product), 8);
  });

  it("does not let a finished order be cancelled, but its goods can still come back", async () => {
    await setUp();
    const order = await createOrder(customer, product, { status: "completed" });
    await step(order, "otkazi");
    assert.equal(await statusOf(order), "completed");
    assert.equal(await stockOf(product), 8);
    await step(order, "vrati");
    assert.equal(await statusOf(order), "returned");
    assert.equal(await stockOf(product), 9);
  });

  it("puts returned goods back on the shelf once, and only then allows the refund", async () => {
    await setUp();
    const order = await createOrder(customer, product, { quantity: 3, status: "delivered" });

    await step(order, "refundiraj");
    assert.equal(await statusOf(order), "delivered", "refund pre povrata");

    await step(order, "vrati", { reason: "Ostecena ambalaza" });
    const returned = await Order.findById(order._id);
    assert.equal(returned.returnReason, "Ostecena ambalaza");
    assert.equal(await stockOf(product), 11);

    await step(order, "vrati");
    assert.equal(await stockOf(product), 11, "drugi klik ne sme ponovo da vrati zalihe");

    await step(order, "refundiraj");
    assert.equal(await statusOf(order), "refunded");
    assert.equal(await stockOf(product), 11);
  });

  it("returns stock and the coupon on cancel, and takes both again on reopen", async () => {
    await setUp();
    const order = await createOrder(customer, product, { quantity: 2, discountApplied: 400 });
    const coupon = await Coupon.create({
      code: "LETO", discountType: "percentage", discountValue: 10, usedCount: 1, usageHistory: [{ user: customer._id, order: order._id, discountAmount: 400 }],
    });
    await Order.updateOne({ _id: order._id }, { coupon: coupon._id });

    await step(order, "otkazi", { reason: "Kupac odustao" });
    const saved = await Order.findById(order._id);
    assert.equal(saved.status, "cancelled");
    assert.equal(saved.cancelledBy, "admin");
    assert.equal(saved.cancellationReason, "Kupac odustao");
    assert.equal(await stockOf(product), 10);
    let freed = await Coupon.findById(coupon._id);
    assert.equal(freed.usedCount, 0);
    assert.equal(freed.usageHistory.length, 0);

    await step(order, "ponovo-otvori");
    assert.equal(await statusOf(order), "pending");
    assert.equal(await stockOf(product), 8);
    freed = await Coupon.findById(coupon._id);
    assert.equal(freed.usedCount, 1);
  });

  it("does not reopen an order whose goods have been sold in the meantime", async () => {
    await setUp({ stock: 1 });
    const order = await createOrder(customer, product, { quantity: 2, status: "cancelled" });
    await step(order, "ponovo-otvori");
    assert.equal(await statusOf(order), "cancelled");
    assert.equal(await stockOf(product), 1);
  });

  it("restores the stock once when two people cancel at the same moment", async () => {
    await setUp();
    const order = await createOrder(customer, product, { quantity: 2 });
    await Promise.all([step(order, "otkazi"), step(order, "otkazi"), step(order, "otkazi")]);
    assert.equal(await statusOf(order), "cancelled");
    assert.equal(await stockOf(product), 10);
  });

  it("changes the delivery contact only before shipping, and only with a complete address", async () => {
    await setUp();
    const address = { city: "Beograd", postalCode: "11000", street: "Nova", number: "5" };
    const order = await createOrder(customer, product);

    await step(order, "kontakt", { phone: "0651234567", address: { ...address, city: "" } });
    assert.notEqual((await Order.findById(order._id)).address.city, "Beograd");

    await step(order, "kontakt", { phone: "0651234567", address });
    const page = await admin.get(`/admin/porudzbine/detalji/${order._id}`);
    assert.match(page.text, /Beograd/);
    assert.match(page.text, /0651234567/);

    await Order.updateOne({ _id: order._id }, { status: "shipped" });
    await step(order, "kontakt", { phone: "0651234567", address: { ...address, city: "Nis" } });
    assert.equal((await Order.findById(order._id)).address.city, "Beograd");
  });

  it("rejects a reason that is too long without touching the order", async () => {
    await setUp();
    const order = await createOrder(customer, product);
    await step(order, "otkazi", { reason: "x".repeat(501) });
    assert.equal(await statusOf(order), "pending");
  });

  it("filters the list by status, date and buyer", async () => {
    await setUp();
    const other = await createCustomer({ firstName: "Stefan", lastName: "Stankovic" });
    await createOrder(customer, product);
    await createOrder(other, product, { status: "shipped" });

    const shipped = await admin.get("/admin/porudzbine?status=shipped");
    assert.match(shipped.text, /Stankovic/);
    assert.doesNotMatch(shipped.text, new RegExp(customer.email));

    const searched = await admin.get("/admin/porudzbine?search=Stankovic");
    assert.match(searched.text, /Stankovic/);

    const old = await admin.get("/admin/porudzbine?dateFrom=2020-01-01&dateTo=2020-01-31");
    assert.equal(old.status, 200);
    assert.doesNotMatch(old.text, /Stankovic/);
  });

  describe("orders still waiting for the customer", () => {
    it("turns one into a real order when the admin confirms it, exactly once", async () => {
      await setUp();
      const temp = await createTemporaryOrder(customer, product, { quantity: 2 });

      const results = await Promise.all([1, 2, 3].map(() => admin.put(`/admin/privremene-porudzbine/${temp._id}/potvrdi`)));
      assert.ok(results.every((r) => r.status === 302), results.map((r) => r.status).join());

      assert.equal(await Order.countDocuments(), 1);
      assert.equal(await TemporaryOrder.countDocuments(), 0);
      const order = await Order.findOne();
      assert.equal(order.totalPrice, 4000);
      assert.equal(await stockOf(product), 8, "zalihe su skinute vec pri porucivanju");
    });

    it("will not confirm an order that still needs a delivery price", async () => {
      await setUp();
      const temp = await createTemporaryOrder(customer, product, { requiresShippingQuote: true });

      await admin.put(`/admin/privremene-porudzbine/${temp._id}/potvrdi`);
      assert.equal(await Order.countDocuments(), 0);

      await admin.put(`/admin/privremene-porudzbine/${temp._id}/dostava`, { shippingAmount: "-5" });
      assert.equal((await TemporaryOrder.findById(temp._id)).requiresShippingQuote, true, "negativna dostava");

      await admin.put(`/admin/privremene-porudzbine/${temp._id}/dostava`, { shippingAmount: "1500" });
      const quoted = await TemporaryOrder.findById(temp._id);
      assert.equal(quoted.requiresShippingQuote, false);
      assert.equal(quoted.shipping, 1500);
      assert.equal(quoted.totalPrice, 3500);

      await admin.put(`/admin/privremene-porudzbine/${temp._id}/potvrdi`);
      assert.equal((await Order.findOne()).totalPrice, 3500);
    });
  });

  describe("orders the admin types in", () => {
    const body = (overrides = {}) => ({
      firstName: "Mira", lastName: "", email: "mira@example.com", phone: "0641234567",
      address: { city: "Novi Sad", street: "Glavna", number: "1", postalCode: "21000" },
      items: [{ productId: String(product._id), variantId: String(product.variations[0]._id), quantity: "2" }],
      ...overrides,
    });

    it("saves the order for a new guest at the catalogue price and takes the stock", async () => {
      await setUp();
      const res = await admin.post("/admin/porudzbine/rucno-kreiranje", body({ shipping: "300" }));
      assert.equal(res.status, 302);
      const order = await Order.findOne().populate("user");
      assert.equal(order.user.email, "mira@example.com");
      assert.equal(order.subtotal, 4000);
      assert.equal(order.totalPrice, 4300);
      assert.equal(await stockOf(product), 6);
    });

    it("uses the typed price and the agreed final total", async () => {
      await setUp();
      const typed = body();
      typed.items[0].price = "1500";
      await admin.post("/admin/porudzbine/rucno-kreiranje", typed);
      assert.equal((await Order.findOne()).subtotal, 3000);

      await Order.deleteMany({});
      await admin.post("/admin/porudzbine/rucno-kreiranje", body({ finalTotal: "2500" }));
      assert.equal((await Order.findOne()).subtotal, 2500);
    });

    it("saves nothing when the form is wrong or the goods are missing", async () => {
      await setUp({ stock: 1 });
      for (const wrong of [body(), body({ phone: "" }), body({ items: [] }), body({ email: "nije-email" }), body({ address: { city: "Novi Sad" } })]) {
        const res = await admin.post("/admin/porudzbine/rucno-kreiranje", wrong);
        assert.ok(res.status >= 400 && res.status < 500, `status ${res.status}`);
      }
      assert.equal(await Order.countDocuments(), 0);
      assert.equal(await stockOf(product), 1);
    });
  });

  describe("partner commission on an order", () => {
    async function partnerOrder() {
      await setUp();
      const partner = await createPartner({ commissionRateProducts: 10, maxCommissionAmountProducts: 300 });
      const coupon = await Coupon.create({ code: "PETAR", discountType: "fixed", discountValue: 100, partner: partner._id, validUntil: inDays(30) });
      const temp = await createTemporaryOrder(customer, product, { quantity: 2, coupon: coupon._id, discountApplied: 100 });
      await admin.put(`/admin/privremene-porudzbine/${temp._id}/potvrdi`);
      await waitFor(() => CommissionEntry.findOne({ status: "pending" }), "provizija na cekanju");
      return Order.findOne();
    }

    it("is pending at first, capped at the agreed maximum, and earned when the order is completed", async () => {
      const order = await partnerOrder();
      const entry = await CommissionEntry.findOne();
      assert.equal(entry.baseValue, 3900);
      assert.equal(entry.amount, 300, "10% je 390, ali je dogovoreno najvise 300");

      for (const action of ["obradi", "posalji", "dostavi", "zavrsi"]) await step(order, action);
      await waitFor(() => CommissionEntry.findOne({ status: "earned" }), "zaradjena provizija");
      assert.equal(await CommissionEntry.countDocuments(), 1);
    });

    it("is reversed for a cancelled order, so the partner is not paid for it", async () => {
      const order = await partnerOrder();
      await step(order, "otkazi");
      await processGracePeriodCommissions();
      assert.equal((await CommissionEntry.findOne()).status, "reversed");
    });

    it("comes back when an order cancelled by mistake is reopened and really sold", async () => {
      const order = await partnerOrder();
      await step(order, "otkazi");
      await processGracePeriodCommissions();

      await step(order, "ponovo-otvori");
      await waitFor(() => CommissionEntry.findOne({ status: "pending" }), "provizija ponovo na cekanju");
      for (const action of ["obradi", "posalji", "dostavi"]) await step(order, action);
      await processGracePeriodCommissions();
      assert.equal((await CommissionEntry.findOne()).status, "pending", "jos nije zavrsena");
      await step(order, "zavrsi");
      const entry = await waitFor(() => CommissionEntry.findOne({ status: "earned" }), "vracena provizija");
      assert.equal(entry.amount, 300);
      assert.equal(entry.reversedAt, null);
      assert.equal(entry.reversalReason, null);
      assert.equal(await CommissionEntry.countDocuments(), 1);
    });

    describe("when the goods come back after the commission was earned", () => {
      async function earnedOnCompletion() {
        const order = await partnerOrder();
        for (const action of ["obradi", "posalji", "dostavi", "zavrsi"]) await step(order, action);
        const entry = await waitFor(() => CommissionEntry.findOne({ status: "earned" }), "zaradjena provizija");
        return { order, partnerId: entry.partner };
      }
      const giveBack = async (order) => {
        await step(order, "vrati", { reason: "Neispravno" });
        await waitFor(() => CommissionEntry.findOne({ status: "reversed" }), "stornirana provizija");
      };
      const earnAgain = (partnerId, amount) =>
        CommissionEntry.create({ earnerType: "partner", partner: partnerId, sourceType: "order", order: new mongoose.Types.ObjectId(), baseValue: 5000, rate: 10, amount, status: "earned", earnedAt: new Date() });

      it("takes the commission back and leaves nothing to pay out", async () => {
        const { order, partnerId } = await earnedOnCompletion();
        await giveBack(order);
        assert.match((await CommissionEntry.findOne()).reversalReason, /returned/);
        assert.deepEqual(await getBalance("partner", partnerId), { earned: 0, paid: 0, reserved: 0, available: 0 });

        await step(order, "refundiraj");
        assert.equal(await CommissionEntry.countDocuments({ status: "reversed" }), 1);
      });

      it("covers an already paid commission from the partner's next earnings", async () => {
        const { order, partnerId } = await earnedOnCompletion();
        await recordPayoutByAdmin("partner", partnerId, 300);
        await giveBack(order);

        await earnAgain(partnerId, 200);
        assert.equal((await getBalance("partner", partnerId)).available, 0, "jos duguje 100");
        await assert.rejects(() => requestPayout("partner", partnerId, 1));

        await earnAgain(partnerId, 250);
        assert.equal((await getBalance("partner", partnerId)).available, 150);
      });

      it("refuses to approve or pay an open request the earnings no longer cover", async () => {
        const { order, partnerId } = await earnedOnCompletion();
        const waiting = await requestPayout("partner", partnerId, 100);
        const approved = await requestPayout("partner", partnerId, 200);
        await admin.put(`/admin/isplate/${approved._id}/odobri`);
        await giveBack(order);

        await admin.put(`/admin/isplate/${waiting._id}/odobri`);
        await admin.put(`/admin/isplate/${waiting._id}/isplati`);
        await admin.put(`/admin/isplate/${approved._id}/isplati`);
        const statuses = async () => [(await PayoutRequest.findById(waiting._id)).status, (await PayoutRequest.findById(approved._id)).status];
        assert.deepEqual(await statuses(), ["requested", "approved"]);

        // enough for one of them again
        await earnAgain(partnerId, 200);
        await admin.put(`/admin/isplate/${approved._id}/isplati`);
        await admin.put(`/admin/isplate/${waiting._id}/isplati`);
        assert.deepEqual(await statuses(), ["requested", "paid"]);

        await admin.put(`/admin/isplate/${waiting._id}/odbij`, { reason: "Vracena porudzbina" });
        assert.deepEqual(await statuses(), ["rejected", "paid"]);
      });

      it("is caught by the nightly job if the event was missed", async () => {
        const { order } = await earnedOnCompletion();
        await Order.updateOne({ _id: order._id }, { status: "returned" });
        const result = await processGracePeriodCommissions();
        assert.equal(result.reversed, 1);
        assert.equal((await CommissionEntry.findOne()).status, "reversed");
        assert.equal((await processGracePeriodCommissions()).total, 0);
      });
    });
  });
});
