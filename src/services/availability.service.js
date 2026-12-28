import employeeService from "./employee.service.js";
import appointmentService from "./appointment.service.js";
import externalBusyIntervalService from "./external-busy-interval.service.js";
import employeeTimeOffService from "./employee-time-off.service.js";
import serviceService from "./service.service.js";
import resourceService from "./resource.service.js";
import { validationError, badRequest } from "../utils/error.util.js";
import { getBookingPolicy, isDateClosed } from "../config/runtime-settings.cache.js";
import { timeStringToDate, isEmployeeWorkingAt, dayOfWeek } from "../utils/working-hours.util.js";
import { hasMinimumBookingLeadTime } from "../utils/appointment-cancellation.util.js";
import { buildCapacityCheck } from "../utils/unassigned-capacity.util.js";
import { getZonedComponents, getStartOfDayInZone, getEndOfDayInZone } from "../utils/date.time.util.js";

// Computed fresh from the cache on every call, not once at module load -
// booking policy is admin-editable now (see runtime-settings.cache.js), so a
// frozen constant here would mean a policy change only took effect after a
// server restart, silently. The cache read itself is a plain object property
// lookup, not a DB call, so calling this per-use has no real cost.
function bufferMs() {
  return getBookingPolicy().bufferMinutes * 60000;
}
function gridMs() {
  return getBookingPolicy().slotGridMinutes * 60000;
}

// Was `new Date(date); start.setHours(0,0,0,0)` - setHours() operates in the
// SERVER PROCESS's own timezone (UTC on this VPS), so "start of day" was
// silently computed as UTC midnight, not Belgrade midnight - shifting the
// whole day's slot-generation window by 1-2h and, worse, sometimes pulling
// in slots that actually belong to the adjacent calendar day in Belgrade.
// Was hand-rolled here with getZonedComponents+zonedComponentsToUtcDate -
// now just the shared getStartOfDayInZone/getEndOfDayInZone (added to
// date.time.util.js so the admin dashboard, employee dashboard, and audit
// log/order/appointment date filters can all share the exact same day-
// boundary logic instead of each reimplementing it).
function dayBounds(date) {
  return { start: getStartOfDayInZone(date), end: getEndOfDayInZone(date) };
}

/**
 * Subtracts busy intervals from one working-hour interval, returning the free
 * sub-intervals that remain. Both inputs are {start, end} Date pairs.
 */
function subtractBusyIntervals(freeInterval, busyIntervals) {
  let remaining = [freeInterval];

  for (const busy of busyIntervals) {
    const next = [];
    for (const interval of remaining) {
      // no overlap - interval survives untouched
      if (busy.end <= interval.start || busy.start >= interval.end) {
        next.push(interval);
        continue;
      }
      // overlap - keep the piece(s) of `interval` not covered by `busy`
      if (busy.start > interval.start) {
        next.push({ start: interval.start, end: new Date(Math.min(busy.start, interval.end)) });
      }
      if (busy.end < interval.end) {
        next.push({ start: new Date(Math.max(busy.end, interval.start)), end: interval.end });
      }
    }
    remaining = next;
  }

  return remaining;
}

/**
 * Rounds a Date up to the next SLOT_GRID_MINUTES boundary (relative to local
 * midnight, so it lines up with the HH:MM working-hour strings regardless of
 * timezone offset), e.g. 09:07 -> 09:30, 09:30 -> 09:30 (already aligned).
 */
function ceilToGrid(date) {
  const slotGridMinutes = getBookingPolicy().slotGridMinutes;
  // Grid alignment (":00, :30...") has to be judged against Belgrade wall-clock
  // hour/minute - was rounded.getHours()/getMinutes(), the SERVER PROCESS's own
  // timezone (UTC here), which round-tripped every slot to the wrong grid mark
  // entirely (e.g. a Belgrade 15:07 - UTC 13:07 in summer - rounds differently
  // than intended once "07 minutes past the hour" is being read from the wrong
  // hour). Seconds/milliseconds are unaffected by whole-hour zone offsets, so
  // those stay read directly from the instant (via UTC accessors, so this
  // never silently depends on the server's own configured OS timezone either).
  const { hour, minute } = getZonedComponents(date);
  const totalMinutes = hour * 60 + minute;
  const remainder = totalMinutes % slotGridMinutes;
  const hasSubMinutePart = date.getUTCSeconds() > 0 || date.getUTCMilliseconds() > 0;

  if (remainder === 0 && !hasSubMinutePart) return new Date(date);

  const minutesToAdd = remainder === 0 ? slotGridMinutes : slotGridMinutes - remainder;
  // Advancing by a plain millisecond offset (rather than reconstructing wall-clock
  // components and re-converting) sidesteps day-rollover entirely and is safe for
  // an increment this small - correct even across a DST transition instant itself,
  // which reconstructing components could get wrong at exactly the ambiguous hour.
  return new Date(date.getTime() + minutesToAdd * 60000);
}

