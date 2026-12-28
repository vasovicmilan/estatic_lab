import * as postService from "../../../../services/post.service.js";
import { resolveAdminLimit } from "../../../../utils/pagination.util.js";
import * as categoryService from "../../../../services/category.service.js";
import * as tagService from "../../../../services/tag.service.js";
import * as userService from "../../../../services/user.service.js";
import * as serviceService from "../../../../services/service.service.js";
import * as productService from "../../../../services/product.service.js";
import {
  preparePostListData,
  preparePostDetailsData,
  preparePostFormData,
  preparePostSeoFormData,
} from "../../../../presenters/admin/blog/post.presenter.js";
import { SORT_MAP } from "../../../../presenters/admin/blog/post.presenter.js";
import { resolveAdminSort } from "../../../../utils/admin-list.util.js";
import { logError, logWarn, logInfo } from "../../../../utils/logger.util.js";
import auditLogService from "../../../../services/audit-log.service.js";
import { flashAndRedirect } from "../../../../utils/flash.util.js";
import { parseCheckbox } from "../../../../utils/form-bool.util.js";
import { normalizeError } from "../../../../utils/error.util.js";
import { zonedInputToUtcDate } from "../../../../utils/date.time.util.js";

function parseJsonField(value, fallback = []) {
  if (Array.isArray(value) || (value && typeof value === "object")) return value;
  if (!value) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

async function loadFormOptions() {
  const [categories, tags, authors] = await Promise.all([
    categoryService.getCategoriesForSelect("post"),
    tagService.getTagsForSelect("post"),
    userService.listUsers({ role: undefined, limit: 200 }),
  ]);

  return {
    categoryOptions: categories,
    tagOptions: tags,
    authorOptions: authors.data.map((u) => ({ value: u.id, label: u.imePrezime })),
  };
}

function buildPostPayload(req, existing = {}) {
  const data = { ...req.body };

  data.coverImage = req.uploadedFiles?.coverImage
    ? { img: req.uploadedFiles.coverImage.img, imgDesc: req.body.coverImageDesc || req.uploadedFiles.coverImage.imgDesc || "" }
    : existing.coverImage || null;

  data.gallery = req.uploadedFiles?.gallery
    ? req.uploadedFiles.gallery.map((f) => ({ img: f.img, imgDesc: f.imgDesc || "" }))
    : existing.gallery || [];

  data.content = parseJsonField(req.body.content, existing.content || []);
  data.categories = Array.isArray(req.body.categories) ? req.body.categories.filter(Boolean) : req.body.categories ? [req.body.categories] : [];
  data.tags = Array.isArray(req.body.tags) ? req.body.tags.filter(Boolean) : req.body.tags ? [req.body.tags] : [];
  data.seo = parseJsonField(req.body.seo, existing.seo || {});
  data.isIndexable = parseCheckbox(req.body.isIndexable, existing.isIndexable ?? true);
  data.isFeatured = parseCheckbox(req.body.isFeatured, existing.isFeatured ?? false);
  data.featuredOrder = req.body.featuredOrder !== undefined && req.body.featuredOrder !== ""
    ? parseInt(req.body.featuredOrder, 10)
    : existing.featuredOrder ?? 0;
  // req.body.scheduledFor is whatever a <input type="datetime-local"> submitted -
  // a naive "YYYY-MM-DDTHH:mm" string with no timezone info. Converting it here
  // (as Europe/Belgrade wall-clock time) rather than letting Mongoose's Date
  // caster parse the raw string is what keeps this correct regardless of the
  // server process's own system timezone - see date.time.util.js.
  data.scheduledFor = req.body.scheduledFor ? zonedInputToUtcDate(req.body.scheduledFor) : null;
  // the "Autor" select always has an empty placeholder option (see admin/_form.ejs) -
  // if it's left on that placeholder (or the current author isn't in the ~200-user
  // options list for whatever reason), req.body.author is "" - falling back to the
  // existing author here means that case leaves the post's author unchanged instead
  // of Mongoose trying to cast "" to an ObjectId and throwing.
  data.author = req.body.author || existing.author || undefined;

  return data;
}

export async function listPosts(req, res, next) {
  try {
    const { search, status, page = 1, limit } = req.query;

    const result = await postService.listPosts({
      search: search || "",
      filters: { status: status || undefined },
      page: parseInt(page, 10) || 1,
      limit: resolveAdminLimit(limit),
      sort: resolveAdminSort(req.query, SORT_MAP),
    });

    const viewData = preparePostListData(result, req.query);

    return res.render("admin/_list", {
      pageTitle: search ? `Pretraga: ${search}` : "Blog",
      pageDescription: "Pregled svih blog objava",
      data: viewData,
    });
  } catch (error) {
    logError("[listPosts] Greška pri učitavanju liste blog objava", error, { ...req.query, userId: req.session?.user?.id });
    next(error);
  }
}

export async function postDetails(req, res, next) {
  try {
    const { postId } = req.params;
    const post = await postService.getPostById(postId);
    const viewData = preparePostDetailsData(post);

    return res.render("admin/_details", {
      pageTitle: `Post - ${post.naslov}`,
      pageDescription: post.kratakOpis,
      data: viewData,
    });
  } catch (error) {
    logError("[postDetails] Greška pri učitavanju detalja posta", error, { postId: req.params.postId, userId: req.session?.user?.id });
    next(error);
  }
}

export async function newPostForm(req, res, next) {
  try {
    const options = await loadFormOptions();
    const formData = preparePostFormData(null, options);
    return res.render("admin/_form", {
      pageTitle: "Novi post",
      pageDescription: "Kreiraj novu blog objavu",
      data: { ...formData, errors: {}, csrfToken: res.locals.csrfToken },
    });
  } catch (error) {
    logError("[newPostForm] Greška pri prikazu forme za novi post", error, { userId: req.session?.user?.id });
    next(error);
  }
}

export async function editPostForm(req, res, next) {
  try {
    const { postId } = req.params;
    const post = await postService.getPostForEdit(postId);
    const options = await loadFormOptions();
    const [relatedServiceCount, relatedProductCount] = await Promise.all([
      serviceService.countServicesReferencingPost(postId),
      productService.countProductsReferencingPost(postId),
    ]);
    const relatedSummary = [
      relatedServiceCount ? `${relatedServiceCount} povezan${relatedServiceCount === 1 ? "a" : "ih"} usluga` : null,
      relatedProductCount ? `${relatedProductCount} povezan${relatedProductCount === 1 ? "" : "ih"} proizvod${relatedProductCount === 1 ? "" : "a"}` : null,
    ].filter(Boolean);
    const formData = preparePostFormData(post, { ...options, relatedSummary });

    return res.render("admin/_form", {
      pageTitle: `Izmena - ${post.title}`,
      pageDescription: post.excerpt,
      data: { ...formData, errors: {}, csrfToken: res.locals.csrfToken },
    });
  } catch (error) {
    logError("[editPostForm] Greška pri učitavanju forme za izmenu posta", error, { postId: req.params.postId, userId: req.session?.user?.id });
    next(error);
  }
}

export async function createPost(req, res, next) {
  try {
    if (req.validationErrors) {
      logWarn("[createPost] Validacione greške pri kreiranju posta", { validationErrors: req.validationErrors, userId: req.session?.user?.id });
      const options = await loadFormOptions();
      const formData = preparePostFormData(null, options);
      return res.status(400).render("admin/_form", {
        pageTitle: "Novi post",
        pageDescription: "Kreiraj novu blog objavu",
        data: { ...formData, errors: req.validationErrors, formData: req.body, csrfToken: res.locals.csrfToken },
      });
    }

    const data = buildPostPayload(req);
    data.author = data.author || req.session?.user?.id;

    const post = await postService.createPost(data);
    logInfo(`[createPost] Post kreiran: "${post.naslov}"`, { postId: post.id, adminId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "POST_CREATED",
      entity: { type: "Post", id: post.id },
      req,
      success: true,
    });

    return flashAndRedirect(req, res, "success", "Post je uspešno kreiran", `/admin/blog/detalji/${post.id}`);
  } catch (error) {
    logError("[createPost] Greška pri kreiranju posta", error, { body: req.body, userId: req.session?.user?.id });

    const { statusCode, message } = normalizeError(error);
    if (statusCode === 400 || statusCode === 409) {
      const options = await loadFormOptions();
      const formData = preparePostFormData(null, options);
      return res.status(statusCode).render("admin/_form", {
        pageTitle: "Novi post",
        pageDescription: "Kreiraj novu blog objavu",
        data: { ...formData, errors: { general: message }, formData: req.body, csrfToken: res.locals.csrfToken },
      });
    }
    next(error);
  }
}

export async function updatePost(req, res, next) {
  try {
    const { postId } = req.params;

    if (req.validationErrors) {
      logWarn(`[updatePost] Validacione greške za postId=${postId}`, { validationErrors: req.validationErrors, userId: req.session?.user?.id });
      const post = await postService.getPostForEdit(postId);
      const options = await loadFormOptions();
      const formData = preparePostFormData(post, options);
      return res.status(400).render("admin/_form", {
        pageTitle: `Izmena - ${post.title}`,
        pageDescription: post.excerpt,
        data: { ...formData, errors: req.validationErrors, formData: req.body, csrfToken: res.locals.csrfToken },
      });
    }

    const existing = await postService.getPostForEdit(postId);
    const data = buildPostPayload(req, existing);
    const updated = await postService.updatePostById(postId, data);
    logInfo(`[updatePost] Post #${postId} ažuriran`, { postId, adminId: req.session?.user?.id });
    const afterUpdate = await postService.getPostForEdit(postId);
    const changes = auditLogService.computeChanges(existing, afterUpdate, ["title", "excerpt", "status", "author"]);
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "POST_UPDATED",
      entity: { type: "Post", id: postId },
      changes,
      req,
      success: true,
    });

    return flashAndRedirect(req, res, "success", "Post je uspešno ažuriran", `/admin/blog/detalji/${updated.id}`);
  } catch (error) {
    logError("[updatePost] Greška pri ažuriranju posta", error, { postId: req.params.postId, body: req.body, userId: req.session?.user?.id });

    const { statusCode, message } = normalizeError(error);
    if (statusCode === 400 || statusCode === 404 || statusCode === 409) {
      const post = await postService.getPostForEdit(req.params.postId).catch(() => null);
      const options = await loadFormOptions();
      const formData = preparePostFormData(post, options);
      return res.status(statusCode).render("admin/_form", {
        pageTitle: post ? `Izmena - ${post.title}` : "Izmena posta",
        pageDescription: post?.excerpt || "",
        data: { ...formData, errors: { general: message }, formData: req.body, csrfToken: res.locals.csrfToken },
      });
    }
    next(error);
  }
}

