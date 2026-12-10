import { composeVariationLabel, HEX_COLOR } from "../utils/variation.util.js";
import mongoose from "mongoose";
import eventEmitter from "../events/event.emitter.js";
import productRepo from "../repositories/product.repository.js";
import userRepo from "../repositories/user.repository.js";
import temporaryOrderRepo from "../repositories/temporary-order.repository.js";
import couponRepo from "../repositories/coupon.repository.js";
import serviceRepo from "../repositories/service.repository.js";
import categoryService from "./category.service.js";
import { generateSlug, generateUniqueSlug } from "../utils/slug.util.js";
import {
  mapProductsForAdminList,
  mapProductForAdminDetail,
  mapProductForEdit,
  mapProductsForPublic,
  mapProductForPublicDetail,
  mapProductsForSelect,
  mapProductForPublicCard,
} from "../mappers/product.mapper.js";
import { validateEurPair } from "../utils/eur-price.util.js";
import { validationError, notFound, conflict, badRequest } from "../utils/error.util.js";
import { logInfo } from "../utils/logger.util.js";
import { deleteUploadedFile, deleteUploadedFiles } from "../utils/file-cleanup.util.js";
import { createTtlCache } from "../utils/ttl-cache.util.js";

// attachProductCountsToCategories renders on every /prodavnica* page (list,
// category, tag) and, for each category shown, calls
// getCategoryAndDescendantIds - a BFS that does one Mongo round-trip per tree
// depth level (see category.repository.js's findCategoryAndDescendantIds).
// With no caching this was O(categories x tree depth) sequential round-trips
// on EVERY render, which is what turned a single crawler hitting many
// /prodavnica/tag/* URLs concurrently into p95 ~18s / p99 ~20s responses
// (2026-09-15 access logs). Category trees change rarely (an admin editing
// the catalog structure), so a short TTL here trades a few minutes of
// staleness on a display-only sidebar counter for eliminating that repeated
// cost on every page view. Deliberately NOT used by coupon.service.js's
// checkout-time category expansion - that path keeps calling
// categoryService.getCategoryAndDescendantIds directly, uncached, since
// coupon eligibility at checkout shouldn't run on stale category data.
const descendantIdsCache = createTtlCache(3 * 60 * 1000);

// Applied consistently across every read that needs to display related items -
// admin detail/edit AND the public detail page - so relatedProducts/
// relatedServices always come back as real documents (name/slug/image), not bare
// ObjectIds. Same convention as service.service.js's own adminPopulate.
const adminPopulate = [
  { path: "categories", select: "name slug" },
  { path: "tags", select: "name slug" },
  { path: "relatedProducts", select: "name slug image isActive" },
  { path: "crossSellProducts", select: "name slug image isActive" },
  { path: "relatedServices", select: "name slug image isActive" },
  { path: "relatedPosts", select: "title slug coverImage status publishedAt" },
];

function validateVariations(variations = []) {
  const combinations = new Set();
  for (const v of variations) {
    // composed here too: findByIdAndUpdate does not run subdocument hooks
    v.label = composeVariationLabel(v);
    if (v.size || v.color) {
      const key = [v.size, v.color, v.material].map((x) => String(x || "").trim().toLowerCase()).join("|");
      if (combinations.has(key)) badRequest(`Varijanta "${v.label}" je uneta dva puta`);
      combinations.add(key);
    }
    if (v.colorHex && !HEX_COLOR.test(v.colorHex)) badRequest(`Varijanta "${v.label}": nijansa boje mora biti u obliku #rrggbb`);
    if (v.price == null || v.price < 0) badRequest(`Varijanta "${v.label}" mora imati validnu cenu`);
    if (v.stock == null || v.stock < 0) badRequest(`Varijanta "${v.label}" mora imati validno stanje zaliha`);
    const eurError = validateEurPair({ price: v.priceEur, oldPrice: v.compareAtPriceEur }, `Varijanta "${v.label}"`);
    if (eurError) badRequest(eurError);
  }
}

