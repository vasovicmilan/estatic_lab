import { buildPaymentChoice } from "../admin/payment.presenter.js";
import { formatPrice, formatMoney } from "../../utils/price.util.js";
import { getRescheduleWindow } from "../../utils/appointment-cancellation.util.js";
import { buildPortalPagination } from "../../utils/portal-list.util.js";
import { splitUpcomingByToday } from "../user/user.presenter.js";
import { mapCommissionRow, prepareCommissionsTabData, preparePayoutsTabData } from "../shared/earner.presenter.js";

export function prepareEmployeeDashboardData({
  todayAppointments = [],
  pendingCount = 0,
  weekAppointments = [],
  totalCount = weekAppointments.length,
  isCommissionBased = false,
  balance = null,
  recentCommissions = [],
} = {}) {
  return {
    todayAppointments,
    pendingCount,
    weekAppointments,
    totalCount,
    isCommissionBased,
    balance: balance
      ? {
          earned: formatMoney(balance.earned),
          paid: formatMoney(balance.paid),
          reserved: formatMoney(balance.reserved),
          available: formatMoney(balance.available),
          // the withdrawal form's `max`/`placeholder` need a bare number, not a
          // "1234 RSD" display string - see views/employee/dashboard.ejs
          availableRaw: formatPrice(balance.available),
        }
      : null,
    recentCommissions: recentCommissions.map(mapCommissionRow),
  };
}

// Same Danas / Predstojeći / Prošli split as the customer's own list (see user.controller.js's
// appointments() for why they are two independent, separately paged queries rather than one
// list sliced into pages: a single calendar day can then never straddle two pages).
export function prepareEmployeeAppointmentTabData({ upcoming, past }, query = {}) {
  const { danas, predstojeci } = splitUpcomingByToday(upcoming.data);
  const sharedQuery = { status: query.status || "", limit: query.limit || "" };
  return {
    appointments: [...upcoming.data, ...past.data],
    groups: { danas, predstojeci, prosli: past.data },
    paginationUpcoming: buildPortalPagination(upcoming, {
      basePath: "/moj-nalog/termini",
      pageParam: "upcomingPage",
      query: { ...sharedQuery, pastPage: query.pastPage || "" },
    }),
    paginationPast: buildPortalPagination(past, {
      basePath: "/moj-nalog/termini",
      pageParam: "pastPage",
      query: { ...sharedQuery, upcomingPage: query.upcomingPage || "" },
    }),
    selectedStatus: query.status || "",
    filters: [
      { value: "", label: "Svi" },
      { value: "pending", label: "Na čekanju" },
      { value: "confirmed", label: "Potvrđeno" },
      { value: "completed", label: "Završeno" },
      { value: "no_show", label: "Nije se pojavio/la" },
    ],
  };
}

export function prepareEmployeeAppointmentDetailData(appointment, { payments = null } = {}) {
  const rescheduleWindow = getRescheduleWindow(appointment.statusRaw, appointment.termin?.pocetakRaw);
  return {
    appointment,
    canConfirm: appointment.status === "Na čekanju",
    canReject: appointment.status === "Na čekanju",
    canComplete: appointment.status === "Potvrđeno",
    paymentChoice: buildPaymentChoice(payments),
    canNoShow: appointment.status === "Potvrđeno",
    canReschedule: rescheduleWindow !== "forbidden",
    rescheduleWindow,
    rescheduleActionUrl: `/moj-nalog/termini/${appointment.id}/pomeri`,
    backUrl: "/moj-nalog/termini",
  };
}

const SCHEDULE_DAYS = [
  { value: "monday", label: "Ponedeljak" },
  { value: "tuesday", label: "Utorak" },
  { value: "wednesday", label: "Sreda" },
  { value: "thursday", label: "Četvrtak" },
  { value: "friday", label: "Petak" },
  { value: "saturday", label: "Subota" },
  { value: "sunday", label: "Nedelja" },
];

export function prepareEmployeeProfileTabData(employee) {
  return {
    employee,
    workingHoursEditUrl: "/moj-nalog/profil/radno-vreme",
    scheduleDays: SCHEDULE_DAYS,
  };
}

export function prepareEmployeeCommissionsTabData(result, query = {}) {
  return prepareCommissionsTabData(result, query, { basePath: "/moj-nalog/provizije", sourceTypes: ["appointment", "order", "package_purchase"] });
}

export function prepareEmployeePayoutsTabData(result, query = {}) {
  return preparePayoutsTabData(result, query, { basePath: "/moj-nalog/isplate" });
}
