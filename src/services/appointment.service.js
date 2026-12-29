import mongoose from "mongoose";
import eventEmitter from "../events/event.emitter.js";
import appointmentRepo from "../repositories/appointment.repository.js";
import userService from "./user.service.js";
import serviceService from "./service.service.js";
import couponService from "./coupon.service.js";
import availabilityService from "./availability.service.js";
import externalBusyIntervalService from "./external-busy-interval.service.js";
import employeeTimeOffService from "./employee-time-off.service.js";
import employeeService from "./employee.service.js";
import resourceService from "./resource.service.js";
import packagePurchaseService from "./package-purchase.service.js";
import paymentService from "./payment.service.js";
import { mapAppointment, mapAppointmentsForAdminList } from "../mappers/appointment.mapper.js";
import { getAllowedStatuses } from "../models/appointment-status-transitions.js";
import { canUserCancelAppointment, getRescheduleWindow, hasMinimumRescheduleLeadTime, hasMinimumBookingLeadTime, isSameCalendarDay } from "../utils/appointment-cancellation.util.js";
import { buildPhoneRecord } from "../utils/phone.util.js";
import { isEmployeeWorkingAt } from "../utils/working-hours.util.js";
import { getZonedDateKey, zonedInputToUtcDate, getStartOfDayInZone, nextDayStartInZone, formatTime } from "../utils/date.time.util.js";
import { APPOINTMENT_REMINDER_WINDOWS } from "../config/reminder.config.js";
import { getBookingPolicy, isDateClosed } from "../config/runtime-settings.cache.js";
import { validationError, notFound, forbidden, badRequest, conflict } from "../utils/error.util.js";
import { logInfo, logError } from "../utils/logger.util.js";

const defaultPopulate = [
  { path: "user", select: "firstName lastName email phone" },
  { path: "service", select: "name slug" },
  { path: "employee", populate: { path: "userId", select: "firstName lastName" } },
  { path: "assignedTo", populate: { path: "userId", select: "firstName lastName" } },
  { path: "coupon", select: "code" },
];

function canAccessAppointment(appointment, requesterId, requesterRole) {
  if (requesterRole === "admin") return true;
  if (requesterRole === "employee") {
    const empId = appointment.employee?._id?.toString() || appointment.employee?.toString();
    const assignedId = appointment.assignedTo?._id?.toString() || appointment.assignedTo?.toString();
    return empId === String(requesterId) || assignedId === String(requesterId);
  }
  const userId = appointment.user?._id?.toString() || appointment.user?.toString();
  return userId === String(requesterId);
}

async function getPopulatedAppointment(id, { session } = {}) {
  return appointmentRepo.findAppointmentById(id, { populateFields: defaultPopulate, session });
}

// Each entry in service.resources can arrive as a raw ObjectId or a populated
// doc depending on how the service was queried - see the same normalization in
// availability.service.js and service.mapper.js. Returns the full list, since
// a service can require more than one resource pool at once (e.g. an ESMA
// device AND a table).
function resolveResourceIds(service) {
  if (!service?.resources || !Array.isArray(service.resources)) return [];
  return service.resources.map((r) => (typeof r === "object" ? r._id?.toString() : r?.toString())).filter(Boolean);
}

// The days a window touches, as lock keys (see scheduling-lock.model.js's "day" lock).
function lockDays(start, end) {
  return [...new Set([start, end].map((d) => getZonedDateKey(d)))];
}

// Throws when giving [start, end) to this therapist would leave an unassigned appointment without anyone.
async function assertSeatNotPromised(employeeId, start, end, message, { session, excludeId = null } = {}) {
  const canTake = await availabilityService.loadCapacityCheck(start, end, { session, excludeId });
  if (!canTake(employeeId, start, end)) badRequest(message);
}

/**
 * Decides who (if anyone) gets an appointment when the customer didn't pick a
 * specific employee. Throws if nobody is deliverable at all.
 *
 * - Exactly one employee actually free at this time -> auto-assign them. There's
 *   no real decision being deferred here: whether that's because only one
 *   employee can perform the service at all, or several can but only one is on
 *   shift / not already booked elsewhere right now, the outcome is the same -
 *   there's only one possible answer, so there's nothing for an admin to
 *   decide. Leaving `employee` null in this case would just create a
 *   scheduling blind spot: findBusyIntervals/findOverlappingAppointments only
 *   match a non-null `employee` (or `assignedTo`), so an unassigned
 *   appointment doesn't count against anyone's calendar until an admin
 *   manually assigns it - which let this same person get double-booked into a
 *   different service in the meantime.
 * - Two or more employees genuinely free at this time -> leave it unassigned.
 *   THIS is the case with a real business decision behind it (which of them
 *   should take it), so it's left for an admin to pick from the appointment
 *   details page (see reassignAppointment).
 */
async function resolveEmployeeAssignment(serviceId, start, end, resolvedResources, { session } = {}) {
  const freeEmployees = await availabilityService.findAvailableEmployees(serviceId, start, end, { session, resources: resolvedResources });
  if (!freeEmployees.length) badRequest("Nijedan terapeut nije dostupan za izabrani termin, izaberite drugi");
  return freeEmployees.length === 1 ? freeEmployees[0]._id : null;
}

export async function findAppointments({ search = "", limit = 20, page = 1, requesterId = null, role = "user", filters = {}, sort = undefined } = {}) {
  const scopedFilters = { ...filters };
  if (role === "user") scopedFilters.userId = requesterId;
  if (role === "employee") scopedFilters.employeeId = requesterId;

  const result = await appointmentRepo.findAppointments({
    search,
    limit,
    page,
    filters: scopedFilters,
    // undefined lets the repo keep its own default (newest-date-first) -
    // only overridden by callers that need a different order, e.g.
    // user.controller.js's own appointments() querying upcoming/past
    // separately (see appointment.repository.js's own findAppointments comment)
    ...(sort ? { sort } : {}),
    populateFields: defaultPopulate,
  });

  return {
    data: role === "admin" ? mapAppointmentsForAdminList(result.data) : result.data.map((a) => mapAppointment(a, role, "short")),
    total: result.total,
    page: result.page,
    limit: result.limit,
    totalPages: result.totalPages,
  };
}

export async function getAppointmentById(appointmentId, requesterId, role) {
  if (!appointmentId) validationError("appointmentId");
  const appointment = await getPopulatedAppointment(appointmentId);
  if (!appointment) notFound("Termin");
  if (!canAccessAppointment(appointment, requesterId, role)) forbidden("Nemate pristup ovom terminu");
  return mapAppointment(appointment, role, "detail");
}

/**
 * Raw (unmapped) appointment data for commission.service.js's internal use only -
 * needs finalPrice and the employee's pay type/commission rate plus the coupon's
 * partner, none of which any mapped shape exposes in the right form. Kept
 * narrowly scoped and separate from getAppointmentById on purpose: this is not
 * a general-purpose getter, just the one thing commission calculation needs.
 */
export async function listCompletedAppointmentIdsSince(since, options) {
  return appointmentRepo.findCompletedAppointmentIdsSince(since, options);
}

export async function getAppointmentForCommission(appointmentId) {
  return appointmentRepo.findAppointmentById(appointmentId, {
    populateFields: ["employee", "packagePurchase", { path: "coupon", populate: "partner" }],
  });
}

/**
 * Raw busy intervals for one employee on one day - for availability.service.js's
 * internal use only, computing free slots from working hours minus these.
 */
export async function getBusyIntervals(employeeId, dayStart, dayEnd, { session } = {}) {
  return appointmentRepo.findBusyIntervals(employeeId, dayStart, dayEnd, { session });
}

/** Active appointments still waiting for a therapist - for availability.service.js's internal use only. */
export async function getUnassignedAppointments(rangeStart, rangeEnd, { session, excludeId = null } = {}) {
  return appointmentRepo.findUnassignedAppointments(rangeStart, rangeEnd, { session, excludeId });
}

/**
 * Raw busy intervals for a shared RESOURCE (table/device/room) on one day,
 * across every employee - for availability.service.js's internal use only.
 * Mirrors getBusyIntervals exactly, just keyed by resource instead of employee.
 * Called once per required resource when a service needs more than one.
 */
export async function getResourceBusyIntervals(resourceId, dayStart, dayEnd) {
  return appointmentRepo.findResourceBusyIntervals(resourceId, dayStart, dayEnd);
}

