import Appointment from "../models/appointment.model.js";
import Order from "../models/order.model.js";
import PackagePurchase from "../models/package-purchase.model.js";
import Coupon from "../models/coupon.model.js";
import { APP_TIMEZONE } from "../utils/date.time.util.js";

/**
 * Read-only aggregations for the live business analytics page (/admin/poslovni-izvestaji/analitika).
 * Unlike business-report.repository.js nothing here is persisted: every function takes a
 * [from, to) window and returns raw grouped rows - zero-filling of empty buckets, labels, deltas
 * and everything else that is "logic" lives in business-analytics.service.js.
 *
 * `bucket` is "day" | "month"; keys come back as "YYYY-MM-DD" / "YYYY-MM" in the business timezone.
 */

const BUCKET_FORMATS = { day: "%Y-%m-%d", month: "%Y-%m" };
const TOP_N = 10;

const inRange = (field, from, to) => ({ [field]: { $gte: from, $lt: to } });
const bucketOf = (field, bucket) => ({
  $dateToString: { format: BUCKET_FORMATS[bucket] || BUCKET_FORMATS.month, date: field, timezone: APP_TIMEZONE },
});

// ---------------------------------------------------------------- appointments (by startTime)

/** [{ status, count, listValue, paid }] - listValue = price list of the booked variants, paid = finalPrice. */
export async function appointmentStatusTotals(from, to) {
  return Appointment.aggregate([
    { $match: inRange("startTime", from, to) },
    { $group: { _id: "$status", count: { $sum: 1 }, listValue: { $sum: "$variant.price" }, paid: { $sum: "$finalPrice" } } },
    { $project: { _id: 0, status: "$_id", count: 1, listValue: 1, paid: 1 } },
  ]);
}

/** [{ bucket, status, count }] */
export async function appointmentsByBucketAndStatus(from, to, bucket) {
  return Appointment.aggregate([
    { $match: inRange("startTime", from, to) },
    { $group: { _id: { bucket: bucketOf("$startTime", bucket), status: "$status" }, count: { $sum: 1 } } },
    { $project: { _id: 0, bucket: "$_id.bucket", status: "$_id.status", count: 1 } },
  ]);
}

/** [{ serviceId, name, status, count, listValue }] - every service with how many went through each status. */
export async function appointmentsByServiceAndStatus(from, to) {
  return Appointment.aggregate([
    { $match: inRange("startTime", from, to) },
    { $group: { _id: { service: "$service", status: "$status" }, count: { $sum: 1 }, listValue: { $sum: "$variant.price" } } },
    { $lookup: { from: "services", localField: "_id.service", foreignField: "_id", as: "serviceDoc" } },
    {
      $project: {
        _id: 0,
        serviceId: "$_id.service",
        name: { $ifNull: [{ $arrayElemAt: ["$serviceDoc.name", 0] }, "Nepoznata usluga"] },
        status: "$_id.status",
        count: 1,
        listValue: 1,
      },
    },
  ]);
}

/**
 * [{ dow, hour, count }] - how busy the calendar is. dow follows Mongo ($dayOfWeek, 1 = Sunday),
 * hour is the local start hour. Only appointments that took (or still take) a slot are counted.
 */
export async function appointmentLoadByWeekdayAndHour(from, to) {
  return Appointment.aggregate([
    { $match: { ...inRange("startTime", from, to), status: { $in: ["pending", "confirmed", "completed", "no_show"] } } },
    {
      $group: {
        _id: { dow: { $dayOfWeek: { date: "$startTime", timezone: APP_TIMEZONE } }, hour: { $hour: { date: "$startTime", timezone: APP_TIMEZONE } } },
        count: { $sum: 1 },
      },
    },
    { $project: { _id: 0, dow: "$_id.dow", hour: "$_id.hour", count: 1 } },
  ]);
}

