import { formatDateTime } from "../../utils/date.time.util.js";
import { formatPrice, formatMoney } from "../../utils/price.util.js";

import { buildSiteUrl } from "../../utils/link.builder.js";
import { mapCommissionRow, mapPayoutRequestRow, prepareCommissionsTabData, preparePayoutsTabData } from "../shared/earner.presenter.js";

export function preparePartnerDashboardData({ partner, balance, coupons, serviceNamesById = {}, packageNamesById = {}, categoryNamesById = {}, recentCommissions, payoutRequests = [] }) {
  return {
    partner,
    balance: {
      earned: formatMoney(balance.earned),
      paid: formatMoney(balance.paid),
      reserved: formatMoney(balance.reserved),
      available: formatMoney(balance.available),
      // the withdrawal form's `max`/`placeholder` need a bare number, not a
      // "1234 RSD" display string - see views/partner/dashboard.ejs
      availableRaw: formatPrice(balance.available),
    },
    // one referral link per coupon that references this partner - a partner could
    // theoretically have more than one active code (e.g. a seasonal promo alongside
    // their standing one), so this isn't assumed to be exactly one
    referralLinks: coupons.map((c) => ({
      code: c.code,
      uslugeOpis: describeMainDiscount(c),
      opseg: describeScope(c, serviceNamesById, packageNamesById),
      // null when this coupon doesn't cover artikli at all (see
      // coupon.service.js's listCouponsForPartner) - the dashboard only shows
      // an artikli line for coupons that actually have one, instead of always
      // showing a products discount that might not exist.
      artikliOpis: c.productDiscount ? describeProductDiscount(c.productDiscount, categoryNamesById) : null,
      vaziDo: c.validUntil ? formatDateTime(c.validUntil) : null,
      // always shown now, capped or not - "iskorišćeno 47 puta" is useful
      // motivating info for a partner even when there's no maxUses ceiling to
      // measure it against, not just when a limit makes it a fraction.
      iskorisceno: c.maxUses ? `${c.usedCount} / ${c.maxUses}` : `${c.usedCount} puta`,
      link: buildSiteUrl("/", { query: { code: c.code } }),
    })),
    recentCommissions: recentCommissions.map(mapCommissionRow),
    payoutRequests: payoutRequests.map(mapPayoutRequestRow),
  };
}

export function preparePartnerPayoutsTabData(result, query = {}) {
  return preparePayoutsTabData(result, query, { basePath: "/moj-partner-nalog/isplate" });
}

export function preparePartnerCommissionsTabData(result, query = {}) {
  return prepareCommissionsTabData(result, query, { basePath: "/moj-partner-nalog/provizije" });
}

export function preparePayoutRequestFormData(balance) {
  return {
    available: balance.available,
    formAction: "/moj-partner-nalog/isplata",
  };
}

function describeMainDiscount(coupon) {
  const discount = coupon.discountType === "percentage" ? `${coupon.discountValue}%` : formatMoney(coupon.discountValue);
  return `Popust od ${discount} na usluge i pakete za korisnike koji koriste ovaj link`;
}

// Empty applicableServices/applicablePackages means "this coupon applies to
// every service and package" (see coupon.model.js's own comment) - that's
// the common case and reads better as one clear sentence than an empty list.
// When a coupon IS restricted, name each service/package explicitly rather
// than just showing a count, since "važi za 3 usluge" tells a partner nothing
// they can act on - they need to know which 3 to actually promote.
function describeScope(coupon, serviceNamesById, packageNamesById) {
  const hasServiceRestriction = coupon.applicableServices.length > 0;
  const hasPackageRestriction = coupon.applicablePackages.length > 0;

  if (!hasServiceRestriction && !hasPackageRestriction) {
    return "Važi za sve usluge i pakete";
  }

  const parts = [];
  if (hasServiceRestriction) {
    const names = coupon.applicableServices.map((id) => serviceNamesById[id]).filter(Boolean);
    if (names.length > 0) parts.push(`usluge: ${names.join(", ")}`);
  }
  if (hasPackageRestriction) {
    const names = coupon.applicablePackages.map((id) => packageNamesById[id]).filter(Boolean);
    if (names.length > 0) parts.push(`pakete: ${names.join(", ")}`);
  }
  return parts.length > 0 ? `Važi samo za ${parts.join(" i ")}` : "Važi za odabrane usluge/pakete";
}

function describeProductDiscount(productDiscount, categoryNamesById = {}) {
  const discount =
    productDiscount.discountType === "percentage" ? `${productDiscount.discountValue}%` : formatMoney(productDiscount.discountValue);
  const base = `Popust od ${discount} i na artikle iz prodavnice`;

  const excludedNames = (productDiscount.excludedCategories || []).map((id) => categoryNamesById[id]).filter(Boolean);
  if (excludedNames.length === 0) return base;
  return `${base} (osim: ${excludedNames.join(", ")})`;
}
