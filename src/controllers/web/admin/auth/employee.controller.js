import * as employeeService from "../../../../services/employee.service.js";
import { resolveAdminLimit, resolvePage } from "../../../../utils/pagination.util.js";
import * as userService from "../../../../services/user.service.js";
import * as serviceService from "../../../../services/service.service.js";
import * as expertService from "../../../../services/expert.service.js";
import payoutRequestService from "../../../../services/payout-request.service.js";
import commissionService from "../../../../services/commission.service.js";
import employeeEarningsService from "../../../../services/employee-earnings.service.js";
import { resolveProfileTab } from "../../../../presenters/admin/profile-earnings.presenter.js";
import { employeeProfileTabs, prepareEmployeeListData, prepareEmployeeDetailsData, prepareEmployeeFormData } from "../../../../presenters/admin/auth/employee.presenter.js";
import { SORT_MAP } from "../../../../presenters/admin/auth/employee.presenter.js";
import { resolveAdminSort } from "../../../../utils/admin-list.util.js";
import { logError, logWarn, logInfo } from "../../../../utils/logger.util.js";
import { flashAndRedirect } from "../../../../utils/flash.util.js";
import auditLogService from "../../../../services/audit-log.service.js";

async function loadFormOptions() {
  const [users, services, experts, existingEmployeeUserIds] = await Promise.all([
    userService.listUsers({ role: undefined, status: "active", limit: 200 }),
    serviceService.listServices({ limit: 200 }),
    expertService.listExperts({ limit: 200 }),
    employeeService.getAllEmployeeUserIds(),
  ]);

  // exclude users who already have an Employee profile - same reasoning as
  // partner.controller.js: not a restriction on who CAN become an employee, just
  // avoids picking someone who'd immediately hit the duplicate-profile conflict
  const existingSet = new Set(existingEmployeeUserIds);
  const userOptions = users.data
    .filter((u) => !existingSet.has(u.id))
    .map((u) => ({ value: u.id, label: `${u.imePrezime} (${u.email})` }));

  return {
    userOptions,
    serviceOptions: services.data.map((s) => ({ value: s.id, label: s.naziv })),
    expertOptions: experts.data.map((e) => ({ value: e.id, label: e.imePrezime })),
  };
}

export async function listEmployees(req, res, next) {
  try {
    const { search, isActive, page = 1, limit } = req.query;

    const result = await employeeService.listEmployees({
      filters: { isActive: isActive === "true" ? true : isActive === "false" ? false : undefined },
      page: parseInt(page, 10) || 1,
      limit: resolveAdminLimit(limit),
      sort: resolveAdminSort(req.query, SORT_MAP),
    });

    const viewData = prepareEmployeeListData(result, req.query);

    return res.render("admin/_list", {
      pageTitle: search ? `Pretraga: ${search}` : "Zaposleni",
      pageDescription: "Pregled svih zaposlenih",
      data: viewData,
    });
  } catch (error) {
    logError("[listEmployees] Greška pri učitavanju liste zaposlenih", error, { ...req.query, userId: req.session?.user?.id });
    next(error);
  }
}

export async function employeeDetails(req, res, next) {
  try {
    const { employeeId } = req.params;
    const employee = await employeeService.getEmployeeById(employeeId, "admin", "detail");
    const [commissionCount, payoutCount] = await Promise.all([
      commissionService.countCommissionsForEarner({ employee: employeeId }),
      payoutRequestService.listPayoutHistoryForAdmin({ employee: employeeId, limit: 1 }).then((r) => r.total),
    ]);
    // someone moved to a salary keeps the overview of commission they earned earlier
    const hasCommission = employee.nacinIsplate === "Provizija" || commissionCount > 0;
    const tabs = employeeProfileTabs({ hasCommission, hasPayouts: payoutCount > 0 });
    const tab = resolveProfileTab(req.query.tab, tabs);
    const paging = { page: resolvePage(req.query.page), limit: resolveAdminLimit(req.query.limit) };

    const [balance, earnings, commissions, payouts] = await Promise.all([
      hasCommission && (tab === "zarada" || tab === "isplate") ? payoutRequestService.getBalance("employee", employeeId) : null,
      tab === "zarada" ? employeeEarningsService.getEmployeeEarnings(employeeId) : null,
      tab === "provizije" ? commissionService.listCommissionsForEarner({ employee: employeeId, ...paging }) : null,
      tab === "isplate" ? payoutRequestService.listPayoutHistoryForAdmin({ employee: employeeId, ...paging }) : null,
    ]);
    const viewData = prepareEmployeeDetailsData(employee, { tab, tabs, query: req.query, balance, earnings, commissions, payouts });

    return res.render("admin/_details", {
      pageTitle: `Zaposleni - ${employee.korisnik.imePrezime}`,
      pageDescription: employee.korisnik.email,
      data: { ...viewData, csrfToken: res.locals.csrfToken },
    });
  } catch (error) {
    logError("[employeeDetails] Greška pri učitavanju detalja zaposlenog", error, {
      employeeId: req.params.employeeId,
      userId: req.session?.user?.id,
    });
    next(error);
  }
}

