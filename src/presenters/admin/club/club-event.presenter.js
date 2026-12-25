import { formatDate, formatDateTime } from "../../../utils/date.time.util.js";
import { formatMoney } from "../../../utils/price.util.js";
import { buildAdminPagination } from "../../../utils/admin-list.util.js";
import { EVENT_TYPE_LABELS, EVENT_VISIBILITY_LABELS, REGISTRATION_STATUS_LABELS, CLUB_PATH } from "../../../config/club.config.js";
import { utcDateToZonedInputValue } from "../../../utils/date.time.util.js";
import { METHOD_LABELS, recordActions } from "./club.presenter.js";

const BASE = "/admin/klub";
const EVENTS = `${BASE}/dogadjaji`;
const SESSIONS = `${BASE}/termini`;
const options = (labels) => Object.entries(labels).map(([value, label]) => ({ value, label }));
const crumbs = (...rest) => [{ label: "Admin", url: "/admin" }, { label: "Klub", url: BASE }, ...rest];
const onePage = (items, basePath) => buildAdminPagination({ page: 1, totalPages: 1, limit: items.length, total: items.length }, { basePath, query: {} });
const places = (s) => `${s.registeredCount} / ${s.capacity}`;

export function prepareEventListData(events) {
  return {
    items: events.map((e) => ({
      id: String(e._id),
      naziv: e.name,
      tip: e.type === "redovni" ? "Redovni" : "Poseban",
      vidljivost: EVENT_VISIBILITY_LABELS[e.visibility],
      kategorija: e.category?.name || "-",
      status: e.isActive ? "Aktivan" : "Neaktivan",
    })),
    columns: [
      { key: "naziv", label: "Naziv" },
      { key: "tip", label: "Tip" },
      { key: "vidljivost", label: "Vidljivost" },
      { key: "kategorija", label: "Kategorija" },
      { key: "status", label: "Status" },
    ],
    actions: [
      { type: "view", url: `${EVENTS}/`, icon: "eye" },
      { type: "edit", url: `${EVENTS}/izmena/`, icon: "pencil" },
      { type: "delete", url: `${EVENTS}/`, icon: "trash" },
    ],
    pagination: onePage(events, EVENTS),
    breadcrumbs: crumbs({ label: "Događaji", url: null }),
    topbar: { createUrl: `${EVENTS}/novi`, createLabel: "Novi događaj", extraLinks: [{ url: SESSIONS, label: "Termini" }] },
  };
}

export function prepareEventFormData({ event = null, categories = [] }, values = null) {
  const v = values || (event ? { ...event, categoryId: event.category?._id ? String(event.category._id) : "" } : { type: "redovni", visibility: "members", durationMinutes: 60, capacity: 10, price: 0, isActive: true });
  const ticked = [v.isActive].flat().pop();
  return {
    formAction: event ? `${EVENTS}/${event._id}` : EVENTS,
    cancelUrl: event ? `${EVENTS}/${event._id}` : EVENTS,
    isEdit: false,
    formEnctype: "multipart/form-data",
    breadcrumbs: crumbs({ label: "Događaji", url: EVENTS }, { label: event ? event.name : "Novi događaj", url: null }),
    fields: [
      { name: "name", label: "Naziv", type: "text", width: 8, value: v.name || "", required: true, max: 120 },
      { name: "categoryId", label: "Kategorija", type: "select", width: 4, value: v.categoryId || "", options: [{ value: "", label: "Bez kategorije" }, ...categories.map((c) => ({ value: c.id, label: c.naziv }))] },
      { name: "type", label: "Tip", type: "select", width: 6, value: v.type, options: options(EVENT_TYPE_LABELS) },
      { name: "visibility", label: "Ko može da se prijavi", type: "select", width: 6, value: v.visibility, options: options(EVENT_VISIBILITY_LABELS) },
      { name: "durationMinutes", label: "Trajanje (min)", type: "number", width: 4, min: 15, step: 5, value: v.durationMinutes ?? 60, required: true },
      { name: "capacity", label: "Broj mesta", type: "number", width: 4, min: 1, step: 1, value: v.capacity ?? 10, required: true },
      { name: "price", label: "Cena (RSD, samo posebni)", type: "number", width: 4, min: 0, step: 1, value: v.price ?? 0, help: "0 = besplatno." },
      { name: "shortDescription", label: "Kratak opis", type: "textarea", width: 12, rows: 2, value: v.shortDescription || "" },
      { name: "description", label: "Opis", type: "textarea", width: 12, rows: 8, value: v.description || "", help: "Prazan red pravi novi pasus." },
      { name: "coverImage", label: "Naslovna slika", type: "file", accept: "image/*", width: 6, preview: event?.coverImage?.img || null },
      { name: "coverImageDesc", label: "Opis slike (alt tekst)", type: "text", width: 6, value: v.coverImageDesc ?? event?.coverImage?.imgDesc ?? "" },
      { name: "isActive", label: "Aktivan (vidljiv na sajtu)", type: "checkbox", width: 4, value: !!ticked && ticked !== "0" },
    ],
    submitLabel: "Sačuvaj događaj",
  };
}