// The admin form has no field for a variation's own image, so a submitted row never carries one.
// Without this, every save would wipe images set by an import or through the API.
// An explicit `image: null` still removes it.
function keepVariationImages(previous = [], next = []) {
  const images = new Map(previous.filter((v) => v.image?.img).map((v) => [String(v._id), v.image]));
  return next.map((v) => (v.image === undefined && v._id && images.has(String(v._id)) ? { ...v, image: images.get(String(v._id)) } : v));
}

function findVariation(product, variantId) {
  return (product.variations || []).find((v) => String(v._id) === String(variantId));
}

// ==================== ADMIN CRUD ====================

export async function listProducts({ search = "", filters = {}, limit = 10, page = 1, sort } = {}) {
  const result = await productRepo.findProducts({ search, limit, page, filters, ...(sort ? { sort } : {}) });
  return { data: mapProductsForAdminList(result.data), total: result.total, page: result.page, limit: result.limit, totalPages: result.totalPages };
}

export async function getProductById(productId) {
  if (!productId) validationError("productId");
  const product = await productRepo.findProductById(productId, { populateFields: adminPopulate });
  if (!product) notFound("Proizvod");
  return mapProductForAdminDetail(product);
}

export async function getProductForEdit(productId) {
  if (!productId) validationError("productId");
  const product = await productRepo.findProductById(productId, { populateFields: adminPopulate });
  if (!product) notFound("Proizvod");
  return mapProductForEdit(product);
}

// ---- Phase 1: bare minimum - just enough to get a row in the DB -------------------
// No description, no image, no categories here on purpose - an admin should be able
// to punch in a name+SKU and move on, filling in the rest across the next two phases
// without the form blocking them on content that isn't ready yet.
export async function createDraftProduct(data) {
  if (!data) validationError("data");
  if (!data.name) validationError("name");
  if (!data.sku) validationError("sku");

  const existingSku = await productRepo.findProductBySku(data.sku);
  if (existingSku) conflict("Proizvod sa ovim SKU već postoji");

  const payload = {
    name: data.name,
    sku: data.sku.toLowerCase().trim(),
    slug: data.slug || null,
    productKind: data.productKind || null,
    isActive: false,
    variations: [],
  };

  if (payload.slug) {
    const existingSlug = await productRepo.findProductBySlug(payload.slug);
    if (existingSlug) conflict("Proizvod sa ovim slug-om već postoji");
  } else {
    payload.slug = await generateUniqueSlug(payload.name, (candidate) => productRepo.findProductBySlug(candidate).then(Boolean));
  }

  const created = await productRepo.createProduct(payload);
  logInfo("Product draft created (phase 1)", { productId: created._id, name: created.name, sku: created.sku });
  return mapProductForEdit(created);
}

// ---- Phase 2: variations + content + media -----------------------------------------
// Everything needed to actually describe and sell the product: variations (the one
// thing that's still required - a product can't be published without at least one),
// categories/tags, descriptions, and all imagery (main image, gallery, video).
export async function addDetailsAndMedia(productId, data) {
  if (!productId) validationError("productId");
  const existing = await productRepo.findProductById(productId);
  if (!existing) notFound("Proizvod");

  const variations = data.variations ? keepVariationImages(existing.variations, data.variations) : existing.variations ?? [];
  validateVariations(variations);

  const nextImage = data.image ?? existing.image ?? null;
  if (existing.image?.img && nextImage?.img && nextImage.img !== existing.image.img) {
    await deleteUploadedFile(existing.image.img);
  }

  const updated = await productRepo.updateProductById(productId, {
    variations,
    productKind: data.productKind ?? existing.productKind ?? null,
    categories: data.categories ?? existing.categories ?? [],
    tags: data.tags ?? existing.tags ?? [],
    shortDescription: data.shortDescription ?? existing.shortDescription ?? "",
    longDescription: data.longDescription ?? existing.longDescription ?? [],
    image: nextImage,
    gallery: data.gallery ?? existing.gallery ?? [],
    videos: data.videos ?? existing.videos ?? [],
  });

  logInfo("Product details and media saved (phase 2)", { productId, variationCount: variations.length });
  return mapProductForEdit(updated);
}

