import { describe, it } from "node:test";
import assert from "node:assert/strict";
import voucherService, { getVoucherState } from "../../../src/services/voucher.service.js";
import voucherRepo from "../../../src/repositories/voucher.repository.js";
import couponRepo from "../../../src/repositories/coupon.repository.js";
import serviceRepo from "../../../src/repositories/service.repository.js";
import eventEmitter from "../../../src/events/event.emitter.js";
import { id } from "../../helpers/factories.js";
import { generateVoucherCode } from "../../../src/utils/voucher.util.js";

const DAY = 24 * 60 * 60 * 1000;
const inDays = (n) => new Date(Date.now() + n * DAY).toISOString().slice(0, 10);

function setup(t, { services = [{ _id: id(), name: "Relaks masaža 60 min", slug: "relaks-masaza" }] } = {}) {
  const state = { coupons: [], vouchers: [], events: [], updatedCoupons: [] };
  t.mock.method(serviceRepo, "findServiceById", async (sid) => services.find((s) => String(s._id) === String(sid)) || null);
  t.mock.method(couponRepo, "createCoupon", async (data) => {
    const created = { ...data, _id: id() };
    state.coupons.push(created);
    return created;
  });
  t.mock.method(couponRepo, "deleteCouponById", async () => ({}));
  t.mock.method(couponRepo, "updateCouponById", async (cid, data) => {
    state.updatedCoupons.push({ cid, data });
    return {};
  });
  t.mock.method(voucherRepo, "createVoucher", async (data) => {
    const created = { ...data, _id: id(), createdAt: new Date() };
    state.vouchers.push(created);
    return created;
  });
  t.mock.method(eventEmitter, "emit", (name, payload) => {
    state.events.push({ name, payload });
    return true;
  });
  return { state, services };
}

