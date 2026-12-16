import Post from "../models/post.model.js";
import NewsLetter from "../models/news-letter.model.js";
import { APP_TIMEZONE } from "../utils/date.time.util.js";

/**
 * Read-only aggregations for the blog analytics page (/admin/pregled/blog/analitika).
 * Raw rows only - ratios, buckets, with/without comparisons and labels are business-analytics-style
 * logic and live in blog-analytics.service.js.
 *
 * What the blog actually records: a cumulative `views` counter per post (no per-day history),
 * publish / schedule dates, categories, tags, SEO fields, content blocks and - on newsletter
 * subscribers - the page path a footer sign-up came from (`sourceDetail`, "/blog/<slug>" for blog
 * posts). So "views over time" is not available; "views per post, per category, per format" is.
 */

/** [{ status, count }] over every post. */
export async function postStatusCounts() {
  return Post.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }, { $project: { _id: 0, status: "$_id", count: 1 } }]);
}

/** [{ bucket: "YYYY-MM", count }] - posts that went live in the window, by publishedAt (business timezone). */
export async function publishedPerMonth(from, to) {
  return Post.aggregate([
    { $match: { status: "published", publishedAt: { $gte: from, $lt: to } } },
    { $group: { _id: { $dateToString: { format: "%Y-%m", date: "$publishedAt", timezone: APP_TIMEZONE } }, count: { $sum: 1 } } },
    { $project: { _id: 0, bucket: "$_id", count: 1 } },
  ]);
}

/** [{ bucket: "YYYY-MM", count }] - posts waiting to go live, by scheduledFor. */
export async function scheduledPerMonth(from) {
  return Post.aggregate([
    { $match: { status: "scheduled", scheduledFor: { $gte: from } } },
    { $group: { _id: { $dateToString: { format: "%Y-%m", date: "$scheduledFor", timezone: APP_TIMEZONE } }, count: { $sum: 1 } } },
    { $project: { _id: 0, bucket: "$_id", count: 1 } },
  ]);
}

const CONVERSION_BLOCKS = ["cta", "serviceReference", "productReference"];

/**
 * One light row per published post (no body text): everything the service needs to compute
 * per-category / per-tag / per-format / per-length numbers and the SEO checklist in one pass.
 * A blog is tens to a few hundred posts, so this is cheaper and clearer than a $facet per question.
 */
export async function publishedPostRows() {
  return Post.aggregate([
    { $match: { status: "published" } },
    { $lookup: { from: "categories", localField: "categories", foreignField: "_id", as: "categoryDocs" } },
    { $lookup: { from: "tags", localField: "tags", foreignField: "_id", as: "tagDocs" } },
    {
      $project: {
        _id: 0,
        id: "$_id",
        title: 1,
        slug: 1,
        views: { $ifNull: ["$views", 0] },
        publishedAt: 1,
        readingTimeMinutes: { $ifNull: ["$readingTimeMinutes", 1] },
        isIndexable: { $ne: ["$isIndexable", false] },
        isFeatured: { $eq: ["$isFeatured", true] },
        seoTitle: { $ifNull: ["$seo.title", ""] },
        seoDescriptionLength: { $strLenCP: { $ifNull: ["$seo.description", ""] } },
        keywordCount: { $size: { $ifNull: ["$seo.keywords", []] } },
        blockTypes: { $ifNull: ["$content.type", []] },
        categoryNames: "$categoryDocs.name",
        tagNames: "$tagDocs.name",
        // where the post sends readers (cta / service / product links) - target url per block
        links: {
          $map: {
            input: { $filter: { input: { $ifNull: ["$content", []] }, as: "b", cond: { $in: ["$$b.type", CONVERSION_BLOCKS] } } },
            as: "b",
            in: { type: "$$b.type", url: { $ifNull: ["$$b.button.url", ""] } },
          },
        },
      },
    },
  ]);
}

// footer sign-ups made on a blog article: sourceDetail = "/blog/<slug>"
const BLOG_SIGNUP = { source: "footer", sourceDetail: { $regex: "^/blog/" } };

/** [{ path, count }] - subscribers per blog article they signed up on (all time, still subscribed or not). */
export async function blogSignupsByPath() {
  return NewsLetter.aggregate([
    { $match: BLOG_SIGNUP },
    { $group: { _id: "$sourceDetail", count: { $sum: 1 } } },
    { $sort: { count: -1 } },
    { $project: { _id: 0, path: "$_id", count: 1 } },
  ]);
}

/** Number of blog sign-ups in [from, to). */
export async function countBlogSignups(from, to) {
  return NewsLetter.countDocuments({ ...BLOG_SIGNUP, subscribedAt: { $gte: from, $lt: to } });
}

/** [{ source, count }] - every sign-up in the window by where it came from, to put the blog next to the rest. */
export async function signupsBySource(from, to) {
  return NewsLetter.aggregate([
    { $match: { subscribedAt: { $gte: from, $lt: to } } },
    {
      $group: {
        _id: { $cond: [{ $and: [{ $eq: ["$source", "footer"] }, { $regexMatch: { input: { $ifNull: ["$sourceDetail", ""] }, regex: "^/blog/" } }] }, "blog", "$source"] },
        count: { $sum: 1 },
      },
    },
    { $project: { _id: 0, source: "$_id", count: 1 } },
  ]);
}

export default { postStatusCounts, publishedPerMonth, scheduledPerMonth, publishedPostRows, blogSignupsByPath, countBlogSignups, signupsBySource };
