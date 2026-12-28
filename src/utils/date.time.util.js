// @ts-check
// "YYYY-MM-DD" in the server's LOCAL timezone - deliberately NOT date.toISOString(),
// which converts to UTC first and silently shifts the date whenever the server isn't
// running in UTC. pino-roll's rotated log filenames are stamped using local time (see
// logger.config.js), so anything matching a date against those filenames (see
// log-analysis.util.js / log-report.service.js) needs to compute "today"/"yesterday"
// the same local-time way, or the dates just won't line up.
export function toDateKey(date) {
  const d = new Date(date);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

// The app's single "business" timezone - matches scheduler.js's CRON_TIMEZONE and
// zonedInputToUtcDate/utcDateToZonedInputValue below. Declared here (not just
// further down) because formatDateTime needs it too - see that function's comment
// for what was wrong before this existed.
export const APP_TIMEZONE = process.env.CRON_TIMEZONE || "Europe/Belgrade";

// Formats a stored UTC Date for DISPLAY, converted into APP_TIMEZONE wall-clock
// time. Previously used d.getDate()/getHours()/etc directly, which return
// components in the SERVER PROCESS's own local timezone - correct only by
// coincidence if that happens to be Europe/Belgrade. On this VPS (system time
// is UTC), that silently displayed every appointment/order/etc time 1-2h
// EARLIER than the real Belgrade time (CET/CEST) shown everywhere else
// (Google Calendar, SrediMe, the customer's own clock) - e.g. a 15:00 Belgrade
// appointment showed as "13:00" throughout the admin panel and user account
// pages. Now uses the same Intl.DateTimeFormat approach as
// utcDateToZonedInputValue, so every display of a date agrees with reality.
/**
 * @param {Date | string | number | null | undefined} date
 * @returns {string | null}
 */
export function formatDateTime(date) {
  if (!date) return null;

  const d = new Date(date);
  if (isNaN(d.getTime())) return null;

  const dtf = new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TIMEZONE,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  const parts = dtf.formatToParts(d).reduce((acc, p) => {
    acc[p.type] = p.value;
    return acc;
  }, /** @type {Record<string, string>} */ ({}));

  return `${parts.day}.${parts.month}.${parts.year}. ${parts.hour}:${parts.minute}`;
}

// Same SERVER-LOCAL-vs-APP_TIMEZONE issue as formatDateTime above, but for the
// date-only case (e.g. a birthday, an order date shown without a time). Fixed
// the same way - Intl.DateTimeFormat pinned to APP_TIMEZONE rather than
// d.getDate()/getMonth()/getFullYear(), which read server-local components.
/**
 * @param {Date | string | number | null | undefined} date
 * @returns {string | null}
 */
export function formatDate(date) {
  if (!date) return null;

  const d = new Date(date);
  if (isNaN(d.getTime())) return null;

  const dtf = new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const parts = dtf.formatToParts(d).reduce((acc, p) => {
    acc[p.type] = p.value;
    return acc;
  }, /** @type {Record<string, string>} */ ({}));

  return `${parts.day}.${parts.month}.${parts.year}.`;
}

// HH:MM in APP_TIMEZONE - the time-only counterpart to formatDateTime, for
// contexts that only ever show a time, never a date (e.g. the booking
// widget's slot buttons). Same Intl.DateTimeFormat approach, same reasoning:
// never format a stored UTC instant using anything that reads the SERVER
// PROCESS's own timezone.
/**
 * @param {Date | string | number | null | undefined} date
 * @param {string} [timeZone]
 * @returns {string | null}
 */
export function formatTime(date, timeZone = APP_TIMEZONE) {
  if (!date) return null;

  const d = new Date(date);
  if (isNaN(d.getTime())) return null;

  const dtf = new Intl.DateTimeFormat("sr-RS", {
    timeZone,
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
  });
  return dtf.format(d);
}

export function parseDate(input) {
  if (!input) return null;
  if (input instanceof Date) return isNaN(input.getTime()) ? null : input;

  const isoMatch = input.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/);
  if (isoMatch) {
    const [, year, month, day, hours = "00", minutes = "00"] = isoMatch;
    return new Date(parseInt(year), parseInt(month) - 1, parseInt(day), parseInt(hours), parseInt(minutes));
  }

  const srMatch = input.match(/^(\d{2})\.(\d{2})\.(\d{4})\.?(?:\s+(\d{2}):(\d{2}))?/);
  if (srMatch) {
    const [, day, month, year, hours = "00", minutes = "00"] = srMatch;
    return new Date(parseInt(year), parseInt(month) - 1, parseInt(day), parseInt(hours), parseInt(minutes));
  }

  const d = new Date(input);
  return isNaN(d.getTime()) ? null : d;
}

export function isValidDate(date) {
  if (!date) return false;
  const d = new Date(date);
  return !isNaN(d.getTime());
}

