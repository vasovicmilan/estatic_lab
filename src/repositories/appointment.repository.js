import { Types } from "mongoose";
import Appointment from "../models/appointment.model.js";
import SchedulingLock from "../models/scheduling-lock.model.js";
import { buildAppointmentFilter } from "./filters/appointment.filter.js";
import { resolveLimit, resolveSkip, buildPaginationMeta } from "../utils/pagination.util.js";
import { getBookingPolicy } from "../config/runtime-settings.cache.js";
import { APP_TIMEZONE } from "../utils/date.time.util.js";

// statuses that actually hold a slot busy - cancelled/rejected appointments free the slot back up
const BLOCKING_STATUSES = ["pending", "confirmed"];
// Computed fresh on every call, not once at module load - booking policy is
// admin-editable now (see runtime-settings.cache.js), so a frozen constant
// here would mean a policy change only took effect after a server restart.
function bufferMs() {
  return getBookingPolicy().bufferMinutes * 60000;
}

function applyPopulate(query, populateFields = []) {
  for (const field of populateFields) {
    query = query.populate(field);
  }
  return query;
}

/**
 * Serializes concurrent bookings of the same employee/resource (see scheduling-lock.model.js).
 * MUST be called inside a transaction (`session`), BEFORE the overlap checks: the write makes
 * a competing transaction fail with a retryable WriteConflict instead of silently succeeding
 * on a stale snapshot. Keys are sorted so two transactions never lock in opposite order.
 */
export async function lockSchedules({ employeeIds = [], resourceIds = [], days = [] } = {}, { session } = {}) {
  if (!session) return; // outside a transaction a lock would protect nothing
  const keys = [
    ...employeeIds.filter(Boolean).map((id) => `employee:${id}`),
    ...resourceIds.filter(Boolean).map((id) => `resource:${id}`),
    ...days.filter(Boolean).map((day) => `day:${day}`),
  ];
  for (const key of [...new Set(keys)].sort()) {
    await SchedulingLock.updateOne({ _id: key }, { $inc: { version: 1 } }, { upsert: true, session });
  }
}

export async function createAppointment(data, { session } = {}) {
  const [appointment] = await Appointment.create([{ paidAmount: 0, ...data }], { session });
  return appointment;
}

export async function findAppointmentById(id, { populateFields = [], session } = {}) {
  let query = Appointment.findById(id).session(session || null);
  query = applyPopulate(query, populateFields);
  return query.lean();
}

export async function findAppointments({
  search = "",
  limit = 20,
  page = 1,
  filters = {},
  // overridable so a caller can ask for the oldest/soonest first instead of
  // the newest-date-first default - e.g. user.controller.js's own appointments()
  // needs upcoming sorted soonest-first (ascending) and past sorted
  // most-recent-first (descending) as two SEPARATE queries, not one combined
  // list - see user.presenter.js's groupAppointmentsByDate for why a single
  // combined list+pager used to split a same-day cluster of appointments
  // across two different pages
  sort = { startTime: -1, _id: -1 },
  populateFields = [
    { path: "user", select: "firstName lastName email phone" },
    { path: "service", select: "name slug" },
    { path: "employee", populate: { path: "userId", select: "firstName lastName" } },
    { path: "assignedTo", populate: { path: "userId", select: "firstName lastName" } },
  ],
  session,
} = {}) {
  const filter = buildAppointmentFilter({ search, ...filters });
  const resolvedLimit = resolveLimit(limit);
  const skip = resolveSkip(page, resolvedLimit);

  let query = Appointment.find(filter)
    .sort(sort)
    .skip(skip)
    .limit(resolvedLimit)
    .session(session || null);
  query = applyPopulate(query, populateFields);

  const [data, total] = await Promise.all([
    query.lean(),
    Appointment.countDocuments(filter).session(session || null),
  ]);

  return { data, ...buildPaginationMeta({ total, page, limit }) };
}

/**
 * Every busy interval for one employee within [rangeStart, rangeEnd), regardless of
 * whether they're the direct `employee` or the system-`assignedTo` therapist. This is
 * the direct input to the availability engine's slot-subtraction step - it returns the
 * raw list of {startTime, endTime}, not a boolean, so the caller can subtract many
 * intervals from the working-hours grid at once instead of querying per candidate slot.
 */
