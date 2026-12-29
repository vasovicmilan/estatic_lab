import { isValidObjectId } from "mongoose";
import * as serviceService from "../../../../services/service.service.js";
import { resolveAdminLimit } from "../../../../utils/pagination.util.js";
import * as categoryService from "../../../../services/category.service.js";
import * as tagService from "../../../../services/tag.service.js";
import * as employeeService from "../../../../services/employee.service.js";
import * as resourceService from "../../../../services/resource.service.js";
import * as productService from "../../../../services/product.service.js";
import * as postService from "../../../../services/post.service.js";
import {
  prepareServiceListData,
  prepareServiceDetailsData,
  prepareServiceFormData,
  prepareServicePackagesStepData,
  prepareServiceExtrasStepData,
  prepareServiceSeoFormData,
} from "../../../../presenters/admin/catalog/service.presenter.js";
import { SORT_MAP } from "../../../../presenters/admin/catalog/service.presenter.js";
import { resolveAdminSort } from "../../../../utils/admin-list.util.js";
import { prepareMediaFormData } from "../../../../presenters/admin/media-form.presenter.js";
import { buildGalleryPayload, buildVideosPayload } from "../../../../utils/media-form.util.js";
import { logError, logWarn, logInfo } from "../../../../utils/logger.util.js";
import { flashAndRedirect } from "../../../../utils/flash.util.js";
import { parseSeoKeywords } from "../../../../utils/seo-keywords.util.js";
import { normalizeError } from "../../../../utils/error.util.js";
import { parseCheckbox } from "../../../../utils/form-bool.util.js";
import { toIdArray } from "../../../../utils/form-array.util.js";
import auditLogService from "../../../../services/audit-log.service.js";
import { resolveFormImage } from "../../../../utils/image-field.util.js";