export async function updatePostStatus(req, res, next) {
  try {
    const { postId } = req.params;
    // Same conversion as buildPostPayload above - see date.time.util.js's
    // zonedInputToUtcDate for why this can't just be the raw form value.
    const scheduledFor = req.body.scheduledFor ? zonedInputToUtcDate(req.body.scheduledFor) : null;
    const existing = await postService.getPostForEdit(postId).catch(() => null);
    await postService.updatePostStatus(postId, req.body.status, { scheduledFor });
    logInfo(`[updatePostStatus] Status posta #${postId} promenjen na "${req.body.status}"`, { postId, adminId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "POST_STATUS_CHANGED",
      entity: { type: "Post", id: postId },
      changes: { status: { old: existing?.status ?? null, new: req.body.status } },
      req,
      success: true,
    });
    return flashAndRedirect(req, res, "success", "Status posta je uspešno promenjen", `/admin/blog/detalji/${postId}`);
  } catch (error) {
    logError("[updatePostStatus] Greška pri promeni statusa posta", error, { postId: req.params.postId, userId: req.session?.user?.id });
    const { statusCode, message } = normalizeError(error);
    if (statusCode) {
      return flashAndRedirect(req, res, "error", message, `/admin/blog/detalji/${req.params.postId}`);
    }
    next(error);
  }
}

