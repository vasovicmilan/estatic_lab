import { formatDateTime } from "../../utils/date.time.util.js";
import { formatPrice, formatMoney } from "../../utils/price.util.js";
import { translateCommissionSourceType, translateCommissionStatus } from "../../utils/commission-display.util.js";
import { getRescheduleWindow } from "../../utils/appointment-cancellation.util.js";
import { buildPortalPagination, resolvePortalSort, COMMISSION_SORTS, PAYOUT_SORTS } from "../../utils/portal-list.util.js";
import { splitUpcomingByToday } from "../user/user.presenter.js";

const PAYOUT_STATUS_LABELS = { requested: "Zatraženo", approved: "Odobreno", paid: "Isplaćeno", rejected: "Odbijeno" };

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

export function prepareEmployeeAppointmentDetailData(appointment) {
  const rescheduleWindow = getRescheduleWindow(appointment.statusRaw, appointment.termin?.pocetakRaw);
  return {
    appointment,
    canConfirm: appointment.status === "Na čekanju",
    canReject: appointment.status === "Na čekanju",
    canComplete: appointment.status === "Potvrđeno",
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
  return {
    items: result.data.map(mapCommissionRow),
    pagination: buildPortalPagination(result, { basePath: "/moj-nalog/provizije", query }),
    sortControl: resolvePortalSort(query.sort, COMMISSION_SORTS).control,
    filters: {
      status: {
        value: query.status || "",
        options: [
          { value: "", label: "Svi statusi" },
          { value: "pending", label: "Na čekanju" },
          { value: "earned", label: "Zarađeno" },
          { value: "reversed", label: "Stornirano" },
        ],
      },
      sourceType: {
        value: query.sourceType || "",
        options: [
          { value: "", label: "Svi izvori" },
          { value: "appointment", label: "Termin" },
          { value: "order", label: "Porudžbina" },
          { value: "package_purchase", label: "Paket" },
        ],
      },
    },
  };
}

export function prepareEmployeePayoutsTabData(result, query = {}) {
  return {
    items: result.data.map(mapPayoutRequestRow),
    pagination: buildPortalPagination(result, { basePath: "/moj-nalog/isplate", query }),
    sortControl: resolvePortalSort(query.sort, PAYOUT_SORTS).control,
    filters: {
      status: {
        value: query.status || "",
        options: [
          { value: "", label: "Svi statusi" },
          { value: "requested", label: "Zatraženo" },
          { value: "approved", label: "Odobreno" },
          { value: "paid", label: "Isplaćeno" },
          { value: "rejected", label: "Odbijeno" },
        ],
      },
    },
  };
}

function mapCommissionRow(entry) {
  return {
    id: entry._id?.toString?.() || entry.id,
    izvor: translateCommissionSourceType(entry.sourceType),
    osnovnaVrednost: formatMoney(entry.baseValue),
    procenat: `${entry.rate}%`,
    iznos: formatMoney(entry.amount),
    status: translateCommissionStatus(entry.status),
    datum: entry.earnedAt || entry.createdAt,
    datumDisplay: formatDateTime(entry.earnedAt || entry.createdAt),
  };
}

function mapPayoutRequestRow(request) {
  return {
    iznos: formatMoney(request.amount),
    status: PAYOUT_STATUS_LABELS[request.status] || request.status,
    statusRaw: request.status,
    napomena: request.adminNote || null,
    zatrazeno: formatDateTime(request.requestedAt),
    azurirano: formatDateTime(request.paidAt || request.rejectedAt || request.approvedAt || request.requestedAt),
  };
}