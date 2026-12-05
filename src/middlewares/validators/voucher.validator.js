import { body } from "express-validator";
import { collectValidationErrors } from "./collect-validation-errors.js";
import { mongoIdParamValidator } from "./helpers/common.validator.js";

const money = (field, label, { min = 0, required = true } = {}) => {
  const chain = body(field).trim();
  return (required ? chain.notEmpty().withMessage(`${label} je obavezan`) : chain.optional({ values: "falsy" }))
    .isFloat({ min, max: 10000000 })
    .withMessage(`${label} mora biti broj između ${min} i 10.000.000`)
    .toFloat();
};

// the form fields that only make sense for one kind (services / amount) are checked in voucher.service.js,
// where the rule "service OR amount" lives next to the code that mints the coupon
export const validateVoucherForm = [
  body("recipientEmail")
    .trim()
    .notEmpty().withMessage("Email primaoca je obavezan")
    .isEmail().withMessage("Neispravan email format")
    .normalizeEmail({ gmail_remove_dots: false }),
  body("recipientName").optional({ values: "falsy" }).trim().isLength({ max: 80 }).withMessage("Ime primaoca može imati najviše 80 karaktera"),
  body("buyerName").optional({ values: "falsy" }).trim().isLength({ max: 80 }).withMessage("Ime kupca može imati najviše 80 karaktera"),
  body("message").optional({ values: "falsy" }).trim().isLength({ max: 300 }).withMessage("Poruka može imati najviše 300 karaktera"),
  body("kind").isIn(["service", "amount"]).withMessage("Izaberite tip vaučera"),
  body("services").optional({ values: "falsy" }).custom((v) => (Array.isArray(v) ? v : [v]).every((id) => /^[a-f\d]{24}$/i.test(String(id)))).withMessage("Neispravna usluga"),
  money("amount", "Iznos vaučera", { min: 1, required: false }),
  money("amountPaid", "Uplaćeni iznos", { min: 0 }),
  body("paymentNote").optional({ values: "falsy" }).trim().isLength({ max: 200 }).withMessage("Napomena o uplati može imati najviše 200 karaktera"),
  body("validUntil").optional({ values: "falsy" }).isISO8601().withMessage("Neispravan datum isteka"),
  collectValidationErrors,
];

export const validateVoucherCancel = [
  body("note").optional({ values: "falsy" }).trim().isLength({ max: 200 }).withMessage("Napomena može imati najviše 200 karaktera"),
  collectValidationErrors,
];

export const validateVoucherId = mongoIdParamValidator("voucherId", "vaučera");

export default { validateVoucherForm, validateVoucherCancel, validateVoucherId };
