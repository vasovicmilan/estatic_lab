import { escapeRegex } from "../../utils/regex.util.js";

/**
 * Builds the Mongo filter object for (combo) Package list queries.
 */
export function buildPackageFilter({ search = "", category = null, tag = null, service = null, isActive = null } = {}) {
  const filter = {};

  if (search) {
    filter.$or = [
      { name: { $regex: escapeRegex(search), $options: "i" } },
      { shortDescription: { $regex: escapeRegex(search), $options: "i" } },
    ];
  }

  if (category) filter.categories = Array.isArray(category) ? { $in: category } : category;
  if (tag) filter.tags = tag;
  if (service) filter["items.service"] = service;
  if (isActive !== null && isActive !== undefined) filter.isActive = isActive;

  return filter;
}
