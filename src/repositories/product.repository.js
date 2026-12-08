import Product from "../models/product.model.js";
import { buildProductFilter } from "./filters/product.filter.js";
import { resolveLimit, resolveSkip, buildPaginationMeta } from "../utils/pagination.util.js";

const DEFAULT_POPULATE = [
  { path: "categories", select: "name slug" },
  { path: "tags", select: "name slug" },
];

function applyPopulate(query, populateFields = []) {
  for (const field of populateFields) {
    query = query.populate(field);
  }
  return query;
}

export async function createProduct(data, { session } = {}) {
  const [product] = await Product.create([data], { session });
  return product;
}

export async function findProductById(id, { populateFields = DEFAULT_POPULATE, session } = {}) {
  let query = Product.findById(id).session(session || null);
  query = applyPopulate(query, populateFields);
  return query.lean();
}

// non-lean, real document - for in-place mutation of variations[].stock inside a
// transaction (see the note above on why this logic isn't in the repository itself)
export async function findProductDocById(id, { session } = {}) {
  return Product.findById(id).session(session || null);
}

/**
 * Atomic stock change for ONE variation: the filter and the $inc happen in a single server-side
 * operation. `delta` < 0 only matches while stock >= |delta|, so two checkouts racing for the last
 * unit can't both succeed (the old read -> subtract in JS -> save() path could, and outside a
 * transaction silently lost updates). Returns the variation's new stock, or null if nothing matched
 * (product/variation gone, or not enough stock for a decrease).
 */
export async function adjustVariationStock(productId, variantId, delta, { session } = {}) {
  const variationMatch = delta < 0 ? { _id: variantId, stock: { $gte: -delta } } : { _id: variantId };
  const updated = await Product.findOneAndUpdate(
    { _id: productId, variations: { $elemMatch: variationMatch } },
    { $inc: { "variations.$.stock": delta } },
    { returnDocument: "after", session, projection: { variations: { $elemMatch: { _id: variantId } } } }
  ).lean();
  const variation = updated?.variations?.[0];
  return variation ? variation.stock : null;
}

export async function findProductBySlug(slug, { populateFields = [], session } = {}) {
  let query = Product.findOne({ slug }).session(session || null);
  query = applyPopulate(query, populateFields);
  return query.lean();
}

export async function findProductBySku(sku, { session } = {}) {
  return Product.findOne({ sku: sku.toLowerCase().trim() }).session(session || null).lean();
}

// bulk fetch by id, e.g. resolving a cart's line items for display/checkout - one
// query instead of N, same reasoning as every other findXByIds in this codebase
export async function findProductsByIds(ids, { populateFields = DEFAULT_POPULATE, session } = {}) {
  let query = Product.find({ _id: { $in: ids } }).session(session || null);
  query = applyPopulate(query, populateFields);
  return query.lean();
}

// id + name of every product, for admin pickers - deliberately not paginated, a picker that stops
// at the page limit silently hides products
export async function findAllForSelect() {
  return Product.find({}, { name: 1 }).sort({ name: 1 }).collation({ locale: "sr_Latn" }).lean();
}

export async function findProducts({
  search = "",
  limit = 20,
  page = 1,
  filters = {},
  populateFields = DEFAULT_POPULATE,
  sort = { createdAt: -1 },
  session,
} = {}) {
  const filter = buildProductFilter({ search, ...filters });
  const resolvedLimit = resolveLimit(limit);
  const skip = resolveSkip(page, resolvedLimit);

  let query = Product.find(filter).sort(sort).skip(skip).limit(resolvedLimit).session(session || null);
  query = applyPopulate(query, populateFields);

  const [data, total] = await Promise.all([
    query.lean(),
    Product.countDocuments(filter).session(session || null),
  ]);

  return { data, ...buildPaginationMeta({ total, page, limit }) };
}

export async function updateProductById(id, updateData, { session } = {}) {
  return Product.findByIdAndUpdate(id, updateData, { returnDocument: "after", runValidators: true, session }).lean();
}

export async function deleteProductById(id, { session } = {}) {
  return Product.findByIdAndDelete(id, { session }).lean();
}

export async function countProducts(filters = {}, { session } = {}) {
  return Product.countDocuments(buildProductFilter(filters)).session(session || null);
}

// Reverse lookup for the admin post-edit form's "Povezano: X proizvoda"
// summary - same reasoning as Service's countServicesReferencingPost.
export async function countProductsReferencingPost(postId, { session } = {}) {
  return Product.countDocuments({ relatedPosts: postId }).session(session || null);
}

// Called when a Category is deleted - Product.categories[] is current taxonomy
// assignment, not a promise to anyone, so it's safe to auto-clean rather than
// block the Category deletion on it.
export async function pullCategoryFromAllProducts(categoryId, { session } = {}) {
  return Product.updateMany({ categories: categoryId }, { $pull: { categories: categoryId } }, { session });
}

// Called when a Tag is deleted - Product.tags[] is current taxonomy assignment,
// always safe to auto-clean.
export async function pullTagFromAllProducts(tagId, { session } = {}) {
  return Product.updateMany({ tags: tagId }, { $pull: { tags: tagId } }, { session });
}

// Called when a Product is deleted - Product.relatedProducts[] is current
// merchandising config on OTHER products, not a promise to anyone, safe to
// auto-clean.
export async function pullFromAllRelatedProducts(productId, { session } = {}) {
  return Product.updateMany(
    { $or: [{ relatedProducts: productId }, { crossSellProducts: productId }] },
    { $pull: { relatedProducts: productId, crossSellProducts: productId } },
    { session }
  );
}

// Called when a Service is deleted - Product.relatedServices[] is current
// merchandising config on this product ("used in this treatment"), not a promise
// to anyone, safe to auto-clean the same way pullFromAllRelatedProducts is.
export async function pullServiceFromAllProducts(serviceId, { session } = {}) {
  return Product.updateMany({ relatedServices: serviceId }, { $pull: { relatedServices: serviceId } }, { session });
}

export async function findActiveSlugsForSitemap() {
  return Product.find({ isActive: true }, { slug: 1, updatedAt: 1 }).lean();
}

export async function countActiveByTag() {
  const rows = await Product.aggregate([
    { $match: { isActive: true } },
    { $unwind: "$tags" },
    { $group: { _id: "$tags", count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((row) => [String(row._id), row.count]));
}

export default {
  countActiveByTag,
  createProduct,
  findProductById,
  findProductDocById,
  adjustVariationStock,
  findProductBySlug,
  findProductBySku,
  findProductsByIds,
  findAllForSelect,
  findProducts,
  updateProductById,
  deleteProductById,
  countProducts,
  countProductsReferencingPost,
  pullCategoryFromAllProducts,
  pullTagFromAllProducts,
  pullFromAllRelatedProducts,
  pullServiceFromAllProducts,
  findActiveSlugsForSitemap,
};