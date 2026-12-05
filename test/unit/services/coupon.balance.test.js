import { describe, it } from "node:test";
import assert from "node:assert/strict";
import couponRepo from "../../../src/repositories/coupon.repository.js";
import Coupon from "../../../src/models/coupon.model.js";
import * as couponService from "../../../src/services/coupon.service.js";
import { buildCoupon, id } from "../../helpers/factories.js";

// a voucher for an AMOUNT: a pot of money spent over several bookings
const buildBalanceCoupon = (overrides = {}) =>
  buildCoupon({
    code: "VAUCER-ABC123",
    discountType: "fixed",
    discountValue: 5000,
    maxUses: null,
    maxUsesPerUser: null,
    hasBalance: true,
    origin: "voucher",
    ...overrides,
  });

const spent = (...amounts) => amounts.map((a) => ({ user: id(), appointment: id(), discountAmount: a, usedAt: new Date() }));

describe("coupon with a balance (voucher)", () => {
  describe("getRemainingBalance", () => {
    it("is value minus every use still recorded", () => {
      assert.equal(couponService.getRemainingBalance(buildBalanceCoupon()), 5000);
      assert.equal(couponService.getRemainingBalance(buildBalanceCoupon({ usageHistory: spent(1500, 1000) })), 2500);
    });

    it("never goes below 0", () => {
      assert.equal(couponService.getRemainingBalance(buildBalanceCoupon({ usageHistory: spent(6000) })), 0);
    });

    it("has no balance figure for an ordinary coupon", () => {
      assert.equal(couponService.getRemainingBalance(buildCoupon()), null);
    });

    it("gives the money back by itself when a use is released (its entry leaves usageHistory)", () => {
      const used = spent(1500, 1000);
      assert.equal(couponService.getRemainingBalance(buildBalanceCoupon({ usageHistory: used })), 2500);
      assert.equal(couponService.getRemainingBalance(buildBalanceCoupon({ usageHistory: [used[0]] })), 3500);
    });
  });

  describe("validateCouponForBooking", () => {
    it("takes the whole price when the balance covers it, and leaves the rest on the voucher", async (t) => {
      t.mock.method(couponRepo, "findCouponByCode", async () => buildBalanceCoupon());
      const result = await couponService.validateCouponForBooking("VAUCER-ABC123", { userId: id(), serviceId: id(), appointmentValue: 4000 });
      assert.equal(result.discountAmount, 4000); // 1000 stays for next time
    });

    it("takes only what is left when the price is higher - the client pays the difference", async (t) => {
      t.mock.method(couponRepo, "findCouponByCode", async () => buildBalanceCoupon({ usageHistory: spent(4000) }));
      const result = await couponService.validateCouponForBooking("VAUCER-ABC123", { userId: id(), serviceId: id(), appointmentValue: 3000 });
      assert.equal(result.discountAmount, 1000);
    });

    it("can be used again and again (no per-user or total use limit) until the balance is gone", async (t) => {
      t.mock.method(couponRepo, "findCouponByCode", async () => buildBalanceCoupon({ usedCount: 7, usageHistory: spent(500, 500, 500, 500, 500, 500, 500) }));
      const countMock = t.mock.method(couponRepo, "countCouponUsagesByUser", async () => 7);
      const result = await couponService.validateCouponForBooking("VAUCER-ABC123", { userId: id(), serviceId: id(), appointmentValue: 1000 });
      assert.equal(result.discountAmount, 1000);
      assert.equal(countMock.mock.calls.length, 0); // maxUsesPerUser is null, so it is never counted
    });

    it("rejects a voucher with nothing left", async (t) => {
      t.mock.method(couponRepo, "findCouponByCode", async () => buildBalanceCoupon({ usageHistory: spent(5000) }));
      await assert.rejects(
        () => couponService.validateCouponForBooking("VAUCER-ABC123", { userId: id(), serviceId: id(), appointmentValue: 3000 }),
        (err) => err.statusCode === 400 && /preostalog iznosa/.test(err.message)
      );
    });

    it("still rejects an expired or deactivated (cancelled) voucher", async (t) => {
      t.mock.method(couponRepo, "findCouponByCode", async () => buildBalanceCoupon({ isActive: false }));
      await assert.rejects(() => couponService.validateCouponForBooking("V", { appointmentValue: 3000 }), (err) => err.statusCode === 400);
      t.mock.method(couponRepo, "findCouponByCode", async () => buildBalanceCoupon({ validUntil: new Date(Date.now() - 864e5) }));
      await assert.rejects(() => couponService.validateCouponForBooking("V", { appointmentValue: 3000 }), (err) => err.statusCode === 400);
    });

    it("never discounts shop orders - a voucher has no productDiscount block", async (t) => {
      t.mock.method(couponRepo, "findCouponByCode", async () => buildBalanceCoupon());
      await assert.rejects(
        () => couponService.validateCouponForOrder("VAUCER-ABC123", { userId: id(), productIds: [id()], orderValue: 3000 }),
        (err) => err.statusCode === 400
      );
    });
  });

  describe("packages", () => {
    it("a voucher for a FREE TREATMENT never turns into a free package (empty applicablePackages means 'every package' on a normal coupon)", async (t) => {
      const free = buildCoupon({ code: "VAUCER-FREE11", discountType: "percentage", discountValue: 100, maxUses: 1, origin: "voucher", hasBalance: false, applicableServices: [id()] });
      t.mock.method(couponRepo, "findCouponByCode", async () => free);
      t.mock.method(couponRepo, "countCouponUsagesByUser", async () => 0);
      await assert.rejects(
        () => couponService.validateCouponForPackagePurchase("VAUCER-FREE11", { userId: id(), packageId: id(), purchaseValue: 20000 }),
        (err) => err.statusCode === 400 && /paketa/.test(err.message)
      );
    });

    it("an amount voucher may be spent on a package an admin records", async (t) => {
      t.mock.method(couponRepo, "findCouponByCode", async () => buildBalanceCoupon());
      const result = await couponService.validateCouponForPackagePurchase("VAUCER-ABC123", { userId: id(), packageId: id(), purchaseValue: 20000 });
      assert.equal(result.discountAmount, 5000);
    });

    it("a wheel coupon is untouched by the voucher rule", async (t) => {
      t.mock.method(couponRepo, "findCouponByCode", async () => buildCoupon({ origin: "wheel", maxUses: 1 }));
      t.mock.method(couponRepo, "countCouponUsagesByUser", async () => 0);
      const result = await couponService.validateCouponForPackagePurchase("TOCAK-AAAAAA", { userId: id(), packageId: id(), purchaseValue: 10000 });
      assert.equal(result.discountAmount, 1000);
    });
  });

  describe("redeemCoupon", () => {
    it("aborts with a clear conflict when the balance no longer fits (a parallel booking spent it first)", async (t) => {
      t.mock.method(couponRepo, "redeemCoupon", async () => null);
      await assert.rejects(
        () => couponService.redeemCoupon(id(), { userId: id(), appointmentId: id(), discountAmount: 3000 }),
        (err) => err.statusCode === 409 && /preostalog iznosa/.test(err.message)
      );
    });
  });

  describe("getCouponUsageOverview", () => {
    it("shows the voucher's value and what is left; an ordinary coupon shows neither", async (t) => {
      const voucher = buildBalanceCoupon({ usedCount: 1, usageHistory: spent(1500) });
      t.mock.method(couponRepo, "findCouponUsageDetails", async () => voucher);
      const overview = await couponService.getCouponUsageOverview(voucher._id.toString());
      assert.ok(overview.summary.vrednostVaucera);
      assert.ok(overview.summary.preostaliIznos);
      assert.match(overview.summary.preostaliIznos, /3\D?500/);

      t.mock.method(couponRepo, "findCouponUsageDetails", async () => buildCoupon({ usageHistory: [] }));
      const plain = await couponService.getCouponUsageOverview(id().toString());
      assert.equal(plain.summary.preostaliIznos, undefined);
    });
  });
});

