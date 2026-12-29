import { formatDate } from "../../../utils/date.time.util.js";
import { MIN_AGE_DAYS } from "../../../services/blog-analytics.service.js";

/** View data for /admin/pregled/blog/analitika - labels, number formatting and Chart.js configs. */

const COLORS = { green: "#198754", blue: "#0d6efd", amber: "#fd7e14", gray: "#6c757d", red: "#dc3545", teal: "#20c997", purple: "#6f42c1" };
const STATUS_ITEMS = [
  { key: "published", label: "Objavljeni", color: COLORS.green },
  { key: "scheduled", label: "Zakazani", color: COLORS.blue },
  { key: "draft", label: "Nacrti", color: COLORS.amber },
  { key: "archived", label: "Arhivirani", color: COLORS.gray },
];
const SOURCE_LABELS = { blog: "Blog (članci)", footer: "Footer (ostale stranice)", tocak: "Točak sreće", api: "API", admin: "Ručno (admin)", unknown: "Nepoznato" };

const num = (v) => new Intl.NumberFormat("sr-RS", { maximumFractionDigits: 1 }).format(v);
const short = (text, n = 42) => (String(text).length > n ? `${String(text).slice(0, n - 1)}…` : String(text));

function changeInfo(change) {
  if (change === null || change === undefined) return { text: "nema podataka za prethodni period", tone: "muted" };
  if (change === 0) return { text: "isto kao prethodni period", tone: "muted" };
  return { text: `${change > 0 ? "▲" : "▼"} ${num(Math.abs(change))}% u odnosu na prethodni period`, tone: change > 0 ? "success" : "danger" };
}
const kpi = (label, value, change, hint = null) => ({ label, value: num(value), change: change === undefined ? { text: "", tone: "muted" } : changeInfo(change), hint });

function chart(title, type, labels, datasets, options = {}) {
  return { title, type, labels, datasets, empty: !datasets.some((d) => d.data.some((v) => v > 0)), stacked: false, ...options };
}
const hbar = (title, labels, datasets, rows) => chart(title, "bar", labels, datasets, { horizontal: true, size: rows > 6 ? "tall" : "normal" });