// ---- Phase 3: SEO + remaining optional bits + publish ------------------------------
export async function addSeoAndPublish(productId, data) {
  if (!productId) validationError("productId");
  const existing = await productRepo.findProductById(productId);
  if (!existing) notFound("Proizvod");

  const merged = {
    seoKeywords: data.seoKeywords ?? existing.seoKeywords ?? [],
    brand: data.brand ?? existing.brand ?? "",
    relatedProducts: data.relatedProducts ?? existing.relatedProducts ?? [],
    crossSellProducts: data.crossSellProducts ?? existing.crossSellProducts ?? [],
    relatedServices: data.relatedServices ?? existing.relatedServices ?? [],
    relatedPosts: data.relatedPosts ?? existing.relatedPosts ?? [],
    faq: data.faq ?? existing.faq ?? [],
    badge: data.badge ?? existing.badge ?? "none",
    shippingClass: data.shippingClass ?? existing.shippingClass ?? "standard",
    priceOnRequest: data.priceOnRequest ?? existing.priceOnRequest ?? false,
    madeToOrder: data.madeToOrder ?? existing.madeToOrder ?? false,
    isActive: data.isActive ?? true,
  };

  if (merged.isActive) {
    if (!existing.image) badRequest("Objavljen proizvod mora imati sliku - vratite se na korak 2.");
    if (!existing.variations?.length) badRequest("Objavljen proizvod mora imati bar jednu varijantu za prodaju - vratite se na korak 2.");
  }

  const updated = await productRepo.updateProductById(productId, merged);
  logInfo("Product SEO saved" + (merged.isActive ? " and published (phase 3)" : " as draft (phase 3)"), { productId });
  return mapProductForAdminDetail(updated);
}

// kept for the standalone post-creation SEO edit form (separate from phase 3 above,
// which only runs once during initial creation)
export async function updateProductSeo(productId, seoKeywords) {
  if (!productId) validationError("productId");
  const updated = await productRepo.updateProductById(productId, { seoKeywords: seoKeywords || [] });
  if (!updated) notFound("Proizvod");
  return getProductById(updated._id);
}

export async function createProduct(data) {
  if (!data) validationError("data");
  if (!data.name) validationError("name");
  if (!data.sku) validationError("sku");
  if (data.variations?.length) validateVariations(data.variations);

  const existingSku = await productRepo.findProductBySku(data.sku);
  if (existingSku) conflict("Proizvod sa ovim SKU već postoji");

  const slug = await generateUniqueSlug(data.slug || data.name, (candidate) =>
    productRepo.findProductBySlug(candidate).then(Boolean)
  );

  const created = await productRepo.createProduct({ ...data, sku: data.sku.toLowerCase().trim(), slug });
  logInfo("Product created", { productId: created._id, sku: created.sku });
  return getProductById(created._id);
}

export async function updateProductById(productId, data) {
  if (!productId) validationError("productId");
  const existing = await productRepo.findProductById(productId);
  if (!existing) notFound("Proizvod");

  if (data.variations?.length) {
    data = { ...data, variations: keepVariationImages(existing.variations, data.variations) };
    validateVariations(data.variations);
  }

  if (data.sku && data.sku.toLowerCase().trim() !== existing.sku) {
    const conflicting = await productRepo.findProductBySku(data.sku);
    if (conflicting) conflict("Proizvod sa ovim SKU već postoji");
  }

  let slug = existing.slug;
  if (data.name && generateSlug(data.name) !== existing.slug && !data.slug) {
    slug = await generateUniqueSlug(data.name, async (candidate) => {
      if (candidate === existing.slug) return false;
      return Boolean(await productRepo.findProductBySlug(candidate));
    });
  } else if (data.slug) {
    slug = generateSlug(data.slug);
  }

  // clean up files that this update actually replaces/removes - not files that were
  // never touched by this request (data.image/data.gallery undefined means "leave
  // as-is", not "clear it")
  if (data.image !== undefined && existing.image?.img && data.image?.img !== existing.image.img) {
    await deleteUploadedFile(existing.image.img);
  }
  if (data.gallery !== undefined) {
    const nextUrls = new Set((data.gallery || []).map((g) => g.img));
    const removed = (existing.gallery || []).filter((g) => g.img && !nextUrls.has(g.img)).map((g) => g.img);
    await deleteUploadedFiles(removed);
  }

  const updated = await productRepo.updateProductById(productId, {
    ...data,
    ...(data.sku ? { sku: data.sku.toLowerCase().trim() } : {}),
    slug,
  });
  logInfo("Product updated", { productId, updatedFields: Object.keys(data) });
  return getProductById(updated._id);
}

