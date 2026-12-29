import mongoose from "mongoose";
import eventEmitter from "../events/event.emitter.js";
import orderRepo from "../repositories/order.repository.js";
import tempOrderService from "./temporary-order.service.js";
import productService from "./product.service.js";
import couponService from "./coupon.service.js";
import userService from "./user.service.js";
import paymentService from "./payment.service.js";
import { getShopPolicy } from "../config/runtime-settings.cache.js";
import { generateRandomToken } from "../utils/crypto.util.js";
import { mapOrder, mapOrdersForAdminList } from "../mappers/order.mapper.js";
import { getAllowedStatuses, canUserCancelOrder, canEditContactInfo } from "../models/order-status-transitions.js";
import { buildPhoneRecord } from "../utils/phone.util.js";
import { buildAddressRecord } from "../utils/address.util.js";
import { resolveManualOrderPrices } from "../utils/manual-order-pricing.util.js";
import { validationError, notFound, forbidden, badRequest, conflict } from "../utils/error.util.js";
import { logInfo, logError } from "../utils/logger.util.js";
import { roundMoney } from "../utils/money.util.js";

function canAccessOrder(order, requesterId, requesterRole) {
  if (requesterRole === "admin") return true;
  const userId = order.user?._id?.toString() || order.user?.toString();
  return userId === String(requesterId);
}

// ==================== CONFIRM (temp order -> real order) ====================

/**
 * Turns a verified TemporaryOrder into a real Order. Stock was already reserved at
 * checkout time (see temporary-order.service.js) - this does NOT touch stock again.
 * The coupon, if any, IS redeemed here (not at checkout) - see the note on
 * temporary-order.service.js for why redemption is deliberately deferred to this point.
 * Deleting the temp order acts as the idempotency guard: if two confirm requests race
 * (e.g. a double-clicked email link, or a customer confirming right as an admin does
 * it manually), the second delete finds nothing, throws, and the transaction aborts -
 * only one Order is ever created. Shared by both confirmOrder (customer, token-gated)
 * and confirmOrderByAdmin (admin, ID-gated) below.
 */
async function createOrderFromTemporaryOrder(tempOrder) {
  const session = await mongoose.startSession();
  let created;
  const cancelToken = generateRandomToken(24);

  try {
    await session.withTransaction(async () => {
      created = await orderRepo.createOrder(
        {
          user: tempOrder.user,
          contactSnapshot: tempOrder.contactSnapshot,
          phone: tempOrder.phone,
          address: tempOrder.address,
          items: tempOrder.items,
          subtotal: tempOrder.subtotal,
          shipping: tempOrder.shipping,
          requiresShippingQuote: tempOrder.requiresShippingQuote || false,
          coupon: tempOrder.coupon,
          discountApplied: tempOrder.discountApplied || 0,
          note: tempOrder.note,
          status: "pending",
          cancelToken,
        },
        { session }
      );

      if (tempOrder.coupon) {
        await couponService.redeemCoupon(
          tempOrder.coupon,
          { userId: tempOrder.user, orderId: created._id, discountAmount: tempOrder.discountApplied || 0 },
          { session }
        );
      }

      await tempOrderService.deleteTemporaryOrder(tempOrder.temporaryOrderId, { session });
    });
  } catch (error) {
    logError("Order confirmation transaction failed", error, { temporaryOrderId: tempOrder.temporaryOrderId });
    throw error;
  } finally {
    await session.endSession();
  }

  logInfo("Order confirmed", { orderId: created._id, userId: String(tempOrder.user) });

  eventEmitter.emit("order:confirmed", {
    orderId: created._id.toString(),
    email: tempOrder.contactSnapshot.email,
    firstName: tempOrder.contactSnapshot.firstName,
  });

  return created;
}

// ==================== MANUAL ORDER (admin-created, no checkout at all) ====================

export const MAX_MANUAL_ORDER_ITEMS = 20; // also the form's row limit - qs only parses arrays up to index 20

