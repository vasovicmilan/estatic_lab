import crypto from "crypto";
import mongoose from "mongoose";
import * as eventRepo from "../repositories/club-event.repository.js";
import * as clubRepo from "../repositories/club.repository.js";
import userRepo from "../repositories/user.repository.js";
import * as roleRepo from "../repositories/role.repository.js";
import clubService, { visitsLeft, isTicked } from "./club.service.js";
import emailService from "./email.service.js";
import { CLUB_EVENT_TYPES, CLUB_EVENT_VISIBILITY } from "../models/club-event.model.js";
import { CLUB_PAYMENT_METHODS } from "../models/club-payment.model.js";
import { CLUB_PATH, CLUB_REMINDER_HOURS_BEFORE } from "../config/club.config.js";
import { badRequest, conflict, notFound } from "../utils/error.util.js";
import { generateUniqueSlug } from "../utils/slug.util.js";
import { zonedInputToUtcDate, formatDateTime } from "../utils/date.time.util.js";
import { buildPhoneRecord, decryptPhone } from "../utils/phone.util.js";
import { buildSiteUrl } from "../utils/link.builder.js";
import { deleteUploadedFile } from "../utils/file-cleanup.util.js";
import { logInfo, logError } from "../utils/logger.util.js";

const HOUR_MS = 60 * 60 * 1000;

/** "2026-12-26T09:00" moved by whole weeks, keeping the same wall-clock time across a DST change. */
export function addWeeksToInput(input, weeks) {
  const match = String(input || "").match(/^(\d{4})-(\d{2})-(\d{2})(T\d{2}:\d{2})/);
  if (!match) return null;
  const [, y, m, d, time] = match;
  return new Date(Date.UTC(+y, +m - 1, +d + weeks * 7)).toISOString().slice(0, 10) + time;
}

// ---- events (admin) ----

const eventData = (data) => ({
  name: String(data.name || "").trim(),
  type: CLUB_EVENT_TYPES.includes(data.type) ? data.type : "redovni",
  visibility: CLUB_EVENT_VISIBILITY.includes(data.visibility) ? data.visibility : "public",
  category: data.category || null,
  shortDescription: String(data.shortDescription || "").trim(),
  description: String(data.description || "").trim(),
  durationMinutes: Number(data.durationMinutes),
  capacity: Number(data.capacity),
  price: Number(data.price || 0),
  isActive: isTicked(data.isActive),
});

export const listEvents = (filter = {}) => eventRepo.findEvents(filter);

export async function getEvent(eventId) {
  const event = await eventRepo.findEventById(eventId);
  if (!event) notFound("Događaj");
  return event;
}

export async function createEvent(data, coverImage = null) {
  const payload = eventData(data);
  const slug = await generateUniqueSlug(payload.name, eventRepo.eventSlugExists);
  return eventRepo.createEvent({ ...payload, slug, coverImage });
}

export async function updateEvent(eventId, data, coverImage = null) {
  const existing = await getEvent(eventId);
  const payload = eventData(data);
  if (coverImage) payload.coverImage = coverImage;
  else if (existing.coverImage) payload.coverImage = { img: existing.coverImage.img, imgDesc: data.coverImageDesc || existing.coverImage.imgDesc };
  const updated = await eventRepo.updateEvent(eventId, payload);
  if (coverImage && existing.coverImage?.img) await deleteUploadedFile(existing.coverImage.img);
  return updated;
}

export async function deleteEvent(eventId) {
  const event = await getEvent(eventId);
  const sessions = await eventRepo.findSessions({ event: eventId }, { limit: 1000 });
  const ids = sessions.map((s) => s._id);
  const history = await eventRepo.findRegistrations({ session: { $in: ids }, status: { $ne: "cancelled" } });
  if (history.length) conflict("Na terminima ovog događaja postoje prijave ili dolasci. Isključite „Aktivan“ da se sakrije sa sajta.");
  for (const id of ids) {
    if (!(await eventRepo.deleteEmptySession(id))) conflict("Neko se upravo prijavio, pokušajte ponovo");
    await eventRepo.deleteRegistrations({ session: id });
  }
  await eventRepo.deleteEvent(eventId);
  if (event.coverImage?.img) await deleteUploadedFile(event.coverImage.img);
  return event;
}