// Core primitive: the true UTC instant for a wall-clock moment
// (year, month[1-12], day, hour, minute, second) as experienced in `timeZone`.
// This is what zonedInputToUtcDate/timeStringToDate/dayBounds/etc all actually
// need - "what real moment does this Belgrade wall-clock time correspond to" -
// factored out here so every caller shares one correct implementation instead
// of each reimplementing (and potentially getting wrong) the same DST-aware
// two-step correction.
/**
 * @param {number} year
 * @param {number} month 1-12
 * @param {number} day
 * @param {number} hour
 * @param {number} minute
 * @param {number} [second]
 * @param {string} [timeZone]
 * @returns {Date}
 */
export function zonedComponentsToUtcDate(year, month, day, hour, minute, second = 0, timeZone = APP_TIMEZONE) {
  const asUTC = Date.UTC(year, month - 1, day, hour, minute, second);
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const parts = dtf.formatToParts(new Date(asUTC)).reduce((acc, p) => {
    acc[p.type] = p.value;
    return acc;
  }, /** @type {Record<string, string>} */ ({}));
  const asIfUtcWereZoned = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  const offset = asIfUtcWereZoned - asUTC;
  return new Date(asUTC - offset);
}

// Reverse direction: the wall-clock calendar components (plus weekday, all
// lowercase e.g. "monday" - matching working-hours.util.js's DAY_NAMES) a
// stored UTC Date instant displays as inside `timeZone`. This is the ONLY
// correct way to ask "what day/hour/minute is this in Belgrade" - Date's own
// getDay()/getHours()/getDate() etc answer that question for the SERVER
// PROCESS's own timezone instead, which silently gives the wrong answer
// whenever the server isn't itself running in `timeZone` (this VPS runs UTC).
export function getZonedComponents(date, timeZone = APP_TIMEZONE) {
  const d = new Date(date);
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    weekday: "long",
  });
  const parts = dtf.formatToParts(d).reduce((acc, p) => {
    acc[p.type] = p.value;
    return acc;
  }, /** @type {Record<string, string>} */ ({}));
  return {
    year: +parts.year,
    month: +parts.month,
    day: +parts.day,
    hour: +parts.hour,
    minute: +parts.minute,
    second: +parts.second,
    weekday: parts.weekday.toLowerCase(),
  };
}

// Converts a naive "YYYY-MM-DDTHH:mm[:ss]" string - exactly what an
// <input type="datetime-local"> submits, with NO timezone info attached -
// into the real UTC instant it represents in `timeZone` (default: the app's
// business timezone). Deliberately does NOT hand the raw string to `new
// Date()`/Mongoose's Date caster: per the ECMA-262 Date Time String Format, a
// string with a time component but no offset is parsed using the *server
// process's own local time* - correct only by coincidence if that happens to
// match `timeZone`. On a typical Ubuntu VPS running with system time in UTC,
// that silently reinterprets "14:00 Belgrade" as "14:00 UTC", shifting the
// real publish instant 1-2h later (CET/CEST) than the admin intended - which
// is how a scheduled blog post can sail past the time shown on screen without
// the publish-scheduled-posts cron ever picking it up as due.
/**
 * @param {string | null | undefined} input
 * @param {string} [timeZone]
 * @returns {Date | null}
 */
export function zonedInputToUtcDate(input, timeZone = APP_TIMEZONE) {
  if (!input) return null;
  const text = String(input).trim();
  // An ISO string that carries its own zone ("...Z", "+02:00") already names an exact moment - the API
  // hands out slots in that form, and reading one as a Belgrade wall clock moved the booking by 1-2h.
  if (/T.*(Z|[+-]\d{2}:?\d{2})$/i.test(text)) {
    const exact = new Date(text);
    return Number.isNaN(exact.getTime()) ? null : exact;
  }
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!match) return null;
  const [, year, month, day, hour, minute, second = "00"] = match;
  return zonedComponentsToUtcDate(+year, +month, +day, +hour, +minute, +second, timeZone);
}

// Inverse of zonedInputToUtcDate - formats a stored UTC Date back into the
// "YYYY-MM-DDTHH:mm" wall-clock string `timeZone` would show, for pre-filling
// a <input type="datetime-local"> on the edit form. Without this, the raw
// Date object was being stringified with the default toString() (e.g. "Wed
// Jul 29 2026 14:00:00 GMT+0000..."), which datetime-local inputs can't parse
// and silently render blank.
export function utcDateToZonedInputValue(date, timeZone = APP_TIMEZONE) {
  if (!date) return "";
  const d = new Date(date);
  if (isNaN(d.getTime())) return "";

  const { year, month, day, hour, minute } = getZonedComponents(d, timeZone);
  const pad = (n) => String(n).padStart(2, "0");
  return `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}`;
}

