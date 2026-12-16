import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import * as dbHandler from "../setup/db-handler.js";
import blogRepo from "../../../src/repositories/blog-analytics.repository.js";
import Post from "../../../src/models/post.model.js";
import NewsLetter from "../../../src/models/news-letter.model.js";

const oid = () => new mongoose.Types.ObjectId();

// collection-level inserts: the Post model's pre-save hook and required fields are not what is under test
const rawPost = (o = {}) => ({
  title: "Članak",
  slug: `clanak-${Math.random()}`,
  content: [],
  coverImage: { url: "/img.webp", alt: "x" },
  author: oid(),
  status: "published",
  publishedAt: new Date("2026-11-10T10:00:00Z"),
  views: 10,
  categories: [],
  tags: [],
  seo: {},
  ...o,
});

describe("blog-analytics.repository", () => {
  before(() => dbHandler.connect());
  after(() => dbHandler.closeDatabase());
  afterEach(() => dbHandler.clearDatabase());

  it("counts posts per status", async () => {
    await Post.collection.insertMany([rawPost(), rawPost(), rawPost({ status: "draft", publishedAt: null })]);
    const rows = await blogRepo.postStatusCounts();
    assert.equal(rows.find((r) => r.status === "published").count, 2);
    assert.equal(rows.find((r) => r.status === "draft").count, 1);
  });

  it("buckets published and scheduled posts by local month", async () => {
    await Post.collection.insertMany([
      rawPost({ publishedAt: new Date("2026-11-30T23:30:00Z") }), // already 1 Dec in Belgrade
      rawPost({ publishedAt: new Date("2026-11-10T10:00:00Z") }),
      rawPost({ status: "scheduled", publishedAt: null, scheduledFor: new Date("2027-01-15T10:00:00Z") }),
    ]);
    const pub = await blogRepo.publishedPerMonth(new Date("2026-10-01T00:00:00Z"), new Date("2027-01-01T00:00:00Z"));
    assert.deepEqual(Object.fromEntries(pub.map((r) => [r.bucket, r.count])), { "2026-12": 1, "2026-11": 1 });
    const sch = await blogRepo.scheduledPerMonth(new Date("2026-12-15T00:00:00Z"));
    assert.deepEqual(sch, [{ bucket: "2027-01", count: 1 }]);
  });

  it("returns light rows for published posts with category and tag names, block types and link targets", async () => {
    const cat = await mongoose.connection.collection("categories").insertOne({ name: "Masaža", slug: "masaza" });
    const tag = await mongoose.connection.collection("tags").insertOne({ name: "opuštanje", slug: "opustanje" });
    await Post.collection.insertMany([
      rawPost({
        views: 42,
        categories: [cat.insertedId],
        tags: [tag.insertedId],
        seo: { title: "T", description: "opis", keywords: ["a", "b"] },
        content: [{ type: "paragraph" }, { type: "faq" }, { type: "cta", button: { text: "Zakaži", url: "/usluge/masaza" } }, { type: "serviceReference" }],
      }),
      rawPost({ status: "draft", publishedAt: null }), // not part of the rows
    ]);
    const rows = await blogRepo.publishedPostRows();
    assert.equal(rows.length, 1);
    const r = rows[0];
    assert.equal(r.views, 42);
    assert.deepEqual(r.categoryNames, ["Masaža"]);
    assert.deepEqual(r.tagNames, ["opuštanje"]);
    assert.deepEqual(r.blockTypes, ["paragraph", "faq", "cta", "serviceReference"]);
    assert.equal(r.keywordCount, 2);
    assert.equal(r.seoDescriptionLength, 4);
    assert.deepEqual(r.links, [
      { type: "cta", url: "/usluge/masaza" },
      { type: "serviceReference", url: "" },
    ]);
  });

  it("attributes footer sign-ups made on a blog article to that article", async () => {
    const sub = (o) => ({
      email: `${Math.random()}@example.com`,
      status: "subscribed",
      source: "footer",
      subscribedAt: new Date("2026-12-05T10:00:00Z"),
      unsubscribeToken: `${Math.random()}`,
      interests: ["general"],
      ...o,
    });
    await NewsLetter.collection.insertMany([
      sub({ sourceDetail: "/blog/prvi" }),
      sub({ sourceDetail: "/blog/prvi" }),
      sub({ sourceDetail: "/blog/drugi" }),
      sub({ sourceDetail: "/usluge/hifu" }),
      sub({ source: "tocak", sourceDetail: "sajam-2026" }),
    ]);
    const byPath = await blogRepo.blogSignupsByPath();
    assert.deepEqual(byPath, [
      { path: "/blog/prvi", count: 2 },
      { path: "/blog/drugi", count: 1 },
    ]);
    const from = new Date("2026-12-01T00:00:00Z");
    const to = new Date("2027-01-01T00:00:00Z");
    assert.equal(await blogRepo.countBlogSignups(from, to), 3);
    const sources = Object.fromEntries((await blogRepo.signupsBySource(from, to)).map((r) => [r.source, r.count]));
    assert.deepEqual(sources, { blog: 3, footer: 1, tocak: 1 });
  });
});
