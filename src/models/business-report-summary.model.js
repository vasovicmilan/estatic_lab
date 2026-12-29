import { Schema, model } from "mongoose";

const COUNT_SCHEMA = new Schema({ label: { type: String, required: true }, count: { type: Number, default: 0 }, value: { type: Number, default: 0 } }, { _id: false });

// Cash view of the period, next to the revenue below it: what was really taken in and what is still owed.
// Club membership payments are kept in the club module and are not part of it.
const MONEY_SCHEMA = new Schema(
  {
    collected: {
      orders: { type: Number, default: 0 },
      appointments: { type: Number, default: 0 },
      packages: { type: Number, default: 0 },
      refunds: { type: Number, default: 0 }, // given back in the period, a positive number
      byMethod: [{ _id: false, method: String, value: { type: Number, default: 0 } }], // refunds already subtracted
    },
    expected: {
      orders: { type: Number, default: 0 },
      appointments: { type: Number, default: 0 },
      packages: { type: Number, default: 0 },
      overdue: { type: Number, default: 0 }, // part of the three above: already delivered/done, not paid
    },
  },
  { _id: false }
);

/**
 * One cached snapshot of business metrics for a given period. Deliberately
 * NOT built the way LogSummary is (daily documents aggregated bottom-up into
 * weekly/monthly/yearly) - log analysis reads flat files that can't be
 * queried by date range, so pre-aggregating into daily Mongo docs is the only
 * practical option there. Business metrics already live in MongoDB
 * (Appointment, Order, PackagePurchase, CommissionEntry, Coupon), so each
 * period here is computed directly from those collections for its own exact
 * date range - see business-report.service.js. This document exists purely
 * as a cache/archive (so a report doesn't have to be recomputed to browse
 * history, and so the periodic email has a stable snapshot to send), not as
 * a computation building block for other periods.
 */
const BusinessReportSummarySchema = new Schema(
  {
    periodType: {
      type: String,
      enum: ["daily", "weekly", "monthly", "quarterly", "yearly"],
      required: true,
      index: true,
    },
    // "2026-08-24" (daily) / "2026-W34" (weekly) / "2026-08" (monthly) /
    // "2026-Q3" (quarterly) / "2026" (yearly) - human-meaningful and directly
    // sortable as a string within a periodType, which is all list/lookup
    // needs (no cross-periodType sorting is ever done).
    periodKey: {
      type: String,
      required: true,
      index: true,
    },
    periodStart: { type: Date, required: true },
    periodEnd: { type: Date, required: true },

    appointments: {
      total: { type: Number, default: 0 },
      byStatus: [COUNT_SCHEMA], // label = status, count = how many
      revenue: { type: Number, default: 0 }, // sum of finalPrice for completed appointments
      byService: [COUNT_SCHEMA], // label = service name, count = appointments, value = revenue
      byEmployee: [COUNT_SCHEMA], // label = employee name, count = completed appointments, value = revenue
      noShowRate: { type: Number, default: 0 }, // percentage, 0-100
    },

    orders: {
      total: { type: Number, default: 0 },
      byStatus: [COUNT_SCHEMA],
      revenue: { type: Number, default: 0 }, // completed orders by the day they were COMPLETED, returned goods subtracted
      avgOrderValue: { type: Number, default: 0 },
      byProduct: [COUNT_SCHEMA], // top products by units sold, value = revenue
    },

    // Packages SOLD in the period (cash basis - appointments later paid from a
    // package carry finalPrice 0, so they never add to appointments.revenue).
    // revenue = grossValue - discountTotal. Summaries saved before these fields
    // existed only have totalPurchased + revenue; readers must treat the rest as 0.
    packages: {
      totalPurchased: { type: Number, default: 0 }, // non-cancelled purchases
      revenue: { type: Number, default: 0 }, // sum of pricePaid
      grossValue: { type: Number, default: 0 }, // sum of originalPrice (list value)
      discountTotal: { type: Number, default: 0 }, // sum of discountApplied, vouchers NOT included (they are paid for)
      voucherCovered: { type: Number, default: 0 }, // part of the sold packages paid with a voucher (money counted under vouchers)
      couponPurchases: { type: Number, default: 0 }, // purchases that used a coupon
      sessionsSold: { type: Number, default: 0 }, // sessions contained in the sold packages
      sessionsRedeemed: { type: Number, default: 0 }, // completed appointments paid from a package in the period
      cancelledCount: { type: Number, default: 0 }, // purchases sold in the period but cancelled (excluded above)
      cancelledValue: { type: Number, default: 0 }, // their pricePaid
      byPackage: [COUNT_SCHEMA], // label = package name, count = purchases, value = revenue
    },

    commissions: {
      employeeEarned: { type: Number, default: 0 },
      employeePaid: { type: Number, default: 0 },
      partnerEarned: { type: Number, default: 0 },
      partnerPaid: { type: Number, default: 0 },
    },

    // Vouchers ISSUED in the period (cash basis): `paid` is money taken in, counted in the report total.
    // Summaries saved before vouchers existed have none of this; readers treat it as 0.
    vouchers: {
      issuedCount: { type: Number, default: 0 },
      paidCount: { type: Number, default: 0 },
      paid: { type: Number, default: 0 },
      redeemedCount: { type: Number, default: 0 }, // uses of voucher value in the period (information only)
      redeemedValue: { type: Number, default: 0 },
    },

    coupons: {
      totalRedemptions: { type: Number, default: 0 },
      totalDiscountGiven: { type: Number, default: 0 },
      byCoupon: [COUNT_SCHEMA], // label = code, count = redemptions, value = discount given
    },

    money: { type: MONEY_SCHEMA, default: undefined }, // missing on summaries saved before payments were tracked

    generatedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

// one document per (periodType, periodKey) - re-generating a period overwrites
// its own prior snapshot rather than accumulating duplicates
BusinessReportSummarySchema.index({ periodType: 1, periodKey: 1 }, { unique: true });

export default model("BusinessReportSummary", BusinessReportSummarySchema);
