import mongoose from "mongoose";
import serviceRepo from "../repositories/service.repository.js";
import appointmentRepo from "../repositories/appointment.repository.js";
import packagePurchaseRepo from "../repositories/package-purchase.repository.js";
import packageRepo from "../repositories/package.repository.js";
import employeeRepo from "../repositories/employee.repository.js";
import couponRepo from "../repositories/coupon.repository.js";
import productRepo from "../repositories/product.repository.js";
import {
  mapServicesForAdminList,
  mapServiceForAdminDetail,
  mapServiceForEdit,
  mapServicesForPublic,
  mapServiceForPublicDetail,
  mapServicesForSelect,
} from "../mappers/service.mapper.js";
import categoryService from "./category.service.js";
import { generateSlug, generateUniqueSlug } from "../utils/slug.util.js";
import { validationError, notFound, conflict, badRequest } from "../utils/error.util.js";
import { validateEurPair } from "../utils/eur-price.util.js";
import { logInfo } from "../utils/logger.util.js";
import { createTtlCache } from "../utils/ttl-cache.util.js";

// Same TTL-cache reasoning as product.service.js's attachProductCountsToCategories
// - see the comment there. A separate cache instance (not shared with product's)
// since the same category id can theoretically exist in both domains with
// different descendant trees.
const descendantIdsCache = createTtlCache(3 * 60 * 1000);

const adminPopulate = [
  { path: "categories", select: "name slug" },
  { path: "tags", select: "name slug" },
  { path: "resources", select: "name capacity isActive" },
  { path: "relatedProducts", select: "name slug image" },
  { path: "relatedPosts", select: "title slug coverImage" },
];

function validatePackages(packages = []) {
  if (!packages.length) badRequest("Usluga mora imati bar jednu varijantu (paket) za zakazivanje");
  for (const p of packages) {
    if (!p.name) badRequest("Svaka varijanta mora imati naziv");
    if (!p.duration || p.duration < 5) badRequest(`Varijanta "${p.name}" mora imati trajanje od bar 5 minuta`);
    if (p.totalPrice == null || p.totalPrice < 0) badRequest(`Varijanta "${p.name}" mora imati validnu cenu`);
    const eurError = validateEurPair({ price: p.totalPriceEur, oldPrice: p.basePriceEur }, `Varijanta "${p.name}"`);
    if (eurError) badRequest(eurError);
  }
}

/**
 * Each Service.packages[] entry (see service-package.schema.js) needs its own slug.
 * Collisions here only matter *within this one service's own list* (two variants of the
 * SAME service can't share a slug, but a slug can repeat across different services fine)
 * - so uniqueness is checked against sibling entries in the same array, not the database.
 */
function assignPackageSlugs(packages = []) {
  const usedSlugs = new Set();

  return packages.map((p) => {
    if (p.slug) {
      usedSlugs.add(p.slug);
      return p;
    }

    const base = generateSlug(p.name);
    let candidate = base;
    let suffix = 2;
    while (usedSlugs.has(candidate)) {
      candidate = `${base}-${suffix}`;
      suffix += 1;
    }
    usedSlugs.add(candidate);
    return { ...p, slug: candidate };
  });
}

// Reused by both the schema-level publish guard's callers (phase 3) - same rules,
// thrown as our own badRequest() here so the controller gets a normal 400 instead of
// a raw Mongoose ValidationError when the check fails before we even hit the DB.
function assertPublishable(service) {
  if (!service.image?.img) badRequest("Usluga mora imati sliku pre objavljivanja");
  validatePackages(service.packages || []);
}

export async function listServices({ search = "", filters = {}, limit = 10, page = 1, sort = undefined } = {}) {
  const result = await serviceRepo.findServices({ search, limit, page, filters, populateFields: adminPopulate, ...(sort ? { sort } : {}) });
  return { data: mapServicesForAdminList(result.data), total: result.total, page: result.page, limit: result.limit, totalPages: result.totalPages };
}

