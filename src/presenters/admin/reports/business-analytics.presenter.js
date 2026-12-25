import { formatMoney } from "../../../utils/price.util.js";
import { RANGES } from "../../../services/business-analytics.service.js";

/**
 * View data for /admin/poslovni-izvestaji/analitika. Pure formatting: labels, money strings and
 * Chart.js configs (rendered by views/admin/components/chart.ejs) built from the numbers
 * business-analytics.service.js returns.
 */

const COLORS = { green: "#198754", blue: "#0d6efd", amber: "#fd7e14", gray: "#6c757d", red: "#dc3545", teal: "#20c997", purple: "#6f42c1" };

const APPOINTMENT_GROUPS = [
  { key: "done", label: "Završeno", color: COLORS.green },
  { key: "booked", label: "Zakazano", color: COLORS.blue },
  { key: "cancelled", label: "Otkazano", color: COLORS.amber },
  { key: "rejected", label: "Odbijeno", color: COLORS.gray },
  { key: "noShow", label: "Nije došao", color: COLORS.red },
];
const ORDER_GROUPS = [
  { key: "done", label: "Završeno", color: COLORS.green },
  { key: "inProgress", label: "U toku", color: COLORS.blue },
  { key: "cancelled", label: "Otkazano", color: COLORS.amber },
  { key: "returned", label: "Vraćeno / refundirano", color: COLORS.red },
];
const PACKAGE_GROUPS = [
  { key: "active", label: "Aktivni", color: COLORS.blue },
  { key: "completed", label: "Iskorišćeni", color: COLORS.green },
  { key: "expired", label: "Istekli", color: COLORS.gray },
  { key: "cancelled", label: "Otkazani", color: COLORS.amber },
];

const REGISTRATION_GROUPS = [
  { key: "attended", label: "Došli", color: COLORS.green },
  { key: "registered", label: "Prijavljeni", color: COLORS.blue },
  { key: "noShow", label: "Nisu došli", color: COLORS.red },
  { key: "cancelled", label: "Otkazali", color: COLORS.amber },
];
const METHOD_LABELS = { cash: "Gotovina", card: "Kartica", bank: "Uplata na račun" };

/** Tabs of the page, in display order. `module` is the features.config.js switch the tab depends on. */
export const ANALYTICS_TABS = [
  { key: "termini", label: "Termini i usluge", module: "booking" },
  { key: "paketi", label: "Paketi", module: "booking" },
  { key: "prodavnica", label: "Prodavnica", module: "shop" },
  { key: "klub", label: "Klub", module: "club" },
  { key: "ostalo", label: "Kuponi i ostalo", module: "coupons" },
];

/** The tabs of the enabled modules and the one to show (unknown or disabled -> the first). */
export function resolveAnalyticsTab(requested, modules) {
  const tabs = ANALYTICS_TABS.filter((t) => modules[t.module]);
  const active = tabs.find((t) => t.key === requested) || tabs[0] || null;
  return { tabs, active };
}

const ACTOR_LABELS = {
  "cancelled.user": "Otkazao klijent",
  "cancelled.admin": "Otkazao admin",
  "rejected.system": "Odbijeno automatski",
  "rejected.admin": "Odbio admin",
  "rejected.employee": "Odbio terapeut",
};
const ORIGIN_LABELS = { manual: "Ručni kupon", wheel: "Točak sreće", voucher: "Vaučer" };
const TARGET_LABELS = { appointment: "Termini", package: "Paketi", order: "Porudžbine", other: "Ostalo" };

const TOP_CHART = 10;
const TABLE_ROWS = 25;

const num = (v) => new Intl.NumberFormat("sr-RS", { maximumFractionDigits: 1 }).format(v);
const pct = (v) => `${num(v)}%`;

