import blogRepo from "../repositories/blog-analytics.repository.js";
import { resolveRange, percentChange } from "./business-analytics.service.js";
import { getZonedComponents } from "../utils/date.time.util.js";

/**
 * Blog analytics: what gets read, what kind of article works, what leads readers on, what to fix.
 * Pure number-crunching over the rows blog-analytics.repository.js returns; labels and Chart.js
 * configs are built by the presenter.
 *
 * Honest limits (no per-day view history exists): all "views" are the cumulative counter of a post,
 * so older posts have had more time to collect them. The per-day ranking divides by age and leaves out
 * posts younger than MIN_AGE_DAYS; counts include crawlers because the counter does.
 */

const DAY_MS = 86400000;
export const MIN_AGE_DAYS = 7;
const TOP_N = 10;
const TABLE_ROWS = 25;
const SHORT_DESCRIPTION = 70; // meta descriptions under this leave most of the search snippet to chance

const SHORT_MONTHS = ["jan", "feb", "mar", "apr", "maj", "jun", "jul", "avg", "sep", "okt", "nov", "dec"];

export const FORMATS = [
  { key: "faq", label: "FAQ", has: (r) => r.blockTypes.includes("faq") },
  { key: "table", label: "Tabela", has: (r) => r.blockTypes.includes("table") },
  { key: "video", label: "Video", has: (r) => r.blockTypes.includes("video") },
  { key: "gallery", label: "Galerija", has: (r) => r.blockTypes.includes("gallery") },
  { key: "image", label: "Slika u tekstu", has: (r) => r.blockTypes.includes("image") },
  { key: "offer", label: "Link na uslugu / proizvod / CTA", has: (r) => r.links.length > 0 },
];

export const LENGTH_BUCKETS = [
  { key: "1-3", label: "1–3 min", test: (m) => m <= 3 },
  { key: "4-6", label: "4–6 min", test: (m) => m >= 4 && m <= 6 },
  { key: "7-9", label: "7–9 min", test: (m) => m >= 7 && m <= 9 },
  { key: "10+", label: "10+ min", test: (m) => m >= 10 },
];

const avg = (sum, n) => (n > 0 ? Math.round((sum / n) * 10) / 10 : 0);
const ageDays = (row, now) => (row.publishedAt ? Math.max(0, (now.getTime() - new Date(row.publishedAt).getTime()) / DAY_MS) : 0);
const perDay = (row, now) => Math.round((row.views / Math.max(1, ageDays(row, now))) * 100) / 100;

function groupByNames(rows, field, emptyLabel) {
  const map = new Map();
  for (const row of rows) {
    const names = row[field] && row[field].length ? row[field] : emptyLabel ? [emptyLabel] : [];
    for (const name of names) {
      const e = map.get(name) || { name, posts: 0, views: 0 };
      e.posts += 1;
      e.views += row.views;
      map.set(name, e);
    }
  }
  return [...map.values()].map((e) => ({ ...e, avgViews: avg(e.views, e.posts) })).sort((a, b) => b.views - a.views || a.name.localeCompare(b.name));
}

/** Pure: everything that can be computed from the published-post rows. Exported for tests. */
export function analyzePosts(rows, now = new Date()) {
  const total = rows.length;
  const totalViews = rows.reduce((a, r) => a + r.views, 0);

  const byViews = [...rows].sort((a, b) => b.views - a.views || String(a.title).localeCompare(String(b.title)));
  const byPerDay = rows
    .filter((r) => ageDays(r, now) >= MIN_AGE_DAYS)
    .map((r) => ({ ...r, viewsPerDay: perDay(r, now) }))
    .sort((a, b) => b.viewsPerDay - a.viewsPerDay || b.views - a.views);

  const formats = FORMATS.map((f) => {
    const withF = rows.filter(f.has);
    const without = rows.filter((r) => !f.has(r));
    const sum = (list) => list.reduce((a, r) => a + r.views, 0);
    return {
      key: f.key,
      label: f.label,
      with: { posts: withF.length, avgViews: avg(sum(withF), withF.length) },
      without: { posts: without.length, avgViews: avg(sum(without), without.length) },
    };
  });

  const lengths = LENGTH_BUCKETS.map((b) => {
    const list = rows.filter((r) => b.test(r.readingTimeMinutes));
    return { key: b.key, label: b.label, posts: list.length, avgViews: avg(list.reduce((a, r) => a + r.views, 0), list.length) };
  });

  // where posts send readers: target url -> how many posts carry it, and the views of those posts
  const targets = new Map();
  for (const row of rows) {
    for (const url of new Set(row.links.map((l) => l.url).filter(Boolean))) {
      const e = targets.get(url) || { url, posts: 0, views: 0 };
      e.posts += 1;
      e.views += row.views;
      targets.set(url, e);
    }
  }

  const check = (label, predicate, hint) => {
    const hit = byViews.filter(predicate);
    return { label, hint, count: hit.length, share: total ? Math.round((hit.length / total) * 1000) / 10 : 0, examples: hit.slice(0, 3).map((r) => r.title) };
  };
  const checks = [
    check("Bez meta opisa", (r) => r.seoDescriptionLength === 0, "bez opisa pretraživač sam bira isečak"),
    check(`Prekratak meta opis (<${SHORT_DESCRIPTION} znakova)`, (r) => r.seoDescriptionLength > 0 && r.seoDescriptionLength < SHORT_DESCRIPTION),
    check("Bez SEO naslova", (r) => !String(r.seoTitle).trim()),
    check("Bez ključnih reči", (r) => r.keywordCount === 0),
    check("Isključeno iz indeksiranja", (r) => !r.isIndexable, "ne pojavljuje se u pretrazi"),
    check("Bez FAQ bloka", (r) => !r.blockTypes.includes("faq")),
    check("Bez linka na uslugu, proizvod ili CTA", (r) => r.links.length === 0, "čitaoci nemaju kuda dalje"),
  ];

  return {
    published: total,
    totalViews,
    avgViews: avg(totalViews, total),
    topByViews: byViews.slice(0, TOP_N),
    topByPerDay: byPerDay.slice(0, TOP_N),
    byCategory: groupByNames(rows, "categoryNames", "Bez kategorije"),
    byTag: groupByNames(rows, "tagNames", null).slice(0, TOP_N),
    formats,
    lengths,
    linkTargets: [...targets.values()].sort((a, b) => b.posts - a.posts || b.views - a.views).slice(0, TOP_N),
    checks,
    withGoodMeta: total - rows.filter((r) => r.seoDescriptionLength < SHORT_DESCRIPTION || !String(r.seoTitle).trim()).length,
    table: byViews.slice(0, TABLE_ROWS).map((r) => ({
      id: String(r.id),
      title: r.title,
      publishedAt: r.publishedAt,
      views: r.views,
      viewsPerDay: perDay(r, now),
      readingTimeMinutes: r.readingTimeMinutes,
      hasMeta: r.seoDescriptionLength >= SHORT_DESCRIPTION,
      hasFaq: r.blockTypes.includes("faq"),
      offerLinks: r.links.length,
    })),
    tableTruncated: Math.max(0, total - TABLE_ROWS),
  };
}

