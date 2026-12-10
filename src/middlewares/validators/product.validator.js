import { body } from "express-validator";
import { collectValidationErrors } from "./collect-validation-errors.js";
import { requireImageDescIfUploaded } from "./helpers/image-desc.validator.js";
import { isJsonArrayOrArray, isArrayOrString, slugField, booleanishField, mongoIdParamValidator, contentBlocksHaveSafeUrls } from "./helpers/common.validator.js";

// Phase 1 - bare minimum, just enough to get a row in the DB.
export const validateProductStep1 = [
  body("name")
    .trim()
    .notEmpty().withMessage("Naziv proizvoda je obavezan")
    .isLength({ min: 2, max: 150 }).withMessage("Naziv mora imati između 2 i 150 karaktera"),

  body("sku")
    .trim()
    .notEmpty().withMessage("SKU je obavezan")
    .isLength({ min: 2, max: 60 }).withMessage("SKU mora imati između 2 i 60 karaktera"),

  slugField(true),

  collectValidationErrors,
];

// Phase 2 - variations (the one thing still required to eventually publish), plus
// categories/tags/descriptions/main image/gallery/video.
export const validateProductDetailsMediaStep = [
  body("variations")
    .notEmpty().withMessage("Proizvod mora imati bar jednu varijantu")
    .custom(isJsonArrayOrArray).withMessage("Varijante nisu u ispravnom formatu"),

  body("categories")
    .optional()
    .custom(isArrayOrString).withMessage("Neispravne kategorije"),

  body("tags")
    .optional()
    .custom(isArrayOrString).withMessage("Neispravni tagovi"),

  body("shortDescription")
    .optional()
    .trim()
    .isLength({ max: 300 }).withMessage("Kratak opis može imati najviše 300 karaktera"),

  body("longDescription")
    .optional()
    .custom(contentBlocksHaveSafeUrls).withMessage("Link u sadržaju mora koristiti dozvoljenu šemu (http, https, mailto, tel ili relativnu putanju)"),

  body("imageDesc")
    .custom(requireImageDescIfUploaded((req) => req.uploadedFiles?.productImage)),

  collectValidationErrors,
];

// Phase 3 - SEO + remaining optional bits, plus the publish toggle.
export const validateProductSeoPublishStep = [
  body("seoKeywordsCsv")
    .optional(),

  body("relatedProducts")
    .optional()
    .custom(isArrayOrString).withMessage("Neispravni povezani proizvodi"),

  body("crossSellProducts")
    .optional()
    .custom(isArrayOrString).withMessage("Neispravna lista „Uz ovo ide“"),

  body("relatedServices")
    .optional()
    .custom(isArrayOrString).withMessage("Neispravne povezane usluge"),

  body("faq")
    .optional()
    .custom(isJsonArrayOrArray).withMessage("FAQ nije u ispravnom formatu"),

  body("brand")
    .optional()
    .isString().isLength({ max: 100 }).withMessage("Brend može imati najviše 100 karaktera"),

  body("shippingClass")
    .optional()
    .isIn(["standard", "freight"]).withMessage("Način dostave mora biti 'standard' ili 'freight'"),

  booleanishField("isActive", true),

  collectValidationErrors,
];

// Kept for the existing single-shot edit flow (PUT /:productId).
export const validateProductUpdate = [
  body("name")
    .optional()
    .trim()
    .isLength({ min: 2, max: 150 }).withMessage("Naziv mora imati između 2 i 150 karaktera"),

  body("sku")
    .optional()
    .trim()
    .isLength({ min: 2, max: 60 }).withMessage("SKU mora imati između 2 i 60 karaktera"),

  slugField(false),

  body("categories")
    .optional()
    .custom(isArrayOrString).withMessage("Neispravne kategorije"),

  body("tags")
    .optional()
    .custom(isArrayOrString).withMessage("Neispravni tagovi"),

  body("longDescription")
    .optional()
    .custom(contentBlocksHaveSafeUrls).withMessage("Link u sadržaju mora koristiti dozvoljenu šemu (http, https, mailto, tel ili relativnu putanju)"),

  body("relatedProducts")
    .optional()
    .custom(isArrayOrString).withMessage("Neispravni povezani proizvodi"),

  body("crossSellProducts")
    .optional()
    .custom(isArrayOrString).withMessage("Neispravna lista „Uz ovo ide“"),

  body("relatedServices")
    .optional()
    .custom(isArrayOrString).withMessage("Neispravne povezane usluge"),

  body("faq")
    .optional()
    .custom(isJsonArrayOrArray).withMessage("FAQ nije u ispravnom formatu"),

  body("variations")
    .optional()
    .custom(isJsonArrayOrArray).withMessage("Varijante nisu u ispravnom formatu"),

  body("brand")
    .optional()
    .isString().isLength({ max: 100 }).withMessage("Brend može imati najviše 100 karaktera"),

  body("shippingClass")
    .optional()
    .isIn(["standard", "freight"]).withMessage("Način dostave mora biti 'standard' ili 'freight'"),

  booleanishField("isActive", true),

  body("imageDesc")
    .custom(requireImageDescIfUploaded((req) => req.uploadedFiles?.productImage)),

  collectValidationErrors,
];

export const validateProductSeo = [
  body("seoKeywords")
    .optional(),
  collectValidationErrors,
];

export const validateProductId = mongoIdParamValidator("productId", "proizvoda");

export default {
  validateProductStep1,
  validateProductDetailsMediaStep,
  validateProductSeoPublishStep,
  validateProductUpdate,
  validateProductSeo,
  validateProductId,
};