/** { text, tone } for the "vs previous period" line; lowerIsBetter flips which direction is green. */
function changeInfo(change, lowerIsBetter = false) {
  if (change === null || change === undefined) return { text: "nema podataka za prethodni period", tone: "muted" };
  if (change === 0) return { text: "isto kao prethodni period", tone: "muted" };
  const up = change > 0;
  const good = lowerIsBetter ? !up : up;
  return { text: `${up ? "▲" : "▼"} ${num(Math.abs(change))}% u odnosu na prethodni period`, tone: good ? "success" : "danger" };
}

function kpi(label, value, change, { lowerIsBetter = false, money = false, hint = null } = {}) {
  return { label, value: money ? formatMoney(value) : num(value), change: changeInfo(change, lowerIsBetter), hint };
}

function chart(title, type, labels, datasets, options = {}) {
  const empty = !datasets.some((d) => d.data.some((v) => v > 0));
  return { title, type, labels, datasets, empty, stacked: false, ...options };
}

function stackedTrend(title, trend, groups) {
  return chart(
    title,
    "bar",
    trend.labels,
    groups.map((g) => ({ label: g.label, data: trend.counts[g.key], backgroundColor: g.color })),
    { stacked: true }
  );
}

function groupDonut(title, totals, groups) {
  const items = groups.filter((g) => totals.counts[g.key] > 0);
  return chart(title, "doughnut", items.map((g) => g.label), [{ label: title, data: items.map((g) => totals.counts[g.key]), backgroundColor: items.map((g) => g.color) }]);
}

/** Per-entity stacked horizontal bar: every status group as one segment, top entities first. */
function entityComparison(title, rows, groups) {
  const top = rows.slice(0, TOP_CHART);
  return chart(
    title,
    "bar",
    top.map((r) => r.name),
    groups.map((g) => ({ label: g.label, data: top.map((r) => r.counts[g.key]), backgroundColor: g.color })),
    { stacked: true, horizontal: true, size: top.length > 6 ? "tall" : "normal" }
  );
}

function entityTable(rows, groups, firstColumn, { lossGroups = [], openGroups = [], extraColumns = [] } = {}) {
  const columns = [firstColumn, ...groups.map((g) => g.label), "Ukupno"];
  if (lossGroups.length) columns.push("Izgubljeno");
  columns.push(...extraColumns.map((c) => c.label));
  return {
    columns,
    rows: rows.slice(0, TABLE_ROWS).map((r) => {
      const cells = [r.name, ...groups.map((g) => num(r.counts[g.key])), num(r.total)];
      if (lossGroups.length) {
        const lost = lossGroups.reduce((a, g) => a + r.counts[g], 0);
        const open = openGroups.reduce((a, g) => a + r.counts[g], 0);
        const settled = r.total - open;
        cells.push(settled > 0 ? `${num(lost)} (${pct(Math.round((lost / settled) * 1000) / 10)})` : "—");
      }
      cells.push(...extraColumns.map((c) => c.value(r)));
      return cells;
    }),
    truncated: rows.length > TABLE_ROWS ? rows.length - TABLE_ROWS : 0,
  };
}

