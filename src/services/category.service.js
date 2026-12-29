import mongoose from "mongoose";
import categoryRepo from "../repositories/category.repository.js";
import productRepo from "../repositories/product.repository.js";
import serviceRepo from "../repositories/service.repository.js";
import packageRepo from "../repositories/package.repository.js";
import postRepo from "../repositories/post.repository.js";
import couponRepo from "../repositories/coupon.repository.js";
import { ENABLED_CATEGORY_DOMAINS } from "../utils/category-domains.util.js";
import {
  mapCategoriesForAdminList,
  mapCategoryForAdminDetail,
  mapCategoryForEdit,
  mapCategoriesForPublic,
  mapCategoriesForSelectWithHierarchy,
} from "../mappers/category.mapper.js";
import { generateUniqueSlug } from "../utils/slug.util.js";
import { validationError, notFound, conflict, badRequest } from "../utils/error.util.js";
import { logInfo } from "../utils/logger.util.js";

function ensureValidDomain(domain) {
  if (!ENABLED_CATEGORY_DOMAINS.includes(domain)) badRequest(`Domen mora biti jedan od: ${ENABLED_CATEGORY_DOMAINS.join(", ")}`);
}

export async function listCategories({ search = "", domain, parent, isActive, limit = 10, page = 1, sort = undefined } = {}) {
  const result = await categoryRepo.findCategories({ search, limit, page, filters: { domain, parent, isActive }, populateParent: true, ...(sort ? { sort } : {}) });
  return { data: mapCategoriesForAdminList(result.data), total: result.total, page: result.page, limit: result.limit, totalPages: result.totalPages };
}

export async function getCategoryById(categoryId) {
  if (!categoryId) validationError("categoryId");
  const category = await categoryRepo.findCategoryById(categoryId);
  if (!category) notFound("Kategorija");
  return mapCategoryForAdminDetail(category);
}

export async function getCategoryForEdit(categoryId) {
  if (!categoryId) validationError("categoryId");
  const category = await categoryRepo.findCategoryById(categoryId);
  if (!category) notFound("Kategorija");
  return mapCategoryForEdit(category);
}

export async function getCategoryBySlugAndDomain(slug, domain) {
  if (!slug) validationError("slug");
  ensureValidDomain(domain);
  const category = await categoryRepo.findCategoryBySlug(slug, domain);
  if (!category || category.meta?.isActive !== true) notFound("Kategorija");
  return category;
}

// Kategorije za sitemap: samo aktivne i one koje se indeksiraju. Kategorija sa isIndexable=false
// dobija <meta robots="noindex">, pa je u sitemap-u samo šum koji Search Console prijavljuje kao
// "Submitted URL marked noindex". Slug-ovi se vraćaju sirovi (bez mapiranja).
export async function getSitemapCategories(domain) {
  ensureValidDomain(domain);
  const categories = await categoryRepo.findAllCategoriesByDomain(domain, { onlyActive: true });
  return categories.filter((category) => category.isIndexable !== false);
}

// unpaginated, active-only - nav menus, filter dropdowns
export async function getPublicCategories(domain) {
  ensureValidDomain(domain);
  const categories = await categoryRepo.findAllCategoriesByDomain(domain, { onlyActive: true });
  return mapCategoriesForPublic(categories);
}

// Used wherever "products in category X" needs to include products tagged with
// any of X's descendant categories, not just X itself directly - a parent like
// "Aparati i oprema" has 0 products assigned to it directly (everything lives
// on its 14 child categories), so a naive direct-match filter/count would
// always show 0 despite dozens of matching products underneath.
export async function getCategoryAndDescendantIds(categoryId, domain) {
  ensureValidDomain(domain);
  return categoryRepo.findCategoryAndDescendantIds(categoryId, domain);
}

// onlyActive: nudi samo aktivne kategorije. keepIds: neaktivne koje su vec dodeljene stavci koja se menja
// ostaju u listi, da ih cuvanje forme ne bi tiho skinulo. Aktivna kategorija ciji je roditelj neaktivan
// postaje korenska stavka u listi, da ne nestane iz hijerarhije.
export async function getCategoriesForSelect(domain, { onlyActive = false, keepIds = [] } = {}) {
  ensureValidDomain(domain);
  const all = await categoryRepo.findAllCategoriesByDomain(domain, { onlyActive: false });
  if (!onlyActive) return mapCategoriesForSelectWithHierarchy(all);

  const keep = new Set((keepIds || []).map(String));
  const shown = all.filter((c) => c.meta?.isActive === true || keep.has(c._id.toString()));
  const shownIds = new Set(shown.map((c) => c._id.toString()));
  const rehomed = shown.map((c) => {
    const parentId = c.parent ? (c.parent._id || c.parent).toString() : null;
    return parentId && !shownIds.has(parentId) ? { ...c, parent: null } : c;
  });
  return mapCategoriesForSelectWithHierarchy(rehomed);
}