// complex nested arrays (packages, features, comparisonTable, faq) are submitted as
// JSON from the dynamic form-builder widgets rather than flat form fields
function parseJsonField(value, fallback = []) {
  if (Array.isArray(value) || (value && typeof value === "object")) return value;
  if (!value) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

// employeeService is still imported for serviceDetails' "Broj terapeuta" count below -
// which employees can perform a service now lives only on Employee.services, assigned
// from the employee's own edit form, not here (see service.model.js)
async function loadFormOptions(service = null) {
  // samo aktivne kategorije; one vec dodeljene usluzi ostaju radi ocuvanja pri cuvanju
  const keepIds = (service?.categories || []).map((c) => (typeof c === "object" ? c.id ?? c._id?.toString() : c)).filter(Boolean);
  const [categories, tags, resources, products, posts] = await Promise.all([
    categoryService.getCategoriesForSelect("service", { onlyActive: true, keepIds }),
    tagService.getTagsForSelect("service"),
    resourceService.getResourcesForSelect(),
    productService.getProductsForSelect(),
    postService.getPostsForSelect(),
  ]);

  return {
    categoryOptions: categories,
    tagOptions: tags,
    resourceOptions: resources,
    productOptions: products,
    postOptions: posts,
  };
}

function buildStep1Payload(req) {
  const data = { ...req.body };

  data.image = resolveFormImage(req.uploadedFiles?.serviceImage, req.body.imageDesc);

  data.gallery = req.uploadedFiles?.gallery
    ? req.uploadedFiles.gallery.map((f) => ({ img: f.img, imgDesc: f.imgDesc || "" }))
    : [];

  data.categories = toIdArray(req.body.categories);
  data.tags = toIdArray(req.body.tags);
  data.resources = toIdArray(req.body.resources);
  // an unchecked box posts "0", a checked one posts ["0", "1"]
  data.highlight = parseCheckbox(req.body.highlight, false);

  return data;
}

function buildStep3Payload(req) {
  const data = {};

  data.features = parseJsonField(req.body.features);
  data.comparisonColumns = req.body.comparisonColumnsCsv
    ? req.body.comparisonColumnsCsv.split(",").map((c) => c.trim()).filter(Boolean)
    : undefined;
  data.comparisonTable = parseJsonField(req.body.comparisonTable);
  data.faq = parseJsonField(req.body.faq);
  data.relatedProducts = toIdArray(req.body.relatedProducts);
  data.relatedPosts = toIdArray(req.body.relatedPosts);
  data.equipmentNote = {
    text: req.body.equipmentNoteText || null,
    buttonText: req.body.equipmentNoteButtonText || null,
    buttonUrl: req.body.equipmentNoteButtonUrl || null,
  };
  data.highlight = parseCheckbox(req.body.highlight, false);
  data.isActive = parseCheckbox(req.body.isActive);

  return data;
}

// kept for the existing single-shot edit route (PUT /:serviceId)
function buildServicePayload(req, existing = {}) {
  const data = { ...req.body };

  data.image = resolveFormImage(req.uploadedFiles?.serviceImage, req.body.imageDesc, existing.image);

  data.gallery = req.uploadedFiles?.gallery
    ? req.uploadedFiles.gallery.map((f) => ({ img: f.img, imgDesc: f.imgDesc || "" }))
    : existing.gallery || [];

  data.categories = toIdArray(req.body.categories);
  data.tags = toIdArray(req.body.tags);
  data.resources = toIdArray(req.body.resources);
  data.relatedProducts = toIdArray(req.body.relatedProducts);
  data.relatedPosts = toIdArray(req.body.relatedPosts);
  data.equipmentNote = {
    text: req.body.equipmentNoteText || existing.equipmentNote?.text || null,
    buttonText: req.body.equipmentNoteButtonText || existing.equipmentNote?.buttonText || null,
    buttonUrl: req.body.equipmentNoteButtonUrl || existing.equipmentNote?.buttonUrl || null,
  };

  data.features = parseJsonField(req.body.features, existing.features || []);
  // BUG FIX: the "Varijante usluge" repeater's hidden _id field (see
  // admin-repeater.js) round-trips an EXISTING variant's _id so Mongoose
  // reuses it instead of minting a new one on every save - without this,
  // every edit to a service silently regenerated every one of its variant
  // _ids, orphaning anything that stored the old one (most importantly
  // Package.items[].servicePackageId - a package would look "unselected" the
  // next time an admin opened it, since the id it had on file no longer
  // matched any of the service's current variants; see
  // docs/*/03-paketi-i-kupovine.md for how that reference is used).
  // A brand-new row has no _id yet - the hidden field submits "" for those,
  // which would make Mongoose try to cast an empty string to ObjectId and
  // throw. Strip _id entirely when it's blank so Mongoose mints a fresh one
  // for genuinely new variants, same as it always did; keep it for rows that
  // came with a real one.
  data.packages = parseJsonField(req.body.packages, existing.packages || []).map((pkg) => {
    const cleaned = { ...pkg, isActive: parseCheckbox(pkg.isActive, true), isBest: parseCheckbox(pkg.isBest, false) };
    if (!cleaned._id) {
      const { _id, ...rest } = cleaned;
      return rest;
    }
    return cleaned;
  });
  data.comparisonColumns = req.body.comparisonColumnsCsv
    ? req.body.comparisonColumnsCsv.split(",").map((c) => c.trim()).filter(Boolean)
    : existing.comparisonColumns || [];
  data.comparisonTable = parseJsonField(req.body.comparisonTable, existing.comparisonTable || []);
  data.faq = parseJsonField(req.body.faq, existing.faq || []);

  data.highlight = parseCheckbox(req.body.highlight, existing.highlight ?? false);
  data.isActive = parseCheckbox(req.body.isActive, existing.isActive ?? false);

  return data;
}

export async function listServices(req, res, next) {
  try {
    const { search, isActive, highlight, category, page = 1, limit } = req.query;

    const categoryIds = category && isValidObjectId(category) ? await categoryService.getCategoryAndDescendantIds(category, "service") : undefined;
    const categoryOptions = await categoryService.getCategoriesForSelect("service");

    const result = await serviceService.listServices({
      search: search || "",
      filters: {
        isActive: isActive === "true" ? true : isActive === "false" ? false : undefined,
        highlight: highlight === "true" ? true : highlight === "false" ? false : undefined,
        category: categoryIds,
      },
      page: parseInt(page, 10) || 1,
      limit: resolveAdminLimit(limit),
      sort: resolveAdminSort(req.query, SORT_MAP),
    });

    const viewData = prepareServiceListData(result, req.query, { categoryOptions });

    return res.render("admin/_list", {
      pageTitle: search ? `Pretraga: ${search}` : "Usluge",
      pageDescription: "Pregled svih usluga",
      data: viewData,
    });
  } catch (error) {
    logError("[listServices] Greška pri učitavanju liste usluga", error, { ...req.query, userId: req.session?.user?.id });
    next(error);
  }
}

export async function serviceDetails(req, res, next) {
  try {
    const { serviceId } = req.params;
    const service = await serviceService.getServiceById(serviceId);
    const employees = await employeeService.findEmployeesByServiceRaw(serviceId);

    const viewData = prepareServiceDetailsData(service, { employeeCount: employees.length });
    
    return res.render("admin/_details", {
      pageTitle: `Usluga - ${service.naziv}`,
      pageDescription: service.kratakOpis || service.naziv,
      data: viewData,
    });
  } catch (error) {
    logError("[serviceDetails] Greška pri učitavanju detalja usluge", error, { serviceId: req.params.serviceId, userId: req.session?.user?.id });
    next(error);
  }
}

// ---------------------------------------------------------------------------
// Phase 1: core info + image
// ---------------------------------------------------------------------------
export async function newServiceForm(req, res, next) {
  try {
    const options = await loadFormOptions();
    const formData = prepareServiceFormData(null, options);
    return res.render("admin/_form", {
      pageTitle: "Nova usluga",
      pageDescription: "Kreiraj novu uslugu - korak 1 od 3",
      data: { ...formData, errors: {}, csrfToken: res.locals.csrfToken },
    });
  } catch (error) {
    logError("[newServiceForm] Greška pri prikazu forme za novu uslugu", error, { userId: req.session?.user?.id });
    next(error);
  }
}

export async function createServiceDraft(req, res, next) {
  try {
    if (req.validationErrors) {
      logWarn("[createServiceDraft] Validacione greške u fazi 1", { validationErrors: req.validationErrors, userId: req.session?.user?.id });
      const options = await loadFormOptions();
      const formData = prepareServiceFormData(null, options);
      return res.status(400).render("admin/_form", {
        pageTitle: "Nova usluga",
        pageDescription: "Kreiraj novu uslugu - korak 1 od 3",
        data: { ...formData, errors: req.validationErrors, formData: req.body, csrfToken: res.locals.csrfToken },
      });
    }

    const data = buildStep1Payload(req);
    const service = await serviceService.createDraftService(data);
    logInfo(`[createServiceDraft] Nacrt usluge kreiran: "${service.name}"`, { serviceId: service.id, adminId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "SERVICE_DRAFT_CREATED",
      entity: { type: "Service", id: service.id },
      changes: { naziv: { old: null, new: service.name } },
      req,
      success: true,
    });

    return flashAndRedirect(req, res, "success", "Osnovni podaci sačuvani - dodajte varijante", `/admin/usluge/${service.id}/dodavanje/paketi`);
  } catch (error) {
    logError("[createServiceDraft] Greška u fazi 1 kreiranja usluge", error, { body: req.body, userId: req.session?.user?.id });

    const { statusCode, message } = normalizeError(error);
    if (statusCode === 400 || statusCode === 409) {
      const options = await loadFormOptions();
      const formData = prepareServiceFormData(null, options);
      return res.status(statusCode).render("admin/_form", {
        pageTitle: "Nova usluga",
        pageDescription: "Kreiraj novu uslugu - korak 1 od 3",
        data: { ...formData, errors: { general: message }, formData: req.body, csrfToken: res.locals.csrfToken },
      });
    }
    next(error);
  }
}

// ---------------------------------------------------------------------------
// Phase 2: packages/variants
// ---------------------------------------------------------------------------
export async function newServicePackagesForm(req, res, next) {
  try {
    const { serviceId } = req.params;
    const service = await serviceService.getServiceForEdit(serviceId);
    const formData = prepareServicePackagesStepData(service);
    return res.render("admin/_form", {
      pageTitle: `${service.name} - varijante`,
      pageDescription: "Dodaj varijante (pakete) - korak 2 od 3",
      data: { ...formData, errors: {}, csrfToken: res.locals.csrfToken },
    });
  } catch (error) {
    logError("[newServicePackagesForm] Greška pri prikazu forme za varijante", error, { serviceId: req.params.serviceId, userId: req.session?.user?.id });
    next(error);
  }
}

export async function addServicePackages(req, res, next) {
  try {
    const { serviceId } = req.params;

    if (req.validationErrors) {
      logWarn(`[addServicePackages] Validacione greške u fazi 2 za serviceId=${serviceId}`, { validationErrors: req.validationErrors, userId: req.session?.user?.id });
      const service = await serviceService.getServiceForEdit(serviceId);
      const formData = prepareServicePackagesStepData(service);
      return res.status(400).render("admin/_form", {
        pageTitle: `${service.name} - varijante`,
        pageDescription: "Dodaj varijante (pakete) - korak 2 od 3",
        data: { ...formData, errors: req.validationErrors, formData: req.body, csrfToken: res.locals.csrfToken },
      });
    }

    // same _id-preservation fix as the main update() controller above - see
    // its comment for why blank _id fields need to be stripped rather than
    // passed straight through to Mongoose.
    const packages = parseJsonField(req.body.packages, []).map((pkg) => {
      const cleaned = { ...pkg, isActive: parseCheckbox(pkg.isActive, true), isBest: parseCheckbox(pkg.isBest, false) };
      if (!cleaned._id) {
        const { _id, ...rest } = cleaned;
        return rest;
      }
      return cleaned;
    });
    const service = await serviceService.addPackagesToService(serviceId, packages);
    logInfo(`[addServicePackages] Varijante sačuvane za uslugu #${serviceId}`, { serviceId, adminId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "SERVICE_PACKAGES_UPDATED",
      entity: { type: "Service", id: serviceId },
      changes: { packageCount: { old: null, new: packages.length } },
      req,
      success: true,
    });

    return flashAndRedirect(req, res, "success", "Varijante sačuvane - dodaj još detalja ili objavi uslugu", `/admin/usluge/${service.id}/dodavanje/detalji`);
  } catch (error) {
    logError("[addServicePackages] Greška u fazi 2 kreiranja usluge", error, { serviceId: req.params.serviceId, body: req.body, userId: req.session?.user?.id });

    const { statusCode, message } = normalizeError(error);
    if (statusCode === 400 || statusCode === 404) {
      const service = await serviceService.getServiceForEdit(req.params.serviceId).catch(() => null);
      if (service) {
        const formData = prepareServicePackagesStepData(service);
        return res.status(statusCode).render("admin/_form", {
          pageTitle: `${service.name} - varijante`,
          pageDescription: "Dodaj varijante (pakete) - korak 2 od 3",
          data: { ...formData, errors: { general: message }, formData: req.body, csrfToken: res.locals.csrfToken },
        });
      }
    }
    next(error);
  }
}

// ---------------------------------------------------------------------------
// Phase 3: optional extras + publish
// ---------------------------------------------------------------------------
export async function newServiceExtrasForm(req, res, next) {
  try {
    const { serviceId } = req.params;
    const service = await serviceService.getServiceForEdit(serviceId);
    const { productOptions } = await loadFormOptions();
    const formData = prepareServiceExtrasStepData(service, { productOptions });
    return res.render("admin/_form", {
      pageTitle: `${service.name} - detalji i objava`,
      pageDescription: "Dodatni detalji i objava - korak 3 od 3",
      data: { ...formData, errors: {}, csrfToken: res.locals.csrfToken },
    });
  } catch (error) {
    logError("[newServiceExtrasForm] Greška pri prikazu forme za detalje", error, { serviceId: req.params.serviceId, userId: req.session?.user?.id });
    next(error);
  }
}

export async function publishServiceStep(req, res, next) {
  try {
    const { serviceId } = req.params;

    if (req.validationErrors) {
      logWarn(`[publishServiceStep] Validacione greške u fazi 3 za serviceId=${serviceId}`, { validationErrors: req.validationErrors, userId: req.session?.user?.id });
      const service = await serviceService.getServiceForEdit(serviceId);
      const { productOptions } = await loadFormOptions();
      const formData = prepareServiceExtrasStepData(service, { productOptions });
      return res.status(400).render("admin/_form", {
        pageTitle: `${service.name} - detalji i objava`,
        pageDescription: "Dodatni detalji i objava - korak 3 od 3",
        data: { ...formData, errors: req.validationErrors, formData: req.body, csrfToken: res.locals.csrfToken },
      });
    }

    const data = buildStep3Payload(req);
    const service = await serviceService.addExtrasAndPublish(serviceId, data);
    const message = data.isActive === false ? "Sačuvano kao nacrt" : "Usluga je uspešno objavljena";
    logInfo(`[publishServiceStep] Usluga #${serviceId} ${data.isActive === false ? "sačuvana kao nacrt" : "objavljena"}`, { serviceId, adminId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: data.isActive === false ? "SERVICE_SAVED_AS_DRAFT" : "SERVICE_PUBLISHED",
      entity: { type: "Service", id: serviceId },
      req,
      success: true,
    });

    return flashAndRedirect(req, res, "success", message, `/admin/usluge/detalji/${service.id}`);
  } catch (error) {
    logError("[publishServiceStep] Greška u fazi 3 kreiranja usluge", error, { serviceId: req.params.serviceId, body: req.body, userId: req.session?.user?.id });

    const { statusCode, message } = normalizeError(error);
    if (statusCode === 400 || statusCode === 404) {
      const service = await serviceService.getServiceForEdit(req.params.serviceId).catch(() => null);
      if (service) {
        const { productOptions } = await loadFormOptions();
        const formData = prepareServiceExtrasStepData(service, { productOptions });
        return res.status(statusCode).render("admin/_form", {
          pageTitle: `${service.name} - detalji i objava`,
          pageDescription: "Dodatni detalji i objava - korak 3 od 3",
          data: { ...formData, errors: { general: message }, formData: req.body, csrfToken: res.locals.csrfToken },
        });
      }
    }
    next(error);
  }
}

export async function editServiceForm(req, res, next) {
  try {
    const { serviceId } = req.params;
    const service = await serviceService.getServiceForEdit(serviceId);
    const options = await loadFormOptions(service);
    const formData = prepareServiceFormData(service, options);

    return res.render("admin/_form", {
      pageTitle: `Izmena - ${service.name}`,
      pageDescription: service.shortDescription || service.name,
      data: { ...formData, errors: {}, csrfToken: res.locals.csrfToken },
    });
  } catch (error) {
    logError("[editServiceForm] Greška pri učitavanju forme za izmenu usluge", error, {
      serviceId: req.params.serviceId,
      userId: req.session?.user?.id,
    });
    next(error);
  }
}

export async function updateService(req, res, next) {
  try {
    const { serviceId } = req.params;

    if (req.validationErrors) {
      logWarn(`[updateService] Validacione greške za serviceId=${serviceId}`, { validationErrors: req.validationErrors, userId: req.session?.user?.id });
      const service = await serviceService.getServiceForEdit(serviceId);
      const options = await loadFormOptions(service);
      const formData = prepareServiceFormData(service, options);
      return res.status(400).render("admin/_form", {
        pageTitle: `Izmena - ${service.name}`,
        pageDescription: service.shortDescription || service.name,
        data: { ...formData, errors: req.validationErrors, formData: req.body, csrfToken: res.locals.csrfToken },
      });
    }

    const existing = await serviceService.getServiceForEdit(serviceId);
    const data = buildServicePayload(req, existing);
    const updated = await serviceService.updateServiceById(serviceId, data);
    logInfo(`[updateService] Usluga #${serviceId} ažurirana`, { serviceId, adminId: req.session?.user?.id });

    const afterUpdate = await serviceService.getServiceForEdit(serviceId);
    const changes = auditLogService.computeChanges(existing, afterUpdate, ["name", "isActive", "shortDescription"]);
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "SERVICE_UPDATED",
      entity: { type: "Service", id: serviceId },
      changes,
      req,
      success: true,
    });

    return flashAndRedirect(req, res, "success", "Usluga je uspešno ažurirana", `/admin/usluge/detalji/${updated.id}`);
  } catch (error) {
    logError("[updateService] Greška pri ažuriranju usluge", error, {
      serviceId: req.params.serviceId,
      body: req.body,
      userId: req.session?.user?.id,
    });

    const { statusCode, message } = normalizeError(error);
    if (statusCode === 400 || statusCode === 404 || statusCode === 409) {
      const service = await serviceService.getServiceForEdit(req.params.serviceId).catch(() => null);
      const options = await loadFormOptions(service);
      const formData = prepareServiceFormData(service, options);
      return res.status(statusCode).render("admin/_form", {
        pageTitle: service ? `Izmena - ${service.name}` : "Izmena usluge",
        pageDescription: service?.shortDescription || "",
        data: { ...formData, errors: { general: message }, formData: req.body, csrfToken: res.locals.csrfToken },
      });
    }
    next(error);
  }
}

