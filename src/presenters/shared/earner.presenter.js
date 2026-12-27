// The commission and payout rows and filters of an earner's own pages - the same for an
// employee and a partner.
import { formatDateTime } from "../../utils/date.time.util.js";
import { formatMoney } from "../../utils/price.util.js";
import { translateCommissionSourceType, translateCommissionStatus } from "../../utils/commission-display.util.js";
import { translatePayoutStatus } from "../../utils/payout-display.util.js";
import { buildPortalPagination, resolvePortalSort, COMMISSION_SORTS, PAYOUT_SORTS } from "../../utils/portal-list.util.js";

const COMMISSION_STATUSES = ["pending", "earned", "reversed"];
const SOURCE_TYPES = ["appointment", "package_purchase", "order"];
const PAYOUT_STATUSES = ["requested", "approved", "paid", "rejected"];

const options = (allLabel, values, translate) => [{ value: "", label: allLabel }, ...values.map((value) => ({ value, label: translate(value) }))];

export function mapCommissionRow(entry) {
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

export function mapPayoutRequestRow(request) {
  return {
    iznos: formatMoney(request.amount),
    status: translatePayoutStatus(request.status),
    statusRaw: request.status,
    napomena: request.adminNote || null,
    zatrazeno: formatDateTime(request.requestedAt),
    // whichever of these actually happened, for a compact "last update" column -
    // paid/rejected are terminal so at most one of them is ever set alongside approvedAt
    azurirano: formatDateTime(request.paidAt || request.rejectedAt || request.approvedAt || request.requestedAt),
  };
}

export function prepareCommissionsTabData(result, query = {}, { basePath, sourceTypes = SOURCE_TYPES }) {
  return {
    items: result.data.map(mapCommissionRow),
    pagination: buildPortalPagination(result, { basePath, query }),
    sortControl: resolvePortalSort(query.sort, COMMISSION_SORTS).control,
    filters: {
      status: { value: query.status || "", options: options("Svi statusi", COMMISSION_STATUSES, translateCommissionStatus) },
      sourceType: { value: query.sourceType || "", options: options("Svi izvori", sourceTypes, translateCommissionSourceType) },
    },
  };
}

export function preparePayoutsTabData(result, query = {}, { basePath }) {
  return {
    items: result.data.map(mapPayoutRequestRow),
    pagination: buildPortalPagination(result, { basePath, query }),
    sortControl: resolvePortalSort(query.sort, PAYOUT_SORTS).control,
    filters: {
      status: { value: query.status || "", options: options("Svi statusi", PAYOUT_STATUSES, translatePayoutStatus) },
    },
  };
}
