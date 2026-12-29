import appointmentThanksService from "../../services/appointment-thanks.service.js";
import eventEmitter from "../event.emitter.js";
import * as emailService from "../../services/email.service.js";
import * as appointmentService from "../../services/appointment.service.js";
import * as employeeService from "../../services/employee.service.js";
import * as packagePurchaseService from "../../services/package-purchase.service.js";
import * as orderService from "../../services/order.service.js";
import couponService from "../../services/coupon.service.js";
import voucherService from "../../services/voucher.service.js";
import { translateStatus as translatePayoutStatus } from "../../mappers/payout-request.mapper.js";
import { logError } from "../../utils/logger.util.js";

/**
 * This module's only job is registering `eventEmitter.on(...)` handlers - importing it
 * once (see server.js) is enough, nothing needs to be called. Split out from
 * event.emitter.js itself so the emitter stays a dumb, dependency-free singleton that
 * every service can import without pulling in email/appointment/etc. services
 * transitively.
 *
 * Every handler is wrapped in `safe()`: by the time any of these events fire, the
 * action they're reacting to (booking, registration, password reset...) has already
 * succeeded and already returned a response to the user. A failed notification email
 * must never surface as a 500 to someone who successfully booked an appointment - it
 * gets logged instead.
 */
function safe(eventName, handler) {
  return async (payload) => {
    try {
      await handler(payload);
    } catch (error) {
      logError(`[email listener] Failed handling "${eventName}"`, error, { payload });
    }
  };
}

// ==================== ACCOUNT ====================

eventEmitter.on(
  "user:registered",
  safe("user:registered", async ({ email, firstName, confirmToken }) => {
    // Idempotent - creates the shared welcome coupon on the very first
    // registration ever and does nothing on every one after that (see
    // coupon.service.js's ensureWelcomeCoupon). Runs before either branch
    // below so the coupon code is guaranteed to exist by the time either
    // email template tries to render it.
    await couponService.ensureWelcomeCoupon();

    if (confirmToken) {
      await emailService.sendAccountConfirmationEmail({ email, firstName }, confirmToken);
    } else {
      // Google sign-ins emit this too but with no confirmToken - their email is
      // already verified by Google, so there's nothing to confirm. That used to
      // mean nothing was sent at all; now they get a dedicated welcome email
      // with the same welcome coupon the password-registration path gets.
      await emailService.sendWelcomeEmail({ email, firstName });
    }
  })
);

eventEmitter.on(
  "user:confirmation_resent",
  safe("user:confirmation_resent", async ({ email, firstName, confirmToken }) => {
    await emailService.sendAccountConfirmationEmail({ email, firstName }, confirmToken);
  })
);

eventEmitter.on(
  "user:password_reset_requested",
  safe("user:password_reset_requested", async ({ email, firstName, resetToken, isPasswordSetup }) => {
    await emailService.sendPasswordResetEmail({ email, firstName }, resetToken, { isPasswordSetup });
  })
);

eventEmitter.on(
  "user:password_changed",
  safe("user:password_changed", async ({ email, firstName, wasPasswordSetup }) => {
    await emailService.sendPasswordChangedEmail({ email, firstName }, { wasPasswordSetup });
  })
);

eventEmitter.on(
  "user:deactivated",
  safe("user:deactivated", async ({ email, firstName }) => {
    await emailService.sendAccountDeactivatedEmail({ email, firstName });
  })
);

// user:confirmed fires when the confirmation link is actually clicked - the
// confirmation email itself was already sent on user:registered, and there's no
// "welcome, you're verified" email defined, so intentionally no listener here.

eventEmitter.on(
  "user:guest_created",
  safe("user:guest_created", async ({ email, firstName, resetToken, source }) => {
    await emailService.sendClaimAccountEmail({ email, firstName }, resetToken, { source });
  })
);

// ==================== APPOINTMENTS ====================

// A booking with 2+ equally free employees is deliberately left unassigned (admin
// picks later - see appointment.service.js resolveEmployeeAssignment); that employee
// gets told by the "appointment:reassigned" handler below instead.
async function notifyAssignedEmployee(appointment, send = emailService.sendEmployeeNewAppointmentEmail) {
  if (!appointment.terapeutId) return;
  const employee = await employeeService.getEmployeeById(appointment.terapeutId, "admin", "detail");
  const to = employee?.korisnik?.email;
  if (!to) return;
  await send({ email: to, firstName: employee.korisnik.imePrezime }, appointment);
}

