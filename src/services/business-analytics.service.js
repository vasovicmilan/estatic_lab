import analyticsRepo from "../repositories/business-analytics.repository.js";
import clubAnalyticsRepo from "../repositories/club-analytics.repository.js";
import { zonedComponentsToUtcDate, getZonedComponents } from "../utils/date.time.util.js";

/**
 * Live business analytics (no snapshots): the same question as business-report.service.js
 * ("how is the business doing") but asked over a freely chosen window, compared with the window
 * right before it, and broken down by STATUS - what was done, what is still booked, what was
 * cancelled - for appointments / services, shop orders / products, and packages. Coupons: use,
 * origin and what was given back.
 *
 * Layering: only this service talks to business-analytics.repository.js; controllers call this
 * service, presenters turn its numbers into labels, money strings and Chart.js configs. Which
 * modules exist (booking / shop / coupons - features.config.js) is passed IN by the controller so
 * a disabled module is neither queried nor shown, and this file stays free of config imports.
 */

export const RANGES = {
  "30d": { label: "Poslednjih 30 dana", bucket: "day", days: 30 },
  "90d": { label: "Poslednjih 90 dana", bucket: "day", days: 90 },
  mesec: { label: "Tekući mesec", bucket: "day", calendarMonths: 1 },
  "6m": { label: "Poslednjih 6 meseci", bucket: "month", calendarMonths: 6 },
  "12m": { label: "Poslednjih 12 meseci", bucket: "month", calendarMonths: 12 },
};
export const DEFAULT_RANGE = "30d";

// status -> the group a business person thinks in. The raw statuses stay available per row.
export const APPOINTMENT_GROUPS = {
  done: ["completed"],
  booked: ["pending", "confirmed"],
  cancelled: ["cancelled"],
  rejected: ["rejected"],
  noShow: ["no_show"],
};
export const ORDER_GROUPS = {
  done: ["completed", "delivered"],
  inProgress: ["pending", "processing", "shipped"],
  cancelled: ["cancelled"],
  returned: ["returned", "refunded"],
};
export const PACKAGE_GROUPS = {
  active: ["active"],
  completed: ["completed"],
  expired: ["expired"],
  cancelled: ["cancelled"],
};

export const REGISTRATION_GROUPS = {
  attended: ["attended"],
  registered: ["registered"],
  noShow: ["no_show"],
  cancelled: ["cancelled"],
};

const emptyGroups = (groups) => Object.fromEntries(Object.keys(groups).map((g) => [g, 0]));
const groupOf = (groups, status) => Object.keys(groups).find((g) => groups[g].includes(status)) || null;

const monthKey = (y, m) => `${y}-${String(m).padStart(2, "0")}`;
const dayKey = (y, m, d) => `${monthKey(y, m)}-${String(d).padStart(2, "0")}`;
const SHORT_MONTHS = ["jan", "feb", "mar", "apr", "maj", "jun", "jul", "avg", "sep", "okt", "nov", "dec"];

/** Window [from, to) in business-timezone calendar terms, plus the equally long window before it. */
export function resolveRange(rangeKey, now = new Date()) {
  const key = RANGES[rangeKey] ? rangeKey : DEFAULT_RANGE;
  const cfg = RANGES[key];
  const { year, month, day } = getZonedComponents(now);
  const at = (y, m, d) => zonedComponentsToUtcDate(y, m, d, 0, 0, 0); // Date.UTC normalizes month/day overflow

  let from, to, previousFrom;
  if (cfg.days) {
    from = at(year, month, day - (cfg.days - 1));
    to = at(year, month, day + 1);
    previousFrom = at(year, month, day - (2 * cfg.days - 1));
  } else {
    const n = cfg.calendarMonths;
    from = at(year, month - (n - 1), 1);
    to = at(year, month + 1, 1);
    previousFrom = at(year, month - (2 * n - 1), 1);
  }
  return { key, label: cfg.label, bucket: cfg.bucket, from, to, previous: { from: previousFrom, to: from } };
}