export function prepareBlogAnalyticsData(a) {
  const adminUrl = (id) => `/admin/blog/detalji/${id}`;
  const kpis = [
    kpi("Objavljenih članaka", a.published, undefined),
    kpi("Pregleda ukupno", a.totalViews, undefined, "brojač uključuje i botove i pretraživače"),
    kpi("Prosek pregleda po članku", a.avgViews, undefined),
    kpi("Objavljeno u 30 dana", a.kpi.publishedLast30.value, a.kpi.publishedLast30.change),
    kpi("Pretplatnika sa bloga (30 dana)", a.kpi.blogSignups30.value, a.kpi.blogSignups30.change, `ukupno do sada: ${num(a.kpi.blogSignupsTotal)}`),
    kpi("Članaka sa dobrim meta opisom i naslovom", a.withGoodMeta, undefined, a.published ? `${num(Math.round((a.withGoodMeta / a.published) * 1000) / 10)}% objavljenih` : null),
  ];

  const statusItems = STATUS_ITEMS.filter((s) => a.statuses[s.key] > 0);
  const sources = a.signupSources.filter((s) => s.count > 0);

  const sections = [
    {
      id: "objavljivanje",
      tab: "Objavljivanje",
      title: "Objavljivanje",
      note: null,
      kpis,
      charts: [
        { wide: true, ...chart("Objave po mesecima (uključujući zakazane u narednim mesecima)", "bar", a.cadence.labels, [
          { label: "Objavljeno", data: a.cadence.published, backgroundColor: COLORS.green },
          { label: "Zakazano", data: a.cadence.scheduled, backgroundColor: COLORS.blue },
        ], { stacked: true }) },
        chart("Članci po statusu", "doughnut", statusItems.map((s) => s.label), [{ label: "Članci", data: statusItems.map((s) => a.statuses[s.key]), backgroundColor: statusItems.map((s) => s.color) }]),
      ],
    },
    {
      id: "citanost",
      tab: "Čitanost",
      title: "Šta se čita",
      note: `Pregledi su zbirni brojač po članku (bez istorije po danima), pa stariji članci imaju prirodnu prednost. Zato je drugi grafikon pregled po danu od objave; članci mlađi od ${MIN_AGE_DAYS} dana su izostavljeni da ne bi iskrivili rang.`,
      kpis: [],
      charts: [
        { wide: true, ...hbar("Najčitaniji članci (ukupno pregleda)", a.topByViews.map((r) => short(r.title)), [{ label: "Pregleda", data: a.topByViews.map((r) => r.views), backgroundColor: COLORS.blue }], a.topByViews.length) },
        { wide: true, ...hbar("Pregleda po danu od objave (najbolji tempo)", a.topByPerDay.map((r) => short(r.title)), [{ label: "Pregleda dnevno", data: a.topByPerDay.map((r) => r.viewsPerDay), backgroundColor: COLORS.teal }], a.topByPerDay.length) },
      ],
      tables: [
        {
          title: "Članci po čitanosti",
          columns: ["Članak", "Objavljeno", "Pregleda", "Pregleda / dan", "Čitanje (min)", "Meta opis", "FAQ", "Linkova na ponudu"],
          rows: a.table.map((r) => [{ text: r.title, url: adminUrl(r.id) }, r.publishedAt ? formatDate(r.publishedAt) : "—", num(r.views), num(r.viewsPerDay), num(r.readingTimeMinutes), r.hasMeta ? "✓" : "✗", r.hasFaq ? "✓" : "✗", num(r.offerLinks)]),
          truncated: a.tableTruncated,
        },
      ],
    },
    {
      id: "teme-i-format",
      tab: "Teme i format",
      title: "Teme i format: šta radi bolje",
      note: "Prosek pregleda po članku. Mali uzorak (nekoliko članaka) ne dokazuje ništa, gledaj brojke u zagradama.",
      kpis: [],
      charts: [
        hbar("Prosečno pregleda po članku, po kategoriji", a.byCategory.map((c) => `${short(c.name, 28)} (${c.posts})`), [{ label: "Prosek pregleda", data: a.byCategory.map((c) => c.avgViews), backgroundColor: COLORS.purple }], a.byCategory.length),
        hbar("Tagovi: ukupno pregleda (top 10)", a.byTag.map((t) => `${short(t.name, 28)} (${t.posts})`), [{ label: "Pregleda", data: a.byTag.map((t) => t.views), backgroundColor: COLORS.teal }], a.byTag.length),
        { wide: true, ...hbar("Članci sa formatom i bez njega: prosek pregleda", a.formats.map((f) => `${f.label} (${f.with.posts} sa / ${f.without.posts} bez)`), [
          { label: "Sa", data: a.formats.map((f) => f.with.avgViews), backgroundColor: COLORS.green },
          { label: "Bez", data: a.formats.map((f) => f.without.avgViews), backgroundColor: COLORS.gray },
        ], a.formats.length) },
        chart("Dužina čitanja: prosek pregleda", "bar", a.lengths.map((l) => `${l.label} (${l.posts})`), [{ label: "Prosek pregleda", data: a.lengths.map((l) => l.avgViews), backgroundColor: COLORS.blue }]),
      ],
      tables: [
        {
          title: "Kategorije",
          columns: ["Kategorija", "Članaka", "Pregleda ukupno", "Prosek po članku"],
          rows: a.byCategory.map((c) => [c.name, num(c.posts), num(c.views), num(c.avgViews)]),
          truncated: 0,
        },
      ],
    },
    {
      id: "akcija",
      tab: "Prijave i linkovi",
      title: "Od čitanja do akcije",
      note: "Pretplatnici se pripisuju članku sa kog je poslata prijava na newsletter (forma u footeru). Linkovi su CTA i preporuke usluge ili proizvoda unutar članaka.",
      kpis: [],
      charts: [
        { wide: true, ...hbar("Najčešće promovisane stranice u člancima (broj članaka)", a.linkTargets.map((t) => short(t.url, 48)), [{ label: "Članaka", data: a.linkTargets.map((t) => t.posts), backgroundColor: COLORS.amber }], a.linkTargets.length) },
        hbar("Članci koji donose pretplatnike", a.signupsByArticle.map((s) => short(s.title)), [{ label: "Pretplatnika", data: a.signupsByArticle.map((s) => s.count), backgroundColor: COLORS.green }], a.signupsByArticle.length),
        chart("Odakle dolaze pretplatnici (90 dana)", "doughnut", sources.map((s) => SOURCE_LABELS[s.source] || s.source), [{ label: "Pretplatnika", data: sources.map((s) => s.count), backgroundColor: [COLORS.green, COLORS.blue, COLORS.purple, COLORS.amber, COLORS.gray, COLORS.teal] }]),
      ],
    },
    {
      id: "kvalitet",
      tab: "Kvalitet i SEO",
      title: "Kvalitet sadržaja i SEO",
      note: "Šta vredi popraviti u objavljenim člancima. Primeri su najčitaniji članci kojima to nedostaje.",
      kpis: [],
      charts: [],
      tables: [
        {
          title: "Provera objavljenih članaka",
          columns: ["Provera", "Članaka", "Udeo", "Najčitaniji primeri"],
          rows: a.checks.map((c) => [c.hint ? `${c.label} (${c.hint})` : c.label, num(c.count), `${num(c.share)}%`, c.examples.length ? c.examples.slice(0, 2).map((t) => short(t, 30)).join("; ") : "—"]),
          truncated: 0,
        },
      ],
    },
  ];

  return {
    sections,
    hasChart: sections.some((s) => s.charts.some((c) => !c.empty)),
    breadcrumbs: [{ label: "Admin", url: "/admin" }, { label: "Pregled bloga", url: "/admin/pregled/blog" }, { label: "Analitika", url: null }],
  };
}

export default { prepareBlogAnalyticsData };
