import appointmentService from "./appointment.service.js";
import commissionService from "./commission.service.js";
import { lastMonths } from "../utils/month-buckets.util.js";
import { validationError } from "../utils/error.util.js";
import { roundMoney } from "../utils/money.util.js";

const sumRows = (rows) => ({
  count: rows.reduce((a, r) => a + r.count, 0),
  fromPackage: rows.reduce((a, r) => a + r.fromPackage, 0),
  charged: roundMoney(rows.reduce((a, r) => a + r.charged, 0)),
  commission: roundMoney(rows.reduce((a, r) => a + r.commission, 0)),
});

/**
 * What one employee did and earned, for the admin's employee profile: the last `months` months
 * (oldest first, empty months = 0) and all-time totals.
 */
export async function getEmployeeEarnings(employeeId, { months = 12, now = new Date() } = {}) {
  if (!employeeId) validationError("employeeId");

  const [appointments, commissions] = await Promise.all([
    appointmentService.getEmployeeCompletedStatsByMonth(employeeId),
    commissionService.getEarnedByMonth({ employee: employeeId }),
  ]);

  const byMonth = new Map(appointments.map((r) => [r.month, r]));
  const earnedByMonth = new Map(commissions.map((r) => [r.month, r.sum]));
  const rows = lastMonths(months, now).map(({ key, label }) => ({
    key,
    label,
    count: byMonth.get(key)?.count || 0,
    fromPackage: byMonth.get(key)?.fromPackage || 0,
    charged: roundMoney(byMonth.get(key)?.charged || 0),
    commission: roundMoney(earnedByMonth.get(key) || 0),
  }));

  return {
    months: rows,
    period: sumRows(rows),
    allTime: {
      ...sumRows(appointments.map((r) => ({ ...r, commission: 0 }))),
      commission: roundMoney(commissions.reduce((a, r) => a + r.sum, 0)),
    },
  };
}

export default { getEmployeeEarnings };
