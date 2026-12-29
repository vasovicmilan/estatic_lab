import { createPaymentHandlers } from "../../shared/payment-handlers.js";
import paymentService from "../../../../services/payment.service.js";
import * as packagePurchaseService from "../../../../services/package-purchase.service.js";
import { resolveAdminLimit } from "../../../../utils/pagination.util.js";
import * as userService from "../../../../services/user.service.js";
import * as packageService from "../../../../services/package.service.js";
import couponService from "../../../../services/coupon.service.js";
import {
  preparePackagePurchaseListData,
  preparePackagePurchaseDetailsData,
  preparePackagePurchaseFormData,
  preparePackagePurchaseEditFormData,
  SORT_MAP,
} from "../../../../presenters/admin/marketing/package-purchase.presenter.js";
import { resolveAdminSort } from "../../../../utils/admin-list.util.js";
import { logError, logWarn, logInfo } from "../../../../utils/logger.util.js";
import { AppError } from "../../../../utils/error.util.js";
import { flashAndRedirect } from "../../../../utils/flash.util.js";
import auditLogService from "../../../../services/audit-log.service.js";

async function loadFormOptions() {
  const [users, packages] = await Promise.all([
    userService.listUsers({ status: "active", limit: 200 }),
    packageService.listPackages({ limit: 200 }),
  ]);

  return {
    userOptions: users.data.map((u) => ({ value: u.id, label: `${u.imePrezime} (${u.email})` })),
    packages: packages.data,
  };
}

export async function listPackagePurchases(req, res, next) {
  try {
    const { userId, status, page = 1, limit } = req.query;

    const result = await packagePurchaseService.listPurchases({
      filters: { userId: userId || undefined, status: status || undefined },
      page: parseInt(page, 10) || 1,
      limit: resolveAdminLimit(limit),
      sort: resolveAdminSort(req.query, SORT_MAP),
    });

    const viewData = preparePackagePurchaseListData(result, req.query);

    return res.render("admin/_list", {
      pageTitle: "Kupljeni paketi",
      pageDescription: "Pregled svih kupljenih paketa",
      data: viewData,
    });
  } catch (error) {
    logError("[listPackagePurchases] Greška pri učitavanju liste kupljenih paketa", error, { ...req.query, userId: req.session?.user?.id });
    next(error);
  }
}

export async function packagePurchaseDetails(req, res, next) {
  try {
    const { packagePurchaseId } = req.params;
    const [purchase, payments] = await Promise.all([
      packagePurchaseService.getPurchaseById(packagePurchaseId),
      paymentService.getPaymentOverview("package_purchase", packagePurchaseId),
    ]);
    const viewData = preparePackagePurchaseDetailsData(purchase, { payments });

    return res.render("admin/_details", {
      pageTitle: `Kupljeni paket - ${purchase.paket}`,
      pageDescription: purchase.korisnik,
      data: viewData,
    });
  } catch (error) {
    logError("[packagePurchaseDetails] Greška pri učitavanju detalja kupljenog paketa", error, {
      packagePurchaseId: req.params.packagePurchaseId,
      userId: req.session?.user?.id,
    });
    next(error);
  }
}

export async function newPackagePurchaseForm(req, res, next) {
  try {
    const options = await loadFormOptions();
    const formData = preparePackagePurchaseFormData({ ...options, paymentMethods: paymentService.listMethods(), prefillUserId: req.query.userId || "" });
    return res.render("admin/_form", {
      pageTitle: "Dodeli paket",
      pageDescription: "Dodeli kupljeni paket korisniku",
      data: { ...formData, errors: {}, csrfToken: res.locals.csrfToken },
    });
  } catch (error) {
    logError("[newPackagePurchaseForm] Greška pri prikazu forme za dodelu paketa", error, { userId: req.session?.user?.id });
    next(error);
  }
}

export async function editPackagePurchaseForm(req, res, next) {
  try {
    const { packagePurchaseId } = req.params;
    const purchase = await packagePurchaseService.getPurchaseById(packagePurchaseId);
    const formData = preparePackagePurchaseEditFormData(purchase);

    return res.render("admin/_form", {
      pageTitle: `Izmena - ${purchase.paket}`,
      pageDescription: purchase.korisnik,
      data: { ...formData, errors: {}, csrfToken: res.locals.csrfToken },
    });
  } catch (error) {
    logError("[editPackagePurchaseForm] Greška pri učitavanju forme za izmenu kupljenog paketa", error, {
      packagePurchaseId: req.params.packagePurchaseId,
      userId: req.session?.user?.id,
    });
    next(error);
  }
}

