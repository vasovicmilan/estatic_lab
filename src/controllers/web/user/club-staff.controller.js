import clubService from "../../../services/club.service.js";
import auditLogService from "../../../services/audit-log.service.js";
import { buildPageSeo } from "../../../seo/index.js";
import { prepareStaffMembersData, prepareStaffMemberFormData } from "../../../presenters/user/club.presenter.js";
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
