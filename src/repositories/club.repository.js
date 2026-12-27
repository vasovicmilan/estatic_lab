import ClubPlan from "../models/club-plan.model.js";
import ClubCard from "../models/club-card.model.js";
import ClubPayment from "../models/club-payment.model.js";
import ClubAttendance from "../models/club-attendance.model.js";

const USER_FIELDS = "firstName lastName email phone";
const withUser = { path: "user", select: USER_FIELDS };
const withReferrer = { path: "referredBy", select: "firstName lastName" };

export const findPlans = (filter = {}) => ClubPlan.find(filter).sort({ price: 1, _id: 1 }).lean();
export const findPlanById = (id) => ClubPlan.findById(id).lean();
export const createPlan = async (data) => (await ClubPlan.create(data)).toObject();
export const updatePlan = (id, data) => ClubPlan.findByIdAndUpdate(id, data, { returnDocument: "after", runValidators: true }).lean();

export const createCard = async (data) => (await ClubCard.create(data)).toObject();
export const findCardById = (id) => ClubCard.findById(id).populate(withUser).populate(withReferrer).lean();
/** Cards a staff member brought in or opened. */
export const findCardsOfStaff = (staffId) =>
  ClubCard.find({ $or: [{ referredBy: staffId }, { createdBy: staffId }] }).sort({ createdAt: -1, _id: -1 }).limit(500).populate(withUser).populate(withReferrer).lean();
export const findAllCards = () => ClubCard.find().populate(withUser).lean();
export const findCardByUser = (userId) => ClubCard.findOne({ user: userId }).populate(withUser).lean();
export const findAllCardUserIds = () => ClubCard.distinct("user");
export const updateCard = (id, data) => ClubCard.findByIdAndUpdate(id, data, { returnDocument: "after", runValidators: true }).lean();

// a write to the card makes two simultaneous entries in separate transactions conflict
export const touchCard = (cardId, now, { session } = {}) => ClubCard.updateOne({ _id: cardId }, { $set: { updatedAt: now } }, { session });

export async function findCards({ filter = {}, limit = 10, page = 1 } = {}) {
  const [data, total] = await Promise.all([
    ClubCard.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).populate(withUser).populate(withReferrer).lean(),
    ClubCard.countDocuments(filter),
  ]);
  return { data, total, page, limit, totalPages: Math.ceil(total / limit) || 1 };
}

export const createPayment = async (data) => (await ClubPayment.create(data)).toObject();
export const findPaymentById = (id) => ClubPayment.findById(id).lean();
export const findPaymentsByCards = (cardIds) => ClubPayment.find({ card: { $in: cardIds } }).sort({ paidAt: -1, _id: -1 }).lean();

// cancels only a payment none of whose visits were used
export const cancelUnusedPayment = (id) => ClubPayment.findOneAndUpdate({ _id: id, status: "active", visitsUsed: 0 }, { status: "cancelled" }, { returnDocument: "after" }).lean();

// takes one visit only while one is left - the condition and the increment are a single operation
export const consumeVisit = (paymentId, { session } = {}) =>
  ClubPayment.findOneAndUpdate(
    { _id: paymentId, status: "active", $expr: { $lt: ["$visitsUsed", "$visitsTotal"] } },
    { $inc: { visitsUsed: 1 } },
    { returnDocument: "after", session }
  ).lean();

export const returnVisit = (paymentId, { session } = {}) =>
  ClubPayment.findOneAndUpdate({ _id: paymentId, visitsUsed: { $gt: 0 } }, { $inc: { visitsUsed: -1 } }, { returnDocument: "after", session }).lean();

export async function createAttendance(data, { session } = {}) {
  const [created] = await ClubAttendance.create([data], { session });
  return created.toObject();
}

export const findAttendances = (cardId, limit = 50) => ClubAttendance.find({ card: cardId }).sort({ attendedAt: -1, _id: -1 }).limit(limit).lean();

// visits (not voided) of the given cards since `from`
export const findAttendancesByCards = (cardIds, from) =>
  ClubAttendance.find({ card: { $in: cardIds }, voidedAt: null, attendedAt: { $gte: from } }).select("card attendedAt").lean();
export const findRecentAttendance = (cardId, since, { session } = {}) =>
  ClubAttendance.findOne({ card: cardId, voidedAt: null, attendedAt: { $gte: since } }).session(session ?? null).lean();

export const voidAttendance = (id, cardId, actorId, { session } = {}) =>
  ClubAttendance.findOneAndUpdate({ _id: id, card: cardId, voidedAt: null }, { voidedAt: new Date(), voidedBy: actorId }, { returnDocument: "after", session }).lean();

export const deletePlan = (id) => ClubPlan.findByIdAndDelete(id).lean();
export const countPaymentsByPlan = (planId) => ClubPayment.countDocuments({ plan: planId });
export const updateActivePayment = (id, data) => ClubPayment.findOneAndUpdate({ _id: id, status: "active" }, data, { returnDocument: "after", runValidators: true }).lean();

/** A card with its cancelled payments and voided visits (the service refuses one that has real history). */
export async function deleteCardWithTrail(cardId) {
  await Promise.all([ClubPayment.deleteMany({ card: cardId, status: "cancelled" }), ClubAttendance.deleteMany({ card: cardId, voidedAt: { $ne: null } })]);
  return ClubCard.findByIdAndDelete(cardId).lean();
}
