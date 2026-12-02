import Category from "../models/category.model.js";
import { buildCategoryFilter } from "./filters/category.filter.js";
import { resolveLimit, resolveSkip, buildPaginationMeta } from "../utils/pagination.util.js";

export async function createCategory(data, { session } = {}) {
  const [category] = await Category.create([data], { session });
  return category;
}

export async function findCategoryById(id, { session } = {}) {
  return Category.findById(id).session(session || null).lean();
}

// slug is only unique per-domain (see category.model.js compound index), so domain is required here
export async function findCategoryBySlug(slug, domain, { session } = {}) {
  return Category.findOne({ slug, domain }).session(session || null).lean();
}

// bulk fetch by id, e.g. resolving names for the categories a coupon excludes
// (see coupon.service.js's resolveProductCouponEligibility) - one query instead
// of N, same reasoning as product.repository.js's findProductsByIds.
export async function findCategoriesByIds(ids, { session } = {}) {
  if (!ids?.length) return [];
  return Category.find({ _id: { $in: ids } }).select("name slug domain").session(session || null).lean();
}

// Returns [categoryId, ...allDescendantIds] as strings - BFS over the parent
// pointer, not just direct children, so a 3+ level hierarchy (e.g.
// hl-skin-nega-koze -> hl-skin-nega-lica) still resolves correctly from the
// top-level category. Category counts are small (dozens, not thousands), so
// doing this as a handful of small queries instead of one aggregation is fine.
export async function findCategoryAndDescendantIds(categoryId, domain, { session } = {}) {
  const ids = [categoryId.toString()];
  const visited = new Set(ids);
  let frontier = [categoryId];
  while (frontier.length) {
    const children = await Category.find({ parent: { $in: frontier }, domain })
      .select("_id")
      .session(session || null)
      .lean();
    // guards against an accidental parent cycle (e.g. admin sets A's parent to
    // one of A's own descendants via the dropdown, nothing else currently
    // stops that) turning this into an infinite loop - only follow ids we
    // haven't already counted.
    const newIds = children.map((c) => c._id).filter((id) => !visited.has(id.toString()));
    if (!newIds.length) break;
    newIds.forEach((id) => visited.add(id.toString()));
    frontier = newIds;
    ids.push(...newIds.map((id) => id.toString()));
  }
  return ids;
}

export async function findCategories({
  search = "",
  limit = 20,
  page = 1,
  filters = {},
  sort = { "meta.priority": -1, name: 1, _id: -1 },
  // admin list shows the parent's NAME; without populate the column printed the raw ObjectId
  populateParent = false,
  session,
} = {}) {
  const filter = buildCategoryFilter({ search, ...filters });
  const resolvedLimit = resolveLimit(limit);
  const skip = resolveSkip(page, resolvedLimit);

  const [data, total] = await Promise.all([
    (populateParent ? Category.find(filter).populate({ path: "parent", select: "name slug" }) : Category.find(filter))
      .sort(sort)
      .skip(skip)
      .limit(resolvedLimit)
      .session(session || null)
      .lean(),
    Category.countDocuments(filter).session(session || null),
  ]);

  return { data, ...buildPaginationMeta({ total, page, limit }) };
}

// unpaginated - used to build a full category tree (dropdowns, nav menus) for one domain
export async function findAllCategoriesByDomain(domain, { onlyActive = true, session } = {}) {
  const filter = { domain };
  if (onlyActive) filter["meta.isActive"] = true;
  return Category.find(filter).sort({ "meta.priority": -1, name: 1, _id: -1 }).session(session || null).lean();
}

export async function updateCategoryById(id, updateData, { session } = {}) {
  return Category.findByIdAndUpdate(id, updateData, { returnDocument: "after", runValidators: true, session }).lean();
}

export async function deleteCategoryById(id, { session } = {}) {
  return Category.findByIdAndDelete(id, { session }).lean();
}

export async function countCategories(filters = {}, { session } = {}) {
  return Category.countDocuments(buildCategoryFilter(filters)).session(session || null);
}

export default {
  createCategory,
  findCategoryById,
  findCategoryBySlug,
  findCategoriesByIds,
  findCategoryAndDescendantIds,
  findCategories,
  findAllCategoriesByDomain,
  updateCategoryById,
  deleteCategoryById,
  countCategories,
}