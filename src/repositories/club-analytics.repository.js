import ClubCard from "../models/club-card.model.js";
import ClubPayment from "../models/club-payment.model.js";
import ClubAttendance from "../models/club-attendance.model.js";
import ClubRegistration from "../models/club-registration.model.js";
import { APP_TIMEZONE } from "../utils/date.time.util.js";

/** Read-only aggregations for the club tab of the business analytics page. Window is [from, to). */

const BUCKET_FORMATS = { day: "%Y-%m-%d", month: "%Y-%m" };
const inRange = (field, from, to) => ({ [field]: { $gte: from, $lt: to } });
const bucketOf = (field, bucket) => ({
  $dateToString: { format: BUCKET_FORMATS[bucket] || BUCKET_FORMATS.month, date: field, timezone: APP_TIMEZONE },
});

/** [{ bucket, plan, method, count, amount }] - membership payments that were not cancelled, by paidAt. */
export async function clubPayments(from, to, bucket) {
  return ClubPayment.aggregate([
    { $match: { status: "active", ...inRange("paidAt", from, to) } },
    { $group: { _id: { bucket: bucketOf("$paidAt", bucket), plan: "$planName", method: "$method" }, count: { $sum: 1 }, amount: { $sum: "$amountPaid" } } },
    { $project: { _id: 0, bucket: "$_id.bucket", plan: "$_id.plan", method: "$_id.method", count: 1, amount: 1 } },
  ]);
}

/** [{ bucket, count }] - recorded visits (voided ones excluded). */
export async function clubVisitsByBucket(from, to, bucket) {
  return ClubAttendance.aggregate([
    { $match: { voidedAt: null, ...inRange("attendedAt", from, to) } },
    { $group: { _id: bucketOf("$attendedAt", bucket), count: { $sum: 1 } } },
    { $project: { _id: 0, bucket: "$_id", count: 1 } },
  ]);
}

export async function clubNewCards(from, to) {
  return ClubCard.countDocuments(inRange("createdAt", from, to));
}

/** [{ bucket, eventId, name, status, count, amount }] - sign-ups for sessions that start in the window. */
export async function clubRegistrations(from, to, bucket) {
  return ClubRegistration.aggregate([
    { $lookup: { from: "clubsessions", localField: "session", foreignField: "_id", as: "s" } },
    { $unwind: "$s" },
    { $match: inRange("s.startsAt", from, to) },
    {
      $group: {
        _id: { bucket: bucketOf("$s.startsAt", bucket), event: "$s.event", status: "$status" },
        count: { $sum: 1 },
        amount: { $sum: { $ifNull: ["$amountPaid", 0] } },
      },
    },
    { $lookup: { from: "clubevents", localField: "_id.event", foreignField: "_id", as: "e" } },
    {
      $project: {
        _id: 0,
        bucket: "$_id.bucket",
        eventId: "$_id.event",
        name: { $ifNull: [{ $arrayElemAt: ["$e.name", 0] }, "Obrisan događaj"] },
        status: "$_id.status",
        count: 1,
        amount: 1,
      },
    },
  ]);
}

export default { clubPayments, clubVisitsByBucket, clubNewCards, clubRegistrations };