/**
 * Whether an employee has any appointment overlapping the given window - for
 * availability.service.js's write-time final-check before actually booking,
 * since the slot list the visitor saw may be a few seconds stale by then. Also
 * used to build the admin reassignment dropdown (excludeId lets an appointment
 * being reassigned skip its own conflict against itself, so the employee it's
 * currently assigned to still shows up as an eligible option).
 */
export async function hasOverlappingAppointment(employeeId, startTime, endTime, { session, excludeId = null } = {}) {
  const overlapping = await appointmentRepo.findOverlappingAppointments(employeeId, startTime, endTime, excludeId, { session });
  return overlapping.length > 0;
}

/**
 * How many active appointments are already occupying a resource in a window
 * overlapping [startTime, endTime] - for availability.service.js and this
 * file's own bookAppointment to compare against that resource's capacity.
 * Called once per required resource when a service needs more than one.
 */
export async function countOverlappingResourceAppointments(resourceId, startTime, endTime, { session } = {}) {
  return appointmentRepo.countOverlappingResourceAppointments(resourceId, startTime, endTime, null, { session });
}

/**
 * The core booking flow. Reads that only inform a decision happen before the
 * transaction; the guest-user creation (if any), the Appointment write, and (when
 * paying via a package) the session reservation all happen inside one transaction;
 * events fire only after commit.
 *
 * `packagePurchaseId` is only honored when `isLoggedIn` - a package purchase belongs
 * to a real account, never a guest - and is mutually exclusive with `couponCode`: a
 * booking is either paid in full (minus an optional coupon) or fully covered by a
 * package, never both. Paying via a package RESERVES one session at booking time
 * (not "consumes" - see package-purchase.service.js). The reservation is released if
 * the appointment is later cancelled/rejected, and only actually committed (moved
 * into sessionsUsed) once the appointment is marked completed - see transitionStatus.
 *
 * If the service requires shared resources (Service.resources - one or more
 * tables/devices/rooms multiple employees compete for, see Resource model),
 * booking also has to clear a resource-capacity check on top of the
 * employee-availability check for EVERY required resource: an employee being
 * free is not enough by itself if any one of the things this specific service
 * needs is already fully booked by someone else's appointment.
 */