/**
 * Creates a real Order directly, bypassing checkout/TemporaryOrder/confirmation
 * entirely - for phone orders, gifts, and specifically "cena na upit" products
 * (product.model.js's priceOnRequest: no automatic price exists to check out
 * with in the first place, so the sale has to happen this way). Mirrors
 * createOrderFromTemporaryOrder's shape (same session/transaction/cancelToken
 * pattern) since the result needs to look and behave like any other Order from
 * here on - same status transitions, same commission/payout eligibility once
 * completed - even though it never passed through a TemporaryOrder.
 *
 * `existingUserId` XOR `contact` - manual-order.controller.js's
 * admin-manual-order.js toggles which half of the form is visible/required
 * client-side; contactSnapshot is built from whichever one was actually used
 * (an existing user's own profile, or the freshly-typed contact fields).
 */
export async function createManualOrder(input, { actorId, actorRole } = {}) {
  const { items = [], existingUserId = null, contact = {}, phone, address, shipping = 0, note = "", finalTotal = null } = input;

  if (!items.length) validationError("items");
  if (items.length > MAX_MANUAL_ORDER_ITEMS) badRequest(`Porudžbina može imati najviše ${MAX_MANUAL_ORDER_ITEMS} stavki`);
  for (const item of items) {
    if (!item.productId) validationError("productId");
    if (!item.variantId) validationError("variantId");
    if (!item.quantity || item.quantity < 1) validationError("quantity");
    if (item.priceOverride != null && !(item.priceOverride >= 0)) validationError("priceOverride");
  }
  if (finalTotal != null && !(finalTotal >= 0)) validationError("finalTotal");
  if (!phone) validationError("phone");
  if (!address?.city || !address?.street || !address?.number || !address?.postalCode) validationError("address");

  let buyerId = null;
  let contactSnapshot;

  if (existingUserId) {
    const existing = await userService.findUserById(existingUserId);
    if (!existing) notFound("Korisnik");
    buyerId = existing._id;
    contactSnapshot = { firstName: existing.firstName, lastName: existing.lastName || "", email: existing.email };
  } else {
    if (!contact.email) validationError("email");
    if (!contact.firstName) validationError("firstName");
    // same "reuse if this email already has an account" lookup checkout itself
    // does (temporary-order.service.js) - an admin typing a returning
    // customer's email by hand shouldn't spawn a second duplicate account for them
    const existingByEmail = await userService.findUserByEmail(contact.email);
    if (existingByEmail) buyerId = existingByEmail._id;
    contactSnapshot = { firstName: contact.firstName, lastName: contact.lastName || "", email: contact.email };
  }

  const session = await mongoose.startSession();
  let created;
  const cancelToken = generateRandomToken(24);

  try {
    await session.withTransaction(async () => {
      // decided per attempt, never written back to buyerId: when the driver retries this callback
      // after a write conflict, the guest created in the aborted attempt no longer exists
      let orderUserId = buyerId;
      if (!orderUserId) {
        const guestUser = await userService.createGuestUser(
          { firstName: contactSnapshot.firstName, lastName: contactSnapshot.lastName, email: contactSnapshot.email, phone },
          { session }
        );
        orderUserId = guestUser._id;
      }

      // Stock is taken line by line inside the one transaction: if any line is short
      // on stock the whole order rolls back, nothing is half-reserved.
      const resolved = [];
      for (const item of items) {
        const product = await productService.decreaseVariationStock(item.productId, item.variantId, item.quantity, { session });
        const variation = product.variations.id(item.variantId);

        // a priceOnRequest product's own `price` is an internal reference value
        // never shown to the public (see product.model.js) - silently falling
        // back to it here would create a real order at a price nobody actually
        // agreed to, so a missing price is a hard error. A final total for the
        // whole order counts as "a price was agreed" (the reference value is then
        // only used to split that total between the lines, never charged as-is).
        if (product.priceOnRequest && item.priceOverride == null && finalTotal == null) {
          badRequest(`"${product.name}" je označen kao "cena na upit" - cena mora biti ručno uneta`);
        }

        resolved.push({ product, variation, item });
      }

      // catalog price -> per-line price -> final total, each overriding the one before
      // (see manual-order-pricing.util.js for why the lines are rescaled to the total)
      const pricing = resolveManualOrderPrices(
        resolved.map(({ variation, item }) => ({ quantity: item.quantity, catalogPrice: variation.price, priceOverride: item.priceOverride ?? null })),
        finalTotal
      );

      created = await orderRepo.createOrder(
        {
          user: orderUserId,
          contactSnapshot,
          phone: buildPhoneRecord(phone),
          address: buildAddressRecord(address),
          items: resolved.map(({ product, variation, item }, i) => ({
            product: product._id,
            variant: variation._id,
            title: product.name,
            variantLabel: variation.label,
            sku: variation.sku || product.sku,
            // `price` is the plain per-UNIT price, same meaning as in a normal checkout
            // (temporary-order.service.js) - order.mapper.js shows `price * quantity` per
            // line for every order regardless of how it was created. It used to hold the
            // line total here, which made a manual order with quantity > 1 show the
            // quantity applied twice (e.g. "6000 x 3 = 18000").
            price: pricing.unitPrices[i],
            quantity: item.quantity,
            image: product.image || null,
          })),
          subtotal: pricing.subtotal,
          shipping,
          note,
          status: "pending",
          cancelToken,
        },
        { session }
      );
    });
  } catch (error) {
    logError("Manual order creation transaction failed", error, { actorId, actorRole });
    throw error;
  } finally {
    await session.endSession();
  }

  logInfo("Manual order created", { orderId: created._id, actorId, actorRole, itemCount: items.length, finalTotalApplied: finalTotal != null });

  // same event a normal checkout confirmation fires - the customer gets the
  // usual "order received" email + PDF (email.listener.js), and admin gets the
  // usual new-order notification, even though this order skipped checkout entirely
  eventEmitter.emit("order:confirmed", {
    orderId: created._id.toString(),
    email: contactSnapshot.email,
    firstName: contactSnapshot.firstName,
  });

  // populated, not the raw `created` doc straight from .create() - same reasoning
  // confirmOrderByAdmin's own populated fetch has: the admin detail mapper expects
  // order.user to be a populated document (firstName/email/...), not a bare
  // ObjectId reference.
  const populated = await orderRepo.findOrderById(created._id);
  return mapOrder(populated, "admin", "detail");
}

