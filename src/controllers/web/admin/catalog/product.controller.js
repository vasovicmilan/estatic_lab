import * as productService from "../../../../services/product.service.js";
import { resolveAdminLimit } from "../../../../utils/pagination.util.js";
import * as categoryService from "../../../../services/category.service.js";
import * as tagService from "../../../../services/tag.service.js";
import * as serviceService from "../../../../services/service.service.js";
import * as postService from "../../../../services/post.service.js";
import {
  prepareProductListData,
  prepareProductDetailsData,
  prepareProductCreateStep1Data,
  prepareProductFormData,
  prepareProductDetailsMediaStepData,
  prepareProductSeoPublishStepData,
  prepareProductSeoFormData,
} from "../../../../presenters/admin/catalog/product.presenter.js";
import { SORT_MAP } from "../../../../presenters/admin/catalog/product.presenter.js";
import { resolveAdminSort } from "../../../../utils/admin-list.util.js";
import { prepareMediaFormData } from "../../../../presenters/admin/media-form.presenter.js";
import { buildGalleryPayload, buildVideosPayload } from "../../../../utils/media-form.util.js";
import { PRODUCT_KIND_VALUES } from "../../../../utils/variation.util.js";
import { logError, logWarn, logInfo } from "../../../../utils/logger.util.js";
import auditLogService from "../../../../services/audit-log.service.js";
import { flashAndRedirect } from "../../../../utils/flash.util.js";
import { parseSeoKeywords } from "../../../../utils/seo-keywords.util.js";
import { normalizeError } from "../../../../utils/error.util.js";
import { parseCheckbox } from "../../../../utils/form-bool.util.js";
import { toIdArray } from "../../../../utils/form-array.util.js";