export async function bookAppointment(input) {
  const {
    serviceId,
    servicePackageId,
    employeeId = null,
    startTime,
    isLoggedIn = false,
    userId = null,
    contact = {},
    note = "",
    couponCode = null,
    packagePurchaseId = null,
    // ---- manual/admin booking only (see createManualAppointment in this file) ----
    // Lets an admin (or employee, if ever given the permission) set the actual
    // charged price by hand instead of the service's catalog price - for
    // giveaways, prizes, and similar cases where the real price genuinely isn't
    // the service's normal price, but running it through a coupon would be
    // either mathematically wrong (coupons discount a percentage/fixed amount
    // OFF the catalog price, they don't replace it outright) or a security
    // concern (a coupon is a code any authenticated caller could theoretically
    // try to replay - a price override is not, it never leaves the admin panel
    // and is validated against actorRole below, not against a redeemable code).
    priceOverride = null,
    actorRole = null,
    // manual booking only: { actorId, notifyCustomer } - see createManualAppointment
    manual = null,
  } = input;

  if (!serviceId) validationError("serviceId");
  if (!servicePackageId) validationError("servicePackageId");
  if (!startTime) validationError("startTime");
  if (!contact.email) validationError("email");
  if (!contact.firstName) validationError("firstName");
  if (packagePurchaseId && !isLoggedIn) badRequest("Plaćanje paketom je dostupno samo prijavljenim korisnicima");

  if (priceOverride != null) {
    if (actorRole !== "admin" && actorRole !== "employee") {
      forbidden("Samo administrator ili zaposleni mogu ručno podesiti cenu termina");
    }
    if (typeof priceOverride !== "number" || isNaN(priceOverride) || priceOverride < 0) {
      badRequest("Neispravna ručno uneta cena");
    }
    if (couponCode || packagePurchaseId) {
      badRequest("Ručno podešena cena ne može se kombinovati sa kuponom ili plaćanjem paketom");
    }
  }

  const start = startTime instanceof Date ? startTime : new Date(startTime);
  if (isNaN(start.getTime())) badRequest("Neispravno vreme termina");
  // Admin/employee manual bookings may ALWAYS backdate - staff log things that already happened
  // (a walk-in, a session given outside the app, a giveaway), at the catalog price, from a
  // package, or with a manual price alike. The in-the-past guard only applies to the public
  // self-service flow.
  const isStaffBooking = actorRole === "admin" || actorRole === "employee";
  if (!isStaffBooking && start < new Date()) badRequest("Ne možete zakazati termin u prošlosti");
  // Self-service bookings need the minimum notice; admin/employee manual bookings are exempt
  // (same as the reschedule rules). Enforced here, not only in the slot list, so a stale page
  // or a hand-crafted request can't book a slot that is too soon.
  if (!isStaffBooking && !hasMinimumBookingLeadTime(start)) {
    badRequest(`Termin se mora zakazati bar ${getBookingPolicy().bookingMinLeadMinutes ?? 60} minuta unapred`);
  }

  // ---- reads before the transaction ----
  const { variant, service } = await serviceService.getActiveVariant(serviceId, servicePackageId);
  const end = new Date(start.getTime() + variant.duration * 60000);
  // The price actually charged for this appointment - the service's catalog
  // price unless an admin/employee explicitly overrode it above.
  const effectivePrice = priceOverride != null ? priceOverride : variant.totalPrice;

  const resourceIds = resolveResourceIds(service);
  let resolvedResources = []; // [{ resourceId, name, capacity }]
  if (resourceIds.length) {
    const rawResources = await Promise.all(resourceIds.map((id) => resourceService.getResourceByIdRaw(id)));
    resolvedResources = resourceIds.map((resourceId, i) => ({
      resourceId,
      name: rawResources[i]?.name || null,
      capacity: resourceService.getEffectiveCapacity(rawResources[i]),
    }));
    const unavailable = resolvedResources.find((r) => !r.capacity || r.capacity < 1);
    if (unavailable) {
      badRequest("Ova usluga trenutno nije dostupna za zakazivanje (resurs nije aktivan)");
    }
  }

  let buyerId = null;
  let needsGuestUser = false;

  if (isLoggedIn && userId) {
    const existing = await userService.findUserById(userId);
    if (!existing) notFound("Korisnik");
    buyerId = existing._id;
  } else {
    const existing = await userService.findUserByEmail(contact.email);
    if (existing) {
      buyerId = existing._id;
    } else {
      needsGuestUser = true;
    }
  }

  let chosenEmployeeId = null;
  // true only when the SYSTEM resolved the employee (see resolveEmployeeAssignment) -
  // false for an explicit customer choice. Drives whether assignedTo/assignedBy/
  // assignedAt get written below: a customer's direct pick isn't an "assignment"
  // being recorded, it's just what they asked for, so those stay null for that case
  // (see mapAppointment's "Direktno zakazan" vs "Dodeljen od strane sistema" logic,
  // which depends on this distinction).
  let systemAssigned = false;

  if (employeeId) {
    // Salon-wide closed day (praznik, kolektivni godišnji odmor...) - unlike the
    // "find available" search path (availability.service.js's
    // getAvailableSlots/findAvailableEmployees, which resolveEmployeeAssignment
    // below delegates to), an EXPLICITLY chosen employeeId skips that search
    // entirely, so isDateClosed was never consulted here. Checked first, before
    // the employee-specific working-hours/overlap/resource checks below, same
    // as availability.service.js checks it before looking at any individual
    // employee's schedule.
    if (isDateClosed(start)) badRequest("Ovaj datum je neradni dan.");

    const employeeDoc = await employeeService.getEmployeeByIdRaw(employeeId);
    if (!employeeDoc) notFound("Zaposleni");
    // The automatic-assignment path only ever considers active employees who
    // perform the service (findEmployeesByService); an explicitly chosen id
    // used to skip both checks, so a deactivated therapist or one who does not
    // offer this service could still be booked by posting their id directly.
    if (employeeDoc.isActive === false) {
      badRequest("Izabrani terapeut trenutno nije dostupan, izaberite drugog terapeuta");
    }
    const performsService = (employeeDoc.services || []).some((s) => String(s?._id || s) === String(serviceId));
    if (!performsService) {
      badRequest("Izabrani terapeut ne radi ovu uslugu, izaberite drugog terapeuta");
    }
    if (!isEmployeeWorkingAt(employeeDoc, start, end)) {
      badRequest("Izabrani terapeut ne radi u ovom terminu, izaberite drugi termin ili terapeuta");
    }

    const overlapping = await appointmentRepo.findOverlappingAppointments(employeeId, start, end);
    if (overlapping.length > 0) badRequest("Izabrani termin više nije dostupan, izaberite drugi");

    // SrediMe (external marketplace) blocks are not appointments of ours, so the
    // overlap query above cannot see them - the automatic path checks them in
    // availability.service.js's findAvailableEmployees, and so must a direct pick.
    if (await externalBusyIntervalService.hasOverlappingExternalInterval(employeeId, start, end)) {
      badRequest("Izabrani termin više nije dostupan, izaberite drugi");
    }
    if (await employeeTimeOffService.hasOverlappingTimeOff(employeeId, start, end)) {
      badRequest("Izabrani terapeut nije dostupan u ovom terminu, izaberite drugi termin ili terapeuta");
    }

    for (const { resourceId, capacity } of resolvedResources) {
      const resourceCount = await appointmentRepo.countOverlappingResourceAppointments(resourceId, start, end);
      if (resourceCount >= capacity) badRequest("Izabrani termin više nije dostupan (resurs je zauzet), izaberite drugi");
    }

    await assertSeatNotPromised(employeeId, start, end, "Izabrani termin više nije dostupan, izaberite drugi");

    chosenEmployeeId = employeeId;
  } else {
    // no employee explicitly chosen by the customer - resolve who (if anyone)
    // should get this appointment based on who's ACTUALLY free at this exact
    // time, not just who's generally capable of the service. See
    // resolveEmployeeAssignment below for the decision rule.
    chosenEmployeeId = await resolveEmployeeAssignment(serviceId, start, end, resolvedResources);
    if (chosenEmployeeId) systemAssigned = true;
  }

  let couponResult = null;
  let resolvedPackagePurchase = null;

  if (packagePurchaseId) {
    resolvedPackagePurchase = await packagePurchaseService.assertUsablePurchase(packagePurchaseId, buyerId, servicePackageId);
  } else if (couponCode) {
    couponResult = await couponService.validateCouponForBooking(couponCode, {
      userId: buyerId,
      serviceId,
      appointmentValue: effectivePrice,
    });
  }

  // ---- transaction ----
  const session = await mongoose.startSession();
  let created;
  let accountJustCreated = false;
  const assignmentBefore = { chosenEmployeeId, systemAssigned };

  try {
    await session.withTransaction(async () => {
      // the driver may run this callback again after a write conflict - decide afresh each time
      ({ chosenEmployeeId, systemAssigned } = assignmentBefore);

      if (needsGuestUser) {
        const guestUser = await userService.createGuestUser(
          { firstName: contact.firstName, lastName: contact.lastName, email: contact.email, phone: contact.phone },
          { session }
        );
        buyerId = guestUser._id;
        accountJustCreated = true;
      }

      // Serialize against every other transaction touching the same employee/resources FIRST
      // (write-skew guard, see scheduling-lock.model.js) - without it, two bookings with
      // different (overlapping) start times both pass the re-check below on their own snapshot.
      await appointmentRepo.lockSchedules(
        { employeeIds: [chosenEmployeeId], resourceIds: resolvedResources.map((r) => r.resourceId), days: lockDays(start, end) },
        { session }
      );

      // race guard - re-check right before the write in case two people booked the
      // same slot within seconds of each other off the same availability list
      if (chosenEmployeeId) {
        const stillFree = await appointmentRepo.findOverlappingAppointments(chosenEmployeeId, start, end, null, { session });
        if (stillFree.length > 0) badRequest("Izabrani termin je upravo zauzet, pokušajte ponovo");
        await assertSeatNotPromised(chosenEmployeeId, start, end, "Izabrani termin je upravo zauzet, pokušajte ponovo", { session });

        for (const { resourceId, capacity } of resolvedResources) {
          const stillResourceCount = await appointmentRepo.countOverlappingResourceAppointments(resourceId, start, end, null, { session });
          if (stillResourceCount >= capacity) badRequest("Izabrani termin je upravo zauzet (resurs), pokušajte ponovo");
        }
      } else if (!employeeId) {
        // was left unassigned pre-transaction because 2+ employees were free - re-run
        // the same decision now. If the race window happened to leave exactly one of
        // them free (someone else just took the other), this correctly collapses to
        // an auto-assign instead of silently staying unassigned with a stale reason.
        chosenEmployeeId = await resolveEmployeeAssignment(serviceId, start, end, resolvedResources, { session });
        if (chosenEmployeeId) {
          systemAssigned = true;
          // the employee was only just picked, so lock now and re-verify against the fresh state
          await appointmentRepo.lockSchedules({ employeeIds: [chosenEmployeeId] }, { session });
          const overlap = await appointmentRepo.findOverlappingAppointments(chosenEmployeeId, start, end, null, { session });
          if (overlap.length > 0) badRequest("Izabrani termin je upravo zauzet, pokušajte ponovo");
        }
      }

      const discountApplied = couponResult?.discountAmount || 0;
      const employeeName = chosenEmployeeId ? await employeeService.getEmployeeNameById(chosenEmployeeId) : null;

      created = await appointmentRepo.createAppointment(
        {
          user: buyerId,
          service: serviceId,
          variant: {
            servicePackageId,
            name: variant.name,
            duration: variant.duration,
            price: effectivePrice,
          },
          employee: chosenEmployeeId,
          employeeSnapshot: { name: employeeName },
          resources: resolvedResources.map((r) => ({ resource: r.resourceId, name: r.name })),
          // Written whenever the SYSTEM resolved who gets this appointment (see
          // resolveEmployeeAssignment/systemAssigned above) - this is what actually
          // makes an auto-assignment visible/auditable in the admin UI and mapper
          // (dodeljenTerapeut/dodelio/dodeljenU), mirroring exactly what
          // reassignAppointment already writes for an admin-driven assignment.
          // Left null for both an explicit customer choice (nothing was "decided",
          // they just picked) and a genuinely-unassigned appointment (2+ employees
          // were free - an admin still needs to pick, same as before).
          assignedTo: systemAssigned ? chosenEmployeeId : null,
          assignedBy: systemAssigned ? "system" : null,
          assignedAt: systemAssigned ? new Date() : null,
          startTime: start,
          endTime: end,
          status: "pending",
          note,
          coupon: couponResult?.coupon._id || null,
          packagePurchase: resolvedPackagePurchase?._id || null,
          discountApplied,
          finalPrice: resolvedPackagePurchase ? 0 : Math.max(0, effectivePrice - discountApplied),
          manualBooking: priceOverride != null,
          contactSnapshot: {
            firstName: contact.firstName,
            lastName: contact.lastName || "",
            email: contact.email,
            // encrypted + hashed, not plaintext - see phone.util.js/appointment.model.js.
            // buildPhoneRecord returns null for an empty/missing number, matching the
            // PhoneSchema field's expectation (not the "" this used to store).
            phone: buildPhoneRecord(contact.phone),
          },
        },
        { session }
      );

      if (resolvedPackagePurchase) {
        // reserve, not consume - actual consumption happens on completion
        // (transitionStatus below), and this reservation gets released if the
        // appointment is cancelled/rejected first
        await packagePurchaseService.reserveSession(resolvedPackagePurchase._id, servicePackageId, { session });
      } else if (couponResult) {
        await couponService.redeemCoupon(
          couponResult.coupon._id,
          { userId: buyerId, appointmentId: created._id, discountAmount: discountApplied },
          { session }
        );
      }
    });
  } catch (error) {
    // E11000 here means the new unique (employee, startTime) index caught a real
    // double-booking race that slipped past the in-transaction pre-check above -
    // see appointment.model.js's index comment for why that check alone isn't
    // enough. Surface it as the same friendly, already-localized message rather
    // than a raw Mongo duplicate-key error.
    if (error.code === 11000) {
      logInfo("Booking race caught by the unique index - two requests targeted the same employee+slot", { serviceId, startTime: start });
      badRequest("Izabrani termin je upravo zauzet, pokušajte ponovo");
    }
    logError("Appointment booking transaction failed", error, { serviceId, servicePackageId, startTime: start });
    throw error;
  } finally {
    await session.endSession();
  }

  logInfo("Appointment booked", { appointmentId: created._id, serviceId, userId: String(buyerId), accountJustCreated, resourceIds });

  // A manually created appointment with a therapist skips the "pending" step: admin already chose
  // the therapist and time, so asking for a confirmation on top would only cost extra emails.
  // Already over -> "completed" (a treatment entered after the fact; commission + package session
  // follow from the normal transition), otherwise "confirmed". Without a therapist (2+ equally
  // free ones, admin assigns later) it stays "pending" as before.
  let manualOutcome = null;
  if (manual && chosenEmployeeId) {
    const statuses = end <= new Date() ? ["confirmed", "completed"] : ["confirmed"];
    try {
      for (const next of statuses) {
        await transitionStatus(
          created._id,
          next,
          manual.actorId,
          actorRole,
          next === "confirmed" ? { confirmedBy: actorRole === "admin" ? "admin" : "employee", confirmedAt: new Date() } : {},
          { silent: true } // one dedicated "created" notification below instead of a mail per step
        );
      }
      manualOutcome = statuses[statuses.length - 1];
    } catch (error) {
      logError("Manual appointment created but automatic status change failed - left as is", error, { appointmentId: created._id });
    }
  }

  let notifyEmployee = true;
  if (manual && chosenEmployeeId && actorRole === "employee") {
    // an employee entering their own appointment doesn't need to be told about it
    const chosen = await employeeService.getEmployeeByIdRaw(chosenEmployeeId);
    notifyEmployee = String(chosen?.userId?._id ?? chosen?.userId) !== String(manual.actorId);
  }

  eventEmitter.emit("appointment:created", {
    appointmentId: created._id,
    userId: buyerId,
    email: contact.email,
    firstName: contact.firstName,
    ...(manual && {
      manual: true,
      historical: manualOutcome === "completed",
      notifyCustomer: manual.notifyCustomer ?? manualOutcome !== "completed",
      notifyEmployee: notifyEmployee && manualOutcome !== "completed",
    }),
  });

  if (accountJustCreated) {
    const guestUser = await userService.findUserById(buyerId);
    eventEmitter.emit("user:guest_created", {
      userId: buyerId,
      email: guestUser.email,
      firstName: guestUser.firstName,
      resetToken: guestUser.resetToken,
    });
  }

  const populated = await getPopulatedAppointment(created._id);
  return { appointment: mapAppointment(populated, "user", "detail"), accountJustCreated };
}

