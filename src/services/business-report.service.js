import businessReportRepo from "../repositories/business-report.repository.js";
import { zonedComponentsToUtcDate, getZonedComponents } from "../utils/date.time.util.js";
import { logInfo } from "../utils/logger.util.js";

function startOfDayUtc(year, month, day) {
  return zonedComponentsToUtcDate(year, month, day, 0, 0, 0);
}

// Local midnight `days` CALENDAR days after the given date. Adding 24h * days in UTC is wrong
// across a DST change (the day is 23/25h long), which cut the last hour off the period.
function startOfZonedDayOffset(year, month, day, days) {
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return startOfDayUtc(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

function isoWeekInfo(year, month, day) {
  const date = new Date(Date.UTC(year, month - 1, day));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const weekYear = date.getUTCFullYear();
  const firstDayOfYear = new Date(Date.UTC(weekYear, 0, 1));
  const weekNumber = Math.ceil(((date - firstDayOfYear) / 86400000 + 1) / 7);
  return { weekYear, weekNumber };
}

export function getDailyPeriod(now = new Date()) {
  const { year, month, day } = getZonedComponents(now);
  const periodStart = startOfDayUtc(year, month, day);
  const periodEnd = startOfZonedDayOffset(year, month, day, 1);
  const periodKey = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return { periodKey, periodStart, periodEnd };
}

export function getWeeklyPeriod(now = new Date()) {
  const { year, month, day } = getZonedComponents(now);
  const { weekYear, weekNumber } = isoWeekInfo(year, month, day);

  const thursdayUtcCalendar = new Date(Date.UTC(year, month - 1, day));
  const dayNum = thursdayUtcCalendar.getUTCDay() || 7;
  thursdayUtcCalendar.setUTCDate(thursdayUtcCalendar.getUTCDate() + 4 - dayNum);
  const mondayUtcCalendar = new Date(thursdayUtcCalendar);
  mondayUtcCalendar.setUTCDate(mondayUtcCalendar.getUTCDate() - 3);

  const periodStart = startOfDayUtc(mondayUtcCalendar.getUTCFullYear(), mondayUtcCalendar.getUTCMonth() + 1, mondayUtcCalendar.getUTCDate());
  const periodEnd = startOfZonedDayOffset(mondayUtcCalendar.getUTCFullYear(), mondayUtcCalendar.getUTCMonth() + 1, mondayUtcCalendar.getUTCDate(), 7);

  const periodKey = `${weekYear}-W${String(weekNumber).padStart(2, "0")}`;
  return { periodKey, periodStart, periodEnd };
}

export function getMonthlyPeriod(now = new Date()) {
  const { year, month } = getZonedComponents(now);
  const periodStart = startOfDayUtc(year, month, 1);
  const periodEnd = month === 12 ? startOfDayUtc(year + 1, 1, 1) : startOfDayUtc(year, month + 1, 1);
  const periodKey = `${year}-${String(month).padStart(2, "0")}`;
  return { periodKey, periodStart, periodEnd };
}

export function getQuarterlyPeriod(now = new Date()) {
  const { year, month } = getZonedComponents(now);
  const quarter = Math.ceil(month / 3);
  const startMonth = (quarter - 1) * 3 + 1;
  const periodStart = startOfDayUtc(year, startMonth, 1);
  const periodEnd = quarter === 4 ? startOfDayUtc(year + 1, 1, 1) : startOfDayUtc(year, startMonth + 3, 1);
  const periodKey = `${year}-Q${quarter}`;
  return { periodKey, periodStart, periodEnd };
}

export function getYearlyPeriod(now = new Date()) {
  const { year } = getZonedComponents(now);
  const periodStart = startOfDayUtc(year, 1, 1);
  const periodEnd = startOfDayUtc(year + 1, 1, 1);
  const periodKey = String(year);
  return { periodKey, periodStart, periodEnd };
}

const PERIOD_GETTERS = {
  daily: getDailyPeriod,
  weekly: getWeeklyPeriod,
  monthly: getMonthlyPeriod,
  quarterly: getQuarterlyPeriod,
  yearly: getYearlyPeriod,
};

async function computeAggregates(periodStart, periodEnd) {
  const [appointments, orders, packages, commissions, coupons, vouchers, money] = await Promise.all([
    businessReportRepo.aggregateAppointments(periodStart, periodEnd),
    businessReportRepo.aggregateOrders(periodStart, periodEnd),
    businessReportRepo.aggregatePackages(periodStart, periodEnd),
    businessReportRepo.aggregateCommissions(periodStart, periodEnd),
    businessReportRepo.aggregateCoupons(periodStart, periodEnd),
    businessReportRepo.aggregateVouchers(periodStart, periodEnd),
    businessReportRepo.aggregateMoney(periodStart, periodEnd),
  ]);
  return { appointments, orders, packages, commissions, coupons, vouchers, money };
}

export async function generateSummary(periodType, now = new Date()) {
  const getPeriod = PERIOD_GETTERS[periodType];
  if (!getPeriod) throw new Error(`Nepoznat tip perioda: ${periodType}`);

  const { periodKey, periodStart, periodEnd } = getPeriod(now);
  const aggregates = await computeAggregates(periodStart, periodEnd);

  const summary = await businessReportRepo.upsertSummary(periodType, periodKey, {
    periodStart,
    periodEnd,
    ...aggregates,
    generatedAt: new Date(),
  });

  logInfo("Business report summary generated", { periodType, periodKey });
  return summary;
}

export async function generatePreviousPeriodSummary(periodType, now = new Date()) {
  const getPeriod = PERIOD_GETTERS[periodType];
  if (!getPeriod) throw new Error(`Nepoznat tip perioda: ${periodType}`);

  const { periodStart: currentStart } = getPeriod(now);
  const previousMoment = new Date(currentStart.getTime() - 1);

  return generateSummary(periodType, previousMoment);
}

// How long after its end a period is still brought up to date. Orders are completed two weeks after delivery and
// invoices are paid late; older reports stay as they were saved.
const SETTLING_MS = 100 * 24 * 60 * 60 * 1000;
const FRESH_MS = 10 * 60 * 1000;

async function recalculate(summary) {
  const { periodType, periodKey, periodStart, periodEnd } = summary;
  const aggregates = await computeAggregates(new Date(periodStart), new Date(periodEnd));
  return businessReportRepo.upsertSummary(periodType, periodKey, { ...aggregates, generatedAt: new Date() });
}

/** A recent period is recalculated when somebody opens it, so late payments, completions and returns are in it. */
export async function getSummary(periodType, periodKey, now = new Date()) {
  const summary = await businessReportRepo.findSummary(periodType, periodKey);
  if (!summary?.periodEnd) return summary;
  const settled = now.getTime() - new Date(summary.periodEnd).getTime() > SETTLING_MS;
  const fresh = summary.money && now.getTime() - new Date(summary.generatedAt).getTime() < FRESH_MS;
  return settled || fresh ? summary : recalculate(summary);
}

const REFRESH_COUNT = { daily: 7, weekly: 2, monthly: 2, quarterly: 1, yearly: 1 };

/** Nightly, for the history list and its totals. One at a time: the free database tier is shared with the site. */
export async function refreshRecentSummaries(now = new Date()) {
  let refreshed = 0;
  for (const [periodType, limit] of Object.entries(REFRESH_COUNT)) {
    const { data } = await businessReportRepo.listSummaries(periodType, { limit });
    for (const summary of data) {
      if (now.getTime() - new Date(summary.periodEnd).getTime() > SETTLING_MS) continue;
      await recalculate(summary);
      refreshed += 1;
    }
  }
  return refreshed;
}

export async function listSummaries(periodType, { sort, ...options } = {}) {
  return businessReportRepo.listSummaries(periodType, { ...options, ...(sort ? { sort } : {}) });
}

/**
 * Live, on-demand aggregation of the CURRENT (still in-progress) period - the
 * exact business-report counterpart to log-report.service.js's
 * getTodaySummary(). Cron (and the manual report:business-* scripts) only
 * ever persist a summary for the PREVIOUS, completed period - see
 * generatePreviousPeriodSummary above - so a stored summary keyed to today's
 * periodKey never exists while today is still running. This is what the
 * admin dashboard's "trenutni period" cards actually need instead: never
 * persisted, recomputed fresh on every call, since the numbers will keep
 * changing until the period actually ends.
 */
export async function getCurrentPeriodSummaryLive(periodType, now = new Date()) {
  const getPeriod = PERIOD_GETTERS[periodType];
  if (!getPeriod) throw new Error(`Nepoznat tip perioda: ${periodType}`);

  const { periodKey, periodStart, periodEnd } = getPeriod(now);
  const aggregates = await computeAggregates(periodStart, periodEnd);

  return { periodType, periodKey, periodStart, periodEnd, isLive: true, generatedAt: new Date(), ...aggregates };
}

export default {
  getDailyPeriod,
  getWeeklyPeriod,
  getMonthlyPeriod,
  getQuarterlyPeriod,
  getYearlyPeriod,
  generateSummary,
  generatePreviousPeriodSummary,
  getSummary,
  refreshRecentSummaries,
  listSummaries,
  getCurrentPeriodSummaryLive,
};