function appointmentsSection(a) {
  const k = a.kpi;
  const actorEntries = {};
  let noShow = 0;
  for (const [status, byActor] of Object.entries(a.actors)) {
    for (const [by, count] of Object.entries(byActor)) {
      if (status === "no_show") noShow += count;
      else {
        const label = ACTOR_LABELS[`${status}.${by}`] || (status === "cancelled" ? "Otkazano (nepoznato ko)" : "Odbijeno (nepoznato ko)");
        actorEntries[label] = (actorEntries[label] || 0) + count;
      }
    }
  }
  if (noShow) actorEntries["Klijent nije došao"] = noShow;
  const actorLabels = Object.keys(actorEntries);

  return {
    id: "termini",
    title: "Termini i usluge",
    kpis: [
      kpi("Termina ukupno", k.total.value, k.total.change),
      kpi("Završeno", k.done.value, k.done.change),
      kpi("Zakazano (predstoji)", k.booked.value, k.booked.change),
      kpi("Otkazano / odbijeno / nije došao", k.lost.value, k.lost.change, { lowerIsBetter: true }),
      kpi("Prihod završenih termina", k.revenue.value, k.revenue.change, { money: true, hint: "naplaćeno; termini plaćeni paketom nose 0, njih računa prodaja paketa" }),
      kpi("Izgubljena vrednost", k.lostValue.value, k.lostValue.change, { lowerIsBetter: true, money: true, hint: "po cenovniku, za otkazane, odbijene i propuštene termine" }),
      {
        label: "Procenat izgubljenih",
        value: pct(k.lossRate.value),
        change: { text: `prethodni period: ${pct(k.lossRate.previous)}`, tone: k.lossRate.value > k.lossRate.previous ? "danger" : "muted" },
        hint: "od termina koji su već prošli ili otkazani",
      },
    ],
    charts: [
      { wide: true, ...stackedTrend("Termini po statusu kroz vreme", a.trend, APPOINTMENT_GROUPS) },
      groupDonut("Raspodela termina po statusu", a.totals, APPOINTMENT_GROUPS),
      chart("Ko otkazuje i odbija", "doughnut", actorLabels, [{ label: "Termini", data: actorLabels.map((l) => actorEntries[l]), backgroundColor: [COLORS.amber, COLORS.red, COLORS.gray, COLORS.purple, COLORS.teal, COLORS.blue, "#adb5bd"] }]),
      { wide: true, ...entityComparison("Usluge: šta ide, šta je otkazano (top 10 po broju termina)", a.byService, APPOINTMENT_GROUPS) },
      chart("Popunjenost po danu u nedelji", "bar", a.load.weekdayLabels, [{ label: "Termini", data: a.load.weekdays, backgroundColor: COLORS.blue }]),
      chart("Popunjenost po satu početka", "bar", a.load.hourLabels, [{ label: "Termini", data: a.load.hours, backgroundColor: COLORS.teal }]),
    ],
    table: {
      title: "Poređenje usluga",
      ...entityTable(a.byService, APPOINTMENT_GROUPS, "Usluga", { lossGroups: ["cancelled", "rejected", "noShow"], openGroups: ["booked"] }),
    },
  };
}

function ordersSection(o) {
  const k = o.kpi;
  return {
    id: "prodavnica",
    title: "Prodavnica i artikli",
    kpis: [
      kpi("Porudžbina ukupno", k.total.value, k.total.change),
      kpi("Završeno", k.done.value, k.done.change),
      kpi("U toku", k.inProgress.value, k.inProgress.change),
      kpi("Otkazano / vraćeno", k.lost.value, k.lost.change, { lowerIsBetter: true }),
      kpi("Prihod završenih porudžbina", k.revenue.value, k.revenue.change, { money: true }),
      kpi("Izgubljena vrednost", k.lostValue.value, k.lostValue.change, { lowerIsBetter: true, money: true, hint: "otkazane i vraćene porudžbine" }),
    ],
    charts: [
      { wide: true, ...stackedTrend("Porudžbine po statusu kroz vreme", o.trend, ORDER_GROUPS) },
      groupDonut("Raspodela porudžbina po statusu", o.totals, ORDER_GROUPS),
      { wide: true, ...entityComparison("Artikli: komada po statusu (top 10)", o.byProduct, ORDER_GROUPS) },
    ],
    table: {
      title: "Poređenje artikala (komada)",
      ...entityTable(o.byProduct, ORDER_GROUPS, "Artikal", {
        extraColumns: [{ label: "Prihod završenih", value: (r) => formatMoney(r.values.done) }],
      }),
    },
  };
}

