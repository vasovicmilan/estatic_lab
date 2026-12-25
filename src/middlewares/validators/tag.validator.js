import { body } from "express-validator";
import { ENABLED_CATEGORY_DOMAINS } from "../../utils/category-domains.util.js";
import { collectValidationErrors } from "./collect-validation-errors.js";
import { slugField, booleanishField, mongoIdParamValidator } from "./helpers/common.validator.js";

export const validateTagCreate = [
  body("name")
    .trim()
    .notEmpty().withMessage("Naziv taga je obavezan")
    .isLength({ min: 2, max: 50 }).withMessage("Naziv mora imati između 2 i 50 karaktera"),

  slugField(true),

  body("domain")
    .trim()
    .notEmpty().withMessage("Domen je obavezan")
    .isIn(ENABLED_CATEGORY_DOMAINS).withMessage(`Domen mora biti jedan od: ${ENABLED_CATEGORY_DOMAINS.join(", ")}`),

  booleanishField("isActive"),

  collectValidationErrors,
];

export const validateTagUpdate = [
  body("name")
    .optional()
    .trim()
    .isLength({ min: 2, max: 50 }).withMessage("Naziv mora imati između 2 i 50 karaktera"),

  slugField(false),

  body("domain")
    .optional()
    .isIn(ENABLED_CATEGORY_DOMAINS).withMessage(`Domen mora biti jedan od: ${ENABLED_CATEGORY_DOMAINS.join(", ")}`),

  booleanishField("isActive"),

  collectValidationErrors,
];

export const validateTagId = mongoIdParamValidator("tagId", "taga");

export default { validateTagCreate, validateTagUpdate, validateTagId };