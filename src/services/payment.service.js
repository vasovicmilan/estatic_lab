import mongoose from "mongoose";
import paymentRepo from "../repositories/payment.repository.js";
import { getPaymentPolicy } from "../config/runtime-settings.cache.js";
import { NOT_PAID, PAYMENT_METHOD_LABELS, PAYMENT_SOURCES, selectableMethods } from "../config/payment.config.js";
import { badRequest, conflict, notFound, validationError } from "../utils/error.util.js";
import { roundMoney } from "../utils/money.util.js";
import { formatMoney } from "../utils/price.util.js";
import { formatDateTime, getZonedDateKey, zonedInputToUtcDate } from "../utils/date.time.util.js";
import { logInfo } from "../utils/logger.util.js";

const ORDER_NOT_CHARGED = ["cancelled", "returned", "refunded"];
const APPOINTMENT_CHARGED = ["pending", "confirmed", "completed"];

/**
 * What the customer owes for this order/appointment/package in total, before anything is paid.
 * @param {string} sourceType
 * @param {any} doc
 * @returns {number}
 */
export function amountDue(sourceType, doc) {
  if (sourceType === "order") {
    return ORDER_NOT_CHARGED.includes(doc.status) ? 0 : roundMoney((doc.totalPrice || 0) - (doc.returnedAmount || 0));
  }
  if (sourceType === "appointment") return APPOINTMENT_CHARGED.includes(doc.status) ? roundMoney(doc.finalPrice) : 0;
  return doc.status === "cancelled" ? 0 : roundMoney(doc.pricePaid);
}

/**
 * Records made before payments were tracked have no `paidAmount`. A finished one is treated as paid in full,
 * because that is how the salon worked until then; anything else as not paid yet.
 * @param {string} sourceType
 * @param {any} doc
 * @returns {number}
 */
export function currentPaid(sourceType, doc) {
  if (doc.paidAmount !== undefined && doc.paidAmount !== null) return doc.paidAmount;
  const collected = sourceType === "package_purchase" ? doc.status !== "cancelled" : doc.status === "completed";
  return collected ? amountDue(sourceType, doc) : 0;
}

/**
 * What is still to be collected.
 * @param {string} sourceType
 * @param {any} doc
 * @returns {number}
 */
export function amountOwed(sourceType, doc) {
  return Math.max(0, roundMoney(amountDue(sourceType, doc) - (doc.waivedAmount || 0) - currentPaid(sourceType, doc)));
}

function legacyPaidAt(sourceType, doc) {
  if (sourceType === "order") return doc.completedAt || doc.updatedAt;
  return sourceType === "appointment" ? doc.startTime : doc.createdAt;
}

export function listMethods() {
  return selectableMethods(getPaymentPolicy()).map((value) => ({ value, label: PAYMENT_METHOD_LABELS[value] }));
}

/** The chosen method, or null for "not paid yet". Anything the settings do not allow is refused. */
export function resolveMethod(method) {
  if (method === undefined || method === null || method === "" || method === NOT_PAID) return null;
  if (!selectableMethods(getPaymentPolicy()).includes(method)) badRequest("Izabrani način plaćanja nije dostupan");
  return method;
}

// a date from the form means "that day"; the time of day does not matter, only that it stays inside it
function resolvePaidAt(input) {
  if (!input) return new Date();
  const day = String(input).slice(0, 10);
  const today = getZonedDateKey();
  if (day === today) return new Date();
  const date = zonedInputToUtcDate(`${day}T12:00`);
  if (!date || isNaN(date.getTime())) badRequest("Neispravan datum uplate");
  if (day > today) badRequest("Datum uplate ne može biti u budućnosti");
  return date;
}

async function loadSource(sourceType, sourceId, session) {
  if (!PAYMENT_SOURCES.includes(sourceType)) validationError("sourceType");
  const doc = await paymentRepo.findSource(sourceType, sourceId, { session });
  if (!doc) notFound({ order: "Porudžbina", appointment: "Termin", package_purchase: "Kupljeni paket" }[sourceType]);
  return doc;
}

/**
 * Starts tracking a record made before payments were recorded: what counted as collected becomes a real entry
 * dated when the money was taken, so past reports keep the same figure. Must run before its status changes.
 */
export async function startTracking(sourceType, sourceId, { session } = {}) {
  const doc = await loadSource(sourceType, sourceId, session);
  if (doc.paidAmount !== undefined && doc.paidAmount !== null) return doc;
  const collected = currentPaid(sourceType, doc);
  if (collected > 0) {
    await paymentRepo.createPayment(
      { kind: "payment", sourceType, source: doc._id, amount: collected, method: "legacy", paidAt: legacyPaidAt(sourceType, doc) },
      { session }
    );
  }
  return paymentRepo.setPaidAmount(sourceType, doc._id, collected, { session });
}

/** Writes one payment/refund and the new balance. `session` is required: the two must never disagree. */
export async function addMovement({ kind, sourceType, sourceId, amount, method, paidAt = new Date(), note = "", recordedBy = null }, { session }) {
  const value = roundMoney(amount);
  if (!(value > 0)) badRequest("Iznos mora biti veći od 0");
  const doc = await startTracking(sourceType, sourceId, { session });
  const paid = doc.paidAmount;
  const owed = amountOwed(sourceType, doc);
  let waived = 0;

  if (kind === "payment") {
    if (value > owed) badRequest(owed > 0 ? `Iznos je veći od preostalog duga (${formatMoney(owed)})` : "Nema preostalog duga za naplatu");
  } else if (value > paid) {
    badRequest(paid > 0 ? `Povraćaj je veći od uplaćenog iznosa (${formatMoney(paid)})` : "Nema uplaćenog novca za povraćaj");
  } else if (owed === 0) {
    // money given back on a settled bill (a complaint, goodwill) must not turn into a new debt
    waived = amountOwed(sourceType, { ...doc, paidAmount: roundMoney(paid - value) });
  }

  const entry = await paymentRepo.createPayment({ kind, sourceType, source: doc._id, amount: value, method, paidAt, note, recordedBy, ...(waived ? { waived } : {}) }, { session });
  await paymentRepo.setPaidAmount(sourceType, doc._id, roundMoney(kind === "payment" ? paid + value : paid - value), {
    ...(waived ? { waivedAmount: roundMoney((doc.waivedAmount || 0) + waived) } : {}),
    session,
  });
  return entry;
}

