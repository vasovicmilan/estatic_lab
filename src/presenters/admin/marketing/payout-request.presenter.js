import { escapeHtml } from "../../../utils/html.util.js";
import { formatMoney } from "../../../utils/price.util.js";
import { buildAdminPagination, markSortableColumns, buildSortState } from "../../../utils/admin-list.util.js";

// `earnerName` is resolved from the employee/partner record, not a column on
// PayoutRequest, so it is not sortable (same as api/v1 PAYOUT_SORT_FIELDS).
export const SORT_MAP = {
  earnerType: "earnerType",
  iznos: "amount",
  status: "status",
  zatrazeno: "requestedAt",
};

const LIST_PATHS = { partner: "/admin/isplate/partneri", employee: "/admin/isplate/zaposleni" };

function summaryCard(label, bucket, tone) {
  return { label, value: formatMoney(bucket.sum), count: bucket.count, tone };
}

/**
 * Payout list. `earnerType` ("partner" | "employee" | null = all) is the tab the admin is on: a
 * typed tab drops the "Tip" column and filter (it would be the same on every row), adds the paid
 * date, and shows its own totals. `totals` comes from payoutRequestService.getPayoutTotals.
 */
export function preparePayoutRequestListData(result, query = {}, { earnerType = null, totals = null } = {}) {
  const basePath = LIST_PATHS[earnerType] || "/admin/isplate";
  const tabs = [
    { label: "Svi", url: "/admin/isplate", active: !earnerType },
    { label: "Partneri", url: LIST_PATHS.partner, active: earnerType === "partner" },
    { label: "Zaposleni", url: LIST_PATHS.employee, active: earnerType === "employee" },
  ];

  const columns = [
    ...(earnerType ? [] : [{ key: "earnerType", label: "Tip" }]),
    { key: "earnerName", label: earnerType === "partner" ? "Partner" : earnerType === "employee" ? "Zaposleni" : "Ime" },
    { key: "iznos", label: "Iznos" },
    { key: "status", label: "Status" },
    { key: "zatrazeno", label: "Zatraženo" },
    ...(earnerType ? [{ key: "isplaceno", label: "Isplaćeno" }] : []),
  ];

  const filters = [
    {
      type: "select",
      name: "status",
      label: "Status",
      value: query.status || "",
      options: [
        { value: "", label: "Svi" },
        { value: "requested", label: "Zatraženo" },
        { value: "approved", label: "Odobreno" },
        { value: "paid", label: "Isplaćeno" },
        { value: "rejected", label: "Odbijeno" },
      ],
    },
    ...(earnerType
      ? []
      : [
          {
            type: "select",
            name: "earnerType",
            label: "Tip",
            value: query.earnerType || "",
            options: [
              { value: "", label: "Svi" },
              { value: "employee", label: "Zaposleni" },
              { value: "partner", label: "Partner" },
            ],
          },
        ]),
  ];

  return {
    items: result.data,
    columns: markSortableColumns(columns, SORT_MAP),
    sort: buildSortState(query, SORT_MAP),
    actions: [{ type: "view", url: "/admin/isplate/detalji/", icon: "eye" }],
    pagination: buildAdminPagination(result, { basePath, query }),
    tabs,
    summary: totals
      ? [
          summaryCard("Isplaćeno ukupno", totals.paid, "success"),
          summaryCard("Čeka isplatu (zatraženo + odobreno)", totals.pending, "warning"),
          summaryCard("Odbijeno", totals.rejected, "secondary"),
        ]
      : null,
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Isplate", url: earnerType ? "/admin/isplate" : null },
      ...(earnerType ? [{ label: earnerType === "partner" ? "Partneri" : "Zaposleni", url: null }] : []),
    ],
    topbar: {
      search: "",
      // the profile pages link here with ?partnerId= / ?employeeId=; keep it when the status changes
      keepParams: ["partnerId", "employeeId"],
      filters,
    },
  };
}

export function preparePayoutRequestDetailsData(request) {
  const actionsByStatus = {
    requested: [
      { label: "Odobri", url: `/admin/isplate/${request.id}/odobri`, variant: "primary" },
      { label: "Označi kao isplaćeno", url: `/admin/isplate/${request.id}/isplati`, variant: "success" },
      { label: "Odbij", url: `/admin/isplate/${request.id}/odbij`, variant: "danger" },
    ],
    approved: [
      { label: "Označi kao isplaćeno", url: `/admin/isplate/${request.id}/isplati`, variant: "success" },
      { label: "Odbij", url: `/admin/isplate/${request.id}/odbij`, variant: "danger" },
    ],
    paid: [],
    rejected: [],
  };

  return {
    backUrl: "/admin/isplate",
    sections: [
      {
        title: "Podaci o zahtevu",
        type: "table",
        rows: [
          { label: "Tip", value: request.earnerType },
          request.earnerProfileUrl
            ? { label: "Ime", html: `<a href="${escapeHtml(request.earnerProfileUrl)}">${escapeHtml(request.earnerName)}</a>` }
            : { label: "Ime", value: request.earnerName },
          { label: "Iznos", value: request.iznos },
          { label: "Status", value: request.status },
          { label: "Napomena", value: request.napomena || "-" },
        ],
      },
    ],
    sidebar: [
      {
        title: "Promena statusa",
        type: "custom",
        content: "payout-request-status-actions",
        data: { requestId: request.id, actions: actionsByStatus[request.statusRaw] || [] },
      },
      {
        title: "Vreme",
        type: "table",
        rows: [
          { label: "Zatraženo", value: request.vreme.zatrazeno },
          { label: "Odobreno", value: request.vreme.odobreno || "-" },
          { label: "Isplaćeno", value: request.vreme.isplaceno || "-" },
          { label: "Odbijeno", value: request.vreme.odbijeno || "-" },
        ],
      },
    ],
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Isplate", url: "/admin/isplate" },
      { label: request.earnerName, url: null },
    ],
  };
}