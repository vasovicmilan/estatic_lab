import { formatDate, formatDateTime } from "../../utils/date.time.util.js";
import { formatMoney } from "../../utils/price.util.js";

const STATUS = { active: "aktivna", paused: "pauzirana" };

export function prepareMyClubData(mine, signups = []) {
  const registrations = signups.map(({ session, registration }) => ({ id: String(registration._id), name: session.event.name, when: formatDateTime(session.startsAt) }));
  if (!mine) return { card: null, payments: [], visits: [], registrations };
  return {
    registrations,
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