export async function newEmployeeForm(req, res, next) {
  try {
    const options = await loadFormOptions();
    const formData = prepareEmployeeFormData(null, options);
    return res.render("admin/_form", {
      pageTitle: "Novi zaposleni",
      pageDescription: "Kreiraj profil zaposlenog",
      data: { ...formData, errors: {}, csrfToken: res.locals.csrfToken },
    });
  } catch (error) {
    logError("[newEmployeeForm] Greška pri prikazu forme za novog zaposlenog", error, { userId: req.session?.user?.id });
    next(error);
  }
}

export async function editEmployeeForm(req, res, next) {
  try {
    const { employeeId } = req.params;
    const employee = await employeeService.getEmployeeForEdit(employeeId);
    const options = await loadFormOptions();
    const formData = prepareEmployeeFormData(employee, options);

    return res.render("admin/_form", {
      pageTitle: `Izmena - ${employee.imePrezime}`,
      pageDescription: employee.email,
      data: { ...formData, errors: {}, csrfToken: res.locals.csrfToken },
    });
  } catch (error) {
    logError("[editEmployeeForm] Greška pri učitavanju forme za izmenu zaposlenog", error, {
      employeeId: req.params.employeeId,
      userId: req.session?.user?.id,
    });
    next(error);
  }
}

export async function createEmployee(req, res, next) {
  try {
    if (req.validationErrors) {
      logWarn("[createEmployee] Validacione greške pri kreiranju zaposlenog", { validationErrors: req.validationErrors, userId: req.session?.user?.id });
      const options = await loadFormOptions();
      const formData = prepareEmployeeFormData(null, options);
      return res.status(400).render("admin/_form", {
        pageTitle: "Novi zaposleni",
        pageDescription: "Kreiraj profil zaposlenog",
        data: { ...formData, errors: req.validationErrors, formData: req.body, csrfToken: res.locals.csrfToken },
      });
    }

    const employee = await employeeService.createEmployee(req.body);
    logInfo(`[createEmployee] Zaposleni kreiran za korisnika #${req.body.userId}`, { employeeId: employee.id, adminId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "EMPLOYEE_CREATED",
      entity: { type: "Employee", id: employee.id },
      changes: { userId: { old: null, new: req.body.userId }, payType: { old: null, new: req.body.payType || null } },
      req,
      success: true,
    });

    return flashAndRedirect(req, res, "success", "Zaposleni je uspešno kreiran", `/admin/zaposleni/detalji/${employee.id}`);
  } catch (error) {
    logError("[createEmployee] Greška pri kreiranju zaposlenog", error, { body: req.body, userId: req.session?.user?.id });

    if (error.statusCode === 400 || error.statusCode === 409) {
      const options = await loadFormOptions();
      const formData = prepareEmployeeFormData(null, options);
      return res.status(error.statusCode).render("admin/_form", {
        pageTitle: "Novi zaposleni",
        pageDescription: "Kreiraj profil zaposlenog",
        data: { ...formData, errors: { general: error.message }, formData: req.body, csrfToken: res.locals.csrfToken },
      });
    }
    next(error);
  }
}

