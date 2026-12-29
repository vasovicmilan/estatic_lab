import BusinessReportSummary from "../models/business-report-summary.model.js";
import Appointment from "../models/appointment.model.js";
import Order from "../models/order.model.js";
import PackagePurchase from "../models/package-purchase.model.js";
import CommissionEntry from "../models/commission-entry.model.js";
import PayoutRequest from "../models/payout-request.model.js";
import Coupon from "../models/coupon.model.js";
import Voucher from "../models/voucher.model.js";
import Payment from "../models/payment.model.js";
import { roundMoney } from "../utils/money.util.js";

const TOP_N = 10; // cap on byService/byEmployee/byProduct/byCoupon breakdown lists

export async function aggregateAppointments(periodStart, periodEnd) {
  const [byStatus, revenueAgg, byService, byEmployee] = await Promise.all([
    Appointment.aggregate([
      { $match: { startTime: { $gte: periodStart, $lt: periodEnd } } },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
    // The period's TOTAL revenue has to come from its own un-limited sum. It used
    // to be derived by adding up the byService rows below, but those are capped at
    // TOP_N (10) - any period with more than 10 distinct services silently
    // under-reported its revenue by whatever the 11th+ services earned.
    // Package-paid appointments are stored with finalPrice 0 (the money was booked
    // when the package was sold - see aggregatePackages), so they add nothing here
    // and nothing is counted twice.
    Appointment.aggregate([
      { $match: { startTime: { $gte: periodStart, $lt: periodEnd }, status: "completed" } },
      { $group: { _id: null, revenue: { $sum: "$finalPrice" } } },
    ]),
    Appointment.aggregate([
      { $match: { startTime: { $gte: periodStart, $lt: periodEnd }, status: "completed" } },
      // by service, not by variant name: many services have a variant called "Standard"
      { $group: { _id: "$service", variantName: { $first: "$variant.name" }, count: { $sum: 1 }, value: { $sum: "$finalPrice" } } },
      { $sort: { value: -1, _id: 1 } },
      { $limit: TOP_N },
      { $lookup: { from: "services", localField: "_id", foreignField: "_id", as: "serviceDoc", pipeline: [{ $project: { name: 1 } }] } },
      // a service deleted since then: fall back to the variant name kept on the appointment
      { $project: { count: 1, value: 1, name: { $ifNull: [{ $first: "$serviceDoc.name" }, "$variantName"] } } },
    ]),
    Appointment.aggregate([
      { $match: { startTime: { $gte: periodStart, $lt: periodEnd }, status: "completed", employee: { $ne: null } } },
      { $lookup: { from: "employees", localField: "employee", foreignField: "_id", as: "employeeDoc" } },
      { $unwind: { path: "$employeeDoc", preserveNullAndEmptyArrays: true } },
      { $lookup: { from: "users", localField: "employeeDoc.userId", foreignField: "_id", as: "userDoc" } },
      { $unwind: { path: "$userDoc", preserveNullAndEmptyArrays: true } },
      {
        $group: {
          _id: "$employee",
          name: { $first: { $concat: [{ $ifNull: ["$userDoc.firstName", "?"] }, " ", { $ifNull: ["$userDoc.lastName", ""] }] } },
          count: { $sum: 1 },
          value: { $sum: "$finalPrice" },
        },
      },
      { $sort: { value: -1 } },
      { $limit: TOP_N },
    ]),
  ]);

  const total = byStatus.reduce((sum, row) => sum + row.count, 0);
  const completedCount = byStatus.find((r) => r._id === "completed")?.count || 0;
  const noShowCount = byStatus.find((r) => r._id === "no_show")?.count || 0;
  const settledCount = completedCount + noShowCount; // no-show rate is meaningless against pending/future appointments
  const revenue = revenueAgg[0]?.revenue || 0;

  return {
    total,
    byStatus: byStatus.map((r) => ({ label: r._id || "unknown", count: r.count })),
    revenue,
    byService: byService.map((r) => ({ label: r.name || "Nepoznata usluga", count: r.count, value: r.value || 0 })),
    byEmployee: byEmployee.map((r) => ({ label: (r.name || "").trim() || "Nepoznat", count: r.count, value: r.value || 0 })),
    noShowRate: settledCount > 0 ? Math.round((noShowCount / settledCount) * 10000) / 100 : 0,
  };
}

// a finished order belongs to the period it was finished in (createdAt only for one without that date)
const completedOrdersIn = (periodStart, periodEnd) => {
  const range = { $gte: periodStart, $lt: periodEnd };
  return { status: "completed", $or: [{ completedAt: range }, { completedAt: null, createdAt: range }] };
};
const KEPT_VALUE = { $subtract: ["$totalPrice", { $ifNull: ["$returnedAmount", 0] }] };

/** `total`/`byStatus` count the orders PLACED in the period; revenue comes from the orders COMPLETED in it. */
export async function aggregateOrders(periodStart, periodEnd) {
  const keptUnits = { $subtract: ["$items.quantity", { $ifNull: ["$items.returnedQuantity", 0] }] };
  const [byStatus, byProduct] = await Promise.all([
    Order.aggregate([{ $match: { createdAt: { $gte: periodStart, $lt: periodEnd } } }, { $group: { _id: "$status", count: { $sum: 1 } } }]),
    Order.aggregate([
      { $match: completedOrdersIn(periodStart, periodEnd) },
      { $unwind: "$items" },
      { $group: { _id: "$items.title", count: { $sum: keptUnits }, value: { $sum: { $multiply: ["$items.price", keptUnits] } } } },
      { $match: { count: { $gt: 0 } } },
      { $sort: { value: -1 } },
      { $limit: TOP_N },
    ]),
  ]);

  const total = byStatus.reduce((sum, row) => sum + row.count, 0);

  const revenueAgg = await Order.aggregate([
    { $match: completedOrdersIn(periodStart, periodEnd) },
    { $group: { _id: null, count: { $sum: 1 }, revenue: { $sum: KEPT_VALUE } } },
  ]);
  const revenue = revenueAgg[0]?.revenue || 0;
  const completedCount = revenueAgg[0]?.count || 0;

  return {
    total,
    byStatus: byStatus.map((r) => ({ label: r._id || "unknown", count: r.count })),
    revenue,
    avgOrderValue: completedCount > 0 ? Math.round((revenue / completedCount) * 100) / 100 : 0,
    byProduct: byProduct.map((r) => ({ label: r._id || "Nepoznat proizvod", count: r.count, value: r.value || 0 })),
  };
}

/**
 * The package "calculation" for a period. A package is paid for up-front, so its
 * money is recognized here, in the period it was SOLD (cash basis) - the
 * appointments later booked against it are stored with finalPrice 0 and so never
 * add to appointments.revenue (no double counting). What the report shows:
 *
 *   grossValue (sum of originalPrice - the list price of what was sold)
 *   - discountTotal (sum of discountApplied - coupon / bundle discount given; a voucher is NOT a discount)
 *   - voucherCovered (the part paid with a voucher, already counted as money taken in under "vouchers")
 *   = revenue (sum of pricePaid - what was actually collected for the package itself)
 *
 * Cancelled purchases are left out of all of the above (the sale was undone) and
 * reported on their own (cancelledCount / cancelledValue) so the reduction is
 * visible instead of silently missing. sessionsRedeemed is how many package
 * sessions were actually delivered (completed appointments paid from a package)
 * in the period - a different question from what was sold in it.
 */
export async function aggregatePackages(periodStart, periodEnd) {
  const soldInPeriod = { createdAt: { $gte: periodStart, $lt: periodEnd } };

  const [totalsAgg, cancelledAgg, byPackage, redeemedAgg] = await Promise.all([
    PackagePurchase.aggregate([
      { $match: { ...soldInPeriod, status: { $ne: "cancelled" } } },
      // A voucher was paid for separately (and is counted as money taken in under "vouchers"), so what it
      // covered here is not a discount. It is kept apart as voucherCovered instead of being summed into discountTotal.
      { $lookup: { from: "coupons", localField: "coupon", foreignField: "_id", as: "couponDoc" } },
      { $addFields: { viaVoucher: { $eq: [{ $arrayElemAt: ["$couponDoc.origin", 0] }, "voucher"] } } },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          revenue: { $sum: "$pricePaid" },
          grossValue: { $sum: "$originalPrice" },
          discountTotal: { $sum: { $cond: ["$viaVoucher", 0, "$discountApplied"] } },
          voucherCovered: { $sum: { $cond: ["$viaVoucher", "$discountApplied", 0] } },
          // `$gt: [x, null]` is true only for a real value - it is false for both null and a missing field
          couponPurchases: { $sum: { $cond: [{ $and: [{ $gt: ["$coupon", null] }, { $not: ["$viaVoucher"] }] }, 1, 0] } },
          sessionsSold: { $sum: { $sum: "$items.sessionsTotal" } },
        },
      },
    ]),
    PackagePurchase.aggregate([
      { $match: { ...soldInPeriod, status: "cancelled" } },
      { $group: { _id: null, count: { $sum: 1 }, value: { $sum: "$pricePaid" } } },
    ]),
    PackagePurchase.aggregate([
      { $match: { ...soldInPeriod, status: { $ne: "cancelled" } } },
      { $group: { _id: "$package", count: { $sum: 1 }, value: { $sum: "$pricePaid" } } },
      { $sort: { value: -1, count: -1 } },
      { $limit: TOP_N },
      { $lookup: { from: "packages", localField: "_id", foreignField: "_id", as: "packageDoc" } },
      { $unwind: { path: "$packageDoc", preserveNullAndEmptyArrays: true } },
      { $project: { count: 1, value: 1, name: "$packageDoc.name" } },
    ]),
    Appointment.aggregate([
      { $match: { startTime: { $gte: periodStart, $lt: periodEnd }, status: "completed", packagePurchase: { $ne: null } } },
      { $group: { _id: null, count: { $sum: 1 } } },
    ]),
  ]);

  const totals = totalsAgg[0] || {};
  return {
    totalPurchased: totals.total || 0,
    revenue: totals.revenue || 0,
    grossValue: totals.grossValue || 0,
    discountTotal: totals.discountTotal || 0,
    voucherCovered: totals.voucherCovered || 0,
    couponPurchases: totals.couponPurchases || 0,
    sessionsSold: totals.sessionsSold || 0,
    sessionsRedeemed: redeemedAgg[0]?.count || 0,
    cancelledCount: cancelledAgg[0]?.count || 0,
    cancelledValue: cancelledAgg[0]?.value || 0,
    byPackage: byPackage.map((r) => ({ label: r.name || "Obrisan paket", count: r.count, value: r.value || 0 })),
  };
}

