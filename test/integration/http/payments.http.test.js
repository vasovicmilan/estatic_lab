import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import request from "supertest";
import { createTestApp, closeTestApp, clearTestDatabase } from "../setup/test-app.js";
import { signIn, waitFor } from "../../helpers/actors.js";
import { createAppointment, createCustomer, createEmployee, createOrder, createPackage, createPackagePurchase, createPartner, createProduct, createService, inDays } from "../../helpers/world.js";
import "../../../src/events/listeners/commission.listener.js";
import { completeDeliveredOrders } from "../../../src/services/order.service.js";
import { processGracePeriodCommissions } from "../../../src/services/commission.service.js";
import { runOrderAutoCompletion } from "../../../src/jobs/order-jobs.js";
import { loadRuntimeSettings } from "../../../src/config/runtime-settings.cache.js";
import AuditLog from "../../../src/models/audit-log.model.js";
import CommissionEntry from "../../../src/models/commission-entry.model.js";
import Coupon from "../../../src/models/coupon.model.js";
import Payment from "../../../src/models/payment.model.js";
import Product from "../../../src/models/product.model.js";

const day = (days) => inDays(days).toLocaleDateString("sv-SE");
const reload = (doc) => mongoose.model(doc.constructor.modelName).findById(doc._id).lean();
const entriesOf = (doc) => Payment.find({ source: doc._id }).sort({ _id: 1 }).lean();
const short = (entries) => entries.map((p) => [p.kind, p.amount, p.method]);

