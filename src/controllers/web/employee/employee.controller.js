import * as employeeService from "../../../services/employee.service.js";
import { resolvePortalLimit, resolvePortalSort, COMMISSION_SORTS, PAYOUT_SORTS, ORDER_SORTS } from "../../..//utils/portal-list.util.js";
import * as appointmentService from "../../../services/appointment.service.js";
import externalBusyIntervalService from "../../../services/external-busy-interval.service.js";
import payoutRequestService from "../../../services/payout-request.service.js";
import commissionService from "../../../services/commission.service.js";
import {
  prepareEmployeeDashboardData,
  prepareEmployeeAppointmentTabData,
  prepareEmployeeAppointmentDetailData,
  prepareEmployeeProfileTabData,
  prepareEmployeeCommissionsTabData,
  prepareEmployeePayoutsTabData,
} from "../../../presenters/employee/employee.presenter.js";
import { generateSeo } from "../../../seo/index.js";
import { logError, logWarn, logInfo } from "../../../utils/logger.util.js";
import auditLogService from "../../../services/audit-log.service.js";
import { flashAndRedirect } from "../../../utils/flash.util.js";
import { getStartOfDayInZone } from "../../../utils/date.time.util.js";

// Everything under /moj-nalog is already behind webAuthMiddleware (see
// web.routes.js) - explicitly noindex anyway, same defense-in-depth convention
// as user.controller.js.
async function employeeSeo(req, { title, description }) {
  return generateSeo("page", { title, description, slug: req.originalUrl, noIndex: true }, req);
}

// returns the full raw employee record (not just the id) - payType/commissionRate
// are needed on every page to decide whether the commission/payout nav tabs
// should even be shown, not just on the pages that display balance data
async function getOwnEmployee(req) {
  return employeeService.findEmployeeByUserId(req.session.user.id);
}

function employeeIdOf(employee) {
  return employee?._id?.toString() || employee?.id;
}

function isCommissionBased(employee) {
  return employee?.payType === "commission";
}

export async function dashboard(req, res, next) {
  try {
    const employee = await getOwnEmployee(req);
    const employeeId = employeeIdOf(employee);
    const commissionBased = isCommissionBased(employee);

    // Was `new Date(new Date().setHours(0,0,0,0))` / `setHours(23,59,59,999)` -
    // both operate in the SERVER PROCESS's own timezone (UTC on this VPS), not
    // Belgrade, so "today's appointments" on the employee dashboard silently
    // used UTC day boundaries - the same 1-2h (CET/CEST) shift bug as
    // everywhere else in this app. dateTo is the start of TOMORROW (exclusive)
    // to match appointment.filter.js's `$lt: dateTo` semantics.
    const todayStart = getStartOfDayInZone();
    const todayEnd = new Date(todayStart.getTime() + 24 * 60 * 60 * 1000);

    const [today, week, pending] = await Promise.all([
      appointmentService.findAppointments({
        requesterId: employeeId,
        role: "employee",
        filters: { dateFrom: todayStart, dateTo: todayEnd },
        limit: 50,
      }),
      appointmentService.findAppointments({ requesterId: employeeId, role: "employee", limit: 50 }),
      appointmentService.findAppointments({ requesterId: employeeId, role: "employee", filters: { status: "pending" }, limit: 1 }),
    ]);

    const externalBusy = await externalBusyIntervalService.getUpcomingForEmployee(employeeId, { limit: 30 });

    // counted by the database: the list above holds only the first 50
    const pendingCount = pending.total;

    let balance = null;
    let recentCommissions = [];
    if (commissionBased) {
      balance = await payoutRequestService.getBalance("employee", employeeId);
      const commissionsResult = await commissionService.listCommissionsForEarner({ employee: employeeId, limit: 5 });
      recentCommissions = commissionsResult.data;
    }

    const viewData = prepareEmployeeDashboardData({
      todayAppointments: today.data,
      pendingCount,
      weekAppointments: week.data,
      totalCount: week.total,
      isCommissionBased: commissionBased,
      balance,
      recentCommissions,
    });

    return res.render("employee/dashboard", {
      pageTitle: "Moj kalendar",
      pageDescription: "Pregled vaših termina",
      seo: await employeeSeo(req, { title: "Moj kalendar", description: "Pregled vaših termina" }),
      data: { ...viewData, externalBusy, csrfToken: res.locals.csrfToken },
    });
  } catch (error) {
    logError("[dashboard] Greška pri učitavanju dashboard-a zaposlenog", error, { userId: req.session?.user?.id });
    next(error);
  }
}

