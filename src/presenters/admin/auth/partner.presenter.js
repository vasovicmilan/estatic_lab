import { formatPrice, formatMoney } from "../../../utils/price.util.js";
import { escapeHtml } from "../../../utils/html.util.js";
import { buildProfileTabs, buildProfilePagination, buildCommissionListSection, buildPayoutHistorySection } from "../profile-earnings.presenter.js";
import { buildAdminPagination, markSortableColumns, buildSortState } from "../../../utils/admin-list.util.js";
export const SORT_MAP = {
  procenatProvizijeUsluge: "commissionRateServices",
  procenatProvizijeArtikli: "commissionRateProducts",
  aktivan: "isActive",
  kreiran: "createdAt",
};


// The coupon's main, always-required block (see coupon.model.js) - covers
// services/packages. Every coupon has this, unlike the artikli block below.
function describeServiceDiscount(coupon) {
  const discount = coupon.discountType === "percentage" ? `${coupon.discountValue}%` : formatMoney(coupon.discountValue);
  return `${discount} popust`;
}

// The coupon's separate, OPT-IN artikli (products) block - null/absent when
// this coupon was never configured to cover product orders at all (see
// coupon.model.js's own comment on productDiscount - restrictive by default,
// not every referral code is meant to reach the shop). Shown explicitly
// either way so an admin never has to guess whether "no artikli line" means
// "not configured" or "the page forgot to render it" - see coupon.service.js's
// resolveProductCouponEligibility for the same excludedCategories concept
// this reuses for the exclusion note. categoryNamesById resolves those ids
// into names; pass {} to just omit the exclusion note if names aren't needed.
function describeCouponProductDiscount(productDiscount, categoryNamesById = {}) {
  if (!productDiscount) return "Ne važi za artikle";

  const discount =
    productDiscount.discountType === "percentage" ? `${productDiscount.discountValue}%` : formatMoney(productDiscount.discountValue);
  const base = `${discount} popust`;

  const excludedNames = (productDiscount.excludedCategories || []).map((id) => categoryNamesById[id]).filter(Boolean);
  if (excludedNames.length === 0) return base;
  return `${base} (osim: ${excludedNames.join(", ")})`;
}

export function preparePartnerListData(result, query = {}) {
  return {
    items: result.data,
    columns: markSortableColumns([
      { key: "imePrezime", label: "Ime i prezime" },
      { key: "email", label: "Email" },
      { key: "procenatProvizijeUsluge", label: "Provizija - usluge/paketi" },
      { key: "procenatProvizijeArtikli", label: "Provizija - artikli" },
      { key: "aktivan", label: "Aktivan" },
      { key: "kreiran", label: "Kreiran" },
    ], SORT_MAP),
    actions: [
      { type: "view", url: "/admin/partneri/detalji/", icon: "eye" },
      { type: "edit", url: "/admin/partneri/izmena/", icon: "pencil" },
      { type: "delete", url: "/admin/partneri/", icon: "trash" },
    ],
    sort: buildSortState(query, SORT_MAP),
    pagination: buildAdminPagination(result, { basePath: "/admin/partneri", query }),
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Partneri", url: null },
    ],
    topbar: {
      createUrl: "/admin/partneri/dodavanje",
      createLabel: "Novi partner",
      searchUrl: "/admin/partneri/pretraga",
      search: query.search || "",
      filters: [
        {
          type: "select",
          name: "isActive",
          label: "Status",
          value: query.isActive || "",
          options: [
            { value: "", label: "Svi" },
            { value: "true", label: "Aktivni" },
            { value: "false", label: "Neaktivni" },
          ],
        },
      ],
    },
  };
}

