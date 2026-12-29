import Payment from "../models/payment.model.js";
import Order from "../models/order.model.js";
import Appointment from "../models/appointment.model.js";
import PackagePurchase from "../models/package-purchase.model.js";

const SOURCE_MODELS = { order: Order, appointment: Appointment, package_purchase: PackagePurchase };

export async function findSource(sourceType, id, { session } = {}) {
  return SOURCE_MODELS[sourceType].findById(id).session(session || null).lean();
}

export async function setPaidAmount(sourceType, id, paidAmount, { waivedAmount, session } = {}) {
  return SOURCE_MODELS[sourceType].findByIdAndUpdate(id, { $set: { paidAmount, ...(waivedAmount === undefined ? {} : { waivedAmount }) } }, { returnDocument: "after", session }).lean();
}

export async function createPayment(data, { session } = {}) {
  const [payment] = await Payment.create([data], { session });
  return payment.toObject();
}

export async function findPayment(id, { sourceType, source, session } = {}) {
  return Payment.findOne({ _id: id, sourceType, source }).session(session || null).lean();
}

export async function findPaymentsBySource(sourceType, source, { session } = {}) {
  return Payment.find({ sourceType, source })
    .sort({ paidAt: 1, _id: 1 })
    .populate({ path: "recordedBy", select: "firstName lastName" })
    .session(session || null)
    .lean();
}

// conditional, so a double click cannot void the same entry twice
export async function markVoided(id, { voidedBy, voidReason }, { session } = {}) {
  return Payment.findOneAndUpdate({ _id: id, voidedAt: null }, { $set: { voidedAt: new Date(), voidedBy, voidReason } }, { returnDocument: "after", session }).lean();
}

export async function voidAllForSource(sourceType, source, { voidedBy, voidReason }, { session } = {}) {
  return Payment.updateMany({ sourceType, source, voidedAt: null }, { $set: { voidedAt: new Date(), voidedBy, voidReason } }, { session });
}

export default { findSource, setPaidAmount, createPayment, findPayment, findPaymentsBySource, markVoided, voidAllForSource };