/**
 * Admin/employee-only entry point for manually creating an appointment - walk-ins,
 * giveaways, prizes, and similar cases where staff are booking on someone's behalf
 * rather than the customer booking themselves. Thin wrapper around bookAppointment:
 * reuses its entire transaction, availability/resource-capacity checking, and
 * employee-assignment logic untouched, and only adds resolving `existingUserId`
 * (an admin picking a registered customer from search) into the isLoggedIn/userId/
 * contact shape bookAppointment already expects. A booking with no existingUserId
 * still works exactly like a guest/walk-in booking - same account-creation path a
 * customer's own guest checkout uses.
 *
 * `priceOverride` and `actorRole` are forwarded as-is - see bookAppointment for the
 * actual permission check and the coupon/package mutual-exclusion rule. `actorRole`
 * is required here (not optional) since this function's entire reason to exist is
 * the manual price override use case; a caller with no real actor role has no
 * business calling this instead of the public bookAppointment directly.
 *
 * `packagePurchaseId` is honored (unlike `couponCode`, which stays hard-disabled
 * below): if the selected existing user has a matching package, the admin can
 * explicitly choose to consume a session from it instead of charging/gifting the
 * appointment separately - see manual-appointment.controller.js's
 * checkManualAppointmentPackage for how the form discovers/offers this. A coupon
 * stays categorically off-limits here because it's a customer-facing redeemable
 * code, not something an admin panel should be replaying on someone's behalf;
 * `packagePurchaseId` has no such concern (it's just picking an existing balance
 * the customer already owns) and is still re-validated for real by
 * bookAppointment/assertUsablePurchase below regardless of what this passes through.
 */
export async function createManualAppointment(input, { actorId = null, actorRole } = {}) {
  if (actorRole !== "admin" && actorRole !== "employee") {
    forbidden("Samo administrator ili zaposleni mogu ručno kreirati termin");
  }

  const { existingUserId = null, contact = {}, packagePurchaseId = null, notifyCustomer, ...rest } = input;

  let isLoggedIn = false;
  let userId = null;
  let resolvedContact = contact;

  if (existingUserId) {
    const user = await userService.findUserById(existingUserId);
    if (!user) notFound("Korisnik");
    isLoggedIn = true;
    userId = existingUserId;
    // an admin picking an existing user from search doesn't have to re-type their
    // contact info - fall back to what's already on file, but still let an
    // explicitly-typed override win (e.g. correcting a stale phone number)
    resolvedContact = {
      firstName: contact.firstName || user.firstName,
      lastName: contact.lastName || user.lastName,
      email: contact.email || user.email,
      phone: contact.phone || user.phone,
    };
  }

  logInfo("Manual appointment booking initiated", {
    actorId,
    actorRole,
    existingUserId,
    hasPriceOverride: rest.priceOverride != null,
    hasPackagePurchase: packagePurchaseId != null,
  });

  return bookAppointment({
    ...rest,
    isLoggedIn,
    userId,
    contact: resolvedContact,
    actorRole,
    // notifyCustomer undefined -> default (yes for upcoming, no for already-finished appointments)
    manual: { actorId, notifyCustomer: notifyCustomer === undefined ? undefined : Boolean(notifyCustomer) },
    // a manually-created appointment is never paid via a customer's coupon - see
    // the function doc above for why that stays off-limits while packagePurchaseId
    // doesn't. Only forwarded when there's actually a logged-in existing user to
    // own it; bookAppointment enforces this same rule itself, this just avoids
    // even attempting the lookup for a guest/walk-in with no account.
    couponCode: null,
    packagePurchaseId: isLoggedIn ? packagePurchaseId : null,
  });
}

/**
 * Reopening a cancelled/rejected/no-show appointment puts it back into the active
 * set (pending), but the slot it held was released when it left it - another booking
 * may have taken that employee/resource since. Without this check the reopen either
 * double-books the employee/resource or trips the partial unique index (E11000)
 * AFTER the package-session reservation below had already been changed, leaving the
 * purchase and the appointment out of sync. Checked before anything is mutated.
 */
// Runs `fn(session)` in a transaction that first takes the schedule locks (see
// scheduling-lock.model.js); the driver retries the callback on a WriteConflict.
async function runWithScheduleLock(lockTargets, fn) {
  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      await appointmentRepo.lockSchedules(lockTargets, { session });
      result = await fn(session);
    });
  } finally {
    await session.endSession();
  }
  return result;
}

async function assertReopenSlotStillFree(appointment, { session } = {}) {
  const { startTime, endTime, _id } = appointment;
  const employeeId = appointment.employee?._id ?? appointment.employee;
  const resourceIds = (appointment.resources || []).map((e) => e.resource?._id ?? e.resource);
  await appointmentRepo.lockSchedules({ employeeIds: [employeeId], resourceIds, days: lockDays(startTime, endTime) }, { session });

  if (employeeId) {
    const overlapping = await appointmentRepo.findOverlappingAppointments(employeeId, startTime, endTime, _id, { session });
    if (overlapping.length > 0) {
      badRequest("Termin se ne može ponovo otvoriti: terapeut je u međuvremenu zauzet u tom terminu");
    }
    await assertSeatNotPromised(employeeId, startTime, endTime, "Termin se ne može ponovo otvoriti: svi terapeuti su u međuvremenu zauzeti u tom terminu", { session, excludeId: _id });
  } else if (endTime > new Date()) {
    const serviceId = appointment.service?._id ?? appointment.service;
    const available = await availabilityService.findAvailableEmployees(serviceId, startTime, endTime, { session, excludeId: _id });
    if (!available.length) badRequest("Termin se ne može ponovo otvoriti: svi terapeuti su u međuvremenu zauzeti u tom terminu");
  }

  for (const entry of appointment.resources || []) {
    const resourceId = entry.resource?._id ?? entry.resource;
    if (!resourceId) continue;
    const raw = await resourceService.getResourceByIdRaw(resourceId);
    const capacity = resourceService.getEffectiveCapacity(raw);
    const used = await appointmentRepo.countOverlappingResourceAppointments(resourceId, startTime, endTime, _id, { session });
    if (!capacity || used >= capacity) {
      badRequest("Termin se ne može ponovo otvoriti: resurs je u međuvremenu zauzet u tom terminu");
    }
  }
}

