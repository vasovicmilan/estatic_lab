import * as partnerService from "../../../../services/partner.service.js";
import { resolveAdminLimit, resolvePage } from "../../../../utils/pagination.util.js";
import * as userService from "../../../../services/user.service.js";
import payoutRequestService from "../../../../services/payout-request.service.js";
import couponService from "../../../../services/coupon.service.js";
import commissionService from "../../../../services/commission.service.js";
import * as categoryService from "../../../../services/category.service.js";
import { resolveProfileTab } from "../../../../presenters/admin/profile-earnings.presenter.js";
import { PARTNER_PROFILE_TABS, preparePartnerListData, preparePartnerDetailsData, preparePartnerFormData } from "../../../../presenters/admin/auth/partner.presenter.js";
import { SORT_MAP } from "../../../../presenters/admin/auth/partner.presenter.js";
import { resolveAdminSort } from "../../../../utils/admin-list.util.js";
import { logError, logWarn, logInfo } from "../../../../utils/logger.util.js";
import { flashAndRedirect } from "../../../../utils/flash.util.js";
import auditLogService from "../../../../services/audit-log.service.js";

async function loadFormOptions() {
  const [users, existingPartnerUserIds] = await Promise.all([
    userService.listUsers({ role: undefined, status: "active", limit: 200 }),
    partnerService.getAllPartnerUserIds(),
  ]);

  // exclude users who already have a Partner profile - not because an employee or
  // admin can't also be a partner (the role-priority safeguard in
  // partnerService.createPartner handles that fine), but so admin doesn't select
  // someone here and immediately hit the duplicate-profile conflict error
  const existingSet = new Set(existingPartnerUserIds);
  const userOptions = users.data.filter((u) => !existingSet.has(u.id)).map((u) => ({ value: u.id, label: `${u.imePrezime} (${u.email})` }));

  return { userOptions };
}

export async function listPartners(req, res, next) {
  try {
    const { search, isActive, page = 1, limit } = req.query;

    const result = await partnerService.listPartners({
      filters: { isActive: isActive === "true" ? true : isActive === "false" ? false : undefined },
      page: parseInt(page, 10) || 1,
      limit: resolveAdminLimit(limit),
      sort: resolveAdminSort(req.query, SORT_MAP),
    });

    const viewData = preparePartnerListData(result, req.query);

    return res.render("admin/_list", {
      pageTitle: search ? `Pretraga: ${search}` : "Partneri",
      pageDescription: "Pregled svih partnera",
      data: viewData,
    });
  } catch (error) {
    logError("[listPartners] Greška pri učitavanju liste partnera", error, { ...req.query, userId: req.session?.user?.id });
    next(error);
  }
}

export async function partnerDetails(req, res, next) {
  try {
    const { partnerId } = req.params;
    const partner = await partnerService.getPartnerById(partnerId, "admin", "detail");
    const tab = resolveProfileTab(req.query.tab, PARTNER_PROFILE_TABS);
    const paging = { page: resolvePage(req.query.page), limit: resolveAdminLimit(req.query.limit) };

    const [balance, coupons, earnings, commissions, payouts] = await Promise.all([
      tab === "provizije" ? null : payoutRequestService.getBalance("partner", partnerId),
      tab === "pregled" ? couponService.listCouponsForPartner(partnerId) : [],
      tab === "zarada" ? commissionService.getPartnerEarnings(partnerId) : null,
      tab === "provizije" ? commissionService.listCommissionsForEarner({ partner: partnerId, ...paging }) : null,
      tab === "isplate" ? payoutRequestService.listPayoutHistoryForAdmin({ partner: partnerId, ...paging }) : null,
    ]);

    // Same lazy lookup pattern as the partner's own dashboard
    // (partner-account.controller.js) - only resolved when at least one of
    // this partner's coupons actually excludes a category, so the common
    // case (no exclusions at all) skips the extra query entirely.
    let categoryNamesById = {};
    const excludedCategoryIds = [...new Set(coupons.flatMap((c) => c.productDiscount?.excludedCategories || []))];
    if (excludedCategoryIds.length > 0) {
      const categories = await categoryService.getCategoriesByIds(excludedCategoryIds);
      categoryNamesById = Object.fromEntries(categories.map((c) => [c.id, c.naziv]));
    }

    const viewData = preparePartnerDetailsData(partner, { tab, query: req.query, balance, coupons, categoryNamesById, earnings, commissions, payouts });

    return res.render("admin/_details", {
      pageTitle: `Partner - ${partner.korisnik.imePrezime}`,
      pageDescription: partner.korisnik.email,
      data: { ...viewData, csrfToken: res.locals.csrfToken },
    });
  } catch (error) {
    logError("[partnerDetails] Greška pri učitavanju detalja partnera", error, {
      partnerId: req.params.partnerId,
      userId: req.session?.user?.id,
    });
    next(error);
  }
}

