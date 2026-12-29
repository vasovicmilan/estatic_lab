import { Types } from "mongoose";
import PackagePurchase from "../models/package-purchase.model.js";
import { resolveLimit, resolveSkip, buildPaginationMeta } from "../utils/pagination.util.js";

export async function createPackagePurchase(data, { session } = {}) {
  const [purchase] = await PackagePurchase.create([{ paidAmount: 0, ...data }], { session });
  return purchase;
}

export async function findPackagePurchaseById(id, { populateFields = [], session } = {}) {
  let query = PackagePurchase.findById(id).session(session || null);
  populateFields.forEach((p) => (query = query.populate(p)));
  return query.lean();
}

// used by reserveSession/releaseSession/commitSession - needs a real (non-lean) doc
// so item counters can be mutated in place before saving the whole items[] array back
export async function findPackagePurchaseDocById(id, { session } = {}) {
  return PackagePurchase.findById(id).session(session || null);
}

export async function findPurchasesByUser(userId, { populateFields = [], session } = {}) {
  let query = PackagePurchase.find({ user: userId }).sort({ purchasedAt: -1, _id: -1 }).session(session || null);
  populateFields.forEach((p) => (query = query.populate(p)));
  return query.lean();
}

// candidates for auto-selection / eligibility display - scoped to the exact variant
// (servicePackageId), not just the parent service. Filtered further in the service
// layer (status/expiry/remaining-sessions).
export async function findActivePurchasesForUserAndVariant(userId, servicePackageId, { session } = {}) {
  return PackagePurchase.find({
    user: userId,
    status: "active",
    "items.servicePackageId": servicePackageId,
  })
    .session(session || null)
    .lean();
}

export async function updatePackagePurchaseById(id, updateData, { session } = {}) {
  return PackagePurchase.findByIdAndUpdate(id, updateData, { returnDocument: "after", runValidators: true, session }).lean();
}

export async function findPackagePurchases({ filters = {}, limit = 20, page = 1, sort = { purchasedAt: -1, _id: -1 }, populateFields = [], session } = {}) {
  const filter = {};
  if (filters.userId) filter.user = filters.userId;
  if (filters.status) filter.status = filters.status;

  const resolvedLimit = resolveLimit(limit);
  const skip = resolveSkip(page, resolvedLimit);

  let query = PackagePurchase.find(filter).sort(sort).skip(skip).limit(resolvedLimit).session(session || null);
  populateFields.forEach((p) => (query = query.populate(p)));

  const [data, total] = await Promise.all([query.lean(), PackagePurchase.countDocuments(filter).session(session || null)]);

  return { data, ...buildPaginationMeta({ total, page, limit }) };
}

export async function deletePackagePurchaseById(id, { session } = {}) {
  return PackagePurchase.findByIdAndDelete(id, { session }).lean();
}

// Used by package.service.js/service.service.js to block deletion of a Package or
// Service that's already been sold - deleting either out from under a live purchase
// would leave items[].package/items[].service as a dangling ObjectId with no way to
// resolve what the customer actually bought.
export async function countPackagePurchases(filters = {}, { session } = {}) {
  const filter = {};
  if (filters.package) filter.package = filters.package;
  if (filters.service) filter["items.service"] = filters.service;
  if (filters.status) filter.status = filters.status;
  if (filters.user) filter.user = filters.user;
  return PackagePurchase.countDocuments(filter).session(session || null);
}

// Used by service.service.js's deleteServiceById - a real customer holding unused
// sessions for this exact service (status: active, sessionsUsed + sessionsReserved
// still below sessionsTotal) is a live commitment, not history, so it has to block
// the deletion outright. This can't be expressed as a plain filter since it compares
// two fields within the same items[] subdocument - hence the aggregation.
export async function countActivePurchasesWithOutstandingSessionsForService(serviceId, { session } = {}) {
  const serviceObjectId = new Types.ObjectId(serviceId);
  const result = await PackagePurchase.aggregate([
    { $match: { status: "active", "items.service": serviceObjectId } },
    { $unwind: "$items" },
    {
      $match: {
        "items.service": serviceObjectId,
        $expr: { $lt: [{ $add: ["$items.sessionsUsed", "$items.sessionsReserved"] }, "$items.sessionsTotal"] },
      },
    },
    { $count: "count" },
  ]).session(session || null);
  return result[0]?.count || 0;
}

