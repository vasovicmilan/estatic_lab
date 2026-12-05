import voucherService from "../../../../services/voucher.service.js";
import * as serviceService from "../../../../services/service.service.js";
import auditLogService from "../../../../services/audit-log.service.js";
import { prepareVoucherListData, prepareVoucherFormData, prepareVoucherDetailsData } from "../../../../presenters/admin/marketing/voucher.presenter.js";
import { resolveAdminLimit } from "../../../../utils/pagination.util.js";
import { flashAndRedirect } from "../../../../utils/flash.util.js";
import { logError } from "../../../../utils/logger.util.js";

const LIST_URL = "/admin/vauceri";

async function renderForm(res, { status = 200, extra = {}, values = {} } = {}) {
  const services = await serviceService.listServices({ limit: 200 });
  const form = prepareVoucherFormData({ serviceOptions: services.data.map((s) => ({ value: s.id, label: s.naziv })) }, values);
  return res.status(status).render("admin/_form", {
    pageTitle: "Novi vaučer",
    pageDescription: "Izdavanje vaučera nakon primljene uplate",
    data: { ...form, errors: {}, csrfToken: res.locals.csrfToken, ...extra },
  });
}

export async function listVouchers(req, res, next) {
  try {
    const { search, status, page = 1, limit } = req.query;
    const result = await voucherService.listVouchers({
      search: search || "",
      status: ["active", "cancelled"].includes(status) ? status : "",
      page: parseInt(page, 10) || 1,
      limit: resolveAdminLimit(limit),
    });
    return res.render("admin/_list", {
      pageTitle: search ? `Pretraga: ${search}` : "Vaučeri",
      pageDescription: "Poklon vaučeri izdati nakon uplate",
      data: prepareVoucherListData(result, req.query),
    });
  } catch (error) {
    logError("[listVouchers] Greška pri učitavanju vaučera", error, { userId: req.session?.user?.id });
    next(error);
  }
}

export async function newVoucherForm(req, res, next) {
  try {
    return await renderForm(res);
  } catch (error) {
    logError("[newVoucherForm] Greška", error, { userId: req.session?.user?.id });
    next(error);
  }
}

export async function createVoucher(req, res, next) {
  try {
    if (req.validationErrors) return await renderForm(res, { status: 400, values: req.body, extra: { errors: req.validationErrors } });
    const voucher = await voucherService.createVoucher(req.body, req.session?.user?.id);
    // the email address is deliberately not written to the audit log
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "VOUCHER_CREATED",
      entity: { type: "Voucher", id: String(voucher._id) },
      changes: { code: voucher.code, kind: voucher.kind, amount: voucher.amount, amountPaid: voucher.amountPaid, validUntil: voucher.validUntil },
      req,
      success: true,
    });
    return flashAndRedirect(req, res, "success", `Vaučer ${voucher.code} je napravljen i poslat na email primaoca.`, `${LIST_URL}/detalji/${voucher._id}`);
  } catch (error) {
    logError("[createVoucher] Greška pri izdavanju vaučera", error, { userId: req.session?.user?.id });
    if ([400, 404, 409].includes(error.statusCode)) {
      return await renderForm(res, { status: 400, values: req.body, extra: { errors: { general: error.message } } });
    }
    next(error);
  }
}

export async function voucherDetails(req, res, next) {
  try {
    const detail = await voucherService.getVoucherDetail(req.params.voucherId);
    return res.render("admin/_details", {
      pageTitle: `Vaučer - ${detail.voucher.code}`,
      pageDescription: detail.voucher.label,
      data: prepareVoucherDetailsData(detail, res.locals.csrfToken),
    });
  } catch (error) {
    logError("[voucherDetails] Greška pri učitavanju vaučera", error, { voucherId: req.params.voucherId, userId: req.session?.user?.id });
    if (error.statusCode === 404) return flashAndRedirect(req, res, "error", error.message, LIST_URL);
    next(error);
  }
}

export async function resendVoucher(req, res, next) {
  const { voucherId } = req.params;
  try {
    const voucher = await voucherService.resendVoucher(voucherId);
    await auditLogService.recordAuditLog({ actor: req.session?.user, action: "VOUCHER_RESENT", entity: { type: "Voucher", id: voucherId }, changes: { code: voucher.code }, req, success: true });
    return flashAndRedirect(req, res, "success", "Vaučer je ponovo poslat na email primaoca.", req.get("referer")?.includes("/detalji/") ? `${LIST_URL}/detalji/${voucherId}` : LIST_URL);
  } catch (error) {
    logError("[resendVoucher] Greška pri ponovnom slanju vaučera", error, { voucherId, userId: req.session?.user?.id });
    if (error.statusCode) return flashAndRedirect(req, res, "error", error.message, LIST_URL);
    next(error);
  }
}

export async function cancelVoucher(req, res, next) {
  const { voucherId } = req.params;
  try {
    const url = `${LIST_URL}/detalji/${voucherId}`;
    if (req.validationErrors) return flashAndRedirect(req, res, "error", Object.values(req.validationErrors)[0], url);
    const voucher = await voucherService.cancelVoucher(voucherId, req.session?.user?.id, req.body.note);
    await auditLogService.recordAuditLog({ actor: req.session?.user, action: "VOUCHER_CANCELLED", entity: { type: "Voucher", id: voucherId }, changes: { code: voucher.code }, req, success: true });
    return flashAndRedirect(req, res, "success", "Vaučer je poništen.", url);
  } catch (error) {
    logError("[cancelVoucher] Greška pri poništavanju vaučera", error, { voucherId, userId: req.session?.user?.id });
    if (error.statusCode) return flashAndRedirect(req, res, "error", error.message, `${LIST_URL}/detalji/${voucherId}`);
    next(error);
  }
}

export default { listVouchers, newVoucherForm, createVoucher, voucherDetails, resendVoucher, cancelVoucher };
