import crypto from "crypto";
import mongoose from "mongoose";
import * as clubRepo from "../repositories/club.repository.js";
import * as eventRepo from "../repositories/club-event.repository.js";
import userRepo from "../repositories/user.repository.js";
import roleService from "./role.service.js";
import { CLUB_PAYMENT_METHODS } from "../models/club-payment.model.js";
import { badRequest, conflict, notFound } from "../utils/error.util.js";
import { logInfo } from "../utils/logger.util.js";

const DAY_MS = 24 * 60 * 60 * 1000;
// a second click (or two staff members) within this window must not take two visits
const DOUBLE_ENTRY_WINDOW_MS = 60 * 1000;

export const isUsablePayment = (payment, now = new Date()) =>
  payment.status === "active" && payment.visitsUsed < payment.visitsTotal && (!payment.expiresAt || new Date(payment.expiresAt) >= now);

export const visitsLeft = (payments, now = new Date()) =>
  payments.filter((p) => isUsablePayment(p, now)).reduce((sum, p) => sum + (p.visitsTotal - p.visitsUsed), 0);

/** The payment the next visit comes from: the one that expires first, then the oldest. */
export function pickPayment(payments, now = new Date()) {
  const end = (p) => (p.expiresAt ? new Date(p.expiresAt).getTime() : Infinity);
  return (
    payments
      .filter((p) => isUsablePayment(p, now))
      .sort((a, b) => end(a) - end(b) || new Date(a.paidAt) - new Date(b.paidAt))[0] || null
  );
}

/**
 * The role follows the card upwards only. Anyone with a higher role keeps it, and so does every
 * back-office role (managers sit below "club member" by priority but would lose the admin panel).
 */
export function shouldBecomeMember(currentRole, memberRole) {
  if (currentRole?.permissions?.includes("access_admin_panel")) return false;
  return (currentRole?.priority ?? 0) < memberRole.priority;
}

async function requireCard(cardId) {
  const card = await clubRepo.findCardById(cardId);
  if (!card) notFound("Članska kartica");
  return card;
}

// ---- plans ----

export const listPlans = ({ onlyActive = false } = {}) => clubRepo.findPlans(onlyActive ? { isActive: true } : {});

export async function getPlan(planId) {
  const plan = await clubRepo.findPlanById(planId);
  if (!plan) notFound("Plan");
  return plan;
}

// the admin form sends a hidden "0" before the checkbox's "1", so a ticked box arrives as ["0", "1"]
export const isTicked = (value) => [true, "1", "on", "true"].includes([value].flat().pop());

const planData = (data) => ({
  name: String(data.name || "").trim(),
  price: Number(data.price),
  description: String(data.description || "").trim(),
  visits: Number(data.visits),
  validDays: data.validDays ? Number(data.validDays) : null,
  isActive: isTicked(data.isActive),
});

export const createPlan = (data) => clubRepo.createPlan(planData(data));

export async function updatePlan(planId, data) {
  await getPlan(planId);
  return clubRepo.updatePlan(planId, planData(data));
}

export async function deletePlan(planId) {
  await getPlan(planId);
  if (await clubRepo.countPaymentsByPlan(planId)) conflict("Po ovom planu postoje uplate, pa se ne može obrisati. Isključite „Aktivan“ da se više ne nudi.");
  await clubRepo.deletePlan(planId);
}

// ---- cards and payments ----

export async function issueCard({ userId, notes = "" }, actorId) {
  const user = await userRepo.findUserById(userId, { populateFields: ["role"] });
  if (!user) notFound("Korisnik");
  if (await clubRepo.findCardByUser(userId)) conflict("Korisnik već ima člansku karticu");

  const memberRole = await roleService.findRoleByName("club member");
  if (!memberRole) badRequest("Rola „club member“ ne postoji - pokrenite seed rola");

  const card = await clubRepo.createCard({
    user: userId,
    number: `KL-${crypto.randomBytes(4).toString("hex")}`,
    notes: String(notes || "").trim(),
    createdBy: actorId,
  });

  if (shouldBecomeMember(user.role, memberRole)) {
    // tokenValidAfter ends the old sessions, so the next login carries the new permissions
    await userRepo.updateUserById(userId, { role: memberRole._id, tokenValidAfter: new Date() });
  }

  logInfo("Club card issued", { cardId: String(card._id), userId: String(userId) });
  return card;
}

