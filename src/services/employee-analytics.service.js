import appointmentService from "./appointment.service.js";
import employeeEarningsService from "./employee-earnings.service.js";
import payoutRequestService from "./payout-request.service.js";
import { lastMonths, monthsAgoStart } from "../utils/month-buckets.util.js";
import { validationError } from "../utils/error.util.js";

const WORK_STATUSES = ["completed", "no_show", "cancelled", "rejected"];

const emptyRow = () => ({ completed: 0, noShow: 0, cancelled: 0 });

function addStatus(row, status, count) {
  if (status === "completed") row.completed += count;
  else if (status === "no_show") row.noShow += count;
  else row.cancelled += count;
  return row;
}

/**
 * What one employee did, for their own analytics tab: the last `months` months (oldest first),
 * period and all-time totals, the most frequent services and how many appointments are ahead.
 * No money here - earnings have their own tab.
 */
export async function getWorkAnalytics(employeeId, { months = 12, now = new Date() } = {}) {
  if (!employeeId) validationError("employeeId");

  const [counts, topServices, upcoming] = await Promise.all([
    appointmentService.getEmployeeStatusCountsByMonth(employeeId),
    appointmentService.getEmployeeTopServices(employeeId, monthsAgoStart(months, now)),
    appointmentService.countUpcomingForEmployee(employeeId, now),
  ]);

  const relevant = counts.filter((r) => WORK_STATUSES.includes(r.status));
  const rows = lastMonths(months, now).map(({ key, label }) =>
    relevant.filter((r) => r.month === key).reduce((row, r) => addStatus(row, r.status, r.count), { key, label, ...emptyRow() })
  );
  const total = (list) =>
    list.reduce((sum, r) => ({ completed: sum.completed + r.completed, noShow: sum.noShow + r.noShow, cancelled: sum.cancelled + r.cancelled }), emptyRow());

  return {
    months: rows,
    period: total(rows),
    allTime: relevant.reduce((row, r) => addStatus(row, r.status, r.count), emptyRow()),
    topServices,
    upcoming,
  };
}

// the admin's earnings view also carries what customers paid; the employee's own view must not
const withoutRevenue = ({ charged, fromPackage, ...row }) => row;

/** A commission employee's own earnings and balance. */
export async function getOwnEarnings(employeeId, { now = new Date() } = {}) {
  if (!employeeId) validationError("employeeId");

  const [earnings, balance] = await Promise.all([
    employeeEarningsService.getEmployeeEarnings(employeeId, { now }),
    payoutRequestService.getBalance("employee", employeeId),
  ]);

  return {
    months: earnings.months.map(withoutRevenue),
    period: withoutRevenue(earnings.period),
    allTime: withoutRevenue(earnings.allTime),
    balance,
  };
}

export default { getWorkAnalytics, getOwnEarnings };