export async function aggregateCommissions(periodStart, periodEnd) {
  // CommissionEntry only tracks pending/earned/reversed - "paid" isn't a
  // CommissionEntry status at all, it's tracked separately on PayoutRequest
  // (see payout-request.model.js) once an admin actually pays someone out. So
  // "earned" here comes from CommissionEntry (commission recognized this
  // period, regardless of when it gets paid out), while "paid" comes from a
  // completely different collection (payouts actually disbursed this period,
  // regardless of which period originally earned that commission) - these two
  // numbers are answering genuinely different questions and are not meant to
  // reconcile against each other within the same period.
  const earnedRows = await CommissionEntry.aggregate([
    { $match: { createdAt: { $gte: periodStart, $lt: periodEnd }, status: "earned" } },
    { $group: { _id: "$earnerType", amount: { $sum: "$amount" } } },
  ]);
  const paidRows = await PayoutRequest.aggregate([
    { $match: { paidAt: { $gte: periodStart, $lt: periodEnd }, status: "paid" } },
    { $group: { _id: "$earnerType", amount: { $sum: "$amount" } } },
  ]);

  const sum = (rows, earnerType) => rows.find((r) => r._id === earnerType)?.amount || 0;

  return {
    employeeEarned: sum(earnedRows, "employee"),
    employeePaid: sum(paidRows, "employee"),
    partnerEarned: sum(earnedRows, "partner"),
    partnerPaid: sum(paidRows, "partner"),
  };
}