// complex nested arrays (variations, faq, relatedProducts) are submitted as JSON
// from the dynamic form-builder widgets rather than flat form fields
function parseJsonField(value, fallback = []) {
  if (Array.isArray(value) || (value && typeof value === "object")) return value;
  if (!value) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function parseProductKind(value, fallback = null) {
  return PRODUCT_KIND_VALUES.includes(value) ? value : fallback;
}

async function loadFormOptions() {
  const [categories, tags] = await Promise.all([
    categoryService.getCategoriesForSelect("product"),
    tagService.getTagsForSelect("product"),
  ]);
  return { categoryOptions: categories, tagOptions: tags };
}

// Used only by the single-shot edit form (editProductForm/updateProduct), which
// also exposes relatedProducts/relatedServices - unlike loadFormOptions above,
// which phase 2's create flow uses and doesn't need those two extra queries for.
async function loadFullFormOptions(productId) {
  const [categories, tags, products, services, posts] = await Promise.all([
    categoryService.getCategoriesForSelect("product"),
    tagService.getTagsForSelect("product"),
    productService.getProductsForSelect(productId),
    serviceService.getServicesForSelect(),
    postService.getPostsForSelect(),
  ]);
  return { categoryOptions: categories, tagOptions: tags, productOptions: products, serviceOptions: services, postOptions: posts };
}

function buildPhase2Payload(req, existing = {}) {
  const image = req.uploadedFiles?.productImage
    ? { img: req.uploadedFiles.productImage.img, imgDesc: (req.body.imageDesc || "").trim() }
    : existing.image || null;

  return {
    productKind: parseProductKind(req.body.productKind, existing.productKind ?? null),
    categories: toIdArray(req.body.categories),
    tags: toIdArray(req.body.tags),
    shortDescription: req.body.shortDescription || "",
    longDescription: parseJsonField(req.body.longDescription, []),
    // same _id-stripping as updateProduct's data.variations below - every row
    // here is a brand-new variation (this payload only ever runs during the
    // creation wizard), so the hidden _id field the repeater now submits is
    // always blank - strip it so Mongoose mints a real one instead of trying
    // to cast an empty string to ObjectId.
    variations: parseJsonField(req.body.variations, []).map((v) => {
      const cleaned = { ...v, isActive: parseCheckbox(v.isActive, true), isBest: parseCheckbox(v.isBest, false) };
      if (!cleaned._id) {
        const { _id, ...rest } = cleaned;
        return rest;
      }
      return cleaned;
    }),
    image,
    // Gallery and video are deliberately NOT handled here - this step's
    // generic file input can't do a real multi-select (see _form.ejs), so it
    // only ever accepted one image at a time despite claiming to support more.
    // The dedicated "Galerija i video" page (admin/_media-form.ejs, reachable
    // from the product detail page right after creation) already does this
    // correctly - per-image alt text, proper multi-file input, remove
    // checkboxes - so there's no reason to maintain a second, worse version
    // of the same feature here. Preserve whatever's already there either way.
    gallery: existing.gallery || [],
    videos: existing.videos || [],
  };
}

function buildPhase3Payload(req) {
  const seoKeywords = parseSeoKeywords(req.body);

  return {
    seoKeywords,
    brand: typeof req.body.brand === "string" ? req.body.brand.trim() : undefined,
    relatedProducts: toIdArray(req.body.relatedProducts),
    crossSellProducts: toIdArray(req.body.crossSellProducts),
    relatedServices: toIdArray(req.body.relatedServices),
    relatedPosts: toIdArray(req.body.relatedPosts),
    faq: parseJsonField(req.body.faq),
    badge: ["none", "featured", "sale"].includes(req.body.badge) ? req.body.badge : "none",
    shippingClass: ["standard", "freight"].includes(req.body.shippingClass) ? req.body.shippingClass : "standard",
    priceOnRequest: parseCheckbox(req.body.priceOnRequest),
    madeToOrder: parseCheckbox(req.body.madeToOrder),
    isActive: parseCheckbox(req.body.isActive),
  };
}

// kept for the existing single-shot edit route (PUT /:productId)
function buildProductPayload(req, existing = {}) {
  const data = { ...req.body };

  data.image = req.uploadedFiles?.productImage
    ? { img: req.uploadedFiles.productImage.img, imgDesc: (req.body.imageDesc || "").trim() }
    : existing.image || null;

  data.categories = toIdArray(req.body.categories);
  data.tags = toIdArray(req.body.tags);
  data.relatedProducts = toIdArray(req.body.relatedProducts);
  data.crossSellProducts = toIdArray(req.body.crossSellProducts);
  data.productKind = parseProductKind(req.body.productKind, existing.productKind ?? null);
  data.relatedServices = toIdArray(req.body.relatedServices);
  data.relatedPosts = toIdArray(req.body.relatedPosts);
  data.longDescription = parseJsonField(req.body.longDescription, existing.longDescription || []);
  // BUG FIX: same _id-preservation issue as service.controller.js's update()
  // had for "Varijante usluge" - the "Varijante" repeater's hidden _id field
  // (see admin-repeater.js) round-trips an EXISTING variation's _id so
  // Mongoose reuses it instead of minting a new one on every save. Without
  // this, every edit to a product silently regenerated every one of its
  // variation _ids, which orders/carts that had already snapshotted the old
  // variation _id (see Order/OrderItem's own comment on why they snapshot
  // rather than reference) don't depend on going forward, but anything that
  // DOES hold a live reference to a specific variation would be silently
  // orphaned by an unrelated product edit. A brand-new row has no _id yet -
  // the hidden field submits "" for those, which would make Mongoose try to
  // cast an empty string to ObjectId and throw; strip _id entirely when it's
  // blank so Mongoose mints a fresh one for genuinely new variations, same as
  // it always did.
  data.variations = parseJsonField(req.body.variations, existing.variations || []).map((v) => {
    const cleaned = { ...v, isActive: parseCheckbox(v.isActive, true), isBest: parseCheckbox(v.isBest, false) };
    if (!cleaned._id) {
      const { _id, ...rest } = cleaned;
      return rest;
    }
    return cleaned;
  });
  data.faq = parseJsonField(req.body.faq, existing.faq || []);
  data.badge = ["none", "featured", "sale"].includes(req.body.badge) ? req.body.badge : existing.badge || "none";
  data.shippingClass = ["standard", "freight"].includes(req.body.shippingClass) ? req.body.shippingClass : existing.shippingClass || "standard";
  data.priceOnRequest = parseCheckbox(req.body.priceOnRequest, existing.priceOnRequest ?? false);
  data.madeToOrder = parseCheckbox(req.body.madeToOrder, existing.madeToOrder ?? false);
  data.isActive = parseCheckbox(req.body.isActive, existing.isActive ?? false);

  return data;
}

export async function listProducts(req, res, next) {
  try {
    const { search, isActive, inStock, page = 1, limit } = req.query;

    const result = await productService.listProducts({
      search: search || "",
      filters: {
        isActive: isActive === "true" ? true : isActive === "false" ? false : undefined,
        inStock: inStock === "true" ? true : inStock === "false" ? false : undefined,
      },
      page: parseInt(page, 10) || 1,
      limit: resolveAdminLimit(limit),
      sort: resolveAdminSort(req.query, SORT_MAP),
    });

    const viewData = prepareProductListData(result, req.query);

    return res.render("admin/_list", {
      pageTitle: search ? `Pretraga: ${search}` : "Proizvodi",
      pageDescription: "Pregled svih proizvoda",
      data: viewData,
    });
  } catch (error) {
    logError("[listProducts] Greška pri učitavanju liste proizvoda", error, { ...req.query, userId: req.session?.user?.id });
    next(error);
  }
}

export async function productDetails(req, res, next) {
  try {
    const { productId } = req.params;
    const product = await productService.getProductById(productId);
    const viewData = prepareProductDetailsData(product);

    return res.render("admin/_details", {
      pageTitle: `Proizvod - ${product.naziv}`,
      pageDescription: product.kratakOpis || product.naziv,
      data: viewData,
    });
  } catch (error) {
    logError("[productDetails] Greška pri učitavanju detalja proizvoda", error, { productId: req.params.productId, userId: req.session?.user?.id });
    next(error);
  }
}

// ---------------------------------------------------------------------------
// Phase 1: bare minimum - just enough to get a row in the DB
// ---------------------------------------------------------------------------
export async function newProductForm(req, res, next) {
  try {
    const formData = prepareProductCreateStep1Data();
    return res.render("admin/_form", {
      pageTitle: "Novi proizvod",
      pageDescription: "Kreiraj novi proizvod - korak 1 od 3",
      data: { ...formData, errors: {}, csrfToken: res.locals.csrfToken },
    });
  } catch (error) {
    logError("[newProductForm] Greška pri prikazu forme za novi proizvod", error, { userId: req.session?.user?.id });
    next(error);
  }
}

export async function createProductDraft(req, res, next) {
  try {
    if (req.validationErrors) {
      logWarn("[createProductDraft] Validacione greške u fazi 1", { validationErrors: req.validationErrors, userId: req.session?.user?.id });
      const formData = prepareProductCreateStep1Data();
      return res.status(400).render("admin/_form", {
        pageTitle: "Novi proizvod",
        pageDescription: "Kreiraj novi proizvod - korak 1 od 3",
        data: { ...formData, errors: req.validationErrors, formData: req.body, csrfToken: res.locals.csrfToken },
      });
    }

    const product = await productService.createDraftProduct({ name: req.body.name, sku: req.body.sku, slug: req.body.slug, productKind: parseProductKind(req.body.productKind) });
    logInfo(`[createProductDraft] Nacrt proizvoda kreiran: "${product.name}"`, { productId: product.id, adminId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "PRODUCT_DRAFT_CREATED",
      entity: { type: "Product", id: product.id },
      changes: { naziv: { old: null, new: product.name } },
      req,
      success: true,
    });

    return flashAndRedirect(req, res, "success", "Proizvod kreiran - dodajte detalje, varijante i medije", `/admin/proizvodi/${product.id}/dodavanje/detalji`);
  } catch (error) {
    logError("[createProductDraft] Greška u fazi 1 kreiranja proizvoda", error, { body: req.body, userId: req.session?.user?.id });

    const { statusCode, message } = normalizeError(error);
    if (statusCode === 400 || statusCode === 409) {
      const formData = prepareProductCreateStep1Data();
      return res.status(statusCode).render("admin/_form", {
        pageTitle: "Novi proizvod",
        pageDescription: "Kreiraj novi proizvod - korak 1 od 3",
        data: { ...formData, errors: { general: message }, formData: req.body, csrfToken: res.locals.csrfToken },
      });
    }
    next(error);
  }
}

// ---------------------------------------------------------------------------
// Phase 2: variations + content + media
// ---------------------------------------------------------------------------
export async function newProductDetailsMediaForm(req, res, next) {
  try {
    const { productId } = req.params;
    const product = await productService.getProductForEdit(productId);
    const options = await loadFormOptions();
    const formData = prepareProductDetailsMediaStepData(product, options);
    return res.render("admin/_form", {
      pageTitle: `${product.name} - detalji i medija`,
      pageDescription: "Varijante, sadržaj i slike - korak 2 od 3",
      data: { ...formData, errors: {}, csrfToken: res.locals.csrfToken },
    });
  } catch (error) {
    logError("[newProductDetailsMediaForm] Greška pri prikazu forme za detalje", error, { productId: req.params.productId, userId: req.session?.user?.id });
    next(error);
  }
}

export async function addProductDetailsMedia(req, res, next) {
  try {
    const { productId } = req.params;

    if (req.validationErrors) {
      logWarn(`[addProductDetailsMedia] Validacione greške u fazi 2 za productId=${productId}`, { validationErrors: req.validationErrors, userId: req.session?.user?.id });
      const product = await productService.getProductForEdit(productId);
      const options = await loadFormOptions();
      const formData = prepareProductDetailsMediaStepData(product, options);
      return res.status(400).render("admin/_form", {
        pageTitle: `${product.name} - detalji i medija`,
        pageDescription: "Varijante, sadržaj i slike - korak 2 od 3",
        data: { ...formData, errors: req.validationErrors, formData: req.body, csrfToken: res.locals.csrfToken },
      });
    }

    const existing = await productService.getProductForEdit(productId);
    const data = buildPhase2Payload(req, existing);
    const product = await productService.addDetailsAndMedia(productId, data);
    logInfo(`[addProductDetailsMedia] Detalji i medija sačuvani za proizvod #${productId}`, { productId, adminId: req.session?.user?.id });
    // Just counts, not the images/videos/variations themselves - see this task's
    // header comment on keeping media-step `changes` lightweight.
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "PRODUCT_DETAILS_MEDIA_UPDATED",
      entity: { type: "Product", id: productId },
      changes: {
        variationCount: { old: null, new: (data.variations || []).length },
        hasImage: { old: null, new: !!data.image },
      },
      req,
      success: true,
    });

    return flashAndRedirect(req, res, "success", "Detalji sačuvani - podesite SEO i objavite proizvod", `/admin/proizvodi/${product.id}/dodavanje/seo`);
  } catch (error) {
    logError("[addProductDetailsMedia] Greška u fazi 2 kreiranja proizvoda", error, { productId: req.params.productId, body: req.body, userId: req.session?.user?.id });

    const { statusCode, message } = normalizeError(error);
    if (statusCode === 400 || statusCode === 404) {
      const product = await productService.getProductForEdit(req.params.productId).catch(() => null);
      if (product) {
        const options = await loadFormOptions();
        const formData = prepareProductDetailsMediaStepData(product, options);
        return res.status(statusCode).render("admin/_form", {
          pageTitle: `${product.name} - detalji i medija`,
          pageDescription: "Varijante, sadržaj i slike - korak 2 od 3",
          data: { ...formData, errors: { general: message }, formData: req.body, csrfToken: res.locals.csrfToken },
        });
      }
    }
    next(error);
  }
}

