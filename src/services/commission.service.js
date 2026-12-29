import commissionRepo from "../repositories/commission-entry.repository.js";
import appointmentService from "./appointment.service.js";
import orderService from "./order.service.js";
import packagePurchaseService from "./package-purchase.service.js";
import runtimeSettingsCache from "../config/runtime-settings.cache.js";
import { logInfo, logError } from "../utils/logger.util.js";
import { roundMoney } from "../utils/money.util.js";
import { lastMonths } from "../utils/month-buckets.util.js";
import { validationError } from "../utils/error.util.js";

const ORDER_TERMINAL_NO_COMMISSION_STATUSES = ["cancelled", "returned", "refunded"];

/**
 * Called when an appointment is marked completed. Checks for two independent,
 * non-exclusive commission sources - a commission-based employee who performed
 * it, and/or a partner whose referral coupon was used - and records an "earned"
 * entry for either/both that apply. Appointment commissions skip the "pending"
 * grace period entirely: a rendered service has nothing left to reverse against,
 * unlike an order that could still be returned.
 */
export async function recordAppointmentCommissions(appointmentId) {
  // Idempotency guard: transitionStatus's move into "completed" isn't itself an
  // atomic conditional update (see appointment.service.js), so two racing
  // "complete" requests for the same appointment could both pass their status
  // check and both emit the event this function is called from - with no guard
  // here, that would silently create a duplicate employee and/or partner
  // CommissionEntry for the same appointment (double real money owed). This
  // covers the whole function, not per-entry, since "has anything already been
  // recorded for this appointment" is the right question - a partial prior run
  // isn't a real scenario here (both entries below are pushed and created
  // together, nothing between them can throw).
  const alreadyRecorded = await commissionRepo.countCommissionEntries({ sourceType: "appointment", appointment: appointmentId });
  if (alreadyRecorded > 0) {
    logInfo("Commission already recorded for this appointment - skipping duplicate", { appointmentId });
    return;
  }

  const appointment = await appointmentService.getAppointmentForCommission(appointmentId);
  if (!appointment) return;

  const entries = [];

  // Employee commission: when the appointment was consumed from a package,
  // finalPrice is 0 (the customer paid nothing new at this specific
  // appointment - they already paid for the package). Paying the employee
  // based on the service's full a la carte price would overpay them relative
  // to what the business actually collected for this session; paying them
  // nothing shortchanges them for real work performed. Pro-rating by the
  // package's actual discount ratio is the fair middle ground - see
  // getPackageProRatedValue. null there (as opposed to a legitimate 0) means
  // no matching item was found at all - a data mismatch, not a pricing
  // question - and is handled as "skip entirely" below, same as before.
  const employeeBaseValue = appointment.packagePurchase
    ? getPackageProRatedValue(appointment, appointment.packagePurchase)
    : appointment.finalPrice || 0;

  if (employeeBaseValue !== null && appointment.employee?.payType === "commission" && appointment.employee.commissionRate) {
    // BUG FIX (business decision, confirmed with the client): the
    // pro-rating above is fair for an ordinary discount, but it rounds all
    // the way down to 0 for a package sold at a steep promotional price or
    // given away outright (pricePaid: 0) - the employee still did the exact
    // same physical work regardless of what the package was sold for, and
    // used to earn literally nothing for it (the old `employeeBaseValue > 0`
    // guard skipped creating an entry at all in that case). A package with no
    // matching item at all (null, not 0) still gets no entry rather than an
    // unearned floor payout - that's a data mismatch, not a pricing question.
    //
    // Same reasoning extends to a manually-created appointment with an
    // explicit admin/employee price override (appointment.manualBooking -
    // see appointment.service.js's bookAppointment, which only sets this
    // flag when priceOverride was actually used): a walk-in gift, contest
    // prize, or promo giveaway booked through the admin panel is priced by
    // hand exactly like a discounted/free package, and can just as easily
    // land at or near 0. The employee still performed the real service, so
    // it gets the same guaranteed floor. A manual booking with NO override
    // (staff booking a normal-price walk-in on someone's behalf) leaves
    // manualBooking false and is priced at the ordinary catalog rate, so it
    // never needed this floor in the first place - the flag only turns on
    // precisely when the price was hand-set, which is the only case this
    // floor is meant to protect against.
    //
    // BUG FIX (business decision, confirmed with the client, 2026-09):
    // an ordinary a-la-carte appointment with a coupon discount applied
    // (appointment.coupon) gets the same floor too. This was originally left
    // out, but not because it was ever weighed and rejected as a special
    // case for coupons specifically - it was simply out of scope when the
    // floor was first added for packages/manual-overrides, an oversight of
    // narrow initial scope rather than a deliberate exclusion. The
    // underlying reasoning was never about HOW the price got low, only that
    // it did while the same real work was performed: the employee did the
    // exact same physical work regardless of what the appointment was priced
    // at, whether that's because of a package, a manual override, or a
    // customer coupon. A plain a-la-carte appointment with none of the three
    // (full catalog price, no discount lever pulled at all) still has no
    // reason to ever land near 0, so it's still excluded - the floor exists
    // to guarantee a fair minimum wherever the CHARGED price was
    // deliberately lowered by one of these three mechanisms, not to pad
    // every low-ticket service.
    const isFloorEligible = Boolean(appointment.packagePurchase) || appointment.manualBooking === true || Boolean(appointment.coupon);
    const rawAmount = roundMoney(employeeBaseValue * (appointment.employee.commissionRate / 100));
    const amount = isFloorEligible ? Math.max(rawAmount, runtimeSettingsCache.getCommissionPolicy().minimumSessionCommission) : rawAmount;

    if (amount > 0) {
      entries.push({
        earnerType: "employee",
        employee: appointment.employee._id,
        // reuse the appointment's own snapshot rather than re-resolving it - it's the
        // same employee, frozen at the same moment (booking/reassignment), no reason
        // to duplicate the lookup or risk it drifting from what the appointment shows.
        employeeSnapshot: appointment.employeeSnapshot,
        sourceType: "appointment",
        appointment: appointment._id,
        baseValue: employeeBaseValue,
        rate: appointment.employee.commissionRate,
        amount,
        status: "earned",
        earnedAt: new Date(),
      });
    }
  }

  // Partner commission: unaffected by the package pro-rating above - a
  // package-covered appointment can't also carry a coupon (mutually exclusive
  // by design, see appointment.model.js), so this stays on the plain
  // finalPrice/coupon path exactly as before.
  const partnerBaseValue = appointment.finalPrice || 0;
  if (partnerBaseValue > 0 && appointment.coupon?.partner) {
    const partner = appointment.coupon.partner;
    const rate = partner.commissionRateServices ?? 0;
    entries.push({
      earnerType: "partner",
      partner: partner._id || partner,
      sourceType: "appointment",
      appointment: appointment._id,
      baseValue: partnerBaseValue,
      rate,
      amount: applyCap(roundMoney(partnerBaseValue * (rate / 100)), partner.maxCommissionAmountServices),
      status: "earned",
      earnedAt: new Date(),
    });
  }

  for (const entry of entries) {
    await commissionRepo.createCommissionEntry(entry);
  }
  if (entries.length) {
    logInfo("Commission recorded for completed appointment", { appointmentId, count: entries.length });
  }
}