export async function aggregateCoupons(periodStart, periodEnd) {
  const rows = await Coupon.aggregate([
    // vouchers are paid for, not a discount given - they have their own block (aggregateVouchers)
    { $match: { origin: { $ne: "voucher" } } },
    { $unwind: "$usageHistory" },
    { $match: { "usageHistory.usedAt": { $gte: periodStart, $lt: periodEnd } } },
    { $group: { _id: "$code", count: { $sum: 1 }, value: { $sum: "$usageHistory.discountAmount" } } },
    { $sort: { value: -1 } },
  ]);

  const totalRedemptions = rows.reduce((sum, r) => sum + r.count, 0);
  const totalDiscountGiven = rows.reduce((sum, r) => sum + r.value, 0);

  return {
    totalRedemptions,
    totalDiscountGiven,
    byCoupon: rows.slice(0, TOP_N).map((r) => ({ label: r._id, count: r.count, value: r.value })),
  };
}

/**
 * Vouchers in a period. Money is recognized when the voucher is ISSUED (cash basis, like package
 * sales): `paid` is what was actually taken in for vouchers issued in the period (cancelled ones left
 * out - the sale was undone). The appointments later paid with a voucher only carry the part the
 * client paid on top, so nothing is counted twice. `redeemed*` says how much voucher value was spent
 * in the period - a different question from what was sold, shown for information only.
 */