// ---- sessions (admin) ----

/** Who can be put on a term: active accounts whose role may run the schedule (trainers, employees, admins). */
export async function listHostCandidates() {
  const roles = await roleRepo.findRolesByPermission("manage_club_schedule");
  return userRepo.findActiveUsersByRoles(roles.map((r) => r._id));
}

async function pickHosts(input) {
  const ids = [...new Set([input ?? []].flat().map(String).filter(Boolean))];
  if (!ids.length) return [];
  const allowed = new Set((await listHostCandidates()).map((u) => String(u._id)));
  if (ids.some((id) => !allowed.has(id))) badRequest("Izabrana osoba ne može biti domaćin termina");
  return ids;
}

export async function setSessionHosts(sessionId, hosts) {
  await getSession(sessionId);
  return eventRepo.setSessionHosts(sessionId, await pickHosts(hosts));
}

/** Changes one term. People already signed up get a mail when the time moves. */
export async function updateSession(sessionId, { startsAt, capacity, hosts }, now = new Date()) {
  const found = await getSession(sessionId);
  if (found.status === "cancelled") conflict("Otkazan termin se ne menja");
  const start = zonedInputToUtcDate(startsAt);
  if (!start || Number.isNaN(start.getTime())) badRequest("Neispravan datum i vreme");
  const moved = start.getTime() !== new Date(found.startsAt).getTime();
  if (moved && start <= now) badRequest("Novo vreme mora biti u budućnosti");
  const places = Number(capacity);
  if (!Number.isInteger(places) || places < 1) badRequest("Neispravan broj mesta");
  if (places < found.registeredCount) conflict(`Već je prijavljeno ${found.registeredCount}, broj mesta ne može biti manji`);

  const updated = await eventRepo.updateSession(sessionId, {
    startsAt: start,
    endsAt: new Date(start.getTime() + found.event.durationMinutes * 60000),
    capacity: places,
    hosts: await pickHosts(hosts),
  });
  if (!updated) conflict("Broj prijavljenih se upravo promenio, pokušajte ponovo");

  let notified = 0;
  if (moved) {
    const registrations = await eventRepo.findRegistrations({ session: sessionId, status: "registered" });
    for (const registration of registrations) {
      await eventRepo.updateRegistration(registration._id, { reminderSentAt: null });
      if (await safeMail("sendClubSessionChangedEmail", registration, { ...found, startsAt: start })) notified += 1;
    }
  }
  return { moved, notified };
}

export async function deleteSession(sessionId) {
  const found = await getSession(sessionId);
  const history = await eventRepo.findRegistrations({ session: sessionId, status: { $ne: "cancelled" } });
  if (history.some((r) => r.status === "registered")) conflict("Na terminu ima prijavljenih. Prvo ga otkažite (dobijaju mejl), pa onda obrišite.");
  if (history.length) conflict("Termin ima evidentirane dolaske ili izostanke, pa ostaje u istoriji.");
  // a cancelled term already holds no places
  if (!(await eventRepo.deleteEmptySession(sessionId))) conflict("Neko se upravo prijavio, pokušajte ponovo");
  await eventRepo.deleteRegistrations({ session: sessionId });
  return found;
}

export async function deleteRegistration(sessionId, registrationId) {
  const registration = await eventRepo.findRegistrationById(registrationId);
  if (!registration || String(registration.session) !== String(sessionId)) notFound("Prijava");
  if (registration.status !== "cancelled") conflict("Briše se samo otkazana prijava. Prvo je otkažite.");
  await eventRepo.deleteRegistrations({ _id: registrationId, status: "cancelled" });
}