export async function confirmOrder(orderId, token, { ignoreExpiration = false } = {}) {
  const tempOrder = await tempOrderService.verifyToken(orderId, token, { ignoreExpiration });
  // Freight-class items (see product.model.js's shippingClass) have no automatic
  // shipping price - an admin has to set the real cost first (see
  // updateTemporaryOrderShipping below). Blocking self-confirm here, rather than
  // letting the customer lock in a `shipping: 0` order, is deliberate: the alternative
  // is a real Order with the wrong total that someone then has to notice and fix after
  // the fact. confirmOrderByAdmin is NOT blocked by this - an admin who has already
  // set the real shipping amount confirms normally through that path.
  if (tempOrder.requiresShippingQuote) {
    badRequest("Za ovu porudžbinu je potrebna procena troškova dostave. Kontaktiraćemo vas uskoro sa cenom dostave.");
  }
  const created = await createOrderFromTemporaryOrder(tempOrder);

  const populated = await orderRepo.findOrderById(created._id);
  return mapOrder(populated, "user", "detail");
}

/**
 * Admin-triggered confirmation - for the "customer missed the email / token expired,
 * but reached out and still wants the order" case. Deliberately does NOT require the
 * token: an admin looking at a temporary order in the admin panel has no practical way
 * to know the emailed token value, and shouldn't need it - admin access to the route
 * itself is the authorization here, same as every other admin action in this app.
 * Only works while the record still exists, i.e. within the retention window (see
 * shop.config.js's TEMP_ORDER_RETENTION_HOURS and the cleanup job) - once that passes
 * and stock has been released back, there's nothing left to confirm.
 */