function packagesSection(p) {
  const k = p.kpi;
  return {
    id: "paketi",
    title: "Paketi",
    kpis: [
      kpi("Prodato paketa", k.sold.value, k.sold.change, { hint: "bez otkazanih" }),
      kpi("Aktivni", k.active.value, k.active.change),
      kpi("Iskorišćeni", k.completed.value, k.completed.change),
      kpi("Otkazani", k.cancelled.value, k.cancelled.change, { lowerIsBetter: true }),
      kpi("Prihod od paketa", k.revenue.value, k.revenue.change, { money: true, hint: "naplaćeno za prodate pakete, bez otkazanih" }),
    ],
    charts: [
      { wide: true, ...stackedTrend("Prodaja paketa po statusu kroz vreme", p.trend, PACKAGE_GROUPS) },
      groupDonut("Raspodela paketa po statusu", p.totals, PACKAGE_GROUPS),
      { wide: true, ...entityComparison("Paketi: prodato po statusu (top 10)", p.byPackage, PACKAGE_GROUPS) },
    ],
    table: {
      title: "Poređenje paketa",
      ...entityTable(p.byPackage, PACKAGE_GROUPS, "Paket", {
        extraColumns: [
          { label: "Seansi iskorišćeno", value: (r) => (r.sessionsTotal > 0 ? `${num(r.sessionsUsed)} / ${num(r.sessionsTotal)} (${pct(Math.round((r.sessionsUsed / r.sessionsTotal) * 1000) / 10)})` : "—") },
          { label: "Naplaćeno (bez otkazanih)", value: (r) => formatMoney(r.values.active + r.values.completed + r.values.expired) },
        ],
      }),
    },
  };
}

function couponsSection(c) {
  const k = c.kpi;
  const targets = Object.keys(c.byTarget);
  const origins = Object.keys(c.byOrigin);
  return {
    id: "kuponi",
    title: "Kuponi",
    kpis: [
      kpi("Iskorišćenja kupona", k.uses.value, k.uses.change),
      kpi("Dat popust", k.discount.value, k.discount.change, { money: true }),
      { label: "Vraćeno (otkazano)", value: num(k.released.value), change: { text: `vraćen popust: ${formatMoney(k.released.discount)}`, tone: "muted" }, hint: "iskorišćenja vraćena zbog otkazivanja" },
    ],
    charts: [
      { wide: true, ...chart("Iskorišćenja kupona kroz vreme", "bar", c.trend.labels, [{ label: "Iskorišćenja", data: c.trend.uses, backgroundColor: COLORS.purple }]) },
      chart("Gde se kuponi koriste", "doughnut", targets.map((t) => TARGET_LABELS[t] || t), [{ label: "Iskorišćenja", data: targets.map((t) => c.byTarget[t].count), backgroundColor: [COLORS.blue, COLORS.green, COLORS.amber, COLORS.gray] }]),
      chart("Poreklo kupona", "doughnut", origins.map((o) => ORIGIN_LABELS[o] || o), [{ label: "Iskorišćenja", data: origins.map((o) => c.byOrigin[o].count), backgroundColor: [COLORS.purple, COLORS.teal, COLORS.amber] }]),
      { wide: true, ...chart("Najčešće korišćeni kodovi", "bar", c.byCoupon.map((x) => x.code), [{ label: "Iskorišćenja", data: c.byCoupon.map((x) => x.count), backgroundColor: COLORS.purple }], { horizontal: true, size: c.byCoupon.length > 6 ? "tall" : "normal" }) },
    ],
    table: {
      title: "Kuponi po korišćenju",
      columns: ["Kod", "Poreklo", "Iskorišćeno", "Dat popust"],
      rows: c.byCoupon.map((x) => [x.code, ORIGIN_LABELS[x.origin] || x.origin, num(x.count), formatMoney(x.discount)]),
      truncated: 0,
    },
  };
}