// ---------------------------------------------------------------------------
// Galerija i video - separate page from the main edit form (see admin/_details.ejs)
// ---------------------------------------------------------------------------
export async function editServiceGalleryForm(req, res, next) {
  try {
    const { serviceId } = req.params;
    const service = await serviceService.getServiceForEdit(serviceId);
    const formData = prepareMediaFormData(service, {
      entityLabel: "usluge",
        listUrl: "/admin/usluge",
        listLabel: "Usluge",
      backUrl: `/admin/usluge/detalji/${serviceId}`,
      submitUrl: `/admin/usluge/${serviceId}/galerija`,
    });

    return res.render("admin/_media-form", {
      pageTitle: `Galerija i video - ${service.name}`,
      pageDescription: service.shortDescription || service.name,
      data: { ...formData, errors: {}, csrfToken: res.locals.csrfToken },
    });
  } catch (error) {
    logError("[editServiceGalleryForm] Greška pri učitavanju forme za galeriju", error, {
      serviceId: req.params.serviceId,
      userId: req.session?.user?.id,
    });
    next(error);
  }
}

export async function updateServiceGallery(req, res, next) {
  const { serviceId } = req.params;
  try {
    if (req.validationErrors) {
      logWarn(`[updateServiceGallery] Validacione greške za serviceId=${serviceId}`, { validationErrors: req.validationErrors, userId: req.session?.user?.id });
      const service = await serviceService.getServiceForEdit(serviceId);
      const formData = prepareMediaFormData(service, {
        entityLabel: "usluge",
        listUrl: "/admin/usluge",
        listLabel: "Usluge",
        backUrl: `/admin/usluge/detalji/${serviceId}`,
        submitUrl: `/admin/usluge/${serviceId}/galerija`,
      });
      return res.status(400).render("admin/_media-form", {
        pageTitle: `Galerija i video - ${service.name}`,
        pageDescription: service.shortDescription || service.name,
        data: { ...formData, errors: req.validationErrors, csrfToken: res.locals.csrfToken },
      });
    }

    const gallery = buildGalleryPayload(req);
    const videos = buildVideosPayload(req);

    const updated = await serviceService.updateServiceById(serviceId, { gallery, videos });
    logInfo(`[updateServiceGallery] Galerija/video usluge #${serviceId} ažurirani`, { serviceId, adminId: req.session?.user?.id });
    // Just counts, not the images/videos themselves - see this task's header
    // comment on keeping media-step `changes` lightweight.
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "SERVICE_GALLERY_UPDATED",
      entity: { type: "Service", id: serviceId },
      changes: { galleryCount: { old: null, new: gallery.length }, videoCount: { old: null, new: videos.length } },
      req,
      success: true,
    });

    return flashAndRedirect(req, res, "success", "Galerija i video su uspešno ažurirani", `/admin/usluge/detalji/${updated.id}`);
  } catch (error) {
    logError("[updateServiceGallery] Greška pri ažuriranju galerije/videa", error, {
      serviceId,
      body: req.body,
      userId: req.session?.user?.id,
    });

    const { statusCode, message } = normalizeError(error);
    if (statusCode === 400 || statusCode === 404) {
      const service = await serviceService.getServiceForEdit(serviceId).catch(() => null);
      if (service) {
        const formData = prepareMediaFormData(service, {
          entityLabel: "usluge",
        listUrl: "/admin/usluge",
        listLabel: "Usluge",
          backUrl: `/admin/usluge/detalji/${serviceId}`,
          submitUrl: `/admin/usluge/${serviceId}/galerija`,
        });
        return res.status(statusCode).render("admin/_media-form", {
          pageTitle: `Galerija i video - ${service.name}`,
          pageDescription: service.shortDescription || service.name,
          data: { ...formData, errors: { general: message }, csrfToken: res.locals.csrfToken },
        });
      }
    }
    next(error);
  }
}