async function transitionStatus(appointmentId, nextStatus, actorId, actorRole, extra = {}, { silent = false, moveMoney = null } = {}) {
  const appointment = await appointmentRepo.findAppointmentById(appointmentId);
  if (!appointment) notFound("Termin");
  if (!canAccessAppointment(appointment, actorId, actorRole)) forbidden("Nemate pristup ovom terminu");

  const allowed = getAllowedStatuses(appointment.status, actorRole);
  if (!allowed.includes(nextStatus)) {
    badRequest(`Prelaz iz statusa "${appointment.status}" u "${nextStatus}" nije dozvoljen`);
  }

  // booked before payments were tracked: from its first change on it is tracked, starting from zero
  if (appointment.paidAmount === undefined || appointment.paidAmount === null) extra = { ...extra, paidAmount: 0 };

  // Reopening re-claims the slot, so it is checked INSIDE the transaction below (with the
  // schedule lock) - checking before it left a window for a new booking to take the slot.
  const reopensSlot = nextStatus === "pending" && appointment.status !== "pending";

  // Package-purchase session lifecycle: "completed" delivers the reserved session
  // (moves reserved -> used) - so does "no_show", per the business rule that an
  // unannounced no-show forfeits the session the same way an actually-delivered
  // visit does, while a timely "cancelled"/"rejected" doesn't and gives the
  // reservation back instead. "completed" is terminal (nothing transitions out
  // of it - see appointment-status-transitions.js), so a session is never
  // committed twice from that state; "no_show" is NOT terminal though (it can be
  // reopened - see the reopen branch below), so its own commit has to be
  // reversible.
  //
  // BUG FIX: reopening (admin moving cancelled/rejected/no_show back to "pending" -
  // see appointment-status-transitions.js's TRANSITIONS table) used to fall through
  // this block with no branch at all. The session had already been released back to
  // the purchase's available pool by the earlier cancel/reject/no-show transition, so
  // the reopened appointment sat there as "pending" while its own packagePurchase
  // showed that session as free again - a second, unrelated booking could then
  // legitimately claim the very same session, leaving two live appointments backed by
  // one paid-for session (oversold capacity). Reopening now undoes whatever the prior
  // terminal transition did to the session: reserving a fresh one for
  // cancelled/rejected (which had released theirs to the general pool), or
  // un-committing for no_show (which had consumed theirs outright, not released it -
  // reserveSession would incorrectly claim a SECOND session on top of the one still
  // marked used). If neither is possible (e.g. something else already claimed the
  // freed one in the meantime), the whole reopen aborts - the appointment stays in
  // its prior terminal status rather than becoming a "pending" appointment with
  // nothing (or the wrong thing) backing it, which is the correct failure mode here.

  // Coupon: a cancelled/rejected appointment never happened, so its coupon use goes back to the
  // customer (they can book again with it); reopening it spends the use again.
  // "no_show"/"completed" keep the use.
  const couponId = appointment.coupon?._id ?? appointment.coupon;
  const releasesCoupon = Boolean(couponId) && (nextStatus === "cancelled" || nextStatus === "rejected");
  const reclaimsCoupon = Boolean(couponId) && nextStatus === "pending" && (appointment.status === "cancelled" || appointment.status === "rejected");

  // The status is written only if it is still the one this decision was based on. Without that,
  // two simultaneous requests (double click, two tabs) would both apply their side effects -
  // e.g. "completed" twice would consume a second session of the same package.
  const writeStatus = async (session) => {
    const written = await appointmentRepo.updateAppointmentById(
      appointmentId,
      { status: nextStatus, ...extra },
      { session, expectedStatus: appointment.status }
    );
    if (!written) conflict("Termin je u međuvremenu izmenjen - osvežite stranicu i pokušajte ponovo");
    return written;
  };

  // Status, package session and coupon are written in ONE transaction, so they can't disagree:
  // if any step fails, none of them happens.
  let consumed = null;
  if (appointment.packagePurchase || releasesCoupon || reclaimsCoupon || reopensSlot || moveMoney) {
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        consumed = null; // the driver may run this callback again after a write conflict
        if (reopensSlot) await assertReopenSlotStillFree(appointment, { session });
        await writeStatus(session);
        if (moveMoney) await moveMoney(session);

        if (appointment.packagePurchase) {
          const purchaseId = appointment.packagePurchase;
          const variantId = appointment.variant.servicePackageId;
          if (nextStatus === "completed" || nextStatus === "no_show") {
            const purchase = await packagePurchaseService.commitSession(purchaseId, variantId, { session });
            consumed = { purchaseId, variantId, status: purchase?.status };
          } else if (nextStatus === "cancelled" || nextStatus === "rejected") {
            await packagePurchaseService.releaseSession(purchaseId, variantId, { session });
          } else if (nextStatus === "pending" && appointment.status === "no_show") {
            await packagePurchaseService.uncommitSession(purchaseId, variantId, { session });
          } else if (nextStatus === "pending") {
            await packagePurchaseService.reserveSession(purchaseId, variantId, { session });
          }
        }

        if (releasesCoupon) {
          await couponService.releaseCoupon(couponId, { appointmentId }, { session });
        } else if (reclaimsCoupon) {
          await couponService.reclaimCoupon(
            couponId,
            { userId: appointment.user?._id ?? appointment.user, appointmentId, discountAmount: appointment.discountApplied || 0 },
            { session }
          );
        }
      });
    } catch (error) {
      // reopening can lose the race for the slot to a new booking (unique employee+startTime index)
      if (error.code === 11000) badRequest("Termin se ne može ponovo otvoriti: termin je u međuvremenu zauzet");
      throw error;
    } finally {
      await session.endSession();
    }
    if (consumed) packagePurchaseService.emitSessionConsumed(consumed.purchaseId, consumed.variantId, consumed.status);
  } else {
    await writeStatus();
  }
  logInfo("Appointment status changed", { appointmentId, from: appointment.status, to: nextStatus, actorId, actorRole });

  // `silent`: bookkeeping listeners (commission, analytics) still run; mail/telegram/calendar skip it
  eventEmitter.emit("appointment:status_changed", { appointmentId, status: nextStatus, previousStatus: appointment.status, silent });

  const populated = await getPopulatedAppointment(appointmentId);
  return mapAppointment(populated, actorRole, "detail");
}

export async function confirmAppointment(appointmentId, actorId, actorRole) {
  return transitionStatus(appointmentId, "confirmed", actorId, actorRole, {
    confirmedBy: actorRole === "admin" ? "admin" : "employee",
    confirmedAt: new Date(),
  });
}

export async function rejectAppointment(appointmentId, reason, actorId, actorRole) {
  return transitionStatus(appointmentId, "rejected", actorId, actorRole, {
    rejectedBy: actorRole === "admin" ? "admin" : "employee",
    rejectedAt: new Date(),
    rejectionReason: reason || "",
  });
}

export async function cancelAppointment(appointmentId, reason, actorId, actorRole) {
  if (actorRole === "user") {
    const appointment = await appointmentRepo.findAppointmentById(appointmentId);
    if (!appointment) notFound("Termin");
    if (!canUserCancelAppointment(appointment.status, appointment.startTime)) {
      badRequest(`Termin se može otkazati najkasnije ${getBookingPolicy().userCancellationCutoffHours}h unapred`);
    }
  }

  return transitionStatus(appointmentId, "cancelled", actorId, actorRole, {
    cancelledBy: actorRole === "admin" ? "admin" : "user",
    cancelledAt: new Date(),
    cancellationReason: reason || "",
  });
}

