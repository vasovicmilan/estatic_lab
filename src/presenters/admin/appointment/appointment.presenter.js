import { buildPaymentChoice, buildPaymentSection, buildPaymentSummary } from "../payment.presenter.js";
import { buildDetailTabs } from "../detail-tabs.presenter.js";
import { getAllowedStatuses } from "../../../models/appointment-status-transitions.js";
import { buildAdminPagination, markSortableColumns, buildSortState } from "../../../utils/admin-list.util.js";

// Only scalar columns on the Appointment document are sortable - `korisnik` and
// `usluga` are display strings assembled from populated/snapshot data, not a
// single field a query can ORDER BY. Same field mapping as the api/v1
// admin-appointment.controller's APPOINTMENT_SORT_FIELDS.
export const SORT_MAP = {
  datum: "startTime",
  status: "status",
  konacnaCena: "finalPrice",
};

export function prepareAppointmentListData(result, query = {}) {
  return {
    items: result.data,
    columns: markSortableColumns(
      [
        { key: "korisnik", label: "Korisnik" },
        { key: "usluga", label: "Usluga" },
        { key: "datum", label: "Termin" },
        { key: "status", label: "Status" },
        { key: "konacnaCena", label: "Cena" },
      ],
      SORT_MAP
    ),
    sort: buildSortState(query, SORT_MAP),
    actions: [
      { type: "view", url: "/admin/termini/detalji/", icon: "eye" },
      { type: "delete", url: "/admin/termini/", icon: "trash" },
    ],
    pagination: buildAdminPagination(result, { basePath: "/admin/termini", query }),
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Termini", url: null },
    ],
    topbar: {
      createUrl: "/admin/termini/rucno-kreiranje",
      createLabel: "Novi termin (ručno)",
      searchUrl: "/admin/termini/pretraga",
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
            { value: "confirmed", label: "Potvrđeno" },
            { value: "rejected", label: "Odbijeno" },
            { value: "cancelled", label: "Otkazano" },
            { value: "completed", label: "Završeno" },
            { value: "no_show", label: "Nije se pojavio/la" },
          ],
        },
        {
          type: "select",
          name: "when",
          label: "Vreme",
          value: query.when || "",
          options: [
            { value: "", label: "Svi termini" },
            { value: "today", label: "Danas" },
            { value: "upcoming", label: "Predstojeći" },
            { value: "past", label: "Prošli" },
          ],
        },
        { type: "text", name: "dateFrom", label: "Od datuma", value: query.dateFrom || "" },
        { type: "text", name: "dateTo", label: "Do datuma", value: query.dateTo || "" },
        {
          type: "select",
          name: "unassignedOnly",
          label: "Dodela terapeuta",
          value: query.unassignedOnly || "",
          options: [
            { value: "", label: "Svi" },
            { value: "true", label: "Samo nedodeljeni" },
          ],
        },
        {
          type: "select",
          name: "unclosedOnly",
          label: "Zatvaranje",
          value: query.unclosedOnly || "",
          options: [
            { value: "", label: "Svi" },
            { value: "true", label: "Prošli, a nezatvoreni" },
          ],
        },
      ],
    },
  };
}

