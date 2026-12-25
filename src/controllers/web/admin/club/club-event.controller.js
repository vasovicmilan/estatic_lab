import clubEventService from "../../../../services/club-event.service.js";
import categoryService from "../../../../services/category.service.js";
import auditLogService from "../../../../services/audit-log.service.js";
import * as clubRepo from "../../../../repositories/club.repository.js";
import { prepareEventListData, prepareEventFormData, prepareEventDetailsData, prepareSessionListData, prepareSessionDetailsData, prepareSessionFormData } from "../../../../presenters/admin/club/club-event.presenter.js";
import { flashAndRedirect } from "../../../../utils/flash.util.js";
import { deleteUploadedFile } from "../../../../utils/file-cleanup.util.js";
import { logError } from "../../../../utils/logger.util.js";

const EVENTS = "/admin/klub/dogadjaji";
const SESSIONS = "/admin/klub/termini";
const actorId = (req) => req.session?.user?.id;
const audit = (req, action, type, id, changes = {}) =>
  auditLogService.recordAuditLog({ actor: req.session?.user, action, entity: { type, id: String(id) }, changes, req, success: true });

const fail = (name, req, res, next, error, url) => {
  logError(`[${name}] Greška`, error, { userId: actorId(req), ...req.params });
  if (error.statusCode) return flashAndRedirect(req, res, "error", error.message, url);
  return next(error);
};

async function renderForm(res, event, values = null, errors = {}) {
  const categories = await categoryService.getCategoriesForSelect("club", { onlyActive: true, keepIds: event?.category?._id ? [event.category._id] : [] });
  const title = event ? "Izmena događaja" : "Novi događaj";
  return res.status(Object.keys(errors).length ? 400 : 200).render("admin/_form", {
    pageTitle: title,
    pageDescription: title,
    data: { ...prepareEventFormData({ event, categories }, values), errors, csrfToken: res.locals.csrfToken },
  });
}

export async function listEvents(req, res, next) {
  try {
    return res.render("admin/_list", { pageTitle: "Događaji kluba", pageDescription: "Događaji kluba", data: prepareEventListData(await clubEventService.listEvents()) });
  } catch (error) {
    return fail("listClubEvents", req, res, next, error, "/admin/klub");
  }
}

export async function newEventForm(req, res, next) {
  try {
    return await renderForm(res, null);
  } catch (error) {
    return fail("newClubEventForm", req, res, next, error, EVENTS);
  }
}

export async function editEventForm(req, res, next) {
  try {
    return await renderForm(res, await clubEventService.getEvent(req.params.eventId));
  } catch (error) {
    return fail("editClubEventForm", req, res, next, error, EVENTS);
  }
}

export async function saveEvent(req, res, next) {
  const { eventId } = req.params;
  const uploaded = req.uploadedFiles?.coverImage;
  const cover = uploaded ? { img: uploaded.img, imgDesc: req.body.coverImageDesc || req.body.name } : null;
  try {
    const data = { ...req.body, category: req.body.categoryId };
    if (req.validationErrors) {
      if (cover) await deleteUploadedFile(cover.img);
      return await renderForm(res, eventId ? await clubEventService.getEvent(eventId) : null, req.body, req.validationErrors);
    }
    const event = eventId ? await clubEventService.updateEvent(eventId, data, cover) : await clubEventService.createEvent(data, cover);
    await audit(req, eventId ? "CLUB_EVENT_UPDATED" : "CLUB_EVENT_CREATED", "ClubEvent", event._id, { name: event.name });
    return flashAndRedirect(req, res, "success", "Događaj je sačuvan.", `${EVENTS}/${event._id}`);
  } catch (error) {
    if (cover) await deleteUploadedFile(cover.img);
    return fail("saveClubEvent", req, res, next, error, EVENTS);
  }
}

