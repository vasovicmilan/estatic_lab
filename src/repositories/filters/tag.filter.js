import { escapeRegex } from "../../utils/regex.util.js";

/**
 * Builds the Mongo filter object for Tag list queries.
 */
export function buildTagFilter({ search = "", domain = null, isActive = null } = {}) {
  const filter = {};

  if (search) {
    filter.name = { $regex: escapeRegex(search), $options: "i" };
  }

  if (domain) filter.domain = domain;
  if (isActive !== null && isActive !== undefined) filter.isActive = isActive;

  return filter;
}