function clubSection(c) {
  const k = c.kpi;
  const money = (title, data, color) => chart(title, "bar", c.trend.labels, [{ label: title, data, backgroundColor: color }], { valueSuffix: " RSD" });
  return {
    id: "klub",
    title: "Klub",
    kpis: [
      kpi("Prihod od članarina", k.membershipRevenue.value, k.membershipRevenue.change, { money: true, hint: "po danu uplate, bez otkazanih" }),
      kpi("Naplaćeno na događajima", k.eventRevenue.value, k.eventRevenue.change, { money: true, hint: "uplate upisane uz prijavu na termin" }),
      kpi("Uplaćenih članarina", k.payments.value, k.payments.change),
      kpi("Dolazaka", k.visits.value, k.visits.change),
      kpi("Novih kartica", k.newCards.value, k.newCards.change),
      kpi("Prijava na termine", k.signups.value, k.signups.change, { hint: "bez otkazanih" }),
      kpi("Nisu došli", k.noShow.value, k.noShow.change, { lowerIsBetter: true }),
    ],
    charts: [
      { wide: true, ...chart("Dolasci kroz vreme", "bar", c.trend.labels, [{ label: "Dolasci", data: c.trend.visits, backgroundColor: COLORS.green }]) },
      money("Prihod od članarina kroz vreme", c.trend.membershipRevenue, COLORS.blue),
      money("Naplaćeno na događajima kroz vreme", c.trend.eventRevenue, COLORS.teal),
      chart("Prodati planovi", "doughnut", c.byPlan.map((p) => p.name), [{ label: "Uplate", data: c.byPlan.map((p) => p.count), backgroundColor: [COLORS.blue, COLORS.green, COLORS.amber, COLORS.purple, COLORS.teal, COLORS.gray] }]),
      chart("Način plaćanja članarine", "doughnut", c.byMethod.map((m) => METHOD_LABELS[m.name] || m.name), [{ label: "Uplate", data: c.byMethod.map((m) => m.count), backgroundColor: [COLORS.green, COLORS.blue, COLORS.amber] }]),
      { wide: true, ...entityComparison("Događaji: prijave po statusu (top 10)", c.byEvent, REGISTRATION_GROUPS) },
    ],
    tables: [
      {
        title: "Poređenje događaja",
        ...entityTable(c.byEvent, REGISTRATION_GROUPS, "Događaj", { extraColumns: [{ label: "Naplaćeno", value: (r) => formatMoney(Object.values(r.values).reduce((a, b) => a + b, 0)) }] }),
      },
      { title: "Planovi članarine", columns: ["Plan", "Uplata", "Prihod"], rows: c.byPlan.map((p) => [p.name, num(p.count), formatMoney(p.amount)]), truncated: 0 },
    ],
  };
}

export function prepareBusinessAnalyticsData(analytics, { tabs = [], activeTab = null } = {}) {
  const sections = [
    analytics.appointments ? appointmentsSection(analytics.appointments) : null,
    analytics.packages ? packagesSection(analytics.packages) : null,
    analytics.orders ? ordersSection(analytics.orders) : null,
    analytics.club ? clubSection(analytics.club) : null,
    analytics.coupons ? couponsSection(analytics.coupons) : null,
  ].filter(Boolean);

  const url = (period, tab) => `/admin/poslovni-izvestaji/analitika?period=${period}${tab ? `&tab=${tab}` : ""}`;

  return {
    tabs: tabs.map((t) => ({ label: t.label, url: url(analytics.range.key, t.key), active: t.key === activeTab })),
    range: { key: analytics.range.key, label: analytics.range.label },
    ranges: Object.entries(RANGES).map(([key, cfg]) => ({ key, label: cfg.label, url: url(key, activeTab), active: key === analytics.range.key })),
    sections,
    hasChart: sections.some((s) => s.charts.some((c) => !c.empty)),
    breadcrumbs: [
      { label: "Admin", url: "/admin" },
      { label: "Poslovni izveštaji", url: "/admin/poslovni-izvestaji" },
      { label: "Analitika", url: null },
    ],
  };
}

export default { prepareBusinessAnalyticsData };