export async function newPartnerForm(req, res, next) {
  try {
    const options = await loadFormOptions();
    const formData = preparePartnerFormData(null, options);
    return res.render("admin/_form", {
      pageTitle: "Novi partner",
      pageDescription: "Kreiraj profil partnera",
      data: { ...formData, errors: {}, csrfToken: res.locals.csrfToken },
    });
  } catch (error) {
    logError("[newPartnerForm] Greška pri prikazu forme za novog partnera", error, { userId: req.session?.user?.id });
    next(error);
  }
}

export async function editPartnerForm(req, res, next) {
  try {
    const { partnerId } = req.params;
    const partner = await partnerService.getPartnerForEdit(partnerId);
    const options = await loadFormOptions();
    const formData = preparePartnerFormData(partner, options);

    return res.render("admin/_form", {
      pageTitle: `Izmena - ${partner.imePrezime}`,
      pageDescription: partner.email,
      data: { ...formData, errors: {}, csrfToken: res.locals.csrfToken },
    });
  } catch (error) {
    logError("[editPartnerForm] Greška pri učitavanju forme za izmenu partnera", error, {
      partnerId: req.params.partnerId,
      userId: req.session?.user?.id,
    });
    next(error);
  }
}

export async function createPartner(req, res, next) {
  try {
    if (req.validationErrors) {
      logWarn("[createPartner] Validacione greške pri kreiranju partnera", { validationErrors: req.validationErrors, userId: req.session?.user?.id });
      const options = await loadFormOptions();
      const formData = preparePartnerFormData(null, options);
      return res.status(400).render("admin/_form", {
        pageTitle: "Novi partner",
        pageDescription: "Kreiraj profil partnera",
        data: { ...formData, errors: req.validationErrors, formData: req.body, csrfToken: res.locals.csrfToken },
      });
    }

    const partner = await partnerService.createPartner({
      ...req.body,
      commissionRateServices: Number(req.body.commissionRateServices),
      commissionRateProducts: Number(req.body.commissionRateProducts),
      maxCommissionAmountServices: req.body.maxCommissionAmountServices ? Number(req.body.maxCommissionAmountServices) : null,
      maxCommissionAmountProducts: req.body.maxCommissionAmountProducts ? Number(req.body.maxCommissionAmountProducts) : null,
    });
    logInfo(`[createPartner] Partner kreiran za korisnika #${req.body.userId}`, { partnerId: partner.id, adminId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "PARTNER_CREATED",
      entity: { type: "Partner", id: partner.id },
      changes: {
        userId: { old: null, new: req.body.userId },
        commissionRateServices: { old: null, new: Number(req.body.commissionRateServices) },
        commissionRateProducts: { old: null, new: Number(req.body.commissionRateProducts) },
      },
      req,
      success: true,
    });

    return flashAndRedirect(req, res, "success", "Partner je uspešno kreiran", `/admin/partneri/detalji/${partner.id}`);
  } catch (error) {
    logError("[createPartner] Greška pri kreiranju partnera", error, { body: req.body, userId: req.session?.user?.id });

    if (error.statusCode === 400 || error.statusCode === 409) {
      const options = await loadFormOptions();
      const formData = preparePartnerFormData(null, options);
      return res.status(error.statusCode).render("admin/_form", {
        pageTitle: "Novi partner",
        pageDescription: "Kreiraj profil partnera",
        data: { ...formData, errors: { general: error.message }, formData: req.body, csrfToken: res.locals.csrfToken },
      });
    }
    next(error);
  }
}

