import siteSettingsService from "../../../../services/site-settings.service.js";
import { prepareSiteSettingsFormData } from "../../../../presenters/admin/marketing/site-settings.presenter.js";
import { logError, logInfo } from "../../../../utils/logger.util.js";
import auditLogService from "../../../../services/audit-log.service.js";
import { flashAndRedirect } from "../../../../utils/flash.util.js";

const PAGE_TITLE = "Podešavanja sajta";
const PAGE_DESCRIPTION = "Hero slika, podaci o firmi, politika zakazivanja, dostava, provizije i valuta";

export async function siteSettingsForm(req, res, next) {
  try {
    const settings = await siteSettingsService.getSiteSettingsForEdit();
    const formData = prepareSiteSettingsFormData(settings);

    // Custom view, NOT the generic admin/_form.ejs every other admin edit
    // page uses - this page needs THREE independent <form>s (main policy,
    // radno vreme, neradni dani), each posting to its own route, and
    // admin/_form.ejs only ever renders one. See site-settings.ejs's header
    // comment for why a dedicated view was safer here than reshaping
    // admin/_form.ejs itself (used, unchanged, by dozens of other pages).
    return res.render("admin/marketing/site-settings", {
      pageTitle: PAGE_TITLE,
      pageDescription: PAGE_DESCRIPTION,
      data: { ...formData, errors: {}, csrfToken: res.locals.csrfToken },
    });
  } catch (error) {
    logError("[siteSettingsForm] Greška pri učitavanju podešavanja sajta", error, { userId: req.session?.user?.id });
    next(error);
  }
}

export async function updateSiteSettings(req, res, next) {
  try {
    const existing = await siteSettingsService.getSiteSettingsForEdit();

    // no new file chosen -> `image` stays undefined, which the service treats
    // as "keep whatever is already stored" (see site-settings.service.js's
    // updateHero) rather than wiping the hero image back to null
    const afterHero = await siteSettingsService.updateHero({
      image: req.uploadedFile ? req.uploadedFile.img : undefined,
      imageAlt: req.body.heroImageAlt !== undefined ? req.body.heroImageAlt.trim() : undefined,
    });

    // The real admin form (admin/_form.ejs) always submits every field
    // together as one page - but falling back to the existing stored value
    // for anything missing/non-numeric (rather than letting a NaN reach
    // Mongoose's schema validation as an uncaught error) keeps this endpoint
    // robust against a partial submission from anywhere else too.
    const numberOr = (value, fallback) => {
      const parsed = Number(value);
      return value !== undefined && !isNaN(parsed) ? parsed : fallback;
    };

    const updated = await siteSettingsService.updatePolicy({
      bookingPolicy: {
        bufferMinutes: numberOr(req.body.bufferMinutes, existing.bookingPolicy.bufferMinutes),
        slotGridMinutes: numberOr(req.body.slotGridMinutes, existing.bookingPolicy.slotGridMinutes),
        userCancellationCutoffHours: numberOr(req.body.userCancellationCutoffHours, existing.bookingPolicy.userCancellationCutoffHours),
        rescheduleCutoffHours: numberOr(req.body.rescheduleCutoffHours, existing.bookingPolicy.rescheduleCutoffHours),
        rescheduleSameDayFloorHours: numberOr(req.body.rescheduleSameDayFloorHours, existing.bookingPolicy.rescheduleSameDayFloorHours),
        rescheduleMinLeadMinutes: numberOr(req.body.rescheduleMinLeadMinutes, existing.bookingPolicy.rescheduleMinLeadMinutes),
        bookingMinLeadMinutes: numberOr(req.body.bookingMinLeadMinutes, existing.bookingPolicy.bookingMinLeadMinutes ?? 60),
      },
      currency: {
        code: req.body.currencyCode !== undefined ? req.body.currencyCode.trim() || existing.currency.code : existing.currency.code,
        symbol: req.body.currencySymbol !== undefined ? req.body.currencySymbol.trim() || existing.currency.symbol : existing.currency.symbol,
        symbolPosition: req.body.currencySymbolPosition || existing.currency.symbolPosition,
      },
      commissionPolicy: {
        minimumSessionCommission: numberOr(req.body.minimumSessionCommission, existing.commissionPolicy.minimumSessionCommission),
      },
    });

    // Podaci o firmi + Dostava i provizije (live: keš se osvežava u servisu)
    const businessInput = siteSettingsService.businessInputFromBody(req.body, existing.business);
    const afterBusiness = businessInput ? await siteSettingsService.updateBusiness(businessInput) : null;
    const shopInput = siteSettingsService.shopPolicyInputFromBody(req.body, existing.shopPolicy);
    const afterShop = shopInput ? await siteSettingsService.updateShopPolicy(shopInput) : null;
    const customerInput = siteSettingsService.customerPolicyInputFromBody(req.body, existing);
    const afterCustomer = customerInput ? await siteSettingsService.updateCustomerPolicy(customerInput) : null;

    logInfo("[updateSiteSettings] Podešavanja sajta ažurirana", { adminId: req.session?.user?.id, hasNewImage: !!req.uploadedFile });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "SITE_SETTINGS_UPDATED",
      entity: { type: "SiteSettings", id: "singleton" },
      changes: {
        ...auditLogService.computeChanges(existing.hero, afterHero.hero, ["image", "imageAlt"]),
        ...auditLogService.computeChanges(existing.bookingPolicy, updated.bookingPolicy, [
          "bufferMinutes",
          "slotGridMinutes",
          "userCancellationCutoffHours",
          "rescheduleCutoffHours",
          "rescheduleSameDayFloorHours",
          "rescheduleMinLeadMinutes",
          "bookingMinLeadMinutes",
        ]),
        ...auditLogService.computeChanges(existing.currency, updated.currency, ["code", "symbol", "symbolPosition"]),
        ...auditLogService.computeChanges(existing.commissionPolicy, updated.commissionPolicy, ["minimumSessionCommission"]),
        ...(afterBusiness
          ? auditLogService.computeChanges(existing.business, afterBusiness.business, [
              "name", "legalName", "alternateName", "email", "adminEmail", "phone", "b2bInstagram", "taxId", "registrationNumber",
              "streetAddress", "addressLocality", "postalCode", "addressCountry", "latitude", "longitude", "sameAs",
            ])
          : {}),
        ...(afterShop ? auditLogService.computeChanges(existing.shopPolicy, afterShop.shopPolicy, ["defaultShippingPrice", "orderCommissionGraceDays"]) : {}),
        ...(afterCustomer
          ? {
              ...auditLogService.computeChanges(existing.paymentPolicy, afterCustomer.paymentPolicy, ["cardEnabled"]),
              ...auditLogService.computeChanges(existing.reviewPolicy, afterCustomer.reviewPolicy, ["enabled", "googleUrl"]),
            }
          : {}),
      },
      req,
      success: true,
    });

    return flashAndRedirect(req, res, "success", "Podešavanja sajta su uspešno ažurirana", "/admin/sajt");
  } catch (error) {
    logError("[updateSiteSettings] Greška pri ažuriranju podešavanja sajta", error, { userId: req.session?.user?.id, body: req.body });

    if (error.statusCode) {
      const settings = await siteSettingsService.getSiteSettingsForEdit().catch(() => null);
      const formData = prepareSiteSettingsFormData(settings);
      return res.status(error.statusCode).render("admin/marketing/site-settings", {
        pageTitle: PAGE_TITLE,
        pageDescription: PAGE_DESCRIPTION,
        data: { ...formData, errors: { general: error.message }, formData: req.body, csrfToken: res.locals.csrfToken },
      });
    }
    next(error);
  }
}