export async function editServiceSeoForm(req, res, next) {
  try {
    const { serviceId } = req.params;
    const service = await serviceService.getServiceById(serviceId);
    const formData = prepareServiceSeoFormData(service);

    return res.render("admin/_form", {
      pageTitle: `SEO - ${service.naziv}`,
      pageDescription: service.naziv,
      data: { ...formData, errors: {}, csrfToken: res.locals.csrfToken },
    });
  } catch (error) {
    logError("[editServiceSeoForm] Greška pri učitavanju SEO forme", error, { serviceId: req.params.serviceId, userId: req.session?.user?.id });
    next(error);
  }
}

export async function updateServiceSeo(req, res, next) {
  try {
    const { serviceId } = req.params;
    const keywords = parseSeoKeywords(req.body);

    const updated = await serviceService.updateServiceSeo(serviceId, keywords, { seoTitle: req.body.seoTitle, seoDescription: req.body.seoDescription });
    logInfo(`[updateServiceSeo] SEO usluge #${serviceId} ažuriran`, { serviceId, adminId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "SERVICE_SEO_UPDATED",
      entity: { type: "Service", id: serviceId },
      changes: { seoKeywords: { old: null, new: keywords } },
      req,
      success: true,
    });

    return flashAndRedirect(req, res, "success", "SEO podaci su uspešno ažurirani", `/admin/usluge/detalji/${updated.id}`);
  } catch (error) {
    logError("[updateServiceSeo] Greška pri ažuriranju SEO podataka", error, { serviceId: req.params.serviceId, userId: req.session?.user?.id });
    if (error.statusCode) {
      const service = await serviceService.getServiceById(req.params.serviceId).catch(() => null);
      if (service) {
        const formData = prepareServiceSeoFormData(service);
        return res.status(error.statusCode).render("admin/_form", {
          pageTitle: `SEO - ${service.naziv}`,
          pageDescription: service.naziv,
          data: { ...formData, errors: { general: error.message }, csrfToken: res.locals.csrfToken },
        });
      }
    }
    next(error);
  }
}

