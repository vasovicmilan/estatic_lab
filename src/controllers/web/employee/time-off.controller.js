import employeeService from "../../../services/employee.service.js";
import timeOffService from "../../../services/employee-time-off.service.js";
import { generateSeo } from "../../../seo/index.js";
import { flashAndRedirect } from "../../../utils/flash.util.js";
import { logError } from "../../../utils/logger.util.js";
import auditLogService from "../../../services/audit-log.service.js";
import { reasonOptions, todayKey, conflictWarning } from "../shared/time-off.helpers.js";

const BASE = "/moj-nalog/nedostupnost";

async function ownEmployee(req) {
  const employee = await employeeService.findEmployeeByUserId(req.session.user.id);
  return { employee, employeeId: employee?._id?.toString() || employee?.id };
}

export async function page(req, res, next) {
  try {
    const { employee, employeeId } = await ownEmployee(req);
    const items = await timeOffService.listUpcoming({ employeeId });
    return res.render("employee/time-off", {
      pageTitle: "Nedostupnost",
      pageDescription: "Dani i sati kada niste dostupni za zakazivanje",
      seo: await generateSeo("page", { title: "Nedostupnost", description: "Dani i sati kada niste dostupni", slug: req.originalUrl, noIndex: true }, req),
      data: {
        isCommissionBased: employee?.payType === "commission",
        items,
        reasons: reasonOptions(),
        today: todayKey(),
        formAction: BASE,
        deleteBase: BASE,
        showEmployeeColumn: false,
      },
    });
  } catch (error) {
    logError("[timeOff.page] Greška pri učitavanju nedostupnosti", error, { userId: req.session?.user?.id });
    next(error);
  }
}

export async function create(req, res, next) {
  try {
    if (req.validationErrors) return flashAndRedirect(req, res, "error", Object.values(req.validationErrors).flat().join(", "), BASE);
    const { employeeId } = await ownEmployee(req);
    const { dateFrom, dateTo, timeFrom, timeTo, reason, note } = req.body;
    const { timeOff, conflicts } = await timeOffService.createTimeOff({
      employeeId, dateFrom, dateTo, timeFrom, timeTo, reason, note,
      actor: { userId: req.session.user.id, role: "employee" },
    });
    await auditLogService.recordAuditLog({
      actor: req.session?.user, action: "EMPLOYEE_TIME_OFF_CREATED",
      entity: { type: "Employee", id: employeeId }, changes: { timeOff: { old: null, new: timeOff } }, req, success: true,
    });
    const warning = conflictWarning(conflicts, "Termini");
    if (warning) req.flash("warning", warning);
    return flashAndRedirect(req, res, "success", "Nedostupnost je sačuvana. U tom periodu niko ne može da zakaže termin kod vas.", BASE);
  } catch (error) {
    if (error.statusCode) return flashAndRedirect(req, res, "error", error.message, BASE);
    logError("[timeOff.create] Greška", error, { userId: req.session?.user?.id });
    next(error);
  }
}

export async function remove(req, res, next) {
  try {
    const { employeeId } = await ownEmployee(req);
    await timeOffService.deleteTimeOff(req.params.timeOffId, { userId: req.session.user.id, role: "employee" }, employeeId);
    await auditLogService.recordAuditLog({
      actor: req.session?.user, action: "EMPLOYEE_TIME_OFF_DELETED",
      entity: { type: "Employee", id: employeeId }, changes: { timeOffId: { old: req.params.timeOffId, new: null } }, req, success: true,
    });
    return flashAndRedirect(req, res, "success", "Nedostupnost je uklonjena.", BASE);
  } catch (error) {
    if (error.statusCode) return flashAndRedirect(req, res, "error", error.message, BASE);
    logError("[timeOff.remove] Greška", error, { userId: req.session?.user?.id });
    next(error);
  }
}