/**
 * Finds the package purchase item matching this appointment's specific
 * service+variant, and pro-rates its snapshotted a la carte unitPrice by how
 * much of the package's TRUE a la carte value the customer actually paid -
 * so every service in a package is discounted by the same overall rate the
 * customer actually got, rather than assuming a flat value per session
 * regardless of which service was performed.
 *
 * BUG FIX (see commit history): this used to divide by packagePurchase.originalPrice,
 * but originalPrice is the package's OWN selling price (Package.totalPrice - already
 * a discounted bundle price, e.g. 15750 where the true a la carte total/Package.basePrice
 * is 17500) - not the pre-discount reference. Dividing pricePaid by originalPrice only
 * ever captured a COUPON's incremental discount on top of the bundle price; on a package
 * sold with no coupon at all, the ratio came out to exactly 1.0 and every employee was
 * paid commission on the FULL undiscounted a la carte price, silently ignoring the
 * package's own bundle discount entirely. The fix: divide by the sum of every item's
 * own unitPrice x sessionsTotal - the genuine "if bought individually" reference value -
 * so the ratio correctly reflects the bundle discount AND any coupon discount together,
 * exactly matching what pricePaid actually represents.
 */
function getALaCarteTotal(items = []) {
  return items.reduce((sum, item) => sum + (item.unitPrice || 0) * (item.sessionsTotal || 0), 0);
}

