import employeeService from "../../../services/employee.service.js";
import timeOffService from "../../../services/employee-time-off.service.js";
import { flashAndRedirect } from "../../../utils/flash.util.js";
import { logError } from "../../../utils/logger.util.js";
import auditLogService from "../../../services/audit-log.service.js";
import { reasonOptions, todayKey, conflictWarning } from "../shared/time-off.helpers.js";

const BASE = "/admin/nedostupnost";

export async function page(req, res, next) {
  try {
    const [items, employees] = await Promise.all([
      timeOffService.listUpcoming({ employeeId: null }),
      employeeService.listEmployees({ limit: 200, page: 1, filters: {}, role: "admin" }),
    ]);
    return res.render("admin/time-off", {
      pageTitle: "Nedostupnost zaposlenih",
      pageDescription: "Godišnji odmori, bolovanja, sajmovi i drugi periodi kada zaposleni nisu dostupni",
      data: {
        items,
        employees: employees.data,
        reasons: reasonOptions(),
        today: todayKey(),
        formAction: BASE,
        deleteBase: BASE,
        showEmployeeColumn: true,
      },
    });
  } catch (error) {
    logError("[adminTimeOff.page] Greška pri učitavanju", error, { userId: req.session?.user?.id });
    next(error);
  }
}

export async function create(req, res, next) {
  try {
    if (req.validationErrors) return flashAndRedirect(req, res, "error", Object.values(req.validationErrors).flat().join(", "), BASE);
    const { employeeId, dateFrom, dateTo, timeFrom, timeTo, reason, note } = req.body;
    if (!employeeId) return flashAndRedirect(req, res, "error", "Izaberite zaposlenog", BASE);
    const { timeOff, conflicts } = await timeOffService.createTimeOff({
      employeeId, dateFrom, dateTo, timeFrom, timeTo, reason, note,
      actor: { userId: req.session.user.id, role: "admin" },
    });
    await auditLogService.recordAuditLog({
      actor: req.session?.user, action: "EMPLOYEE_TIME_OFF_CREATED",
      entity: { type: "Employee", id: employeeId }, changes: { timeOff: { old: null, new: timeOff } }, req, success: true,
    });
    const warning = conflictWarning(conflicts, "/admin/termini");
    if (warning) req.flash("warning", warning);
    return flashAndRedirect(req, res, "success", "Nedostupnost je sačuvana.", BASE);
  } catch (error) {
    if (error.statusCode) return flashAndRedirect(req, res, "error", error.message, BASE);
    logError("[adminTimeOff.create] Greška", error, { userId: req.session?.user?.id });
    next(error);
  }
}

export async function remove(req, res, next) {
  try {
    const removed = await timeOffService.deleteTimeOff(req.params.timeOffId, { userId: req.session.user.id, role: "admin" });
    await auditLogService.recordAuditLog({
      actor: req.session?.user, action: "EMPLOYEE_TIME_OFF_DELETED",
      entity: { type: "Employee", id: removed.employeeId }, changes: { timeOffId: { old: req.params.timeOffId, new: null } }, req, success: true,
    });
    return flashAndRedirect(req, res, "success", "Nedostupnost je uklonjena.", BASE);
  } catch (error) {
    if (error.statusCode) return flashAndRedirect(req, res, "error", error.message, BASE);
    logError("[adminTimeOff.remove] Greška", error, { userId: req.session?.user?.id });
    next(error);
  }
}
