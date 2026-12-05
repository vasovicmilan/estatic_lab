import voucherRepo from "../repositories/voucher.repository.js";
import couponRepo from "../repositories/coupon.repository.js";
import serviceRepo from "../repositories/service.repository.js";
import couponService from "./coupon.service.js";
import eventEmitter from "../events/event.emitter.js";
import { generateVoucherCode } from "../utils/voucher.util.js";
import { getEndOfDayInZone, formatDate } from "../utils/date.time.util.js";
import { formatMoney } from "../utils/price.util.js";
import { validationError, notFound, conflict, badRequest } from "../utils/error.util.js";
import { logInfo } from "../utils/logger.util.js";

export { VOUCHER_KINDS } from "../models/voucher.model.js";

const DEFAULT_VALID_DAYS = 90;
const MAX_VALID_DAYS = 3 * 365;
const MAX_SERVICES = 20;
const toIdArray = (v) => (Array.isArray(v) ? v : v ? [v] : []).map(String).filter(Boolean);

export const VOUCHER_STATE_LABELS = {
  active: "Aktivan",
  partly_used: "Delimično iskorišćen",
  used: "Iskorišćen",
  expired: "Istekao",
  cancelled: "Poništen",
};

/**
 * Where a voucher stands, read from the voucher and its coupon: cancelled > used up > expired >
 * partly used > active. `coupon` must be populated (usedCount, usageHistory, discountValue, hasBalance).
 */
export function getVoucherState(voucher, now = new Date()) {
  if (voucher.status === "cancelled") return "cancelled";
  const coupon = voucher.coupon || {};
  const remaining = couponService.getRemainingBalance(coupon);
  if (voucher.kind === "service") {
    if ((coupon.usedCount || 0) > 0) return "used";
  } else if (remaining !== null && remaining <= 0) {
    return "used";
  }
  if (voucher.validUntil && new Date(voucher.validUntil) < now) return "expired";
  if (voucher.kind === "amount" && remaining !== null && remaining < (voucher.amount || 0)) return "partly_used";
  return "active";
}

/** The date the admin picked (YYYY-MM-DD) as the end of that calendar day in the salon's timezone. */
function resolveValidUntil(input, now = new Date()) {
  let end;
  if (!input) {
    end = getEndOfDayInZone(new Date(now.getTime() + DEFAULT_VALID_DAYS * 24 * 60 * 60 * 1000));
  } else {
    const parsed = new Date(`${String(input).slice(0, 10)}T12:00:00Z`); // noon UTC is the same calendar day in Belgrade
    if (Number.isNaN(parsed.getTime())) validationError("validUntil");
    end = getEndOfDayInZone(parsed);
  }
  if (end <= now) badRequest("Datum isteka vaučera mora biti u budućnosti");
  if (end.getTime() - now.getTime() > MAX_VALID_DAYS * 24 * 60 * 60 * 1000) badRequest("Vaučer ne može važiti duže od 3 godine");
  return end;
}

async function resolveServices(ids) {
  const unique = [...new Set(toIdArray(ids))];
  if (!unique.length) badRequest("Izaberite bar jednu uslugu za vaučer");
  if (unique.length > MAX_SERVICES) badRequest(`Vaučer može da pokrije najviše ${MAX_SERVICES} usluga`);
  const found = await Promise.all(unique.map((id) => serviceRepo.findServiceById(id)));
  if (found.some((s) => !s)) notFound("Usluga");
  return found;
}

async function mintCoupon({ kind, services, amount, validUntil }) {
  const base = {
    minValue: 0,
    applicablePackages: [],
    productDiscount: null, // a voucher never discounts shop products
    validFrom: new Date(),
    validUntil,
    isActive: true,
    origin: "voucher",
  };
  const spec =
    kind === "service"
      ? { ...base, discountType: "percentage", discountValue: 100, maxDiscountAmount: null, maxUses: 1, maxUsesPerUser: 1, applicableServices: services.map((s) => s._id), hasBalance: false }
      : // a pot of money: only the balance and the expiry limit it, not the number of uses
        { ...base, discountType: "fixed", discountValue: amount, maxDiscountAmount: null, maxUses: null, maxUsesPerUser: null, applicableServices: [], hasBalance: true };

  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await couponRepo.createCoupon({ ...spec, code: generateVoucherCode() });
    } catch (error) {
      if (error?.code !== 11000) throw error; // only a code collision is worth another try
    }
  }
  throw new Error("Nije moguće generisati jedinstven kod vaučera");
}

/** Everything the email (and the booking link in it) needs. */
async function buildIssuedPayload(voucher) {
  let serviceSlug = null;
  if (voucher.kind === "service" && voucher.services?.length === 1) {
    const only = voucher.services[0];
    const service = only?.slug ? only : await serviceRepo.findServiceById(only);
    serviceSlug = service?.slug || null;
  }
  return {
    voucherId: String(voucher._id),
    email: voucher.recipientEmail,
    recipientName: voucher.recipientName || "",
    buyerName: voucher.buyerName || "",
    message: voucher.message || "",
    label: voucher.label,
    kind: voucher.kind,
    code: voucher.code,
    validUntil: voucher.validUntil,
    serviceSlug,
  };
}

/**
 * Issues a voucher AFTER the money was received outside the system: mints a single-use coupon
 * (a free treatment) or a coupon with a balance (an amount), saves the voucher and emails the recipient.
 */
