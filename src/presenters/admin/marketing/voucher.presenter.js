import { buildAdminPagination } from "../../../utils/admin-list.util.js";
import { formatDateTime } from "../../../utils/date.time.util.js";
import { formatMoney } from "../../../utils/price.util.js";
import { VOUCHER_STATE_LABELS } from "../../../services/voucher.service.js";

const BASE = "/admin/vauceri";

export function prepareVoucherListData(result, query = {}) {
  return {
    items: result.data,
    columns: [
      { key: "kod", label: "Kod" },
      { key: "primalac", label: "Primalac" },
      { key: "sta", label: "Šta važi" },
      { key: "placeno", label: "Plaćeno" },
      { key: "preostalo", label: "Preostalo" },
      { key: "status", label: "Status" },
      { key: "vaziDo", label: "Važi do" },
      { key: "poslato", label: "Poslato" },
    ],
    actions: [
      { type: "view", url: `${BASE}/detalji/`, icon: "eye" },
      { type: "post", url: `${BASE}/`, suffix: "/posalji", label: "Pošalji ponovo", icon: "envelope", confirm: "Ponovo poslati vaučer na email primaoca?" },
    ],
    pagination: buildAdminPagination(result, { basePath: BASE, query }),
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Vaučeri", url: null },
    ],
    topbar: {
      searchUrl: BASE,
      search: query.search || "",
      createUrl: `${BASE}/novi`,
      createLabel: "Novi vaučer",
      filters: [
        {
          type: "select",
          name: "status",
          label: "Status",
          value: query.status || "",
          options: [
            { value: "", label: "Svi" },
            { value: "active", label: "Važeći" },
            { value: "cancelled", label: "Poništeni" },
          ],
        },
      ],
    },
  };
}

const toDateInput = (value) => (value ? new Date(value).toISOString().slice(0, 10) : "");

export function prepareVoucherFormData({ serviceOptions = [] } = {}, values = {}) {
  const v = { kind: "service", ...values };
  return {
    formAction: BASE,
    cancelUrl: BASE,
    isEdit: false,
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Vaučeri", url: BASE },
      { label: "Novi vaučer", url: null },
    ],
    fields: [
      { sectionTitle: "Primalac", name: "recipientEmail", label: "Email primaoca", type: "email", width: 6, value: v.recipientEmail || "", required: true, help: "Na ovu adresu odmah stiže vaučer sa kodom i dugmetom za zakazivanje." },
      { name: "recipientName", label: "Ime primaoca", type: "text", width: 3, value: v.recipientName || "", max: 80, help: "Opciono, za pozdrav u mejlu." },
      { name: "buyerName", label: "Ko poklanja", type: "text", width: 3, value: v.buyerName || "", max: 80, help: "Opciono („Poklanja vam …“)." },
      { name: "message", label: "Lična poruka", type: "text", width: 12, value: v.message || "", max: 300, help: "Opciono, jedna rečenica koja ide u mejl." },
      {
        sectionTitle: "Šta vaučer vredi",
        name: "kind",
        label: "Tip vaučera",
        type: "select",
        width: 4,
        value: v.kind,
        required: true,
        options: [
          { value: "service", label: "Besplatna usluga (jednokratno)" },
          { value: "amount", label: "Iznos u dinarima (može na više termina)" },
        ],
        help: "Iznos: ako usluga košta manje, ostatak ostaje za sledeći put; ako košta više, klijent doplaćuje razliku.",
      },
      { name: "amount", label: "Iznos vaučera (samo za tip „Iznos“)", type: "number", width: 4, min: 0, step: 1, value: v.amount ?? "", help: "U dinarima, npr. 5000." },
      { name: "validUntil", label: "Važi do", type: "date", width: 4, value: toDateInput(v.validUntil), help: "Prazno = 90 dana od danas." },
      {
        name: "services",
        label: "Usluge koje vaučer pokriva (samo za tip „Besplatna usluga“)",
        type: "multiselect",
        width: 12,
        value: (Array.isArray(v.services) ? v.services : v.services ? [v.services] : []).map(String),
        options: serviceOptions,
        help: "Klijent bira jednu od označenih usluga. Ako je označena samo jedna, link u mejlu vodi direktno na nju.",
      },
      { sectionTitle: "Uplata", name: "amountPaid", label: "Uplaćeno (RSD)", type: "number", width: 4, min: 0, step: 1, value: v.amountPaid ?? "", required: true, help: "Koliko je stvarno plaćeno. 0 = poklon salona. Ovaj iznos ulazi u izveštaj kao prihod na dan izdavanja." },
      { name: "paymentNote", label: "Napomena o uplati", type: "text", width: 8, value: v.paymentNote || "", max: 200, help: "Samo za vas, npr. „gotovina, 11.12.“ ili „prenos na račun“." },
    ],
    submitLabel: "Napravi i pošalji vaučer",
  };
}

export function prepareVoucherDetailsData({ voucher, state, services, usage }, csrfToken) {
  const remainingLabel = usage?.summary?.preostaliIznos || null;
  return {
    backUrl: BASE,
    sections: [
      {
        title: "Vaučer",
        type: "table",
        rows: [
          { label: "Kod", value: voucher.code },
          { label: "Status", value: VOUCHER_STATE_LABELS[state] },
          { label: "Šta važi", value: voucher.label },
          ...(voucher.kind === "amount"
            ? [
                { label: "Vrednost", value: formatMoney(voucher.amount || 0) },
                { label: "Preostalo", value: remainingLabel || "-" },
              ]
            : [{ label: "Usluge", value: services.map((s) => s.name).join(", ") || "-" }]),
          { label: "Važi do", value: formatDateTime(voucher.validUntil) },
        ],
      },
      {
        title: "Primalac i uplata",
        type: "table",
        rows: [
          { label: "Email primaoca", value: voucher.recipientEmail },
          { label: "Ime primaoca", value: voucher.recipientName || "-" },
          { label: "Ko poklanja", value: voucher.buyerName || "-" },
          { label: "Lična poruka", value: voucher.message || "-" },
          { label: "Uplaćeno", value: formatMoney(voucher.amountPaid || 0) },
          { label: "Napomena o uplati", value: voucher.paymentNote || "-" },
        ],
      },
      {
        title: "Akcije",
        type: "custom",
        content: "voucher-actions",
        data: { id: String(voucher._id), state, csrfToken: csrfToken || "" },
      },
      {
        title: "Iskorišćenja",
        type: "custom",
        content: "coupon-usage-table",
        data: { couponId: voucher.coupon?._id ? String(voucher.coupon._id) : null, ...(usage || { usages: [], releases: [], summary: null }) },
      },
    ],
    sidebar: [
      {
        title: "Vreme",
        type: "table",
        rows: [
          { label: "Napravljen", value: formatDateTime(voucher.createdAt) },
          { label: "Poslat mejlom", value: voucher.sentAt ? `${formatDateTime(voucher.sentAt)} (${voucher.sendCount}x)` : "nije poslat" },
          ...(voucher.status === "cancelled" ? [{ label: "Poništen", value: `${formatDateTime(voucher.cancelledAt)}${voucher.cancelNote ? ` - ${voucher.cancelNote}` : ""}` }] : []),
        ],
      },
    ],
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Vaučeri", url: BASE },
      { label: voucher.code, url: null },
    ],
  };
}

export default { prepareVoucherListData, prepareVoucherFormData, prepareVoucherDetailsData };