// Returns null specifically when no matching item exists at all (a data
// mismatch between this appointment and the package it claims to be covered
// by, not a pricing question) - kept distinguishable from a legitimate
// computed value of exactly 0 (a matched item whose pro-rated share rounds
// to nothing, e.g. a fully-discounted/gifted package), since only the
// latter is eligible for recordAppointmentCommissions' minimum-floor
// guarantee below. A mismatched item isn't a "steep discount", it's a data
// problem this function has no business papering over with a guaranteed
// minimum payout.
function getPackageProRatedValue(appointment, packagePurchase) {
  const item = (packagePurchase.items || []).find(
    (i) =>
      i.service?.toString() === appointment.service?.toString() &&
      i.servicePackageId?.toString() === appointment.variant?.servicePackageId?.toString()
  );
  if (!item) return null;

  const aLaCarteTotal = getALaCarteTotal(packagePurchase.items);
  const discountRatio = aLaCarteTotal > 0 ? packagePurchase.pricePaid / aLaCarteTotal : 1;
  return roundMoney(item.unitPrice * discountRatio);
}

// what the customer kept: the order total without the goods sent back in a partial return
function keptOrderValue(order) {
  return roundMoney((order.totalPrice || 0) - (order.returnedAmount || 0));
}

/**
 * Called when a part of the order is returned. The commission shrinks to the goods the customer kept, also
 * when it was already earned - if it was paid out too, the difference comes off the next earnings.
 */
export async function recalculateOrderCommission(orderId) {
  const [entry, order] = await Promise.all([commissionRepo.findActiveCommissionByOrder(orderId), orderService.getOrderForCommission(orderId)]);
  if (!entry || !order) return;
  const baseValue = keptOrderValue(order);
  if (baseValue === entry.baseValue) return;
  const amount = applyCap(roundMoney(baseValue * (entry.rate / 100)), order.coupon?.partner?.maxCommissionAmountProducts);
  await commissionRepo.updateCommissionEntryById(entry._id, { baseValue, amount });
  logInfo("Commission recalculated after a partial return", { orderId, commissionEntryId: entry._id, from: entry.amount, to: amount });
}

/**
 * Called when an order is confirmed. Only a partner-referred order generates a
 * commission (employees aren't tied to orders in this system - there's no
 * fulfillment assignment concept for a self-service purchase). Recorded as
 * "pending", not "earned" - see processGracePeriodCommissions for how it resolves.
 */
export async function recordOrderCommission(orderId) {
  const order = await orderService.getOrderForCommission(orderId);
  if (!order || !order.coupon?.partner) return;

  const baseValue = keptOrderValue(order);
  if (baseValue <= 0) return;

  const partner = order.coupon.partner;
  const rate = partner.commissionRateProducts ?? 0;
  await commissionRepo.createCommissionEntry({
    earnerType: "partner",
    partner: partner._id || partner,
    sourceType: "order",
    order: order._id,
    baseValue,
    rate,
    amount: applyCap(roundMoney(baseValue * (rate / 100)), partner.maxCommissionAmountProducts),
    status: "pending",
  });

  logInfo("Pending commission recorded for confirmed order", { orderId, partnerId: partner._id || partner });
}

/**
 * Called when a package purchase is created. Only a partner-referred purchase
 * generates a commission - the coupon used could be an ordinary discount code
 * with no partner attached at all, which must NOT generate anything here (this
 * is exactly the `coupon.partner` check below - a plain coupon and a partner
 * referral coupon share the same model, so this is the one thing that tells
 * them apart).
 *
 * Goes straight to "earned", same as an appointment: a package purchase is
 * created by admin after payment has already been collected out-of-band, so
 * there's no equivalent "wait out the return window" concept the way an online
 * order has. It CAN still be cancelled afterward though (see
 * reversePackagePurchaseCommission), just less commonly and not on a timer.
 */
