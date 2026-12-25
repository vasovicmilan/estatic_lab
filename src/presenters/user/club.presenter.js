import { formatDate, formatDateTime } from "../../utils/date.time.util.js";
import { formatMoney } from "../../utils/price.util.js";

const STATUS = { active: "aktivna", paused: "pauzirana" };

export function prepareMyClubData(mine, signups = [], plans = []) {
  const registrations = signups.map(({ session, registration }) => ({ id: String(registration._id), name: session.event.name, when: formatDateTime(session.startsAt) }));
  const offers = plans.filter((p) => p.description).map((p) => ({ name: p.name, price: formatMoney(p.price), description: p.description }));
  if (!mine) return { card: null, payments: [], visits: [], registrations, offers };
  return {
    registrations,
    offers,
    card: { number: mine.card.number, status: STATUS[mine.card.status], visitsLeft: mine.visitsLeft },
    payments: mine.payments
      .filter((p) => p.status === "active")
      .map((p) => ({
        plan: p.planName,
        date: formatDate(p.paidAt),
        paid: formatMoney(p.amountPaid),
        used: `${p.visitsUsed} / ${p.visitsTotal}`,
        expires: p.expiresAt ? formatDate(p.expiresAt) : "bez roka",
      })),
    visits: mine.attendances.filter((a) => !a.voidedAt).map((a) => formatDateTime(a.attendedAt)),
  };
}

const METHODS = [
  { value: "cash", label: "Gotovina" },
  { value: "card", label: "Kartica" },
  { value: "bank", label: "Prenos na račun" },
];
const fullName = (u) => (u?.firstName ? `${u.firstName} ${u.lastName}` : "Obrisan korisnik");
const planOptions = (plans) => plans.map((p) => ({ value: String(p._id), label: `${p.name} - ${p.visits} dolazaka, ${formatMoney(p.price)}` }));

export function prepareStaffMembersData(cards, plans, staffId) {
  return {
    methods: METHODS,
    plans: planOptions(plans),
    members: cards.map((c) => ({
      id: String(c._id),
      name: fullName(c.user),
      number: c.number,
      status: STATUS[c.status],
      visitsLeft: c.visitsLeft,
      expires: c.expiresAt ? formatDate(c.expiresAt) : "",
      broughtBy: c.referredBy && String(c.referredBy._id) !== String(staffId) ? fullName(c.referredBy) : "",
    })),
  };
}

export function prepareStaffMemberFormData(cards, plans, staffId, values = {}, errors = {}, team = []) {
  const others = team.filter((t) => t.value !== String(staffId));
  const listed = new Set([String(staffId), ...others.map((t) => t.value)]);
  return {
    methods: METHODS,
    plans: planOptions(plans),
    referrers: [
      { value: String(staffId), label: "Ja" },
      ...others,
      ...cards.filter((c) => c.user && !listed.has(String(c.user._id))).map((c) => ({ value: String(c.user._id), label: `${fullName(c.user)} (član)` })),
    ],
    values,
    errors: Object.values(errors),
  };
}

const SESSION_STATUS = { scheduled: "zakazan", cancelled: "otkazan" };
const REGISTRATION_STATUS = { registered: "Prijavljen", attended: "Došao", no_show: "Nije došao", cancelled: "Otkazao" };
const personLabel = (r) => [r.firstName, r.lastName === "-" ? "" : r.lastName].filter(Boolean).join(" ");

export function prepareStaffSessionsData(sessions, events, values = {}, errors = {}) {
  return {
    sessions: sessions.map((s) => ({
      id: String(s._id),
      name: s.event?.name || "Obrisan događaj",
      when: formatDateTime(s.startsAt),
      taken: `${s.registeredCount} / ${s.capacity}`,
    })),
    events: events.map((e) => ({ value: String(e._id), label: `${e.name} (${e.durationMinutes} min, ${e.capacity} mesta)` })),
    values,
    errors: Object.values(errors),
  };
}

export function prepareStaffSessionData({ session, registrations }, members) {
  const signedCards = new Set(registrations.filter((r) => r.status !== "cancelled").map((r) => String(r.card)));
  return {
    session: {
      id: String(session._id),
      name: session.event.name,
      when: formatDateTime(session.startsAt),
      taken: `${session.registeredCount} / ${session.capacity}`,
      status: SESSION_STATUS[session.status],
      open: session.status === "scheduled",
    },
    registrations: registrations.map((r) => ({
      id: String(r._id),
      name: personLabel(r),
      phone: r.phone || "",
      member: Boolean(r.card),
      status: REGISTRATION_STATUS[r.status],
      canMark: r.status === "registered",
      canUndo: r.status === "attended" || r.status === "no_show",
    })),
    members: members
      .filter((c) => c.user && c.status === "active" && !signedCards.has(String(c._id)))
      .map((c) => ({ value: String(c._id), label: `${fullName(c.user)} (${c.visitsLeft} dolazaka)` })),
  };
}