export async function recordPayment(cardId, { planId, amountPaid, method = "cash" }, actorId, now = new Date()) {
  await requireCard(cardId);
  const plan = await getPlan(planId);
  if (!plan.isActive) badRequest("Ovaj plan više nije aktivan");
  const amount = amountPaid === undefined || amountPaid === "" ? plan.price : Number(amountPaid);
  if (!Number.isFinite(amount) || amount < 0) badRequest("Uplaćeni iznos mora biti 0 ili veći");
  if (!CLUB_PAYMENT_METHODS.includes(method)) badRequest("Nepoznat način uplate");

  return clubRepo.createPayment({
    card: cardId,
    plan: plan._id,
    planName: plan.name,
    visitsTotal: plan.visits,
    amountPaid: amount,
    method,
    paidAt: now,
    expiresAt: plan.validDays ? new Date(now.getTime() + plan.validDays * DAY_MS) : null,
    recordedBy: actorId,
  });
}

export async function cancelPayment(cardId, paymentId) {
  const payment = await clubRepo.findPaymentById(paymentId);
  if (!payment || String(payment.card) !== String(cardId)) notFound("Uplata");
  if (!(await clubRepo.cancelUnusedPayment(paymentId))) conflict("Uplata je već poništena ili su sa nje skinuti dolasci");
}

export async function updateCard(cardId, { notes = "", status }) {
  await requireCard(cardId);
  if (!["active", "paused"].includes(status)) badRequest("Nepoznat status kartice");
  return clubRepo.updateCard(cardId, { notes: String(notes || "").trim(), status });
}

/** Only for a card made by mistake: one with payments or visits stays, pause it instead. */
export async function deleteCard(cardId) {
  const card = await requireCard(cardId);
  const [payments, attendances, registrations] = await Promise.all([
    clubRepo.findPaymentsByCards([cardId]),
    clubRepo.findAttendances(cardId, 1000),
    eventRepo.findRegistrations({ card: cardId, status: { $ne: "cancelled" } }),
  ]);
  if (payments.some((p) => p.status === "active")) conflict("Kartica ima uplate. Prvo ih poništite ili karticu samo pauzirajte.");
  if (attendances.some((a) => !a.voidedAt)) conflict("Kartica ima evidentirane dolaske, pa se ne briše. Možete je pauzirati.");
  if (registrations.length) conflict("Na kartici postoje prijave za termine. Prvo ih otkažite ili karticu pauzirajte.");

  await eventRepo.detachCard(cardId);
  await clubRepo.deleteCardWithTrail(cardId);

  // the member role came with the card, so it leaves with it
  const userId = card.user?._id;
  if (userId) {
    const user = await userRepo.findUserById(userId, { populateFields: ["role"] });
    if (user?.role?.name === "club member") {
      const defaultRole = await roleService.findDefaultRole();
      if (defaultRole) await userRepo.updateUserById(userId, { role: defaultRole._id, tokenValidAfter: new Date() });
    }
  }
  return card;
}

/** Fixes a wrongly typed amount or method. The plan and the visits it bought stay as they were. */
export async function updatePayment(cardId, paymentId, { amountPaid, method }) {
  const payment = await clubRepo.findPaymentById(paymentId);
  if (!payment || String(payment.card) !== String(cardId)) notFound("Uplata");
  const amount = Number(amountPaid);
  if (amountPaid === "" || amountPaid === undefined || !Number.isFinite(amount) || amount < 0) badRequest("Neispravan uplaćeni iznos");
  if (!CLUB_PAYMENT_METHODS.includes(method)) badRequest("Nepoznat način uplate");
  if (!(await clubRepo.updateActivePayment(paymentId, { amountPaid: amount, method }))) conflict("Poništena uplata se ne menja");
  return { before: { amountPaid: payment.amountPaid, method: payment.method }, after: { amountPaid: amount, method } };
}