export async function findBusyIntervals(employeeId, rangeStart, rangeEnd, { session } = {}) {
  return Appointment.find({
    $or: [{ employee: employeeId }, { assignedTo: employeeId }],
    status: { $in: BLOCKING_STATUSES },
    startTime: { $lt: rangeEnd },
    endTime: { $gt: rangeStart },
  })
    .select("startTime endTime")
    .session(session || null)
    .lean();
}

/**
 * Active appointments nobody has been assigned to yet, overlapping [rangeStart, rangeEnd). They are on
 * no therapist's calendar, so the per-employee queries above never see them - see
 * availability.service.js's loadCapacityCheck for how they still hold a seat.
 */
export async function findUnassignedAppointments(rangeStart, rangeEnd, { excludeId = null, session } = {}) {
  const filter = {
    employee: null,
    assignedTo: null,
    status: { $in: BLOCKING_STATUSES },
    startTime: { $lt: rangeEnd },
    endTime: { $gt: rangeStart },
  };
  if (excludeId) filter._id = { $ne: excludeId };
  return Appointment.find(filter).select("service startTime endTime").session(session || null).lean();
}

/**
 * Every busy interval a RESOURCE (table/device/room) is occupied within
 * [rangeStart, rangeEnd), across ALL employees - this is what makes two
 * different employees who each individually look free unable to both book the
 * one thing they share. Mirrors findBusyIntervals' shape exactly so
 * availability.service.js can pad/subtract it the same way, just against a
 * resource instead of a person. Matching on "resources.resource" works against
 * ANY appointment holding this resource, regardless of how many other
 * resources (e.g. a paired device+table) that same appointment also holds.
 */
export async function findResourceBusyIntervals(resourceId, rangeStart, rangeEnd, { session } = {}) {
  if (!resourceId) return [];
  return Appointment.find({
    "resources.resource": resourceId,
    status: { $in: BLOCKING_STATUSES },
    startTime: { $lt: rangeEnd },
    endTime: { $gt: rangeStart },
  })
    .select("startTime endTime")
    .session(session || null)
    .lean();
}

/**
 * Write-time race guard - re-checked right before the transactional insert in case two
 * people booked the same slot within seconds of each other off the same availability list.
 * Requires a BOOKING_BUFFER_MINUTES gap on both sides of every existing appointment, not
 * just a literal non-overlap - matches the padding applied in availability.service.js so
 * a slot the visitor saw as free can never be rejected here (or vice versa).
 */
export async function findOverlappingAppointments(employeeId, startTime, endTime, excludeId = null, { session } = {}) {
  if (!employeeId) return [];
  const filter = {
    $or: [{ employee: employeeId }, { assignedTo: employeeId }],
    status: { $in: BLOCKING_STATUSES },
    startTime: { $lt: new Date(endTime.getTime() + bufferMs()) },
    endTime: { $gt: new Date(startTime.getTime() - bufferMs()) },
  };
  if (excludeId) filter._id = { $ne: excludeId };
  return Appointment.find(filter).session(session || null).lean();
}

/**
 * How many active appointments are currently occupying a resource in a window
 * that overlaps [startTime, endTime] (with the same booking buffer applied as
 * the employee check above). The caller compares this against the resource's
 * capacity - see appointment.service.js's bookAppointment and
 * availability.service.js. Counts rather than returns a boolean because,
 * unlike an employee, a resource can have capacity > 1. Called once per
 * required resource when a service needs more than one (see Service.resources).
 */
export async function countOverlappingResourceAppointments(resourceId, startTime, endTime, excludeId = null, { session } = {}) {
  if (!resourceId) return 0;
  const filter = {
    "resources.resource": resourceId,
    status: { $in: BLOCKING_STATUSES },
    startTime: { $lt: new Date(endTime.getTime() + bufferMs()) },
    endTime: { $gt: new Date(startTime.getTime() - bufferMs()) },
  };
  if (excludeId) filter._id = { $ne: excludeId };
  return Appointment.countDocuments(filter).session(session || null);
}

