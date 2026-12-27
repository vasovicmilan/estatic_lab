import crypto from "crypto";
import mongoose from "mongoose";
import * as clubRepo from "../repositories/club.repository.js";
import * as eventRepo from "../repositories/club-event.repository.js";
import userRepo from "../repositories/user.repository.js";
import * as roleRepo from "../repositories/role.repository.js";
import partnerRepo from "../repositories/partner.repository.js";
import employeeRepo from "../repositories/employee.repository.js";
import userService from "./user.service.js";
import eventEmitter from "../events/event.emitter.js";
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

/** The referrer must be a real account and not the new member themselves (staff may bring themselves in). */
async function requireReferrer(referredById, userId) {
  if (!referredById) badRequest("Izaberite ko je doveo člana");
  const referrer = await userRepo.findUserById(referredById);
  if (!referrer) badRequest("Osoba koja je dovela člana ne postoji");
  if (String(referredById) === String(userId)) badRequest("Član ne može sam sebe da dovede");
  return referredById;
}

export async function issueCard({ userId, notes = "", referredById }, actorId) {
  const user = await userRepo.findUserById(userId, { populateFields: ["role"] });
  if (!user) notFound("Korisnik");
  if (await clubRepo.findCardByUser(userId)) conflict("Korisnik već ima člansku karticu");
  await requireReferrer(referredById, userId);

  const memberRole = await roleService.findRoleByName("club member");
  if (!memberRole) badRequest("Rola „club member“ ne postoji - pokrenite seed rola");

  const card = await clubRepo.createCard({
    user: userId,
    number: `KL-${crypto.randomBytes(4).toString("hex")}`,
    notes: String(notes || "").trim(),
    referredBy: referredById,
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

export async function updateCard(cardId, { notes = "", status, referredById }) {
  const card = await requireCard(cardId);
  if (!["active", "paused"].includes(status)) badRequest("Nepoznat status kartice");
  const changes = { notes: String(notes || "").trim(), status };
  // older cards have nobody set, and the form may leave it that way
  if (referredById) changes.referredBy = await requireReferrer(referredById, card.user?._id);
  return clubRepo.updateCard(cardId, changes);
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
      await clubRepo.touchCard(cardId, now, { session });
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

/** Members the front desk can put on a term. */
export const listActiveCards = async () => (await clubRepo.findCards({ filter: { status: "active" }, limit: 500 })).data;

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

// ---- staff (trainers) ----

const personName = (u) => [u?.firstName, u?.lastName].filter(Boolean).join(" ");

/** Everyone on our side who can bring a person in: admins, trainers, employees and partners. */
export async function listTeamReferrers() {
  const [roles, partnerIds, employeeIds] = await Promise.all([
    roleRepo.findRolesByPermission("manage_club_schedule"),
    partnerRepo.findActivePartnerUserIds(),
    employeeRepo.findActiveEmployeeUserIds(),
  ]);
  const [staff, profiles] = await Promise.all([
    userRepo.findActiveUsersByRoles(roles.map((r) => r._id)),
    userRepo.findNotSuspendedByIds([...partnerIds, ...employeeIds]),
  ]);
  const partners = new Set(partnerIds);
  const seen = new Set();
  return [...staff, ...profiles]
    .filter((u) => !seen.has(String(u._id)) && seen.add(String(u._id)))
    .map((u) => ({ value: String(u._id), label: `${personName(u)} (${partners.has(String(u._id)) ? "partner" : "tim"})` }));
}

/** The admin's list: the team first, then the members. */
export async function listReferrerOptions() {
  const [options, cards] = await Promise.all([listTeamReferrers(), clubRepo.findAllCards()]);
  const taken = new Set(options.map((o) => o.value));
  for (const card of cards) {
    if (card.user && !taken.has(String(card.user._id))) options.push({ value: String(card.user._id), label: `${personName(card.user)} (član)` });
  }
  return options;
}

/** How many cards name this person as the one who brought the member in. */
export async function countBroughtMembers(userId) {
  const cards = await clubRepo.findCardsOfStaff(userId);
  return cards.filter((c) => String(c.referredBy?._id || c.referredBy) === String(userId)).length;
}

export async function listStaffMembers(staffId) {
  const cards = await clubRepo.findCardsOfStaff(staffId);
  const payments = await clubRepo.findPaymentsByCards(cards.map((c) => c._id));
  return cards.map((card) => {
    const own = payments.filter((p) => String(p.card) === String(card._id));
    return { ...card, visitsLeft: visitsLeft(own), expiresAt: pickPayment(own)?.expiresAt || null };
  });
}

/**
 * A trainer signs someone up: an existing account is used as it is, otherwise a guest account is
 * created (the person sets a password from the email). The amount is always the plan price.
 */
export async function registerMember(staffId, { email, firstName, lastName, phone, planId, method, referredById, notes }) {
  const referrer = referredById || staffId;
  if (String(referrer) !== String(staffId)) {
    const [team, mine] = await Promise.all([listTeamReferrers(), clubRepo.findCardsOfStaff(staffId)]);
    const allowed = team.some((t) => t.value === String(referrer)) || mine.some((c) => String(c.user?._id) === String(referrer));
    if (!allowed) badRequest("Možete izabrati sebe, nekog iz tima, partnera ili svog člana");
  }
  // checked before an account is made, so a wrong plan leaves nothing behind
  if (planId && !(await getPlan(planId)).isActive) badRequest("Ovaj plan više nije aktivan");

  const address = String(email || "").toLowerCase().trim();
  let user = await userRepo.findUserByEmail(address);
  const isNewAccount = !user;
  if (user?.status === "suspended") badRequest("Ovaj nalog je suspendovan. Javite se administratoru.");
  if (!user) user = await userService.createGuestUser({ firstName, lastName, email: address, phone });

  const card = await issueCard({ userId: String(user._id), referredById: String(referrer), notes }, staffId);
  const payment = planId ? await recordPayment(String(card._id), { planId, method }, staffId) : null;
  // the 30-day "claim your account" link, the same one guest bookings and orders use
  if (isNewAccount) eventEmitter.emit("user:guest_created", { email: address, firstName: user.firstName, resetToken: user.resetToken, source: "club" });
  return { card, payment, isNewAccount };
}

/** A new membership on a card the trainer brought in or opened. */
export async function renewMember(staffId, cardId, { planId, method }, now = new Date()) {
  const card = await requireCard(cardId);
  const mine = [card.referredBy?._id || card.referredBy, card.createdBy].some((id) => id && String(id) === String(staffId));
  if (!mine) notFound("Članska kartica");
  const recent = (await clubRepo.findPaymentsByCards([cardId])).some(
    (p) => p.status === "active" && String(p.plan) === String(planId) && now - new Date(p.paidAt) < DOUBLE_ENTRY_WINDOW_MS
  );
  if (recent) conflict("Ova uplata je upravo evidentirana");
  return recordPayment(cardId, { planId, method }, staffId, now);
}

export default {
  listTeamReferrers, listReferrerOptions, countBroughtMembers, listStaffMembers, registerMember, renewMember,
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
  listActiveCards,
  getCardDetail,
  getMyCard,
  getCardUserIds,
};