export function prepareAppointmentDetailsData(appointment, { employeeOptions = [], payments = null } = {}) {
  const allowedNextStatuses = getAllowedStatuses(appointment.statusRaw, "admin");

  const actionMap = {
    confirmed: { label: "Potvrdi termin", url: `/admin/termini/${appointment.id}/potvrdi`, variant: "success", needsReason: false },
    rejected: { label: "Odbij termin", url: `/admin/termini/${appointment.id}/odbij`, variant: "danger", needsReason: true },
    cancelled: { label: "Otkaži termin", url: `/admin/termini/${appointment.id}/otkazi`, variant: "warning", needsReason: true },
    completed: { label: "Označi kao završen", url: `/admin/termini/${appointment.id}/zavrsi`, variant: "primary", needsReason: false, choice: buildPaymentChoice(payments) },
    no_show: { label: "Klijent se nije pojavio", url: `/admin/termini/${appointment.id}/nije-se-pojavio`, variant: "warning", needsReason: true },
    pending: { label: "Ponovo otvori termin", url: `/admin/termini/${appointment.id}/ponovo-otvori`, variant: "secondary", needsReason: false },
  };
  const statusActions = allowedNextStatuses.map((status) => actionMap[status]).filter(Boolean);

  const sections = [
    {
      title: "Korisnik",
      tab: "pregled",
      type: "table",
      rows: [
        { label: "Ime", value: appointment.korisnik.ime },
        { label: "Email", value: appointment.korisnik.email },
        { label: "Telefon", value: appointment.korisnik.telefon || "-" },
      ],
    },
    {
      title: "Usluga i termin",
      tab: "pregled",
      type: "table",
      rows: [
        { label: "Usluga", value: appointment.usluga.naziv },
        { label: "Varijanta", value: appointment.usluga.varijanta || "-" },
        { label: "Trajanje", value: appointment.usluga.trajanje },
        { label: "Cena usluge", value: appointment.usluga.cena },
        { label: "Početak", value: appointment.termin.pocetak },
        { label: "Kraj", value: appointment.termin.kraj },
        { label: "Terapeut", value: appointment.terapeut || "Nije dodeljen" },
      ],
    },
    {
      title: "Cena i popust",
      tab: "pregled",
      type: "table",
      rows: [
        { label: "Kupon", value: appointment.kupon || "-" },
        { label: "Popust", value: appointment.popust || "-" },
        { label: "Konačna cena", value: appointment.konacnaCena },
        ...(appointment.rucnoKreiran ? [{ label: "Napomena", value: "Ručno kreiran termin - cena ručno podešena od strane osoblja" }] : []),
      ],
    },
  ];
  const sidebar = [
    {
      title: "Promena statusa",
      type: "custom",
      content: "appointment-status-actions",
      data: {
        appointmentId: appointment.id,
        currentStatus: appointment.status,
        actions: statusActions,
      },
    },
    ...buildPaymentSummary(payments, { tab: "uplate", tabLabel: "Uplate" }),
    ...buildPaymentSection(payments, `/admin/termini/${appointment.id}/uplate`, { tab: "uplate" }),
    {
      title: "Terapeut",
      tab: "pregled",
      type: "custom",
      content: "appointment-employee-assignment",
      data: {
        appointmentId: appointment.id,
        currentEmployeeId: appointment.terapeutId || null,
        employeeOptions,
      },
    },
    // Admin bypasses the tiered reschedule window entirely (see
    // rescheduleAppointment) - only gated on status here, same as the other
    // status-dependent actions above.
    ...(["pending", "confirmed"].includes(appointment.statusRaw)
      ? [
          {
            title: "Pomeri termin",
            tab: "pregled",
            type: "custom",
            content: "appointment-reschedule-form",
            data: {
              appointmentId: appointment.id,
              actionUrl: `/admin/termini/${appointment.id}/pomeri`,
              currentStartTime: appointment.termin.pocetakRaw,
            },
          },
        ]
      : []),
    {
      title: "Istorija",
      tab: "istorija",
      type: "table",
      rows: [
        { label: "Potvrdio", value: appointment.potvrdio || "-" },
        { label: "Potvrđen u", value: appointment.potvrdjenU || "-" },
        { label: "Odbio", value: appointment.odbio || "-" },
        { label: "Razlog odbijanja", value: appointment.razlogOdbijanja || "-" },
        { label: "Otkazao", value: appointment.otkazao || "-" },
        { label: "Razlog otkazivanja", value: appointment.razlogOtkazivanja || "-" },
        { label: "Označio kao 'nije se pojavio'", value: appointment.oznacioNeDosao || "-" },
        { label: "Vreme (nije se pojavio)", value: appointment.neDosaoU || "-" },
        { label: "Napomena (nije se pojavio)", value: appointment.napomenaNeDosao || "-" },
        { label: "Dodelio", value: appointment.dodelio || "-" },
      ],
    },
    {
      title: "Napomena",
      tab: "pregled",
      type: "table",
      rows: [{ label: "Napomena korisnika", value: appointment.napomena || "-" }],
    },
    {
      title: "Vreme",
      tab: "istorija",
      type: "table",
      rows: [
        { label: "Kreiran", value: appointment.createdAt },
        { label: "Ažuriran", value: appointment.updatedAt },
      ],
    },
  ];

  return {
    backUrl: "/admin/termini",
    sections,
    sidebar,
    detailTabs: buildDetailTabs([...sections, ...sidebar], [
      { id: "pregled", label: "Pregled" },
      { id: "uplate", label: "Uplate" },
      { id: "istorija", label: "Istorija" },
    ]),
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Termini", url: "/admin/termini" },
      { label: appointment.korisnik.ime, url: null },
    ],
  };
}