import { buildAdminPagination } from "../../../utils/admin-list.util.js";
import { formatDate, formatDateTime } from "../../../utils/date.time.util.js";
import { formatMoney } from "../../../utils/price.util.js";
import { decryptPhone } from "../../../utils/phone.util.js";

const BASE = "/admin/klub";
const PLANS = `${BASE}/planovi`;

export const CARD_STATUS_LABELS = { active: "Aktivna", paused: "Pauzirana" };
export const recordActions = (data) => ({ title: "Radnje", type: "custom", content: "club-record-actions", data: { ...data, csrfToken: data.csrfToken || "" } });

export const METHOD_LABELS = { cash: "Gotovina", card: "Kartica", bank: "Prenos na račun" };

const fullName = (user) => (user?.firstName ? `${user.firstName} ${user.lastName}` : "Obrisan korisnik");
const crumbs = (...rest) => [{ label: "Admin", url: "/admin" }, { label: "Klub", url: BASE }, ...rest];
const planOption = (p) => ({ value: String(p._id), label: `${p.name} - ${p.visits} dolazaka, ${formatMoney(p.price)}` });
const methodOptions = Object.entries(METHOD_LABELS).map(([value, label]) => ({ value, label }));

export function prepareCardListData(result, query = {}) {
  return {
    items: result.data.map((c) => ({
      id: String(c._id),
      broj: c.number,
      clan: fullName(c.user),
      email: c.user?.email || "",
      doveo: c.referredBy ? fullName(c.referredBy) : "-",
      preostalo: String(c.visitsLeft),
      status: CARD_STATUS_LABELS[c.status],
      od: formatDate(c.createdAt),
    })),
    columns: [
      { key: "broj", label: "Broj kartice" },
      { key: "clan", label: "Član" },
      { key: "email", label: "Email" },
      { key: "doveo", label: "Doveo" },
      { key: "preostalo", label: "Preostalo dolazaka" },
      { key: "status", label: "Status" },
      { key: "od", label: "Član od" },
    ],
    actions: [
      { type: "view", url: `${BASE}/kartice/`, icon: "eye" },
      { type: "edit", url: `${BASE}/kartice/izmena/`, icon: "pencil" },
      { type: "delete", url: `${BASE}/kartice/`, icon: "trash" },
    ],
    pagination: buildAdminPagination(result, { basePath: BASE, query }),
    breadcrumbs: [{ label: "Admin", url: "/admin" }, { label: "Klub", url: null }],
    topbar: {
      searchUrl: BASE,
      search: query.search || "",
      createUrl: `${BASE}/kartice/nova`,
      createLabel: "Nova kartica",
      extraLinks: [{ url: PLANS, label: "Planovi" }],
      filters: [
        {
          type: "select",
          name: "status",
          label: "Status",
          value: query.status || "",
          options: [{ value: "", label: "Sve" }, ...Object.entries(CARD_STATUS_LABELS).map(([value, label]) => ({ value, label }))],
        },
      ],
    },
  };
}

const referrerField = (referrers, value, required) => ({
  name: "referredById",
  label: "Ko ga je doveo (trener ili član)",
  type: "select",
  width: 12,
  value: value || "",
  required,
  options: [{ value: "", label: "Izaberite" }, ...referrers],
});

export function prepareCardFormData({ users = [], plans = [], referrers = [] }, values = {}) {
  return {
    formAction: `${BASE}/kartice`,
    cancelUrl: BASE,
    isEdit: false,
    breadcrumbs: crumbs({ label: "Nova kartica", url: null }),
    fields: [
      {
        name: "userId",
        label: "Korisnik",
        type: "select",
        width: 12,
        value: values.userId || "",
        required: true,
        options: [{ value: "", label: "Izaberite korisnika" }, ...users.map((u) => ({ value: u.id, label: `${u.imePrezime} (${u.email})` }))],
        help: "Osoba mora već imati aktivan nalog.",
      },
      referrerField(referrers, values.referredById, true),
      { name: "planId", label: "Plan (ako je već plaćeno)", type: "select", width: 6, value: values.planId || "", options: [{ value: "", label: "Bez uplate za sada" }, ...plans.map(planOption)] },
      { name: "amountPaid", label: "Uplaćeno (RSD)", type: "number", width: 3, min: 0, step: 1, value: values.amountPaid ?? "", help: "Prazno = cena plana." },
      { name: "method", label: "Način uplate", type: "select", width: 3, value: values.method || "cash", options: methodOptions },
      { name: "notes", label: "Napomena", type: "text", width: 12, value: values.notes || "", max: 300 },
    ],
    submitLabel: "Napravi karticu",
  };
}

export function prepareCardEditFormData(card, values = null, referrers = []) {
  const v = values || card;
  const referrer = values ? values.referredById : card.referredBy?._id && String(card.referredBy._id);
  return {
    formAction: `${BASE}/kartice/${card._id}`,
    cancelUrl: `${BASE}/kartice/${card._id}`,
    isEdit: false,
    breadcrumbs: crumbs({ label: card.number, url: `${BASE}/kartice/${card._id}` }, { label: "Izmena", url: null }),
    fields: [
      { name: "status", label: "Status", type: "select", width: 4, value: v.status, options: Object.entries(CARD_STATUS_LABELS).map(([value, label]) => ({ value, label })) },
      { name: "notes", label: "Napomena", type: "text", width: 8, value: v.notes || "", max: 300 },
      referrerField(referrers, referrer, false),
    ],
    submitLabel: "Sačuvaj karticu",
  };
}