export async function aggregateVouchers(periodStart, periodEnd) {
  const [issuedRows, redeemedRows] = await Promise.all([
    Voucher.aggregate([
      { $match: { createdAt: { $gte: periodStart, $lt: periodEnd }, status: { $ne: "cancelled" } } },
      { $group: { _id: null, count: { $sum: 1 }, paid: { $sum: "$amountPaid" }, paidCount: { $sum: { $cond: [{ $gt: ["$amountPaid", 0] }, 1, 0] } } } },
    ]),
    Coupon.aggregate([
      { $match: { origin: "voucher" } },
      { $unwind: "$usageHistory" },
      { $match: { "usageHistory.usedAt": { $gte: periodStart, $lt: periodEnd } } },
      { $group: { _id: null, count: { $sum: 1 }, value: { $sum: "$usageHistory.discountAmount" } } },
    ]),
  ]);
  const issued = issuedRows[0] || {};
  const redeemed = redeemedRows[0] || {};
  return {
    issuedCount: issued.count || 0,
    paidCount: issued.paidCount || 0, // vouchers that were actually sold (the rest were gifts from the salon)
    paid: issued.paid || 0,
    redeemedCount: redeemed.count || 0,
    redeemedValue: redeemed.value || 0,
  };
}

const sumOf = (rows) => rows[0]?.value || 0;
const UNTRACKED = { paidAmount: null }; // made before payments were recorded (a missing field matches null too)

/**
 * Money really taken in during the period, and what is still owed for the orders placed, appointments held and
 * packages sold in it. A record from before payments were tracked counts as paid once it is finished, on the
 * day its revenue is booked. Vouchers have their own block and are added in business-report-totals.util.js.
 * @param {Date} periodStart
 * @param {Date} periodEnd
 */