export async function appointments(req, res, next) {
  try {
    const employee = await getOwnEmployee(req);
    const employeeId = employeeIdOf(employee);
    const { status, upcomingPage = 1, pastPage = 1 } = req.query;
    const limit = resolvePortalLimit(req.query.limit);
    const startOfToday = getStartOfDayInZone();

    // Danas/Predstojeći and Prošli are two independent lists with their own pager - same approach
    // (and same reason) as the customer's own list, see user.controller.js's appointments().
    const [upcoming, past] = await Promise.all([
      appointmentService.findAppointments({
        requesterId: employeeId,
        role: "employee",
        filters: { status: status || undefined, dateFrom: startOfToday },
        sort: { startTime: 1, _id: 1 },
        page: parseInt(upcomingPage, 10) || 1,
        limit,
      }),
      appointmentService.findAppointments({
        requesterId: employeeId,
        role: "employee",
        filters: { status: status || undefined, dateTo: startOfToday },
        sort: { startTime: -1, _id: -1 },
        page: parseInt(pastPage, 10) || 1,
        limit,
      }),
    ]);

    const viewData = prepareEmployeeAppointmentTabData({ upcoming, past }, req.query);
    const externalBusy = await externalBusyIntervalService.getUpcomingForEmployee(employeeId, { limit: 30 });

    return res.render("employee/appointments", {
      pageTitle: "Moji termini",
      pageDescription: "Pregled svih vaših termina",
      seo: await employeeSeo(req, { title: "Moji termini", description: "Pregled svih vaših termina" }),
      data: { ...viewData, externalBusy, isCommissionBased: isCommissionBased(employee) },
    });
  } catch (error) {
    logError("[appointments] Greška pri učitavanju termina zaposlenog", error, { userId: req.session?.user?.id, ...req.query });
    next(error);
  }
}

export async function appointmentDetails(req, res, next) {
  try {
    const { appointmentId } = req.params;
    const employee = await getOwnEmployee(req);
    const employeeId = employeeIdOf(employee);
    const appointment = await appointmentService.getAppointmentById(appointmentId, employeeId, "employee");
    const viewData = prepareEmployeeAppointmentDetailData(appointment);

    return res.render("employee/appointment-details", {
      pageTitle: `Termin - ${appointment.klijent.ime}`,
      pageDescription: appointment.usluga.naziv,
      seo: await employeeSeo(req, { title: `Termin - ${appointment.klijent.ime}`, description: appointment.usluga.naziv }),
      data: { ...viewData, isCommissionBased: isCommissionBased(employee), csrfToken: res.locals.csrfToken },
    });
  } catch (error) {
    logError("[appointmentDetails] Greška pri učitavanju detalja termina", error, {
      appointmentId: req.params.appointmentId,
      userId: req.session?.user?.id,
    });
    next(error);
  }
}

export async function confirmAppointment(req, res, next) {
  try {
    const { appointmentId } = req.params;
    const employeeId = employeeIdOf(await getOwnEmployee(req));
    await appointmentService.confirmAppointment(appointmentId, employeeId, "employee");
    logInfo(`[confirmAppointment] Zaposleni potvrdio termin #${appointmentId}`, { appointmentId, userId: req.session.user.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "APPOINTMENT_CONFIRMED",
      entity: { type: "Appointment", id: appointmentId },
      req,
      success: true,
    });
    return flashAndRedirect(req, res, "success", "Termin je potvrđen", `/moj-nalog/termini/detalji/${appointmentId}`);
  } catch (error) {
    logError("[confirmAppointment] Greška pri potvrđivanju termina", error, { appointmentId: req.params.appointmentId, userId: req.session?.user?.id });
    if (error.statusCode) {
      return flashAndRedirect(req, res, "error", error.message, `/moj-nalog/termini/detalji/${req.params.appointmentId}`);
    }
    next(error);
  }
}