export async function deleteService(req, res, next) {
  try {
    const { serviceId } = req.params;
    // Snapshot the identifying fields before the delete - once deleteServiceById
    // returns, the record is gone and there'd be nothing left to put in `changes`.
    const existing = await serviceService.getServiceById(serviceId).catch(() => null);
    await serviceService.deleteServiceById(serviceId);
    logInfo(`[deleteService] Usluga #${serviceId} obrisana`, { serviceId, adminId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "SERVICE_DELETED",
      entity: { type: "Service", id: serviceId },
      changes: { naziv: { old: existing?.naziv || null, new: null } },
      req,
      success: true,
    });
    return flashAndRedirect(req, res, "success", "Usluga je uspešno obrisana", "/admin/usluge");
  } catch (error) {
    logError("[deleteService] Greška pri brisanju usluge", error, { serviceId: req.params.serviceId, userId: req.session?.user?.id });
    if (error.statusCode) {
      return flashAndRedirect(req, res, "error", error.message, "/admin/usluge");
    }
    next(error);
  }
}

export default {
  listServices,
  serviceDetails,
  newServiceForm,
  createServiceDraft,
  newServicePackagesForm,
  addServicePackages,
  newServiceExtrasForm,
  publishServiceStep,
  editServiceForm,
  updateService,
  editServiceGalleryForm,
  updateServiceGallery,
  editServiceSeoForm,
  updateServiceSeo,
  deleteService,
};