export async function updatePartner(req, res, next) {
  try {
    const { partnerId } = req.params;

    if (req.validationErrors) {
      logWarn(`[updatePartner] Validacione greške za partnerId=${partnerId}`, { validationErrors: req.validationErrors, userId: req.session?.user?.id });
      const partner = await partnerService.getPartnerForEdit(partnerId);
      const options = await loadFormOptions();
      const formData = preparePartnerFormData(partner, options);
      return res.status(400).render("admin/_form", {
        pageTitle: `Izmena - ${partner.imePrezime}`,
        pageDescription: partner.email,
        data: { ...formData, errors: req.validationErrors, formData: req.body, csrfToken: res.locals.csrfToken },
      });
    }

    const existing = await partnerService.getPartnerForEdit(partnerId);
    const updated = await partnerService.updatePartnerById(partnerId, {
      ...req.body,
      ...(req.body.commissionRateServices !== undefined ? { commissionRateServices: Number(req.body.commissionRateServices) } : {}),
      ...(req.body.commissionRateProducts !== undefined ? { commissionRateProducts: Number(req.body.commissionRateProducts) } : {}),
      ...(req.body.maxCommissionAmountServices !== undefined
        ? { maxCommissionAmountServices: req.body.maxCommissionAmountServices ? Number(req.body.maxCommissionAmountServices) : null }
        : {}),
      ...(req.body.maxCommissionAmountProducts !== undefined
        ? { maxCommissionAmountProducts: req.body.maxCommissionAmountProducts ? Number(req.body.maxCommissionAmountProducts) : null }
        : {}),
    });
    logInfo(`[updatePartner] Partner #${partnerId} ažuriran`, { partnerId, adminId: req.session?.user?.id });

    const afterUpdate = await partnerService.getPartnerForEdit(partnerId);
    const changes = auditLogService.computeChanges(existing, afterUpdate, [
      "commissionRateServices",
      "commissionRateProducts",
      "maxCommissionAmountServices",
      "maxCommissionAmountProducts",
      "isActive",
      "notes",
    ]);
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "PARTNER_UPDATED",
      entity: { type: "Partner", id: partnerId },
      changes,
      req,
      success: true,
    });

    return flashAndRedirect(req, res, "success", "Partner je uspešno ažuriran", `/admin/partneri/detalji/${updated.id}`);
  } catch (error) {
    logError("[updatePartner] Greška pri ažuriranju partnera", error, {
      partnerId: req.params.partnerId,
      body: req.body,
      userId: req.session?.user?.id,
    });

    if (error.statusCode === 400 || error.statusCode === 404 || error.statusCode === 409) {
      const partner = await partnerService.getPartnerForEdit(req.params.partnerId).catch(() => null);
      const options = await loadFormOptions();
      const formData = preparePartnerFormData(partner, options);
      return res.status(error.statusCode).render("admin/_form", {
        pageTitle: partner ? `Izmena - ${partner.imePrezime}` : "Izmena partnera",
        pageDescription: partner?.email || "",
        data: { ...formData, errors: { general: error.message }, formData: req.body, csrfToken: res.locals.csrfToken },
      });
    }
    next(error);
  }
}

export async function deletePartner(req, res, next) {
  try {
    const { partnerId } = req.params;
    const existing = await partnerService.getPartnerForEdit(partnerId).catch(() => null);
    await partnerService.deletePartnerById(partnerId);
    logInfo(`[deletePartner] Partner #${partnerId} obrisan`, { partnerId, adminId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "PARTNER_DELETED",
      entity: { type: "Partner", id: partnerId },
      changes: { imePrezime: { old: existing?.imePrezime || null, new: null } },
      req,
      success: true,
    });
    return flashAndRedirect(req, res, "success", "Partner je uspešno obrisan", "/admin/partneri");
  } catch (error) {
    logError("[deletePartner] Greška pri brisanju partnera", error, { partnerId: req.params.partnerId, userId: req.session?.user?.id });
    if (error.statusCode) {
      return flashAndRedirect(req, res, "error", error.message, "/admin/partneri");
    }
    next(error);
  }
}

export default {
  listPartners,
  partnerDetails,
  newPartnerForm,
  editPartnerForm,
  createPartner,
  updatePartner,
  deletePartner,
};