/** Months from `back` before the current one to `ahead` after it: [{ key: "YYYY-MM", label }]. */
export function monthBuckets(now = new Date(), back = 11, ahead = 2) {
  const { year, month } = getZonedComponents(now);
  const out = [];
  for (let i = -back; i <= ahead; i++) {
    const d = new Date(Date.UTC(year, month - 1 + i, 1));
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() + 1;
    out.push({ key: `${y}-${String(m).padStart(2, "0")}`, label: `${SHORT_MONTHS[m - 1]} ${String(y).slice(2)}`, offset: i });
  }
  return out;
}

export async function getBlogAnalytics({ now = new Date() } = {}) {
  const r30 = resolveRange("30d", now);
  const r90 = resolveRange("90d", now);
  const buckets = monthBuckets(now);
  const monthStart = (key) => {
    const [y, m] = key.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, 1) - 2 * 3600000); // 2h before the 1st covers the Belgrade offset; the repository buckets by local month anyway
  };
  const first = monthStart(buckets[0].key);
  const afterNow = new Date(now.getTime() - 86400000);

  const [statusRows, publishedRows, scheduledRows, posts, signupsByPath, blog30, blogPrev30, sources90] = await Promise.all([
    blogRepo.postStatusCounts(),
    blogRepo.publishedPerMonth(first, new Date(now.getTime() + DAY_MS)),
    blogRepo.scheduledPerMonth(afterNow),
    blogRepo.publishedPostRows(),
    blogRepo.blogSignupsByPath(),
    blogRepo.countBlogSignups(r30.from, r30.to),
    blogRepo.countBlogSignups(r30.previous.from, r30.previous.to),
    blogRepo.signupsBySource(r90.from, r90.to),
  ]);

  const analysis = analyzePosts(posts, now);
  const statuses = { draft: 0, scheduled: 0, published: 0, archived: 0 };
  for (const s of statusRows) if (s.status in statuses) statuses[s.status] = s.count;

  const pub = new Map(publishedRows.map((x) => [x.bucket, x.count]));
  const sch = new Map(scheduledRows.map((x) => [x.bucket, x.count]));
  const cadence = {
    labels: buckets.map((b) => b.label),
    published: buckets.map((b) => (b.offset <= 0 ? pub.get(b.key) || 0 : 0)),
    scheduled: buckets.map((b) => (b.offset >= 0 ? sch.get(b.key) || 0 : 0)),
  };

  const titleBySlug = new Map(posts.map((p) => [`/blog/${p.slug}`, p.title]));
  const publishedLast30 = posts.filter((p) => p.publishedAt && new Date(p.publishedAt) >= r30.from && new Date(p.publishedAt) < r30.to).length;
  const publishedPrev30 = posts.filter((p) => p.publishedAt && new Date(p.publishedAt) >= r30.previous.from && new Date(p.publishedAt) < r30.previous.to).length;

  return {
    statuses,
    ...analysis,
    kpi: {
      publishedLast30: { value: publishedLast30, change: percentChange(publishedLast30, publishedPrev30) },
      blogSignups30: { value: blog30, change: percentChange(blog30, blogPrev30) },
      blogSignupsTotal: signupsByPath.reduce((a, s) => a + s.count, 0),
    },
    cadence,
    signupsByArticle: signupsByPath.slice(0, TOP_N).map((s) => ({ path: s.path, title: titleBySlug.get(s.path) || s.path, count: s.count })),
    signupSources: sources90,
  };
}

export default { getBlogAnalytics, analyzePosts, monthBuckets, FORMATS, LENGTH_BUCKETS, MIN_AGE_DAYS };