describe("payments, returns and automatic completion (HTTP)", () => {
  let app;
  let admin;
  let customer;
  let product;
  let service;

  before(async () => {
    app = await createTestApp();
  });
  after(async () => {
    await closeTestApp();
  });
  afterEach(async () => {
    await clearTestDatabase();
    await loadRuntimeSettings();
  });

  async function setUp() {
    admin = await signIn(app, "admin");
    customer = await createCustomer();
    product = await createProduct({ stock: 10, price: 1000 });
    service = await createService();
  }
  const order = (overrides = {}) => createOrder(customer, product, { quantity: 3, status: "delivered", paidAmount: 0, ...overrides });
  const visit = (overrides = {}) => createAppointment({ user: customer, service, startTime: inDays(-1), status: "confirmed", paidAmount: 0, ...overrides });
  const on = (doc) => `/admin/${{ Order: "porudzbine", Appointment: "termini", PackagePurchase: "kupljeni-paketi" }[doc.constructor.modelName]}/${doc._id}`;
  const pay = (doc, body) => admin.post(`${on(doc)}/uplate`, { kind: "payment", method: "cash", ...body });
  const act = (doc, action, body) => admin.put(`${on(doc)}/${action}`, body);
  const stock = async () => (await Product.findById(product._id)).variations[0].stock;

  describe("recording money by hand", () => {
    it("takes a payment in parts, never more than is owed, and gives back never more than was paid", async () => {
      await setUp();
      const doc = await order();
      await pay(doc, { amount: "1200", method: "bank_transfer", paidAt: day(-2), note: "Kapara" });
      assert.equal((await reload(doc)).paidAmount, 1200);
      const [first] = await entriesOf(doc);
      assert.equal(first.paidAt.toLocaleDateString("sv-SE", { timeZone: "Europe/Belgrade" }), day(-2));
      assert.equal(String(first.recordedBy), String(admin.user._id));

      await pay(doc, { amount: "1801" });
      assert.equal((await reload(doc)).paidAmount, 1200, "vise od duga");
      await pay(doc, { amount: "1800" });
      await pay(doc, { amount: "1" });
      assert.equal((await reload(doc)).paidAmount, 3000);

      await pay(doc, { kind: "refund", amount: "3001" });
      await pay(doc, { kind: "refund", amount: "500" });
      assert.equal((await reload(doc)).paidAmount, 2500);
      assert.deepEqual(short(await entriesOf(doc)), [["payment", 1200, "bank_transfer"], ["payment", 1800, "cash"], ["refund", 500, "cash"]]);
      assert.equal(await AuditLog.countDocuments({ action: "PAYMENT_RECORDED", success: true }), 3);
      assert.equal(await AuditLog.countDocuments({ action: "PAYMENT_RECORDED", success: false }), 3);
    });

    it("refuses a wrong amount, a date in the future, an unknown method and card until it is switched on", async () => {
      await setUp();
      const doc = await order();
      for (const wrong of [{ amount: "0" }, { amount: "-5" }, { amount: "abc" }, { amount: "100", paidAt: day(3) }, { amount: "100", method: "kripto" }, { amount: "100", method: "card" }, { amount: "100", method: "legacy" }, { amount: "100", method: "" }]) {
        await pay(doc, wrong);
      }
      assert.equal(await Payment.countDocuments(), 0);

      await mongoose.model("SiteSettings").updateOne({}, { $set: { paymentPolicy: { cardEnabled: true } } }, { upsert: true });
      await loadRuntimeSettings();
      await pay(doc, { amount: "100", method: "card" });
      assert.deepEqual(short(await entriesOf(doc)), [["payment", 100, "card"]]);
    });

    it("two simultaneous full payments leave only one", async () => {
      await setUp();
      const doc = await order();
      await Promise.all([pay(doc, { amount: "3000" }), pay(doc, { amount: "3000" })]);
      assert.equal((await reload(doc)).paidAmount, 3000);
      assert.equal(await Payment.countDocuments(), 1);
    });

    it("cancels a wrong entry once and keeps it in the history", async () => {
      await setUp();
      const doc = await order();
      await pay(doc, { amount: "2000" });
      const [entry] = await entriesOf(doc);
      const other = await order();
      await act(other, `uplate/${entry._id}/storniraj`);
      assert.equal((await reload(doc)).paidAmount, 2000, "unos druge porudzbine");
      await act(doc, `uplate/${entry._id}/storniraj`, { reason: "Pogresan iznos" });
      await act(doc, `uplate/${entry._id}/storniraj`);
      assert.equal((await reload(doc)).paidAmount, 0);
      const [voided] = await entriesOf(doc);
      assert.ok(voided.voidedAt);
      assert.equal(voided.voidReason, "Pogresan iznos");
    });

    it("will not cancel a payment whose money was already given back", async () => {
      await setUp();
      const doc = await order();
      await pay(doc, { amount: "1000" });
      await pay(doc, { kind: "refund", amount: "400" });
      const [payment] = await entriesOf(doc);
      await act(doc, `uplate/${payment._id}/storniraj`);
      assert.equal((await reload(doc)).paidAmount, 600);
    });

    it("money given back out of goodwill does not become a debt, unless that refund was entered by mistake", async () => {
      await setUp();
      const doc = await visit({ status: "completed" });
      await pay(doc, { amount: "3000" });
      await pay(doc, { kind: "refund", amount: "500" });
      const page = async () => (await admin.get(`/admin/termini/detalji/${doc._id}`)).text;
      assert.doesNotMatch(await page(), /Preostalo|Evidentiraj uplatu/);
      await pay(doc, { amount: "500" });
      assert.equal((await reload(doc)).paidAmount, 2500);

      const refund = (await entriesOf(doc))[1];
      await act(doc, `uplate/${refund._id}/storniraj`);
      assert.deepEqual([(await reload(doc)).paidAmount, (await reload(doc)).waivedAmount], [3000, 0]);
    });

    it("a returned deposit is still owed, and so is an order reopened after its refund", async () => {
      await setUp();
      const doc = await order({ status: "pending" });
      await pay(doc, { amount: "1000" });
      await pay(doc, { kind: "refund", amount: "1000" });
      await pay(doc, { amount: "3000" });
      assert.equal((await reload(doc)).paidAmount, 3000);
      await act(doc, "otkazi");
      await pay(doc, { kind: "refund", amount: "3000" });
      await act(doc, "ponovo-otvori");
      await pay(doc, { amount: "3000" });
      assert.deepEqual([(await reload(doc)).status, (await reload(doc)).paidAmount], ["pending", 3000]);
    });

    it("shows the payment card on the order, appointment and package page", async () => {
      await setUp();
      const pkg = await createPackage(service);
      const bought = await createPackagePurchase({ user: customer, pkg, service, admin: admin.user, paidAmount: 0 });
      for (const doc of [await order(), await visit(), bought]) {
        await pay(doc, { amount: "500", note: "<b>avans</b>" });
        const html = (await admin.get(on(doc).replace(/\/([^/]+)$/, "/detalji/$1"))).text;
        assert.match(html, /Evidentiraj uplatu/);
        assert.match(html, /Evidentiraj povraćaj/);
        assert.match(html, /&lt;b&gt;avans/);
        assert.doesNotMatch(html, /Kartica/);
      }
    });

    it("an order from before payments were tracked counts as paid once finished, and keeps that when touched", async () => {
      await setUp();
      const doc = await createOrder(customer, product, { quantity: 3, status: "completed", completedAt: inDays(-40) });
      assert.match((await admin.get(`/admin/porudzbine/detalji/${doc._id}`)).text, /pre uvođenja evidencije/);
      await pay(doc, { kind: "refund", amount: "700" });
      assert.equal((await reload(doc)).paidAmount, 2300);
      const [adopted] = await entriesOf(doc);
      assert.deepEqual([adopted.method, adopted.amount, adopted.paidAt.getTime()], ["legacy", 3000, doc.completedAt.getTime()]);
    });
  });

  describe("payment while finishing", () => {
    it("records the rest when an order is completed, and nothing for 'not paid yet'", async () => {
      await setUp();
      const paid = await order();
      await pay(paid, { amount: "1000", method: "bank_transfer" });
      await act(paid, "zavrsi", { paymentMethod: "cash" });
      assert.equal((await reload(paid)).status, "completed");
      assert.deepEqual(short(await entriesOf(paid)), [["payment", 1000, "bank_transfer"], ["payment", 2000, "cash"]]);

      const unpaid = await order();
      await act(unpaid, "zavrsi", { paymentMethod: "none" });
      assert.deepEqual([(await reload(unpaid)).status, (await reload(unpaid)).paidAmount], ["completed", 0]);
    });

    it("does not finish the order when the method is not allowed", async () => {
      await setUp();
      const doc = await order();
      await act(doc, "zavrsi", { paymentMethod: "card" });
      assert.equal((await reload(doc)).status, "delivered");
    });

    it("works the same for an appointment, for the admin and for the employee", async () => {
      await setUp();
      const byAdmin = await visit();
      assert.match((await admin.get(`/admin/termini/detalji/${byAdmin._id}`)).text, /Još nije plaćeno/);
      await act(byAdmin, "zavrsi", { paymentMethod: "bank_transfer" });
      assert.deepEqual(short(await entriesOf(byAdmin)), [["payment", 3000, "bank_transfer"]]);

      let employee;
      const me = await signIn(app, "employee", { beforeLogin: async (user) => (employee = await createEmployee({ user, services: [service._id] })) });
      const own = await visit({ employee });
      assert.match((await me.get(`/moj-nalog/termini/detalji/${own._id}`)).text, /name="paymentMethod"/);
      await me.put(`/moj-nalog/termini/${own._id}/zavrsi`, { paymentMethod: "cash" });
      const [entry] = await entriesOf(own);
      assert.equal(entry.amount, 3000);
      assert.equal(String(entry.recordedBy), String(me.user._id));
    });

    it("a deleted appointment takes its money out of the books", async () => {
      await setUp();
      const doc = await visit();
      await act(doc, "zavrsi", { paymentMethod: "cash" });
      await admin.delete(`/admin/termini/${doc._id}`);
      assert.equal(await reload(doc), null);
      assert.ok((await entriesOf(doc))[0].voidedAt);
    });
  });

  describe("packages", () => {
    const sell = async (body = {}) => {
      const pkg = await createPackage(service);
      await admin.post("/admin/kupljeni-paketi", { userId: String(customer._id), packageId: String(pkg._id), ...body });
      return mongoose.model("PackagePurchase").findOne();
    };

    it("records the money with the sale, or leaves it to be collected", async () => {
      await setUp();
      const paid = await sell({ paymentMethod: "bank_transfer" });
      assert.deepEqual(short(await entriesOf(paid)), [["payment", 8000, "bank_transfer"]]);
      await mongoose.model("PackagePurchase").deleteMany({});
      const unpaid = await sell({ paymentMethod: "none" });
      assert.equal(unpaid.paidAmount, 0);
    });

    it("gives back part of the price when a partly used package is cancelled", async () => {
      await setUp();
      const bought = await sell({ paymentMethod: "cash" });
      await mongoose.model("PackagePurchase").updateOne({ _id: bought._id }, { "items.0.sessionsUsed": 1 });
      assert.match((await admin.get(`/admin/kupljeni-paketi/detalji/${bought._id}`)).text, /5\.?333/, "predlog je vrednost neiskoriscenog");

      await act(bought, "otkazi", { refundAmount: "9000", refundMethod: "cash" });
      assert.equal((await reload(bought)).status, "active", "ne vraca se vise od uplacenog");
      await act(bought, "otkazi", { refundAmount: "5000", refundMethod: "cash" });
      assert.deepEqual([(await reload(bought)).status, (await reload(bought)).paidAmount], ["cancelled", 3000]);
    });

    it("an older package cancelled without a refund still shows it was paid", async () => {
      await setUp();
      const pkg = await createPackage(service);
      const old = await createPackagePurchase({ user: customer, pkg, service, admin: admin.user });
      await act(old, "otkazi");
      assert.deepEqual([(await reload(old)).status, (await reload(old)).paidAmount], ["cancelled", 8000]);
      assert.deepEqual(short(await entriesOf(old)), [["payment", 8000, "legacy"]]);
    });
  });

  describe("returning part of an order", () => {
    const giveBack = (doc, quantity, body = {}) => act(doc, "vrati-stavke", { items: [{ index: 0, quantity }], ...body });

    it("puts back only what came back, with its share of the discount, and refunds only what was agreed", async () => {
      await setUp();
      const doc = await order({ discountApplied: 300, shipping: 400 });
      await pay(doc, { amount: "3100" });
      await giveBack(doc, 1, { reason: "Pogresna krema", refundAmount: "900", refundMethod: "cash" });
      const saved = await reload(doc);
      assert.deepEqual([saved.status, saved.items[0].returnedQuantity, saved.returnedAmount, saved.paidAmount], ["delivered", 1, 900, 2200]);
      assert.equal(await stock(), 11);
      const html = (await admin.get(`/admin/porudzbine/detalji/${doc._id}`)).text;
      assert.match(html, /vraćeno: 1 kom/);
    });

    it("damaged goods do not go back on the shelf, and nobody can return more than was bought", async () => {
      await setUp();
      const doc = await order();
      await giveBack(doc, 4);
      await giveBack(doc, 1.5);
      await act(doc, "vrati-stavke", { items: [{ index: 7, quantity: 1 }] });
      await giveBack(doc, 0);
      assert.equal((await reload(doc)).returnedAmount || 0, 0);
      await giveBack(doc, 2, { restock: "0" });
      assert.equal((await reload(doc)).items[0].returnedQuantity, 2);
      assert.equal(await stock(), 10);
      await giveBack(doc, 2);
      assert.equal((await reload(doc)).items[0].returnedQuantity, 2);
    });

    it("turns into a returned order when the last piece comes back; a full return does not restock twice", async () => {
      await setUp();
      const doc = await order();
      await giveBack(doc, 1);
      await giveBack(doc, 2);
      assert.equal((await reload(doc)).status, "returned");
      assert.equal(await stock(), 13);

      const second = await order();
      await giveBack(second, 1);
      await act(second, "vrati");
      assert.equal(await stock(), 16);
    });

    it("is refused before the goods reached the customer", async () => {
      await setUp();
      const doc = await order({ status: "shipped" });
      await giveBack(doc, 1);
      assert.equal((await reload(doc)).items[0].returnedQuantity || 0, 0);
    });

    it("lowers the partner's commission, also when it was already earned", async () => {
      await setUp();
      const partner = await createPartner({ commissionRateProducts: 10 });
      const coupon = await Coupon.create({ code: "PETAR", discountType: "fixed", discountValue: 0, partner: partner._id });
      const doc = await order({ coupon: coupon._id });
      await CommissionEntry.create({ earnerType: "partner", partner: partner._id, sourceType: "order", order: doc._id, baseValue: 3000, rate: 10, amount: 300, status: "earned" });
      await giveBack(doc, 1);
      const entry = await waitFor(() => CommissionEntry.findOne({ amount: 200 }), "umanjena provizija");
      assert.equal(entry.status, "earned");
    });

    it("refunding a returned order gives back everything that was paid", async () => {
      await setUp();
      const doc = await order();
      await pay(doc, { amount: "3000" });
      await act(doc, "vrati");
      await act(doc, "refundiraj", { paymentMethod: "bank_transfer" });
      assert.deepEqual([(await reload(doc)).status, (await reload(doc)).paidAmount], ["refunded", 0]);
      assert.deepEqual(short(await entriesOf(doc)).at(-1), ["refund", 3000, "bank_transfer"]);
    });
  });

  describe("automatic completion", () => {
    it("finishes only orders delivered longer ago than the return window, dated to its last day", async () => {
      await setUp();
      const old = await order({ deliveredAt: inDays(-20) });
      const recent = await order({ deliveredAt: inDays(-13) });
      const onTheWay = await order({ status: "shipped", createdAt: inDays(-60) });

      await runOrderAutoCompletion();
      const saved = await reload(old);
      assert.equal(saved.status, "completed");
      assert.equal(saved.completedAt.getTime(), old.deliveredAt.getTime() + 14 * 24 * 60 * 60 * 1000);
      assert.equal(saved.paidAmount, 0, "uplata se ne izmislja");
      assert.deepEqual([(await reload(recent)).status, (await reload(onTheWay)).status], ["delivered", "shipped"]);
      assert.equal(await AuditLog.countDocuments({ action: "ORDERS_AUTO_COMPLETED" }), 1);

      assert.equal((await completeDeliveredOrders()).total, 0, "drugi prolaz nema sta da uradi");
    });

    it("the partner's commission is earned with it", async () => {
      await setUp();
      const partner = await createPartner({ commissionRateProducts: 10 });
      const coupon = await Coupon.create({ code: "PETAR", discountType: "fixed", discountValue: 0, partner: partner._id });
      const doc = await order({ coupon: coupon._id, deliveredAt: inDays(-20) });
      await CommissionEntry.create({ earnerType: "partner", partner: partner._id, sourceType: "order", order: doc._id, baseValue: 3000, rate: 10, amount: 300, status: "pending" });
      await runOrderAutoCompletion();
      await processGracePeriodCommissions();
      await waitFor(() => CommissionEntry.findOne({ status: "earned" }), "priznata provizija");
      assert.equal(await CommissionEntry.countDocuments(), 1);
    });
  });

  it("lists past appointments nobody closed, on the dashboard and in the filter", async () => {
    await setUp();
    const forgotten = await visit();
    await visit({ status: "completed" });
    await visit({ startTime: inDays(2) });
    const dashboard = (await admin.get("/admin")).text;
    assert.match(dashboard, /unclosedOnly=true/);
    assert.ok(dashboard.includes(`/admin/termini/detalji/${forgotten._id}`));
    const list = (await admin.get("/admin/termini?unclosedOnly=true")).text;
    assert.equal(new Set(list.match(/termini\/detalji\/[0-9a-f]{24}/g)).size, 1);
  });

  it("offers the same through the API", async () => {
    await setUp();
    const { body } = await request(app).post("/api/v1/auth/login").send({ email: admin.user.email, password: "Lozinka1234" });
    const api = (method, path, data) => request(app)[method](`/api/v1/admin${path}`).set("Authorization", `Bearer ${body.data.token}`).send(data);
    const doc = await order();

    assert.equal((await api("post", `/orders/${doc._id}/payments`, { kind: "payment", amount: 9999, method: "cash" })).status, 400);
    const created = await api("post", `/orders/${doc._id}/payments`, { kind: "payment", amount: 1000, method: "cash" });
    assert.equal(created.status, 201);
    assert.deepEqual([created.body.data.placeno, created.body.data.preostalo], [1000, 2000]);
    const entryId = created.body.data.stavke[0].id;
    assert.equal((await api("put", `/orders/${doc._id}/payments/${entryId}/void`, {})).body.data.placeno, 0);
    assert.equal((await api("get", `/orders/${doc._id}/payments`)).body.data.stavke.length, 1);
    assert.equal((await api("put", `/orders/${doc._id}/return-items`, { items: [{ index: 0, quantity: 1 }] })).status, 200);
    assert.equal((await reload(doc)).returnedAmount, 1000);
    assert.equal((await api("put", `/orders/${doc._id}/complete`, { paymentMethod: "cash" })).status, 200);
    assert.equal((await reload(doc)).paidAmount, 2000);

    const appointment = await visit();
    assert.equal((await api("get", "/appointments?unclosedOnly=true")).body.data.length, 1);
    assert.equal((await api("put", `/appointments/${appointment._id}/complete`, { paymentMethod: "cash" })).status, 200);
    assert.equal((await reload(appointment)).paidAmount, 3000);

    const pkg = await createPackage(service);
    const sold = await api("post", "/package-purchases", { userId: String(customer._id), packageId: String(pkg._id), paymentMethod: "bank_transfer" });
    assert.ok(sold.status < 300, JSON.stringify(sold.body));
    const purchase = await mongoose.model("PackagePurchase").findOne();
    assert.equal(purchase.paidAmount, 8000);
    assert.equal((await api("put", `/package-purchases/${purchase._id}/cancel`, { refundAmount: 8000, refundMethod: "cash" })).status, 200);
    assert.equal((await reload(purchase)).paidAmount, 0);
  });
});
