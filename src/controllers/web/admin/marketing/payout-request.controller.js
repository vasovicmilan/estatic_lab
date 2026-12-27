import payoutRequestService from "../../../../services/payout-request.service.js";
import { resolveAdminLimit } from "../../../../utils/pagination.util.js";
import {
  preparePayoutRequestListData,
  preparePayoutRequestDetailsData,
  SORT_MAP,
} from "../../../../presenters/admin/marketing/payout-request.presenter.js";
import { resolveAdminSort } from "../../../../utils/admin-list.util.js";
import { logError, logInfo, logWarn } from "../../../../utils/logger.util.js";
import { flashAndRedirect } from "../../../../utils/flash.util.js";
import auditLogService from "../../../../services/audit-log.service.js";

// "Svi" (/admin/isplate) keeps the earnerType filter; /admin/isplate/partneri and /zaposleni are the
// same list fixed to one type, with their own totals and columns (see the presenter).
export const listPayoutRequests = (req, res, next) => renderPayoutList(req, res, next, null);
export const listPartnerPayouts = (req, res, next) => renderPayoutList(req, res, next, "partner");
export const listEmployeePayouts = (req, res, next) => renderPayoutList(req, res, next, "employee");

const LIST_TITLES = {
  partner: { title: "Isplate partnerima", description: "Zahtevi za isplatu i isplate provizije partnerima" },
  employee: { title: "Isplate zaposlenima", description: "Zahtevi za isplatu i isplate provizije zaposlenima" },
  all: { title: "Isplate", description: "Zahtevi za isplatu provizije" },
};

async function renderPayoutList(req, res, next, fixedType) {
  try {
    const { status, earnerType: queryType, partnerId, employeeId, page = 1, limit } = req.query;
    const earnerType = fixedType || queryType || undefined;

    const result = await payoutRequestService.listPayoutRequests({
      filters: {
        status: status || undefined,
        earnerType,
        partner: partnerId || undefined,
        employee: employeeId || undefined,
      },
      page: parseInt(page, 10) || 1,
      limit: resolveAdminLimit(limit),
      sort: resolveAdminSort(req.query, SORT_MAP),
    });

    const totals = await payoutRequestService.getPayoutTotals(fixedType);
    const monthly = await payoutRequestService.getPaidByMonth({ earnerType: fixedType });
    const viewData = preparePayoutRequestListData(result, req.query, { earnerType: fixedType, totals, monthly });
    const titles = LIST_TITLES[fixedType || "all"];

    return res.render("admin/_list", {
      pageTitle: titles.title,
      pageDescription: titles.description,
      data: viewData,
    });
  } catch (error) {
    logError("[listPayoutRequests] Greška pri učitavanju liste isplata", error, { ...req.query, userId: req.session?.user?.id });
    next(error);
  }
}

export async function payoutRequestDetails(req, res, next) {
  try {
    const { requestId } = req.params;
    const request = await payoutRequestService.getPayoutRequestById(requestId);
    const viewData = preparePayoutRequestDetailsData(request);

    return res.render("admin/_details", {
      pageTitle: `Isplata - ${request.earnerName}`,
      pageDescription: request.iznos,
      data: { ...viewData, csrfToken: res.locals.csrfToken },
    });
  } catch (error) {
    logError("[payoutRequestDetails] Greška pri učitavanju detalja isplate", error, {
      requestId: req.params.requestId,
      userId: req.session?.user?.id,
    });
    next(error);
  }
}

export async function approvePayoutRequest(req, res, next) {
  try {
    const { requestId } = req.params;
    const updated = await payoutRequestService.approvePayoutRequest(requestId, req.body.reason || "");
    logInfo(`[approvePayoutRequest] Zahtev #${requestId} odobren`, { requestId, adminId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "PAYOUT_APPROVED",
      entity: { type: "PayoutRequest", id: requestId },
      changes: { status: { old: "requested", new: "approved" } },
      req,
      success: true,
    });
    return flashAndRedirect(req, res, "success", "Zahtev je odobren", `/admin/isplate/detalji/${requestId}`);
  } catch (error) {
    logError("[approvePayoutRequest] Greška pri odobravanju zahteva", error, { requestId: req.params.requestId, userId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "PAYOUT_APPROVED",
      entity: { type: "PayoutRequest", id: req.params.requestId },
      req,
      success: false,
      errorMessage: error.message,
    });
    if (error.statusCode) {
      return flashAndRedirect(req, res, "error", error.message, `/admin/isplate/detalji/${req.params.requestId}`);
    }
    next(error);
  }
}

