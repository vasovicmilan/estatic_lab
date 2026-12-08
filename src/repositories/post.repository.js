import Post from "../models/post.model.js";
import { buildPostFilter } from "./filters/post.filter.js";
import { resolveLimit, resolveSkip, buildPaginationMeta } from "../utils/pagination.util.js";

// keyed lookup for findPosts's sortBy param - POST_SORT_OPTIONS.publishedAt is the
// default when sortBy is missing or unrecognized.
const POST_SORT_OPTIONS = {
  publishedAt: { publishedAt: -1, createdAt: -1, _id: -1 },
  scheduledFor: { scheduledFor: 1, _id: -1 },
  createdAt: { createdAt: -1, _id: -1 },
  views: { views: -1, _id: -1 },
  // pinned/featured posts first (lowest featuredOrder first among those), then
  // falls back to newest-published-first - used as the public blog listing's
  // default so admin-curated posts surface without needing publishedAt bumped.
  featured: { isFeatured: -1, featuredOrder: 1, publishedAt: -1, _id: -1 },
};

export async function createPost(data, { session } = {}) {
  const [post] = await Post.create([data], { session });
  return post;
}

export async function findPostById(id, { populateFields = [], session } = {}) {
  let query = Post.findById(id).session(session || null);
  for (const field of populateFields) query = query.populate(field);
  return query.lean();
}

export async function findPostBySlug(slug, { populateFields = [], session } = {}) {
  let query = Post.findOne({ slug }).session(session || null);
  for (const field of populateFields) query = query.populate(field);
  return query.lean();
}

export async function findPosts({
  search = "",
  limit = 20,
  page = 1,
  filters = {},
  sortBy,
  // Explicit column sort (admin DataTable) - same shape/precedence as
  // product.repository.js's findProducts `sort` option. Takes priority over
  // the `sortBy` preset system above (used by the public blog listing), which
  // stays untouched for that caller.
  sort: explicitSort,
  populateFields = [
    { path: "categories", select: "name slug" },
    { path: "tags", select: "name slug" },
    { path: "author", select: "firstName lastName avatar" },
  ],
  session,
} = {}) {
  const filter = buildPostFilter({ search, ...filters });
  const resolvedLimit = resolveLimit(limit);
  const skip = resolveSkip(page, resolvedLimit);
  const sort = explicitSort || POST_SORT_OPTIONS[sortBy] || POST_SORT_OPTIONS.publishedAt;

  // Mongo's ascending sort puts null/missing scheduledFor FIRST, so without this,
  // every draft/published post (scheduledFor: null) would bury the actually-scheduled
  // posts at the bottom of "sort by scheduling date" - the opposite of useful. Sorting
  // by this column only makes sense for posts that have a schedule, so we scope the
  // filter to those when this sort is explicitly requested.
  if (sortBy === "scheduledFor" && filter.scheduledFor === undefined) {
    filter.scheduledFor = { $ne: null };
  }

  let query = Post.find(filter)
    .sort(sort)
    .skip(skip)
    .limit(resolvedLimit)
    .session(session || null);
  for (const field of populateFields) query = query.populate(field);

  const [data, total] = await Promise.all([
    query.lean(),
    Post.countDocuments(filter).session(session || null),
  ]);

  return { data, ...buildPaginationMeta({ total, page, limit }) };
}

// atomic view counter increment - deliberately not part of a findById + save round trip
export async function incrementPostViews(id, { session } = {}) {
  return Post.findByIdAndUpdate(id, { $inc: { views: 1 } }, { returnDocument: "after", session }).lean();
}

// Used by jobs/post-jobs.js's cron sweep. Deliberately NOT .lean() and NOT a bulk
// updateMany - returns real Mongoose documents so the caller can set status and call
// .save() on each one, which runs the pre("save") hook in post.model.js that sets
// publishedAt. A bulk update would skip that hook and duplicate its logic here.
export async function findDueScheduledPosts({ session } = {}) {
  return Post.find({ status: "scheduled", scheduledFor: { $lte: new Date() } }).session(session || null);
}

export async function updatePostById(id, updateData, { session } = {}) {
  return Post.findByIdAndUpdate(id, updateData, { returnDocument: "after", runValidators: true, session }).lean();
}

export async function deletePostById(id, { session } = {}) {
  return Post.findByIdAndDelete(id, { session }).lean();
}

export async function countPosts(filters = {}, { session } = {}) {
  return Post.countDocuments(buildPostFilter(filters)).session(session || null);
}

// Called when a Category is deleted - Post.categories[] is current taxonomy
// assignment, always safe to auto-clean. (Missed in the original Category-deletion
// fix, which only covered Product/Service/Package - Post uses the same "post"
// category domain and was left out.)
export async function pullCategoryFromAllPosts(categoryId, { session } = {}) {
  return Post.updateMany({ categories: categoryId }, { $pull: { categories: categoryId } }, { session });
}

// Called when a Tag is deleted - Post.tags[] is current taxonomy assignment,
// always safe to auto-clean.
export async function pullTagFromAllPosts(tagId, { session } = {}) {
  return Post.updateMany({ tags: tagId }, { $pull: { tags: tagId } }, { session });
}

// Lean slug+updatedAt projection for sitemap.service.js - same publishedOnly rule
// as buildPostFilter's publishedOnly branch (status=published + already past its
// publishedAt), duplicated here rather than routed through buildPostFilter since
// that also accepts search/category/tag filters this call never needs.
export async function findActiveSlugsForSitemap() {
  return Post.find({ status: "published", publishedAt: { $lte: new Date() } }, { slug: 1, updatedAt: 1 }).lean();
}

/** Counts per status, total views of published posts and published posts missing a meta description. */
export async function getPostStats({ session } = {}) {
  const [byStatus, views, missingSeo] = await Promise.all([
    Post.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]).session(session || null),
    Post.aggregate([{ $match: { status: "published" } }, { $group: { _id: null, views: { $sum: "$views" } } }]).session(session || null),
    Post.countDocuments({
      status: "published",
      $or: [{ "seo.description": { $exists: false } }, { "seo.description": "" }, { "seo.description": null }],
    }).session(session || null),
  ]);
  const counts = Object.fromEntries(byStatus.map((r) => [r._id, r.n]));
  return {
    draft: counts.draft || 0,
    scheduled: counts.scheduled || 0,
    published: counts.published || 0,
    archived: counts.archived || 0,
    totalViews: views[0]?.views || 0,
    missingSeo,
  };
}

export async function countActiveByTag() {
  const rows = await Post.aggregate([
    { $match: { status: "published", publishedAt: { $lte: new Date() } } },
    { $unwind: "$tags" },
    { $group: { _id: "$tags", count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((row) => [String(row._id), row.count]));
}

export default {
  countActiveByTag,
  getPostStats,
  createPost,
  findPostById,
  findPostBySlug,
  findPosts,
  incrementPostViews,
  findDueScheduledPosts,
  updatePostById,
  deletePostById,
  countPosts,
  pullCategoryFromAllPosts,
  pullTagFromAllPosts,
  findActiveSlugsForSitemap,
}