/** Records everything still owed as paid now. Nothing happens when there is nothing to pay. */
export async function settleRemaining(sourceType, sourceId, { method, recordedBy = null }, { session }) {
  const doc = await loadSource(sourceType, sourceId, session);
  const remaining = amountOwed(sourceType, doc);
  if (remaining <= 0) return null;
  return addMovement({ kind: "payment", sourceType, sourceId, amount: remaining, method, recordedBy }, { session });
}

/** Gives back everything that was paid. */
export async function refundRemaining(sourceType, sourceId, { method, recordedBy = null, note = "" }, { session }) {
  const doc = await loadSource(sourceType, sourceId, session);
  const paid = currentPaid(sourceType, doc);
  if (paid <= 0) return null;
  return addMovement({ kind: "refund", sourceType, sourceId, amount: paid, method, recordedBy, note }, { session });
}

async function inTransaction(work) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

/** Admin form/API: a payment or a refund entered by hand. */
export async function recordMovement(sourceType, sourceId, { kind = "payment", amount, method, paidAt, note } = {}, recordedBy = null) {
  if (!["payment", "refund"].includes(kind)) badRequest("Neispravna vrsta unosa");
  const chosen = resolveMethod(method);
  if (!chosen) badRequest("Izaberite način plaćanja");
  const date = resolvePaidAt(paidAt);
  const entry = await inTransaction((session) =>
    addMovement({ kind, sourceType, sourceId, amount: Number(amount), method: chosen, paidAt: date, note: note || "", recordedBy }, { session })
  );
  logInfo("Payment movement recorded", { sourceType, sourceId: String(sourceId), kind, amount: entry.amount, method: chosen });
  return mapEntry(entry);
}

export async function voidMovement(sourceType, sourceId, paymentId, reason, voidedBy = null) {
  const entry = await inTransaction(async (session) => {
    const doc = await loadSource(sourceType, sourceId, session);
    const existing = await paymentRepo.findPayment(paymentId, { sourceType, source: doc._id, session });
    if (!existing) notFound("Uplata");
    const balance = roundMoney(currentPaid(sourceType, doc) + (existing.kind === "payment" ? -existing.amount : existing.amount));
    if (existing.voidedAt) conflict("Ovaj unos je već storniran");
    if (balance < 0) badRequest("Prvo stornirajte povraćaj, jer je novac od ove uplate već vraćen");
    if (!(await paymentRepo.markVoided(paymentId, { voidedBy, voidReason: reason || "" }, { session }))) conflict("Ovaj unos je već storniran");
    await paymentRepo.setPaidAmount(sourceType, doc._id, balance, {
      ...(existing.waived ? { waivedAmount: Math.max(0, roundMoney((doc.waivedAmount || 0) - existing.waived)) } : {}),
      session,
    });
    return existing;
  });
  logInfo("Payment movement voided", { sourceType, sourceId: String(sourceId), paymentId: String(paymentId), amount: entry.amount });
  return mapEntry(entry);
}

/** The paid record itself is being deleted, so its money must not stay in the reports. */
export async function voidAllFor(sourceType, sourceId, { voidedBy = null, reason }, { session } = {}) {
  return paymentRepo.voidAllForSource(sourceType, sourceId, { voidedBy, voidReason: reason }, { session });
}

function mapEntry(entry) {
  const person = entry.recordedBy?.firstName ? `${entry.recordedBy.firstName} ${entry.recordedBy.lastName || ""}`.trim() : null;
  return {
    id: String(entry._id),
    vrsta: entry.kind,
    iznos: entry.amount,
    nacin: PAYMENT_METHOD_LABELS[entry.method],
    nacinRaw: entry.method,
    datum: formatDateTime(entry.paidAt),
    napomena: entry.note || null,
    evidentirao: person,
    stornirano: Boolean(entry.voidedAt),
    razlogStorniranja: entry.voidReason || null,
  };
}

/** Balance and history for one order/appointment/package. */
export async function getPaymentOverview(sourceType, sourceId) {
  const [doc, entries] = await Promise.all([loadSource(sourceType, sourceId), paymentRepo.findPaymentsBySource(sourceType, sourceId)]);
  const due = amountDue(sourceType, doc);
  const paid = currentPaid(sourceType, doc);
  return {
    zaNaplatu: due,
    placeno: paid,
    preostalo: amountOwed(sourceType, doc),
    zaPovracaj: Math.max(0, roundMoney(paid - due)),
    // nothing was recorded for it, the paid amount is assumed (see currentPaid)
    preEvidencije: paid > 0 && entries.length === 0,
    stavke: entries.map(mapEntry),
    nacini: listMethods(),
  };
}

export default {
  amountDue, amountOwed, currentPaid, listMethods, resolveMethod, startTracking, addMovement, settleRemaining, refundRemaining,
  recordMovement, voidMovement, voidAllFor, getPaymentOverview,
};
