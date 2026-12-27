import clubService from "../../../services/club.service.js";
import clubEventService from "../../../services/club-event.service.js";
import clubStaffAnalyticsService from "../../../services/club-staff-analytics.service.js";
import { prepareStaffAnalytics } from "../../../presenters/user/club-analytics.presenter.js";
import { renderAnalytics } from "../shared/render-analytics.js";
import auditLogService from "../../../services/audit-log.service.js";
import { buildPageSeo } from "../../../seo/index.js";
import { prepareStaffMembersData, prepareStaffMemberFormData, prepareStaffSessionsData, prepareStaffSessionData } from "../../../presenters/user/club.presenter.js";
import { flashAndRedirect } from "../../../utils/flash.util.js";
import { logError } from "../../../utils/logger.util.js";

const BASE = "/nalog/klub/clanovi";
const me = (req) => req.session.user.id;

const audit = (req, action, type, id, changes = {}) =>
  auditLogService.recordAuditLog({ actor: req.session?.user, action, entity: { type, id: String(id) }, changes, req, success: true });

const render = (res, view, title, data, status = 200) =>
  res.status(status).render(view, { pageTitle: title, pageDescription: title, seo: buildPageSeo({ title, description: title, isIndexable: false }), data: { ...data, csrfToken: res.locals.csrfToken } });

async function renderNewMember(req, res, values = {}, errors = {}) {
  const [cards, plans, team] = await Promise.all([clubService.listStaffMembers(me(req)), clubService.listPlans({ onlyActive: true }), clubService.listTeamReferrers()]);
  return render(res, "user/club-member-new", "Nova članska kartica", prepareStaffMemberFormData(cards, plans, me(req), values, errors, team), Object.keys(errors).length ? 400 : 200);
}

export async function members(req, res, next) {
  try {
    const [cards, plans] = await Promise.all([clubService.listStaffMembers(me(req)), clubService.listPlans({ onlyActive: true })]);
    return render(res, "user/club-members", "Moji članovi", prepareStaffMembersData(cards, plans, me(req)));
  } catch (error) {
    logError("[clubStaffMembers] Greška", error, { userId: me(req) });
    next(error);
  }
}

export async function newMemberForm(req, res, next) {
  try {
    return await renderNewMember(req, res);
  } catch (error) {
    logError("[clubStaffNewMember] Greška", error, { userId: me(req) });
    next(error);
  }
}

export async function createMember(req, res, next) {
  try {
    if (req.validationErrors) return await renderNewMember(req, res, req.body, req.validationErrors);
    const { card, payment, isNewAccount } = await clubService.registerMember(me(req), req.body);
    await audit(req, "CLUB_CARD_ISSUED", "ClubCard", card._id, { number: card.number });
    if (payment) await audit(req, "CLUB_PAYMENT_RECORDED", "ClubPayment", payment._id, { amountPaid: payment.amountPaid });
    return flashAndRedirect(req, res, "success", isNewAccount ? "Kartica je napravljena. Član dobija mejl da postavi lozinku." : "Kartica je napravljena na postojećem nalogu.", BASE);
  } catch (error) {
    logError("[clubStaffNewMember] Greška", error, { userId: me(req) });
    if ([400, 404, 409].includes(error.statusCode)) return await renderNewMember(req, res, req.body, { general: error.message });
    next(error);
  }
}

export async function renew(req, res, next) {
  try {
    if (req.validationErrors) return flashAndRedirect(req, res, "error", Object.values(req.validationErrors)[0], BASE);
    const payment = await clubService.renewMember(me(req), req.params.cardId, req.body);
    await audit(req, "CLUB_PAYMENT_RECORDED", "ClubPayment", payment._id, { amountPaid: payment.amountPaid });
    return flashAndRedirect(req, res, "success", "Članarina je evidentirana.", BASE);
  } catch (error) {
    logError("[clubStaffRenew] Greška", error, { userId: me(req), cardId: req.params.cardId });
    if (error.statusCode) return flashAndRedirect(req, res, "error", error.message, BASE);
    next(error);
  }
}

export async function analytics(req, res, next) {
  try {
    const data = await clubStaffAnalyticsService.getStaffAnalytics(me(req));
    renderAnalytics(res, { portal: "club", title: "Analitika kluba", sections: prepareStaffAnalytics(data) });
  } catch (error) {
    logError("[clubStaffAnalytics] Greška", error, { userId: me(req) });
    next(error);
  }
}