export async function recordPackagePurchaseCommission(packagePurchaseId) {
  // Same idempotency guard as recordAppointmentCommissions above, and for the
  // same underlying reason: package_purchase:created is emitted from
  // createPurchaseForUser with no atomic guard against the event firing twice
  // for the same purchase (e.g. a retried/duplicated event dispatch), so this
  // function has to protect itself rather than trust it's only ever called once
  // per purchase.
  const alreadyRecorded = await commissionRepo.countCommissionEntries({ sourceType: "package_purchase", packagePurchase: packagePurchaseId });
  if (alreadyRecorded > 0) {
    logInfo("Commission already recorded for this package purchase - skipping duplicate", { packagePurchaseId });
    return;
  }

  const purchase = await packagePurchaseService.getPurchaseForCommission(packagePurchaseId);
  if (!purchase || !purchase.coupon?.partner) return;

  const baseValue = purchase.pricePaid || 0;
  if (baseValue <= 0) return;

  const partner = purchase.coupon.partner;
  const rate = partner.commissionRateServices ?? 0;
  await commissionRepo.createCommissionEntry({
    earnerType: "partner",
    partner: partner._id || partner,
    sourceType: "package_purchase",
    packagePurchase: purchase._id,
    baseValue,
    rate,
    amount: applyCap(roundMoney(baseValue * (rate / 100)), partner.maxCommissionAmountServices),
    status: "earned",
    earnedAt: new Date(),
  });

  logInfo("Commission recorded for package purchase", { packagePurchaseId, partnerId: partner._id || partner });
}

/**
 * Called when a package purchase is cancelled. Unlike order/appointment
 * cancellation (handled by the grace-period cron or by never reaching "earned"
 * in the first place), a package-purchase commission is already "earned" the
 * moment it's created - so cancellation here means finding and reversing an
 * already-earned entry, not just skipping a pending one.
 */
export async function reversePackagePurchaseCommission(packagePurchaseId, reason = "Kupovina paketa je otkazana") {
  const entry = await commissionRepo.findEarnedCommissionByPackagePurchase(packagePurchaseId);
  if (!entry) return;

  await commissionRepo.updateCommissionEntryById(entry._id, { status: "reversed", reversedAt: new Date(), reversalReason: reason });
  logInfo("Commission reversed - package purchase cancelled", { packagePurchaseId, commissionEntryId: entry._id });
}

/**
 * Called when an order reaches "completed", by an admin or automatically once the
 * return window has passed. The sale is final, so its pending commission becomes
 * "earned" right away. processGracePeriodCommissions stays as the safety net. A late
 * return the salon still accepts takes it back (reverseOrderCommissionOnReturn).
 *
 * An entry the cron already reversed is restored as well: "completed" can't be reached from
 * returned/refunded, so a reversed entry here means the order was cancelled by mistake, reopened
 * and then really sold. The unique (order, earner) index rules out writing a new entry instead.
 */
export async function promoteOrderCommissionOnCompletion(orderId) {
  const entry = await commissionRepo.findUnearnedCommissionByOrder(orderId);
  if (!entry) return;

  await commissionRepo.updateCommissionEntryById(entry._id, { status: "earned", earnedAt: new Date(), reversedAt: null, reversalReason: null });
  logInfo("Commission promoted to earned - order marked completed before the grace period closed", {
    orderId,
    commissionEntryId: entry._id,
  });
}

/**
 * Called when a cancelled order is reopened: if the nightly sweep already reversed its commission,
 * the entry goes back to "pending" and is resolved by the normal rules again.
 */
export async function restoreOrderCommissionOnReopen(orderId) {
  const entry = await commissionRepo.findUnearnedCommissionByOrder(orderId);
  if (entry?.status !== "reversed") return;

  await commissionRepo.updateCommissionEntryById(entry._id, { status: "pending", reversedAt: null, reversalReason: null });
  logInfo("Commission back to pending - order reopened", { orderId, commissionEntryId: entry._id });
}

/**
 * Called when an order is returned/refunded, even after its commission was already earned (a late return
 * accepted by the admin). If it was also paid out, the earner's balance goes below zero and the next
 * earnings cover it - see payout-request.service.js getBalance.
 */
export async function reverseOrderCommissionOnReturn(orderId, status) {
  const entry = await commissionRepo.findActiveCommissionByOrder(orderId);
  if (!entry) return;

  await commissionRepo.updateCommissionEntryById(entry._id, {
    status: "reversed",
    reversedAt: new Date(),
    reversalReason: `Porudžbina je u statusu "${status}"`,
  });
  logInfo("Commission reversed - order returned", { orderId, commissionEntryId: entry._id, previousStatus: entry.status });
}