/**
 * Steps through a free interval on the fixed SLOT_GRID_MINUTES grid, offering
 * a start time wherever a full `durationMinutes` booking still fits before the
 * interval ends - independent of the service's own duration, so start times
 * always land on a clean grid mark (09:00, 09:30, 10:00...) rather than
 * drifting by whatever the service happens to last.
 */
function sliceIntoSlots(interval, durationMinutes) {
  const slots = [];
  const durationMs = durationMinutes * 60000;
  let cursor = ceilToGrid(interval.start);

  while (cursor.getTime() + durationMs <= interval.end.getTime()) {
    const slotEnd = new Date(cursor.getTime() + durationMs);
    slots.push({ startTime: new Date(cursor), endTime: slotEnd });
    cursor = new Date(cursor.getTime() + gridMs());
  }

  return slots;
}

async function getEmployeeFreeSlotsForDay(employee, date, durationMinutes) {
  const weekday = dayOfWeek(date);
  const workingHoursEntry = (employee.workingHours || []).find((wh) => wh.day === weekday);
  if (!workingHoursEntry || !workingHoursEntry.slots?.length) return [];

  const { start: dayStart, end: dayEnd } = dayBounds(date);
  const [busyRaw, externalBusyRaw, timeOffRaw] = await Promise.all([
    appointmentService.getBusyIntervals(employee._id, dayStart, dayEnd),
    externalBusyIntervalService.getExternalBusyIntervals(employee._id, dayStart, dayEnd),
    employeeTimeOffService.getTimeOffIntervals(employee._id, dayStart, dayEnd),
  ]);
  // pad every existing appointment by the required buffer on both sides before
  // subtracting - this is what actually keeps a gap before/after each appointment,
  // not just prevents literal overlap. Matches the buffer applied at write time in
  // findOverlappingAppointments (appointment.repository.js).
  //
  // External (SrediMe) intervals get the same buffer treatment for consistency,
  // even though they weren't created through our own booking flow - there's no
  // reason a SrediMe-booked appointment should butt right up against one booked
  // directly, if the buffer's whole point is giving the employee breathing room
  // between clients.
  const busyIntervals = [...busyRaw, ...externalBusyRaw].map((a) => ({
    start: new Date(new Date(a.startTime).getTime() - bufferMs()),
    end: new Date(new Date(a.endTime).getTime() + bufferMs()),
  }));
  // Employee-entered time off (godisnji, bolovanje, sajam...) is a hard block, so
  // it is subtracted as-is, with no booking buffer around it.
  for (const t of timeOffRaw) busyIntervals.push({ start: new Date(t.startTime), end: new Date(t.endTime) });

  const allSlots = [];
  for (const workSlot of workingHoursEntry.slots) {
    const workInterval = { start: timeStringToDate(date, workSlot.from), end: timeStringToDate(date, workSlot.to) };
    const freeSubIntervals = subtractBusyIntervals(workInterval, busyIntervals);
    for (const free of freeSubIntervals) {
      allSlots.push(...sliceIntoSlots(free, durationMinutes));
    }
  }

  return allSlots.map((s) => ({ ...s, employeeId: employee._id.toString() }));
}

// Each entry in service.resources can arrive as a raw ObjectId or a populated
// doc depending on how it was queried - same normalization service.mapper.js's
// getResourceIds already does, needed again here since availability reads the
// raw (unmapped) service shape. Returns the full list, since a service can
// require more than one resource pool at once (see Service.resources).
function resolveResourceIds(service) {
  if (!service?.resources || !Array.isArray(service.resources)) return [];
  return service.resources.map((r) => (typeof r === "object" ? r._id?.toString() : r?.toString())).filter(Boolean);
}

/**
 * Every interval a resource is occupied on the given day, padded by the same
 * booking buffer as employee busy intervals - the direct input to
 * countOverlaps() below. Fetched once per day per resource (not once per
 * candidate slot), since it's shared across every employee being checked.
 */
async function getResourceBusyIntervalsForDay(resourceId, date) {
  const { start: dayStart, end: dayEnd } = dayBounds(date);
  const busyRaw = await appointmentService.getResourceBusyIntervals(resourceId, dayStart, dayEnd);
  return busyRaw.map((a) => ({
    start: new Date(new Date(a.startTime).getTime() - bufferMs()),
    end: new Date(new Date(a.endTime).getTime() + bufferMs()),
  }));
}