export async function rejectAppointment(req, res, next) {
  try {
    const { appointmentId } = req.params;

    if (req.validationErrors) {
      logWarn(`[rejectAppointment] Validacione greške za appointmentId=${appointmentId}`, { validationErrors: req.validationErrors, userId: req.session?.user?.id });
      return flashAndRedirect(req, res, "error", Object.values(req.validationErrors).join(", "), `/moj-nalog/termini/detalji/${appointmentId}`);
    }

    const employeeId = employeeIdOf(await getOwnEmployee(req));
    await appointmentService.rejectAppointment(appointmentId, req.body.reason, employeeId, "employee");
    logInfo(`[rejectAppointment] Zaposleni odbio termin #${appointmentId}`, { appointmentId, userId: req.session.user.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "APPOINTMENT_REJECTED",
      entity: { type: "Appointment", id: appointmentId },
      changes: { reason: { old: null, new: req.body.reason || null } },
      req,
      success: true,
    });
    return flashAndRedirect(req, res, "success", "Termin je odbijen", `/moj-nalog/termini/detalji/${appointmentId}`);
  } catch (error) {
    logError("[rejectAppointment] Greška pri odbijanju termina", error, { appointmentId: req.params.appointmentId, userId: req.session?.user?.id });
    if (error.statusCode) {
      return flashAndRedirect(req, res, "error", error.message, `/moj-nalog/termini/detalji/${req.params.appointmentId}`);
    }
    next(error);
  }
}

export async function completeAppointment(req, res, next) {
  try {
    const { appointmentId } = req.params;
    const employeeId = employeeIdOf(await getOwnEmployee(req));
    await appointmentService.completeAppointment(appointmentId, employeeId, "employee");
    logInfo(`[completeAppointment] Zaposleni završio termin #${appointmentId}`, { appointmentId, userId: req.session.user.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "APPOINTMENT_COMPLETED",
      entity: { type: "Appointment", id: appointmentId },
      req,
      success: true,
    });
    return flashAndRedirect(req, res, "success", "Termin je označen kao završen", `/moj-nalog/termini/detalji/${appointmentId}`);
  } catch (error) {
    logError("[completeAppointment] Greška pri završavanju termina", error, { appointmentId: req.params.appointmentId, userId: req.session?.user?.id });
    if (error.statusCode) {
      return flashAndRedirect(req, res, "error", error.message, `/moj-nalog/termini/detalji/${req.params.appointmentId}`);
    }
    next(error);
  }
}

export async function noShowAppointment(req, res, next) {
  try {
    const { appointmentId } = req.params;

    if (req.validationErrors) {
      logWarn(`[noShowAppointment] Validacione greške za appointmentId=${appointmentId}`, { validationErrors: req.validationErrors, userId: req.session?.user?.id });
      return flashAndRedirect(req, res, "error", Object.values(req.validationErrors).join(", "), `/moj-nalog/termini/detalji/${appointmentId}`);
    }

    const employeeId = employeeIdOf(await getOwnEmployee(req));
    await appointmentService.noShowAppointment(appointmentId, req.body.note, employeeId, "employee");
    logInfo(`[noShowAppointment] Zaposleni označio termin #${appointmentId} kao 'nije se pojavio'`, { appointmentId, userId: req.session.user.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "APPOINTMENT_NO_SHOW",
      entity: { type: "Appointment", id: appointmentId },
      changes: { note: { old: null, new: req.body.note || null } },
      req,
      success: true,
    });
    return flashAndRedirect(req, res, "success", "Termin je označen kao 'klijent se nije pojavio'", `/moj-nalog/termini/detalji/${appointmentId}`);
  } catch (error) {
    logError("[noShowAppointment] Greška pri označavanju termina kao 'nije se pojavio'", error, { appointmentId: req.params.appointmentId, userId: req.session?.user?.id });
    if (error.statusCode) {
      return flashAndRedirect(req, res, "error", error.message, `/moj-nalog/termini/detalji/${req.params.appointmentId}`);
    }
    next(error);
  }
}