// ---------------------------------------------------------------------------
// Phase 3: SEO + remaining optional bits + publish
// ---------------------------------------------------------------------------
export async function newProductSeoPublishForm(req, res, next) {
  try {
    const { productId } = req.params;
    const product = await productService.getProductForEdit(productId);
    const productOptions = await productService.getProductsForSelect(productId);
    const serviceOptions = await serviceService.getServicesForSelect();
      const postOptions = await postService.getPostsForSelect();
    const formData = prepareProductSeoPublishStepData(product, { productOptions, serviceOptions, postOptions });
    return res.render("admin/_form", {
      pageTitle: `${product.name} - SEO i objava`,
      pageDescription: "SEO, dodatni detalji i objava - korak 3 od 3",
      data: { ...formData, errors: {}, csrfToken: res.locals.csrfToken },
    });
  } catch (error) {
    logError("[newProductSeoPublishForm] Greška pri prikazu forme za SEO i objavu", error, { productId: req.params.productId, userId: req.session?.user?.id });
    next(error);
  }
}

export async function publishProductStep(req, res, next) {
  try {
    const { productId } = req.params;

    if (req.validationErrors) {
      logWarn(`[publishProductStep] Validacione greške u fazi 3 za productId=${productId}`, { validationErrors: req.validationErrors, userId: req.session?.user?.id });
      const product = await productService.getProductForEdit(productId);
      const productOptions = await productService.getProductsForSelect(productId);
      const serviceOptions = await serviceService.getServicesForSelect();
      const postOptions = await postService.getPostsForSelect();
      const formData = prepareProductSeoPublishStepData(product, { productOptions, serviceOptions, postOptions });
      return res.status(400).render("admin/_form", {
        pageTitle: `${product.name} - SEO i objava`,
        pageDescription: "SEO, dodatni detalji i objava - korak 3 od 3",
        data: { ...formData, errors: req.validationErrors, formData: req.body, csrfToken: res.locals.csrfToken },
      });
    }

    const data = buildPhase3Payload(req);
    const product = await productService.addSeoAndPublish(productId, data);
    const message = data.isActive === false ? "Sačuvano kao nacrt" : "Proizvod je uspešno objavljen";
    logInfo(`[publishProductStep] Proizvod #${productId} ${data.isActive === false ? "sačuvan kao nacrt" : "objavljen"}`, { productId, adminId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: data.isActive === false ? "PRODUCT_SAVED_AS_DRAFT" : "PRODUCT_PUBLISHED",
      entity: { type: "Product", id: productId },
      req,
      success: true,
    });

    return flashAndRedirect(req, res, "success", message, `/admin/proizvodi/detalji/${product.id}`);
  } catch (error) {
    logError("[publishProductStep] Greška u fazi 3 kreiranja proizvoda", error, { productId: req.params.productId, body: req.body, userId: req.session?.user?.id });

    const { statusCode, message } = normalizeError(error);
    if (statusCode === 400 || statusCode === 404) {
      const product = await productService.getProductForEdit(req.params.productId).catch(() => null);
      if (product) {
        const productOptions = await productService.getProductsForSelect(req.params.productId);
        const serviceOptions = await serviceService.getServicesForSelect();
      const postOptions = await postService.getPostsForSelect();
        const formData = prepareProductSeoPublishStepData(product, { productOptions, serviceOptions, postOptions });
        return res.status(statusCode).render("admin/_form", {
          pageTitle: `${product.name} - SEO i objava`,
          pageDescription: "SEO, dodatni detalji i objava - korak 3 od 3",
          data: { ...formData, errors: { general: message }, formData: req.body, csrfToken: res.locals.csrfToken },
        });
      }
    }
    next(error);
  }
}