/**
 * Cron target (see jobs/commission-jobs.js). Every pending order-sourced entry
 * becomes "earned" (the order is completed), "reversed" (the order was
 * cancelled/returned/refunded) or stays pending until one of those happens.
 * Delivery alone never pays: a delivered order is first completed, by the admin or
 * after the return window by order.service.js completeDeliveredOrders.
 */
export async function processGracePeriodCommissions() {
  const pending = await commissionRepo.findOrderCommissionsToResolve();

  let earned = 0;
  let reversed = 0;
  let stillPending = 0;

  for (const entry of pending) {
    try {
      const order = entry.order;
      if (!order) {
        await commissionRepo.updateCommissionEntryById(entry._id, {
          status: "reversed",
          reversedAt: new Date(),
          reversalReason: "Porudžbina više ne postoji",
        });
        reversed += 1;
        continue;
      }

      if (ORDER_TERMINAL_NO_COMMISSION_STATUSES.includes(order.status)) {
        await commissionRepo.updateCommissionEntryById(entry._id, {
          status: "reversed",
          reversedAt: new Date(),
          reversalReason: `Porudžbina je u statusu "${order.status}"`,
        });
        reversed += 1;
        continue;
      }

      // normally done the moment the goods came back; this catches a listener that failed
      if (order.returnedAmount > 0) await recalculateOrderCommission(String(order._id));

      if (order.status === "completed") {
        await commissionRepo.updateCommissionEntryById(entry._id, { status: "earned", earnedAt: new Date() });
        earned += 1;
      } else {
        stillPending += 1;
      }
    } catch (error) {
      logError("Failed to resolve a pending commission entry", error, { commissionEntryId: entry._id });
    }
  }

  logInfo("Commission grace-period sweep complete", { total: pending.length, earned, reversed, stillPending });
  return { total: pending.length, earned, reversed, stillPending };
}

/**
 * Safety net for commissions that never got written. The event listeners (commission.listener.js) run in
 * the same process right after the status change commits and swallow their own errors, so a listener
 * failure, a DB hiccup or a restart between "commit" and "listener" leaves a completed appointment /
 * partner order / partner package purchase with no commission entry and nobody notices. This re-runs the
 * normal recording functions for recent sources that have NO entry yet. It is safe to repeat: every record*
 * function re-checks eligibility itself, and the unique (source, earner) indexes make a second insert a no-op.
 *
 * Deliberately skipped: cancelled/returned/refunded orders and cancelled package purchases (a late
 * entry for those would be money owed for a sale that was undone).
 *
 * Returns what it examined and how many entries it actually created.
 */
export async function recordMissingCommissions({ sinceDays = 60, appointments = true, orders = true, packages = true } = {}) {
  const since = new Date(Date.now() - sinceDays * 24 * 60 * 60 * 1000);
  const startedAt = new Date();
  const result = { appointmentsChecked: 0, ordersChecked: 0, packagesChecked: 0, created: 0 };

  const missingOf = async (sourceType, field, ids) => {
    const recorded = await commissionRepo.findRecordedSourceIds(sourceType, field, ids);
    return ids.filter((id) => !recorded.has(String(id)));
  };

  if (appointments) {
    const ids = await appointmentService.listCompletedAppointmentIdsSince(since);
    const missing = await missingOf("appointment", "appointment", ids);
    for (const id of missing) {
      try {
        await recordAppointmentCommissions(String(id));
        result.appointmentsChecked += 1;
      } catch (error) {
        logError("Missing-commission sweep: appointment failed", error, { appointmentId: id });
      }
    }
  }

  if (orders) {
    const rows = await orderService.listPartnerOrderIdsSince(since, { excludeStatuses: ORDER_TERMINAL_NO_COMMISSION_STATUSES });
    const missing = await missingOf("order", "order", rows.map((r) => r.id));
    const statusById = new Map(rows.map((r) => [String(r.id), r.status]));
    for (const id of missing) {
      try {
        await recordOrderCommission(String(id));
        // an already completed order has no later "completed" event coming, so promote right away
        if (statusById.get(String(id)) === "completed") await promoteOrderCommissionOnCompletion(String(id));
        result.ordersChecked += 1;
      } catch (error) {
        logError("Missing-commission sweep: order failed", error, { orderId: id });
      }
    }
  }

  if (packages) {
    const ids = await packagePurchaseService.listCouponPurchaseIdsSince(since);
    const missing = await missingOf("package_purchase", "packagePurchase", ids);
    for (const id of missing) {
      try {
        await recordPackagePurchaseCommission(String(id));
        result.packagesChecked += 1;
      } catch (error) {
        logError("Missing-commission sweep: package purchase failed", error, { packagePurchaseId: id });
      }
    }
  }

  result.created = await commissionRepo.countCommissionEntries({ createdSince: startedAt });
  logInfo("Missing-commission sweep complete", result);
  return result;
}

