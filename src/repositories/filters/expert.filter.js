import { escapeRegex } from "../../utils/regex.util.js";

/**
 * Builds the Mongo filter object for Expert list queries.
 */
export function buildExpertFilter({ search = "", isActive = null, service = null } = {}) {
  const filter = {};

  if (search) {
    filter.$or = [
      { firstName: { $regex: escapeRegex(search), $options: "i" } },
      { lastName: { $regex: escapeRegex(search), $options: "i" } },
      { title: { $regex: escapeRegex(search), $options: "i" } },
    ];
  }

  if (isActive !== null && isActive !== undefined) filter.isActive = isActive;
  if (service) filter.services = service;

  return filter;
}