function countOverlaps(intervals, slot) {
  let count = 0;
  for (const interval of intervals) {
    if (interval.start < slot.endTime && interval.end > slot.startTime) count += 1;
  }
  return count;
}

/**
 * Loads the unassigned appointments of the day(s) around a window and returns
 * canTake(employeeId, start, end) - see unassigned-capacity.util.js. An appointment waiting for the
 * admin to pick a therapist still needs one of them, so a new booking is only allowed when the
 * remaining therapists can cover everything that is already waiting.
 */
export async function loadCapacityCheck(startTime, endTime, { session, excludeId = null } = {}) {
  // a term that is over holds no seat - staff may still log or reopen it
  if (endTime <= new Date()) return () => true;

  const rangeStart = dayBounds(startTime).start;
  const rangeEnd = dayBounds(endTime).end;
  const unassigned = await appointmentService.getUnassignedAppointments(rangeStart, rangeEnd, { session, excludeId });
  if (!unassigned.length) return () => true;

  const buffer = bufferMs();
  const employeesByService = new Map();
  for (const serviceId of new Set(unassigned.map((a) => String(a.service)))) {
    employeesByService.set(serviceId, await employeeService.findEmployeesByServiceRaw(serviceId, { session }));
  }

  const busyByEmployee = new Map();
  for (const employee of [...employeesByService.values()].flat()) {
    const employeeId = String(employee._id);
    if (busyByEmployee.has(employeeId)) continue;
    const own = await appointmentService.getBusyIntervals(employeeId, rangeStart, rangeEnd, { session });
    const external = await externalBusyIntervalService.getExternalBusyIntervals(employeeId, rangeStart, rangeEnd);
    const timeOff = await employeeTimeOffService.getTimeOffIntervals(employeeId, rangeStart, rangeEnd);
    const pad = (interval, gap) => ({ start: new Date(interval.startTime).getTime() - gap, end: new Date(interval.endTime).getTime() + gap });
    busyByEmployee.set(employeeId, [...[...own, ...external].map((i) => pad(i, buffer)), ...timeOff.map((i) => pad(i, 0))]);
  }

  const waiting = unassigned.map((a) => {
    const start = new Date(a.startTime).getTime();
    const end = new Date(a.endTime).getTime();
    const options = employeesByService
      .get(String(a.service))
      .filter((employee) => isEmployeeWorkingAt(employee, new Date(start), new Date(end)))
      .map((employee) => String(employee._id))
      .filter((employeeId) => !busyByEmployee.get(employeeId).some((busy) => busy.start < end && busy.end > start));
    return { start, end, options };
  });

  const canTake = buildCapacityCheck(waiting, buffer);
  return (employeeId, start, end) => canTake(String(employeeId), new Date(start).getTime(), new Date(end).getTime());
}

/**
 * Removes any candidate slot where at least one required resource would
 * already be at capacity - this is what makes two employees who are each
 * individually free unable to both be offered the one table/device they
 * share, AND what makes a service needing several resources at once (e.g. a
 * device + a table) only offer a slot when ALL of them have room. A slot
 * survives only if, for every {intervals, capacity} pair, fewer than
 * `capacity` existing bookings overlap it - regardless of which employee is
 * being considered for that slot.
 */
function filterSlotsByResourceCapacity(slots, resourceConstraints) {
  return slots.filter((slot) =>
    resourceConstraints.every(({ busyIntervals, capacity }) => countOverlaps(busyIntervals, slot) < capacity)
  );
}

/**
 * Returns available slots for a service variant on a given day.
 * - `employeeId` given: slots for that one employee only.
 * - `employeeId` omitted: slots merged across every employee who can perform the
 *   service, deduplicated by start time (so "9:00, 9:30, 10:00..." shows once even if
 *   multiple therapists are free then) - each entry keeps the list of employee ids
 *   actually free at that time, for auto-assignment at booking time.
 *
 * If the service requires shared resources (see Service.resources/Resource
 * model), a slot is only ever offered when the employee AND EVERY required
 * resource are free - an employee being free is no longer sufficient on its
 * own once a service needs a table/device (or several) someone else might be
 * using at the same time.
 */