export async function addSessions(eventId, { startsAt, capacity, hosts, repeatWeeks = 1 }, now = new Date()) {
  const event = await getEvent(eventId);
  const weeks = Math.min(Math.max(Number(repeatWeeks) || 1, 1), 26);
  const hostIds = await pickHosts(hosts);
  const list = [];
  for (let i = 0; i < weeks; i += 1) {
    const start = zonedInputToUtcDate(addWeeksToInput(startsAt, i));
    if (!start || Number.isNaN(start.getTime())) badRequest("Neispravan datum i vreme");
    if (start <= now) badRequest("Termin mora biti u budućnosti");
    list.push({
      event: event._id,
      startsAt: start,
      endsAt: new Date(start.getTime() + event.durationMinutes * 60000),
      capacity: Number(capacity) || event.capacity,
      hosts: hostIds,
    });
  }
  return eventRepo.createSessions(list);
}

export async function getSession(sessionId) {
  const found = await eventRepo.findSessionById(sessionId);
  if (!found || !found.event) notFound("Termin");
  return found;
}

export async function getSessionDetail(sessionId) {
  const [found, registrations] = await Promise.all([getSession(sessionId), eventRepo.findRegistrations({ session: sessionId })]);
  return { session: found, registrations: registrations.map((r) => ({ ...r, phone: decryptPhone(r.phone) })) };
}

export const listEventSessions = (eventId) => eventRepo.findSessions({ event: eventId }, { sort: { startsAt: -1 } });

/** Sessions that have not ended yet, plus today's finished ones, for the check-in list. */
export const listUpcomingSessions = (now = new Date()) =>
  eventRepo.findSessions({ status: "scheduled", endsAt: { $gte: new Date(now.getTime() - 12 * HOUR_MS) } });

export async function cancelSession(sessionId) {
  const found = await getSession(sessionId);
  const registrations = await eventRepo.findRegistrations({ session: sessionId, status: { $in: ["registered", "attended"] } });
  if (registrations.some((r) => r.status === "attended")) conflict("Na ovom terminu su već evidentirani dolasci");
  if (!(await eventRepo.cancelSession(sessionId))) conflict("Termin je već otkazan");
  await eventRepo.cancelSessionRegistrations(sessionId);
  for (const r of registrations.filter((x) => x.email)) {
    await safeMail("sendClubSessionCancelledEmail", r, found);
  }
  return registrations.length;
}

// ---- mails ----

const mailData = (registration, found) => ({
  eventName: found.event.name,
  when: formatDateTime(found.startsAt),
  cancelUrl: buildSiteUrl(`${CLUB_PATH}/odjava/${registration.cancelToken}`, { target: "web" }),
  usesVisit: found.event.type === "redovni" && Boolean(registration.card),
  price: found.event.type === "poseban" ? found.event.price : null,
});

// a mail that fails must not undo a sign-up that was already saved
async function safeMail(sender, registration, found) {
  if (!registration.email) return false;
  try {
    await emailService[sender]({ email: registration.email, firstName: registration.firstName }, mailData(registration, found));
    return true;
  } catch (error) {
    logError(`[clubEventService] ${sender} failed`, error, { registrationId: String(registration._id) });
    return false;
  }
}

export async function sendDueReminders(now = new Date()) {
  const soon = await eventRepo.findSessions(
    { status: "scheduled", startsAt: { $gt: now, $lte: new Date(now.getTime() + CLUB_REMINDER_HOURS_BEFORE * HOUR_MS) } },
    { limit: 200 }
  );
  let sent = 0;
  for (const found of soon.filter((s) => s.event)) {
    const due = await eventRepo.findRegistrations({ session: found._id, status: "registered", reminderSentAt: null });
    for (const registration of due) {
      if (await safeMail("sendClubReminderEmail", registration, found)) {
        await eventRepo.updateRegistration(registration._id, { reminderSentAt: now });
        sent += 1;
      }
    }
  }
  return sent;
}