export async function editProductForm(req, res, next) {
  try {
    const { productId } = req.params;
    const product = await productService.getProductForEdit(productId);
    const options = await loadFullFormOptions(productId);
    const formData = prepareProductFormData(product, options);

    return res.render("admin/_form", {
      pageTitle: `Izmena - ${product.name}`,
      pageDescription: product.shortDescription || product.name,
      data: { ...formData, errors: {}, csrfToken: res.locals.csrfToken },
    });
  } catch (error) {
    logError("[editProductForm] Greška pri učitavanju forme za izmenu proizvoda", error, { productId: req.params.productId, userId: req.session?.user?.id });
    next(error);
  }
}

export async function updateProduct(req, res, next) {
  try {
    const { productId } = req.params;

    if (req.validationErrors) {
      logWarn(`[updateProduct] Validacione greške za productId=${productId}`, { validationErrors: req.validationErrors, userId: req.session?.user?.id });
      const product = await productService.getProductForEdit(productId);
      const options = await loadFullFormOptions(productId);
      const formData = prepareProductFormData(product, options);
      return res.status(400).render("admin/_form", {
        pageTitle: `Izmena - ${product.name}`,
        pageDescription: product.shortDescription || product.name,
        data: { ...formData, errors: req.validationErrors, formData: req.body, csrfToken: res.locals.csrfToken },
      });
    }

    const existing = await productService.getProductForEdit(productId);
    const data = buildProductPayload(req, existing);
    const updated = await productService.updateProductById(productId, data);
    logInfo(`[updateProduct] Proizvod #${productId} ažuriran`, { productId, adminId: req.session?.user?.id });

    // re-fetch via the same mapper used for "existing" - updateProductById's own
    // return value goes through mapProductForAdminDetail (naziv/kratakOpis/aktivan),
    // a different shape than mapProductForEdit (name/shortDescription/isActive),
    // which made every "new" value in the audit diff come through as null
    const afterUpdate = await productService.getProductForEdit(productId);
    const changes = auditLogService.computeChanges(existing, afterUpdate, ["name", "brand", "shortDescription", "isActive", "badge", "shippingClass", "priceOnRequest", "madeToOrder"]);
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "PRODUCT_UPDATED",
      entity: { type: "Product", id: productId },
      changes,
      req,
      success: true,
    });

    return flashAndRedirect(req, res, "success", "Proizvod je uspešno ažuriran", `/admin/proizvodi/detalji/${updated.id}`);
  } catch (error) {
    logError("[updateProduct] Greška pri ažuriranju proizvoda", error, { productId: req.params.productId, body: req.body, userId: req.session?.user?.id });

    const { statusCode, message } = normalizeError(error);
    if (statusCode === 400 || statusCode === 404 || statusCode === 409) {
      const product = await productService.getProductForEdit(req.params.productId).catch(() => null);
      const options = await loadFullFormOptions(req.params.productId);
      const formData = prepareProductFormData(product, options);
      return res.status(statusCode).render("admin/_form", {
        pageTitle: product ? `Izmena - ${product.name}` : "Izmena proizvoda",
        pageDescription: product?.shortDescription || "",
        data: { ...formData, errors: { general: message }, formData: req.body, csrfToken: res.locals.csrfToken },
      });
    }
    next(error);
  }
}

