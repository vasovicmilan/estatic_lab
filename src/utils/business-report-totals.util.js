/**
 * The one place that turns a business-report summary into totals - shared by the
 * admin presenter, the PDF and the email so the three can never disagree.
 *
 * getReportTotals = revenue (finished work and sales); getMoneySplit = money really
 * collected and still expected. Revenue per source:
 *   - appointments: finalPrice of COMPLETED appointments (package-paid ones are
 *     stored with finalPrice 0 - see business-report.repository.js)
 *   - shop:         totalPrice of orders COMPLETED in the period, returned goods subtracted
 *   - packages:     pricePaid of packages SOLD in the period (non-cancelled)
 *   - vouchers:     money taken in for vouchers ISSUED in the period (non-cancelled, 0 for gifts).
 *                   An appointment paid with a voucher only carries what the client added on top
 *                   (its finalPrice), so the voucher money is never counted twice.
 *
 * Because package sessions and voucher-covered amounts carry no price when they are redeemed,
 * the sources are disjoint and can simply be added up. Sources of a disabled module
 * (see features.config.js) are left out, exactly as the report sections are.
 *
 * Summaries stored before the package breakdown existed have no
 * grossValue/discountTotal/... - those read as 0 here, never as NaN.
 */

import { PAYMENT_METHOD_LABELS } from "../config/payment.config.js";
import { roundMoney } from "./money.util.js";

const num = (value) => Number(value) || 0;

export function getReportTotals(summary, features = { booking: true, shop: true }) {
  const appointments = features.booking ? num(summary?.appointments?.revenue) : 0;
  const orders = features.shop ? num(summary?.orders?.revenue) : 0;
  const packages = features.booking ? num(summary?.packages?.revenue) : 0;
  // vouchers need booking (and coupons); callers that do not pass the flag still get them counted
  const vouchers = features.vouchers === false || features.coupons === false ? 0 : num(summary?.vouchers?.paid);

  return {
    appointments,
    orders,
    packages,
    vouchers,
    total: appointments + orders + packages + vouchers,
  };
}

/**
 * "Naplaćeno" and "Očekivano" for the period, or null for a summary saved before payments were tracked.
 * Vouchers are paid when issued, so their money is part of what was collected.
 * @param {any} summary
 * @param {any} [features]
 */
export function getMoneySplit(summary, features = { booking: true, shop: true }) {
  const money = summary?.money;
  if (!money?.collected) return null;
  const { vouchers } = getReportTotals(summary, features);
  const pick = (group = {}) => ({
    orders: features.shop ? num(group.orders) : 0,
    appointments: features.booking ? num(group.appointments) : 0,
    packages: features.booking ? num(group.packages) : 0,
  });
  const collected = pick(money.collected);
  const expected = pick(money.expected);
  const refunds = num(money.collected.refunds);
  const byMethod = (money.collected.byMethod || []).map((row) => ({ label: PAYMENT_METHOD_LABELS[row.method] || row.method, value: num(row.value) }));
  if (vouchers > 0) byMethod.push({ label: "Vaučeri (način nije zabeležen)", value: vouchers });
  return {
    collected: { ...collected, vouchers, refunds, total: roundMoney(collected.orders + collected.appointments + collected.packages + vouchers - refunds) },
    expected: { ...expected, overdue: num(money.expected?.overdue), total: roundMoney(expected.orders + expected.appointments + expected.packages) },
    byMethod,
  };
}

/**
 * The package "calculation" as plain numbers (list value - discount = collected),
 * with defaults for summaries saved before these fields existed.
 */
export function getPackageBreakdown(packages = {}) {
  const revenue = num(packages.revenue);
  const totalPurchased = num(packages.totalPurchased);
  const hasBreakdown = packages.grossValue !== undefined && packages.grossValue !== null;

  return {
    totalPurchased,
    revenue,
    // Old summaries never stored the gross value; the best honest answer is "same as collected, no known discount".
    grossValue: hasBreakdown ? num(packages.grossValue) : revenue,
    discountTotal: hasBreakdown ? num(packages.discountTotal) : 0,
    voucherCovered: num(packages.voucherCovered),
    couponPurchases: num(packages.couponPurchases),
    sessionsSold: num(packages.sessionsSold),
    sessionsRedeemed: num(packages.sessionsRedeemed),
    cancelledCount: num(packages.cancelledCount),
    cancelledValue: num(packages.cancelledValue),
    avgPrice: totalPurchased > 0 ? Math.round((revenue / totalPurchased) * 100) / 100 : 0,
    byPackage: Array.isArray(packages.byPackage) ? packages.byPackage : [],
    hasBreakdown,
  };
}

export default { getReportTotals, getMoneySplit, getPackageBreakdown };
