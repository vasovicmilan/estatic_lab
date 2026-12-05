import Voucher from "../models/voucher.model.js";

const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export async function createVoucher(data, { session } = {}) {
  const [created] = await Voucher.create([data], { session });
  return created.toObject();
}

export async function findVoucherById(id, { session } = {}) {
  return Voucher.findById(id).session(session || null).populate("coupon", "code usedCount usageHistory discountValue hasBalance isActive validUntil").lean();
}

export async function findVouchers({ search = "", status = null, limit = 10, page = 1, sort = { createdAt: -1, _id: -1 } } = {}) {
  const filter = {};
  if (status) filter.status = status;
  if (search) {
    const rx = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ code: rx }, { recipientEmail: rx }, { recipientName: rx }, { buyerName: rx }];
  }
  const skip = (Math.max(1, page) - 1) * limit;
  const [data, total] = await Promise.all([
    Voucher.find(filter).sort(sort).skip(skip).limit(limit).populate("coupon", "usedCount usageHistory discountValue hasBalance isActive validUntil").lean(),
    Voucher.countDocuments(filter),
  ]);
  return { data, total, page, limit, totalPages: Math.ceil(total / limit) || 1 };
}

export async function updateVoucherById(id, data, { session } = {}) {
  return Voucher.findByIdAndUpdate(id, data, { returnDocument: "after", session, runValidators: true }).lean();
}

export async function markVoucherSent(id) {
  return Voucher.findByIdAndUpdate(id, { $set: { sentAt: new Date() }, $inc: { sendCount: 1 } }, { returnDocument: "after" }).lean();
}

export default { createVoucher, findVoucherById, findVouchers, updateVoucherById, markVoucherSent };