export async function eventDetails(req, res, next) {
  try {
    const event = await clubEventService.getEvent(req.params.eventId);
    const sessions = await clubEventService.listEventSessions(event._id);
    return res.render("admin/_details", { pageTitle: event.name, pageDescription: "Događaj kluba", data: prepareEventDetailsData(event, sessions, res.locals.csrfToken, await clubEventService.listHostCandidates()) });
  } catch (error) {
    return fail("clubEventDetails", req, res, next, error, EVENTS);
  }
}

export async function addSessions(req, res, next) {
  const url = `${EVENTS}/${req.params.eventId}`;
  try {
    if (req.validationErrors) return flashAndRedirect(req, res, "error", Object.values(req.validationErrors)[0], url);
    const created = await clubEventService.addSessions(req.params.eventId, req.body);
    await audit(req, "CLUB_SESSIONS_CREATED", "ClubEvent", req.params.eventId, { count: created.length });
    return flashAndRedirect(req, res, "success", `Dodato termina: ${created.length}.`, url);
  } catch (error) {
    return fail("addClubSessions", req, res, next, error, url);
  }
}

export async function saveHosts(req, res, next) {
  const url = `${SESSIONS}/${req.params.sessionId}`;
  try {
    if (req.validationErrors) return flashAndRedirect(req, res, "error", Object.values(req.validationErrors)[0], url);
    await clubEventService.setSessionHosts(req.params.sessionId, req.body.hosts);
    await audit(req, "CLUB_SESSION_HOSTS_UPDATED", "ClubSession", req.params.sessionId, {});
    return flashAndRedirect(req, res, "success", "Domaćini su sačuvani.", url);
  } catch (error) {
    return fail("saveClubSessionHosts", req, res, next, error, url);
  }
}

export async function listSessions(req, res, next) {
  try {
    return res.render("admin/_list", { pageTitle: "Predstojeći termini", pageDescription: "Termini kluba", data: prepareSessionListData(await clubEventService.listUpcomingSessions()) });
  } catch (error) {
    return fail("listClubSessions", req, res, next, error, "/admin/klub");
  }
}

export async function sessionDetails(req, res, next) {
  try {
    const [detail, cards, hostUsers] = await Promise.all([
      clubEventService.getSessionDetail(req.params.sessionId),
      clubRepo.findCards({ filter: { status: "active" }, limit: 500 }),
      clubEventService.listHostCandidates(),
    ]);
    return res.render("admin/_details", {
      pageTitle: `${detail.session.event.name} - prijave`,
      pageDescription: "Prijave na termin",
      data: prepareSessionDetailsData(detail, cards.data, res.locals.csrfToken, hostUsers),
    });
  } catch (error) {
    return fail("clubSessionDetails", req, res, next, error, SESSIONS);
  }
}

const sessionAction = (name, action, run) => async (req, res, next) => {
  const url = `${SESSIONS}/${req.params.sessionId}`;
  try {
    if (req.validationErrors) return flashAndRedirect(req, res, "error", Object.values(req.validationErrors)[0], url);
    const message = await run(req);
    await audit(req, action, "ClubSession", req.params.sessionId, req.params.registrationId ? { registrationId: req.params.registrationId } : {});
    return flashAndRedirect(req, res, "success", message, url);
  } catch (error) {
    return fail(name, req, res, next, error, url);
  }
};

export const cancelSession = sessionAction("cancelClubSession", "CLUB_SESSION_CANCELLED", async (req) => {
  const count = await clubEventService.cancelSession(req.params.sessionId);
  return `Termin je otkazan, obavešteno prijavljenih: ${count}.`;
});

export const addMember = sessionAction("addClubMemberToSession", "CLUB_REGISTRATION_ADDED", async (req) => {
  await clubEventService.addMember(req.params.sessionId, req.body.cardId);
  return "Član je dodat na spisak.";
});

export const markAttended = sessionAction("markClubAttended", "CLUB_REGISTRATION_ATTENDED", async (req) => {
  await clubEventService.markAttended(req.params.sessionId, req.params.registrationId, req.body, actorId(req));
  return "Dolazak je evidentiran.";
});

