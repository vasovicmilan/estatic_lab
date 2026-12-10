import { Router } from "express";
import * as DeactivateController from "../../../controllers/web/admin/deactivate.controller.js";
import * as PostController from "../../../controllers/web/admin/blog/post.controller.js";
import {
  validatePostCreate,
  validatePostUpdate,
  validatePostStatus,
  validatePostSeo,
  validatePostId,
} from "../../../middlewares/validators/post.validator.js";
import { validateSearch } from "../../../middlewares/validators/search.validator.js";
import { csrfAfterMulter } from "../../../config/csrf.config.js";
import { processMultipleUploads, processUpload } from "../../../config/multer.config.js";

const router = Router();

const postUploads = processMultipleUploads([
  { name: "coverImage", maxCount: 1, type: "posts" },
  { name: "gallery", maxCount: 10, type: "posts" },
]);

router.get("/", validateSearch, PostController.listPosts);

// Upload for the content-block editor (admin-content-blocks.js): an image block's file picker and a
// video block's file picker post here, get { img... } / { url, thumbnail, title } back and fill the
// block's fields. Registered before the "/:postId" routes; csrfAfterMulter reads the token from the
// multipart body, same as the campaign editor's /otpremi-sliku.
router.post("/otpremi-sliku", ...processUpload("image", "posts"), csrfAfterMulter, PostController.uploadPostImage);
router.post("/otpremi-video", ...processUpload("video", "posts"), csrfAfterMulter, PostController.uploadPostVideo);
router.get("/dodavanje", PostController.newPostForm);
router.get("/detalji/:postId", validatePostId, PostController.postDetails);
router.get("/izmena/:postId", validatePostId, PostController.editPostForm);
router.get("/:postId/seo", validatePostId, PostController.editPostSeoForm);

router.post(
  "/",
  ...postUploads,
  csrfAfterMulter,
  validatePostCreate,
  PostController.createPost
);

router.put(
  "/:postId",
  validatePostId,
  ...postUploads,
  csrfAfterMulter,
  validatePostUpdate,
  PostController.updatePost
);

router.put("/:postId/status", validatePostId, validatePostStatus, PostController.updatePostStatus);
router.put("/:postId/seo", validatePostId, validatePostSeo, PostController.updatePostSeo);

// reversible removal for roles that may not hard-delete (delete itself is admin-only)
router.put("/:postId/arhiviranje", validatePostId, DeactivateController.archivePost);

router.delete("/:postId", validatePostId, PostController.deletePost);

export default router;