export async function createPackagePurchase(req, res, next) {
  try {
    if (req.validationErrors) {
      logWarn("[createPackagePurchase] Validacione greške pri dodeli paketa", { validationErrors: req.validationErrors, userId: req.session?.user?.id });
      const options = await loadFormOptions();
      const formData = preparePackagePurchaseFormData({ ...options, paymentMethods: paymentService.listMethods(), prefillUserId: req.body.userId || "" });
      return res.status(400).render("admin/_form", {
        pageTitle: "Dodeli paket",
        pageDescription: "Dodeli kupljeni paket korisniku",
        data: { ...formData, errors: req.validationErrors, formData: req.body, csrfToken: res.locals.csrfToken },
      });
    }

    const { userId, packageId, expiresAt, pricePaid, couponCode, notes, paymentMethod } = req.body;
    const purchase = await packagePurchaseService.createPurchaseForUser(userId, packageId, req.session?.user?.id, {
      expiresAt: expiresAt || null,
      pricePaid: pricePaid ? parseFloat(pricePaid) : null,
      couponCode: couponCode || null,
      notes: notes || "",
      paymentMethod: paymentMethod || undefined,
    });

    logInfo(`[createPackagePurchase] Paket dodeljen korisniku #${userId}`, { packagePurchaseId: purchase.id, adminId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "PACKAGE_PURCHASE_CREATED",
      entity: { type: "PackagePurchase", id: purchase.id },
      changes: {
        userId: { old: null, new: userId },
        packageId: { old: null, new: packageId },
        pricePaid: { old: null, new: pricePaid ? parseFloat(pricePaid) : null },
        couponCode: { old: null, new: couponCode || null },
      },
      req,
      success: true,
    });

    return flashAndRedirect(req, res, "success", "Paket je uspešno dodeljen korisniku", `/admin/kupljeni-paketi/detalji/${purchase.id}`);
  } catch (error) {
    logError("[createPackagePurchase] Greška pri dodeli paketa", error, { body: req.body, userId: req.session?.user?.id });

    if (error.statusCode === 400 || error.statusCode === 404) {
      const options = await loadFormOptions();
      const formData = preparePackagePurchaseFormData({ ...options, paymentMethods: paymentService.listMethods(), prefillUserId: req.body.userId || "" });
      return res.status(error.statusCode).render("admin/_form", {
        pageTitle: "Dodeli paket",
        pageDescription: "Dodeli kupljeni paket korisniku",
        data: { ...formData, errors: { general: error.message }, formData: req.body, csrfToken: res.locals.csrfToken },
      });
    }
    next(error);
  }
}

export async function updatePackagePurchase(req, res, next) {
  try {
    const { packagePurchaseId } = req.params;

    if (req.validationErrors) {
      logWarn(`[updatePackagePurchase] Validacione greške za packagePurchaseId=${packagePurchaseId}`, {
        validationErrors: req.validationErrors,
        userId: req.session?.user?.id,
      });
      const purchase = await packagePurchaseService.getPurchaseById(packagePurchaseId);
      const formData = preparePackagePurchaseEditFormData(purchase);
      return res.status(400).render("admin/_form", {
        pageTitle: `Izmena - ${purchase.paket}`,
        pageDescription: purchase.korisnik,
        data: { ...formData, errors: req.validationErrors, formData: req.body, csrfToken: res.locals.csrfToken },
      });
    }

    const { expiresAt, notes } = req.body;
    const existing = await packagePurchaseService.getPurchaseById(packagePurchaseId);
    const updated = await packagePurchaseService.updatePurchase(packagePurchaseId, { expiresAt: expiresAt || null, notes });
    logInfo(`[updatePackagePurchase] Kupljeni paket #${packagePurchaseId} ažuriran`, { packagePurchaseId, adminId: req.session?.user?.id });

    const changes = auditLogService.computeChanges(existing, updated, ["expiresAtRaw", "napomena"]);
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "PACKAGE_PURCHASE_UPDATED",
      entity: { type: "PackagePurchase", id: packagePurchaseId },
      changes,
      req,
      success: true,
    });

    return flashAndRedirect(req, res, "success", "Kupljeni paket je uspešno ažuriran", `/admin/kupljeni-paketi/detalji/${updated.id}`);
  } catch (error) {
    logError("[updatePackagePurchase] Greška pri ažuriranju kupljenog paketa", error, {
      packagePurchaseId: req.params.packagePurchaseId,
      body: req.body,
      userId: req.session?.user?.id,
    });

    if (error.statusCode === 400 || error.statusCode === 404) {
      const purchase = await packagePurchaseService.getPurchaseById(req.params.packagePurchaseId).catch(() => null);
      if (purchase) {
        const formData = preparePackagePurchaseEditFormData(purchase);
        return res.status(error.statusCode).render("admin/_form", {
          pageTitle: `Izmena - ${purchase.paket}`,
          pageDescription: purchase.korisnik,
          data: { ...formData, errors: { general: error.message }, formData: req.body, csrfToken: res.locals.csrfToken },
        });
      }
    }
    next(error);
  }
}