export async function editPostSeoForm(req, res, next) {
  try {
    const { postId } = req.params;
    const post = await postService.getPostById(postId);
    const formData = preparePostSeoFormData(post);

    return res.render("admin/post/seo", {
      pageTitle: `SEO - ${post.naslov}`,
      pageDescription: post.naslov,
      data: {
        ...formData,
        backUrl: formData.cancelUrl,
        formData: { seo: { title: post.seo?.naslov, description: post.seo?.opis, keywords: post.seo?.kljucneReci } },
        errors: {},
        csrfToken: res.locals.csrfToken,
      },
    });
  } catch (error) {
    logError("[editPostSeoForm] Greška pri učitavanju SEO forme", error, { postId: req.params.postId, userId: req.session?.user?.id });
    next(error);
  }
}

export async function updatePostSeo(req, res, next) {
  try {
    const { postId } = req.params;

    if (req.validationErrors) {
      logWarn(`[updatePostSeo] Validacione greške za postId=${postId}`, { validationErrors: req.validationErrors, userId: req.session?.user?.id });
      return flashAndRedirect(req, res, "error", Object.values(req.validationErrors).join(", "), `/admin/blog/${postId}/seo`);
    }

    const seo = {
      title: req.body.seoTitle || "",
      description: req.body.seoDescription || "",
      keywords: Array.isArray(req.body.seoKeywords)
        ? req.body.seoKeywords.filter(Boolean)
        : (req.body.seoKeywords || "").split(",").map((k) => k.trim()).filter(Boolean),
    };

    const updated = await postService.updatePostSeo(postId, seo);
    logInfo(`[updatePostSeo] SEO posta #${postId} ažuriran`, { postId, adminId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "POST_SEO_UPDATED",
      entity: { type: "Post", id: postId },
      req,
      success: true,
    });

    return flashAndRedirect(req, res, "success", "SEO podaci su uspešno ažurirani", `/admin/blog/detalji/${updated.id}`);
  } catch (error) {
    logError("[updatePostSeo] Greška pri ažuriranju SEO podataka", error, { postId: req.params.postId, userId: req.session?.user?.id });
    const { statusCode, message } = normalizeError(error);
    if (statusCode) {
      return flashAndRedirect(req, res, "error", message, `/admin/blog/detalji/${req.params.postId}`);
    }
    next(error);
  }
}