export async function getServiceById(serviceId) {
  if (!serviceId) validationError("serviceId");
  const service = await serviceRepo.findServiceById(serviceId, { populateFields: adminPopulate });
  if (!service) notFound("Usluga");
  return mapServiceForAdminDetail(service);
}

/**
 * Raw (unmapped) service for package.service.js's internal validation use only -
 * needs the raw `packages` array with `_id` fields to check a variant actually
 * belongs to the service, which the mapped shape (packages -> varijante, renamed
 * fields) doesn't expose in the right form. Returns null rather than throwing,
 * unlike getServiceById, since the caller has its own not-found message.
 */
export async function getServiceByIdRaw(serviceId) {
  if (!serviceId) return null;
  return serviceRepo.findServiceById(serviceId);
}

export async function getServiceForEdit(serviceId) {
  if (!serviceId) validationError("serviceId");
  const service = await serviceRepo.findServiceById(serviceId, { populateFields: adminPopulate });
  if (!service) notFound("Usluga");
  return mapServiceForEdit(service);
}

// Same convention as categoryService.getCategoriesForSelect/resourceService.
// getResourcesForSelect - a lean {id, naziv} list for populating a <select>/
// multiselect. Used by product.controller.js's relatedServices field.
export async function getServicesForSelect() {
  const { data } = await serviceRepo.findServices({ limit: 100, populateFields: [] });
  return mapServicesForSelect(data);
}

export async function getServiceBySlug(slug) {
  if (!slug) validationError("slug");
  const service = await serviceRepo.findServiceBySlug(slug, { populateFields: adminPopulate });
  if (!service || !service.isActive) notFound("Usluga");
  return mapServiceForPublicDetail(service);
}

export async function findActiveServices({ limit = 12, page = 1, filters = {} } = {}) {
  const result = await serviceRepo.findServices({
    limit,
    page,
    filters: { ...filters, isActive: true },
    populateFields: adminPopulate,
  });
  return { data: mapServicesForPublic(result.data), total: result.total, page: result.page, limit: result.limit, totalPages: result.totalPages };
}

export async function findHighlightedServices({ limit = 6 } = {}) {
  const result = await serviceRepo.findServices({ limit, filters: { isActive: true, highlight: true }, populateFields: adminPopulate });
  return mapServicesForPublic(result.data);
}

export async function findServicesByCategorySlug(categorySlug, { limit = 12, page = 1 } = {}) {
  const category = await categoryService.getCategoryBySlugAndDomain(categorySlug, "service");
  return findActiveServices({ limit, page, filters: { category: category._id } });
}

// Total active services, used for the "Sve usluge" filter tab count.
export async function countAllActiveServices() {
  return serviceRepo.countServices({ isActive: true });
}

// Decorates each public category with how many active services it currently
// has, so the /usluge filter tabs can show real counts (e.g. "ESMA 5") instead
// of just labels.
export async function attachServiceCountsToCategories(categories = []) {
  const counts = await Promise.all(
    categories.map(async (cat) => {
      const cacheKey = `${cat.id}:service`;
      let ids = descendantIdsCache.get(cacheKey);
      if (!ids) {
        ids = await categoryService.getCategoryAndDescendantIds(cat.id, "service");
        descendantIdsCache.set(cacheKey, ids);
      }
      return serviceRepo.countServices({ category: ids, isActive: true });
    })
  );
  return categories.map((cat, index) => ({ ...cat, count: counts[index] }));
}

// ---- Phase 1: core info + image -------------------------------------------------
export async function createDraftService(data) {
  if (!data) validationError("data");
  if (!data.name) validationError("name");

  const payload = { ...data, isActive: false, packages: [] };

  if (payload.slug) {
    const existing = await serviceRepo.findServiceBySlug(payload.slug);
    if (existing) conflict("Usluga sa ovim slug-om već postoji");
  } else {
    payload.slug = await generateUniqueSlug(payload.name, (candidate) => serviceRepo.findServiceBySlug(candidate));
  }

  const created = await serviceRepo.createService(payload);
  logInfo("Service draft created (phase 1)", { serviceId: created._id, name: created.name, slug: created.slug });
  return mapServiceForEdit(created);
}