export async function createVoucher(data, actorId = null) {
  const kind = data.kind;
  if (!["service", "amount"].includes(kind)) validationError("kind");
  const recipientEmail = String(data.recipientEmail || "").trim().toLowerCase();
  if (!recipientEmail) validationError("recipientEmail");

  const amountPaid = Number(data.amountPaid);
  if (!Number.isFinite(amountPaid) || amountPaid < 0) badRequest("Uplaćeni iznos mora biti 0 ili veći (0 = poklon salona)");

  const validUntil = resolveValidUntil(data.validUntil);

  let services = [];
  let amount = null;
  let label;
  if (kind === "service") {
    services = await resolveServices(data.services);
    label = services.map((s) => s.name).join(" / ");
  } else {
    amount = Number(data.amount);
    if (!Number.isFinite(amount) || amount <= 0) badRequest("Iznos vaučera mora biti veći od 0");
    label = `Vaučer u vrednosti od ${formatMoney(amount)}`;
  }

  const coupon = await mintCoupon({ kind, services, amount, validUntil });
  let voucher;
  try {
    voucher = await voucherRepo.createVoucher({
      coupon: coupon._id,
      code: coupon.code,
      kind,
      services: services.map((s) => s._id),
      amount,
      label,
      recipientEmail,
      recipientName: String(data.recipientName || "").trim(),
      buyerName: String(data.buyerName || "").trim(),
      message: String(data.message || "").trim(),
      amountPaid,
      paymentNote: String(data.paymentNote || "").trim(),
      validUntil,
      createdBy: actorId || null,
    });
  } catch (error) {
    await couponRepo.deleteCouponById(coupon._id).catch(() => {}); // no orphan coupon without its voucher
    throw error;
  }

  logInfo("Voucher issued", { voucherId: String(voucher._id), kind, amountPaid, actorId: actorId ? String(actorId) : null });
  eventEmitter.emit("voucher:issued", await buildIssuedPayload({ ...voucher, services }));
  return voucher;
}

export async function resendVoucher(voucherId) {
  const voucher = await voucherRepo.findVoucherById(voucherId);
  if (!voucher) notFound("Vaučer");
  const state = getVoucherState(voucher);
  if (state === "cancelled" || state === "used") conflict("Vaučer je poništen ili iskorišćen - nema smisla ponovo ga slati");
  eventEmitter.emit("voucher:issued", await buildIssuedPayload(voucher));
  return voucher;
}

/** Stops a voucher from being used any further (e.g. the payment was returned). Money already spent stays spent. */
export async function cancelVoucher(voucherId, actorId, note = "") {
  const voucher = await voucherRepo.findVoucherById(voucherId);
  if (!voucher) notFound("Vaučer");
  if (voucher.status === "cancelled") conflict("Vaučer je već poništen");
  if (voucher.kind === "service" && (voucher.coupon?.usedCount || 0) > 0) {
    conflict("Vaučer je već iskorišćen - poništite termin na koji je potrošen, pa onda vaučer");
  }
  await couponRepo.updateCouponById(voucher.coupon._id, { isActive: false });
  const updated = await voucherRepo.updateVoucherById(voucherId, {
    status: "cancelled",
    cancelledAt: new Date(),
    cancelledBy: actorId || null,
    cancelNote: String(note || "").slice(0, 200),
  });
  logInfo("Voucher cancelled", { voucherId: String(voucherId), actorId: actorId ? String(actorId) : null });
  return updated;
}

export async function markVoucherSent(voucherId) {
  return voucherRepo.markVoucherSent(voucherId);
}

export async function listVouchers({ search = "", status = "", limit = 10, page = 1 } = {}) {
  const result = await voucherRepo.findVouchers({ search, status: status || null, limit, page });
  const now = new Date();
  const data = result.data.map((v) => {
    const state = getVoucherState(v, now);
    const remaining = v.kind === "amount" ? couponService.getRemainingBalance(v.coupon) : null;
    return {
      id: String(v._id),
      couponId: v.coupon?._id ? String(v.coupon._id) : null,
      kod: v.code,
      primalac: v.recipientName ? `${v.recipientName} (${v.recipientEmail})` : v.recipientEmail,
      sta: v.label,
      placeno: formatMoney(v.amountPaid || 0),
      preostalo: remaining === null ? "-" : formatMoney(remaining),
      status: VOUCHER_STATE_LABELS[state],
      vaziDo: formatDate(v.validUntil),
      poslato: v.sentAt ? formatDate(v.sentAt) : "nije",
    };
  });
  return { data, total: result.total, page: result.page, limit: result.limit, totalPages: result.totalPages };
}

export async function getVoucherDetail(voucherId) {
  const voucher = await voucherRepo.findVoucherById(voucherId);
  if (!voucher) notFound("Vaučer");
  const services = await Promise.all((voucher.services || []).map((id) => serviceRepo.findServiceById(id)));
  const usage = voucher.coupon?._id ? await couponService.getCouponUsageOverview(String(voucher.coupon._id)) : null;
  return { voucher, state: getVoucherState(voucher), services: services.filter(Boolean), usage };
}

export default { createVoucher, resendVoucher, cancelVoucher, markVoucherSent, listVouchers, getVoucherDetail, getVoucherState };