// ---- own terms ----

const SESSIONS = "/nalog/klub/termini";

async function renderSessions(req, res, values = {}, errors = {}) {
  const [sessions, events] = await Promise.all([clubEventService.listHostSessions(me(req)), clubEventService.listActiveEvents()]);
  return render(res, "user/club-sessions", "Moji termini kluba", prepareStaffSessionsData(sessions, events, values, errors), Object.keys(errors).length ? 400 : 200);
}

export async function sessions(req, res, next) {
  try {
    return await renderSessions(req, res);
  } catch (error) {
    logError("[clubStaffSessions] Greška", error, { userId: me(req) });
    next(error);
  }
}

export async function createSessions(req, res, next) {
  try {
    if (req.validationErrors) return await renderSessions(req, res, req.body, req.validationErrors);
    const created = await clubEventService.addHostSessions(me(req), req.body);
    await audit(req, "CLUB_SESSIONS_CREATED", "ClubEvent", req.body.eventId, { count: created.length });
    return flashAndRedirect(req, res, "success", `Dodato termina: ${created.length}.`, SESSIONS);
  } catch (error) {
    logError("[clubStaffSessionCreate] Greška", error, { userId: me(req) });
    if ([400, 404, 409].includes(error.statusCode)) return await renderSessions(req, res, req.body, { general: error.message });
    next(error);
  }
}

export async function sessionDetails(req, res, next) {
  try {
    const [detail, members] = await Promise.all([clubEventService.getHostSession(req.params.sessionId, me(req)), clubService.listStaffMembers(me(req))]);
    return render(res, "user/club-session", detail.session.event.name, prepareStaffSessionData(detail, members));
  } catch (error) {
    logError("[clubStaffSession] Greška", error, { userId: me(req), sessionId: req.params.sessionId });
    if (error.statusCode) return flashAndRedirect(req, res, "error", error.message, SESSIONS);
    next(error);
  }
}

// every action on one term: check that the person hosts it, run, note it in the audit log
const onOwnSession = (name, action, run, { back } = {}) => async (req, res, next) => {
  const url = back || `${SESSIONS}/${req.params.sessionId}`;
  try {
    if (req.validationErrors) return flashAndRedirect(req, res, "error", Object.values(req.validationErrors)[0], url);
    await clubEventService.getHostSession(req.params.sessionId, me(req));
    const message = await run(req);
    await audit(req, action, "ClubSession", req.params.sessionId, req.params.registrationId ? { registrationId: req.params.registrationId } : {});
    return flashAndRedirect(req, res, "success", message, url);
  } catch (error) {
    logError(`[${name}] Greška`, error, { userId: me(req), ...req.params });
    if (error.statusCode) return flashAndRedirect(req, res, "error", error.message, `${SESSIONS}/${req.params.sessionId}`);
    next(error);
  }
};

export const markAttended = onOwnSession("clubStaffAttended", "CLUB_REGISTRATION_ATTENDED", async (req) => {
  // no amount here: special events are charged at the desk and noted by the admin
  await clubEventService.markAttended(req.params.sessionId, req.params.registrationId, {}, me(req));
  return "Dolazak je evidentiran.";
});

export const markNoShow = onOwnSession("clubStaffNoShow", "CLUB_REGISTRATION_NO_SHOW", async (req) => {
  await clubEventService.markNoShow(req.params.sessionId, req.params.registrationId);
  return "Zabeleženo da nije došao.";
});

export const reopen = onOwnSession("clubStaffReopen", "CLUB_REGISTRATION_REOPENED", async (req) => {
  await clubEventService.reopenRegistration(req.params.sessionId, req.params.registrationId, me(req));
  return "Poništeno.";
});

export const addMember = onOwnSession("clubStaffAddMember", "CLUB_REGISTRATION_ADDED", async (req) => {
  const mine = await clubService.listStaffMembers(me(req));
  if (!mine.some((c) => String(c._id) === String(req.body.cardId))) {
    throw Object.assign(new Error("Možete dodati samo svog člana"), { statusCode: 400 });
  }
  await clubEventService.addMember(req.params.sessionId, req.body.cardId);
  return "Član je dodat na termin.";
});

export const removeSession = onOwnSession(
  "clubStaffDeleteSession",
  "CLUB_SESSION_DELETED",
  async (req) => {
    await clubEventService.deleteHostSession(req.params.sessionId, me(req));
    return "Termin je obrisan.";
  },
  { back: SESSIONS }
);