export async function deleteProductById(productId) {
  if (!productId) validationError("productId");
  const existing = await productRepo.findProductById(productId);
  if (!existing) notFound("Proizvod");

  // Tier 1 - active commitments with no snapshot to fall back on. Order.items[]
  // (and a past/expired TemporaryOrder) already snapshot title/price/image at
  // purchase time - same reasoning as Appointment.variant - so real order history
  // is safe to leave alone regardless of what happens to the live Product. But
  // User.cart[] holds only {product, variant, quantity} (see cart-item.schema.js's
  // own comment: the cart is meant to always reflect current price/stock, so it
  // deliberately snapshots nothing), and a still-valid TemporaryOrder represents
  // an in-progress checkout that will call decreaseVariationStock against the live
  // Product on completion - both would break outright, not just look stale.
  const [cartCount, activeTempOrderCount] = await Promise.all([
    userRepo.countUsersWithProductInCart(productId),
    temporaryOrderRepo.countActiveTemporaryOrdersReferencingProduct(productId),
  ]);

  if (cartCount > 0) {
    badRequest("Proizvod se nalazi u korpi jednog ili više korisnika - ne može biti obrisan");
  }
  if (activeTempOrderCount > 0) {
    badRequest("Proizvod je deo porudžbine koja je u toku - ne može biti obrisan dok se ne završi ili istekne");
  }

  // Tier 2 - current configuration, not a promise to anyone. Coupon.
  // applicableProducts[], other products' relatedProducts[], and any service's
  // relatedProducts[] are safe to auto-clean rather than block on.
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      await couponRepo.pullProductFromAllCoupons(productId, { session });
      await productRepo.pullFromAllRelatedProducts(productId, { session });
      await serviceRepo.pullProductFromAllServices(productId, { session });
      await productRepo.deleteProductById(productId, { session });
    });
  } finally {
    await session.endSession();
  }

  // no reason to keep orphaned files around once the product record itself is gone -
  // filesystem cleanup happens after the DB transaction commits, same as everywhere
  // else in this file that touches uploaded files
  await deleteUploadedFile(existing.image?.img);
  await deleteUploadedFiles((existing.gallery || []).map((g) => g.img));

  logInfo("Product deleted", { productId });
  return { success: true };
}

// ==================== PUBLIC CATALOG ====================

export async function listPublicProducts({ search = "", filters = {}, limit = 12, page = 1 } = {}) {
  const result = await productRepo.findProducts({ search, limit, page, filters: { ...filters, isActive: true } });
  return { data: mapProductsForPublic(result.data), total: result.total, page: result.page, limit: result.limit, totalPages: result.totalPages };
}

// Total active products, used for the "Svi proizvodi" filter tab count.
export async function countAllActiveProducts() {
  return productRepo.countProducts({ isActive: true });
}

// Raw category-id lookup for a specific set of products - e.g.
// coupon.service.js's resolveProductCouponEligibility, checking whether any
// product actually IN a cart/order falls under a coupon's excluded category.
// Deliberately unpopulated (populateFields: []) - the caller only ever needs
// the category ObjectIds themselves to compare against an excluded-id set,
// not their names/slugs, so skipping the populate avoids the extra join.
export async function findProductsForCouponCheck(productIds) {
  if (!productIds?.length) return [];
  const products = await productRepo.findProductsByIds(productIds, { populateFields: [] });
  return products.map((p) => ({ id: p._id.toString(), categoryIds: (p.categories || []).map((c) => c.toString()) }));
}