export async function findAppointmentsByUser(userId, options = {}) {
  const { populateFields, session, ...rest } = options;
  return findAppointments({
    ...rest,
    filters: { ...(rest.filters || {}), userId },
    populateFields: populateFields || [
      { path: "service", select: "name slug" },
      { path: "employee", populate: { path: "userId", select: "firstName lastName" } },
    ],
    session,
  });
}

export async function findAppointmentsByEmployee(employeeId, options = {}) {
  const { populateFields, session, ...rest } = options;
  return findAppointments({
    ...rest,
    filters: { ...(rest.filters || {}), employeeId },
    populateFields: populateFields || [
      { path: "user", select: "firstName lastName email" },
      { path: "service", select: "name" },
    ],
    session,
  });
}

// `expectedStatus` makes the write conditional: it only happens if the appointment is still in
// the status the caller read (and decided on). Otherwise nothing is written and null comes back.
export async function updateAppointmentById(id, updateData, { session, expectedStatus } = {}) {
  const filter = expectedStatus ? { _id: id, status: expectedStatus } : { _id: id };
  return Appointment.findOneAndUpdate(filter, updateData, { returnDocument: "after", runValidators: true, session }).lean();
}

export async function deleteAppointmentById(id, { session, expectedStatus } = {}) {
  const filter = expectedStatus ? { _id: id, status: expectedStatus } : { _id: id };
  return Appointment.findOneAndDelete(filter, { session }).lean();
}

export async function countAppointments(filters = {}, { session } = {}) {
  return Appointment.countDocuments(buildAppointmentFilter(filters)).session(session || null);
}

/**
 * Confirmed appointments starting within the next `windowHours` that haven't
 * had this particular reminder sent yet (`sentAtField` is null). Deliberately
 * a wide "anytime between now and the window edge" query rather than a narrow
 * slice matching the cron's own tick interval - if a cron run is ever missed
 * (deploy, restart, brief downtime), the next run still catches these instead
 * of silently skipping them forever, since the guard field is what prevents
 * duplicates, not the window's tightness. See appointment-reminder-jobs.js.
 */
export async function findAppointmentsDueForReminder(sentAtField, windowHours, { session } = {}) {
  const now = new Date();
  const windowEnd = new Date(now.getTime() + windowHours * 60 * 60 * 1000);
  return Appointment.find({
    status: "confirmed",
    startTime: { $gt: now, $lte: windowEnd },
    [sentAtField]: null,
  })
    .session(session || null)
    .lean();
}

/**
 * Confirmed appointments landing inside one literal calendar day
 * [dayStart, dayEnd) that haven't had this particular EMPLOYEE digest sent yet
 * (sentAtField null) - the query behind the employee daily digest crons (see
 * jobs/employee-reminder-jobs.js). Deliberately NOT a rolling
 * hours-before-now window like findAppointmentsDueForReminder above: "your
 * appointments for tomorrow" has to mean the same literal Belgrade calendar
 * day no matter what minute the 19:00/08:00 job happens to actually run, so
 * the caller passes exact bounds computed with date.time.util's
 * getStartOfDayInZone/nextDayStartInZone rather than an hours number.
 * Populates employee AND assignedTo (with each one's userId, for the
 * recipient's name/email) because either field can be the one actually
 * holding "who does this" - same either/or as findBusyIntervals/
 * canAccessAppointment elsewhere in this codebase (employee = customer-picked,
 * assignedTo = system/admin-assigned) - plus user/contactSnapshot and service
 * so the caller can read the client's name and the service name for the
 * digest line without a second query per appointment.
 */
export async function findAppointmentsForEmployeeDigest(sentAtField, dayStart, dayEnd, { session } = {}) {
  return Appointment.find({
    status: "confirmed",
    startTime: { $gte: dayStart, $lt: dayEnd },
    [sentAtField]: null,
  })
    .populate({ path: "employee", populate: { path: "userId", select: "firstName lastName email" } })
    .populate({ path: "assignedTo", populate: { path: "userId", select: "firstName lastName email" } })
    .populate({ path: "user", select: "firstName lastName email" })
    .populate({ path: "service", select: "name" })
    .session(session || null)
    .lean();
}

