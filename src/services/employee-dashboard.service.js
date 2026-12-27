import * as appointmentService from "./appointment.service.js";
import payoutRequestService from "./payout-request.service.js";
import commissionService from "./commission.service.js";
import { getStartOfDayInZone } from "../utils/date.time.util.js";

/** What an employee's start page shows, the same for the web panel and the API. */
export async function getEmployeeDashboard(employeeId, { commissionBased = false } = {}) {
  // day borders in the business time zone, not the server's; dateTo is exclusive
  const todayStart = getStartOfDayInZone();
  const todayEnd = new Date(todayStart.getTime() + 24 * 60 * 60 * 1000);
  const own = { requesterId: employeeId, role: "employee" };

  const [today, week, pending] = await Promise.all([
    appointmentService.findAppointments({ ...own, filters: { dateFrom: todayStart, dateTo: todayEnd }, limit: 50 }),
    appointmentService.findAppointments({ ...own, limit: 50 }),
    appointmentService.findAppointments({ ...own, filters: { status: "pending" }, limit: 1 }),
  ]);

  let balance = null;
  let recentCommissions = [];
  if (commissionBased) {
    balance = await payoutRequestService.getBalance("employee", employeeId);
    recentCommissions = (await commissionService.listCommissionsForEarner({ employee: employeeId, limit: 5 })).data;
  }

  return {
    todayAppointments: today.data,
    // counted by the database: the list below holds only the first 50
    pendingCount: pending.total,
    weekAppointments: week.data,
    totalCount: week.total,
    isCommissionBased: commissionBased,
    balance,
    recentCommissions,
  };
}

export default { getEmployeeDashboard };