// How many active products actually fall under a given set of category ids -
// e.g. coupon.service.js's getCouponById, showing an admin reviewing a
// coupon's excludedCategories just how much of the catalog a category
// exclusion actually reaches once its subcategories are expanded (see
// category.service.js's getCategoryAndDescendantIds) - a broad parent
// category can silently exclude far more than its name alone suggests.
export async function countProductsInCategories(categoryIds) {
  if (!categoryIds?.length) return 0;
  return productRepo.countProducts({ category: categoryIds, isActive: true });
}

// Decorates each public category with how many active products it currently
// has, so the /prodavnica filter tabs can show real counts, same as /usluge.
export async function attachProductCountsToCategories(categories = []) {
  const counts = await Promise.all(
    categories.map(async (cat) => {
      const cacheKey = `${cat.id}:product`;
      let ids = descendantIdsCache.get(cacheKey);
      if (!ids) {
        ids = await categoryService.getCategoryAndDescendantIds(cat.id, "product");
        descendantIdsCache.set(cacheKey, ids);
      }
      return productRepo.countProducts({ category: ids, isActive: true });
    })
  );
  return categories.map((cat, index) => ({ ...cat, count: counts[index] }));
}

// Same convention as categoryService.getCategoriesForSelect/resourceService.
// getResourcesForSelect - a lean {id, naziv} list for populating a <select>/
// multiselect. Used by product.controller.js (relatedProducts field) and
// service.controller.js (relatedProducts field on the service form).
export async function getProductsForSelect(excludeId = null) {
  const data = await productRepo.findAllForSelect();
  const products = excludeId ? data.filter((p) => p._id.toString() !== excludeId.toString()) : data;
  return mapProductsForSelect(products);
}

export async function getPublicProductBySlug(slug) {
  if (!slug) validationError("slug");
  const product = await productRepo.findProductBySlug(slug, { populateFields: adminPopulate });
  if (!product || !product.isActive) notFound("Proizvod");
  return mapProductForPublicDetail(product);
}

// ==================== RECOMMENDATIONS ====================
const RECOMMENDATION_LIMIT = 4;

const toIds = (list = []) => list.map((p) => String(p?._id || p));

// active products for a hand-picked id list, in the admin's order
async function activeCards(ids, { exclude = new Set(), inStockOnly = false, limit = RECOMMENDATION_LIMIT } = {}) {
  const wanted = [...new Set(ids)].filter((id) => !exclude.has(id));
  if (!wanted.length) return [];
  const found = await productRepo.findProductsByIds(wanted);
  const byId = new Map(found.map((p) => [String(p._id), p]));
  const cards = wanted.map((id) => byId.get(id)).filter((p) => p?.isActive).map((p) => mapProductForPublicCard(p));
  return cards.filter((card) => !inStockOnly || card.naStanju).slice(0, limit);
}

/**
 * Product page blocks. `crossSell` is the hand-picked "Uz ovo ide" list. `similar` is the hand-picked
 * list, or - when that is empty - the newest in-stock products from the same categories.
 */
export async function getProductRecommendations(productId) {
  const product = await productRepo.findProductById(productId, { populateFields: [] });
  if (!product) return { crossSell: [], similar: [] };
  const self = new Set([String(product._id)]);

  const crossSell = await activeCards(toIds(product.crossSellProducts), { exclude: self });
  const shown = new Set([...self, ...crossSell.map((c) => c.id)]);
  let similar = await activeCards(toIds(product.relatedProducts), { exclude: shown });

  if (!product.relatedProducts?.length && product.categories?.length) {
    const { data } = await productRepo.findProducts({
      filters: { category: product.categories, isActive: true, inStock: true },
      limit: RECOMMENDATION_LIMIT + shown.size,
    });
    similar = data.filter((p) => !shown.has(String(p._id))).slice(0, RECOMMENDATION_LIMIT).map((p) => mapProductForPublicCard(p));
  }

  return { crossSell, similar };
}

/** "Uz ovo ide" for a set of products already in a cart: only in-stock ones, never what is in it. */
export async function getCrossSellForProducts(productIds = []) {
  const inCart = new Set(productIds.map(String));
  if (!inCart.size) return [];
  const products = await productRepo.findProductsByIds([...inCart], { populateFields: [] });
  return activeCards(products.flatMap((p) => toIds(p.crossSellProducts)), { exclude: inCart, inStockOnly: true });
}