/** Every bucket of the window, oldest first, so empty days/months show up as zero instead of gaps. */
export function buildBuckets(from, to, bucket) {
  const start = getZonedComponents(from);
  const last = getZonedComponents(new Date(to.getTime() - 1));
  const lastKey = bucket === "day" ? dayKey(last.year, last.month, last.day) : monthKey(last.year, last.month);
  const out = [];
  for (let i = 0; i < 1000; i++) {
    const d = bucket === "day" ? new Date(Date.UTC(start.year, start.month - 1, start.day + i)) : new Date(Date.UTC(start.year, start.month - 1 + i, 1));
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() + 1;
    const key = bucket === "day" ? dayKey(y, m, d.getUTCDate()) : monthKey(y, m);
    out.push({ key, label: bucket === "day" ? `${d.getUTCDate()}.${m}.` : `${SHORT_MONTHS[m - 1]} ${String(y).slice(2)}` });
    if (key === lastKey) break;
  }
  return out;
}

/** Percent change vs the previous window; null when there is nothing to compare against. */
export function percentChange(current, previous) {
  if (!previous) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

function totalsByGroup(rows, groups, valueField = null) {
  const counts = emptyGroups(groups);
  const values = emptyGroups(groups);
  for (const row of rows) {
    const g = groupOf(groups, row.status);
    if (!g) continue;
    counts[g] += row.count;
    if (valueField) values[g] += row[valueField] || 0;
  }
  return { counts, values, total: Object.values(counts).reduce((a, b) => a + b, 0) };
}

/** Rows grouped per entity (service / product / package) with one count per status group. */
function pivotByEntity(rows, groups, { idField, nameField, countField = "count", valueField, extra = [] }) {
  const map = new Map();
  for (const row of rows) {
    const id = String(row[idField]);
    if (!map.has(id)) {
      map.set(id, { id, name: row[nameField], counts: emptyGroups(groups), values: emptyGroups(groups), total: 0, ...Object.fromEntries(extra.map((f) => [f, 0])) });
    }
    const entry = map.get(id);
    const g = groupOf(groups, row.status);
    if (!g) continue;
    entry.counts[g] += row[countField] || 0;
    entry.values[g] += row[valueField] || 0;
    entry.total += row[countField] || 0;
    for (const f of extra) entry[f] += row[f] || 0;
  }
  return [...map.values()].sort((a, b) => b.total - a.total || String(a.name).localeCompare(String(b.name)));
}

function seriesByBucket(buckets, rows, groups, { valueField = null, countField = "count" } = {}) {
  const index = new Map(buckets.map((b, i) => [b.key, i]));
  const counts = Object.fromEntries(Object.keys(groups).map((g) => [g, buckets.map(() => 0)]));
  const values = Object.fromEntries(Object.keys(groups).map((g) => [g, buckets.map(() => 0)]));
  for (const row of rows) {
    const i = index.get(row.bucket);
    const g = groupOf(groups, row.status);
    if (i === undefined || !g) continue;
    counts[g][i] += row[countField] || 0;
    if (valueField) values[g][i] += row[valueField] || 0;
  }
  return { labels: buckets.map((b) => b.label), counts, values };
}

async function appointmentSection({ range, buckets }) {
  const [cur, prev, trend, byService, load, losses] = await Promise.all([
    analyticsRepo.appointmentStatusTotals(range.from, range.to),
    analyticsRepo.appointmentStatusTotals(range.previous.from, range.previous.to),
    analyticsRepo.appointmentsByBucketAndStatus(range.from, range.to, range.bucket),
    analyticsRepo.appointmentsByServiceAndStatus(range.from, range.to),
    analyticsRepo.appointmentLoadByWeekdayAndHour(range.from, range.to),
    analyticsRepo.appointmentLossesByActor(range.from, range.to),
  ]);

  const current = totalsByGroup(cur, APPOINTMENT_GROUPS, "listValue");
  const previous = totalsByGroup(prev, APPOINTMENT_GROUPS, "listValue");
  const paid = (rows) => rows.filter((r) => r.status === "completed").reduce((a, r) => a + (r.paid || 0), 0);
  const lost = (t) => t.counts.cancelled + t.counts.rejected + t.counts.noShow;
  const lostValue = (t) => t.values.cancelled + t.values.rejected + t.values.noShow;
  const lossRate = (t) => {
    const settled = t.total - t.counts.booked; // still-open bookings can't be "lost" yet
    return settled > 0 ? Math.round((lost(t) / settled) * 1000) / 10 : 0;
  };

  const weekdays = [0, 0, 0, 0, 0, 0, 0];
  const hours = new Array(24).fill(0);
  for (const r of load) {
    weekdays[(r.dow + 5) % 7] += r.count; // Mongo: 1 = Sunday -> index 6; 2 = Monday -> 0
    hours[r.hour] += r.count;
  }
  const used = hours.map((c, h) => (c > 0 ? h : null)).filter((h) => h !== null);
  const hourFrom = used.length ? used[0] : 0;
  const hourTo = used.length ? used[used.length - 1] : -1;

  const actors = {};
  for (const r of losses) {
    actors[r.status] = actors[r.status] || {};
    actors[r.status][r.by] = (actors[r.status][r.by] || 0) + r.count;
  }

  return {
    kpi: {
      total: { value: current.total, change: percentChange(current.total, previous.total) },
      done: { value: current.counts.done, change: percentChange(current.counts.done, previous.counts.done) },
      booked: { value: current.counts.booked, change: percentChange(current.counts.booked, previous.counts.booked) },
      lost: { value: lost(current), change: percentChange(lost(current), lost(previous)) },
      revenue: { value: paid(cur), change: percentChange(paid(cur), paid(prev)) },
      lostValue: { value: lostValue(current), change: percentChange(lostValue(current), lostValue(previous)) },
      lossRate: { value: lossRate(current), previous: lossRate(previous) },
    },
    totals: current,
    trend: seriesByBucket(buckets, trend, APPOINTMENT_GROUPS),
    byService: pivotByEntity(byService, APPOINTMENT_GROUPS, { idField: "serviceId", nameField: "name", valueField: "listValue" }),
    load: {
      weekdayLabels: ["Pon", "Uto", "Sre", "Čet", "Pet", "Sub", "Ned"],
      weekdays,
      hourLabels: hours.slice(hourFrom, hourTo + 1).map((_, i) => `${hourFrom + i}h`),
      hours: hours.slice(hourFrom, hourTo + 1),
    },
    actors,
  };
}

async function orderSection({ range, buckets }) {
  const [cur, prev, trend, products] = await Promise.all([
    analyticsRepo.orderStatusTotals(range.from, range.to),
    analyticsRepo.orderStatusTotals(range.previous.from, range.previous.to),
    analyticsRepo.ordersByBucketAndStatus(range.from, range.to, range.bucket),
    analyticsRepo.productsByStatus(range.from, range.to),
  ]);
  const current = totalsByGroup(cur, ORDER_GROUPS, "value");
  const previous = totalsByGroup(prev, ORDER_GROUPS, "value");
  const lost = (t) => t.counts.cancelled + t.counts.returned;
  const lostValue = (t) => t.values.cancelled + t.values.returned;

  return {
    kpi: {
      total: { value: current.total, change: percentChange(current.total, previous.total) },
      done: { value: current.counts.done, change: percentChange(current.counts.done, previous.counts.done) },
      inProgress: { value: current.counts.inProgress, change: percentChange(current.counts.inProgress, previous.counts.inProgress) },
      lost: { value: lost(current), change: percentChange(lost(current), lost(previous)) },
      revenue: { value: current.values.done, change: percentChange(current.values.done, previous.values.done) },
      lostValue: { value: lostValue(current), change: percentChange(lostValue(current), lostValue(previous)) },
    },
    totals: current,
    trend: seriesByBucket(buckets, trend, ORDER_GROUPS, { valueField: "value" }),
    byProduct: pivotByEntity(
      products.map((p) => ({ ...p, count: p.units })),
      ORDER_GROUPS,
      { idField: "productId", nameField: "title", valueField: "value" }
    ),
  };
}

async function packageSection({ range, buckets }) {
  const [cur, prev, trend, byPackage] = await Promise.all([
    analyticsRepo.packageStatusTotals(range.from, range.to),
    analyticsRepo.packageStatusTotals(range.previous.from, range.previous.to),
    analyticsRepo.packagesByBucketAndStatus(range.from, range.to, range.bucket),
    analyticsRepo.packagesByPackageAndStatus(range.from, range.to),
  ]);
  const current = totalsByGroup(cur, PACKAGE_GROUPS, "value");
  const previous = totalsByGroup(prev, PACKAGE_GROUPS, "value");
  // cancelled sales are not revenue (same rule as business-report: the sale was undone)
  const sold = (t) => t.total - t.counts.cancelled;
  const revenue = (t) => t.values.active + t.values.completed + t.values.expired;

  const rows = pivotByEntity(byPackage, PACKAGE_GROUPS, { idField: "packageId", nameField: "name", valueField: "value", extra: ["sessionsTotal", "sessionsUsed"] });

  return {
    kpi: {
      sold: { value: sold(current), change: percentChange(sold(current), sold(previous)) },
      active: { value: current.counts.active, change: percentChange(current.counts.active, previous.counts.active) },
      completed: { value: current.counts.completed, change: percentChange(current.counts.completed, previous.counts.completed) },
      cancelled: { value: current.counts.cancelled, change: percentChange(current.counts.cancelled, previous.counts.cancelled) },
      revenue: { value: revenue(current), change: percentChange(revenue(current), revenue(previous)) },
    },
    totals: current,
    trend: seriesByBucket(buckets, trend, PACKAGE_GROUPS),
    byPackage: rows,
  };
}

async function couponSection({ range, buckets }) {
  const [prev, byCoupon, targets, trend, releases] = await Promise.all([
    analyticsRepo.couponUsageByBucket(range.previous.from, range.previous.to, "month"), // only summed below
    analyticsRepo.couponUsageByCoupon(range.from, range.to),
    analyticsRepo.couponUsageByTargetAndOrigin(range.from, range.to),
    analyticsRepo.couponUsageByBucket(range.from, range.to, range.bucket),
    analyticsRepo.couponReleases(range.from, range.to),
  ]);
  const sum = (rows, f) => rows.reduce((a, r) => a + (r[f] || 0), 0);
  const index = new Map(buckets.map((b, i) => [b.key, i]));
  const uses = buckets.map(() => 0);
  const discount = buckets.map(() => 0);
  for (const r of trend) {
    const i = index.get(r.bucket);
    if (i === undefined) continue;
    uses[i] += r.count;
    discount[i] += r.discount;
  }
  const bucketSum = (rows) => ({ uses: sum(rows, "count"), discount: sum(rows, "discount") });
  const c = bucketSum(trend);
  const p = bucketSum(prev);

  const split = (field) => {
    const m = {};
    for (const r of targets) {
      m[r[field]] = m[r[field]] || { count: 0, discount: 0 };
      m[r[field]].count += r.count;
      m[r[field]].discount += r.discount;
    }
    return m;
  };

  return {
    kpi: {
      uses: { value: c.uses, change: percentChange(c.uses, p.uses) },
      discount: { value: c.discount, change: percentChange(c.discount, p.discount) },
      released: { value: sum(releases, "count"), discount: sum(releases, "discount") },
    },
    trend: { labels: buckets.map((b) => b.label), uses, discount },
    byCoupon,
    byTarget: split("target"),
    byOrigin: split("origin"),
  };
}

async function clubSection({ range, buckets }) {
  const windows = [range, range.previous];
  const [[payments, prevPayments], [visits, prevVisits], [cards, prevCards], [signups, prevSignups]] = await Promise.all([
    Promise.all(windows.map((w) => clubAnalyticsRepo.clubPayments(w.from, w.to, range.bucket))),
    Promise.all(windows.map((w) => clubAnalyticsRepo.clubVisitsByBucket(w.from, w.to, range.bucket))),
    Promise.all(windows.map((w) => clubAnalyticsRepo.clubNewCards(w.from, w.to))),
    Promise.all(windows.map((w) => clubAnalyticsRepo.clubRegistrations(w.from, w.to, range.bucket))),
  ]);

  const sum = (rows, field) => rows.reduce((a, r) => a + (r[field] || 0), 0);
  const metric = (current, previous) => ({ value: current, change: percentChange(current, previous) });
  const current = totalsByGroup(signups, REGISTRATION_GROUPS);
  const previous = totalsByGroup(prevSignups, REGISTRATION_GROUPS);

  const index = new Map(buckets.map((b, i) => [b.key, i]));
  const byBucket = (rows, field) => {
    const out = buckets.map(() => 0);
    for (const r of rows) {
      const i = index.get(r.bucket);
      if (i !== undefined) out[i] += r[field] || 0;
    }
    return out;
  };
  const groupBy = (rows, key) => {
    const map = new Map();
    for (const r of rows) {
      const entry = map.get(r[key]) || { name: r[key], count: 0, amount: 0 };
      entry.count += r.count;
      entry.amount += r.amount;
      map.set(r[key], entry);
    }
    return [...map.values()].sort((a, b) => b.count - a.count || String(a.name).localeCompare(String(b.name)));
  };

  return {
    kpi: {
      membershipRevenue: metric(sum(payments, "amount"), sum(prevPayments, "amount")),
      eventRevenue: metric(sum(signups, "amount"), sum(prevSignups, "amount")),
      payments: metric(sum(payments, "count"), sum(prevPayments, "count")),
      visits: metric(sum(visits, "count"), sum(prevVisits, "count")),
      newCards: metric(cards, prevCards),
      signups: metric(current.total - current.counts.cancelled, previous.total - previous.counts.cancelled),
      noShow: metric(current.counts.noShow, previous.counts.noShow),
    },
    totals: current,
    trend: {
      labels: buckets.map((b) => b.label),
      visits: byBucket(visits, "count"),
      membershipRevenue: byBucket(payments, "amount"),
      eventRevenue: byBucket(signups, "amount"),
    },
    byPlan: groupBy(payments, "plan"),
    byMethod: groupBy(payments, "method"),
    byEvent: pivotByEntity(signups, REGISTRATION_GROUPS, { idField: "eventId", nameField: "name", valueField: "amount" }),
  };
}

/**
 * @param {{ range?: string, now?: Date, modules?: { booking?: boolean, shop?: boolean, coupons?: boolean, club?: boolean } }} options
 * Sections of a disabled module are null.
 */
export async function getAnalytics({ range: rangeKey = DEFAULT_RANGE, now = new Date(), modules = {} } = {}) {
  const { booking = true, shop = true, coupons = true, club = false } = modules;
  const range = resolveRange(rangeKey, now);
  const ctx = { range, buckets: buildBuckets(range.from, range.to, range.bucket) };

  const [appointments, orders, packages, couponStats, clubStats] = await Promise.all([
    booking ? appointmentSection(ctx) : null,
    shop ? orderSection(ctx) : null,
    booking ? packageSection(ctx) : null,
    coupons ? couponSection(ctx) : null,
    club ? clubSection(ctx) : null,
  ]);

  return { range, appointments, orders, packages, coupons: couponStats, club: clubStats };
}

export default { getAnalytics, resolveRange, buildBuckets, percentChange, RANGES, DEFAULT_RANGE };