describe("voucher.service", () => {
  describe("createVoucher - free treatment", () => {
    it("mints a single-use 100% coupon limited to the chosen services, never for shop products", async (t) => {
      const { state, services } = setup(t);
      await voucherService.createVoucher({ kind: "service", recipientEmail: "Ana@Example.com", services: [String(services[0]._id)], amountPaid: 4500, validUntil: inDays(60) }, id());

      const c = state.coupons[0];
      assert.equal(c.origin, "voucher");
      assert.equal(c.discountType, "percentage");
      assert.equal(c.discountValue, 100);
      assert.equal(c.maxUses, 1);
      assert.equal(c.maxUsesPerUser, 1);
      assert.equal(c.hasBalance, false);
      assert.deepEqual(c.applicableServices, [services[0]._id]);
      assert.equal(c.productDiscount, null);
      assert.match(c.code, /^VAUCER-[A-Z2-9]{6}$/);
    });

    it("stores who it is for, what was paid and a readable label, with the email lowercased", async (t) => {
      const { state, services } = setup(t);
      await voucherService.createVoucher(
        { kind: "service", recipientEmail: "Ana@Example.com", recipientName: " Ana ", buyerName: "Milan", services: [String(services[0]._id)], amountPaid: 4500, paymentNote: "gotovina", validUntil: inDays(60) },
        id()
      );
      const v = state.vouchers[0];
      assert.equal(v.recipientEmail, "ana@example.com");
      assert.equal(v.recipientName, "Ana");
      assert.equal(v.label, "Relaks masaža 60 min");
      assert.equal(v.amountPaid, 4500);
      assert.equal(v.code, state.coupons[0].code);
    });

    it("emits voucher:issued with a direct booking link slug when exactly one service is covered", async (t) => {
      const { state, services } = setup(t);
      await voucherService.createVoucher({ kind: "service", recipientEmail: "ana@example.com", services: [String(services[0]._id)], amountPaid: 0, validUntil: inDays(30) }, id());

      const evt = state.events.find((e) => e.name === "voucher:issued");
      assert.ok(evt);
      assert.equal(evt.payload.email, "ana@example.com");
      assert.equal(evt.payload.serviceSlug, "relaks-masaza");
      assert.equal(evt.payload.code, state.coupons[0].code);
    });

    it("has no single service link when several are covered", async (t) => {
      const two = [{ _id: id(), name: "A", slug: "a" }, { _id: id(), name: "B", slug: "b" }];
      const { state } = setup(t, { services: two });
      await voucherService.createVoucher({ kind: "service", recipientEmail: "ana@example.com", services: two.map((s) => String(s._id)), amountPaid: 100, validUntil: inDays(30) }, id());
      assert.equal(state.events[0].payload.serviceSlug, null);
      assert.equal(state.vouchers[0].label, "A / B");
    });

    it("requires at least one service, and rejects an unknown one", async (t) => {
      const { state } = setup(t);
      await assert.rejects(() => voucherService.createVoucher({ kind: "service", recipientEmail: "a@b.rs", services: [], amountPaid: 0 }, id()), (e) => e.statusCode === 400);
      await assert.rejects(() => voucherService.createVoucher({ kind: "service", recipientEmail: "a@b.rs", services: [String(id())], amountPaid: 0 }, id()), (e) => e.statusCode === 404);
      assert.equal(state.coupons.length, 0); // nothing minted for a rejected request
    });
  });

  describe("createVoucher - amount", () => {
    it("mints a coupon with a balance: fixed value, no use limits, valid for any service", async (t) => {
      const { state } = setup(t);
      await voucherService.createVoucher({ kind: "amount", recipientEmail: "ana@example.com", amount: 5000, amountPaid: 5000, validUntil: inDays(90) }, id());

      const c = state.coupons[0];
      assert.equal(c.discountType, "fixed");
      assert.equal(c.discountValue, 5000);
      assert.equal(c.hasBalance, true);
      assert.equal(c.maxUses, null);
      assert.equal(c.maxUsesPerUser, null);
      assert.deepEqual(c.applicableServices, []);
      assert.equal(c.productDiscount, null);
      assert.equal(state.vouchers[0].amount, 5000);
      assert.equal(state.events[0].payload.serviceSlug, null);
    });

    it("rejects a zero or missing amount", async (t) => {
      setup(t);
      await assert.rejects(() => voucherService.createVoucher({ kind: "amount", recipientEmail: "a@b.rs", amount: 0, amountPaid: 0 }, id()), (e) => e.statusCode === 400);
      await assert.rejects(() => voucherService.createVoucher({ kind: "amount", recipientEmail: "a@b.rs", amountPaid: 0 }, id()), (e) => e.statusCode === 400);
    });
  });

  describe("createVoucher - common rules", () => {
    it("defaults to 90 days and allows a gift (paid 0)", async (t) => {
      const { state } = setup(t);
      await voucherService.createVoucher({ kind: "amount", recipientEmail: "a@b.rs", amount: 1000, amountPaid: 0 }, id());
      const days = (state.vouchers[0].validUntil.getTime() - Date.now()) / DAY;
      assert.ok(days > 89 && days < 91.1, `got ${days}`);
      assert.equal(state.vouchers[0].amountPaid, 0);
    });

    it("rejects a past expiry, an expiry beyond 3 years, a negative payment and a missing email", async (t) => {
      setup(t);
      const base = { kind: "amount", recipientEmail: "a@b.rs", amount: 1000, amountPaid: 1000 };
      await assert.rejects(() => voucherService.createVoucher({ ...base, validUntil: inDays(-2) }, id()), (e) => e.statusCode === 400);
      await assert.rejects(() => voucherService.createVoucher({ ...base, validUntil: inDays(365 * 4) }, id()), (e) => e.statusCode === 400);
      await assert.rejects(() => voucherService.createVoucher({ ...base, amountPaid: -1 }, id()), (e) => e.statusCode === 400);
      await assert.rejects(() => voucherService.createVoucher({ ...base, recipientEmail: "" }, id()), (e) => e.statusCode === 400);
      await assert.rejects(() => voucherService.createVoucher({ ...base, kind: "bogus" }, id()), (e) => e.statusCode === 400);
    });

    it("removes the minted coupon again when saving the voucher fails (no orphan coupon)", async (t) => {
      setup(t);
      t.mock.method(voucherRepo, "createVoucher", async () => { throw new Error("db down"); });
      const delMock = t.mock.method(couponRepo, "deleteCouponById", async () => ({}));
      await assert.rejects(() => voucherService.createVoucher({ kind: "amount", recipientEmail: "a@b.rs", amount: 1000, amountPaid: 1000 }, id()), /db down/);
      assert.equal(delMock.mock.calls.length, 1);
    });

    it("retries when the generated code collides, gives up after a few collisions", async (t) => {
      const { state } = setup(t);
      let n = 0;
      t.mock.method(couponRepo, "createCoupon", async (data) => {
        if (n++ < 2) throw Object.assign(new Error("dup"), { code: 11000 });
        const created = { ...data, _id: id() };
        state.coupons.push(created);
        return created;
      });
      await voucherService.createVoucher({ kind: "amount", recipientEmail: "a@b.rs", amount: 1000, amountPaid: 1000 }, id());
      assert.equal(state.coupons.length, 1);

      t.mock.method(couponRepo, "createCoupon", async () => { throw Object.assign(new Error("dup"), { code: 11000 }); });
      await assert.rejects(() => voucherService.createVoucher({ kind: "amount", recipientEmail: "a@b.rs", amount: 1000, amountPaid: 1000 }, id()), /jedinstven kod/);
    });
  });

  describe("getVoucherState", () => {
    const future = new Date(Date.now() + 30 * DAY);
    const amountVoucher = (coupon, extra = {}) => ({ kind: "amount", amount: 5000, status: "active", validUntil: future, coupon: { hasBalance: true, discountValue: 5000, usedCount: 0, usageHistory: [], ...coupon }, ...extra });

    it("covers every state", () => {
      assert.equal(getVoucherState(amountVoucher({})), "active");
      assert.equal(getVoucherState(amountVoucher({ usageHistory: [{ discountAmount: 1500 }] })), "partly_used");
      assert.equal(getVoucherState(amountVoucher({ usageHistory: [{ discountAmount: 5000 }] })), "used");
      assert.equal(getVoucherState(amountVoucher({}, { validUntil: new Date(Date.now() - DAY) })), "expired");
      assert.equal(getVoucherState(amountVoucher({}, { status: "cancelled" })), "cancelled");
      assert.equal(getVoucherState({ kind: "service", status: "active", validUntil: future, coupon: { usedCount: 1 } }), "used");
      assert.equal(getVoucherState({ kind: "service", status: "active", validUntil: future, coupon: { usedCount: 0 } }), "active");
    });

    it("a fully spent voucher is 'used' even after its expiry date, cancelled beats everything", () => {
      assert.equal(getVoucherState(amountVoucher({ usageHistory: [{ discountAmount: 5000 }] }, { validUntil: new Date(Date.now() - DAY) })), "used");
      assert.equal(getVoucherState(amountVoucher({ usageHistory: [{ discountAmount: 5000 }] }, { status: "cancelled" })), "cancelled");
    });
  });

  describe("cancelVoucher / resendVoucher", () => {
    const stored = (over = {}, coupon = {}) => ({ _id: id(), kind: "service", status: "active", code: "VAUCER-AAAAAA", label: "x", recipientEmail: "a@b.rs", validUntil: new Date(Date.now() + 30 * DAY), services: [], coupon: { _id: id(), usedCount: 0, usageHistory: [], ...coupon }, ...over });

    it("switches the coupon off and marks the voucher cancelled", async (t) => {
      const { state } = setup(t);
      const v = stored();
      t.mock.method(voucherRepo, "findVoucherById", async () => v);
      const upd = t.mock.method(voucherRepo, "updateVoucherById", async (_id, data) => ({ ...v, ...data }));

      const result = await voucherService.cancelVoucher(v._id, id(), "uplata vraćena");

      assert.deepEqual(state.updatedCoupons[0].data, { isActive: false });
      assert.equal(upd.mock.calls[0].arguments[1].status, "cancelled");
      assert.equal(result.cancelNote, "uplata vraćena");
    });

    it("refuses to cancel twice, or a free-treatment voucher that was already used", async (t) => {
      setup(t);
      t.mock.method(voucherRepo, "findVoucherById", async () => stored({ status: "cancelled" }));
      await assert.rejects(() => voucherService.cancelVoucher(id(), id()), (e) => e.statusCode === 409);

      t.mock.method(voucherRepo, "findVoucherById", async () => stored({}, { usedCount: 1 }));
      await assert.rejects(() => voucherService.cancelVoucher(id(), id()), (e) => e.statusCode === 409);
    });

    it("an amount voucher that is partly spent can still be cancelled (the rest is stopped)", async (t) => {
      setup(t);
      t.mock.method(voucherRepo, "findVoucherById", async () => stored({ kind: "amount", amount: 5000 }, { hasBalance: true, discountValue: 5000, usedCount: 1, usageHistory: [{ discountAmount: 1500 }] }));
      t.mock.method(voucherRepo, "updateVoucherById", async () => ({}));
      await voucherService.cancelVoucher(id(), id());
    });

    it("resend emits the same event again, but not for a cancelled or used voucher", async (t) => {
      const { state } = setup(t);
      t.mock.method(voucherRepo, "findVoucherById", async () => stored());
      await voucherService.resendVoucher(id());
      assert.equal(state.events.filter((e) => e.name === "voucher:issued").length, 1);

      t.mock.method(voucherRepo, "findVoucherById", async () => stored({ status: "cancelled" }));
      await assert.rejects(() => voucherService.resendVoucher(id()), (e) => e.statusCode === 409);
      t.mock.method(voucherRepo, "findVoucherById", async () => null);
      await assert.rejects(() => voucherService.resendVoucher(id()), (e) => e.statusCode === 404);
    });
  });

  describe("listVouchers", () => {
    it("shows state, remaining amount and who it is for", async (t) => {
      const now = Date.now();
      t.mock.method(voucherRepo, "findVouchers", async () => ({
        data: [
          { _id: id(), kind: "amount", amount: 5000, status: "active", code: "VAUCER-AAAAAA", label: "Vaučer", recipientEmail: "a@b.rs", recipientName: "Ana", amountPaid: 5000, validUntil: new Date(now + 30 * DAY), sentAt: new Date(), coupon: { _id: id(), hasBalance: true, discountValue: 5000, usageHistory: [{ discountAmount: 1500 }] } },
          { _id: id(), kind: "service", status: "active", code: "VAUCER-BBBBBB", label: "Masaža", recipientEmail: "c@d.rs", amountPaid: 0, validUntil: new Date(now + 30 * DAY), sentAt: null, coupon: { _id: id(), usedCount: 0 } },
        ],
        total: 2, page: 1, limit: 10, totalPages: 1,
      }));
      const { data } = await voucherService.listVouchers({});
      assert.equal(data[0].primalac, "Ana (a@b.rs)");
      assert.equal(data[0].status, "Delimično iskorišćen");
      assert.match(data[0].preostalo, /3\D?500/);
      assert.equal(data[1].preostalo, "-");
      assert.equal(data[1].poslato, "nije");
    });
  });
});

describe("voucher.util", () => {
  it("makes short, readable codes that fit the 32-character ?code= limit", () => {
    const seen = new Set();
    for (let i = 0; i < 200; i++) {
      const code = generateVoucherCode();
      assert.match(code, /^VAUCER-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
      assert.ok(code.length <= 32);
      seen.add(code);
    }
    assert.ok(seen.size > 190);
  });
});
