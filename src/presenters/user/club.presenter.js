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