const fullName = (u) => `${u.firstName || ""} ${u.lastName || ""}`.trim();
const hostNames = (s) => (s.hosts || []).map(fullName).join(", ") || "-";
const hostOptions = (users) => users.map((u) => ({ value: String(u._id), label: fullName(u) }));

export function prepareEventDetailsData(event, sessions, csrfToken, hostUsers = []) {
  return {
    backUrl: EVENTS,
    breadcrumbs: crumbs({ label: "Događaji", url: EVENTS }, { label: event.name, url: null }),
    sections: [
      {
        title: "Događaj",
        type: "table",
        rows: [
          { label: "Tip", value: EVENT_TYPE_LABELS[event.type] },
          { label: "Ko može", value: EVENT_VISIBILITY_LABELS[event.visibility] },
          { label: "Trajanje", value: `${event.durationMinutes} min` },
          { label: "Broj mesta", value: event.capacity },
          { label: "Cena", value: event.type === "poseban" ? formatMoney(event.price) : "dolazak sa kartice" },
          { label: "Status", value: event.isActive ? "Aktivan" : "Neaktivan" },
          { label: "Stranica", value: `${CLUB_PATH}/dogadjaji/${event.slug}` },
        ],
      },
      {
        title: "Termini",
        type: "custom",
        content: "club-event-sessions",
        data: {
          id: String(event._id),
          csrfToken: csrfToken || "",
          capacity: event.capacity,
          hostOptions: hostOptions(hostUsers),
          sessions: sessions.map((s) => ({ id: String(s._id), when: formatDateTime(s.startsAt), hosts: hostNames(s), places: places(s), cancelled: s.status === "cancelled" })),
        },
      },
    ],
    sidebar: [
      recordActions({
        csrfToken,
        editUrl: `${EVENTS}/izmena/${event._id}`,
        editLabel: "Izmeni događaj",
        deleteUrl: `${EVENTS}/${event._id}`,
        deleteLabel: "Obriši događaj",
        confirm: "Obrisati događaj i sve njegove prazne termine?",
      }),
    ],
  };
}

export function prepareSessionListData(sessions) {
  return {
    items: sessions.filter((s) => s.event).map((s) => ({ id: String(s._id), kada: formatDateTime(s.startsAt), dogadjaj: s.event.name, mesta: places(s), hosts: hostNames(s) })),
    columns: [
      { key: "kada", label: "Kada" },
      { key: "dogadjaj", label: "Događaj" },
      { key: "mesta", label: "Prijavljeno" },
      { key: "hosts", label: "Domaćini" },
    ],
    actions: [
      { type: "view", url: `${SESSIONS}/`, icon: "eye" },
      { type: "edit", url: `${SESSIONS}/izmena/`, icon: "pencil" },
      { type: "delete", url: `${SESSIONS}/`, icon: "trash" },
    ],
    pagination: onePage(sessions, SESSIONS),
    breadcrumbs: crumbs({ label: "Termini", url: null }),
    topbar: { extraLinks: [{ url: EVENTS, label: "Događaji" }] },
  };
}

