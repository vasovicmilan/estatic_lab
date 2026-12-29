import Order from "../models/order.model.js";
import { buildOrderFilter } from "./filters/order.filter.js";
import { resolveLimit, resolveSkip, buildPaginationMeta } from "../utils/pagination.util.js";

const DEFAULT_POPULATE = [
  { path: "user", select: "firstName lastName email phone" },
  { path: "coupon", select: "code" },
];

function applyPopulate(query, populateFields = []) {
  for (const field of populateFields) {
    query = query.populate(field);
  }
  return query;
}

export async function createOrder(data, { session } = {}) {
  const [order] = await Order.create([{ paidAmount: 0, ...data }], { session });
  return order;
}

/**
 * @param {any} id
 * @param {{ populateFields?: any[], session?: any }} [options]
 */
export async function findOrderById(id, { populateFields = DEFAULT_POPULATE, session } = {}) {
  let query = Order.findById(id).session(session || null);
  query = applyPopulate(query, populateFields);
  return query.lean();
}

// lets a guest look up/cancel their own order from the confirmation email without
// needing to log in
export async function findOrderByCancelToken(token, { populateFields = DEFAULT_POPULATE, session } = {}) {
  let query = Order.findOne({ cancelToken: token }).session(session || null);
  query = applyPopulate(query, populateFields);
  return query.lean();
}

export async function findOrders({
  search = "",
  limit = 20,
  page = 1,
  filters = {},
  populateFields = DEFAULT_POPULATE,
  sort = { createdAt: -1, _id: -1 },
  session,
} = {}) {
  const filter = buildOrderFilter({ search, ...filters });
  const resolvedLimit = resolveLimit(limit);
  const skip = resolveSkip(page, resolvedLimit);

  let query = Order.find(filter).sort(sort).skip(skip).limit(resolvedLimit).session(session || null);
  query = applyPopulate(query, populateFields);

  const [data, total] = await Promise.all([
    query.lean(),
    Order.countDocuments(filter).session(session || null),
  ]);

  return { data, ...buildPaginationMeta({ total, page, limit }) };
}

export async function findOrdersByUser(userId, options = {}) {
  const { populateFields, session, ...rest } = options;
  return findOrders({
    ...rest,
    filters: { ...(rest.filters || {}), user: userId },
    populateFields: populateFields || [{ path: "coupon", select: "code" }],
    session,
  });
}

// `expectedStatus` makes the write conditional (same contract as appointment.repository.js):
// nothing is written and null comes back if the order is no longer in the status the caller read.
export async function updateOrderById(id, updateData, { session, expectedStatus } = {}) {
  const filter = expectedStatus ? { _id: id, status: expectedStatus } : { _id: id };
  return Order.findOneAndUpdate(filter, updateData, { returnDocument: "after", runValidators: true, session }).lean();
}

export async function countOrders(filters = {}, { session } = {}) {
  return Order.countDocuments(buildOrderFilter(filters)).session(session || null);
}

// delivered orders whose return window has closed, oldest first
export async function findDeliveredBefore(cutoff, { limit = 100 } = {}) {
  return Order.find({ status: "delivered", deliveredAt: { $lte: cutoff } }).select("_id deliveredAt").sort({ deliveredAt: 1 }).limit(limit).lean();
}

export default {
  findDeliveredBefore,
  findPartnerOrderIdsSince,
  createOrder,
  findOrderById,
  findOrderByCancelToken,
  findOrders,
  findOrdersByUser,
  updateOrderById,
  countOrders,
};

// commission safety net: partner-referred orders created since `since` that are not in a terminal no-commission status
export async function findPartnerOrderIdsSince(since, { excludeStatuses = [], limit = 2000 } = {}) {
  const rows = await Order.find({ createdAt: { $gte: since }, coupon: { $ne: null }, status: { $nin: excludeStatuses } })
    .select("_id status")
    .sort({ createdAt: 1 })
    .limit(limit)
    .lean();
  return rows.map((r) => ({ id: r._id, status: r.status }));
}
