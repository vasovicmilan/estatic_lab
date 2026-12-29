import { body } from "express-validator";
import { collectValidationErrors } from "./collect-validation-errors.js";
import { mongoIdParamValidator } from "./helpers/common.validator.js";

export const validatePaymentCreate = [
  body("kind").optional().isIn(["payment", "refund"]).withMessage("Neispravna vrsta unosa"),
  body("amount").isFloat({ min: 0.01, max: 100000000 }).withMessage("Iznos mora biti veći od 0"),
  body("method").isString().notEmpty().withMessage("Izaberite način plaćanja"),
  body("paidAt").optional({ values: "falsy" }).isISO8601().withMessage("Neispravan datum uplate"),
  body("note").optional().trim().isLength({ max: 300 }).withMessage("Napomena može imati najviše 300 karaktera"),
  collectValidationErrors,
];

export const validatePaymentVoid = [
  body("reason").optional().trim().isLength({ max: 300 }).withMessage("Razlog može imati najviše 300 karaktera"),
  collectValidationErrors,
];

export const validatePaymentId = mongoIdParamValidator("paymentId", "uplate");

export default { validatePaymentCreate, validatePaymentVoid, validatePaymentId };