export async function rescheduleAppointment(req, res, next) {
  try {
    const { appointmentId } = req.params;

    if (req.validationErrors) {
      logWarn(`[rescheduleAppointment] Validacione greške za appointmentId=${appointmentId}`, { validationErrors: req.validationErrors, userId: req.session?.user?.id });
      return flashAndRedirect(req, res, "error", Object.values(req.validationErrors).join(", "), `/moj-nalog/termini/detalji/${appointmentId}`);
    }

    const employeeId = employeeIdOf(await getOwnEmployee(req));
    const existing = await appointmentService.getAppointmentById(appointmentId, employeeId, "employee").catch(() => null);
    await appointmentService.rescheduleAppointment(appointmentId, req.body.newStartTime, employeeId, "employee");
    logInfo(`[rescheduleAppointment] Zaposleni pomerio termin #${appointmentId}`, { appointmentId, newStartTime: req.body.newStartTime, userId: req.session.user.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "APPOINTMENT_RESCHEDULED",
      entity: { type: "Appointment", id: appointmentId },
      changes: { pocetak: { old: existing?.termin?.pocetakRaw ?? null, new: req.body.newStartTime || null } },
      req,
      success: true,
    });
    return flashAndRedirect(req, res, "success", "Termin je uspešno pomeren", `/moj-nalog/termini/detalji/${appointmentId}`);
  } catch (error) {
    logError("[rescheduleAppointment] Greška pri pomeranju termina", error, { appointmentId: req.params.appointmentId, userId: req.session?.user?.id });
    if (error.statusCode) {
      return flashAndRedirect(req, res, "error", error.message, `/moj-nalog/termini/detalji/${req.params.appointmentId}`);
    }
    next(error);
  }
}

export async function profile(req, res, next) {
  try {
    const employee = await getOwnEmployee(req);
    const employeeProfile = await employeeService.findEmployeeProfile(req.session.user.id, "employee");
    const viewData = prepareEmployeeProfileTabData(employeeProfile);

    return res.render("employee/profile", {
      pageTitle: "Moj profil",
      pageDescription: "Pregled vašeg profila i radnog vremena",
      seo: await employeeSeo(req, { title: "Moj profil", description: "Pregled vašeg profila i radnog vremena" }),
      data: { ...viewData, isCommissionBased: isCommissionBased(employee), csrfToken: res.locals.csrfToken },
    });
  } catch (error) {
    logError("[profile] Greška pri učitavanju profila zaposlenog", error, { userId: req.session?.user?.id });
    next(error);
  }
}

export async function updateWorkingHours(req, res, next) {
  try {
    if (req.validationErrors) {
      logWarn(`[updateWorkingHours] Validacione greške za korisnika #${req.session?.user?.id}`, { validationErrors: req.validationErrors, userId: req.session?.user?.id });
      return flashAndRedirect(req, res, "error", Object.values(req.validationErrors).join(", "), "/moj-nalog/profil");
    }

    const employeeId = employeeIdOf(await getOwnEmployee(req));
    const existingProfile = await employeeService.findEmployeeProfile(req.session.user.id, "employee").catch(() => null);
    await employeeService.manageWorkingHours(employeeId, req.body.workingHours || [], req.session.user.id, "employee");
    logInfo(`[updateWorkingHours] Zaposleni #${req.session.user.id} ažurirao radno vreme`, { userId: req.session.user.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "EMPLOYEE_WORKING_HOURS_UPDATED",
      entity: { type: "Employee", id: employeeId },
      changes: { workingHours: { old: existingProfile?.workingHours ?? null, new: req.body.workingHours || [] } },
      req,
      success: true,
    });
    return flashAndRedirect(req, res, "success", "Radno vreme je uspešno ažurirano", "/moj-nalog/profil");
  } catch (error) {
    logError("[updateWorkingHours] Greška pri ažuriranju radnog vremena", error, { userId: req.session?.user?.id });
    if (error.statusCode) {
      return flashAndRedirect(req, res, "error", error.message, "/moj-nalog/profil");
    }
    next(error);
  }
}