export async function markPayoutRequestPaid(req, res, next) {
  try {
    const { requestId } = req.params;
    const updated = await payoutRequestService.markPayoutRequestPaid(requestId, req.body.reason || "");
    logInfo(`[markPayoutRequestPaid] Zahtev #${requestId} označen kao isplaćen`, { requestId, adminId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "PAYOUT_PAID",
      entity: { type: "PayoutRequest", id: requestId },
      changes: { status: { old: null, new: "paid" } },
      req,
      success: true,
    });
    return flashAndRedirect(req, res, "success", "Isplata je zabeležena", `/admin/isplate/detalji/${requestId}`);
  } catch (error) {
    logError("[markPayoutRequestPaid] Greška pri obeležavanju isplate", error, { requestId: req.params.requestId, userId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "PAYOUT_PAID",
      entity: { type: "PayoutRequest", id: req.params.requestId },
      req,
      success: false,
      errorMessage: error.message,
    });
    if (error.statusCode) {
      return flashAndRedirect(req, res, "error", error.message, `/admin/isplate/detalji/${req.params.requestId}`);
    }
    next(error);
  }
}

export async function rejectPayoutRequest(req, res, next) {
  try {
    const { requestId } = req.params;
    const updated = await payoutRequestService.rejectPayoutRequest(requestId, req.body.reason || "");
    logInfo(`[rejectPayoutRequest] Zahtev #${requestId} odbijen`, { requestId, adminId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "PAYOUT_REJECTED",
      entity: { type: "PayoutRequest", id: requestId },
      changes: { status: { old: null, new: "rejected" } },
      req,
      success: true,
    });
    return flashAndRedirect(req, res, "success", "Zahtev je odbijen", `/admin/isplate/detalji/${requestId}`);
  } catch (error) {
    logError("[rejectPayoutRequest] Greška pri odbijanju zahteva", error, { requestId: req.params.requestId, userId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "PAYOUT_REJECTED",
      entity: { type: "PayoutRequest", id: req.params.requestId },
      req,
      success: false,
      errorMessage: error.message,
    });
    if (error.statusCode) {
      return flashAndRedirect(req, res, "error", error.message, `/admin/isplate/detalji/${req.params.requestId}`);
    }
    next(error);
  }
}

// the admin-initiated quick-action: recording a payout that's already happened
// (or is about to) without the earner having requested it first - e.g. admin
// handed over cash in person and just needs it logged. Separate from the
// request/approve/pay flow above, which assumes the earner asked first.
export async function recordPayoutDirectly(req, res, next) {
  const { earnerType, earnerId } = req.body;
  const redirectUrl = earnerType === "employee" ? `/admin/zaposleni/detalji/${earnerId}?tab=isplate` : `/admin/partneri/detalji/${earnerId}?tab=isplate`;

  try {
    if (req.validationErrors) {
      logWarn("[recordPayoutDirectly] Validacione greške", { validationErrors: req.validationErrors, userId: req.session?.user?.id });
      return flashAndRedirect(req, res, "error", Object.values(req.validationErrors).join(", "), redirectUrl);
    }

    await payoutRequestService.recordPayoutByAdmin(earnerType, earnerId, Number(req.body.amount), req.body.note || "");
    logInfo(`[recordPayoutDirectly] Isplata direktno zabeležena`, { earnerType, earnerId, amount: req.body.amount, adminId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "PAYOUT_RECORDED_DIRECTLY",
      entity: { type: earnerType === "employee" ? "Employee" : "Partner", id: earnerId },
      changes: { amount: { old: null, new: Number(req.body.amount) }, note: { old: null, new: req.body.note || null } },
      req,
      success: true,
    });
    return flashAndRedirect(req, res, "success", "Isplata je zabeležena", redirectUrl);
  } catch (error) {
    logError("[recordPayoutDirectly] Greška pri direktnom beleženju isplate", error, { earnerType, earnerId, userId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "PAYOUT_RECORDED_DIRECTLY",
      entity: { type: earnerType === "employee" ? "Employee" : "Partner", id: earnerId },
      req,
      success: false,
      errorMessage: error.message,
    });
    if (error.statusCode) {
      return flashAndRedirect(req, res, "error", error.message, redirectUrl);
    }
    next(error);
  }
}

export default {
  listPayoutRequests,
  payoutRequestDetails,
  approvePayoutRequest,
  markPayoutRequestPaid,
  rejectPayoutRequest,
  recordPayoutDirectly,
};