// bulk name lookup by id - e.g. coupon.service.js building a specific "this
// category isn't covered" checkout message, or the partner catalog describing
// which category a coupon excludes. Minimal shape on purpose (id + naziv),
// not the full admin-detail mapping - callers here just need a label.
export async function getCategoriesByIds(ids) {
  if (!ids?.length) return [];
  const categories = await categoryRepo.findCategoriesByIds(ids);
  return categories.map((c) => ({ id: c._id.toString(), naziv: c.name, slug: c.slug }));
}

// a parent from another domain would hide the category from every list and menu of its own domain
async function assertParentInDomain(parentId, domain) {
  if (!parentId) return;
  const parent = await categoryRepo.findCategoryById(parentId);
  if (!parent) badRequest("Roditeljska kategorija ne postoji");
  if (parent.domain !== domain) badRequest("Roditeljska kategorija mora biti iz istog domena");
}

export async function createCategory(data) {
  if (!data) validationError("data");
  if (!data.name) validationError("name");
  ensureValidDomain(data.domain);
  await assertParentInDomain(data.parent, data.domain);

  if (data.slug) {
    // caller typed a slug on purpose - tell them loudly if it's taken, don't silently change it
    const existing = await categoryRepo.findCategoryBySlug(data.slug, data.domain);
    if (existing) conflict("Kategorija sa istim slug-om i domenom već postoji");
  } else {
    // no slug given - derive one from the name and resolve any collision automatically
    data.slug = await generateUniqueSlug(data.name, (candidate) => categoryRepo.findCategoryBySlug(candidate, data.domain));
  }

  const created = await categoryRepo.createCategory(data);
  logInfo("Category created", { categoryId: created._id, name: created.name, domain: created.domain, slug: created.slug });
  return getCategoryById(created._id);
}

export async function updateCategoryById(categoryId, data) {
  if (!categoryId) validationError("categoryId");
  const existing = await categoryRepo.findCategoryById(categoryId);
  if (!existing) notFound("Kategorija");
  if (data.parent !== undefined || data.domain) {
    await assertParentInDomain(data.parent !== undefined ? data.parent : existing.parent, data.domain || existing.domain);
  }

  if (data.slug && data.slug !== existing.slug) {
    const conflicting = await categoryRepo.findCategoryBySlug(data.slug, data.domain || existing.domain);
    if (conflicting) conflict("Kategorija sa istim slug-om i domenom već postoji");
  }

  const updated = await categoryRepo.updateCategoryById(categoryId, data);
  logInfo("Category updated", { categoryId, updatedFields: Object.keys(data) });
  return getCategoryById(updated._id);
}

export async function deleteCategoryById(categoryId) {
  if (!categoryId) validationError("categoryId");
  const existing = await categoryRepo.findCategoryById(categoryId);
  if (!existing) notFound("Kategorija");

  // Subcategories are a structural/navigation concern (where do they go?), not
  // something safe to auto-resolve - this stays a hard block.
  const children = await categoryRepo.findCategories({ filters: { parent: categoryId }, limit: 1 });
  if (children.total > 0) badRequest("Kategorija ima podkategorije - premestite ih ili obrišite prvo");

  // Category on Product.categories[]/Service.categories[]/Package.categories[]/
  // Post.categories[] is just current taxonomy assignment, not a promise to anyone
  // (unlike, say, a customer's purchased package) - so rather than blocking the
  // delete, pull the category out of every place it's assigned, atomically with
  // the delete itself. Coupon.productDiscount.excludedCategories is the same kind
  // of "current configuration" reference, not a promise - see coupon.model.js's
  // own comment on that field.
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      await productRepo.pullCategoryFromAllProducts(categoryId, { session });
      await serviceRepo.pullCategoryFromAllServices(categoryId, { session });
      await packageRepo.pullCategoryFromAllPackages(categoryId, { session });
      await postRepo.pullCategoryFromAllPosts(categoryId, { session });
      await couponRepo.pullCategoryFromAllCoupons(categoryId, { session });
      await categoryRepo.deleteCategoryById(categoryId, { session });
    });
  } finally {
    await session.endSession();
  }

  logInfo("Category deleted", { categoryId });
  return { success: true };
}

export default {
  listCategories,
  getCategoryById,
  getCategoryForEdit,
  getCategoryBySlugAndDomain,
  getPublicCategories,
  getSitemapCategories,
  getCategoryAndDescendantIds,
  getCategoriesForSelect,
  getCategoriesByIds,
  createCategory,
  updateCategoryById,
  deleteCategoryById,
};