export async function getAvailableSlots({ serviceId, servicePackageId, employeeId = null, date }) {
  if (!serviceId) validationError("serviceId");
  if (!servicePackageId) validationError("servicePackageId");
  if (!date) validationError("date");

  const targetDate = date instanceof Date ? date : new Date(date);
  if (isNaN(targetDate.getTime())) badRequest("Neispravan datum");
  // Was `new Date(new Date().setHours(0,0,0,0))` - server-local (UTC) midnight,
  // not Belgrade midnight. Reuses dayBounds' own Belgrade-correct "start of
  // today" so this comparison agrees with the same day boundary the rest of
  // the slot-generation pipeline uses.
  const { start: todayStart } = dayBounds(new Date());
  if (targetDate < todayStart) badRequest("Ne možete zakazati termin u prošlosti");

  // Salon-wide closed day (praznik, kolektivni godišnji odmor...) - see
  // site-settings.model.js's ClosedDateSchema/runtime-settings.cache.js's
  // isDateClosed. This is a hard override checked ONCE here, before looking
  // at a single employee's own Employee.workingHours, rather than inside
  // getEmployeeFreeSlotsForDay per employee - same end result (nobody has
  // any slots that day) but one cheap in-memory cache read per request
  // instead of one per employee. Individual employee schedules are
  // deliberately never consulted here; a closed day means nobody, regardless
  // of who would otherwise be on shift.
  if (isDateClosed(targetDate)) return [];

  const { variant, service } = await serviceService.getActiveVariant(serviceId, servicePackageId);

  const candidates = employeeId
    ? [await employeeService.getEmployeeByIdRaw(employeeId)].filter(Boolean)
    : await employeeService.findEmployeesByServiceRaw(serviceId);

  if (!candidates.length) return [];

  const perEmployeeSlots = await Promise.all(
    candidates.map((employee) => getEmployeeFreeSlotsForDay(employee, targetDate, variant.duration))
  );

  let flat = perEmployeeSlots.flat();

  // seats already promised to appointments that are still waiting for a therapist
  if (flat.length) {
    const { start: dayStart, end: dayEnd } = dayBounds(targetDate);
    const canTake = await loadCapacityCheck(dayStart, dayEnd);
    flat = flat.filter((slot) => canTake(slot.employeeId, slot.startTime, slot.endTime));
  }

  // Working-hours slot generation is date-only (it doesn't know what time "now" is),
  // so a same-day request run at, say, 14:00 would otherwise still offer a 09:00 slot
  // as free just because nothing had been booked into it. This is the one place that
  // actually knows the current moment, so it's the right place to drop anything whose
  // start has already passed - applies harmlessly to future dates too, since every
  // slot on a future day already starts after `now`.
  // Also enforces the minimum booking notice (bookingMinLeadMinutes, default 60) - before this,
  // at 11:51 the 12:00 slot was still offered even though nobody can arrive in 9 minutes.
  const now = new Date();
  flat = flat.filter((slot) => slot.startTime > now && hasMinimumBookingLeadTime(slot.startTime, now));

  const resourceIds = resolveResourceIds(service);
  if (resourceIds.length) {
    const resources = await Promise.all(resourceIds.map((id) => resourceService.getResourceByIdRaw(id)));
    const anyUnavailable = resources.some((r) => !resourceService.getEffectiveCapacity(r));
    if (anyUnavailable) {
      // at least one required resource is deactivated or missing entirely -
      // nothing can be offered, since EVERY required resource must have room
      flat = [];
    } else {
      const resourceConstraints = await Promise.all(
        resourceIds.map(async (id, i) => ({
          capacity: resourceService.getEffectiveCapacity(resources[i]),
          busyIntervals: await getResourceBusyIntervalsForDay(id, targetDate),
        }))
      );
      flat = filterSlotsByResourceCapacity(flat, resourceConstraints);
    }
  }

  if (employeeId) {
    return flat.sort((a, b) => a.startTime - b.startTime);
  }

  // merge by identical start time across employees
  const byStart = new Map();
  for (const slot of flat) {
    const key = slot.startTime.toISOString();
    if (!byStart.has(key)) {
      byStart.set(key, { startTime: slot.startTime, endTime: slot.endTime, employeeIds: [slot.employeeId] });
    } else {
      byStart.get(key).employeeIds.push(slot.employeeId);
    }
  }

  return [...byStart.values()].sort((a, b) => a.startTime - b.startTime);
}