// ---- Phase 2: packages/variants -------------------------------------------------
export async function addPackagesToService(serviceId, packages) {
  if (!serviceId) validationError("serviceId");
  const existing = await serviceRepo.findServiceById(serviceId);
  if (!existing) notFound("Usluga");

  validatePackages(packages || []);
  const withSlugs = assignPackageSlugs(packages);

  const updated = await serviceRepo.updateServiceById(serviceId, { packages: withSlugs });
  logInfo("Service packages saved (phase 2)", { serviceId, packageCount: withSlugs.length });
  return mapServiceForEdit(updated);
}

// ---- Phase 3: optional extras + publish -----------------------------------------
export async function addExtrasAndPublish(serviceId, data) {
  if (!serviceId) validationError("serviceId");
  const existing = await serviceRepo.findServiceById(serviceId);
  if (!existing) notFound("Usluga");

  const merged = {
    features: data.features ?? existing.features ?? [],
    comparisonColumns: data.comparisonColumns ?? existing.comparisonColumns ?? [],
    comparisonTable: data.comparisonTable ?? existing.comparisonTable ?? [],
    relatedProducts: data.relatedProducts ?? existing.relatedProducts ?? [],
    faq: data.faq ?? existing.faq ?? [],
    highlight: data.highlight ?? existing.highlight ?? false,
    isActive: data.isActive ?? true,
  };

  if (merged.isActive) assertPublishable({ ...existing, ...merged });

  const updated = await serviceRepo.updateServiceById(serviceId, merged);
  logInfo("Service extras saved" + (merged.isActive ? " and published (phase 3)" : " as draft (phase 3)"), { serviceId });
  return mapServiceForAdminDetail(updated);
}

export async function updateServiceById(serviceId, data) {
  if (!serviceId) validationError("serviceId");
  const existing = await serviceRepo.findServiceById(serviceId);
  if (!existing) notFound("Usluga");

  // The address follows the name only when the name really changes: saving the form for any
  // other reason must not move the page or collide with another service of the same name.
  if (data.name && data.name !== existing.name && !data.slug) {
    data.slug = await generateUniqueSlug(data.name, async (candidate) => candidate !== existing.slug && Boolean(await serviceRepo.findServiceBySlug(candidate)));
  } else if (data.slug) {
    data.slug = generateSlug(data.slug);
  }

  if (data.slug && data.slug !== existing.slug) {
    const conflicting = await serviceRepo.findServiceBySlug(data.slug);
    if (conflicting) conflict("Usluga sa ovim slug-om već postoji");
  }
  if (data.packages) {
    data.packages = assignPackageSlugs(data.packages);
    validatePackages(data.packages);
  }

  const updated = await serviceRepo.updateServiceById(serviceId, data);
  logInfo("Service updated", { serviceId, updatedFields: Object.keys(data) });
  return getServiceById(updated._id);
}

// seoMeta ({ seoTitle, seoDescription }) je opcioni; polje koje nije prosleđeno (undefined) ostaje kakvo jeste,
// a prazan string briše prilagođeni naslov/opis i vraća automatski.
export async function updateServiceSeo(serviceId, seoKeywords, seoMeta = {}) {
  if (!serviceId) validationError("serviceId");
  const data = { seoKeywords: seoKeywords || [] };
  if (seoMeta.seoTitle !== undefined) data.seoTitle = String(seoMeta.seoTitle).trim();
  if (seoMeta.seoDescription !== undefined) data.seoDescription = String(seoMeta.seoDescription).trim();
  const updated = await serviceRepo.updateServiceById(serviceId, data);
  if (!updated) notFound("Usluga");
  return getServiceById(updated._id);
}