// Caps a computed commission amount at the earner's configured ceiling for
// that source (services/packages vs products), if one is set. Applied AFTER
// the rate is computed, never folded into the rate itself, so the stored
// `rate` on the entry always reflects the partner's actual configured rate -
// the cap is a separate, visible reason an amount was reduced (see
// commission-entry.model.js's amount/rate fields).
function applyCap(amount, maxCap) {
  if (maxCap == null) return amount;
  return Math.min(amount, maxCap);
}

/**
 * Total earned (not paid, not reversed) for one earner - used by
 * payout-request.service.js's balance calculation, so that service doesn't need
 * to reach into commission-entry.repository.js directly.
 */
export async function getEarnedTotal({ employee = null, partner = null }) {
  return commissionRepo.sumEarnedAmount({ employee, partner });
}

export async function getEarnedByMonth({ employee = null, partner = null }) {
  if (!employee && !partner) validationError("earner");
  return commissionRepo.sumEarnedByMonth({ employee, partner });
}

export async function countCommissionsForEarner({ employee = null, partner = null }) {
  if (!employee && !partner) validationError("earner");
  return commissionRepo.countCommissionEntries({ employee, partner });
}

/**
 * A partner's earned commission and the sales behind it: the last `months` months (oldest first,
 * empty months = 0) and all-time totals.
 */
export async function getPartnerEarnings(partnerId, { months = 12, now = new Date() } = {}) {
  const earned = await getEarnedByMonth({ partner: partnerId });
  const byMonth = new Map(earned.map((r) => [r.month, r]));
  const rows = lastMonths(months, now).map(({ key, label }) => ({
    key,
    label,
    count: byMonth.get(key)?.count || 0,
    base: roundMoney(byMonth.get(key)?.base || 0),
    commission: roundMoney(byMonth.get(key)?.sum || 0),
  }));
  const total = (list, field) => roundMoney(list.reduce((a, r) => a + r[field], 0));

  return {
    months: rows,
    period: { base: total(rows, "base"), commission: total(rows, "commission") },
    allTime: { base: total(earned, "base"), commission: total(earned, "sum") },
  };
}

export async function getEarnerBreakdown({ employee = null, partner = null }, { from = null } = {}) {
  if (!employee && !partner) validationError("earner");
  return commissionRepo.sumByStatusAndSource({ employee, partner }, { from });
}

/**
 * Paginated commission history for one earner - used by the partner admin
 * detail page and the partner's own dashboard, so neither has to import
 * commission-entry.repository.js directly.
 */
export async function listCommissionsForEarner({ employee = null, partner = null, status = null, sourceType = null, limit = 10, page = 1, sort = undefined } = {}) {
  return commissionRepo.findCommissionEntries({ filters: { employee, partner, status, sourceType }, limit, page, ...(sort ? { sort } : {}) });
}

export default {
  recordAppointmentCommissions,
  recordOrderCommission,
  recordPackagePurchaseCommission,
  reversePackagePurchaseCommission,
  promoteOrderCommissionOnCompletion,
  restoreOrderCommissionOnReopen,
  reverseOrderCommissionOnReturn,
  recalculateOrderCommission,
  processGracePeriodCommissions,
  recordMissingCommissions,
  getEarnedTotal,
  getEarnedByMonth,
  countCommissionsForEarner,
  getPartnerEarnings,
  getEarnerBreakdown,
  listCommissionsForEarner,
};