/**
 * `paymentMethod` records what is still owed as paid now; without it the visit stays "to be collected".
 * `recordedBy` is the user account (for an employee, `actorId` is the employee record).
 * @param {any} appointmentId
 * @param {any} actorId
 * @param {string} actorRole
 * @param {{ paymentMethod?: string, recordedBy?: any }} [options]
 */
export async function completeAppointment(appointmentId, actorId, actorRole, { paymentMethod, recordedBy = null } = {}) {
  const method = paymentService.resolveMethod(paymentMethod);
  const moveMoney = method ? (session) => paymentService.settleRemaining("appointment", appointmentId, { method, recordedBy }, { session }) : null;
  return transitionStatus(appointmentId, "completed", actorId, actorRole, {}, { moveMoney });
}

export async function noShowAppointment(appointmentId, note, actorId, actorRole) {
  return transitionStatus(appointmentId, "no_show", actorId, actorRole, {
    noShowBy: actorRole === "admin" ? "admin" : "employee",
    noShowAt: new Date(),
    noShowNote: note || "",
  });
}

// Admin-only, per appointment-status-transitions.js's TRANSITIONS table (only
// "admin" has rejected/cancelled/no_show -> "pending" listed at all) - reinstates
// a mistakenly rejected/cancelled/no-show appointment. Clears the terminal-state
// fields the earlier transition set, since they'd otherwise describe a rejection/
// cancellation/no-show that no longer reflects the appointment's actual status.
// Package-session re-reservation is handled by transitionStatus's own
// packagePurchase branch (see its comment for the bug this closes) - not repeated
// here, so this stays a thin wrapper like its siblings above.
export async function reopenAppointment(appointmentId, actorId, actorRole) {
  return transitionStatus(appointmentId, "pending", actorId, actorRole, {
    confirmedBy: null,
    confirmedAt: null,
    rejectedBy: null,
    rejectedAt: null,
    rejectionReason: null,
    cancelledBy: null,
    cancelledAt: null,
    cancellationReason: null,
    noShowBy: null,
    noShowAt: null,
    noShowNote: null,
  });
}

export async function reassignAppointment(appointmentId, newEmployeeId, actorId) {
  if (!newEmployeeId) validationError("newEmployeeId");

  const appointment = await appointmentRepo.findAppointmentById(appointmentId);
  if (!appointment) notFound("Termin");

  // captured before the update below overwrites it - google-calendar.listener.js
  // needs to know which employee (and therefore which calendar) this appointment
  // is moving AWAY from, since an event can't be "moved" between calendars via a
  // patch call, only deleted from one and recreated on the other.
  const previousEmployeeId = appointment.employee ? appointment.employee.toString() : null;

  const newEmployeeDoc = await employeeService.getEmployeeByIdRaw(newEmployeeId);
  if (!newEmployeeDoc) notFound("Zaposleni");
  if (!isEmployeeWorkingAt(newEmployeeDoc, appointment.startTime, appointment.endTime)) {
    badRequest("Izabrani zaposleni ne radi u terminu ovog zakazivanja");
  }

  const overlapping = await appointmentRepo.findOverlappingAppointments(newEmployeeId, appointment.startTime, appointment.endTime, appointmentId);
  if (overlapping.length > 0) badRequest("Izabrani terapeut nije dostupan u ovom terminu");
  // (authoritative re-check happens again below, inside the transaction, under the schedule lock)

  // The dropdown the admin picks from (availability.service.js's
  // getEligibleEmployeeIdsForAppointment) already hides anyone with a SrediMe block at
  // this time, but that list can be stale by the time the form is submitted and an API
  // caller never sees it at all - so the write itself re-checks, same as a fresh booking does.
  if (await externalBusyIntervalService.hasOverlappingExternalInterval(newEmployeeId, appointment.startTime, appointment.endTime)) {
    badRequest("Izabrani terapeut ima zauzet termin u SrediMe kalendaru u ovom terminu");
  }

  // Reassigning WHO performs the appointment doesn't change WHAT resources it
  // occupies (still the same appointment, same time, same service) - so no
  // resource-capacity re-check is needed here, only the employee-overlap one
  // above.
  const employeeName = await employeeService.getEmployeeNameById(newEmployeeId);

  const updated = await runWithScheduleLock({ employeeIds: [newEmployeeId], days: lockDays(appointment.startTime, appointment.endTime) }, async (session) => {
    const stillFree = await appointmentRepo.findOverlappingAppointments(newEmployeeId, appointment.startTime, appointment.endTime, appointmentId, { session });
    if (stillFree.length > 0) badRequest("Izabrani terapeut nije dostupan u ovom terminu");
    return appointmentRepo.updateAppointmentById(appointmentId, {
    employee: newEmployeeId,
    employeeSnapshot: { name: employeeName },
    // `assignedTo` is what mapAppointment's "dodeljenTerapeut"/"dodelio"/"dodeljenU"
    // fields and the /admin/termini "unassigned" queue filter actually read - it
    // must be set to the same employee being assigned here, not left null, or the
    // admin detail page silently shows an empty "assigned therapist" despite
    // assignedBy/assignedAt being populated right below it.
    assignedTo: newEmployeeId,
    assignedBy: "admin",
    assignedAt: new Date(),
    }, { session });
  });

  logInfo("Appointment reassigned", { appointmentId, newEmployeeId, actorId });
  eventEmitter.emit("appointment:reassigned", { appointmentId, newEmployeeId: newEmployeeId.toString(), previousEmployeeId });
  const populated = await getPopulatedAppointment(updated._id);
  return mapAppointment(populated, "admin", "detail");
}

/**
 * Moves an existing appointment to a new start time - same employee, same
 * service/resources, only the window changes. Distinct action from
 * reassignAppointment (which changes WHO, not WHEN).
 *
 * Business rules (see appointment-cancellation.util.js for the actual checks):
 * - Tiered by how close we are to the CURRENT appointment's start time, for
 *   non-admin actors (admin bypasses this tier entirely - staff override):
 *     >= RESCHEDULE_CUTOFF_HOURS away  -> any future day/time
 *     RESCHEDULE_SAME_DAY_FLOOR_HOURS to RESCHEDULE_CUTOFF_HOURS -> same
 *       calendar day as the current appointment only
 *     < RESCHEDULE_SAME_DAY_FLOOR_HOURS -> not allowed at all
 * - The NEW time must have at least RESCHEDULE_MIN_LEAD_MINUTES of lead from
 *   right now for non-admin actors (a baseline sanity/prep-time floor so a
 *   customer or employee can't reschedule into the next few minutes). Admin
 *   bypasses this too, same as the tiered window above - staff override means
 *   staff can move a termin to whenever, including right now, for a genuine
 *   last-minute fix.
 * - The new window still has to clear the exact same availability checks a
 *   fresh booking would (employee's working hours, no overlap, resource
 *   capacity) - moving a slot doesn't get to skip the checks that created it,
 *   for any actor including admin, since those protect data integrity
 *   (no double-booking an employee or a resource), not just the customer.
 */