export function preparePlanListData(plans) {
  return {
    items: plans.map((p) => ({
      id: String(p._id),
      naziv: p.name,
      cena: formatMoney(p.price),
      dolasci: String(p.visits),
      vazi: p.validDays ? `${p.validDays} dana` : "Bez roka",
      status: p.isActive ? "Aktivan" : "Neaktivan",
    })),
    columns: [
      { key: "naziv", label: "Naziv" },
      { key: "cena", label: "Cena" },
      { key: "dolasci", label: "Dolazaka" },
      { key: "vazi", label: "Važi" },
      { key: "status", label: "Status" },
    ],
    actions: [
      { type: "edit", url: `${PLANS}/izmena/`, icon: "pencil" },
      { type: "delete", url: `${PLANS}/`, icon: "trash" },
    ],
    pagination: buildAdminPagination({ page: 1, totalPages: 1, limit: plans.length, total: plans.length }, { basePath: PLANS, query: {} }),
    breadcrumbs: crumbs({ label: "Planovi", url: null }),
    topbar: { createUrl: `${PLANS}/novi`, createLabel: "Novi plan", extraLinks: [{ url: BASE, label: "Kartice" }] },
  };
}

export function preparePlanFormData(plan = null, values = null) {
  const v = values || plan || { visits: 10, isActive: true };
  return {
    formAction: plan ? `${PLANS}/${plan._id}` : PLANS,
    cancelUrl: PLANS,
    isEdit: false,
    breadcrumbs: crumbs({ label: "Planovi", url: PLANS }, { label: plan ? plan.name : "Novi plan", url: null }),
    fields: [
      { name: "name", label: "Naziv", type: "text", width: 6, value: v.name || "", required: true, max: 80 },
      { name: "price", label: "Cena (RSD)", type: "number", width: 3, min: 0, step: 1, value: v.price ?? "", required: true },
      { name: "visits", label: "Broj dolazaka", type: "number", width: 3, min: 1, step: 1, value: v.visits ?? "", required: true },
      { name: "validDays", label: "Važi (dana)", type: "number", width: 3, min: 1, step: 1, value: v.validDays ?? "", help: "Prazno = bez roka." },
      { name: "isActive", label: "Aktivan", type: "checkbox", width: 3, value: [v.isActive].flat().pop() !== "0" && !!v.isActive },
      { name: "description", label: "Opis (vide ga članovi)", type: "textarea", width: 12, rows: 6, value: v.description || "" },
    ],
    submitLabel: "Sačuvaj plan",
  };
}

export function prepareCardDetailsData({ card, payments, attendances, visitsLeft }, plans, csrfToken) {
  const phone = card.user?.phone ? decryptPhone(card.user.phone) : "";
  return {
    backUrl: BASE,
    breadcrumbs: crumbs({ label: card.number, url: null }),
    sections: [
      {
        title: "Kartica",
        type: "table",
        rows: [
          { label: "Član", value: fullName(card.user) },
          { label: "Email", value: card.user?.email || "-" },
          { label: "Telefon", value: phone || "-" },
          { label: "Status", value: CARD_STATUS_LABELS[card.status] },
          { label: "Doveo", value: card.referredBy ? fullName(card.referredBy) : "-" },
          { label: "Preostalo dolazaka", value: visitsLeft },
          { label: "Napomena", value: card.notes || "-" },
        ],
      },
      {
        title: "Dolasci i uplate",
        type: "custom",
        content: "club-card-actions",
        data: {
          id: String(card._id),
          csrfToken: csrfToken || "",
          status: card.status,
          visitsLeft,
          plans: plans.map(planOption),
          methods: methodOptions,
          payments: payments.map((p) => ({
            id: String(p._id),
            plan: p.planName,
            paid: formatMoney(p.amountPaid),
            amount: p.amountPaid,
            methodValue: p.method,
            method: METHOD_LABELS[p.method],
            date: formatDateTime(p.paidAt),
            used: `${p.visitsUsed} / ${p.visitsTotal}`,
            expires: p.expiresAt ? formatDate(p.expiresAt) : "bez roka",
            cancelled: p.status === "cancelled",
            canCancel: p.status === "active" && p.visitsUsed === 0,
          })),
          attendances: attendances.map((a) => ({ id: String(a._id), date: formatDateTime(a.attendedAt), voided: !!a.voidedAt })),
        },
      },
    ],
    sidebar: [
      recordActions({
        csrfToken,
        editUrl: `${BASE}/kartice/izmena/${card._id}`,
        editLabel: "Izmeni karticu",
        deleteUrl: `${BASE}/kartice/${card._id}`,
        deleteLabel: "Obriši karticu",
        confirm: "Obrisati karticu? Briše se samo kartica bez uplata i dolazaka.",
      }),
    ],
  };
}
