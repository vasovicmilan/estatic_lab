import { formatDateTime } from "../utils/date.time.util.js";
import { formatMoney } from "../utils/price.util.js";

const STATUS_LABELS = { requested: "Zatraženo", approved: "Odobreno", paid: "Isplaćeno", rejected: "Odbijeno" };

export function translateStatus(status) {
  return STATUS_LABELS[status] || status;
}

function getEarnerName(request) {
  if (request.earnerType === "employee") {
    if (request.employeeSnapshot?.name) return request.employeeSnapshot.name;
    const employee = request.employee;
    if (employee && typeof employee === "object" && employee.userId && typeof employee.userId === "object") {
      const first = employee.userId.firstName || "";
      const last = employee.userId.lastName || "";
      return `${first} ${last}`.trim() || "Nepoznato";
    }
    return "Nepoznato";
  }

  const partner = request.partner;
  if (partner && typeof partner === "object" && partner.userId && typeof partner.userId === "object") {
    const first = partner.userId.firstName || "";
    const last = partner.userId.lastName || "";
    return `${first} ${last}`.trim() || "Nepoznato";
  }
  return "Nepoznato";
}

// Admin profile page of whoever the payout belongs to (employee or partner), or null when the
// record has no live reference (e.g. the employee was deleted - the snapshot name still shows).
function getEarnerProfileUrl(request) {
  const ref = request.earnerType === "employee" ? request.employee : request.partner;
  const id = ref && typeof ref === "object" && ref._id ? ref._id : ref;
  if (!id) return null;
  return `/admin/${request.earnerType === "employee" ? "zaposleni" : "partneri"}/detalji/${id.toString()}`;
}

export function mapPayoutRequestForAdminShort(request) {
  return {
    id: request._id.toString(),
    earnerType: request.earnerType === "employee" ? "Zaposleni" : "Partner",
    earnerName: getEarnerName(request),
    iznos: formatMoney(request.amount),
    status: translateStatus(request.status),
    statusRaw: request.status,
    zatrazeno: formatDateTime(request.requestedAt || request.createdAt),
    isplaceno: request.paidAt ? formatDateTime(request.paidAt) : null,
  };
}

/**
 * One row of the payout history on an employee's / partner's admin profile: no earner columns
 * (the page is already about that person), but the admin note and a link to the full request.
 */
export function mapPayoutRequestForHistory(request) {
  return {
    id: request._id.toString(),
    url: `/admin/isplate/detalji/${request._id.toString()}`,
    iznos: formatMoney(request.amount),
    status: translateStatus(request.status),
    statusRaw: request.status,
    zatrazeno: formatDateTime(request.requestedAt || request.createdAt),
    isplaceno: request.paidAt ? formatDateTime(request.paidAt) : null,
    napomena: request.adminNote || null,
  };
}

export function mapPayoutRequestsForAdminList(requests = []) {
  return requests.map(mapPayoutRequestForAdminShort).filter(Boolean);
}

export function mapPayoutRequestForAdminDetail(request) {
  if (!request) return null;
  return {
    id: request._id.toString(),
    earnerType: request.earnerType === "employee" ? "Zaposleni" : "Partner",
    earnerName: getEarnerName(request),
    earnerProfileUrl: getEarnerProfileUrl(request),
    iznos: formatMoney(request.amount),
    status: translateStatus(request.status),
    statusRaw: request.status,
    napomena: request.adminNote || null,
    vreme: {
      zatrazeno: formatDateTime(request.requestedAt || request.createdAt),
      odobreno: request.approvedAt ? formatDateTime(request.approvedAt) : null,
      isplaceno: request.paidAt ? formatDateTime(request.paidAt) : null,
      odbijeno: request.rejectedAt ? formatDateTime(request.rejectedAt) : null,
    },
  };
}

export default { mapPayoutRequestForHistory, mapPayoutRequestForAdminShort, mapPayoutRequestsForAdminList, mapPayoutRequestForAdminDetail, translateStatus };