// Atomically reserves one session for the given variant, IF capacity remains.
// The query's own $expr gates the match on capacity (sessionsUsed + sessionsReserved
// < sessionsTotal for the matching item), so this either succeeds - matching and
// incrementing in one atomic DB operation - or matches nothing and returns null.
//
// This replaces a read-then-increment-then-save pattern that a concurrency test
// (booking-concurrency.http.test.js) proved was NOT safe: two simultaneous
// reservations against a purchase with exactly one session left both succeeded.
// Neither MongoDB's transaction isolation (each read a consistent snapshot before
// either committed) nor Mongoose's default document versioning (which only guards
// "unsafe" array operations like push/pull/splice, not a plain field mutation on
// an existing array element) caught the race - only a real atomic conditional
// update at the database level does.
export async function reserveSessionAtomic(packagePurchaseId, servicePackageId, { session } = {}) {
  const variantId = new Types.ObjectId(servicePackageId);
  return PackagePurchase.findOneAndUpdate(
    {
      _id: packagePurchaseId,
      $expr: {
        $gt: [
          {
            $size: {
              $filter: {
                input: "$items",
                as: "i",
                cond: {
                  $and: [
                    { $eq: ["$$i.servicePackageId", variantId] },
                    { $lt: [{ $add: ["$$i.sessionsUsed", "$$i.sessionsReserved"] }, "$$i.sessionsTotal"] },
                  ],
                },
              },
            },
          },
          0,
        ],
      },
    },
    { $inc: { "items.$[elem].sessionsReserved": 1 } },
    { arrayFilters: [{ "elem.servicePackageId": variantId }], returnDocument: "after", session }
  ).lean();
}

/**
 * Atomic counterpart to reserveSessionAtomic, for giving a reservation back
 * (appointment cancelled/rejected/no-show before delivery) without a
 * read-modify-write race. Same shape: only matches (and only then decrements)
 * when the specific item still has at least one session actually reserved to
 * give back - guards against sessionsReserved ever going negative under
 * concurrent releases the same way reserveSessionAtomic guards against
 * over-reserving.
 *
 * BUG FIX: releaseSession() used to read the whole document, mutate
 * item.sessionsReserved in JS with Math.max(0, ...), then .save() it - two
 * concurrent releases for the same item could both read the same
 * sessionsReserved value and one update would silently overwrite the other's
 * decrement (a lost update). Mongoose's default optimistic versioning (__v)
 * would turn that into a thrown VersionError rather than silent corruption,
 * but there was no retry, so a concurrent release still failed with an error
 * instead of just... working, the way it does now.
 */
export async function releaseSessionAtomic(packagePurchaseId, servicePackageId, { session } = {}) {
  const variantId = new Types.ObjectId(servicePackageId);
  return PackagePurchase.findOneAndUpdate(
    {
      _id: packagePurchaseId,
      $expr: {
        $gt: [
          {
            $size: {
              $filter: {
                input: "$items",
                as: "i",
                cond: {
                  $and: [{ $eq: ["$$i.servicePackageId", variantId] }, { $gt: ["$$i.sessionsReserved", 0] }],
                },
              },
            },
          },
          0,
        ],
      },
    },
    { $inc: { "items.$[elem].sessionsReserved": -1 } },
    { arrayFilters: [{ "elem.servicePackageId": variantId }], returnDocument: "after", session }
  ).lean();
}

/**
 * Atomic counterpart for delivering a reservation (appointment completed) -
 * same reasoning and same guard as releaseSessionAtomic above: only matches
 * when the item still has a session actually reserved to convert, moving one
 * unit from sessionsReserved to sessionsUsed in the same atomic operation so
 * the two counters can never drift out of sync relative to each other under
 * concurrent commits.
 */
export async function commitSessionAtomic(packagePurchaseId, servicePackageId, { session } = {}) {
  const variantId = new Types.ObjectId(servicePackageId);
  return PackagePurchase.findOneAndUpdate(
    {
      _id: packagePurchaseId,
      $expr: {
        $gt: [
          {
            $size: {
              $filter: {
                input: "$items",
                as: "i",
                cond: {
                  $and: [{ $eq: ["$$i.servicePackageId", variantId] }, { $gt: ["$$i.sessionsReserved", 0] }],
                },
              },
            },
          },
          0,
        ],
      },
    },
    { $inc: { "items.$[elem].sessionsReserved": -1, "items.$[elem].sessionsUsed": 1 } },
    { arrayFilters: [{ "elem.servicePackageId": variantId }], returnDocument: "after", session }
  ).lean();
}