export function prepareSessionDetailsData({ session, registrations }, cards, csrfToken, hostUsers = []) {
  const listed = new Set(registrations.filter((r) => r.active).map((r) => String(r.card)));
  return {
    backUrl: `${EVENTS}/${session.event._id}`,
    breadcrumbs: crumbs({ label: "Termini", url: SESSIONS }, { label: `${session.event.name}, ${formatDate(session.startsAt)}`, url: null }),
    sections: [
      {
        title: "Domaćini",
        type: "custom",
        content: "club-session-hosts",
        data: { id: String(session._id), csrfToken: csrfToken || "", hostOptions: hostOptions(hostUsers), selected: (session.hosts || []).map((u) => String(u._id)) },
      },
      {
        title: "Termin",
        type: "table",
        rows: [
          { label: "Događaj", value: session.event.name },
          { label: "Kada", value: formatDateTime(session.startsAt) },
          { label: "Domaćini", value: hostNames(session) },
          { label: "Prijavljeno", value: places(session) },
          { label: "Status", value: session.status === "cancelled" ? "Otkazan" : "Zakazan" },
        ],
      },
      {
        title: "Prijave",
        type: "custom",
        content: "club-session-registrations",
        data: {
          id: String(session._id),
          csrfToken: csrfToken || "",
          cancelled: session.status === "cancelled",
          special: session.event.type === "poseban",
          price: session.event.price || 0,
          methods: options(METHOD_LABELS),
          cards: cards.filter((c) => c.user && !listed.has(String(c._id))).map((c) => ({ value: String(c._id), label: `${c.user.firstName} ${c.user.lastName} (${c.number})` })),
          rows: registrations.map((r) => ({
            id: String(r._id),
            name: `${r.firstName} ${r.lastName}`,
            email: r.email,
            phone: r.phone || "-",
            member: Boolean(r.card),
            status: r.status,
            label: REGISTRATION_STATUS_LABELS[r.status],
            paid: r.amountPaid === null || r.amountPaid === undefined ? "" : formatMoney(r.amountPaid),
          })),
        },
      },
    ],
    sidebar: [
      recordActions({
        csrfToken,
        editUrl: session.status === "cancelled" ? "" : `${SESSIONS}/izmena/${session._id}`,
        editLabel: "Izmeni termin",
        deleteUrl: `${SESSIONS}/${session._id}`,
        deleteLabel: "Obriši termin",
        confirm: "Obrisati ovaj termin?",
      }),
    ],
  };
}

export function prepareSessionFormData(session, hostUsers = [], values = null) {
  const v = values || { startsAt: utcDateToZonedInputValue(session.startsAt), capacity: session.capacity, hosts: (session.hosts || []).map((u) => String(u._id)) };
  const back = `${SESSIONS}/${session._id}`;
  return {
    formAction: back,
    cancelUrl: back,
    isEdit: false,
    breadcrumbs: crumbs({ label: "Termini", url: SESSIONS }, { label: `${session.event.name}, ${formatDate(session.startsAt)}`, url: back }, { label: "Izmena", url: null }),
    fields: [
      { name: "startsAt", label: "Datum i vreme", type: "datetime-local", width: 6, value: v.startsAt, required: true, help: "Ako pomerite vreme, prijavljeni dobijaju mejl." },
      { name: "capacity", label: "Broj mesta", type: "number", width: 3, min: 1, step: 1, value: v.capacity, required: true },
      { name: "hosts", label: "Domaćini", type: "multiselect", width: 12, value: [v.hosts ?? []].flat().filter(Boolean), options: hostOptions(hostUsers) },
    ],
    submitLabel: "Sačuvaj termin",
  };
}
