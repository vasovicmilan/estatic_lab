import { Types } from "mongoose";
import CommissionEntry from "../models/commission-entry.model.js";
import { buildCommissionEntryFilter } from "./filters/commission-entry.filter.js";
import { resolveLimit, resolveSkip, buildPaginationMeta } from "../utils/pagination.util.js";
import { APP_TIMEZONE } from "../utils/date.time.util.js";

// Returns null (instead of throwing) when the unique (source, earner) index says this commission
// already exists - a duplicate "completed" event must be a no-op, never a second payout.
export async function createCommissionEntry(data, { session } = {}) {
  try {
    const [entry] = await CommissionEntry.create([data], { session });
    return entry;
  } catch (error) {
    if (error?.code === 11000) return null;
    throw error;
  }
}

// which of these source ids already have at least one commission entry (any status)
export async function findRecordedSourceIds(sourceType, field, ids) {
  if (!ids.length) return new Set();
  const recorded = await CommissionEntry.distinct(field, { sourceType, [field]: { $in: ids } });
  return new Set(recorded.map((id) => String(id)));
}

export async function findCommissionEntryById(id, { session } = {}) {
  return CommissionEntry.findById(id).session(session || null).lean();
}

// used by the grace-period cron - every pending order-sourced entry, so it can
// decide per-entry whether the order is now past its return window, plus already
// earned ones whose order was sent back later (normally reversed on the spot by
// commission.listener.js; this catches the ones a failed listener left behind)
export async function findOrderCommissionsToResolve({ session } = {}) {
  const undone = await CommissionEntry.aggregate([
    { $match: { sourceType: "order", status: "earned" } },
    {
      $lookup: {
        from: "orders",
        localField: "order",
        foreignField: "_id",
        pipeline: [{ $match: { status: { $in: ["returned", "refunded"] } } }, { $project: { _id: 1 } }],
        as: "undone",
      },
    },
    { $match: { "undone.0": { $exists: true } } },
    { $project: { _id: 1 } },
  ]).session(session || null);

  return CommissionEntry.find({ $or: [{ sourceType: "order", status: "pending" }, { _id: { $in: undone.map((e) => e._id) } }] })
    .populate("order")
    .session(session || null)
    .lean();
}

// used when one specific order reaches a terminal state (e.g. "completed") and
// its commission needs to be resolved immediately, rather than waiting for the
// cron's next sweep to find it via the broader scan above
// "reversed" counts too: an order that was cancelled, swept and then reopened can still be completed
export async function findUnearnedCommissionByOrder(orderId, { session } = {}) {
  return CommissionEntry.findOne({ sourceType: "order", order: orderId, status: { $in: ["pending", "reversed"] } })
    .session(session || null)
    .lean();
}

// the entry a returned order has to take back, whether it was already earned or not
export async function findActiveCommissionByOrder(orderId, { session } = {}) {
  return CommissionEntry.findOne({ sourceType: "order", order: orderId, status: { $in: ["pending", "earned"] } })
    .session(session || null)
    .lean();
}

// used when a package purchase gets cancelled after its commission was already
// recorded (package-purchase commissions go straight to "earned" at creation,
// unlike orders which sit "pending" first) - finds the earned entry so it can
// be reversed rather than silently leaving the partner paid for a cancelled sale
export async function findEarnedCommissionByPackagePurchase(packagePurchaseId, { session } = {}) {
  return CommissionEntry.findOne({ sourceType: "package_purchase", packagePurchase: packagePurchaseId, status: "earned" })
    .session(session || null)
    .lean();
}

export async function findCommissionEntries({ limit = 20, page = 1, filters = {}, sort = { createdAt: -1, _id: -1 }, session } = {}) {
  const filter = buildCommissionEntryFilter(filters);
  const resolvedLimit = resolveLimit(limit);
  const skip = resolveSkip(page, resolvedLimit);

  const [data, total] = await Promise.all([
    CommissionEntry.find(filter).sort(sort).skip(skip).limit(resolvedLimit).session(session || null).lean(),
    CommissionEntry.countDocuments(filter).session(session || null),
  ]);

  return { data, ...buildPaginationMeta({ total, page, limit }) };
}

// the derived, payable balance for one earner - sum of everything actually
// earned, nothing pending or reversed. This is deliberately computed here rather
// than ever being stored, so there's no drift risk (see payout-request.model.js).
export async function sumEarnedAmount({ employee = null, partner = null }, { session } = {}) {
  const match = { status: "earned" };
  if (employee) match.employee = new Types.ObjectId(employee);
  if (partner) match.partner = new Types.ObjectId(partner);

  const [result] = await CommissionEntry.aggregate([{ $match: match }, { $group: { _id: null, total: { $sum: "$amount" } } }]).session(
    session || null
  );
  return result?.total || 0;
}

// one earner's earned (not reversed) commission per calendar month in which it was earned:
// `sum` is the commission, `base` the sales value it was calculated from
export async function sumEarnedByMonth({ employee = null, partner = null }, { session } = {}) {
  const match = { status: "earned" };
  if (employee) match.employee = new Types.ObjectId(employee);
  else match.partner = new Types.ObjectId(partner);

  return CommissionEntry.aggregate([
    { $match: match },
    {
      $group: {
        _id: { $dateToString: { format: "%Y-%m", date: { $ifNull: ["$earnedAt", "$createdAt"] }, timezone: APP_TIMEZONE } },
        sum: { $sum: "$amount" },
        base: { $sum: "$baseValue" },
        count: { $sum: 1 },
      },
    },
    { $project: { _id: 0, month: "$_id", sum: 1, base: 1, count: 1 } },
  ]).session(session || null);
}

/** [{ status, sourceType, count, base, sum }] - one earner's entries created since `from` (no `from` = all). */
export async function sumByStatusAndSource({ employee = null, partner = null }, { from = null } = {}) {
  const match = employee ? { employee: new Types.ObjectId(employee) } : { partner: new Types.ObjectId(partner) };
  if (from) match.createdAt = { $gte: from };

  return CommissionEntry.aggregate([
    { $match: match },
    { $group: { _id: { status: "$status", sourceType: "$sourceType" }, count: { $sum: 1 }, base: { $sum: "$baseValue" }, sum: { $sum: "$amount" } } },
    { $project: { _id: 0, status: "$_id.status", sourceType: "$_id.sourceType", count: 1, base: 1, sum: 1 } },
  ]);
}

export async function updateCommissionEntryById(id, updateData, { session } = {}) {
  return CommissionEntry.findByIdAndUpdate(id, updateData, { returnDocument: "after", runValidators: true, session }).lean();
}

// Used by employee.service.js's deleteEmployeeById - CommissionEntry.employee has no
// name snapshot, so it must block deletion rather than silently orphan a paid-out
// record with no readable "who earned this" left.
export async function countCommissionEntries(filters = {}, { session } = {}) {
  return CommissionEntry.countDocuments(buildCommissionEntryFilter(filters)).session(session || null);
}

export default {
  createCommissionEntry,
  findCommissionEntryById,
  findOrderCommissionsToResolve,
  findActiveCommissionByOrder,
  findUnearnedCommissionByOrder,
  findEarnedCommissionByPackagePurchase,
  findCommissionEntries,
  sumEarnedAmount,
  sumEarnedByMonth,
  sumByStatusAndSource,
  updateCommissionEntryById,
  countCommissionEntries,
  findRecordedSourceIds,
};