/**
 * Exact reverse of commitSessionAtomic - moves one unit from sessionsUsed back
 * to sessionsReserved, atomically. Used when an admin reopens a "no_show"
 * appointment back to "pending" (see appointment.service.js's transitionStatus):
 * a no-show consumes the session on the spot (commitSessionAtomic - same
 * treatment as an actually-delivered "completed" session, per the business
 * rule that an unannounced no-show forfeits the session while a timely
 * cancellation doesn't), so undoing that admin correction has to put the
 * session back into "reserved", not just release it to the general pool the
 * way reopening a cancelled/rejected appointment does (reserveSessionAtomic) -
 * this session was never "available" in the pool to begin with, it needs to
 * land back exactly where a freshly-booked, not-yet-delivered session sits.
 * No capacity check needed the way reserveSessionAtomic has one: moving a
 * unit from used to reserved doesn't change (used + reserved) at all, so it
 * can never push the item over sessionsTotal - only matches (and only then
 * moves) when there's actually a used session on this item to undo.
 */
export async function uncommitSessionAtomic(packagePurchaseId, servicePackageId, { session } = {}) {
  const variantId = new Types.ObjectId(servicePackageId);
  return PackagePurchase.findOneAndUpdate(
    {
      _id: packagePurchaseId,
      $expr: {
        $gt: [
          {
            $size: {
              $filter: {
                input: "$items",
                as: "i",
                cond: {
                  $and: [{ $eq: ["$$i.servicePackageId", variantId] }, { $gt: ["$$i.sessionsUsed", 0] }],
                },
              },
            },
          },
          0,
        ],
      },
    },
    { $inc: { "items.$[elem].sessionsUsed": -1, "items.$[elem].sessionsReserved": 1 } },
    { arrayFilters: [{ "elem.servicePackageId": variantId }], returnDocument: "after", session }
  ).lean();
}

/**
 * Flips the purchase to "completed" once every item has sessionsUsed >=
 * sessionsTotal - a separate, idempotent update from commitSessionAtomic's own
 * $inc, run right after it by package-purchase.service.js's commitSession.
 * Deliberately conditioned on status not already being "completed" so calling
 * this redundantly (e.g. the last two items of a purchase get committed a few
 * milliseconds apart) is a harmless no-op the second time, not a second write.
 */
export async function markCompletedIfAllSessionsUsed(packagePurchaseId, { session } = {}) {
  return PackagePurchase.findOneAndUpdate(
    {
      _id: packagePurchaseId,
      status: { $ne: "completed" },
      $expr: {
        $eq: [
          {
            $size: {
              $filter: {
                input: "$items",
                as: "i",
                cond: { $lt: ["$$i.sessionsUsed", "$$i.sessionsTotal"] },
              },
            },
          },
          0,
        ],
      },
    },
    { $set: { status: "completed" } },
    { returnDocument: "after", session }
  ).lean();
}

/**
 * Reverse of markCompletedIfAllSessionsUsed - run right after
 * uncommitSessionAtomic in package-purchase.service.js's uncommitSession, in
 * case the purchase had already flipped to "completed" (every item fully
 * used) before this particular session got un-committed. Without this, a
 * purchase could sit there marked "completed" - normally meaning "nothing
 * left to book" - while actually having a session available again, which
 * would silently block the customer from booking with it even though it's
 * usable. Only touches purchases that are actually "completed" right now, so
 * it's a no-op (matching null, same "nothing to do" signal used everywhere
 * else in this file) for the ordinary case of un-committing from an
 * otherwise-still-active purchase.
 */
export async function revertCompletedStatus(packagePurchaseId, { session } = {}) {
  return PackagePurchase.findOneAndUpdate(
    { _id: packagePurchaseId, status: "completed" },
    { $set: { status: "active" } },
    { returnDocument: "after", session }
  ).lean();
}

export default {
  findCouponPurchaseIdsSince,
  createPackagePurchase,
  findPackagePurchaseById,
  findPackagePurchaseDocById,
  findPurchasesByUser,
  findActivePurchasesForUserAndVariant,
  updatePackagePurchaseById,
  findPackagePurchases,
  deletePackagePurchaseById,
  countPackagePurchases,
  countActivePurchasesWithOutstandingSessionsForService,
  reserveSessionAtomic,
  releaseSessionAtomic,
  commitSessionAtomic,
  uncommitSessionAtomic,
  markCompletedIfAllSessionsUsed,
  revertCompletedStatus,
};

// commission safety net: coupon-bearing, non-cancelled purchases made since `since`
export async function findCouponPurchaseIdsSince(since, { limit = 2000 } = {}) {
  const rows = await PackagePurchase.find({ purchasedAt: { $gte: since }, coupon: { $ne: null }, status: { $ne: "cancelled" } })
    .select("_id")
    .sort({ purchasedAt: 1 })
    .limit(limit)
    .lean();
  return rows.map((r) => r._id);
}