export async function confirmOrderByAdmin(orderId, adminId) {
  const rawTempOrder = await tempOrderService.getTemporaryOrderRawById(orderId);
  // Same rule as confirmOrder above, no admin bypass - a placeholder shipping value
  // shouldn't get locked into a real Order just because the admin path skips the
  // customer-facing token check. Set the real amount first via
  // updateTemporaryOrderShipping, then confirm.
  if (rawTempOrder.requiresShippingQuote) {
    badRequest("Za ovu porudžbinu je potrebno prvo uneti cenu dostave.");
  }
  const tempOrder = { ...rawTempOrder, temporaryOrderId: rawTempOrder._id.toString() };
  const created = await createOrderFromTemporaryOrder(tempOrder);

  logInfo("Order confirmed by admin", { orderId: created._id, adminId });

  const populated = await orderRepo.findOrderById(created._id);
  return mapOrder(populated, "admin", "detail");
}

// ==================== READ ====================

export async function findOrders({ search = "", limit = 20, page = 1, requesterId = null, role = "user", filters = {}, sort = undefined } = {}) {
  const scopedFilters = { ...filters };
  if (role === "user") scopedFilters.user = requesterId;

  const result = await orderRepo.findOrders({ search, limit, page, filters: scopedFilters, ...(sort ? { sort } : {}) });

  return {
    data: role === "admin" ? mapOrdersForAdminList(result.data) : result.data.map((o) => mapOrder(o, role, "short")),
    total: result.total,
    page: result.page,
    limit: result.limit,
    totalPages: result.totalPages,
  };
}

export async function getOrderById(orderId, requesterId, role) {
  if (!orderId) validationError("orderId");
  const order = await orderRepo.findOrderById(orderId);
  if (!order) notFound("Porudžbina");
  if (!canAccessOrder(order, requesterId, role)) forbidden("Nemate pristup ovoj porudžbini");
  return mapOrder(order, role, "detail");
}

/**
 * Raw (unmapped) order data for commission.service.js's internal use only -
 * needs totalPrice and the coupon's partner, neither of which any mapped shape
 * exposes in the right form. Narrowly scoped on purpose, same reasoning as
 * appointment.service.js's getAppointmentForCommission.
 */
export async function listPartnerOrderIdsSince(since, options) {
  return orderRepo.findPartnerOrderIdsSince(since, options);
}

export async function getOrderForCommission(orderId) {
  return orderRepo.findOrderById(orderId, { populateFields: [{ path: "coupon", populate: "partner" }] });
}

export async function getOrderByCancelToken(token) {
  if (!token) validationError("token");
  const order = await orderRepo.findOrderByCancelToken(token);
  if (!order) notFound("Porudžbina");
  return mapOrder(order, "user", "detail");
}

// ==================== STATUS TRANSITIONS ====================

const STATUS_TIMESTAMP_FIELD = {
  processing: "processingAt",
  shipped: "shippedAt",
  delivered: "deliveredAt",
  completed: "completedAt",
  cancelled: "cancelledAt",
  returned: "returnedAt",
  refunded: "refundedAt",
};