export async function rescheduleAppointment(appointmentId, newStartTime, actorId, actorRole) {
  if (!appointmentId) validationError("appointmentId");
  if (!newStartTime) validationError("newStartTime");

  const appointment = await appointmentRepo.findAppointmentById(appointmentId);
  if (!appointment) notFound("Termin");
  if (!canAccessAppointment(appointment, actorId, actorRole)) forbidden("Nemate pristup ovom terminu");

  if (!["pending", "confirmed"].includes(appointment.status)) {
    badRequest(`Termin sa statusom "${appointment.status}" se ne može pomeriti`);
  }

  // newStartTime arrives as a naive "YYYY-MM-DDTHH:mm" <input type="datetime-local">
  // string with no timezone info from all three callers (admin/user/employee
  // controllers) - zonedInputToUtcDate interprets it as Europe/Belgrade
  // wall-clock time, matching what the admin/user/employee actually saw and
  // picked on screen. Deliberately NOT `new Date(newStartTime)` - that parses
  // a timezone-less date-time string using the SERVER PROCESS's own local
  // time (UTC on this VPS), silently booking 1-2h later (CET/CEST) than
  // intended. Already-a-Date is passed through unchanged for any internal
  // caller that constructed the instant itself. See date.time.util.js.
  const newStart = newStartTime instanceof Date ? newStartTime : zonedInputToUtcDate(newStartTime);
  if (!newStart || isNaN(newStart.getTime())) badRequest("Neispravno novo vreme termina");

  // Salon-wide closed day (praznik, kolektivni godišnji odmor...) - the reschedule
  // path builds its own new-window checks below (working hours/overlap/resource
  // capacity) instead of going through availability.service.js's
  // getAvailableSlots/findAvailableEmployees, so isDateClosed was never consulted
  // here. Checked first, before even the actor-tiered lead-time/window rules,
  // and NOT gated behind `actorRole !== "admin"` like those are - same as the
  // working-hours/overlap/resource checks further down, a closed day protects
  // data integrity for every actor, admin included, not just the customer.
  if (isDateClosed(newStart)) badRequest("Ovaj datum je neradni dan.");

  // admin bypasses both the minimum-lead-time floor and the tiered window
  // below entirely (staff override) - everyone else gets checked against how
  // close we already are to the CURRENT appointment, and against a baseline
  // future-lead-time floor
  if (actorRole !== "admin") {
    if (!hasMinimumRescheduleLeadTime(newStart)) {
      badRequest(`Izabrano vreme mora biti bar ${getBookingPolicy().rescheduleMinLeadMinutes} minuta unapred`);
    }

    const window = getRescheduleWindow(appointment.status, appointment.startTime);

    if (window === "forbidden") {
      badRequest(`Termin se više ne može pomeriti - manje je od ${getBookingPolicy().rescheduleSameDayFloorHours}h do termina`);
    }

    if (window === "same_day_only" && !isSameCalendarDay(newStart, appointment.startTime)) {
      badRequest(`Kada je manje od ${getBookingPolicy().rescheduleCutoffHours}h do termina, novo vreme mora biti isti dan`);
    }
  }

  const newEnd = new Date(newStart.getTime() + appointment.variant.duration * 60000);

  if (appointment.employee) {
    const employeeDoc = await employeeService.getEmployeeByIdRaw(appointment.employee);
    if (!employeeDoc) notFound("Zaposleni");
    if (!isEmployeeWorkingAt(employeeDoc, newStart, newEnd)) {
      badRequest("Zaposleni ne radi u izabranom novom terminu");
    }

    const overlapping = await appointmentRepo.findOverlappingAppointments(appointment.employee, newStart, newEnd, appointmentId);
    if (overlapping.length > 0) badRequest("Izabrano novo vreme više nije dostupno, izaberite drugo");

    // SrediMe (external marketplace) blocks are not appointments of ours, so the overlap
    // query above can't see them - a fresh booking checks them (availability.service.js
    // findAvailableEmployees) and so must a move, otherwise rescheduling is a way around
    // the one check that protects against a SrediMe double-booking.
    if (await externalBusyIntervalService.hasOverlappingExternalInterval(appointment.employee, newStart, newEnd)) {
      badRequest("Izabrano novo vreme je zauzeto u SrediMe kalendaru zaposlenog, izaberite drugo");
    }
    if (await employeeTimeOffService.hasOverlappingTimeOff(appointment.employee, newStart, newEnd)) {
      badRequest("Zaposleni je označen kao nedostupan u novom terminu, izaberite drugo vreme");
    }
  }

  for (const { resource } of appointment.resources || []) {
    const resourceDoc = await resourceService.getResourceByIdRaw(resource);
    const capacity = resourceService.getEffectiveCapacity(resourceDoc);
    if (!capacity) badRequest("Resurs potreban za ovu uslugu trenutno nije dostupan");
    const resourceCount = await appointmentRepo.countOverlappingResourceAppointments(resource, newStart, newEnd, appointmentId);
    if (resourceCount >= capacity) badRequest("Izabrano novo vreme nije dostupno (resurs je zauzet), izaberite drugo");
  }

  let updated;
  try {
    // Authoritative re-check under the schedule lock: the checks above ran on a plain read and
    // can be stale by now (another booking for the same employee/resource may have landed).
    updated = await runWithScheduleLock(
      { employeeIds: [appointment.employee], resourceIds: (appointment.resources || []).map((r) => r.resource), days: lockDays(newStart, newEnd) },
      async (session) => {
        if (appointment.employee) {
          const clash = await appointmentRepo.findOverlappingAppointments(appointment.employee, newStart, newEnd, appointmentId, { session });
          if (clash.length > 0) badRequest("Izabrano novo vreme više nije dostupno, izaberite drugo");
          await assertSeatNotPromised(appointment.employee, newStart, newEnd, "Izabrano novo vreme više nije dostupno, izaberite drugo", { session, excludeId: appointmentId });
        } else if (newEnd > new Date()) {
          // still waiting for a therapist: somebody has to be able to take it at the new time too
          const available = await availabilityService.findAvailableEmployees(appointment.service, newStart, newEnd, { session, excludeId: appointmentId });
          if (!available.length) badRequest("Izabrano novo vreme više nije dostupno, izaberite drugo");
        }
        for (const { resource } of appointment.resources || []) {
          const resourceDoc = await resourceService.getResourceByIdRaw(resource);
          const capacity = resourceService.getEffectiveCapacity(resourceDoc);
          const used = await appointmentRepo.countOverlappingResourceAppointments(resource, newStart, newEnd, appointmentId, { session });
          if (!capacity || used >= capacity) badRequest("Izabrano novo vreme nije dostupno (resurs je zauzet), izaberite drugo");
        }
        return appointmentRepo.updateAppointmentById(appointmentId, { startTime: newStart, endTime: newEnd, ...remindersToRepeat(appointment.startTime, newStart) }, { session });
      }
    );
  } catch (error) {
    // same E11000 race-guard reasoning as bookAppointment - the unique
    // (employee, startTime) index is the final word if two changes collided
    if (error.code === 11000) badRequest("Izabrano novo vreme je upravo zauzeto, pokušajte ponovo");
    throw error;
  }

  logInfo("Appointment rescheduled", { appointmentId, oldStartTime: appointment.startTime, newStartTime: newStart, actorId, actorRole });
  eventEmitter.emit("appointment:rescheduled", { appointmentId, oldStartTime: appointment.startTime, newStartTime: newStart, actorRole });

  const populated = await getPopulatedAppointment(updated._id);
  return mapAppointment(populated, actorRole, "detail");
}

// Reminders already sent for the old time say nothing about the new one, so their "sent" marks are cleared.
// A customer reminder whose moment has already passed for the new time is not repeated: the reschedule
// email has just told them. The therapist's daily digests are per day, so they matter only on a new day.
function remindersToRepeat(oldStart, newStart, now = Date.now()) {
  const reset = {};
  if (newStart.getTime() === new Date(oldStart).getTime()) return reset;
  for (const { hoursBefore, sentAtField } of APPOINTMENT_REMINDER_WINDOWS) {
    if (newStart.getTime() > now + hoursBefore * 60 * 60 * 1000) reset[sentAtField] = null;
  }
  if (getZonedDateKey(newStart) !== getZonedDateKey(new Date(oldStart))) {
    reset.employeeEveningReminderSentAt = null;
    reset.employeeMorningReminderSentAt = null;
  }
  return reset;
}

// Written by google-calendar.listener.js after a successful push/move to Google
// Calendar - not part of the normal appointment lifecycle, so it deliberately
// skips getPopulatedAppointment/mapAppointment and doesn't emit any event of its
// own (nothing downstream needs to react to "the calendar id changed").
export async function setGoogleEventId(appointmentId, googleEventId) {
  if (!appointmentId) validationError("appointmentId");
  await appointmentRepo.updateAppointmentById(appointmentId, { googleEventId });
}

// Narrow raw getter for google-calendar.listener.js - googleEventId is never
// exposed on any mapped shape (it's sync-internal bookkeeping, not something any
// UI needs to show), so the mapped getAppointmentById can't be reused here.
export async function getGoogleEventId(appointmentId) {
  if (!appointmentId) return null;
  const appointment = await appointmentRepo.findAppointmentById(appointmentId);
  return appointment?.googleEventId || null;
}

