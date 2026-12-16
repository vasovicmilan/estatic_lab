import { formatPrice, formatMoney } from "../../../utils/price.util.js";
import { applyFormSteps } from "../../../utils/form-steps.util.js";
import { buildAdminPagination, markSortableColumns, buildSortState } from "../../../utils/admin-list.util.js";
export const SORT_MAP = {
  aktivan: "isActive",
  kreiran: "createdAt",
};


const DAY_LABELS = {
  monday: "Ponedeljak",
  tuesday: "Utorak",
  wednesday: "Sreda",
  thursday: "Četvrtak",
  friday: "Petak",
  saturday: "Subota",
  sunday: "Nedelja",
};

function translateDay(day) {
  return DAY_LABELS[day] || day;
}

export function prepareEmployeeListData(result, query = {}) {
  return {
    items: result.data,
    columns: markSortableColumns([
      { key: "imePrezime", label: "Ime i prezime" },
      { key: "email", label: "Email" },
      { key: "brojUsluga", label: "Broj usluga" },
      { key: "aktivan", label: "Aktivan" },
      { key: "kreiran", label: "Kreiran" },
    ], SORT_MAP),
    actions: [
      { type: "view", url: "/admin/zaposleni/detalji/", icon: "eye" },
      { type: "edit", url: "/admin/zaposleni/izmena/", icon: "pencil" },
      { type: "delete", url: "/admin/zaposleni/", icon: "trash" },
    ],
    sort: buildSortState(query, SORT_MAP),
    pagination: buildAdminPagination(result, { basePath: "/admin/zaposleni", query }),
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Zaposleni", url: null },
    ],
    topbar: {
      createUrl: "/admin/zaposleni/dodavanje",
      createLabel: "Novi zaposleni",
      searchUrl: "/admin/zaposleni/pretraga",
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

export function prepareEmployeeDetailsData(employee, balance = null, payoutHistory = null) {
  return {
    backUrl: "/admin/zaposleni",
    editUrl: `/admin/zaposleni/izmena/${employee.id}`,
    sections: [
      {
        title: "Podaci o korisniku",
        type: "table",
        rows: [
          { label: "Ime i prezime", value: employee.korisnik.imePrezime },
          { label: "Email", value: employee.korisnik.email },
          { label: "Telefon", value: employee.korisnik.telefon || "-" },
          { label: "Povezan ekspert profil", value: employee.povezaniEkspert?.imePrezime || "Nije povezan" },
        ],
      },
      {
        title: "Usluge",
        type: "list",
        items: employee.usluge,
      },
      {
        title: "Radno vreme",
        type: "table",
        rows: employee.radnoVreme.map((wh) => ({ label: wh.dan, value: wh.termini.join(", ") || "Neradni dan" })),
      },
      // shown whenever the person has payout records (even if they are on a salary now), or is on commission
      ...(payoutHistory && (payoutHistory.total > 0 || balance)
        ? [
            {
              title: "Istorija isplata",
              type: "custom",
              content: "payout-history-table",
              data: {
                rows: payoutHistory.data,
                total: payoutHistory.total,
                moreUrl: `/admin/isplate/zaposleni?employeeId=${encodeURIComponent(employee.id)}`,
              },
            },
          ]
        : []),
    ],
    sidebar: [
      {
        title: "Status",
        type: "table",
        rows: [
          { label: "Aktivan", value: employee.aktivan },
          { label: "Način isplate", value: employee.nacinIsplate },
          ...(employee.procenatProvizije ? [{ label: "Procenat provizije", value: employee.procenatProvizije }] : []),
          { label: "Napomena", value: employee.napomena || "-" },
          { label: "Google Calendar ID", value: employee.googleCalendarId || "Nije povezan" },
          { label: "SrediMe ICS adresa", value: employee.sredimeIcsUrl || "Nije povezana" },
        ],
      },
      ...(balance
        ? [
            {
              title: "Zabeleži isplatu",
              type: "custom",
              content: "payout-record-form",
              data: { earnerType: "employee", earnerId: employee.id, available: formatPrice(balance.available), availableDisplay: formatMoney(balance.available) },
            },
          ]
        : []),
      {
        title: "Vreme",
        type: "table",
        rows: [
          { label: "Kreiran", value: employee.vreme.kreiran },
          { label: "Ažuriran", value: employee.vreme.azuriran },
        ],
      },
    ],
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Zaposleni", url: "/admin/zaposleni" },
      { label: employee.korisnik.imePrezime, url: null },
    ],
  };
}

export function prepareEmployeeFormData(employee = null, { userOptions = [], serviceOptions = [], expertOptions = [] } = {}) {
  const isEdit = !!employee;
  const values = isEdit
    ? employee
    : { userId: "", expert: null, services: [], workingHours: [], payType: "salary", commissionRate: null, isActive: true, notes: "", googleCalendarId: "", sredimeIcsUrl: "" };
  const weekDays = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

  // employee has no slug at all - nothing to hide here, included for consistency
  // with the rest of the admin presenter sweep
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
      help: "Postojeći korisnički nalog koji se promoviše u zaposlenog.",
    });
  }

  fields.push(
    {
      name: "expert",
      label: "Povezani ekspert profil (opciono)",
      type: "select",
      width: 6,
      value: typeof values.expert === "object" ? values.expert?.id ?? values.expert?._id?.toString() : values.expert,
      options: expertOptions,
    },
    {
      name: "services",
      label: "Usluge koje pruža",
      type: "multiselect",
      width: 6,
      value: (values.services || []).map((s) => (typeof s === "object" ? s.id ?? s._id?.toString() : s)),
      options: serviceOptions,
    },
    {
      name: "workingHours",
      label: "Radno vreme",
      type: "schedule",
      width: 12,
      value: values.workingHours || [],
      days: weekDays.map((d) => ({ value: d, label: translateDay(d) })),
      help: "Dodajte jedan ili više termina za svaki radni dan. Dani bez termina se smatraju neradnim.",
    },
    {
      name: "payType",
      label: "Način isplate",
      type: "select",
      width: 6,
      value: values.payType || "salary",
      options: [
        { value: "salary", label: "Fiksna plata" },
        { value: "commission", label: "Provizija" },
      ],
    },
    {
      name: "commissionRate",
      label: "Procenat provizije",
      type: "number",
      width: 6,
      min: 0,
      max: 100,
      step: "0.01",
      value: values.commissionRate,
      help: "Obavezno samo ako je način isplate 'Provizija'.",
    },
    { name: "notes", label: "Napomena", type: "textarea", rows: 3, width: 12, value: values.notes, help: "Najviše 500 karaktera." },
    {
      name: "googleCalendarId",
      label: "Google Calendar ID (opciono)",
      type: "text",
      width: 12,
      value: values.googleCalendarId,
      help: "ID kalendara u koji se automatski upisuju termini ovog zaposlenog (izgleda kao email adresa ili x@group.calendar.google.com). Ostavi prazno ako zaposleni nema povezan kalendar.",
    },
    {
      name: "sredimeIcsUrl",
      label: "SrediMe ICS adresa (opciono)",
      type: "text",
      width: 12,
      value: values.sredimeIcsUrl,
      help: "Link koji je SrediMe dao za ovog zaposlenog (opcija 'URL za izvoz SrediMe zakazivanja u druge softvere'). Koristi se da naš sistem povremeno preuzme termine zakazane preko SrediMe. Ostavi prazno ako zaposleni nije na SrediMe.",
    },
    { name: "isActive", label: "Aktivan", type: "checkbox", width: 6, value: values.isActive }
  );

  const stepped = applyFormSteps(fields, [
    { title: "Osnovno" },
    { title: "Usluge", first: "services" },
    { title: "Radno vreme", first: "workingHours" },
    { title: "Plaćanje", first: "payType" },
    { title: "Integracije", first: "googleCalendarId" },
  ]);

  return {
    formAction: isEdit ? `/admin/zaposleni/${employee.id}` : "/admin/zaposleni",
    isEdit,
    fields: stepped.fields,
    stepped: stepped.stepped,
    weekDays,
    submitLabel: isEdit ? "Sačuvaj izmene" : "Kreiraj profil zaposlenog",
    cancelUrl: "/admin/zaposleni",
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Zaposleni", url: "/admin/zaposleni" },
      { label: isEdit ? "Izmena" : "Novi zaposleni", url: null },
    ],
  };
}