export async function updateEmployee(req, res, next) {
  try {
    const { employeeId } = req.params;

    if (req.validationErrors) {
      logWarn(`[updateEmployee] Validacione greške za employeeId=${employeeId}`, { validationErrors: req.validationErrors, userId: req.session?.user?.id });
      const employee = await employeeService.getEmployeeForEdit(employeeId);
      const options = await loadFormOptions();
      const formData = prepareEmployeeFormData(employee, options);
      return res.status(400).render("admin/_form", {
        pageTitle: `Izmena - ${employee.imePrezime}`,
        pageDescription: employee.email,
        data: { ...formData, errors: req.validationErrors, formData: req.body, csrfToken: res.locals.csrfToken },
      });
    }

    const existing = await employeeService.getEmployeeForEdit(employeeId);
    const updated = await employeeService.updateEmployeeById(employeeId, req.body);
    logInfo(`[updateEmployee] Zaposleni #${employeeId} ažuriran`, { employeeId, adminId: req.session?.user?.id });

    const afterUpdate = await employeeService.getEmployeeForEdit(employeeId);
    const changes = auditLogService.computeChanges(existing, afterUpdate, ["payType", "commissionRate", "isActive"]);
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "EMPLOYEE_UPDATED",
      entity: { type: "Employee", id: employeeId },
      changes,
      req,
      success: true,
    });

    return flashAndRedirect(req, res, "success", "Zaposleni je uspešno ažuriran", `/admin/zaposleni/detalji/${updated.id}`);
  } catch (error) {
    logError("[updateEmployee] Greška pri ažuriranju zaposlenog", error, {
      employeeId: req.params.employeeId,
      body: req.body,
      userId: req.session?.user?.id,
    });

    if (error.statusCode === 400 || error.statusCode === 404 || error.statusCode === 409) {
      const employee = await employeeService.getEmployeeForEdit(req.params.employeeId).catch(() => null);
      const options = await loadFormOptions();
      const formData = prepareEmployeeFormData(employee, options);
      return res.status(error.statusCode).render("admin/_form", {
        pageTitle: employee ? `Izmena - ${employee.imePrezime}` : "Izmena zaposlenog",
        pageDescription: employee?.email || "",
        data: { ...formData, errors: { general: error.message }, formData: req.body, csrfToken: res.locals.csrfToken },
      });
    }
    next(error);
  }
}

export async function updateWorkingHours(req, res, next) {
  try {
    const { employeeId } = req.params;
    const actorId = req.session?.user?.id;
    const actorRole = req.session?.user?.roleName;

    await employeeService.manageWorkingHours(employeeId, req.body.workingHours || [], actorId, actorRole);
    logInfo(`[updateWorkingHours] Radno vreme zaposlenog #${employeeId} ažurirano`, { employeeId, actorId });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "EMPLOYEE_WORKING_HOURS_UPDATED",
      entity: { type: "Employee", id: employeeId },
      req,
      success: true,
    });

    return flashAndRedirect(req, res, "success", "Radno vreme je uspešno ažurirano", `/admin/zaposleni/detalji/${employeeId}`);
  } catch (error) {
    logError("[updateWorkingHours] Greška pri ažuriranju radnog vremena", error, {
      employeeId: req.params.employeeId,
      userId: req.session?.user?.id,
    });
    if (error.statusCode) {
      return flashAndRedirect(req, res, "error", error.message, `/admin/zaposleni/detalji/${req.params.employeeId}`);
    }
    next(error);
  }
}

export async function deleteEmployee(req, res, next) {
  try {
    const { employeeId } = req.params;
    const existing = await employeeService.getEmployeeForEdit(employeeId).catch(() => null);
    await employeeService.deleteEmployeeById(employeeId);
    logInfo(`[deleteEmployee] Zaposleni #${employeeId} obrisan`, { employeeId, adminId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "EMPLOYEE_DELETED",
      entity: { type: "Employee", id: employeeId },
      changes: { imePrezime: { old: existing?.imePrezime || null, new: null } },
      req,
      success: true,
    });
    return flashAndRedirect(req, res, "success", "Zaposleni je uspešno obrisan", "/admin/zaposleni");
  } catch (error) {
    logError("[deleteEmployee] Greška pri brisanju zaposlenog", error, { employeeId: req.params.employeeId, userId: req.session?.user?.id });
    if (error.statusCode) {
      return flashAndRedirect(req, res, "error", error.message, "/admin/zaposleni");
    }
    next(error);
  }
}

export default {
  listEmployees,
  employeeDetails,
  newEmployeeForm,
  editEmployeeForm,
  createEmployee,
  updateEmployee,
  updateWorkingHours,
  deleteEmployee,
};