export async function deleteAppointmentById(appointmentId, actorId) {
  if (!appointmentId) validationError("appointmentId");
  const appointment = await appointmentRepo.findAppointmentById(appointmentId);
  if (!appointment) notFound("Termin");

  // if this appointment still holds a reserved (not yet committed/released) package
  // session, give it back - otherwise the customer's package would show a phantom
  // reservation that can never be used or released (see package-purchase.service.js's
  // reserveSession/releaseSession/commitSession)
  const releasesSession = Boolean(appointment.packagePurchase) && (appointment.status === "pending" || appointment.status === "confirmed");
  // a hard-deleted appointment never happened either - give its coupon use back (idempotent: no-op if already released)
  const deletedCouponId = appointment.coupon?._id ?? appointment.coupon;

  const hasPayments = appointment.paidAmount > 0;
  if (releasesSession || deletedCouponId || hasPayments) {
    // one transaction, delete first: a second, simultaneous delete (or a status change in
    // between) finds nothing to delete and aborts before releasing anything twice
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        const deleted = await appointmentRepo.deleteAppointmentById(appointmentId, { session, expectedStatus: appointment.status });
        if (!deleted) conflict("Termin je u međuvremenu izmenjen - osvežite stranicu i pokušajte ponovo");
        if (releasesSession) {
          await packagePurchaseService.releaseSession(appointment.packagePurchase, appointment.variant.servicePackageId, { session });
        }
        if (hasPayments) {
          await paymentService.voidAllFor("appointment", appointment._id, { voidedBy: actorId, reason: "Termin obrisan" }, { session });
        }
        if (deletedCouponId) {
          await couponService.releaseCoupon(deletedCouponId, { appointmentId: appointment._id }, { session });
        }
      });
    } finally {
      await session.endSession();
    }
  } else {
    await appointmentRepo.deleteAppointmentById(appointmentId);
  }
  logInfo("Appointment deleted", { appointmentId, actorId });

  // Fired with employeeId/googleEventId captured above (the doc is gone by now,
  // so google-calendar.listener.js can't re-fetch it the way the other handlers
  // do) - without this, a hard-deleted appointment left its Google Calendar
  // event behind forever, silently blocking a slot nobody actually has anymore.
  eventEmitter.emit("appointment:deleted", {
    appointmentId,
    employeeId: appointment.employee ? appointment.employee.toString() : null,
    googleEventId: appointment.googleEventId || null,
  });

  return { success: true };
}

/**
 * Confirmed appointments due for a given reminder window, already mapped to the
 * same "user" detail shape the email templates already expect (see
 * appointment-confirmation.ejs's appointment.usluga/termin/terapeut fields) -
 * used by appointment-reminder-jobs.js.
 */
export async function findAppointmentsDueForReminder(sentAtField, windowHours) {
  const due = await appointmentRepo.findAppointmentsDueForReminder(sentAtField, windowHours);
  // "admin" (not "user") detail mapper - deliberately, not a copy-paste slip: the
  // "user" mapper is meant for showing an appointment back to the customer who
  // already owns it, so it never includes a korisnik.ime/korisnik.email field at
  // all (a user doesn't need their own contact info echoed to them). This job
  // needs to actually READ that contact info to send the reminder, so it needs
  // the "admin" shape, which does include it - see appointment.mapper.js's
  // mapAppointmentForAdminDetail vs mapAppointmentForUserDetail.
  return Promise.all(due.map((a) => getPopulatedAppointment(a._id).then((full) => mapAppointment(full, "admin", "detail"))));
}

export async function markReminderSent(appointmentId, sentAtField) {
  return appointmentRepo.updateAppointmentById(appointmentId, { [sentAtField]: new Date() });
}

/**
 * Tomorrow's/today's confirmed, not-yet-digested appointments, grouped by the
 * employee who's actually doing them and mapped to the same "employee short"
 * display shape (klijent/usluga) the employee-facing UI already uses (see
 * mapAppointmentForEmployeeShort) plus a bare `vreme` (time-only, not the full
 * date - the digest is already scoped to one specific day, so repeating that
 * day on every line would just be noise). Used by
 * jobs/employee-reminder-jobs.js's two digest runs.
 *
 * dayOffset: 0 = today (the 08:00 "danas" run), 1 = tomorrow (the 19:00
 * "sutra" run) - resolved against the Belgrade CALENDAR day via
 * getStartOfDayInZone/nextDayStartInZone, not a rolling 24h window, since
 * "tomorrow's appointments" has to mean the same literal day no matter what
 * minute the cron actually fires.
 *
 * Grouped by `employee || assignedTo` - same either/or as
 * canAccessAppointment/findBusyIntervals above (the customer's own pick vs a
 * system/admin assignment) - because either field can be the one actually
 * holding "who does this". An appointment with neither set (still pending
 * assignment) is silently dropped: there's nobody to send it to, and it'll
 * naturally get picked up by a later run once someone's assigned, since the
 * sentAt guard is still null.
 */
export async function findAppointmentsForEmployeeDigest(dayOffset, sentAtField) {
  const anchor = new Date(Date.now() + dayOffset * 24 * 60 * 60 * 1000);
  const dayStart = getStartOfDayInZone(anchor);
  const dayEnd = nextDayStartInZone(dayStart);
  const appointments = await appointmentRepo.findAppointmentsForEmployeeDigest(sentAtField, dayStart, dayEnd);

  const groupsByEmployeeId = new Map();
  for (const appointment of appointments) {
    const employee = appointment.employee || appointment.assignedTo;
    if (!employee || !employee._id) continue;

    const key = employee._id.toString();
    if (!groupsByEmployeeId.has(key)) groupsByEmployeeId.set(key, { employee, appointments: [] });
    groupsByEmployeeId.get(key).appointments.push({
      ...mapAppointment(appointment, "employee", "short"),
      vreme: formatTime(appointment.startTime),
      // kept only for the sort below - formatDateTime's Serbian "dd.mm.yyyy.
      // HH:mm" string (the mapper's `datum` field) doesn't round-trip through
      // `new Date()`, so sorting needs the real Date, not the display string.
      startTimeRaw: appointment.startTime,
    });
  }

  for (const group of groupsByEmployeeId.values()) {
    group.appointments.sort((a, b) => new Date(a.startTimeRaw) - new Date(b.startTimeRaw));
    group.appointments.forEach((a) => delete a.startTimeRaw);
  }

  return Array.from(groupsByEmployeeId.values());
}

/**
 * Bulk idempotency-guard update for the employee digest jobs - see
 * markReminderSent above for the single-appointment equivalent used by the
 * customer reminder job. A digest run touches many appointments (every
 * appointment across every employee that just got emailed) in one go, so this
 * goes straight to the repository's updateMany rather than looping
 * markReminderSent per appointment id.
 */
export async function markEmployeeDigestSent(appointmentIds, sentAtField) {
  return appointmentRepo.markAppointmentsDigestSent(appointmentIds, sentAtField);
}

export async function getEmployeeCompletedStatsByMonth(employeeId) {
  return appointmentRepo.sumCompletedByMonthForEmployee(employeeId);
}

export async function getEmployeeStatusCountsByMonth(employeeId) {
  return appointmentRepo.countByMonthAndStatusForEmployee(employeeId);
}

export async function getEmployeeTopServices(employeeId, from) {
  return appointmentRepo.topCompletedServicesForEmployee(employeeId, from);
}

/** How many appointments are still ahead (pending or confirmed). */
export async function countUpcomingForEmployee(employeeId, now = new Date()) {
  const result = await appointmentRepo.findAppointments({ filters: { employeeId, statusIn: ["pending", "confirmed"], dateFrom: now }, limit: 1 });
  return result.total;
}

export default {
  getEmployeeStatusCountsByMonth,
  getEmployeeTopServices,
  countUpcomingForEmployee,
  getEmployeeCompletedStatsByMonth,
  findAppointments,
  getAppointmentById,
  getAppointmentForCommission,
  listCompletedAppointmentIdsSince,
  getBusyIntervals,
  getUnassignedAppointments,
  getResourceBusyIntervals,
  hasOverlappingAppointment,
  countOverlappingResourceAppointments,
  bookAppointment,
  createManualAppointment,
  confirmAppointment,
  rejectAppointment,
  cancelAppointment,
  completeAppointment,
  noShowAppointment,
  reopenAppointment,
  reassignAppointment,
  rescheduleAppointment,
  deleteAppointmentById,
  setGoogleEventId,
  getGoogleEventId,
  findAppointmentsDueForReminder,
  markReminderSent,
  findAppointmentsForEmployeeDigest,
  markEmployeeDigestSent,
};