eventEmitter.on(
  "appointment:created",
  safe("appointment:created", async ({ appointmentId, email, firstName, manual = false, historical = false, notifyCustomer = true, notifyEmployee = true }) => {
    // event payload only carries the booker's contact info - admin role bypasses the
    // usual requester ownership check (see appointment.service.js's canAccessAppointment),
    // which is fine here since this is a trusted, system-triggered read, not a user request
    const appointment = await appointmentService.getAppointmentById(appointmentId, null, "admin");
    // Each recipient is attempted independently - one failing (e.g. the customer's
    // mailbox rejecting) must not stop the admin or the employee from being told.
    // Manual (admin-entered) appointment: already confirmed/completed on creation, the admin knows
    // about it, so: no admin mail; customer and therapist get ONE mail each (customer's can be
    // switched off, therapist is skipped for appointments that are already over).
    if (manual) {
      const tasks = [];
      if (notifyCustomer && email) {
        tasks.push(
          historical
            ? emailService.sendAppointmentStatusUpdateEmail({ email, firstName }, appointment, appointment.status)
            : emailService.sendAppointmentConfirmedEmail({ email, firstName }, appointment)
        );
      }
      if (notifyEmployee && !historical) tasks.push(notifyAssignedEmployee(appointment));
      const manualResults = await Promise.allSettled(tasks);
      manualResults.forEach((r, i) => {
        if (r.status === "rejected") logError(`[email listener] manual appointment:created recipient #${i} failed`, r.reason, { appointmentId });
      });
      return;
    }
    const results = await Promise.allSettled([
      emailService.sendAppointmentReceivedEmail({ email, firstName }, appointment),
      emailService.notifyAdminNewAppointment(appointment),
      notifyAssignedEmployee(appointment),
    ]);
    results.forEach((r, i) => {
      if (r.status === "rejected") logError(`[email listener] appointment:created recipient #${i} failed`, r.reason, { appointmentId });
    });
  })
);

eventEmitter.on(
  "appointment:status_changed",
  safe("appointment:status_changed", async ({ appointmentId, status, silent = false }) => {
    if (silent) return;
    if (status === "completed") {
      await appointmentThanksService.sendAppointmentThanks(appointmentId);
      return;
    }
    const appointment = await appointmentService.getAppointmentById(appointmentId, null, "admin");
    const email = appointment.korisnik?.email;
    const firstName = appointment.korisnik?.ime;
    if (!email) return;

    if (status === "confirmed") {
      await emailService.sendAppointmentConfirmedEmail({ email, firstName }, appointment);
    } else if (status === "cancelled") {
      await emailService.sendAppointmentCancelledEmail({ email, firstName }, appointment);
      await emailService.notifyAdminAppointmentCancelled(appointment);
    } else {
      // rejected, no_show - generic fallback template
      await emailService.sendAppointmentStatusUpdateEmail({ email, firstName }, appointment, appointment.status);
    }
  })
);

// Sent whoever made the move (admin, therapist or the customer, for whom it is the confirmation).
// The assigned therapist is told too, unless they moved it themselves (an employee can only move their own).
// Skipped when there is no news: same time saved again, or a correction of a past date.
eventEmitter.on(
  "appointment:rescheduled",
  safe("appointment:rescheduled", async ({ appointmentId, oldStartTime, newStartTime, actorRole }) => {
    const newTime = new Date(newStartTime).getTime();
    if (newTime === new Date(oldStartTime).getTime() || newTime <= Date.now()) return;
    const appointment = await appointmentService.getAppointmentById(appointmentId, null, "admin");
    const times = { oldStartTime, newStartTime };
    const email = appointment.korisnik?.email;
    const tasks = [];
    if (email) tasks.push(emailService.sendAppointmentRescheduledEmail({ email, firstName: appointment.korisnik.ime }, appointment, times));
    if (actorRole !== "employee") {
      tasks.push(notifyAssignedEmployee(appointment, (to, moved) => emailService.sendEmployeeAppointmentRescheduledEmail(to, moved, times)));
    }
    const results = await Promise.allSettled(tasks);
    results.forEach((r, i) => {
      if (r.status === "rejected") logError(`[email listener] appointment:rescheduled recipient #${i} failed`, r.reason, { appointmentId });
    });
  })
);

eventEmitter.on(
  "appointment:reassigned",
  safe("appointment:reassigned", async ({ appointmentId, newEmployeeId }) => {
    const [appointment, employee] = await Promise.all([
      appointmentService.getAppointmentById(appointmentId, null, "admin"),
      employeeService.getEmployeeById(newEmployeeId, "admin", "detail"),
    ]);
    if (!employee?.korisnik?.email) return;
    await emailService.sendAppointmentReassignedEmail(
      { email: employee.korisnik.email, firstName: employee.korisnik.imePrezime },
      appointment
    );
  })
);

// ==================== ORDERS ====================

eventEmitter.on(
  "temporary-order:created",
  safe("temporary-order:created", async ({ temporaryOrderId, email, firstName, verificationToken, tokenExpiration }) => {
    await emailService.sendOrderConfirmationRequestEmail({ email, firstName }, { temporaryOrderId, verificationToken, tokenExpiration });
  })
);