// ---------------------------------------------------------------------------
// Galerija i video
// ---------------------------------------------------------------------------
export async function editProductGalleryForm(req, res, next) {
  try {
    const { productId } = req.params;
    const product = await productService.getProductForEdit(productId);
    const formData = prepareMediaFormData(product, {
      entityLabel: "proizvoda",
      listUrl: "/admin/proizvodi",
      listLabel: "Proizvodi",
      backUrl: `/admin/proizvodi/detalji/${productId}`,
      submitUrl: `/admin/proizvodi/${productId}/galerija`,
    });

    return res.render("admin/_media-form", {
      pageTitle: `Galerija i video - ${product.name}`,
      pageDescription: product.shortDescription || product.name,
      data: { ...formData, errors: {}, csrfToken: res.locals.csrfToken },
    });
  } catch (error) {
    logError("[editProductGalleryForm] Greška pri učitavanju forme za galeriju", error, { productId: req.params.productId, userId: req.session?.user?.id });
    next(error);
  }
}

export async function updateProductGallery(req, res, next) {
  const { productId } = req.params;
  try {
    if (req.validationErrors) {
      logWarn(`[updateProductGallery] Validacione greške za productId=${productId}`, { validationErrors: req.validationErrors, userId: req.session?.user?.id });
      const product = await productService.getProductForEdit(productId);
      const formData = prepareMediaFormData(product, {
        entityLabel: "proizvoda",
        listUrl: "/admin/proizvodi",
        listLabel: "Proizvodi",
        backUrl: `/admin/proizvodi/detalji/${productId}`,
        submitUrl: `/admin/proizvodi/${productId}/galerija`,
      });
      return res.status(400).render("admin/_media-form", {
        pageTitle: `Galerija i video - ${product.name}`,
        pageDescription: product.shortDescription || product.name,
        data: { ...formData, errors: req.validationErrors, csrfToken: res.locals.csrfToken },
      });
    }

    const gallery = buildGalleryPayload(req);
    const videos = buildVideosPayload(req);

    const updated = await productService.updateProductById(productId, { gallery, videos });
    logInfo(`[updateProductGallery] Galerija/video proizvoda #${productId} ažurirani`, { productId, adminId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "PRODUCT_GALLERY_UPDATED",
      entity: { type: "Product", id: productId },
      changes: { galleryCount: { old: null, new: gallery.length }, videoCount: { old: null, new: videos.length } },
      req,
      success: true,
    });

    return flashAndRedirect(req, res, "success", "Galerija i video su uspešno ažurirani", `/admin/proizvodi/detalji/${updated.id}`);
  } catch (error) {
    logError("[updateProductGallery] Greška pri ažuriranju galerije/videa", error, { productId, body: req.body, userId: req.session?.user?.id });

    const { statusCode, message } = normalizeError(error);
    if (statusCode === 400 || statusCode === 404) {
      const product = await productService.getProductForEdit(productId).catch(() => null);
      if (product) {
        const formData = prepareMediaFormData(product, {
          entityLabel: "proizvoda",
          listUrl: "/admin/proizvodi",
          listLabel: "Proizvodi",
          backUrl: `/admin/proizvodi/detalji/${productId}`,
          submitUrl: `/admin/proizvodi/${productId}/galerija`,
        });
        return res.status(statusCode).render("admin/_media-form", {
          pageTitle: `Galerija i video - ${product.name}`,
          pageDescription: product.shortDescription || product.name,
          data: { ...formData, errors: { general: message }, csrfToken: res.locals.csrfToken },
        });
      }
    }
    next(error);
  }
}