export async function deleteServiceById(serviceId) {
  if (!serviceId) validationError("serviceId");
  const existing = await serviceRepo.findServiceById(serviceId);
  if (!existing) notFound("Usluga");

  // Tier 1 - active commitments. These have to block outright; there's no automatic
  // fix. Appointment.variant snapshots name/duration/price, so a *terminal*
  // (completed/cancelled/rejected/no_show) appointment survives this service's
  // deletion just fine - only "still needs the live service" statuses count.
  const activeAppointments = await appointmentRepo.countAppointments({
    serviceId,
    statusIn: ["pending", "confirmed"],
  });
  if (activeAppointments > 0) {
    badRequest("Usluga ima termine na čekanju ili potvrđene termine - ne može biti obrisana");
  }

  // A customer holding unused sessions for this exact service (inside an active
  // package purchase) is also a live commitment - PackagePurchase.items[] is its own
  // independent snapshot, so even editing the Package afterward wouldn't fix this.
  const outstandingPurchases = await packagePurchaseRepo.countActivePurchasesWithOutstandingSessionsForService(serviceId);
  if (outstandingPurchases > 0) {
    badRequest(
      "Korisnici imaju aktivne kupljene pakete sa neiskorišćenim seansama za ovu uslugu - ne može biti obrisana dok se seanse ne iskoriste ili paket ne otkaže"
    );
  }

  // Tier 2 - structural composition. Package.items[].service is part of the
  // package's own definition, tied to its totalPrice - that's a pricing decision
  // only a human should make, so this blocks with a directive rather than
  // auto-adjusting the price for them.
  const packagesUsingService = await packageRepo.findPackages({
    filters: { service: serviceId },
    limit: 5,
    populateFields: [],
  });
  if (packagesUsingService.total > 0) {
    const names = packagesUsingService.data.map((p) => p.name).join(", ");
    badRequest(`Usluga se koristi u paketu (${names}) - prvo je uklonite iz paketa i ažurirajte cenu paketa`);
  }

  // Tier 3 - current configuration, not a promise to anyone. Employee.services[],
  // Coupon.applicableServices[], and any product's relatedServices[] just mean
  // "currently assigned/targeted" - safe to clean up automatically, atomically
  // with the delete itself. Service.resources is the same tier (just current
  // config), but there's nothing to pull - the whole Service document is going
  // away with it.
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      await employeeRepo.pullServiceFromAllEmployees(serviceId, { session });
      await couponRepo.pullServiceFromAllCoupons(serviceId, { session });
      await productRepo.pullServiceFromAllProducts(serviceId, { session });
      await serviceRepo.deleteServiceById(serviceId, { session });
    });
  } finally {
    await session.endSession();
  }

  logInfo("Service deleted", { serviceId });
  return { success: true };
}

export async function getActiveVariant(serviceId, servicePackageId) {
  if (!serviceId) validationError("serviceId");
  if (!servicePackageId) validationError("servicePackageId");

  const result = await serviceRepo.findServicePackageVariant(serviceId, servicePackageId);
  if (!result) notFound("Varijanta usluge");
  if (!result.service.name) notFound("Usluga");
  if (result.variant.isActive === false) badRequest("Ova varijanta trenutno nije dostupna za zakazivanje");

  return result;
}

export async function listSlugsForSitemap() {
  return serviceRepo.findActiveSlugsForSitemap();
}

// Mirrors product.service.js's countProductsReferencingPost - both are called
// together from post.controller.js when deleting a blog post, to warn the
// admin how many catalog items still reference it before the post is removed.
export async function countServicesReferencingPost(postId) {
  if (!postId) return 0;
  return serviceRepo.countServicesReferencingPost(postId);
}

export default {
  listServices,
  getServiceById,
  getServiceByIdRaw,
  getServiceForEdit,
  getServiceBySlug,
  getServicesForSelect,
  findActiveServices,
  findHighlightedServices,
  findServicesByCategorySlug,
  countAllActiveServices,
  attachServiceCountsToCategories,
  createDraftService,
  addPackagesToService,
  addExtrasAndPublish,
  updateServiceById,
  updateServiceSeo,
  deleteServiceById,
  getActiveVariant,
  listSlugsForSitemap,
  countServicesReferencingPost,
};