export const markNoShow = sessionAction("markClubNoShow", "CLUB_REGISTRATION_NO_SHOW", async (req) => {
  await clubEventService.markNoShow(req.params.sessionId, req.params.registrationId);
  return "Označeno da nije došao.";
});

export const reopenRegistration = sessionAction("reopenClubRegistration", "CLUB_REGISTRATION_REOPENED", async (req) => {
  await clubEventService.reopenRegistration(req.params.sessionId, req.params.registrationId, actorId(req));
  return "Status je poništen.";
});

export const cancelRegistration = sessionAction("cancelClubRegistration", "CLUB_REGISTRATION_CANCELLED", async (req) => {
  await clubEventService.cancelByAdmin(req.params.sessionId, req.params.registrationId);
  return "Prijava je otkazana.";
});

const flashAction = (name, run) => async (req, res, next) => {
  const fallback = req.params.sessionId ? `${SESSIONS}/${req.params.sessionId}` : EVENTS;
  try {
    if (req.validationErrors) return flashAndRedirect(req, res, "error", Object.values(req.validationErrors)[0], fallback);
    const [message, url] = await run(req);
    return flashAndRedirect(req, res, "success", message, url);
  } catch (error) {
    // a refused delete keeps the page it was about
    return fail(name, req, res, next, error, req.params.eventId ? `${EVENTS}/${req.params.eventId}` : fallback);
  }
};

export const deleteEvent = flashAction("deleteClubEvent", async (req) => {
  const event = await clubEventService.deleteEvent(req.params.eventId);
  await audit(req, "CLUB_EVENT_DELETED", "ClubEvent", req.params.eventId, { name: event.name });
  return ["Događaj je obrisan.", EVENTS];
});

export const deleteSession = flashAction("deleteClubSession", async (req) => {
  const session = await clubEventService.deleteSession(req.params.sessionId);
  await audit(req, "CLUB_SESSION_DELETED", "ClubSession", req.params.sessionId);
  return ["Termin je obrisan.", `${EVENTS}/${session.event._id}`];
});

export const deleteRegistration = flashAction("deleteClubRegistration", async (req) => {
  await clubEventService.deleteRegistration(req.params.sessionId, req.params.registrationId);
  await audit(req, "CLUB_REGISTRATION_DELETED", "ClubRegistration", req.params.registrationId);
  return ["Prijava je obrisana.", `${SESSIONS}/${req.params.sessionId}`];
});

const sessionForm = async (res, sessionId, values = null, errors = {}) => {
  const [{ session }, hostUsers] = await Promise.all([clubEventService.getSessionDetail(sessionId), clubEventService.listHostCandidates()]);
  return res.status(Object.keys(errors).length ? 400 : 200).render("admin/_form", {
    pageTitle: "Izmena termina",
    pageDescription: "Izmena termina",
    data: { ...prepareSessionFormData(session, hostUsers, values), errors, csrfToken: res.locals.csrfToken },
  });
};

export async function editSessionForm(req, res, next) {
  try {
    return await sessionForm(res, req.params.sessionId);
  } catch (error) {
    return fail("editClubSessionForm", req, res, next, error, SESSIONS);
  }
}

export async function updateSession(req, res, next) {
  const { sessionId } = req.params;
  try {
    if (req.validationErrors) return await sessionForm(res, sessionId, req.body, req.validationErrors);
    const { moved, notified } = await clubEventService.updateSession(sessionId, req.body);
    await audit(req, "CLUB_SESSION_UPDATED", "ClubSession", sessionId, { moved, notified });
    return flashAndRedirect(req, res, "success", moved && notified ? `Termin je sačuvan. Obavešteno mejlom: ${notified}.` : "Termin je sačuvan.", `${SESSIONS}/${sessionId}`);
  } catch (error) {
    return fail("updateClubSession", req, res, next, error, `${SESSIONS}/${sessionId}`);
  }
}
