import { body } from "express-validator";
import { collectValidationErrors } from "./collect-validation-errors.js";
import { requireImageDescIfUploaded } from "./helpers/image-desc.validator.js";
import { isJsonArrayOrArray, slugField, booleanishField, mongoIdParamValidator } from "./helpers/common.validator.js";

export const validatePackageCreate = [
  body("name")
    .trim()
    .notEmpty().withMessage("Naziv paketa je obavezan")
    .isLength({ min: 2, max: 150 }).withMessage("Naziv mora imati između 2 i 150 karaktera"),

  slugField(true),

  body("description")
    .trim()
    .notEmpty().withMessage("Opis je obavezan"),

  body("items")
    .notEmpty().withMessage("Paket mora sadržati bar jednu uslugu")
    .custom(isJsonArrayOrArray).withMessage("Stavke paketa nisu u ispravnom formatu"),

  body("totalPrice")
    .notEmpty().withMessage("Cena je obavezna")
    .isFloat({ min: 0 }).withMessage("Cena mora biti pozitivan broj"),

  body("basePrice")
    .optional({ values: "falsy" })
    .isFloat({ min: 0 }).withMessage("Stara cena mora biti pozitivan broj"),

  body("totalPriceEur")
    .optional({ values: "falsy" })
    .isFloat({ min: 0 }).withMessage("Cena u evrima mora biti pozitivan broj"),

  body("basePriceEur")
    .optional({ values: "falsy" })
    .isFloat({ min: 0 }).withMessage("Stara cena u evrima mora biti pozitivan broj")
    .custom((value, { req }) => !!req.body.totalPriceEur).withMessage("Stara cena u evrima traži i cenu u evrima"),

  booleanishField("isBest", true),

  booleanishField("isActive", true),

  body("imageDesc")
    .custom(requireImageDescIfUploaded((req) => req.uploadedFiles?.packageImage)),

  collectValidationErrors,
];

export const validatePackageUpdate = [
  body("name")
    .optional()
    .trim()
    .isLength({ min: 2, max: 150 }).withMessage("Naziv mora imati između 2 i 150 karaktera"),

  slugField(false),

  body("items")
    .optional()
    .custom(isJsonArrayOrArray).withMessage("Stavke paketa nisu u ispravnom formatu"),

  body("totalPrice")
    .optional()
    .isFloat({ min: 0 }).withMessage("Cena mora biti pozitivan broj"),

  body("totalPriceEur")
    .optional({ values: "falsy" })
    .isFloat({ min: 0 }).withMessage("Cena u evrima mora biti pozitivan broj"),

  body("basePriceEur")
    .optional({ values: "falsy" })
    .isFloat({ min: 0 }).withMessage("Stara cena u evrima mora biti pozitivan broj")
    .custom((value, { req }) => !!req.body.totalPriceEur).withMessage("Stara cena u evrima traži i cenu u evrima"),

  booleanishField("isActive", true),

  body("imageDesc")
    .custom(requireImageDescIfUploaded((req) => req.uploadedFiles?.packageImage)),

  collectValidationErrors,
];

// SEO forma šalje jedno tekstualno polje (ključne reči odvojene zarezom);
// parsiranje/čišćenje radi utils/seo-keywords.util.js u kontroleru.
export const validatePackageSeo = [
  body("seoKeywordsCsv").optional().isString().withMessage("Ključne reči nisu u ispravnom formatu").isLength({ max: 500 }).withMessage("Ključne reči mogu imati najviše 500 karaktera"),
  body("seoTitle").optional().isString().withMessage("SEO naslov nije u ispravnom formatu").trim().isLength({ max: 70 }).withMessage("SEO naslov može imati najviše 70 karaktera"),
  body("seoDescription").optional().isString().withMessage("SEO opis nije u ispravnom formatu").trim().isLength({ max: 170 }).withMessage("SEO opis može imati najviše 170 karaktera"),
  collectValidationErrors,
];

export const validatePackageId = mongoIdParamValidator("packageId", "paketa");

export default { validatePackageCreate, validatePackageUpdate, validatePackageSeo, validatePackageId };