// `moveMoney(session)` runs in the same transaction, after the status is written (payment, refund).
// `automatic` marks a change nobody made by hand, so customers and Telegram are not notified about it.
async function transitionStatus(orderId, nextStatus, actorId, actorRole, extra = {}, { moveMoney = null, automatic = false } = {}) {
  const order = await orderRepo.findOrderById(orderId);
  if (!order) notFound("Porudžbina");
  if (!canAccessOrder(order, actorId, actorRole)) forbidden("Nemate pristup ovoj porudžbini");

  const allowed = getAllowedStatuses(order.status, actorRole);
  if (!allowed.includes(nextStatus)) {
    badRequest(`Prelaz iz statusa "${order.status}" u "${nextStatus}" nije dozvoljen`);
  }

  const timestampField = STATUS_TIMESTAMP_FIELD[nextStatus];
  /** @type {Record<string, any>} */
  const updateData = { status: nextStatus, ...(timestampField ? { [timestampField]: new Date() } : {}), ...extra };
  // An order older than payment tracking: a finished one counts as paid and keeps that as a real entry,
  // an unfinished one starts from zero. Automatic completion leaves the old assumption in place.
  const untracked = order.paidAmount === undefined || order.paidAmount === null;
  const wasCollected = untracked && order.status === "completed";
  if (untracked && !wasCollected && !automatic) updateData.paidAmount = 0;

  // BUG FIX: stock restoration and the order's own status update used to be two
  // separate, non-transactional writes (restoreVariationStock was called with no
  // session at all) - a failure partway through a multi-item order's stock
  // restoration, or between finishing that loop and updateOrderById itself, could
  // leave stock restored for some items but not others, or restored with the
  // order still showing its old status. Same reasoning as
  // package-purchase.service.js's createPurchaseForUser transaction fix - both
  // writes now succeed or fail together.
  //
  // SECOND BUG FIX: reopening a cancelled order (cancelled -> pending, the only
  // transition ORDER_STATUSES's TRANSITIONS table allows into "pending" - see
  // order-status-transitions.js) used to fall through with no stock effect at
  // all. Since cancelling ALWAYS restores stock unconditionally based only on
  // the target status, reopening without re-claiming that stock meant a second,
  // later cancellation of the same (reopened) order would restore stock a SECOND
  // time for the same original decrement - phantom inventory that was never
  // actually returned. Reopening now re-decrements stock the same way the
  // original checkout did; if it's no longer available (something else already
  // sold it in the meantime), the whole reopen aborts rather than leaving a
  // "pending" order with insufficient stock behind it - the correct failure mode,
  // same as appointment.service.js's reopenAppointment.
  const session = await mongoose.startSession();
  let updated;
  try {
    await session.withTransaction(async () => {
      // Claim the transition FIRST, conditionally on the status this decision was based on. Two
      // simultaneous requests (double click, two admin tabs) used to both pass the check above and
      // both run the side effects below - a double "cancel" restored the stock and released the
      // coupon twice. Now only one can win; the other gets a conflict and its writes roll back.
      if (wasCollected) await paymentService.startTracking("order", orderId, { session });
      updated = await orderRepo.updateOrderById(orderId, updateData, { session, expectedStatus: order.status });
      if (!updated) conflict("Porudžbina je u međuvremenu izmenjena - osvežite stranicu i pokušajte ponovo");

      if (nextStatus === "cancelled" || nextStatus === "returned") {
        for (const item of order.items) {
          // what came back in an earlier partial return was already dealt with then
          const quantity = item.quantity - (item.returnedQuantity || 0);
          if (quantity > 0) await productService.restoreVariationStock(item.product, item.variant, quantity, { session });
        }
      } else if (nextStatus === "pending" && order.status === "cancelled") {
        for (const item of order.items) {
          await productService.decreaseVariationStock(item.product, item.variant, item.quantity, { session });
        }
      }

      // Coupon: a cancelled order never happened - the customer gets the coupon use back so they can
      // order again; reopening spends it again. "returned" keeps the use (the goods were bought and used).
      const couponId = order.coupon?._id ?? order.coupon;
      if (couponId && nextStatus === "cancelled") {
        await couponService.releaseCoupon(couponId, { orderId }, { session });
      } else if (couponId && nextStatus === "pending" && order.status === "cancelled") {
        await couponService.reclaimCoupon(
          couponId,
          { userId: order.user?._id ?? order.user, orderId, discountAmount: order.discountApplied || 0 },
          { session }
        );
      }

      if (moveMoney) await moveMoney(session);
    });
  } finally {
    await session.endSession();
  }

  logInfo("Order status changed", { orderId, from: order.status, to: nextStatus, actorId, actorRole });

  eventEmitter.emit("order:status_changed", { orderId, status: nextStatus, previousStatus: order.status, automatic });

  const populated = await orderRepo.findOrderById(orderId);
  return mapOrder(populated, actorRole, "detail");
}

export async function markProcessing(orderId, actorId) {
  return transitionStatus(orderId, "processing", actorId, "admin");
}

export async function markShipped(orderId, actorId) {
  return transitionStatus(orderId, "shipped", actorId, "admin");
}

export async function markDelivered(orderId, actorId) {
  return transitionStatus(orderId, "delivered", actorId, "admin");
}