/**
 * Bulk-marks every appointment in `appointmentIds` as having had this
 * digest sent, in one round trip - a digest run can cover dozens of
 * appointments across many employees in a single tick, so looping
 * updateAppointmentById once per appointment (like the single-reminder
 * customer job does, where a "batch" is realistically a handful of rows)
 * would be needless DB round trips here. `$set` (not a full replace) so this
 * never touches any other field on these documents.
 */
export async function markAppointmentsDigestSent(appointmentIds, sentAtField, { session } = {}) {
  if (!appointmentIds || appointmentIds.length === 0) return { matchedCount: 0, modifiedCount: 0 };
  return Appointment.updateMany(
    { _id: { $in: appointmentIds } },
    { $set: { [sentAtField]: new Date() } },
    { session }
  );
}

export default {
  sumCompletedByMonthForEmployee,
  countByMonthAndStatusForEmployee,
  topCompletedServicesForEmployee,
  findCompletedAppointmentIdsSince,
  createAppointment,
  lockSchedules,
  findAppointmentById,
  findAppointments,
  findBusyIntervals,
  findUnassignedAppointments,
  findResourceBusyIntervals,
  findOverlappingAppointments,
  countOverlappingResourceAppointments,
  findAppointmentsByUser,
  findAppointmentsByEmployee,
  updateAppointmentById,
  deleteAppointmentById,
  countAppointments,
  findAppointmentsDueForReminder,
  findAppointmentsForEmployeeDigest,
  markAppointmentsDigestSent,
}

// completed appointments one employee performed, summed per calendar month of the appointment itself.
// `charged` is what the customer paid at the appointment; package-covered visits have finalPrice 0 (the
// money came in when the package was sold), so they are counted separately in `fromPackage`.
export async function sumCompletedByMonthForEmployee(employeeId, { session } = {}) {
  return Appointment.aggregate([
    { $match: { employee: new Types.ObjectId(employeeId), status: "completed" } },
    {
      $group: {
        _id: { $dateToString: { format: "%Y-%m", date: "$startTime", timezone: APP_TIMEZONE } },
        count: { $sum: 1 },
        charged: { $sum: { $ifNull: ["$finalPrice", 0] } },
        fromPackage: { $sum: { $cond: [{ $ifNull: ["$packagePurchase", false] }, 1, 0] } },
      },
    },
    { $project: { _id: 0, month: "$_id", count: 1, charged: 1, fromPackage: 1 } },
  ]).session(session || null);
}

/** [{ month, status, count }] - one employee's appointments per month of the appointment and status. */
export async function countByMonthAndStatusForEmployee(employeeId) {
  return Appointment.aggregate([
    { $match: { employee: new Types.ObjectId(employeeId) } },
    { $group: { _id: { month: { $dateToString: { format: "%Y-%m", date: "$startTime", timezone: APP_TIMEZONE } }, status: "$status" }, count: { $sum: 1 } } },
    { $project: { _id: 0, month: "$_id.month", status: "$_id.status", count: 1 } },
  ]);
}

/** [{ name, count }] - the services one employee completed most since `from`. */
export async function topCompletedServicesForEmployee(employeeId, from, { limit = 8 } = {}) {
  return Appointment.aggregate([
    { $match: { employee: new Types.ObjectId(employeeId), status: "completed", startTime: { $gte: from } } },
    { $group: { _id: "$service", count: { $sum: 1 } } },
    { $sort: { count: -1, _id: 1 } },
    { $limit: limit },
    { $lookup: { from: "services", localField: "_id", foreignField: "_id", as: "service" } },
    { $project: { _id: 0, name: { $ifNull: [{ $arrayElemAt: ["$service.name", 0] }, "Obrisana usluga"] }, count: 1 } },
  ]);
}

// commission safety net (see commission.service.js recordMissingCommissions): completed appointments that
// could carry a commission (an employee and/or a coupon) touched since `since`
export async function findCompletedAppointmentIdsSince(since, { limit = 2000 } = {}) {
  const rows = await Appointment.find({ status: "completed", updatedAt: { $gte: since }, $or: [{ employee: { $ne: null } }, { coupon: { $ne: null } }] })
    .select("_id")
    .sort({ updatedAt: 1 })
    .limit(limit)
    .lean();
  return rows.map((r) => r._id);
}