export async function deletePost(req, res, next) {
  try {
    const { postId } = req.params;
    // Snapshot before the delete - nothing left to read once deletePostById returns.
    const existing = await postService.getPostForEdit(postId).catch(() => null);
    await postService.deletePostById(postId);
    logInfo(`[deletePost] Post #${postId} obrisan`, { postId, adminId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "POST_DELETED",
      entity: { type: "Post", id: postId },
      changes: { naslov: { old: existing?.naslov || existing?.title || null, new: null } },
      req,
      success: true,
    });
    return flashAndRedirect(req, res, "success", "Post je uspešno obrisan", "/admin/blog");
  } catch (error) {
    logError("[deletePost] Greška pri brisanju posta", error, { postId: req.params.postId, userId: req.session?.user?.id });
    const { statusCode, message } = normalizeError(error);
    if (statusCode) {
      return flashAndRedirect(req, res, "error", message, "/admin/blog");
    }
    next(error);
  }
}

// Block-editor uploads (see post.routes.js). processUpload() runs first and sets req.uploadedFile;
// an image comes back as { img, imgThumb, ... }, a video as { url, thumbnail, title }.
export function uploadPostImage(req, res) {
  if (!req.uploadedFile || !req.uploadedFile.img) {
    return res.status(400).json({ success: false, message: "Izaberite sliku (JPG, PNG, WEBP ili AVIF)." });
  }
  logInfo("[uploadPostImage] Slika za blok otpremljena", { path: req.uploadedFile.img, adminId: req.session?.user?.id });
  return res.status(201).json({ success: true, data: req.uploadedFile });
}

export function uploadPostVideo(req, res) {
  if (!req.uploadedFile || !req.uploadedFile.url) {
    return res.status(400).json({ success: false, message: "Izaberite video fajl (MP4 ili WEBM)." });
  }
  logInfo("[uploadPostVideo] Video za blok otpremljen", { path: req.uploadedFile.url, adminId: req.session?.user?.id });
  return res.status(201).json({ success: true, data: req.uploadedFile });
}

export default {
  uploadPostImage,
  uploadPostVideo,
  listPosts,
  postDetails,
  newPostForm,
  editPostForm,
  createPost,
  updatePost,
  updatePostStatus,
  editPostSeoForm,
  updatePostSeo,
  deletePost,
};