/** `paymentMethod` records whatever is still owed as paid now; without it the order stays "to be collected". */
export async function markCompleted(orderId, actorId, { paymentMethod } = {}) {
  const method = paymentService.resolveMethod(paymentMethod);
  const moveMoney = method ? (session) => paymentService.settleRemaining("order", orderId, { method, recordedBy: actorId }, { session }) : null;
  return transitionStatus(orderId, "completed", actorId, "admin", {}, { moveMoney });
}

/**
 * Cron target: a delivered order whose return window (settings: orderCommissionGraceDays) has passed is a
 * finished sale. It is dated to the day the window closed, not to the night the job got to it. Payment is
 * never invented here - an order nobody marked as paid shows up as money still to be collected.
 */
export async function completeDeliveredOrders({ now = new Date(), limit = 100 } = {}) {
  const windowMs = getShopPolicy().orderCommissionGraceDays * 24 * 60 * 60 * 1000;
  const due = await orderRepo.findDeliveredBefore(new Date(now.getTime() - windowMs), { limit });
  const result = { total: due.length, completed: 0, failed: 0 };
  for (const order of due) {
    try {
      const completedAt = new Date(new Date(order.deliveredAt).getTime() + windowMs);
      await transitionStatus(String(order._id), "completed", null, "admin", { completedAt }, { automatic: true });
      result.completed += 1;
    } catch (error) {
      result.failed += 1;
      logError("Automatic order completion failed", error, { orderId: order._id });
    }
  }
  return result;
}

const PARTIAL_RETURN_STATUSES = ["delivered", "completed"];

/**
 * Part of an order comes back. `items` are positions in the order: [{ index, quantity }]. The returned value
 * carries its share of the order discount; shipping is not returned. Once everything is back, the order
 * becomes "returned". `restock: false` is for goods that cannot be sold again.
 */
export async function returnOrderItems(orderId, { items = [], reason = "", restock = true, refundAmount = 0, refundMethod = null } = {}, actorId) {
  const wanted = new Map();
  for (const { index, quantity } of items) {
    const count = Number(quantity);
    if (!count) continue;
    if (!Number.isInteger(count) || count < 0) badRequest("Količina za vraćanje mora biti ceo broj");
    wanted.set(Number(index), (wanted.get(Number(index)) || 0) + count);
  }
  if (wanted.size === 0) badRequest("Izaberite bar jedan proizvod koji se vraća");
  const refund = roundMoney(refundAmount);
  if (refund < 0) badRequest("Iznos povraćaja ne može biti negativan");
  const method = refund > 0 ? paymentService.resolveMethod(refundMethod) : null;
  if (refund > 0 && !method) badRequest("Izaberite način povraćaja novca");

  const session = await mongoose.startSession();
  let outcome;
  try {
    await session.withTransaction(async () => {
      const order = await orderRepo.findOrderById(orderId, { populateFields: [], session });
      if (!order) notFound("Porudžbina");
      if (!PARTIAL_RETURN_STATUSES.includes(order.status)) badRequest("Proizvodi mogu da se vrate tek kada je porudžbina dostavljena");
      if ([...wanted.keys()].some((index) => !order.items[index])) badRequest("Izabrana stavka ne postoji u porudžbini");
      await paymentService.startTracking("order", orderId, { session });

      let gross = 0;
      const returnedItems = order.items.map((item, index) => {
        const count = wanted.get(index) || 0;
        const left = item.quantity - (item.returnedQuantity || 0);
        if (count > left) badRequest(`"${item.title}": može da se vrati najviše ${left} kom.`);
        gross += item.price * count;
        return { ...item, returnedQuantity: (item.returnedQuantity || 0) + count };
      });
      const everything = returnedItems.every((item) => item.returnedQuantity >= item.quantity);
      const paidShare = order.subtotal > 0 ? Math.max(0, order.subtotal - (order.discountApplied || 0)) / order.subtotal : 0;
      const value = roundMoney(gross * paidShare);

      const updated = await orderRepo.updateOrderById(
        orderId,
        {
          items: returnedItems,
          returnedAmount: Math.min(order.totalPrice || 0, roundMoney((order.returnedAmount || 0) + value)),
          ...(reason ? { returnReason: reason } : {}),
          ...(everything ? { status: "returned", returnedAt: new Date() } : {}),
        },
        { session, expectedStatus: order.status }
      );
      if (!updated) conflict("Porudžbina je u međuvremenu izmenjena - osvežite stranicu i pokušajte ponovo");

      if (restock) {
        for (const [index, quantity] of wanted) {
          await productService.restoreVariationStock(order.items[index].product, order.items[index].variant, quantity, { session });
        }
      }
      if (refund > 0) {
        await paymentService.addMovement(
          { kind: "refund", sourceType: "order", sourceId: orderId, amount: refund, method, note: "Vraćeni proizvodi", recordedBy: actorId },
          { session }
        );
      }
      outcome = { everything, value, previousStatus: order.status };
    });
  } finally {
    await session.endSession();
  }

  logInfo("Order items returned", { orderId, value: outcome.value, refund, everything: outcome.everything, actorId });
  if (outcome.everything) {
    eventEmitter.emit("order:status_changed", { orderId, status: "returned", previousStatus: outcome.previousStatus, automatic: false });
  } else {
    eventEmitter.emit("order:items_returned", { orderId });
  }
  const populated = await orderRepo.findOrderById(orderId);
  return mapOrder(populated, "admin", "detail");
}