export async function setCardStatus(cardId, status) {
  await requireCard(cardId);
  if (!["active", "paused"].includes(status)) badRequest("Nepoznat status kartice");
  return clubRepo.updateCard(cardId, { status });
}

// ---- visits ----

export async function recordVisit(cardId, actorId, now = new Date(), { sessionId = null } = {}) {
  const card = await requireCard(cardId);
  if (card.status !== "active") badRequest("Kartica je pauzirana");
  const payment = pickPayment(await clubRepo.findPaymentsByCards([cardId]), now);
  if (!payment) badRequest("Na kartici nema preostalih dolazaka");

  const session = await mongoose.startSession();
  try {
    let visit;
    await session.withTransaction(async () => {
      // writing to the card first makes two simultaneous entries conflict instead of both passing
      await mongoose.model("ClubCard").updateOne({ _id: cardId }, { $set: { updatedAt: now } }, { session });
      // checked inside the transaction, so a retried second entry sees the first one
      if (await clubRepo.findRecentAttendance(cardId, new Date(now.getTime() - DOUBLE_ENTRY_WINDOW_MS), { session })) {
        conflict("Dolazak je upravo evidentiran. Ako je ovo drugi dolazak, pokušajte ponovo za minut.");
      }
      if (!(await clubRepo.consumeVisit(payment._id, { session }))) conflict("Dolasci sa ove uplate su upravo potrošeni, pokušajte ponovo");
      visit = await clubRepo.createAttendance({ card: cardId, payment: payment._id, attendedAt: now, recordedBy: actorId, session: sessionId }, { session });
    });
    return visit;
  } finally {
    await session.endSession();
  }
}

export async function voidVisit(cardId, attendanceId, actorId) {
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const visit = await clubRepo.voidAttendance(attendanceId, cardId, actorId, { session });
      if (!visit) conflict("Dolazak je već poništen ili ne postoji");
      await clubRepo.returnVisit(visit.payment, { session });
    });
  } finally {
    await session.endSession();
  }
  // a visit that came from an event sign-up puts that sign-up back on the list
  await eventRepo.reopenByAttendance(attendanceId);
}

// ---- reading ----

export async function listCards({ search = "", status = "", limit = 10, page = 1 } = {}) {
  const filter = {};
  if (status) filter.status = status;
  const term = String(search).trim();
  if (term) {
    const users = await userRepo.findUsers({ search: term, limit: 200, page: 1, filters: {} });
    const rx = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [{ number: rx }, { user: { $in: users.data.map((u) => u._id) } }];
  }
  const result = await clubRepo.findCards({ filter, limit, page });
  const payments = await clubRepo.findPaymentsByCards(result.data.map((c) => c._id));
  const data = result.data.map((card) => ({ ...card, visitsLeft: visitsLeft(payments.filter((p) => String(p.card) === String(card._id))) }));
  return { ...result, data };
}

async function withHistory(card) {
  const [payments, attendances] = await Promise.all([clubRepo.findPaymentsByCards([card._id]), clubRepo.findAttendances(card._id)]);
  return { card, payments, attendances, visitsLeft: visitsLeft(payments) };
}

export async function getCardDetail(cardId) {
  return withHistory(await requireCard(cardId));
}

/** The signed-in person's own card, or null when they are not a member. */
export async function getMyCard(userId) {
  const card = await clubRepo.findCardByUser(userId);
  return card ? withHistory(card) : null;
}

export const getCardUserIds = async () => (await clubRepo.findAllCardUserIds()).map(String);

export default {
  deletePlan, updateCard, deleteCard, updatePayment,
  listPlans,
  getPlan,
  createPlan,
  updatePlan,
  issueCard,
  recordPayment,
  cancelPayment,
  setCardStatus,
  recordVisit,
  voidVisit,
  listCards,
  getCardDetail,
  getMyCard,
  getCardUserIds,
};
