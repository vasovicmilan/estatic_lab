import { describe, it } from "node:test";
import assert from "node:assert/strict";
import blogRepo from "../../../src/repositories/blog-analytics.repository.js";
import { analyzePosts, monthBuckets, getBlogAnalytics, MIN_AGE_DAYS } from "../../../src/services/blog-analytics.service.js";

const NOW = new Date("2026-12-16T12:00:00.000Z");
const daysAgo = (n) => new Date(NOW.getTime() - n * 86400000);

function row(overrides = {}) {
  return {
    id: overrides.id || `id-${Math.random()}`,
    title: "Članak",
    slug: "clanak",
    views: 100,
    publishedAt: daysAgo(100),
    readingTimeMinutes: 5,
    isIndexable: true,
    isFeatured: false,
    seoTitle: "SEO naslov",
    seoDescriptionLength: 150,
    keywordCount: 3,
    blockTypes: ["paragraph"],
    categoryNames: ["Masaža"],
    tagNames: ["opuštanje"],
    links: [],
    ...overrides,
  };
}

describe("blog-analytics.service", () => {
  describe("analyzePosts", () => {
    it("totals views and ranks by views, then by views per day for posts old enough", () => {
      const rows = [
        row({ title: "Stari hit", views: 1000, publishedAt: daysAgo(400) }),
        row({ title: "Novi hit", views: 600, publishedAt: daysAgo(20) }),
        row({ title: "Premlad", views: 500, publishedAt: daysAgo(MIN_AGE_DAYS - 3) }),
        row({ title: "Slab", views: 10, publishedAt: daysAgo(50) }),
      ];
      const a = analyzePosts(rows, NOW);
      assert.equal(a.published, 4);
      assert.equal(a.totalViews, 2110);
      assert.equal(a.avgViews, 527.5);
      assert.deepEqual(a.topByViews.map((r) => r.title), ["Stari hit", "Novi hit", "Premlad", "Slab"]);
      // tempo: novi hit 30/day, stari hit 2.5/day; the 4-day-old post is left out of the per-day ranking
      assert.deepEqual(a.topByPerDay.map((r) => r.title), ["Novi hit", "Stari hit", "Slab"]);
    });

    it("groups views per category (a post in two categories counts in both) and tags, with a bucket for none", () => {
      const a = analyzePosts(
        [
          row({ views: 100, categoryNames: ["Masaža", "Saveti"], tagNames: ["a"] }),
          row({ views: 50, categoryNames: ["Masaža"], tagNames: ["a", "b"] }),
          row({ views: 10, categoryNames: [], tagNames: [] }),
        ],
        NOW
      );
      const cat = Object.fromEntries(a.byCategory.map((c) => [c.name, c]));
      assert.equal(cat["Masaža"].posts, 2);
      assert.equal(cat["Masaža"].views, 150);
      assert.equal(cat["Masaža"].avgViews, 75);
      assert.equal(cat["Saveti"].posts, 1);
      assert.equal(cat["Bez kategorije"].views, 10);
      assert.deepEqual(a.byTag.map((t) => [t.name, t.posts, t.views]), [["a", 2, 150], ["b", 1, 50]]);
    });

    it("compares average views of posts with and without each format", () => {
      const a = analyzePosts(
        [
          row({ views: 300, blockTypes: ["paragraph", "faq"] }),
          row({ views: 100, blockTypes: ["paragraph", "faq", "video"] }),
          row({ views: 40, blockTypes: ["paragraph"] }),
          row({ views: 20, blockTypes: ["paragraph"], links: [{ type: "cta", url: "/usluge/x" }] }),
        ],
        NOW
      );
      const f = Object.fromEntries(a.formats.map((x) => [x.key, x]));
      assert.deepEqual(f.faq.with, { posts: 2, avgViews: 200 });
      assert.deepEqual(f.faq.without, { posts: 2, avgViews: 30 });
      assert.equal(f.video.with.posts, 1);
      assert.equal(f.offer.with.avgViews, 20);
    });

    it("buckets posts by reading time", () => {
      const a = analyzePosts([row({ readingTimeMinutes: 2, views: 10 }), row({ readingTimeMinutes: 3, views: 30 }), row({ readingTimeMinutes: 12, views: 90 })], NOW);
      const l = Object.fromEntries(a.lengths.map((x) => [x.key, x]));
      assert.deepEqual(l["1-3"], { key: "1-3", label: "1–3 min", posts: 2, avgViews: 20 });
      assert.equal(l["10+"].avgViews, 90);
      assert.equal(l["4-6"].posts, 0);
    });

    it("counts link targets once per post, most used first", () => {
      const a = analyzePosts(
        [
          row({ views: 10, links: [{ type: "cta", url: "/usluge/hifu" }, { type: "serviceReference", url: "/usluge/hifu" }] }),
          row({ views: 30, links: [{ type: "cta", url: "/usluge/hifu" }, { type: "productReference", url: "/prodavnica/x" }] }),
          row({ views: 5, links: [{ type: "cta", url: "" }] }),
        ],
        NOW
      );
      assert.deepEqual(a.linkTargets.map((t) => [t.url, t.posts, t.views]), [["/usluge/hifu", 2, 40], ["/prodavnica/x", 1, 30]]);
    });

    it("builds the quality checklist with the most-read affected posts as examples", () => {
      const a = analyzePosts(
        [
          row({ title: "A", views: 500, seoDescriptionLength: 0 }),
          row({ title: "B", views: 200, seoDescriptionLength: 30 }),
          row({ title: "C", views: 100, seoTitle: "  ", keywordCount: 0, isIndexable: false }),
          row({ title: "D", views: 50 }),
        ],
        NOW
      );
      const c = Object.fromEntries(a.checks.map((x) => [x.label, x]));
      assert.equal(c["Bez meta opisa"].count, 1);
      assert.deepEqual(c["Bez meta opisa"].examples, ["A"]);
      assert.equal(c["Prekratak meta opis (<70 znakova)"].count, 1);
      assert.equal(c["Bez SEO naslova"].count, 1);
      assert.equal(c["Bez ključnih reči"].share, 25);
      assert.equal(c["Isključeno iz indeksiranja"].count, 1);
      assert.equal(c["Bez FAQ bloka"].count, 4);
      assert.equal(a.withGoodMeta, 1); // only D has both a long-enough description and an SEO title
    });

    it("copes with no posts at all", () => {
      const a = analyzePosts([], NOW);
      assert.equal(a.published, 0);
      assert.equal(a.avgViews, 0);
      assert.deepEqual(a.topByViews, []);
      assert.ok(a.checks.every((c) => c.count === 0 && c.share === 0));
    });
  });

  describe("monthBuckets", () => {
    it("runs from 11 months back to 2 ahead, with the offset from the current month", () => {
      const b = monthBuckets(NOW);
      assert.equal(b.length, 14);
      assert.equal(b[0].key, "2026-01");
      assert.equal(b[11].key, "2026-12");
      assert.equal(b[11].offset, 0);
      assert.equal(b[13].key, "2027-02");
      assert.equal(b[0].label, "jan 26");
    });
  });

  describe("getBlogAnalytics", () => {
    it("puts published counts in past/current months and scheduled ones in current/future months", async (t) => {
      t.mock.method(blogRepo, "postStatusCounts", async () => [{ status: "published", count: 2 }, { status: "draft", count: 3 }, { status: "scheduled", count: 1 }]);
      t.mock.method(blogRepo, "publishedPerMonth", async () => [{ bucket: "2026-11", count: 2 }, { bucket: "2026-12", count: 1 }]);
      t.mock.method(blogRepo, "scheduledPerMonth", async () => [{ bucket: "2026-12", count: 1 }, { bucket: "2027-01", count: 2 }]);
      t.mock.method(blogRepo, "publishedPostRows", async () => [row({ slug: "prvi", title: "Prvi", publishedAt: daysAgo(10) }), row({ slug: "drugi", title: "Drugi", publishedAt: daysAgo(60) })]);
      t.mock.method(blogRepo, "blogSignupsByPath", async () => [{ path: "/blog/prvi", count: 4 }, { path: "/blog/obrisan", count: 1 }]);
      t.mock.method(blogRepo, "countBlogSignups", async (from) => (from.getTime() > daysAgo(35).getTime() ? 6 : 3));
      t.mock.method(blogRepo, "signupsBySource", async () => [{ source: "blog", count: 7 }]);

      const a = await getBlogAnalytics({ now: NOW });

      assert.deepEqual(a.statuses, { draft: 3, scheduled: 1, published: 2, archived: 0 });
      assert.equal(a.cadence.labels.length, 14);
      assert.equal(a.cadence.published[10], 2); // nov
      assert.equal(a.cadence.published[11], 1); // dec
      assert.equal(a.cadence.published[12], 0); // future months never show "published"
      assert.equal(a.cadence.scheduled[11], 1);
      assert.equal(a.cadence.scheduled[12], 2);
      assert.equal(a.cadence.scheduled[10], 0);
      assert.equal(a.kpi.publishedLast30.value, 1);
      assert.equal(a.kpi.blogSignups30.value, 6);
      assert.equal(a.kpi.blogSignups30.change, 100);
      assert.equal(a.kpi.blogSignupsTotal, 5);
      assert.deepEqual(a.signupsByArticle.map((s) => [s.title, s.count]), [["Prvi", 4], ["/blog/obrisan", 1]]);
    });
  });
});