/** [{ status, by, count }] for cancelled / rejected / no_show - who ended it (user, admin, employee, system). */
export async function appointmentLossesByActor(from, to) {
  return Appointment.aggregate([
    { $match: { ...inRange("startTime", from, to), status: { $in: ["cancelled", "rejected", "no_show"] } } },
    {
      $group: {
        _id: {
          status: "$status",
          by: {
            $switch: {
              branches: [
                { case: { $eq: ["$status", "cancelled"] }, then: { $ifNull: ["$cancelledBy", "unknown"] } },
                { case: { $eq: ["$status", "rejected"] }, then: { $ifNull: ["$rejectedBy", "unknown"] } },
              ],
              default: { $ifNull: ["$noShowBy", "unknown"] },
            },
          },
        },
        count: { $sum: 1 },
      },
    },
    { $project: { _id: 0, status: "$_id.status", by: "$_id.by", count: 1 } },
  ]);
}

// ---------------------------------------------------------------- shop orders (by createdAt)

// A partly returned order counts for what the customer kept; a fully returned one keeps its value under "returned".
const partlyReturned = (returned) => ({ $cond: [{ $eq: ["$status", "returned"] }, 0, { $ifNull: [returned, 0] }] });
const ORDER_VALUE = { $subtract: ["$totalPrice", partlyReturned("$returnedAmount")] };
const ITEM_UNITS = { $subtract: ["$items.quantity", partlyReturned("$items.returnedQuantity")] };

/** [{ status, count, value }] - value = totalPrice without returned goods. */
export async function orderStatusTotals(from, to) {
  return Order.aggregate([
    { $match: inRange("createdAt", from, to) },
    { $group: { _id: "$status", count: { $sum: 1 }, value: { $sum: ORDER_VALUE } } },
    { $project: { _id: 0, status: "$_id", count: 1, value: 1 } },
  ]);
}

/** [{ bucket, status, count, value }] */
export async function ordersByBucketAndStatus(from, to, bucket) {
  return Order.aggregate([
    { $match: inRange("createdAt", from, to) },
    { $group: { _id: { bucket: bucketOf("$createdAt", bucket), status: "$status" }, count: { $sum: 1 }, value: { $sum: ORDER_VALUE } } },
    { $project: { _id: 0, bucket: "$_id.bucket", status: "$_id.status", count: 1, value: 1 } },
  ]);
}

/** [{ productId, title, status, units, value }] - what is sold (or cancelled / returned) per product. */
export async function productsByStatus(from, to) {
  return Order.aggregate([
    { $match: inRange("createdAt", from, to) },
    { $unwind: "$items" },
    {
      $group: {
        _id: { product: "$items.product", status: "$status" },
        title: { $first: "$items.title" },
        units: { $sum: ITEM_UNITS },
        value: { $sum: { $multiply: ["$items.price", ITEM_UNITS] } },
      },
    },
    { $project: { _id: 0, productId: "$_id.product", title: 1, status: "$_id.status", units: 1, value: 1 } },
  ]);
}

// ---------------------------------------------------------------- package purchases (by createdAt)

/** [{ status, count, value }] - value = pricePaid. */
export async function packageStatusTotals(from, to) {
  return PackagePurchase.aggregate([
    { $match: inRange("createdAt", from, to) },
    { $group: { _id: "$status", count: { $sum: 1 }, value: { $sum: "$pricePaid" } } },
    { $project: { _id: 0, status: "$_id", count: 1, value: 1 } },
  ]);
}

/** [{ bucket, status, count, value }] */
export async function packagesByBucketAndStatus(from, to, bucket) {
  return PackagePurchase.aggregate([
    { $match: inRange("createdAt", from, to) },
    { $group: { _id: { bucket: bucketOf("$createdAt", bucket), status: "$status" }, count: { $sum: 1 }, value: { $sum: "$pricePaid" } } },
    { $project: { _id: 0, bucket: "$_id.bucket", status: "$_id.status", count: 1, value: 1 } },
  ]);
}

