import clubService from "../../../../services/club.service.js";
import userService from "../../../../services/user.service.js";
import auditLogService from "../../../../services/audit-log.service.js";
import { prepareCardListData, prepareCardFormData, prepareCardDetailsData, preparePlanListData, preparePlanFormData, prepareCardEditFormData } from "../../../../presenters/admin/club/club.presenter.js";
import { resolveAdminLimit } from "../../../../utils/pagination.util.js";
import { flashAndRedirect } from "../../../../utils/flash.util.js";
import { logError } from "../../../../utils/logger.util.js";

const BASE = "/admin/klub";
const cardUrl = (id) => `${BASE}/kartice/${id}`;
const actorId = (req) => req.session?.user?.id;

const audit = (req, action, type, id, changes = {}) =>
  auditLogService.recordAuditLog({ actor: req.session?.user, action, entity: { type, id: String(id) }, changes, req, success: true });

const renderForm = (res, pageTitle, form, errors = {}) =>
  res.status(Object.keys(errors).length ? 400 : 200).render("admin/_form", { pageTitle, pageDescription: pageTitle, data: { ...form, errors, csrfToken: res.locals.csrfToken } });

async function renderCardForm(res, values = {}, errors = {}) {
  const [users, takenIds, plans, referrers] = await Promise.all([
    userService.listUsers({ status: "active", limit: 200 }),
    clubService.getCardUserIds(),
    clubService.listPlans({ onlyActive: true }),
    clubService.listReferrerOptions(),
  ]);
  const taken = new Set(takenIds);
  return renderForm(res, "Nova članska kartica", prepareCardFormData({ users: users.data.filter((u) => !taken.has(u.id)), plans, referrers }, values), errors);
}

export async function listCards(req, res, next) {
  try {
    const { search, status, page = 1, limit } = req.query;
    const result = await clubService.listCards({
      search: search || "",
      status: ["active", "paused"].includes(status) ? status : "",
      page: parseInt(page, 10) || 1,
      limit: resolveAdminLimit(limit),
    });
    return res.render("admin/_list", { pageTitle: "Članske kartice", pageDescription: "Članovi kluba", data: prepareCardListData(result, req.query) });
  } catch (error) {
    logError("[listClubCards] Greška", error, { userId: actorId(req) });
    next(error);
  }
}

export async function newCardForm(req, res, next) {
  try {
    return await renderCardForm(res);
  } catch (error) {
    logError("[newClubCardForm] Greška", error, { userId: actorId(req) });
    next(error);
  }
}

export async function createCard(req, res, next) {
  let card = null;
  try {
    if (req.validationErrors) return await renderCardForm(res, req.body, req.validationErrors);
    card = await clubService.issueCard(req.body, actorId(req));
    await audit(req, "CLUB_CARD_ISSUED", "ClubCard", card._id, { number: card.number });
    if (req.body.planId) {
      const payment = await clubService.recordPayment(String(card._id), req.body, actorId(req));
      await audit(req, "CLUB_PAYMENT_RECORDED", "ClubPayment", payment._id, { amountPaid: payment.amountPaid });
    }
    return flashAndRedirect(req, res, "success", `Kartica ${card.number} je napravljena.`, cardUrl(card._id));
  } catch (error) {
    logError("[createClubCard] Greška", error, { userId: actorId(req) });
    if ([400, 404, 409].includes(error.statusCode)) {
      // the card may already exist when only the payment failed - finish that on the card page
      if (card) return flashAndRedirect(req, res, "error", `Kartica je napravljena, ali uplata nije: ${error.message}`, cardUrl(card._id));
      return await renderCardForm(res, req.body, { general: error.message });
    }
    next(error);
  }
}

export async function cardDetails(req, res, next) {
  try {
    const [detail, plans] = await Promise.all([clubService.getCardDetail(req.params.cardId), clubService.listPlans({ onlyActive: true })]);
    return res.render("admin/_details", {
      pageTitle: `Kartica ${detail.card.number}`,
      pageDescription: "Članska kartica",
      data: prepareCardDetailsData(detail, plans, res.locals.csrfToken),
    });
  } catch (error) {
    logError("[clubCardDetails] Greška", error, { cardId: req.params.cardId, userId: actorId(req) });
    if (error.statusCode === 404) return flashAndRedirect(req, res, "error", error.message, BASE);
    next(error);
  }
}

// every action on the card page answers the same way: flash and back to the card
const cardAction = (name, run) => async (req, res, next) => {
  const url = cardUrl(req.params.cardId);
  try {
    if (req.validationErrors) return flashAndRedirect(req, res, "error", Object.values(req.validationErrors)[0], url);
    const message = await run(req);
    return flashAndRedirect(req, res, "success", message, url);
  } catch (error) {
    logError(`[${name}] Greška`, error, { cardId: req.params.cardId, userId: actorId(req) });
    if (error.statusCode) return flashAndRedirect(req, res, "error", error.message, url);
    next(error);
  }
};

export const addPayment = cardAction("addClubPayment", async (req) => {
  const payment = await clubService.recordPayment(req.params.cardId, req.body, actorId(req));
  await audit(req, "CLUB_PAYMENT_RECORDED", "ClubPayment", payment._id, { amountPaid: payment.amountPaid });
  return "Uplata je evidentirana.";
});

export const cancelPayment = cardAction("cancelClubPayment", async (req) => {
  await clubService.cancelPayment(req.params.cardId, req.params.paymentId);
  await audit(req, "CLUB_PAYMENT_CANCELLED", "ClubPayment", req.params.paymentId);
  return "Uplata je poništena.";
});