// what was sold through this partner's codes and what the partner earned from it
function buildPartnerEarningsSection(balance, earnings) {
  const { months, period, allTime } = earnings;
  const thisMonth = months.at(-1);
  const lastMonth = months.at(-2);
  const kpi = (label, row) => ({ label, value: formatMoney(row?.commission), hint: `promet: ${formatMoney(row?.base)}` });

  return {
    title: "Zarada partnera",
    type: "custom",
    content: "employee-earnings",
    data: {
      note: "Provizije koje su zarađene i promet na koji su obračunate. Porudžbine koje još nisu završene i stornirane provizije nisu uračunate.",
      kpis: [
        kpi("Ovaj mesec", thisMonth),
        kpi("Prošli mesec", lastMonth),
        kpi("Poslednjih 12 meseci", period),
        kpi("Od početka", allTime),
        ...(balance
          ? [
              { label: "Isplaćeno", value: formatMoney(balance.paid) },
              { label: "Čeka isplatu", value: formatMoney(balance.reserved), hint: "zatraženo ili odobreno" },
              { label: "Raspoloživo za isplatu", value: formatMoney(balance.available) },
            ]
          : []),
      ],
      chart: {
        title: "Po mesecima",
        type: "bar",
        labels: months.map((m) => m.label),
        datasets: [
          { label: "Promet", data: months.map((m) => m.base), backgroundColor: "#0d6efd" },
          { label: "Provizija", data: months.map((m) => m.commission), backgroundColor: "#198754" },
        ],
        valueSuffix: "",
        empty: period.base === 0 && period.commission === 0,
      },
      table: {
        title: "Mesečni pregled",
        columns: ["Mesec", "Provizija (broj)", "Promet", "Zarada"],
        rows: [...months]
          .reverse()
          .filter((m) => m.count > 0)
          .map((m) => [m.label, m.count, formatMoney(m.base), formatMoney(m.commission)]),
        empty: "Nema zarađenih provizija u poslednjih 12 meseci.",
      },
    },
  };
}

export const PARTNER_PROFILE_TABS = ["pregled", "zarada", "provizije", "isplate"];

/**
 * @param {object} partner mapped admin detail
 * @param {object} view what the active tab needs: { tab, query, balance, coupons, categoryNamesById, earnings, commissions, payouts }
 */
export function preparePartnerDetailsData(partner, { tab = "pregled", query = {}, balance = null, coupons = [], categoryNamesById = {}, earnings = null, commissions = null, payouts = null } = {}) {
  const basePath = `/admin/partneri/detalji/${partner.id}`;
  let sections = [];
  let pagination = null;

  if (tab === "pregled") {
    sections = [
      {
        title: "Podaci o korisniku",
        type: "table",
        rows: [
          { label: "Ime i prezime", value: partner.korisnik.imePrezime },
          { label: "Email", value: partner.korisnik.email },
          { label: "Telefon", value: partner.korisnik.telefon || "-" },
        ],
      },
      {
        title: "Referalni kodovi",
        type: "table",
        rows:
          coupons.length > 0
            ? coupons.map((c) => ({
                label: c.code,
                html: [
                  escapeHtml(`Usluge/paketi: ${describeServiceDiscount(c)}${c.isActive ? "" : " (neaktivan)"}`),
                  escapeHtml(`Artikli: ${describeCouponProductDiscount(c.productDiscount, categoryNamesById)}`),
                  `<a href="/admin/kuponi/detalji/${encodeURIComponent(c.id)}">detalji</a>`,
                ].join("<br>"),
              }))
            : [{ label: "Nema dodeljenih kodova", html: `<a href="/admin/kuponi/dodavanje">Kreiraj kupon za ovog partnera</a>` }],
      },
    ];
  } else if (tab === "zarada" && earnings) {
    sections = [buildPartnerEarningsSection(balance, earnings)];
  } else if (tab === "provizije" && commissions) {
    sections = [buildCommissionListSection(commissions)];
    pagination = buildProfilePagination(commissions, basePath, tab, query);
  } else if (tab === "isplate" && payouts) {
    sections = [buildPayoutHistorySection(payouts, `/admin/isplate/partneri?partnerId=${encodeURIComponent(partner.id)}`)];
    pagination = buildProfilePagination(payouts, basePath, tab, query);
  }

  return {
    backUrl: "/admin/partneri",
    editUrl: `/admin/partneri/izmena/${partner.id}`,
    tabs: buildProfileTabs(basePath, PARTNER_PROFILE_TABS, tab),
    hasCharts: tab === "zarada",
    pagination,
    sections,
    sidebar: [
      {
        title: "Status",
        type: "table",
        rows: [
          { label: "Provizija - usluge/paketi", value: partner.procenatProvizijeUsluge },
          { label: "Provizija - artikli", value: partner.procenatProvizijeArtikli },
          { label: "Max. provizija po transakciji - usluge/paketi", value: partner.maxProvizijaUsluge },
          { label: "Max. provizija po transakciji - artikli", value: partner.maxProvizijaArtikli },
          { label: "Aktivan", value: partner.aktivan },
          { label: "Napomena", value: partner.napomena || "-" },
        ],
      },
      ...(balance && (tab === "pregled" || tab === "isplate")
        ? [
            {
              title: "Stanje",
              type: "table",
              rows: [
                { label: "Ukupno zarađeno", value: formatMoney(balance.earned) },
                { label: "Isplaćeno", value: formatMoney(balance.paid) },
                { label: "Rezervisano (na čekanju)", value: formatMoney(balance.reserved) },
                { label: "Raspoloživo za isplatu", value: formatMoney(balance.available) },
              ],
            },
          ]
        : []),
      ...(tab === "isplate" && balance
        ? [
            {
              title: "Zabeleži isplatu",
              type: "custom",
              content: "payout-record-form",
              data: { earnerType: "partner", earnerId: partner.id, available: formatPrice(balance.available), availableDisplay: formatMoney(balance.available) },
            },
          ]
        : []),
      {
        title: "Vreme",
        type: "table",
        rows: [
          { label: "Kreiran", value: partner.vreme.kreiran },
          { label: "Ažuriran", value: partner.vreme.azuriran },
        ],
      },
    ],
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Partneri", url: "/admin/partneri" },
      { label: partner.korisnik.imePrezime, url: null },
    ],
  };
}