/** [{ packageId, name, status, count, value, sessionsTotal, sessionsUsed }] */
export async function packagesByPackageAndStatus(from, to) {
  return PackagePurchase.aggregate([
    { $match: inRange("createdAt", from, to) },
    {
      $group: {
        _id: { package: "$package", status: "$status" },
        count: { $sum: 1 },
        value: { $sum: "$pricePaid" },
        sessionsTotal: { $sum: { $sum: "$items.sessionsTotal" } },
        sessionsUsed: { $sum: { $sum: "$items.sessionsUsed" } },
      },
    },
    { $lookup: { from: "packages", localField: "_id.package", foreignField: "_id", as: "packageDoc" } },
    {
      $project: {
        _id: 0,
        packageId: "$_id.package",
        name: { $ifNull: [{ $arrayElemAt: ["$packageDoc.name", 0] }, "Nepoznat paket"] },
        status: "$_id.status",
        count: 1,
        value: 1,
        sessionsTotal: 1,
        sessionsUsed: 1,
      },
    },
  ]);
}

// ---------------------------------------------------------------- coupons (by usedAt / releasedAt)

// where a redemption landed: exactly one of the three refs is set per usage row
const USAGE_TARGET = {
  $switch: {
    branches: [
      { case: { $gt: ["$usageHistory.appointment", null] }, then: "appointment" },
      { case: { $gt: ["$usageHistory.packagePurchase", null] }, then: "package" },
      { case: { $gt: ["$usageHistory.order", null] }, then: "order" },
    ],
    default: "other",
  },
};

const usageStages = (from, to) => [{ $unwind: "$usageHistory" }, { $match: inRange("usageHistory.usedAt", from, to) }];

/** [{ code, origin, count, discount }] - most used codes first, capped at TOP_N. */
export async function couponUsageByCoupon(from, to) {
  return Coupon.aggregate([
    ...usageStages(from, to),
    { $group: { _id: "$_id", code: { $first: "$code" }, origin: { $first: { $ifNull: ["$origin", "manual"] } }, count: { $sum: 1 }, discount: { $sum: "$usageHistory.discountAmount" } } },
    { $sort: { count: -1, discount: -1 } },
    { $limit: TOP_N },
    { $project: { _id: 0, code: 1, origin: 1, count: 1, discount: 1 } },
  ]);
}

/** [{ target, origin, count, discount }] - target: appointment | package | order. */
export async function couponUsageByTargetAndOrigin(from, to) {
  return Coupon.aggregate([
    ...usageStages(from, to),
    { $group: { _id: { target: USAGE_TARGET, origin: { $ifNull: ["$origin", "manual"] } }, count: { $sum: 1 }, discount: { $sum: "$usageHistory.discountAmount" } } },
    { $project: { _id: 0, target: "$_id.target", origin: "$_id.origin", count: 1, discount: 1 } },
  ]);
}

/** [{ bucket, count, discount }] */
export async function couponUsageByBucket(from, to, bucket) {
  return Coupon.aggregate([
    ...usageStages(from, to),
    { $group: { _id: bucketOf("$usageHistory.usedAt", bucket), count: { $sum: 1 }, discount: { $sum: "$usageHistory.discountAmount" } } },
    { $project: { _id: 0, bucket: "$_id", count: 1, discount: 1 } },
  ]);
}

/** [{ reason, count, discount }] - uses given back (cancelled booking / order / package, or released by hand). */
export async function couponReleases(from, to) {
  return Coupon.aggregate([
    { $unwind: "$releaseHistory" },
    { $match: inRange("releaseHistory.releasedAt", from, to) },
    { $group: { _id: "$releaseHistory.reason", count: { $sum: 1 }, discount: { $sum: "$releaseHistory.discountAmount" } } },
    { $project: { _id: 0, reason: "$_id", count: 1, discount: 1 } },
  ]);
}

export default {
  appointmentStatusTotals,
  appointmentsByBucketAndStatus,
  appointmentsByServiceAndStatus,
  appointmentLoadByWeekdayAndHour,
  appointmentLossesByActor,
  orderStatusTotals,
  ordersByBucketAndStatus,
  productsByStatus,
  packageStatusTotals,
  packagesByBucketAndStatus,
  packagesByPackageAndStatus,
  couponUsageByCoupon,
  couponUsageByTargetAndOrigin,
  couponUsageByBucket,
  couponReleases,
};
