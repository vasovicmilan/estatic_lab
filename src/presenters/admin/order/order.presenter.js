import { formatMoney } from "../../../utils/price.util.js";
import { buildPaymentChoice, buildPaymentSection, buildPaymentSummary, buildRefundChoice } from "../payment.presenter.js";
import { buildDetailTabs } from "../detail-tabs.presenter.js";
import { canEditContactInfo, getAllowedStatuses } from "../../../models/order-status-transitions.js";
import { buildAdminPagination, markSortableColumns, buildSortState } from "../../../utils/admin-list.util.js";
export const SORT_MAP = {
  status: "status",
  datum: "createdAt",
};


export function prepareOrderListData(result, query = {}) {
  return {
    items: result.data,
    columns: markSortableColumns([
      { key: "korisnik", label: "Korisnik" },
      { key: "brojStavki", label: "Stavki" },
      { key: "ukupnaCena", label: "Ukupno" },
      { key: "status", label: "Status" },
      { key: "datum", label: "Datum" },
    ], SORT_MAP),
    actions: [{ type: "view", url: "/admin/porudzbine/detalji/", icon: "eye" }],
    sort: buildSortState(query, SORT_MAP),
    pagination: buildAdminPagination(result, { basePath: "/admin/porudzbine", query }),
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Porudžbine", url: null },
    ],
    topbar: {
      createUrl: "/admin/porudzbine/rucno-kreiranje",
      createLabel: "Nova porudžbina (ručno)",
      searchUrl: "/admin/porudzbine/pretraga",
      search: query.search || "",
      filters: [
        {
          type: "select",
          name: "status",
          label: "Status",
          value: query.status || "",
          options: [
            { value: "", label: "Svi statusi" },
            { value: "pending", label: "Na čekanju" },
            { value: "processing", label: "U obradi" },
            { value: "shipped", label: "Poslato" },
            { value: "delivered", label: "Dostavljeno" },
            { value: "completed", label: "Završeno" },
            { value: "cancelled", label: "Otkazano" },
            { value: "returned", label: "Vraćeno" },
            { value: "refunded", label: "Refundirano" },
          ],
        },
        { type: "text", name: "dateFrom", label: "Od datuma", value: query.dateFrom || "" },
        { type: "text", name: "dateTo", label: "Do datuma", value: query.dateTo || "" },
      ],
    },
  };
}

// Items of a delivered order can come back one by one; the whole order at once stays a status action.
function returnSection(order, payments) {
  const items = order.stavke
    .map((s, index) => ({ index, label: `${s.naziv} - ${s.varijanta}`, max: s.kolicina - s.vraceno }))
    .filter((item) => item.max > 0);
  if (!["delivered", "completed"].includes(order.statusRaw) || items.length === 0) return [];
  return [
    {
      title: "Vraćanje dela porudžbine",
      type: "custom",
      content: "order-return-form",
      tab: "uplate",
      data: {
        actionUrl: `/admin/porudzbine/${order.id}/vrati-stavke`,
        items,
        canRefund: payments?.placeno > 0,
        maxRefund: payments?.placeno || 0,
        methods: payments?.nacini || [],
      },
    },
  ];
}

// same cutoff as the service: once the parcel is on its way the address cannot change
function contactSection(order) {
  if (!canEditContactInfo(order.statusRaw)) return [];
  const a = order.adresa || {};
  return [
    {
      title: "Izmena telefona i adrese",
      tab: "pregled",
      type: "custom",
      content: "order-contact-form",
      data: {
        actionUrl: `/admin/porudzbine/${order.id}/kontakt`,
        fields: [
          { id: "contact-phone", name: "phone", label: "Telefon", type: "tel", max: 30, value: order.korisnik.telefon || "" },
          { id: "contact-city", name: "address[city]", label: "Grad", max: 100, value: a.grad || "", half: true },
          { id: "contact-postal", name: "address[postalCode]", label: "Poštanski broj", max: 20, value: a.postanskiBroj || "", half: true },
          { id: "contact-street", name: "address[street]", label: "Ulica", max: 150, value: a.ulica || "", half: true },
          { id: "contact-number", name: "address[number]", label: "Broj", max: 20, value: a.broj || "", half: true },
        ],
      },
    },
  ];
}

