import { describe, it } from "node:test";
import assert from "node:assert/strict";
import emailProvider from "../../../src/integrations/email/email.provider.js";
import emailService from "../../../src/services/email.service.js";
import { buildLink } from "../../../src/utils/link.builder.js";
import * as reportRepo from "../../../src/repositories/business-report.repository.js";
import PackagePurchase from "../../../src/models/package-purchase.model.js";
import Appointment from "../../../src/models/appointment.model.js";
import Coupon from "../../../src/models/coupon.model.js";
import Voucher from "../../../src/models/voucher.model.js";

const capture = (t) => {
  const sent = [];
  t.mock.method(emailProvider, "sendEmail", async (msg) => { sent.push(msg); return { messageId: "t" }; });
  return sent;
};

describe("voucher email", () => {
  const base = { email: "ana@example.com", recipientName: "Ana", buyerName: "Milan", message: "Srećan Božić", label: "Relaks masaža 60 min", kind: "service", code: "VAUCER-ABC234", validUntil: new Date("2027-03-01T12:00:00Z") };

  it("links straight to the booking of the covered service with the code already in the URL", async (t) => {
    const sent = capture(t);
    await emailService.sendVoucherEmail({ ...base, serviceSlug: "relaks-masaza" });

    assert.equal(sent[0].to, "ana@example.com");
    assert.match(sent[0].html, /\/zakazivanje\/relaks-masaza\?code=VAUCER-ABC234/);
    assert.ok(sent[0].html.includes("VAUCER-ABC234"));
    assert.ok(sent[0].html.includes("Relaks masaža 60 min"));
  });

  it("falls back to the services page (code still carried) when no single service is covered", async (t) => {
    const sent = capture(t);
    await emailService.sendVoucherEmail({ ...base, kind: "amount", label: "Vaučer u vrednosti od 5000 RSD", serviceSlug: null });
    assert.match(sent[0].html, /\/usluge\?code=VAUCER-ABC234/);
    assert.match(sent[0].html, /ostatak ostaje/); // the amount voucher explains the leftover rule
    assert.match(sent[0].html, /Vaučer u vrednosti/);
  });

  it("escapes what the admin typed (names, message) exactly once", async (t) => {
    const sent = capture(t);
    await emailService.sendVoucherEmail({ ...base, recipientName: "Ana <b>x</b>", buyerName: "M<i>", message: "<script>alert(1)</script>" });
    assert.ok(!sent[0].html.includes("<script>alert(1)</script>"));
    assert.ok(!sent[0].html.includes("<i>"));
    assert.ok(sent[0].html.includes("&lt;script&gt;"));
    assert.ok(!sent[0].html.includes("&amp;lt;")); // no double escaping in the heading
  });

  it("works without the optional parts", async (t) => {
    const sent = capture(t);
    await emailService.sendVoucherEmail({ ...base, recipientName: "", buyerName: "", message: "" });
    assert.match(sent[0].html, /Zdravo!/);
    assert.match(sent[0].html, /Pripremili smo za vas mali poklon/);
    assert.ok(!sent[0].html.includes("„")); // no empty quote block when there is no personal message
  });

  it("buildLink('booking') produces the same path the booking page really has", () => {
    assert.match(buildLink("booking", { slug: "relaks-masaza" }, { query: { code: "X1" } }), /\/zakazivanje\/relaks-masaza\?code=X1$/);
  });
});

describe("voucher email - design", () => {
  it("has the banner (decoration only), the code card, the steps and the button", async (t) => {
    const sent = capture(t);
    await emailService.sendVoucherEmail({ email: "a@b.rs", recipientName: "Ana", label: "Masaža", kind: "service", code: "VAUCER-ABC234", validUntil: new Date("2027-03-01T12:00:00Z"), serviceSlug: "masaza" });
    const html = sent[0].html;
    assert.match(html, /\/email\/voucher-banner\.png/);
    assert.match(html, /Zdravo, Ana!/);
    assert.match(html, /Kako do tretmana/);
    assert.match(html, /Zakažite svoj termin/);
    assert.match(html, /Vaučer za uslugu/);
  });
});

describe("business report - vouchers are paid for, not a discount", () => {
  const stub = (t, model, rows) => {
    const pipelines = [];
    t.mock.method(model, "aggregate", async (pipeline) => { pipelines.push(pipeline); return Array.isArray(rows) ? rows : rows(pipeline); });
    return pipelines;
  };

  it("aggregateCoupons leaves voucher coupons out of redemptions and 'discount given'", async (t) => {
    const pipelines = stub(t, Coupon, []);
    await reportRepo.aggregateCoupons(new Date("2026-12-01"), new Date("2027-01-01"));
    assert.deepEqual(pipelines[0][0], { $match: { origin: { $ne: "voucher" } } });
  });

  it("aggregatePackages sums voucher-paid discounts apart from real discounts", async (t) => {
    const pipelines = stub(t, PackagePurchase, (pipeline) => {
      const group = pipeline.find((s) => s.$group);
      return group?.$group?._id === null && group.$group.grossValue
        ? [{ total: 1, revenue: 3000, grossValue: 5000, discountTotal: 500, voucherCovered: 1500, couponPurchases: 0, sessionsSold: 3 }]
        : [];
    });
    stub(t, Appointment, []); // sessions redeemed in the period
    const result = await reportRepo.aggregatePackages(new Date("2026-12-01"), new Date("2027-01-01"));

    assert.equal(result.discountTotal, 500);
    assert.equal(result.voucherCovered, 1500);
    const totalsPipeline = pipelines.find((p) => p.some((s) => s.$group?.grossValue || s.$group?.discountTotal));
    const lookup = totalsPipeline.find((s) => s.$lookup);
    assert.equal(lookup.$lookup.from, "coupons");
    const group = totalsPipeline.find((s) => s.$group).$group;
    // a voucher-paid package is not counted as "bought with a coupon" either
    assert.ok(JSON.stringify(group.discountTotal).includes("$viaVoucher"));
    assert.ok(JSON.stringify(group.voucherCovered).includes("$viaVoucher"));
    assert.ok(JSON.stringify(group.couponPurchases).includes("$viaVoucher"));
  });

  it("aggregateVouchers counts money taken in for vouchers ISSUED in the period, cancelled ones left out", async (t) => {
    const voucherPipes = stub(t, Voucher, [{ count: 3, paid: 9000, paidCount: 2 }]);
    stub(t, Coupon, [{ count: 4, value: 6500 }]);

    const result = await reportRepo.aggregateVouchers(new Date("2026-12-01"), new Date("2027-01-01"));

    assert.deepEqual(result, { issuedCount: 3, paidCount: 2, paid: 9000, redeemedCount: 4, redeemedValue: 6500 });
    assert.deepEqual(voucherPipes[0][0].$match.status, { $ne: "cancelled" });
    assert.ok(voucherPipes[0][0].$match.createdAt.$gte instanceof Date);
  });

  it("aggregateVouchers reads zeros, not NaN, for a quiet period", async (t) => {
    stub(t, Voucher, []);
    stub(t, Coupon, []);
    assert.deepEqual(await reportRepo.aggregateVouchers(new Date(), new Date()), { issuedCount: 0, paidCount: 0, paid: 0, redeemedCount: 0, redeemedValue: 0 });
  });
});