export async function markReturned(orderId, reason, actorId) {
  return transitionStatus(orderId, "returned", actorId, "admin", { returnReason: reason || "" });
}

/** The customer got their money back: whatever was recorded as paid is recorded as refunded. */
export async function markRefunded(orderId, actorId, { paymentMethod } = {}) {
  const method = paymentService.resolveMethod(paymentMethod) || "cash";
  return transitionStatus(orderId, "refunded", actorId, "admin", {}, {
    moveMoney: (session) => paymentService.refundRemaining("order", orderId, { method, recordedBy: actorId, note: "Povraćaj porudžbine" }, { session }),
  });
}

export async function cancelOrder(orderId, reason, actorId, actorRole) {
  if (actorRole === "user") {
    const order = await orderRepo.findOrderById(orderId);
    if (!order) notFound("Porudžbina");
    if (!canUserCancelOrder(order.status)) {
      badRequest("Porudžbina se više ne može otkazati - obrada je već započeta");
    }
  }

  return transitionStatus(orderId, "cancelled", actorId, actorRole, {
    cancelledBy: actorRole === "admin" ? "admin" : "user",
    cancelledAt: new Date(),
    cancellationReason: reason || "",
  });
}

export async function reopenOrder(orderId, actorId) {
  return transitionStatus(orderId, "pending", actorId, "admin");
}

export async function updateOrderContactInfo(orderId, { phone, address } = {}) {
  if (!orderId) validationError("orderId");
  const order = await orderRepo.findOrderById(orderId);
  if (!order) notFound("Porudžbina");

  if (!canEditContactInfo(order.status)) {
    badRequest(`Kontakt informacije se ne mogu menjati u statusu: ${order.status}`);
  }

  const updateData = {};
  if (phone) updateData.phone = buildPhoneRecord(phone);
  if (address) {
    if (!address.city || !address.street || !address.number || !address.postalCode) validationError("address");
    updateData.address = buildAddressRecord(address);
  }
  if (Object.keys(updateData).length === 0) validationError("data");

  const updated = await orderRepo.updateOrderById(orderId, updateData);
  logInfo("Order contact info updated", { orderId });
  return mapOrder(updated, "admin", "detail");
}

export default {
  confirmOrder,
  confirmOrderByAdmin,
  createManualOrder,
  findOrders,
  getOrderById,
  getOrderForCommission,
  listPartnerOrderIdsSince,
  getOrderByCancelToken,
  markProcessing,
  markShipped,
  markDelivered,
  markCompleted,
  completeDeliveredOrders,
  returnOrderItems,
  markReturned,
  markRefunded,
  cancelOrder,
  reopenOrder,
  updateOrderContactInfo,
};