export async function editProductSeoForm(req, res, next) {
  try {
    const { productId } = req.params;
    const product = await productService.getProductById(productId);
    const formData = prepareProductSeoFormData(product);

    return res.render("admin/_form", {
      pageTitle: `SEO - ${product.naziv}`,
      pageDescription: product.naziv,
      data: { ...formData, errors: {}, csrfToken: res.locals.csrfToken },
    });
  } catch (error) {
    logError("[editProductSeoForm] Greška pri učitavanju SEO forme", error, { productId: req.params.productId, userId: req.session?.user?.id });
    next(error);
  }
}

export async function updateProductSeo(req, res, next) {
  try {
    const { productId } = req.params;
    const keywords = parseSeoKeywords(req.body);

    const updated = await productService.updateProductSeo(productId, keywords);
    logInfo(`[updateProductSeo] SEO proizvoda #${productId} ažuriran`, { productId, adminId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "PRODUCT_SEO_UPDATED",
      entity: { type: "Product", id: productId },
      changes: { seoKeywords: { old: null, new: keywords } },
      req,
      success: true,
    });

    return flashAndRedirect(req, res, "success", "SEO podaci su uspešno ažurirani", `/admin/proizvodi/detalji/${updated.id}`);
  } catch (error) {
    logError("[updateProductSeo] Greška pri ažuriranju SEO podataka", error, { productId: req.params.productId, userId: req.session?.user?.id });
    if (error.statusCode) {
      const product = await productService.getProductById(req.params.productId).catch(() => null);
      if (product) {
        const formData = prepareProductSeoFormData(product);
        return res.status(error.statusCode).render("admin/_form", {
          pageTitle: `SEO - ${product.naziv}`,
          pageDescription: product.naziv,
          data: { ...formData, errors: { general: error.message }, csrfToken: res.locals.csrfToken },
        });
      }
    }
    next(error);
  }
}