describe("couponRepo.redeemCoupon - atomic balance guard", () => {
  const capture = (t) => {
    const calls = [];
    t.mock.method(Coupon, "findOneAndUpdate", (filter, update) => {
      calls.push({ filter, update });
      return { lean: async () => ({ ok: true }) };
    });
    return calls;
  };

  it("puts the 'does this still fit' check into the same update that records the use", async (t) => {
    const calls = capture(t);
    await couponRepo.redeemCoupon(id(), { userId: id(), appointmentId: id(), discountAmount: 1200 });

    const { filter, update } = calls[0];
    const guard = filter.$and[1].$or;
    assert.deepEqual(guard[0], { hasBalance: { $ne: true } }); // ordinary coupons are not affected
    // spent so far + this use <= the voucher's value, evaluated by the database
    assert.deepEqual(guard[1].$expr, { $lte: [{ $add: [{ $sum: "$usageHistory.discountAmount" }, 1200] }, "$discountValue"] });
    assert.equal(update.$push.usageHistory.discountAmount, 1200);
  });

  it("keeps the old maxUses guard next to it", async (t) => {
    const calls = capture(t);
    await couponRepo.redeemCoupon(id(), { userId: id(), appointmentId: id(), discountAmount: 100 });
    const maxUses = calls[0].filter.$and[0].$or;
    assert.deepEqual(maxUses[0], { maxUses: null });
    assert.deepEqual(maxUses[1], { $expr: { $lt: ["$usedCount", "$maxUses"] } });
  });
});
