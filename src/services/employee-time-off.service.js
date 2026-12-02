import timeOffRepo from "../repositories/employee-time-off.repository.js";
import appointmentRepo from "../repositories/appointment.repository.js";
import employeeService from "./employee.service.js";
import { TIME_OFF_REASONS } from "../models/employee-time-off.model.js";
import { validationError, notFound, forbidden, badRequest } from "../utils/error.util.js";
import { zonedInputToUtcDate, getStartOfDayInZone, nextDayStartInZone, formatDateTime, utcDateToZonedInputValue } from "../utils/date.time.util.js";
import { logInfo } from "../utils/logger.util.js";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
// guard against a typo like year 2062 silently blocking an employee forever
const MAX_PERIOD_DAYS = 400;

export const REASON_LABELS = {
  godisnji: "Godišnji odmor",
  bolovanje: "Bolovanje",
  sajam: "Sajam / poslovni put",
  obuka: "Obuka",
  licno: "Lični razlog",
  ostalo: "Ostalo",
};

/**
 * Busy intervals for availability math - same {startTime, endTime} shape as
 * appointmentService.getBusyIntervals, but intentionally NOT padded with the
 * booking buffer by the caller: it is a hard block, not an appointment.
 */
export async function getTimeOffIntervals(employeeId, rangeStart, rangeEnd) {
  return timeOffRepo.findByEmployeeAndRange(employeeId, rangeStart, rangeEnd);
}

// Final-source-of-truth check used at booking / reschedule / reassignment time.
export async function hasOverlappingTimeOff(employeeId, startTime, endTime) {
  return timeOffRepo.existsOverlapping(employeeId, startTime, endTime);
}

function toView(row) {
  const employeeUser = row.employee?.userId;
  return {
    id: row._id.toString(),
    zaposleniId: (row.employee?._id || row.employee)?.toString(),
    zaposleni: employeeUser ? `${employeeUser.firstName || ""} ${employeeUser.lastName || ""}`.trim() : null,
    pocetak: formatDateTime(row.startTime),
    kraj: formatDateTime(row.endTime),
    cioDan: row.allDay,
    razlog: REASON_LABELS[row.reason] || REASON_LABELS.ostalo,
    razlogRaw: row.reason,
    napomena: row.note || "",
    uneo: row.createdByRole === "admin" ? "Admin" : "Zaposleni",
  };
}

export async function listUpcoming({ employeeId = null, limit = 100 } = {}) {
  const rows = await timeOffRepo.findUpcoming({ employeeId, limit });
  return rows.map(toView);
}

// Appointments that already sit inside the period. Returned so the UI can warn;
// nothing is cancelled or moved here - that stays a human decision.
async function findConflictingAppointments(employeeId, start, end) {
  const candidates = await appointmentRepo.findOverlappingAppointments(employeeId, start, end);
  return candidates
    .filter((a) => a.startTime < end && a.endTime > start)
    .map((a) => ({ id: a._id.toString(), pocetak: formatDateTime(a.startTime) }));
}

/**
 * Creates a not-available period.
 *  - whole days:  dateFrom..dateTo (inclusive), no timeFrom/timeTo
 *  - some hours:  dateFrom === dateTo, with timeFrom + timeTo
 * `actor` is { userId, role: "employee" | "admin" } - an employee can only ever
 * create for their own employee record (enforced here, not just in the route).
 */
export async function createTimeOff({ employeeId, dateFrom, dateTo, timeFrom, timeTo, reason = "ostalo", note, actor }) {
  if (!employeeId) validationError("employeeId");
  if (!DATE_RE.test(dateFrom || "")) badRequest("Izaberite datum početka");
  const lastDate = dateTo || dateFrom;
  if (!DATE_RE.test(lastDate)) badRequest("Neispravan datum završetka");
  if (!TIME_OFF_REASONS.includes(reason)) badRequest("Neispravan razlog");

  const employee = await employeeService.getEmployeeByIdRaw(employeeId);
  if (!employee) notFound("Zaposleni");
  if (actor?.role === "employee" && String(employee.userId) !== String(actor.userId)) {
    forbidden("Možete uneti nedostupnost samo za sebe");
  }

  const hasHours = Boolean(timeFrom || timeTo);
  let start;
  let end;
  if (hasHours) {
    if (!TIME_RE.test(timeFrom || "") || !TIME_RE.test(timeTo || "")) badRequest("Unesite vreme od i do (HH:MM)");
    if (lastDate !== dateFrom) badRequest("Nedostupnost po satima može da važi samo za jedan dan");
    start = zonedInputToUtcDate(`${dateFrom}T${timeFrom}`);
    end = zonedInputToUtcDate(`${dateFrom}T${timeTo}`);
  } else {
    start = getStartOfDayInZone(zonedInputToUtcDate(`${dateFrom}T12:00`));
    // exclusive end = start of the day AFTER the last day (DST-safe, see nextDayStartInZone)
    end = nextDayStartInZone(zonedInputToUtcDate(`${lastDate}T12:00`));
  }

  if (!start || !end || isNaN(start) || isNaN(end)) badRequest("Neispravan datum ili vreme");
  if (end <= start) badRequest("Kraj mora biti posle početka");
  if (end < new Date()) badRequest("Period je u prošlosti");
  if ((end - start) / 86400000 > MAX_PERIOD_DAYS) badRequest("Period je predugačak");

  const conflicts = await findConflictingAppointments(employeeId, start, end);

  const created = await timeOffRepo.createTimeOff({
    employee: employeeId,
    startTime: start,
    endTime: end,
    allDay: !hasHours,
    reason,
    note: note ? String(note).trim().slice(0, 300) : null,
    createdBy: actor?.userId || null,
    createdByRole: actor?.role === "admin" ? "admin" : "employee",
  });

  logInfo("Employee time off created", { employeeId, timeOffId: created._id, from: start, to: end, role: actor?.role });
  return { timeOff: toView({ ...created, employee: employeeId }), conflicts };
}

/** Admin may delete any period, an employee only their own. */
export async function deleteTimeOff(timeOffId, actor, ownEmployeeId = null) {
  const row = await timeOffRepo.findTimeOffById(timeOffId);
  if (!row) notFound("Nedostupnost");
  if (actor?.role === "employee" && String(row.employee) !== String(ownEmployeeId)) {
    forbidden("Možete obrisati samo svoju nedostupnost");
  }
  await timeOffRepo.deleteTimeOffById(timeOffId);
  logInfo("Employee time off deleted", { timeOffId, role: actor?.role });
  return { employeeId: String(row.employee), startTime: row.startTime, endTime: row.endTime, startInput: utcDateToZonedInputValue(row.startTime) };
}

export default { getTimeOffIntervals, hasOverlappingTimeOff, listUpcoming, createTimeOff, deleteTimeOff, REASON_LABELS };
