import commissionService from "./commission.service.js";
import couponService from "./coupon.service.js";
import payoutRequestService from "./payout-request.service.js";
import clubService from "./club.service.js";
import { FEATURES } from "../config/features.config.js";
import { monthsAgoStart } from "../utils/month-buckets.util.js";
import { validationError } from "../utils/error.util.js";
import { roundMoney } from "../utils/money.util.js";

const SOURCES = ["appointment", "package_purchase", "order"];

/**
 * A partner's own analytics. Only totals: no customer's name or contact leaves this service.
 */
export async function getPartnerAnalytics({ partnerId, userId }, { months = 12, now = new Date() } = {}) {
  if (!partnerId) validationError("partnerId");
  const from = monthsAgoStart(months, now);

  const [earnings, inPeriod, allEntries, balance, coupons, clubMembers] = await Promise.all([
    commissionService.getPartnerEarnings(partnerId, { months, now }),
    commissionService.getEarnerBreakdown({ partner: partnerId }, { from }),
    commissionService.getEarnerBreakdown({ partner: partnerId }),
    payoutRequestService.getBalance("partner", partnerId),
    couponService.listCouponsForPartner(partnerId),
    FEATURES.club && userId ? clubService.countBroughtMembers(userId) : null,
  ]);

  const sumOf = (list, field) => list.reduce((a, r) => a + r[field], 0);
  const bySource = SOURCES.map((source) => {
    const rows = inPeriod.filter((r) => r.sourceType === source && r.status === "earned");
    return { source, count: sumOf(rows, "count"), base: roundMoney(sumOf(rows, "base")), commission: roundMoney(sumOf(rows, "sum")) };
  });
  // still waiting (an order inside its return window) - counted regardless of age
  const pending = roundMoney(sumOf(allEntries.filter((r) => r.status === "pending"), "sum"));

  return { ...earnings, bySource, pending, balance, codes: coupons.map((c) => ({ code: c.code, used: c.usedCount || 0 })), clubMembers };
}

export default { getPartnerAnalytics };