export function preparePartnerFormData(partner = null, { userOptions = [] } = {}) {
  const isEdit = !!partner;
  const values = isEdit
    ? partner
    : {
        userId: "",
        commissionRateServices: "",
        commissionRateProducts: "",
        maxCommissionAmountServices: null,
        maxCommissionAmountProducts: null,
        isActive: true,
        notes: "",
      };

  const fields = [];

  if (!isEdit) {
    fields.push({
      name: "userId",
      label: "Korisnik",
      type: "select",
      required: true,
      width: 12,
      value: values.userId,
      options: userOptions,
      help: "Postojeći korisnički nalog koji se promoviše u partnera.",
    });
  }

  fields.push(
    {
      name: "commissionRateServices",
      label: "Procenat provizije - usluge i paketi",
      type: "number",
      required: true,
      min: 0,
      max: 100,
      step: "0.01",
      width: 6,
      value: values.commissionRateServices,
      help: "Procenat od diskontovane vrednosti termina/paketa koji partner dobija kao proviziju.",
    },
    {
      name: "commissionRateProducts",
      label: "Procenat provizije - artikli (shop)",
      type: "number",
      required: true,
      min: 0,
      max: 100,
      step: "0.01",
      width: 6,
      value: values.commissionRateProducts,
      help: "Odvojeno od gornje stope - katalog artikala ide od sitnog potrošnog materijala do skupih uređaja, pa ista % stopa retko ima smisla za oboje.",
    },
    {
      name: "maxCommissionAmountServices",
      label: "Maksimalna provizija po transakciji - usluge/paketi u RSD (opciono)",
      type: "number",
      min: 0,
      step: "0.01",
      width: 6,
      value: values.maxCommissionAmountServices,
    },
    {
      name: "maxCommissionAmountProducts",
      label: "Maksimalna provizija po transakciji - artikli u RSD (opciono)",
      type: "number",
      min: 0,
      step: "0.01",
      width: 6,
      value: values.maxCommissionAmountProducts,
      help: "Preporučeno podesiti ako partner ima kupon koji važi i za skuplje uređaje - sprečava da jedna velika porudžbina generiše neproporcionalno visoku proviziju.",
    },
    { name: "notes", label: "Napomena", type: "textarea", rows: 3, width: 12, value: values.notes, help: "Najviše 500 karaktera." },
    { name: "isActive", label: "Aktivan", type: "checkbox", width: 6, value: values.isActive }
  );

  return {
    formAction: isEdit ? `/admin/partneri/${partner.id}` : "/admin/partneri",
    isEdit,
    fields,
    submitLabel: isEdit ? "Sačuvaj izmene" : "Kreiraj profil partnera",
    cancelUrl: "/admin/partneri",
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Partneri", url: "/admin/partneri" },
      { label: isEdit ? "Izmena" : "Novi partner", url: null },
    ],
  };
}