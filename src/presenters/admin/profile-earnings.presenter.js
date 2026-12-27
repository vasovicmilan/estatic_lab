// Parts shared by the employee and partner admin profiles: tabs, the paginated commission list,
// the paginated payout history.
import { formatMoney } from "../../utils/price.util.js";
import { formatDateTime } from "../../utils/date.time.util.js";
import { translateCommissionSourceType, translateCommissionStatus } from "../../utils/commission-display.util.js";
import { buildAdminPagination } from "../../utils/admin-list.util.js";

const SOURCE_URLS = {
  appointment: (entry) => entry.appointment && `/admin/termini/detalji/${entry.appointment}`,
  order: (entry) => entry.order && `/admin/porudzbine/detalji/${entry.order}`,
  package_purchase: (entry) => entry.packagePurchase && `/admin/kupljeni-paketi/detalji/${entry.packagePurchase}`,
};

const TAB_LABELS = { pregled: "Pregled", zarada: "Zarada", provizije: "Provizije", isplate: "Isplate" };

/** `available` is the list of tab ids this profile has; anything else in ?tab= falls back to the first. */
export function resolveProfileTab(requested, available) {
  return available.includes(requested) ? requested : available[0];
}

export function buildProfileTabs(basePath, available, active) {
  return available.map((id) => ({
    label: TAB_LABELS[id],
    url: id === available[0] ? basePath : `${basePath}?tab=${id}`,
    active: id === active,
  }));
}

export function buildProfilePagination(result, basePath, tab, query = {}) {
  return buildAdminPagination(result, { basePath, query: { tab, ...(query.limit ? { limit: query.limit } : {}) } });
}

export function buildCommissionListSection(result) {
  return {
    title: `Sve provizije (${result.total})`,
    type: "custom",
    content: "employee-earnings",
    data: {
      kpis: [],
      table: {
        columns: ["Datum", "Izvor", "Osnovica", "Procenat", "Iznos", "Status", "Napomena"],
        rows: result.data.map((entry) => {
          const source = translateCommissionSourceType(entry.sourceType);
          const url = SOURCE_URLS[entry.sourceType]?.(entry);
          return [
            formatDateTime(entry.earnedAt || entry.createdAt),
            url ? { text: source, url } : source,
            formatMoney(entry.baseValue),
            `${entry.rate}%`,
            formatMoney(entry.amount),
            translateCommissionStatus(entry.status),
            entry.reversalReason || "—",
          ];
        }),
        empty: "Još nema evidentiranih provizija.",
      },
    },
  };
}

export function buildPayoutHistorySection(payouts, moreUrl) {
  return {
    title: `Istorija isplata (${payouts.total})`,
    type: "custom",
    content: "payout-history-table",
    // total = rows on purpose: paging happens here, so the table only links out to the payouts list
    data: { rows: payouts.data, total: payouts.data.length, moreUrl },
  };
}