// ==================== STOCK ====================
// Checkout-facing reads and internal use by order/temporary-order services.

// raw (unmapped) - order/temporary-order services need the actual current
// price/stock/title to build order line items, not the display-formatted shape
export async function getVariationRaw(productId, variantId) {
  if (!productId) validationError("productId");
  if (!variantId) validationError("variantId");
  const product = await productRepo.findProductById(productId, { populateFields: [] });
  if (!product || !product.isActive) notFound("Proizvod");
  const variation = findVariation(product, variantId);
  if (!variation || !variation.isActive) notFound("Varijanta proizvoda");
  return { product, variation };
}

// Reserves stock for a checkout - called INSIDE temporary-order.service.js's
// creation transaction, same reasoning packagePurchaseService.reserveSession is
// called inside bookAppointment's transaction: a reservation and the record that
// depends on it must always succeed or fail together.
export async function decreaseVariationStock(productId, variantId, quantity, { session } = {}) {
  const product = await productRepo.findProductDocById(productId, { session });
  if (!product) notFound("Proizvod");

  const variation = product.variations.id(variantId);
  if (!variation) badRequest("Varijanta proizvoda ne postoji");
  if (variation.stock < quantity) {
    badRequest(`Nema dovoljno zaliha za "${product.name} - ${variation.label}" (dostupno: ${variation.stock})`);
  }

  // the checks above only produce friendly errors; the write itself is one conditional atomic update
  const newStock = await productRepo.adjustVariationStock(productId, variantId, -quantity, { session });
  if (newStock === null) {
    badRequest(`Nema dovoljno zaliha za "${product.name} - ${variation.label}" (neko je upravo kupio poslednje komade)`);
  }
  variation.stock = newStock;
  logInfo("Product variation stock decreased", { productId, variantId, quantity, remaining: variation.stock });

  if (variation.stock <= 0) {
    eventEmitter.emit("product:out_of_stock", {
      productId: product._id.toString(),
      productName: product.name,
      sku: product.sku,
      variantId: variation._id.toString(),
      variantLabel: variation.label,
    });
  } else if (variation.stock <= (variation.lowStockThreshold ?? 5)) {
    eventEmitter.emit("product:low_stock", {
      productId: product._id.toString(),
      productName: product.name,
      sku: product.sku,
      variantId: variation._id.toString(),
      variantLabel: variation.label,
      stock: variation.stock,
    });
  }

  return product;
}

// Gives reserved stock back - called when a checkout is cancelled/expires before
// ever being confirmed, or when a confirmed order is later cancelled/returned.
export async function restoreVariationStock(productId, variantId, quantity, { session } = {}) {
  const product = await productRepo.findProductDocById(productId, { session });
  if (!product) return null; // product may have been deleted since - nothing to restore onto

  const variation = product.variations.id(variantId);
  if (!variation) return product; // variation may have been removed since - nothing to release

  const newStock = await productRepo.adjustVariationStock(productId, variantId, quantity, { session });
  if (newStock !== null) variation.stock = newStock;
  logInfo("Product variation stock restored", { productId, variantId, quantity, remaining: variation.stock });
  return product;
}

export async function listSlugsForSitemap() {
  return productRepo.findActiveSlugsForSitemap();
}

export async function countProductsReferencingPost(postId) {
  if (!postId) return 0;
  return productRepo.countProductsReferencingPost(postId);
}

export default {
  getProductRecommendations,
  getCrossSellForProducts,
  listProducts,
  getProductById,
  getProductForEdit,
  createProduct,
  createDraftProduct,
  addDetailsAndMedia,
  addSeoAndPublish,
  updateProductSeo,
  updateProductById,
  deleteProductById,
  listPublicProducts,
  getPublicProductBySlug,
  getProductsForSelect,
  countProductsReferencingPost,
  countAllActiveProducts,
  attachProductCountsToCategories,
  findProductsForCouponCheck,
  countProductsInCategories,
  getVariationRaw,
  decreaseVariationStock,
  restoreVariationStock,
  listSlugsForSitemap,
};