// Midnight (00:00:00.000) of the given date's calendar day, as it's actually
// experienced in `timeZone` - the boundary user.controller.js's own
// appointments() needs to split "upcoming" (today onward) from "past"
// (before today). Deliberately NOT `new Date(date); d.setHours(0,0,0,0)` -
// setHours() operates in the SERVER PROCESS's own timezone, so that would
// silently use UTC midnight instead of Belgrade midnight (same class of bug
// as everything else in this file - see zonedInputToUtcDate's own comment).
export function getStartOfDayInZone(date = new Date(), timeZone = APP_TIMEZONE) {
  const { year, month, day } = getZonedComponents(date, timeZone);
  return zonedComponentsToUtcDate(year, month, day, 0, 0, 0, timeZone);
}

// The last millisecond (23:59:59.999) of the given date's calendar day, as
// experienced in `timeZone` - the counterpart to getStartOfDayInZone for
// building inclusive "date to" query bounds (admin list filters: audit log,
// orders, appointments). Same reasoning as getStartOfDayInZone: computed as
// next day's start minus 1ms rather than a raw `setHours(23,59,59,999)`,
// which would operate in the SERVER PROCESS's own timezone.
export function getEndOfDayInZone(date = new Date(), timeZone = APP_TIMEZONE) {
  return new Date(getStartOfDayInZone(date, timeZone).getTime() + 24 * 60 * 60 * 1000 - 1);
}

// Midnight of the day AFTER the given date, in `timeZone` - the exclusive
// upper bound a `$lt` date-range query needs (appointment/order "date to"
// filters), as opposed to getEndOfDayInZone's inclusive 23:59:59.999 bound,
// which is for `$lte` filters (audit log). Was redefined identically in every
// admin controller that filters a date range this way (appointments, orders) -
// centralized here alongside the other zone-aware date helpers.
//
// Steps one CALENDAR day, not 24 hours: on the two DST-change days a year the
// local day is 23 or 25 hours long, and "start + 24h" lands an hour off
// (e.g. 23:00 or 01:00 instead of midnight).
export function nextDayStartInZone(date, timeZone = APP_TIMEZONE) {
  const { year, month, day } = getZonedComponents(getStartOfDayInZone(date, timeZone), timeZone);
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  return zonedComponentsToUtcDate(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, 0, 0, timeZone);
}

// "YYYY-MM-DD" of the given instant as experienced in `timeZone` (default: the app's
// business timezone). Unlike toDateKey (server-local) or toISOString().slice(0,10)
// (always UTC), this is what an <input type="date"> should show as "today": at 00:54
// Belgrade (CEST) the UTC date is still YESTERDAY, which made the booking page offer
// yesterday and then reject every slot as "in the past".
/**
 * @param {Date | string | number} [date]
 * @param {string} [timeZone]
 * @returns {string}
 */
export function getZonedDateKey(date = new Date(), timeZone = APP_TIMEZONE) {
  const { year, month, day } = getZonedComponents(date, timeZone);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

// Turns a booking-date query value into a real Date that lies INSIDE the intended
// calendar day in `timeZone`. A plain "YYYY-MM-DD" is read as that Belgrade day (noon,
// so no offset/DST edge can push it into a neighbouring day) - NOT via new Date(str),
// which means UTC midnight. No value -> now. Anything else falls back to new Date(input),
// which may be Invalid Date; callers/validators reject that as before.
export function resolveBookingDate(input, timeZone = APP_TIMEZONE) {
  if (!input) return new Date();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(input).trim());
  if (match) return zonedComponentsToUtcDate(+match[1], +match[2], +match[3], 12, 0, 0, timeZone);
  return new Date(input);
}

/**
 * A "valid until" value from a form. A bare date ("2026-12-31") means that whole day in the
 * business timezone; stored as plain midnight it would run out as that day begins.
 * Anything that names a time is kept as it is.
 */
export function endOfDayFromDateInput(input, timeZone = APP_TIMEZONE) {
  if (!input) return null;
  const match = typeof input === "string" && input.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return input;
  const noon = zonedComponentsToUtcDate(+match[1], +match[2], +match[3], 12, 0, 0, timeZone);
  return new Date(nextDayStartInZone(noon, timeZone).getTime() - 1);
}

/** The value an <input type="date"> needs for a stored date; "" when there is none. */
export function toDateInputValue(date, timeZone = APP_TIMEZONE) {
  const parsed = date ? new Date(date) : null;
  return parsed && !Number.isNaN(parsed.getTime()) ? getZonedDateKey(parsed, timeZone) : "";
}

export default {
  getZonedDateKey,
  endOfDayFromDateInput,
  toDateInputValue,
  resolveBookingDate,
  formatDateTime,
  formatDate,
  formatTime,
  parseDate,
  isValidDate,
  zonedComponentsToUtcDate,
  getZonedComponents,
  zonedInputToUtcDate,
  utcDateToZonedInputValue,
  getStartOfDayInZone,
  getEndOfDayInZone,
  nextDayStartInZone,
};