// Freight-quote orders (see product.model.js's shippingClass) get this instead of
// the confirm-request email above at checkout time - no actionable link yet,
// nothing for the customer to do but wait. See temporary-order.service.js's
// createTemporaryOrder for why sending a real (expiring) confirm link this early
// was the actual bug being fixed here.
eventEmitter.on(
  "temporary-order:pending-quote",
  safe("temporary-order:pending-quote", async ({ email, firstName }) => {
    await emailService.sendOrderPendingQuoteEmail({ email, firstName });
  })
);

// The real confirm-request email for a freight order - sent once an admin has
// actually set the shipping price (temporary-order.service.js's
// updateTemporaryOrderShipping), with a FRESH token/expiration so the link is
// guaranteed valid regardless of how long pricing took.
eventEmitter.on(
  "temporary-order:shipping-quoted",
  safe("temporary-order:shipping-quoted", async ({ temporaryOrderId, email, firstName, verificationToken, tokenExpiration, shippingAmount, totalPrice }) => {
    await emailService.sendShippingQuoteReadyEmail({ email, firstName }, { temporaryOrderId, verificationToken, tokenExpiration, shippingAmount, totalPrice });
  })
);

eventEmitter.on(
  "order:confirmed",
  safe("order:confirmed", async ({ orderId, email, firstName }) => {
    // admin role bypasses the usual requester ownership check, same reasoning as
    // appointment:created above - trusted, system-triggered read, not a user request
    const order = await orderService.getOrderById(orderId, null, "admin");
    await emailService.sendOrderReceivedEmail({ email, firstName }, order);
    await emailService.notifyAdminNewOrder(order);
  })
);

eventEmitter.on(
  "order:status_changed",
  safe("order:status_changed", async ({ orderId, status, automatic = false }) => {
    if (automatic) return; // closed by the nightly job, nothing new for the customer
    const order = await orderService.getOrderById(orderId, null, "admin");
    const email = order.korisnik?.email;
    const firstName = order.korisnik?.ime;

    if (status === "cancelled" && order.otkazaoRaw === "user") {
      await emailService.notifyAdminOrderCancelled(order);
    }

    if (!email) return;

    // "pending" is only reachable by an admin re-opening a cancelled order - not
    // worth a customer-facing email of its own, falls through to the generic template
    await emailService.sendOrderStatusUpdateEmail({ email, firstName }, order, order.status);
  })
);

// ==================== PACKAGES ====================

eventEmitter.on(
  "package_purchase:created",
  safe("package_purchase:created", async ({ packagePurchaseId }) => {
    const purchase = await packagePurchaseService.getPurchaseById(packagePurchaseId);
    if (!purchase.korisnikEmail) return;
    await emailService.sendPackagePurchaseCreatedEmail({ email: purchase.korisnikEmail, firstName: purchase.korisnik }, purchase);
  })
);

eventEmitter.on(
  "package_purchase:cancelled",
  safe("package_purchase:cancelled", async ({ packagePurchaseId }) => {
    const purchase = await packagePurchaseService.getPurchaseById(packagePurchaseId);
    if (!purchase.korisnikEmail) return;
    await emailService.sendPackagePurchaseCancelledEmail({ email: purchase.korisnikEmail, firstName: purchase.korisnik }, purchase);
  })
);

// ==================== MARKETING ====================

eventEmitter.on(
  "contact:created",
  safe("contact:created", async (contact) => {
    await emailService.notifyAdminNewContact(contact);
  })
);

eventEmitter.on(
  "testimonial:submitted",
  safe("testimonial:submitted", async (testimonial) => {
    await emailService.notifyAdminNewTestimonial(testimonial);
  })
);

eventEmitter.on(
  "newsletter:subscribed",
  safe("newsletter:subscribed", async ({ email, unsubscribeToken }) => {
    await emailService.sendNewsletterWelcomeEmail({ email }, unsubscribeToken);
  })
);

eventEmitter.on(
  "wheel:won",
  safe("wheel:won", async (payload) => {
    await emailService.sendWheelPrizeEmail(payload);
  })
);

eventEmitter.on(
  "voucher:issued",
  safe("voucher:issued", async (payload) => {
    await emailService.sendVoucherEmail(payload);
    await voucherService.markVoucherSent(payload.voucherId);
  })
);

// ==================== PARTNER / EMPLOYEE PAYOUTS ====================

eventEmitter.on(
  "payout:status_changed",
  safe("payout:status_changed", async ({ payoutRequest, status }) => {
    // exactly one of these is populated, matching payoutRequest.earnerType
    const earner = payoutRequest.earnerType === "employee" ? payoutRequest.employee : payoutRequest.partner;
    const user = earner?.userId;
    if (!user?.email) return;

    await emailService.sendPayoutStatusUpdateEmail(
      { email: user.email, firstName: user.firstName },
      payoutRequest,
      translatePayoutStatus(status)
    );
  })
);

export default eventEmitter;