// ---- signing up ----

/** What this visitor may do with an event: the card they sign up with (if any) or why they can't. */
export async function signUpAccess(event, userId, now = new Date()) {
  const card = userId ? await clubRepo.findCardByUser(userId) : null;
  const activeCard = card?.status === "active" ? card : null;
  if (event.visibility !== "members") return { allowed: true, card: activeCard };
  if (!userId) return { allowed: false, reason: "Ovaj događaj je samo za članove kluba. Prijavite se na svoj nalog." };
  if (!activeCard) return { allowed: false, reason: "Ovaj događaj je samo za članove sa aktivnom karticom." };
  if (event.type === "redovni" && visitsLeft(await clubRepo.findPaymentsByCards([activeCard._id]), now) < 1) {
    return { allowed: false, reason: "Na kartici nema preostalih dolazaka." };
  }
  return { allowed: true, card: activeCard };
}

async function register(found, person, now) {
  const startsSoon = found.startsAt.getTime() - now.getTime() <= CLUB_REMINDER_HOURS_BEFORE * HOUR_MS;
  const session = await mongoose.startSession();
  try {
    let created;
    await session.withTransaction(async () => {
      if (!(await eventRepo.takePlace(found._id, now, { session }))) conflict("Nema više slobodnih mesta za ovaj termin");
      created = await eventRepo.createRegistration(
        {
          ...person,
          session: found._id,
          cancelToken: crypto.randomBytes(24).toString("hex"),
          // signed up less than a day ahead: the confirmation is the reminder
          reminderSentAt: startsSoon ? now : null,
        },
        { session }
      );
    });
    return created;
  } finally {
    await session.endSession();
  }
}

/**
 * Signs a visitor up. A logged-in person is taken from their account; a guest from the form.
 * A guest who repeats a sign-up gets `null` back instead of an error, so the form can't be used
 * to find out whether an e-mail address is already on the list.
 */
export async function signUp(sessionId, form = {}, userId = null, now = new Date()) {
  const found = await getSession(sessionId);
  if (found.status !== "scheduled" || !found.event.isActive) badRequest("Prijave za ovaj termin nisu otvorene");
  if (found.startsAt <= now) badRequest("Termin je već počeo");
  const access = await signUpAccess(found.event, userId, now);
  if (!access.allowed) badRequest(access.reason);

  let person;
  if (userId) {
    const user = await userRepo.findUserById(userId);
    if (!user) notFound("Korisnik");
    person = { user: userId, card: access.card?._id ?? null, firstName: user.firstName, lastName: user.lastName || "-", email: user.email, phone: user.phone || null };
  } else {
    person = { firstName: form.firstName, lastName: form.lastName, email: String(form.email).toLowerCase(), phone: buildPhoneRecord(form.phone) };
  }

  let registration;
  try {
    registration = await register(found, person, now);
  } catch (error) {
    if (error?.code !== 11000) throw error;
    if (userId) conflict("Već ste prijavljeni na ovaj termin");
    return null;
  }
  await safeMail("sendClubRegistrationEmail", registration, found);
  logInfo("Club sign-up", { sessionId: String(found._id), registrationId: String(registration._id) });
  return registration;
}

/** Front-desk sign-up of a member by card - also allowed for a session that already started. */
export async function addMember(sessionId, cardId, now = new Date()) {
  const found = await getSession(sessionId);
  if (found.status !== "scheduled") badRequest("Termin je otkazan");
  const card = await clubRepo.findCardById(cardId);
  if (!card?.user) notFound("Članska kartica");
  const session = await mongoose.startSession();
  try {
    let created;
    await session.withTransaction(async () => {
      // the admin decides about an extra chair, so capacity is not checked here
      await eventRepo.addPlace(sessionId, { session });
      created = await eventRepo.createRegistration(
        {
          session: sessionId,
          card: card._id,
          user: card.user._id,
          firstName: card.user.firstName,
          lastName: card.user.lastName || "-",
          email: card.user.email,
          phone: card.user.phone || null,
          cancelToken: crypto.randomBytes(24).toString("hex"),
          reminderSentAt: now,
        },
        { session }
      );
    });
    return created;
  } catch (error) {
    if (error?.code === 11000) conflict("Član je već na spisku");
    throw error;
  } finally {
    await session.endSession();
  }
}

