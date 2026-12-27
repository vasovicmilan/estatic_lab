import * as employeeService from "../../../services/employee.service.js";
import employeeAnalyticsService from "../../../services/employee-analytics.service.js";
import clubStaffAnalyticsService from "../../../services/club-staff-analytics.service.js";
import { prepareEmployeeWorkAnalytics, prepareEmployeeEarningsAnalytics } from "../../../presenters/employee/employee-analytics.presenter.js";
import { prepareStaffAnalytics } from "../../../presenters/user/club-analytics.presenter.js";
import { renderAnalytics } from "../shared/render-analytics.js";
import { logError } from "../../../utils/logger.util.js";

const BASE = "/moj-nalog/analitika";

const ownEmployee = (req) => employeeService.findEmployeeByUserId(req.session.user.id);

const handle = (name, run) => async (req, res, next) => {
  try {
    await run(req, res);
  } catch (error) {
    logError(`[${name}] Greška pri učitavanju analitike zaposlenog`, error, { userId: req.session?.user?.id });
    next(error);
  }
};

export const work = handle("employeeAnalytics", async (req, res) => {
  const employee = await ownEmployee(req);
  const data = await employeeAnalyticsService.getWorkAnalytics(String(employee._id));
  renderAnalytics(res, { portal: "employee", title: "Moja analitika", sections: prepareEmployeeWorkAnalytics(data) });
});

export const earnings = handle("employeeEarningsAnalytics", async (req, res) => {
  const employee = await ownEmployee(req);
  if (employee.payType !== "commission") return res.redirect(BASE);
  const data = await employeeAnalyticsService.getOwnEarnings(String(employee._id));
  renderAnalytics(res, { portal: "employee", title: "Moja analitika", sections: prepareEmployeeEarningsAnalytics(data, data.balance) });
});

export const club = handle("employeeClubAnalytics", async (req, res) => {
  const data = await clubStaffAnalyticsService.getStaffAnalytics(req.session.user.id);
  renderAnalytics(res, { portal: "employee", title: "Moja analitika", sections: prepareStaffAnalytics(data) });
});

export default { work, earnings, club };