/**
 * Write-time resolution - given a chosen start time, returns EVERY employee who is
 * (still) actually free right now, not just the first one found. This is what lets
 * the caller (bookAppointment) tell "there's exactly one option, just assign it" apart
 * from "there's a real choice between several employees, an admin should pick" -
 * collapsing to just the first candidate would silently auto-assign even when a
 * genuine business decision was being deferred. Used both as the pre-transaction
 * check and, with `session`, as the final source of truth inside the booking
 * transaction, since the slot list the visitor saw may be a few seconds stale.
 *
 * "Free" requires BOTH: scheduled to work this exact window (isEmployeeWorkingAt) AND
 * no conflicting appointment. Checking only the second one used to be the bug: an
 * employee with a 10-6 shift has, by definition, no appointments booked at 8am, which
 * made an 8am slot look "free" for them by conflict-checking alone even though they
 * aren't clocked in yet. getEmployeeFreeSlotsForDay (the read path a visitor actually
 * sees slots from) already got this right by construction; this now matches it.
 *
 * When `resources` (an array of {resourceId, capacity} pairs) is given, EVERY one of
 * them is checked FIRST: if any is already at capacity, no employee can help (the
 * bottleneck isn't a person), so this returns [] without even looking at candidates.
 */
export async function findAvailableEmployees(serviceId, startTime, endTime, { session, resources = [], excludeId = null } = {}) {
  // Same salon-wide closed-day override as getAvailableSlots above - checked
  // here too since this is the FINAL source of truth the booking transaction
  // actually trusts (the slot list a visitor saw may be a few seconds stale),
  // so a request racing a just-added closed date must still be rejected here,
  // not just filtered out of the earlier read-path list.
  if (isDateClosed(startTime)) return [];

  for (const { resourceId, capacity } of resources) {
    const resourceCount = await appointmentService.countOverlappingResourceAppointments(resourceId, startTime, endTime, { session });
    if (!capacity || resourceCount >= capacity) return [];
  }

  const candidates = await employeeService.findEmployeesByServiceRaw(serviceId, { session });
  const onShift = candidates.filter((employee) => isEmployeeWorkingAt(employee, startTime, endTime));

  const checks = await Promise.all(
    onShift.map(async (employee) => {
      const [hasOwnOverlap, hasExternalOverlap, hasTimeOff] = await Promise.all([
        appointmentService.hasOverlappingAppointment(employee._id, startTime, endTime, { session }),
        externalBusyIntervalService.hasOverlappingExternalInterval(employee._id, startTime, endTime),
        employeeTimeOffService.hasOverlappingTimeOff(employee._id, startTime, endTime),
      ]);
      return { employee, isFree: !hasOwnOverlap && !hasExternalOverlap && !hasTimeOff };
    })
  );
  const free = checks.filter((c) => c.isFree).map((c) => c.employee);
  if (!free.length) return free;
  const canTake = await loadCapacityCheck(startTime, endTime, { session, excludeId });
  return free.filter((employee) => canTake(employee._id, startTime, endTime));
}

/**
 * Employee IDs eligible to be (re)assigned to an EXISTING appointment - capable
 * of the service, scheduled to work its exact time window, and not
 * double-booked elsewhere at that time. `excludeAppointmentId` is the
 * appointment being reassigned itself: without excluding it, the employee it's
 * currently assigned to would show up as "conflicting" with their own
 * appointment and get wrongly filtered out.
 *
 * Built for the admin appointment-detail reassignment dropdown, so it only
 * ever offers choices that would actually pass reassignAppointment's own
 * validation, instead of listing every employee capable of the service and
 * letting the admin discover which ones are actually valid by trial and
 * error (a select that lets you choose someone who isn't even on shift is
 * worse than no dropdown at all).
 */
export async function getEligibleEmployeeIdsForAppointment(serviceId, startTime, endTime, excludeAppointmentId = null) {
  const candidates = await employeeService.findEmployeesByServiceRaw(serviceId);
  const onShift = candidates.filter((employee) => isEmployeeWorkingAt(employee, startTime, endTime));

  const checks = await Promise.all(
    onShift.map(async (employee) => {
      const [hasOwnOverlap, hasExternalOverlap, hasTimeOff] = await Promise.all([
        appointmentService.hasOverlappingAppointment(employee._id, startTime, endTime, { excludeId: excludeAppointmentId }),
        externalBusyIntervalService.hasOverlappingExternalInterval(employee._id, startTime, endTime),
        employeeTimeOffService.hasOverlappingTimeOff(employee._id, startTime, endTime),
      ]);
      return { id: employee._id.toString(), isFree: !hasOwnOverlap && !hasExternalOverlap && !hasTimeOff };
    })
  );
  return checks.filter((c) => c.isFree).map((c) => c.id);
}

export default { getAvailableSlots, findAvailableEmployees, loadCapacityCheck, getEligibleEmployeeIdsForAppointment };