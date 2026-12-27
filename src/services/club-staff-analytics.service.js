import * as clubRepo from "../repositories/club.repository.js";
import * as eventRepo from "../repositories/club-event.repository.js";
import { visitsLeft, pickPayment } from "./club.service.js";
import { lastMonths, monthKey, monthsAgoStart } from "../utils/month-buckets.util.js";
import { validationError } from "../utils/error.util.js";

const DAY_MS = 24 * 60 * 60 * 1000;
export const RENEWAL_VISITS = 2;
export const RENEWAL_DAYS = 7;

const countByMonth = (rows, dates) => {
  const map = new Map(rows.map((r) => [r.key, 0]));
  for (const date of dates) {
    const key = monthKey(date);
    if (map.has(key)) map.set(key, map.get(key) + 1);
  }
  return map;
};

/**
 * A trainer's own numbers: the members they brought in or opened a card for, and the terms they host.
 * Amounts of money are deliberately not part of it.
 */
export async function getStaffAnalytics(staffId, { months = 12, now = new Date() } = {}) {
  if (!staffId) validationError("staffId");
  const from = monthsAgoStart(months, now);

  const [cards, sessions] = await Promise.all([
    clubRepo.findCardsOfStaff(staffId),
    eventRepo.findSessions({ hosts: staffId, status: "scheduled", startsAt: { $gte: from, $lte: now } }, { sort: { startsAt: -1 }, limit: 2000 }),
  ]);
  const cardIds = cards.map((c) => c._id);
  const [payments, visits, registrations] = await Promise.all([
    clubRepo.findPaymentsByCards(cardIds),
    clubRepo.findAttendancesByCards(cardIds, from),
    eventRepo.findRegistrations({ session: { $in: sessions.map((s) => s._id) }, status: { $ne: "cancelled" } }),
  ]);

  const keys = lastMonths(months, now);
  const newCards = countByMonth(keys, cards.map((c) => c.createdAt));
  const visitCounts = countByMonth(keys, visits.map((v) => v.attendedAt));
  const sold = countByMonth(keys, payments.filter((p) => p.status === "active").map((p) => p.paidAt));
  const rows = keys.map(({ key, label }) => ({ key, label, newMembers: newCards.get(key), visits: visitCounts.get(key), memberships: sold.get(key) }));

  const ownPayments = new Map(cardIds.map((id) => [String(id), []]));
  for (const p of payments) ownPayments.get(String(p.card))?.push(p);

  let activeMembers = 0;
  const renewals = [];
  for (const card of cards) {
    if (card.status !== "active") continue;
    const own = ownPayments.get(String(card._id));
    const left = visitsLeft(own, now);
    const expiresAt = pickPayment(own, now)?.expiresAt || null;
    if (left > 0) activeMembers += 1;
    if (left <= RENEWAL_VISITS || (expiresAt && new Date(expiresAt) - now <= RENEWAL_DAYS * DAY_MS)) {
      renewals.push({ user: card.user, number: card.number, visitsLeft: left, expiresAt });
    }
  }
  renewals.sort((a, b) => a.visitsLeft - b.visitsLeft);

  const byEvent = new Map();
  const eventOf = new Map();
  let capacity = 0;
  for (const s of sessions) {
    const id = String(s.event?._id || s.event);
    if (!byEvent.has(id)) byEvent.set(id, { name: s.event?.name || "Obrisan događaj", sessions: 0, signUps: 0, attended: 0, noShow: 0 });
    byEvent.get(id).sessions += 1;
    eventOf.set(String(s._id), id);
    capacity += s.capacity || 0;
  }
  for (const r of registrations) {
    const row = byEvent.get(eventOf.get(String(r.session)));
    if (!row) continue;
    row.signUps += 1;
    if (r.status === "attended") row.attended += 1;
    if (r.status === "no_show") row.noShow += 1;
  }
  const events = [...byEvent.values()].sort((a, b) => b.attended - a.attended || b.signUps - a.signUps);
  const total = (field) => events.reduce((a, e) => a + e[field], 0);

  return {
    months: rows,
    members: { total: cards.length, active: activeMembers },
    renewals,
    events,
    sessions: { held: sessions.length, capacity, signUps: total("signUps"), attended: total("attended"), noShow: total("noShow") },
  };
}

export default { getStaffAnalytics };