// ---- cancelling and attendance ----

async function release(registration) {
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const moved = await eventRepo.moveRegistration(registration._id, ["registered", "no_show"], { status: "cancelled", active: false }, { session });
      if (!moved) conflict("Prijava je već otkazana ili je dolazak evidentiran");
      await eventRepo.freePlace(registration.session, { session });
    });
  } finally {
    await session.endSession();
  }
}

export async function getCancellation(token, now = new Date()) {
  const registration = await eventRepo.findRegistrationByToken(String(token));
  if (!registration) notFound("Prijava");
  const found = await getSession(registration.session);
  const open = registration.status === "registered" && found.status === "scheduled" && found.startsAt > now;
  return { registration, session: found, open };
}

export async function cancelByToken(token, now = new Date()) {
  const { registration, open } = await getCancellation(token, now);
  if (!open) badRequest("Ovu prijavu više nije moguće otkazati");
  await release(registration);
}

export async function cancelOwn(registrationId, userId, now = new Date()) {
  const registration = await eventRepo.findRegistrationById(registrationId);
  if (!registration || String(registration.user) !== String(userId)) notFound("Prijava");
  const found = await getSession(registration.session);
  if (found.startsAt <= now) badRequest("Termin je već počeo");
  await release(registration);
}

async function registrationOf(sessionId, registrationId) {
  const registration = await eventRepo.findRegistrationById(registrationId);
  if (!registration || String(registration.session) !== String(sessionId)) notFound("Prijava");
  return registration;
}

export async function cancelByAdmin(sessionId, registrationId) {
  await release(await registrationOf(sessionId, registrationId));
}

/**
 * Marks that the person came. A member at a regular ("redovni") event pays with one visit from the
 * card; for a special event the amount collected can be noted on the sign-up.
 */
export async function markAttended(sessionId, registrationId, { amountPaid, method } = {}, actorId) {
  const registration = await registrationOf(sessionId, registrationId);
  const found = await getSession(sessionId);
  const update = { status: "attended" };
  if (amountPaid !== undefined && amountPaid !== "") {
    const amount = Number(amountPaid);
    if (!Number.isFinite(amount) || amount < 0) badRequest("Uplaćeni iznos mora biti 0 ili veći");
    update.amountPaid = amount;
    update.method = CLUB_PAYMENT_METHODS.includes(method) ? method : "cash";
  }
  // claim the sign-up first, so a double click can never take two visits
  if (!(await eventRepo.moveRegistration(registrationId, ["registered", "no_show"], update))) conflict("Dolazak je već evidentiran ili je prijava otkazana");

  if (!registration.card || found.event.type !== "redovni") return registration;
  try {
    const visit = await clubService.recordVisit(String(registration.card), actorId, new Date(), { sessionId });
    await eventRepo.updateRegistration(registrationId, { attendance: visit._id });
  } catch (error) {
    await eventRepo.updateRegistration(registrationId, { status: registration.status, amountPaid: null, method: null });
    throw error;
  }
  return registration;
}

export async function markNoShow(sessionId, registrationId) {
  await registrationOf(sessionId, registrationId);
  if (!(await eventRepo.moveRegistration(registrationId, ["registered"], { status: "no_show" }))) conflict("Status je već promenjen");
}

