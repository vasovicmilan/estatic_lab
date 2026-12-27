import partnerService from "./partner.service.js";
import couponService from "./coupon.service.js";
import commissionService from "./commission.service.js";
import payoutRequestService from "./payout-request.service.js";
import serviceService from "./service.service.js";
import packageService from "./package.service.js";
import * as categoryService from "./category.service.js";

/** What a partner's start page shows, the same for the web panel and the API. */
export async function getPartnerDashboard(partnerId) {
  const partner = await partnerService.getPartnerById(partnerId, "partner", "detail");
  const balance = await payoutRequestService.getBalance("partner", partnerId);
  const coupons = await couponService.listCouponsForPartner(partnerId);
  const recentCommissions = await commissionService.listCommissionsForEarner({ partner: partnerId, limit: 5 });
  const payoutRequests = await payoutRequestService.listPayoutRequestsForEarner({ partner: partnerId, limit: 3 });

  return {
    partner,
    balance,
    coupons,
    ...(await couponScopeNames(coupons)),
    recentCommissions: recentCommissions.data,
    payoutRequests: payoutRequests.data,
  };
}

// Names are looked up only when a coupon restricts itself to specific services, packages or
// categories - an empty list means "applies to everything", the common case.
async function couponScopeNames(coupons) {
  let serviceNamesById = {};
  let packageNamesById = {};
  if (coupons.some((c) => c.applicableServices.length > 0 || c.applicablePackages.length > 0)) {
    const [services, packages] = await Promise.all([serviceService.getServicesForSelect(), packageService.listPackages({ limit: 200 })]);
    serviceNamesById = Object.fromEntries(services.map((s) => [s.id, s.naziv]));
    packageNamesById = Object.fromEntries(packages.data.map((p) => [p.id, p.naziv]));
  }

  let categoryNamesById = {};
  const excludedCategoryIds = [...new Set(coupons.flatMap((c) => c.productDiscount?.excludedCategories || []))];
  if (excludedCategoryIds.length > 0) {
    const categories = await categoryService.getCategoriesByIds(excludedCategoryIds);
    categoryNamesById = Object.fromEntries(categories.map((c) => [c.id, c.naziv]));
  }

  return { serviceNamesById, packageNamesById, categoryNamesById };
}

export default { getPartnerDashboard };