export async function commissions(req, res, next) {
  try {
    const employee = await getOwnEmployee(req);
    const employeeId = employeeIdOf(employee);
    const { page = 1, status, sourceType } = req.query;

    const result = await commissionService.listCommissionsForEarner({
      employee: employeeId,
      status: status || undefined,
      sourceType: sourceType || undefined,
      page: parseInt(page, 10) || 1,
      limit: resolvePortalLimit(req.query.limit),
      sort: resolvePortalSort(req.query.sort, COMMISSION_SORTS).sort,
    });

    const viewData = prepareEmployeeCommissionsTabData(result, req.query);

    return res.render("employee/commissions", {
      pageTitle: "Moja provizija",
      pageDescription: "Istorija zarađene provizije",
      seo: await employeeSeo(req, { title: "Moja provizija", description: "Istorija zarađene provizije" }),
      data: { ...viewData, isCommissionBased: isCommissionBased(employee) },
    });
  } catch (error) {
    logError("[commissions] Greška pri učitavanju istorije provizije zaposlenog", error, { userId: req.session?.user?.id });
    next(error);
  }
}

export async function payoutHistory(req, res, next) {
  try {
    const employee = await getOwnEmployee(req);
    const employeeId = employeeIdOf(employee);
    const { page = 1, status } = req.query;

    const result = await payoutRequestService.listPayoutRequestsForEarner({
      employee: employeeId,
      status: status || undefined,
      page: parseInt(page, 10) || 1,
      limit: resolvePortalLimit(req.query.limit),
      sort: resolvePortalSort(req.query.sort, PAYOUT_SORTS).sort,
    });

    const viewData = prepareEmployeePayoutsTabData(result, req.query);

    return res.render("employee/payouts", {
      pageTitle: "Moje isplate",
      pageDescription: "Istorija zahteva za isplatu",
      seo: await employeeSeo(req, { title: "Moje isplate", description: "Istorija zahteva za isplatu" }),
      data: { ...viewData, isCommissionBased: isCommissionBased(employee) },
    });
  } catch (error) {
    logError("[payoutHistory] Greška pri učitavanju istorije isplata zaposlenog", error, { userId: req.session?.user?.id });
    next(error);
  }
}

export async function requestPayout(req, res, next) {
  try {
    const employeeId = employeeIdOf(await getOwnEmployee(req));

    if (req.validationErrors) {
      logWarn("[requestPayout] Validacione greške", { validationErrors: req.validationErrors, userId: req.session?.user?.id });
      return flashAndRedirect(req, res, "error", Object.values(req.validationErrors).join(", "), "/moj-nalog");
    }

    await payoutRequestService.requestPayout("employee", employeeId, Number(req.body.amount));
    logInfo("[requestPayout] Zaposleni zatražio isplatu", { employeeId, amount: req.body.amount });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "PAYOUT_REQUESTED",
      entity: { type: "Employee", id: employeeId },
      changes: { amount: { old: null, new: Number(req.body.amount) } },
      req,
      success: true,
    });
    return flashAndRedirect(req, res, "success", "Zahtev za isplatu je poslat", "/moj-nalog");
  } catch (error) {
    logError("[requestPayout] Greška pri slanju zahteva za isplatu", error, { userId: req.session?.user?.id });
    if (error.statusCode) {
      return flashAndRedirect(req, res, "error", error.message, "/moj-nalog");
    }
    next(error);
  }
}

export default {
  dashboard,
  appointments,
  appointmentDetails,
  confirmAppointment,
  rejectAppointment,
  completeAppointment,
  noShowAppointment,
  rescheduleAppointment,
  profile,
  updateWorkingHours,
  commissions,
  payoutHistory,
  requestPayout,
};