export function prepareOrderDetailsData(order, { payments = null } = {}) {
  const allowedNextStatuses = getAllowedStatuses(order.statusRaw, "admin");

  const actionMap = {
    pending: { label: "Ponovo otvori porudžbinu", url: `/admin/porudzbine/${order.id}/ponovo-otvori`, variant: "secondary", needsReason: false },
    processing: { label: "Označi kao u obradi", url: `/admin/porudzbine/${order.id}/obradi`, variant: "primary", needsReason: false },
    shipped: { label: "Označi kao poslato", url: `/admin/porudzbine/${order.id}/posalji`, variant: "primary", needsReason: false },
    delivered: { label: "Označi kao dostavljeno", url: `/admin/porudzbine/${order.id}/dostavi`, variant: "success", needsReason: false },
    completed: { label: "Označi kao završeno", url: `/admin/porudzbine/${order.id}/zavrsi`, variant: "success", needsReason: false, choice: buildPaymentChoice(payments) },
    cancelled: { label: "Otkaži porudžbinu", url: `/admin/porudzbine/${order.id}/otkazi`, variant: "danger", needsReason: true },
    returned: { label: "Označi kao vraćeno", url: `/admin/porudzbine/${order.id}/vrati`, variant: "warning", needsReason: true },
    refunded: { label: "Označi kao refundirano", url: `/admin/porudzbine/${order.id}/refundiraj`, variant: "warning", needsReason: false, choice: buildRefundChoice(payments) },
  };
  const statusActions = allowedNextStatuses.map((status) => actionMap[status]).filter(Boolean);

  const sections = [
    {
      title: "Korisnik",
      tab: "pregled",
      type: "table",
      rows: [
        { label: "Ime", value: order.korisnik.ime },
        { label: "Email", value: order.korisnik.email },
        { label: "Telefon", value: order.korisnik.telefon || "-" },
      ],
    },
    {
      title: "Adresa za dostavu",
      tab: "pregled",
      type: "table",
      rows: order.adresa
        ? [
            { label: "Grad", value: order.adresa.grad },
            { label: "Poštanski broj", value: order.adresa.postanskiBroj },
            { label: "Ulica i broj", value: `${order.adresa.ulica} ${order.adresa.broj}` },
          ]
        : [{ label: "Adresa", value: "-" }],
    },
    ...contactSection(order),
    {
      title: "Stavke",
      tab: "pregled",
      wide: true,
      type: "table",
      rows: order.stavke.map((s) => ({
        label: `${s.naziv} - ${s.varijanta}`,
        value: `${s.kolicina} x ${formatMoney(s.cena)} = ${formatMoney(s.ukupno)}${s.vraceno ? ` (vraćeno: ${s.vraceno} kom.)` : ""}`,
      })),
    },
    {
      title: "Cena",
      tab: "pregled",
      type: "table",
      rows: [
        { label: "Subtotal", value: formatMoney(order.subtotal) },
        { label: "Dostava", value: formatMoney(order.dostava) },
        { label: "Kupon", value: order.kupon || "-" },
        { label: "Popust", value: formatMoney(order.popust) },
        { label: "Ukupno", value: order.ukupnaCena },
        ...(order.vrednostVracenog ? [{ label: "Vrednost vraćene robe", value: `− ${formatMoney(order.vrednostVracenog)}` }] : []),
      ],
    },
  ];
  const sidebar = [
    {
      title: "Promena statusa",
      type: "custom",
      content: "order-status-actions",
      data: {
        orderId: order.id,
        currentStatus: order.status,
        actions: statusActions,
      },
    },
    ...buildPaymentSummary(payments, { tab: "uplate", tabLabel: "Uplate i vraćanje" }),
    ...buildPaymentSection(payments, `/admin/porudzbine/${order.id}/uplate`, { tab: "uplate" }),
    ...returnSection(order, payments),
    {
      title: "Otkazivanje/vraćanje",
      tab: "istorija",
      type: "table",
      rows: [
        { label: "Otkazao", value: order.otkazao || "-" },
        { label: "Otkazano u", value: order.otkazanoU || "-" },
        { label: "Razlog otkazivanja", value: order.razlogOtkazivanja || "-" },
        { label: "Razlog vraćanja", value: order.razlogVracanja || "-" },
      ],
    },
    {
      title: "Napomena",
      tab: "pregled",
      type: "table",
      rows: [{ label: "Napomena kupca", value: order.napomena || "-" }],
    },
    {
      title: "Vreme",
      tab: "istorija",
      type: "table",
      rows: [
        { label: "Naručeno", value: order.vreme.naruceno },
        { label: "U obradi od", value: order.vreme.uObradiOd || "-" },
        { label: "Poslato", value: order.vreme.poslatoU || "-" },
        { label: "Dostavljeno", value: order.vreme.dostavljenoU || "-" },
        { label: "Završeno", value: order.vreme.zavrsenoU || "-" },
      ],
    },
  ];

  return {
    backUrl: "/admin/porudzbine",
    sections,
    sidebar,
    detailTabs: buildDetailTabs([...sections, ...sidebar], [
      { id: "pregled", label: "Pregled" },
      { id: "uplate", label: "Uplate i vraćanje" },
      { id: "istorija", label: "Istorija" },
    ]),
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Porudžbine", url: "/admin/porudzbine" },
      { label: order.korisnik.ime, url: null },
    ],
  };
}

export default {
  prepareOrderListData,
  prepareOrderDetailsData,
};