export async function cancelPackagePurchase(req, res, next) {
  try {
    const { packagePurchaseId } = req.params;
    await packagePurchaseService.cancelPurchase(packagePurchaseId, req.session?.user?.id, { refundAmount: req.body.refundAmount, refundMethod: req.body.refundMethod });
    logInfo(`[cancelPackagePurchase] Kupljeni paket #${packagePurchaseId} otkazan`, { packagePurchaseId, adminId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "PACKAGE_PURCHASE_CANCELLED",
      entity: { type: "PackagePurchase", id: packagePurchaseId },
      changes: { status: { old: null, new: "cancelled" }, povracaj: { old: null, new: Number(req.body.refundAmount) || 0 } },
      req,
      success: true,
    });
    return flashAndRedirect(req, res, "success", "Kupljeni paket je otkazan", `/admin/kupljeni-paketi/detalji/${packagePurchaseId}`);
  } catch (error) {
    logError("[cancelPackagePurchase] Greška pri otkazivanju kupljenog paketa", error, {
      packagePurchaseId: req.params.packagePurchaseId,
      userId: req.session?.user?.id,
    });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "PACKAGE_PURCHASE_CANCELLED",
      entity: { type: "PackagePurchase", id: req.params.packagePurchaseId },
      req,
      success: false,
      errorMessage: error.message,
    });
    if (error.statusCode) {
      return flashAndRedirect(req, res, "error", error.message, `/admin/kupljeni-paketi/detalji/${req.params.packagePurchaseId}`);
    }
    next(error);
  }
}

export const { recordPayment, voidPayment } = createPaymentHandlers({ sourceType: "package_purchase", idParam: "packagePurchaseId", entityType: "PackagePurchase", detailsUrl: "/admin/kupljeni-paketi/detalji" });

export async function deletePackagePurchase(req, res, next) {
  try {
    const { packagePurchaseId } = req.params;
    // Snapshot before the delete - nothing left to read once deletePurchase returns.
    const existing = await packagePurchaseService.getPurchaseById(packagePurchaseId).catch(() => null);
    await packagePurchaseService.deletePurchase(packagePurchaseId, req.session?.user?.id);
    logInfo(`[deletePackagePurchase] Kupljeni paket #${packagePurchaseId} obrisan`, { packagePurchaseId, adminId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "PACKAGE_PURCHASE_DELETED",
      entity: { type: "PackagePurchase", id: packagePurchaseId },
      changes: { paket: { old: existing?.paket || null, new: null }, cena: { old: existing?.cena || null, new: null } },
      req,
      success: true,
    });
    return flashAndRedirect(req, res, "success", "Kupljeni paket je uspešno obrisan", "/admin/kupljeni-paketi");
  } catch (error) {
    logError("[deletePackagePurchase] Greška pri brisanju kupljenog paketa", error, {
      packagePurchaseId: req.params.packagePurchaseId,
      userId: req.session?.user?.id,
    });
    if (error.statusCode) {
      return flashAndRedirect(req, res, "error", error.message, "/admin/kupljeni-paketi");
    }
    next(error);
  }
}

/**
 * JSON endpoint for the package-purchase creation form's live coupon check -
 * lets admin see the real discounted price before submitting, the same
 * "apply and preview" pattern used for booking/checkout, rather than the old
 * plain text field that only revealed whether the code worked after the fact.
 * Read-only: does NOT redeem the coupon (that only happens for real inside
 * createPurchaseForUser's transaction) - this is purely a preview.
 */
export async function checkPackagePurchaseCoupon(req, res, next) {
  try {
    const { code, packageId, userId } = req.body;
    if (!code || !packageId) {
      return next(new AppError("Kod kupona i paket su obavezni", 400));
    }

    const pkg = await packageService.getPackageByIdRaw(packageId);
    if (!pkg) {
      return next(new AppError("Paket nije pronađen", 404));
    }

    const { discountAmount } = await couponService.validateCouponForPackagePurchase(code, {
      userId: userId || null,
      packageId,
      purchaseValue: pkg.totalPrice,
    });

    return res.status(200).json({
      success: true,
      originalPrice: pkg.totalPrice,
      discountAmount,
      finalPrice: Math.max(0, pkg.totalPrice - discountAmount),
    });
  } catch (error) {
    // Standard error shape via globalErrorHandler (the client sends Accept: application/json).
    next(error);
  }
}

export default {
  listPackagePurchases,
  packagePurchaseDetails,
  newPackagePurchaseForm,
  editPackagePurchaseForm,
  createPackagePurchase,
  updatePackagePurchase,
  cancelPackagePurchase,
  deletePackagePurchase,
  checkPackagePurchaseCoupon,
};