import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createTestApp, closeTestApp, clearTestDatabase } from "../setup/test-app.js";
import { signIn, waitFor } from "../../helpers/actors.js";
import { createAppointment, createCustomer, createEmployee, createPackage, createPackagePurchase, createPartner, createService } from "../../helpers/world.js";
import "../../../src/events/listeners/commission.listener.js";
import Appointment from "../../../src/models/appointment.model.js";
import CommissionEntry from "../../../src/models/commission-entry.model.js";
import Coupon from "../../../src/models/coupon.model.js";
import PackagePurchase from "../../../src/models/package-purchase.model.js";
import PayoutRequest from "../../../src/models/payout-request.model.js";
import Voucher from "../../../src/models/voucher.model.js";

describe("packages, payouts and vouchers in the admin panel (HTTP)", () => {
  let app;
  let admin;

  before(async () => {
    app = await createTestApp();
  });
  after(async () => {
    await closeTestApp();
  });
  afterEach(async () => {
    await clearTestDatabase();
  });

  describe("a package sold to a customer", () => {
    let customer;
    let service;
    let pkg;

    async function setUp() {
      admin = await signIn(app, "admin");
      customer = await createCustomer();
      service = await createService();
      pkg = await createPackage(service);
    }
    const sale = (overrides = {}) => ({ userId: String(customer._id), packageId: String(pkg._id), ...overrides });
    const sold = (overrides = {}) => createPackagePurchase({ user: customer, pkg, service, admin: admin.user, ...overrides });

    it("is recorded at list price with all sessions unused", async () => {
      await setUp();
      const res = await admin.post("/admin/kupljeni-paketi", sale({ notes: "Gotovina" }));
      const purchase = await PackagePurchase.findOne();
      assert.equal(res.headers.location, `/admin/kupljeni-paketi/detalji/${purchase._id}`);
      assert.equal(purchase.pricePaid, 8000);
      assert.equal(purchase.items[0].sessionsTotal, 3);
      assert.equal(purchase.items[0].sessionsUsed, 0);
      assert.equal(purchase.items[0].unitPrice, 3000);
      assert.equal(String(purchase.purchasedBy), String(admin.user._id));
    });

    it("previews a coupon without spending it, then spends it on the sale and gives it back on cancel", async () => {
      await setUp();
      const partner = await createPartner({ commissionRateServices: 10 });
      const coupon = await Coupon.create({ code: "PAKET20", discountType: "percentage", discountValue: 20, partner: partner._id });

      const preview = await admin.post("/admin/kupljeni-paketi/proveri-kupon", { code: "PAKET20", packageId: String(pkg._id), userId: String(customer._id) });
      assert.equal(preview.body.finalPrice, 6400);
      assert.equal((await Coupon.findById(coupon._id)).usedCount, 0);

      await admin.post("/admin/kupljeni-paketi", sale({ couponCode: "PAKET20" }));
      const purchase = await PackagePurchase.findOne();
      assert.equal(purchase.discountApplied, 1600);
      assert.equal(purchase.pricePaid, 6400);
      assert.equal((await Coupon.findById(coupon._id)).usedCount, 1);
      const entry = await waitFor(() => CommissionEntry.findOne({ status: "earned" }), "provizija partnera");
      assert.equal(entry.amount, 640);

      await admin.put(`/admin/kupljeni-paketi/${purchase._id}/otkazi`);
      assert.equal((await PackagePurchase.findById(purchase._id)).status, "cancelled");
      assert.equal((await Coupon.findById(coupon._id)).usedCount, 0);
      await waitFor(() => CommissionEntry.findOne({ status: "reversed" }), "ponistena provizija");
    });

    it("does not give the coupon back when some sessions were already used", async () => {
      await setUp();
      const coupon = await Coupon.create({ code: "PAKET20", discountType: "percentage", discountValue: 20 });
      await admin.post("/admin/kupljeni-paketi", sale({ couponCode: "PAKET20" }));
      const purchase = await PackagePurchase.findOne();
      await PackagePurchase.updateOne({ _id: purchase._id }, { "items.0.sessionsUsed": 1 });

      await admin.put(`/admin/kupljeni-paketi/${purchase._id}/otkazi`);
      assert.equal((await Coupon.findById(coupon._id)).usedCount, 1);
    });

    it("is refused with a readable form for bad input", async () => {
      await setUp();
      for (const wrong of [sale({ userId: "" }), sale({ packageId: "abc" }), sale({ pricePaid: "-1" }), sale({ couponCode: "NEMA" }), sale({ packageId: String(customer._id) })]) {
        const res = await admin.post("/admin/kupljeni-paketi", wrong);
        assert.ok([400, 404].includes(res.status), `status ${res.status}`);
        assert.match(res.text, /<form/);
      }
      assert.equal(await PackagePurchase.countDocuments(), 0);
    });

    it("cannot be cancelled or deleted while a booked appointment still uses it", async () => {
      await setUp();
      const purchase = await sold();
      const appointment = await createAppointment({ user: customer, service, packagePurchase: purchase._id });

      await admin.put(`/admin/kupljeni-paketi/${purchase._id}/otkazi`);
      await admin.delete(`/admin/kupljeni-paketi/${purchase._id}`);
      assert.equal((await PackagePurchase.findById(purchase._id)).status, "active");

      await Appointment.updateOne({ _id: appointment._id }, { status: "cancelled" });
      await admin.delete(`/admin/kupljeni-paketi/${purchase._id}`);
      assert.equal(await PackagePurchase.countDocuments(), 0);
    });

    it("lets the admin move the expiry date and rejects a wrong one", async () => {
      await setUp();
      const purchase = await sold();
      await admin.put(`/admin/kupljeni-paketi/${purchase._id}`, { expiresAt: "2030-05-01", notes: "Produzeno" });
      const saved = await PackagePurchase.findById(purchase._id);
      assert.equal(saved.expiresAt.toISOString().slice(0, 4), "2030");
      assert.equal(saved.notes, "Produzeno");

      const res = await admin.put(`/admin/kupljeni-paketi/${purchase._id}`, { expiresAt: "juce" });
      assert.equal(res.status, 400);
    });

    it("works the same through the API", async () => {
      await setUp();
      const api = await admin.api();
      const created = await api.post("/admin/package-purchases", sale({ pricePaid: 7000 }));
      assert.ok([200, 201].includes(created.status), JSON.stringify(created.body));
      const id = created.body.data.id;
      assert.equal((await PackagePurchase.findById(id)).pricePaid, 7000);

      await Coupon.create({ code: "POLA", discountType: "percentage", discountValue: 50 });
      const check = await api.post("/admin/package-purchases/check-coupon", { code: "POLA", packageId: String(pkg._id) });
      assert.equal(check.status, 200);
      assert.equal((await api.post("/admin/package-purchases/check-coupon", { code: "NEMA", packageId: String(pkg._id) })).status >= 400, true);

      assert.equal((await api.put(`/admin/package-purchases/${id}`, { notes: "Izmena" })).status, 200);
      assert.equal((await api.put(`/admin/package-purchases/${id}/cancel`, {})).status, 200);
      assert.equal((await api.delete(`/admin/package-purchases/${id}`)).status, 200);
      assert.equal((await api.get(`/admin/package-purchases/${id}`)).status, 404);
    });
  });

  describe("payouts", () => {
    async function earner(type, earned = 1000) {
      const doc = type === "employee" ? await createEmployee() : await createPartner();
      await CommissionEntry.create({ earnerType: type, [type]: doc._id, sourceType: "order", baseValue: 10000, rate: 10, amount: earned, status: "earned" });
      return doc;
    }

    for (const type of ["employee", "partner"]) {
      it(`moves a request of one ${type} from requested to approved to paid, and never pays twice`, async () => {
        admin = await signIn(app, "admin");
        const doc = await earner(type);
        const request = await PayoutRequest.create({ earnerType: type, [type]: doc._id, amount: 600 });
        const act = (action) => admin.put(`/admin/isplate/${request._id}/${action}`);

        await act("odobri");
        assert.equal((await PayoutRequest.findById(request._id)).status, "approved");
        await Promise.all([act("isplati"), act("isplati")]);
        const paid = await PayoutRequest.findById(request._id);
        assert.equal(paid.status, "paid");
        assert.ok(paid.paidAt);

        await act("odbij");
        await act("odobri");
        assert.equal((await PayoutRequest.findById(request._id)).status, "paid");
      });
    }

    it("frees the money of a rejected request", async () => {
      admin = await signIn(app, "admin");
      const partner = await earner("partner");
      const request = await PayoutRequest.create({ earnerType: "partner", partner: partner._id, amount: 1000 });
      const direct = () => admin.post("/admin/isplate/direktno", { earnerType: "partner", earnerId: String(partner._id), amount: "1000" });

      await direct();
      assert.equal(await PayoutRequest.countDocuments({ status: "paid" }), 0, "novac je rezervisan zahtevom");
      await admin.put(`/admin/isplate/${request._id}/odbij`, { reason: "Pogresan racun" });
      assert.equal((await PayoutRequest.findById(request._id)).adminNote, "Pogresan racun");
      await direct();
      assert.equal(await PayoutRequest.countDocuments({ status: "paid" }), 1);
    });

    it("never pays out more than was earned, however many clicks arrive together", async () => {
      admin = await signIn(app, "admin");
      const employee = await earner("employee");
      const pay = (amount) => admin.post("/admin/isplate/direktno", { earnerType: "employee", earnerId: String(employee._id), amount: String(amount) });

      await pay(1001);
      await pay(0);
      await pay(-50);
      assert.equal(await PayoutRequest.countDocuments({ status: "paid" }), 0);

      await Promise.all([pay(700), pay(700), pay(700)]);
      const paid = await PayoutRequest.find({ status: "paid" });
      assert.ok(paid.reduce((sum, p) => sum + p.amount, 0) <= 1000);
    });
  });

  describe("gift vouchers", () => {
    const form = (overrides = {}) => ({ recipientEmail: "primalac@example.com", kind: "amount", amount: "3000", amountPaid: "3000", ...overrides });

    it("creates the voucher together with a working coupon", async () => {
      admin = await signIn(app, "admin");
      const res = await admin.post("/admin/vauceri", form());
      const voucher = await Voucher.findOne().populate("coupon");
      assert.equal(res.headers.location, `/admin/vauceri/detalji/${voucher._id}`);
      assert.equal(voucher.coupon.hasBalance, true);
      assert.equal(voucher.coupon.discountValue, 3000);
      assert.equal(voucher.coupon.origin, "voucher");
    });

    it("covers exactly the chosen service, once", async () => {
      admin = await signIn(app, "admin");
      const service = await createService();
      await admin.post("/admin/vauceri", form({ kind: "service", amount: "", services: [String(service._id)] }));
      const { coupon } = await Voucher.findOne().populate("coupon");
      assert.equal(coupon.discountValue, 100);
      assert.equal(coupon.maxUses, 1);
      assert.deepEqual(coupon.applicableServices.map(String), [String(service._id)]);
    });

    it("REGRESSION: accepts the services the way the browser form sends them (an empty value comes first)", async () => {
      admin = await signIn(app, "admin");
      const service = await createService();
      const res = await admin.post("/admin/vauceri", form({ kind: "service", amount: "", amountPaid: "2000", services: ["", String(service._id)] }));
      const voucher = await Voucher.findOne();
      assert.equal(res.headers.location, `/admin/vauceri/detalji/${voucher?._id}`);
      assert.deepEqual(voucher.services.map(String), [String(service._id)]);
      assert.equal(voucher.amountPaid, 2000);

      const none = await admin.post("/admin/vauceri", form({ kind: "service", amount: "", services: "" }));
      assert.equal(none.status, 400);
      assert.match(none.text, /Izaberite bar jednu uslugu/);
    });

    it("saves neither voucher nor coupon for a wrong form", async () => {
      admin = await signIn(app, "admin");
      for (const wrong of [form({ recipientEmail: "nije" }), form({ kind: "x" }), form({ amount: "0" }), form({ amountPaid: "-1" }), form({ kind: "service", services: [] }), form({ validUntil: "2020-01-01" }), form({ validUntil: "2099-01-01" })]) {
        const res = await admin.post("/admin/vauceri", wrong);
        assert.equal(res.status, 400, JSON.stringify(wrong));
      }
      assert.equal(await Voucher.countDocuments(), 0);
      assert.equal(await Coupon.countDocuments(), 0);
    });

    it("stops working when cancelled, and cannot be cancelled or resent again", async () => {
      admin = await signIn(app, "admin");
      await admin.post("/admin/vauceri", form());
      const voucher = await Voucher.findOne();
      await admin.post(`/admin/vauceri/${voucher._id}/ponisti`, { note: "Povrat novca" });
      const cancelled = await Voucher.findById(voucher._id).populate("coupon");
      assert.equal(cancelled.status, "cancelled");
      assert.equal(cancelled.cancelNote, "Povrat novca");
      assert.equal(cancelled.coupon.isActive, false);

      await admin.post(`/admin/vauceri/${voucher._id}/ponisti`, { note: "Drugi put" });
      assert.equal((await Voucher.findById(voucher._id)).cancelNote, "Povrat novca");
      assert.equal((await admin.post(`/admin/vauceri/${voucher._id}/posalji`)).status, 302);
    });

    it("cannot be cancelled after the gift service has been used", async () => {
      admin = await signIn(app, "admin");
      const service = await createService();
      await admin.post("/admin/vauceri", form({ kind: "service", services: [String(service._id)] }));
      const voucher = await Voucher.findOne();
      await Coupon.updateOne({ _id: voucher.coupon }, { usedCount: 1 });
      await admin.post(`/admin/vauceri/${voucher._id}/ponisti`);
      assert.equal((await Voucher.findById(voucher._id)).status, "active");
    });
  });
});