export async function aggregateMoney(periodStart, periodEnd) {
  const range = { $gte: periodStart, $lt: periodEnd };
  const sum = (Model, match, value) => Model.aggregate([{ $match: match }, { $group: { _id: null, value: { $sum: value } } }]);
  // still owed = due - paid - waived, never below zero; a finished untracked record owes nothing
  const owed = (Model, match, due, untrackedPaidWhen, overdueWhen) =>
    Model.aggregate([
      { $match: match },
      { $project: { status: 1, left: { $max: [0, { $subtract: [due, { $add: [{ $ifNull: ["$paidAmount", { $cond: [untrackedPaidWhen, due, 0] }] }, { $ifNull: ["$waivedAmount", 0] }] }] }] } } },
      { $group: { _id: null, value: { $sum: "$left" }, overdue: { $sum: { $cond: [overdueWhen, "$left", 0] } } } },
    ]);
  const isCompleted = { $eq: ["$status", "completed"] };

  const [movements, oldOrders, oldAppointments, oldPackages, owedOrders, owedAppointments, owedPackages] = await Promise.all([
    Payment.aggregate([
      { $match: { paidAt: range, voidedAt: null } },
      { $group: { _id: { kind: "$kind", source: "$sourceType", method: "$method" }, value: { $sum: "$amount" } } },
    ]),
    sum(Order, { ...completedOrdersIn(periodStart, periodEnd), ...UNTRACKED }, KEPT_VALUE),
    sum(Appointment, { startTime: range, status: "completed", ...UNTRACKED }, "$finalPrice"),
    sum(PackagePurchase, { createdAt: range, status: { $ne: "cancelled" }, ...UNTRACKED }, "$pricePaid"),
    owed(Order, { createdAt: range, status: { $nin: ["cancelled", "returned", "refunded"] } }, KEPT_VALUE, isCompleted, { $in: ["$status", ["delivered", "completed"]] }),
    owed(Appointment, { startTime: range, status: { $in: ["pending", "confirmed", "completed"] } }, "$finalPrice", isCompleted, isCompleted),
    owed(PackagePurchase, { createdAt: range, status: { $ne: "cancelled" } }, "$pricePaid", true, true),
  ]);

  const paidFor = (source) => movements.filter((m) => m._id.kind === "payment" && m._id.source === source).reduce((total, m) => total + m.value, 0);
  const byMethod = new Map();
  for (const { _id, value } of movements) byMethod.set(_id.method, (byMethod.get(_id.method) || 0) + (_id.kind === "refund" ? -value : value));
  const untracked = sumOf(oldOrders) + sumOf(oldAppointments) + sumOf(oldPackages);
  if (untracked > 0) byMethod.set("legacy", (byMethod.get("legacy") || 0) + untracked);

  return {
    collected: {
      orders: roundMoney(paidFor("order") + sumOf(oldOrders)),
      appointments: roundMoney(paidFor("appointment") + sumOf(oldAppointments)),
      packages: roundMoney(paidFor("package_purchase") + sumOf(oldPackages)),
      refunds: roundMoney(movements.filter((m) => m._id.kind === "refund").reduce((total, m) => total + m.value, 0)),
      byMethod: [...byMethod].map(([method, value]) => ({ method, value: roundMoney(value) })),
    },
    expected: {
      orders: roundMoney(sumOf(owedOrders)),
      appointments: roundMoney(sumOf(owedAppointments)),
      packages: roundMoney(sumOf(owedPackages)),
      overdue: roundMoney((owedOrders[0]?.overdue || 0) + (owedAppointments[0]?.overdue || 0) + (owedPackages[0]?.overdue || 0)),
    },
  };
}

export async function upsertSummary(periodType, periodKey, data) {
  // .lean() is required here, not optional: the only consumer of this
  // function's return value (email.service.js's sendBusinessReportEmail)
  // does `{ periodLabel, dateRangeLabel, ...summary }` to build the EJS
  // template locals. Spreading a hydrated Mongoose Document only copies its
  // own enumerable properties ($__, _doc) - schema fields like `appointments`
  // live inside _doc and vanish from the spread, not merely as `undefined`
  // but as an absent key, which is why the template failed with "appointments
  // is not defined" rather than a "cannot read property of undefined" error.
  // findSummary/listSummaries below already use .lean() for the same reason.
  return BusinessReportSummary.findOneAndUpdate({ periodType, periodKey }, data, {
    upsert: true,
    returnDocument: "after",
    setDefaultsOnInsert: true,
  }).lean();
}

export async function findSummary(periodType, periodKey) {
  return BusinessReportSummary.findOne({ periodType, periodKey }).lean();
}

export async function listSummaries(periodType, { limit = 20, page = 1, sort = { periodKey: -1 } } = {}) {
  const skip = (page - 1) * limit;
  const [data, total] = await Promise.all([
    BusinessReportSummary.find({ periodType }).sort(sort).skip(skip).limit(limit).lean(),
    BusinessReportSummary.countDocuments({ periodType }),
  ]);
  return { data, total, page, limit, totalPages: Math.ceil(total / limit) };
}

export default {
  aggregateAppointments,
  aggregateOrders,
  aggregatePackages,
  aggregateCommissions,
  aggregateCoupons,
  aggregateVouchers,
  aggregateMoney,
  upsertSummary,
  findSummary,
  listSummaries,
};
