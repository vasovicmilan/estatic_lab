import { describe, it, before, after, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { createTestApp, closeTestApp, clearTestDatabase } from "../setup/test-app.js";
import emailProvider from "../../../src/integrations/email/email.provider.js";
import businessReportService from "../../../src/services/business-report.service.js";
import emailService from "../../../src/services/email.service.js";
import paymentService from "../../../src/services/payment.service.js";
import siteSettingsService from "../../../src/services/site-settings.service.js";
import { sendAppointmentThanks } from "../../../src/services/appointment-thanks.service.js";
import { runBusinessReportRefresh } from "../../../src/jobs/business-report-jobs.js";
import { loadRuntimeSettings } from "../../../src/config/runtime-settings.cache.js";
import { getMoneySplit, getReportTotals } from "../../../src/utils/business-report-totals.util.js";
import { generateBusinessReportPdf } from "../../../src/utils/business-report-pdf.util.js";
import { createAppointment, createCustomer, createEmployee, createOrder, createPackage, createPackagePurchase, createProduct, createService, inDays } from "../../helpers/world.js";

const Order = () => mongoose.model("Order");
const DEC = new Date("2026-12-10T10:00:00Z");
const JAN = new Date("2027-01-08T10:00:00Z");

describe("money in the reports and the thank-you email", () => {
  let customer;
  let product;
  let service;
  let sent;

  before(async () => {
    await createTestApp(); // payments need transactions, so a replica set
  });
  after(async () => {
    await closeTestApp();
  });
  beforeEach(async () => {
    sent = [];
    mock.method(emailProvider, "sendEmail", async (mail) => {
      sent.push(mail);
      return { messageId: "test" };
    });
    await loadRuntimeSettings();
    customer = await createCustomer();
    product = await createProduct({ price: 1000 });
    service = await createService();
  });
  afterEach(async () => {
    mock.restoreAll();
    await clearTestDatabase();
  });

  const order = (overrides) => createOrder(customer, product, { quantity: 3, ...overrides });
  const visit = (overrides) => createAppointment({ user: customer, service, startTime: DEC, ...overrides });
  const month = (now) => businessReportService.generateSummary("monthly", now);
  const move = (type, doc, body) => paymentService.recordMovement(type, String(doc._id), { method: "cash", ...body });

  it("books an order in the month it was completed, not the one it was placed in", async () => {
    await order({ createdAt: DEC, status: "completed", completedAt: JAN });
    const december = await month(DEC);
    const january = await month(JAN);
    assert.deepEqual([december.orders.total, december.orders.revenue], [1, 0]);
    assert.deepEqual([january.orders.total, january.orders.revenue, january.orders.avgOrderValue], [0, 3000, 3000]);
    assert.equal(january.orders.byProduct[0].count, 3);
  });

  it("leaves returned goods out of the revenue", async () => {
    const doc = await order({ createdAt: DEC, status: "completed", completedAt: DEC, returnedAmount: 1000 });
    await Order().updateOne({ _id: doc._id }, { "items.0.returnedQuantity": 1 });
    const { orders } = await month(DEC);
    assert.deepEqual([orders.revenue, orders.byProduct[0].count, orders.byProduct[0].value], [2000, 2, 2000]);
  });

  it("separates what was collected from what is still expected", async () => {
    const paidOrder = await order({ createdAt: DEC, status: "delivered", paidAmount: 0 });
    await move("order", paidOrder, { amount: 1000, method: "bank_transfer", paidAt: "2026-12-12" });
    const visitDone = await visit({ status: "completed", paidAmount: 0 });
    await move("appointment", visitDone, { amount: 3000, paidAt: "2026-12-10" });
    await move("appointment", visitDone, { kind: "refund", amount: 500, paidAt: "2026-12-15" });
    await visit({ status: "confirmed", paidAmount: 0 });
    await visit({ status: "cancelled", paidAmount: 0 });
    await visit({ status: "no_show", paidAmount: 0 });
    await order({ createdAt: DEC, status: "cancelled", paidAmount: 0 });
    const pkg = await createPackage(service);
    await createPackagePurchase({ user: customer, pkg, service, admin: customer, createdAt: DEC, paidAmount: 0 });

    const split = getMoneySplit(await month(DEC));
    assert.deepEqual(split.collected, { orders: 1000, appointments: 3000, packages: 0, vouchers: 0, refunds: 500, total: 3500 });
    assert.deepEqual(split.expected, { orders: 2000, appointments: 3000, packages: 8000, overdue: 10000, total: 13000 });
    assert.deepEqual(new Map(split.byMethod.map((m) => [m.label, m.value])), new Map([["Na račun", 1000], ["Keš", 2500]]));
  });

  it("ignores a cancelled entry and counts older finished sales as collected", async () => {
    const doc = await order({ createdAt: DEC, status: "delivered", paidAmount: 0 });
    const entry = await move("order", doc, { amount: 3000, paidAt: "2026-12-12" });
    await paymentService.voidMovement("order", String(doc._id), entry.id, "greska");
    await visit({ status: "completed" });
    await order({ createdAt: DEC, status: "completed", completedAt: DEC });
    const split = getMoneySplit(await month(DEC));
    assert.deepEqual([split.collected.appointments, split.collected.orders, split.collected.total], [3000, 3000, 6000]);
    assert.deepEqual([split.expected.appointments, split.expected.orders], [0, 3000]);
  });

  it("gives the same collected amount before and after an older sale gets its first real entry", async () => {
    const doc = await visit({ status: "completed" });
    const before = getMoneySplit(await month(DEC)).collected.total;
    await mongoose.connection.transaction((session) => paymentService.startTracking("appointment", doc._id, { session }));
    assert.equal(getMoneySplit(await month(DEC)).collected.total, before);
  });

  it("brings a recent saved report up to date when it is opened and overnight, but leaves an old one alone", async () => {
    await businessReportService.generateSummary("monthly", DEC);
    const Summary = mongoose.model("BusinessReportSummary");
    const stale = () => Summary.updateMany({}, { generatedAt: new Date("2027-01-01T00:20:00Z") });
    await stale();
    await order({ createdAt: DEC, status: "completed", completedAt: new Date("2026-12-28T10:00:00Z") });

    assert.equal((await businessReportService.getSummary("monthly", "2026-12", new Date("2027-08-01T10:00:00Z"))).orders.revenue, 0);
    assert.equal((await businessReportService.getSummary("monthly", "2026-12", JAN)).orders.revenue, 3000);

    await order({ createdAt: DEC, status: "completed", completedAt: DEC });
    await stale();
    await runBusinessReportRefresh(JAN);
    assert.equal((await Summary.findOne()).orders.revenue, 6000);
    assert.equal(await businessReportService.getSummary("monthly", "2020-01", JAN), null);
  });

  it("puts the split in the email and the PDF, and both still work for a report without it", async () => {
    await visit({ status: "completed" });
    const summary = await month(DEC);
    await emailService.sendBusinessReportEmail("Mesečni", "decembar", summary);
    assert.match(sent[0].html, /Naplaćeno \(umanjeno za povraćaje\)/);
    const { money: _money, ...old } = summary;
    assert.equal(getMoneySplit(old), null);
    assert.equal(getReportTotals(old).appointments, 3000);
    await emailService.sendBusinessReportEmail("Mesečni", "decembar", old);
    assert.doesNotMatch(sent[1].html, /umanjeno za povraćaje/);
    assert.ok((await generateBusinessReportPdf("Mesečni", "decembar", old)).length > 1000);
  });

  describe("the email after a treatment", () => {
    const done = (overrides) => visit({ startTime: inDays(-1), status: "completed", ...overrides });
    const googleUrl = "https://g.page/r/salon/review";
    const settings = (input) => siteSettingsService.updateCustomerPolicy({ cardEnabled: false, reviewsEnabled: true, googleReviewUrl: googleUrl, ...input });

    it("asks for a Google review and offers the site form next to it", async () => {
      await settings();
      const employee = await createEmployee({ services: [service._id] });
      await sendAppointmentThanks((await done({ employee }))._id);
      assert.equal(sent[0].to, customer.email);
      assert.ok(sent[0].html.includes(googleUrl));
      assert.ok(sent[0].html.includes(`/usluge/${service.slug}#utisak`));
      assert.ok(sent[0].html.includes("Relaks Masaza"));
    });

    it("points to the site alone when there is no Google link", async () => {
      await settings({ googleReviewUrl: "" });
      await sendAppointmentThanks((await done())._id);
      assert.ok(sent[0].html.includes("#utisak"));
      assert.doesNotMatch(sent[0].html, /Google/);
    });

    it("thanks a regular client every time but asks for a review once in 90 days, even for two at once", async () => {
      await settings();
      const visits = [await done(), await done({ startTime: inDays(-2) })];
      const results = await Promise.all(visits.map((v) => sendAppointmentThanks(v._id)));
      assert.equal(results.filter((r) => r.reviewRequested).length, 1);
      assert.equal(sent.length, 2);
      const later = new Date(Date.now() + 91 * 24 * 60 * 60 * 1000);
      const next = await done({ startTime: new Date(later.getTime() - 60 * 60 * 1000) });
      assert.equal((await sendAppointmentThanks(next._id, { now: later })).reviewRequested, true);
    });

    it("only says thank you when review requests are switched off", async () => {
      await settings({ reviewsEnabled: false });
      assert.deepEqual(await sendAppointmentThanks((await done())._id), { reviewRequested: false });
      assert.doesNotMatch(sent[0].html, /g\.page|utisak"/);
    });

    it("stays silent for an old visit closed late, an unfinished one and a closed account", async () => {
      await settings();
      await sendAppointmentThanks((await done({ startTime: inDays(-9) }))._id);
      await sendAppointmentThanks((await done({ status: "confirmed" }))._id);
      const visitDone = await done();
      await mongoose.model("User").updateOne({ _id: customer._id }, { status: "suspended" });
      await sendAppointmentThanks(visitDone._id);
      assert.equal(sent.length, 0);
    });

    it("refuses a review link that is not https", async () => {
      await assert.rejects(() => settings({ googleReviewUrl: "javascript:alert(1)" }), (error) => error.statusCode === 400);
    });
  });
});