export const addVisit = cardAction("addClubVisit", async (req) => {
  const visit = await clubService.recordVisit(req.params.cardId, actorId(req));
  await audit(req, "CLUB_VISIT_RECORDED", "ClubAttendance", visit._id);
  return "Dolazak je evidentiran.";
});

export const voidVisit = cardAction("voidClubVisit", async (req) => {
  await clubService.voidVisit(req.params.cardId, req.params.attendanceId, actorId(req));
  await audit(req, "CLUB_VISIT_VOIDED", "ClubAttendance", req.params.attendanceId);
  return "Dolazak je poništen i vraćen na karticu.";
});

export const updatePayment = cardAction("updateClubPayment", async (req) => {
  const changes = await clubService.updatePayment(req.params.cardId, req.params.paymentId, req.body);
  await audit(req, "CLUB_PAYMENT_UPDATED", "ClubPayment", req.params.paymentId, changes);
  return "Uplata je izmenjena.";
});

export const changeStatus = cardAction("changeClubCardStatus", async (req) => {
  await clubService.setCardStatus(req.params.cardId, req.body.status);
  await audit(req, "CLUB_CARD_STATUS_CHANGED", "ClubCard", req.params.cardId, { status: req.body.status });
  return "Status kartice je promenjen.";
});

export async function listPlans(req, res, next) {
  try {
    return res.render("admin/_list", { pageTitle: "Planovi članstva", pageDescription: "Planovi članstva u klubu", data: preparePlanListData(await clubService.listPlans()) });
  } catch (error) {
    logError("[listClubPlans] Greška", error, { userId: actorId(req) });
    next(error);
  }
}

export const newPlanForm = (req, res) => renderForm(res, "Novi plan", preparePlanFormData());

export async function editPlanForm(req, res, next) {
  try {
    return renderForm(res, "Izmena plana", preparePlanFormData(await clubService.getPlan(req.params.planId)));
  } catch (error) {
    logError("[editClubPlanForm] Greška", error, { planId: req.params.planId });
    if (error.statusCode === 404) return flashAndRedirect(req, res, "error", error.message, `${BASE}/planovi`);
    next(error);
  }
}

export async function savePlan(req, res, next) {
  const { planId } = req.params;
  try {
    if (req.validationErrors) {
      const existing = planId ? await clubService.getPlan(planId) : null;
      return renderForm(res, planId ? "Izmena plana" : "Novi plan", preparePlanFormData(existing, req.body), req.validationErrors);
    }
    const plan = planId ? await clubService.updatePlan(planId, req.body) : await clubService.createPlan(req.body);
    await audit(req, planId ? "CLUB_PLAN_UPDATED" : "CLUB_PLAN_CREATED", "ClubPlan", plan._id, { name: plan.name, price: plan.price, visits: plan.visits });
    return flashAndRedirect(req, res, "success", "Plan je sačuvan.", `${BASE}/planovi`);
  } catch (error) {
    logError("[saveClubPlan] Greška", error, { planId, userId: actorId(req) });
    next(error);
  }
}

// delete buttons answer with a flash on the list they came from
const remove = (name, url, run) => async (req, res, next) => {
  try {
    if (req.validationErrors) return flashAndRedirect(req, res, "error", Object.values(req.validationErrors)[0], url);
    return flashAndRedirect(req, res, "success", await run(req), url);
  } catch (error) {
    logError(`[${name}] Greška`, error, { ...req.params, userId: actorId(req) });
    if (error.statusCode) return flashAndRedirect(req, res, "error", error.message, url);
    next(error);
  }
};

export const deletePlan = remove("deleteClubPlan", `${BASE}/planovi`, async (req) => {
  await clubService.deletePlan(req.params.planId);
  await audit(req, "CLUB_PLAN_DELETED", "ClubPlan", req.params.planId);
  return "Plan je obrisan.";
});

export const deleteCard = remove("deleteClubCard", BASE, async (req) => {
  const card = await clubService.deleteCard(req.params.cardId);
  await audit(req, "CLUB_CARD_DELETED", "ClubCard", req.params.cardId, { number: card.number });
  return `Kartica ${card.number} je obrisana.`;
});

export async function editCardForm(req, res, next) {
  try {
    const { card } = await clubService.getCardDetail(req.params.cardId);
    return renderForm(res, "Izmena kartice", prepareCardEditFormData(card, null, await clubService.listReferrerOptions()));
  } catch (error) {
    logError("[editClubCardForm] Greška", error, { cardId: req.params.cardId });
    if (error.statusCode === 404) return flashAndRedirect(req, res, "error", error.message, BASE);
    next(error);
  }
}

export async function updateCard(req, res, next) {
  const { cardId } = req.params;
  try {
    if (req.validationErrors) {
      const { card } = await clubService.getCardDetail(cardId);
      return renderForm(res, "Izmena kartice", prepareCardEditFormData(card, req.body, await clubService.listReferrerOptions()), req.validationErrors);
    }
    await clubService.updateCard(cardId, req.body);
    await audit(req, "CLUB_CARD_UPDATED", "ClubCard", cardId, { status: req.body.status });
    return flashAndRedirect(req, res, "success", "Kartica je sačuvana.", cardUrl(cardId));
  } catch (error) {
    logError("[updateClubCard] Greška", error, { cardId, userId: actorId(req) });
    if (error.statusCode) return flashAndRedirect(req, res, "error", error.message, BASE);
    next(error);
  }
}