/** Undoes "came" / "did not come"; a visit taken from a card goes back to it. */
export async function reopenRegistration(sessionId, registrationId, actorId) {
  const registration = await registrationOf(sessionId, registrationId);
  if (registration.attendance) {
    await clubService.voidVisit(String(registration.card), String(registration.attendance), actorId);
    return;
  }
  const moved = await eventRepo.moveRegistration(registrationId, ["attended", "no_show"], { status: "registered", amountPaid: null, method: null });
  if (!moved) conflict("Nema šta da se poništi");
}

// ---- a host's (trainer's) own terms ----

const isHost = (found, staffId) => (found.hosts || []).some((h) => String(h?._id || h) === String(staffId));

export const listActiveEvents = () => eventRepo.findEvents({ isActive: true });

export const listHostSessions = (staffId, now = new Date()) =>
  eventRepo.findSessions({ hosts: staffId, status: "scheduled", endsAt: { $gte: new Date(now.getTime() - 12 * HOUR_MS) } });

/** A term the person hosts, with its sign-ups. Anyone else's term looks like it does not exist. */
export async function getHostSession(sessionId, staffId) {
  const detail = await getSessionDetail(sessionId);
  if (!isHost(detail.session, staffId)) notFound("Termin");
  return detail;
}

export async function addHostSessions(staffId, { eventId, startsAt, capacity, repeatWeeks }, now = new Date()) {
  const event = await getEvent(eventId);
  if (!event.isActive) badRequest("Ovaj događaj trenutno nije aktivan");
  return addSessions(eventId, { startsAt, capacity, repeatWeeks, hosts: [String(staffId)] }, now);
}

/** Only a term nobody signed up for, and only when no one else hosts it. */
export async function deleteHostSession(sessionId, staffId) {
  const { session } = await getHostSession(sessionId, staffId);
  if ((session.hosts || []).length > 1) conflict("Termin vodi više domaćina, pa ga briše administrator");
  return deleteSession(sessionId);
}

// ---- public and member reading ----

export async function getPublicOverview(now = new Date()) {
  const [events, sessions] = await Promise.all([
    eventRepo.findEvents({ isActive: true }),
    eventRepo.findSessions({ status: "scheduled", startsAt: { $gt: now } }, { limit: 100 }),
  ]);
  return { events, sessions: sessions.filter((s) => s.event?.isActive) };
}

export async function getPublicEvent(slug, now = new Date()) {
  const event = await eventRepo.findEventBySlug(String(slug));
  if (!event || !event.isActive) notFound("Događaj");
  const sessions = await eventRepo.findSessions({ event: event._id, status: "scheduled", startsAt: { $gt: now } }, { limit: 30 });
  return { event, sessions };
}

export async function listMyRegistrations(userId, now = new Date()) {
  const registrations = await eventRepo.findRegistrations({ user: userId, status: "registered" });
  if (!registrations.length) return [];
  const sessions = await eventRepo.findSessions({ _id: { $in: registrations.map((r) => r.session) }, status: "scheduled", endsAt: { $gte: now } });
  return sessions.map((s) => ({ session: s, registration: registrations.find((r) => String(r.session) === String(s._id)) }));
}

export const listSlugsForSitemap = async () => eventRepo.findEvents({ isActive: true });

export default {
  deleteEvent, updateSession, deleteSession, deleteRegistration, listHostCandidates, setSessionHosts,
  listEvents,
  getEvent,
  createEvent,
  updateEvent,
  addSessions,
  getSession,
  getSessionDetail,
  listEventSessions,
  listUpcomingSessions,
  cancelSession,
  sendDueReminders,
  signUpAccess,
  signUp,
  addMember,
  getCancellation,
  cancelByToken,
  cancelOwn,
  cancelByAdmin,
  markAttended,
  markNoShow,
  reopenRegistration,
  listActiveEvents,
  listHostSessions,
  getHostSession,
  addHostSessions,
  deleteHostSession,
  getPublicOverview,
  getPublicEvent,
  listMyRegistrations,
  listSlugsForSitemap,
};