/**
 * Saves the salon-wide DISPLAY working-hours schedule (separate form/section
 * from the main site-settings save above - see site-settings.routes.js).
 * Validation of the payload SHAPE already happened in
 * validateWorkingHoursUpdate (site-settings.validator.js); the cross-field
 * business rules (exactly 7 days, from < to) are enforced by
 * siteSettingsService.updateWorkingHours itself, which throws a 400 the same
 * way updatePolicy does for booking policy.
 */
export async function updateWorkingHours(req, res, next) {
  try {
    const existing = await siteSettingsService.getSiteSettingsForEdit();
    const updated = await siteSettingsService.updateWorkingHours(req.body.workingHours);

    logInfo("[updateWorkingHours] Radno vreme salona (prikaz) ažurirano", { adminId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "SITE_SETTINGS_WORKING_HOURS_UPDATED",
      entity: { type: "SiteSettings", id: "singleton" },
      changes: { workingHours: { before: existing.workingHours, after: updated.workingHours } },
      req,
      success: true,
    });

    return flashAndRedirect(req, res, "success", "Radno vreme je uspešno ažurirano", "/admin/sajt");
  } catch (error) {
    logError("[updateWorkingHours] Greška pri ažuriranju radnog vremena", error, { userId: req.session?.user?.id, body: req.body });
    if (error.statusCode) {
      return flashAndRedirect(req, res, "error", error.message, "/admin/sajt");
    }
    next(error);
  }
}

/**
 * Saves the list of one-off closed dates/praznici. Same pattern as
 * updateWorkingHours above - full replace of the list, validated shape via
 * validateClosedDatesUpdate, business rules in the service.
 */
export async function updateClosedDates(req, res, next) {
  try {
    const existing = await siteSettingsService.getSiteSettingsForEdit();
    const updated = await siteSettingsService.updateClosedDates(req.body.closedDates);

    logInfo("[updateClosedDates] Neradni dani salona ažurirani", { adminId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "SITE_SETTINGS_CLOSED_DATES_UPDATED",
      entity: { type: "SiteSettings", id: "singleton" },
      changes: { closedDates: { before: existing.closedDates, after: updated.closedDates } },
      req,
      success: true,
    });

    return flashAndRedirect(req, res, "success", "Neradni dani su uspešno ažurirani", "/admin/sajt");
  } catch (error) {
    logError("[updateClosedDates] Greška pri ažuriranju neradnih dana", error, { userId: req.session?.user?.id, body: req.body });
    if (error.statusCode) {
      return flashAndRedirect(req, res, "error", error.message, "/admin/sajt");
    }
    next(error);
  }
}

export default { siteSettingsForm, updateSiteSettings, updateWorkingHours, updateClosedDates };