export async function deleteProduct(req, res, next) {
  try {
    const { productId } = req.params;
    // Snapshot identifying fields before the delete - the record is gone once
    // deleteProductById returns, so this is the only chance to capture them.
    const existing = await productService.getProductById(productId).catch(() => null);
    await productService.deleteProductById(productId);
    logInfo(`[deleteProduct] Proizvod #${productId} obrisan`, { productId, adminId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "PRODUCT_DELETED",
      entity: { type: "Product", id: productId },
      changes: { naziv: { old: existing?.naziv || null, new: null }, sku: { old: existing?.sku || null, new: null } },
      req,
      success: true,
    });
    return flashAndRedirect(req, res, "success", "Proizvod je uspešno obrisan", "/admin/proizvodi");
  } catch (error) {
    logError("[deleteProduct] Greška pri brisanju proizvoda", error, { productId: req.params.productId, userId: req.session?.user?.id });
    if (error.statusCode) {
      return flashAndRedirect(req, res, "error", error.message, "/admin/proizvodi");
    }
    next(error);
  }
}

export default {
  listProducts,
  productDetails,
  newProductForm,
  createProductDraft,
  newProductDetailsMediaForm,
  addProductDetailsMedia,
  newProductSeoPublishForm,
  publishProductStep,
  editProductForm,
  updateProduct,
  editProductGalleryForm,
  updateProductGallery,
  editProductSeoForm,
  updateProductSeo,
  deleteProduct,
};