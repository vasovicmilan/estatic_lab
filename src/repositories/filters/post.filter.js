import { escapeRegex } from "../../utils/regex.util.js";

/**
 * Builds the Mongo filter object for Post list queries.
 */
export function buildPostFilter({
  search = "",
  status = null,
  category = null,
  tag = null,
  author = null,
  publishedOnly = false,
} = {}) {
  const filter = {};

  if (search) {
    filter.$or = [
      { title: { $regex: escapeRegex(search), $options: "i" } },
      { excerpt: { $regex: escapeRegex(search), $options: "i" } },
      { slug: { $regex: escapeRegex(search), $options: "i" } },
    ];
  }

  if (category) filter.categories = category;
  if (tag) filter.tags = tag;
  if (author) filter.author = author;

  if (publishedOnly) {
    filter.status = "published";
    filter.publishedAt = { $lte: new Date() };
  } else if (status) {
    filter.status = status;
  }

  return filter;
}