import { body } from "express-validator";
import { collectValidationErrors } from "./collect-validation-errors.js";
import { mongoIdParamValidator } from "./helpers/common.validator.js";
import { isVoucherTopic, parseVoucherAmount, VOUCHER_KINDS, VOUCHER_PAYMENTS } from "../../utils/voucher-request.util.js";
import { isClubTopic, hasClubChoice, CLUB_INTEREST_OPTIONS, CLUB_TIME_OPTIONS } from "../../utils/club-request.util.js";

// the extra poklon-vaučer fields only matter when the contact topic is "Poklon vaučer"
const whenVoucher = (value, { req }) => isVoucherTopic(req.body?.topic);

export const validateContactCreate = [
  body("firstName")
    .trim()
    .notEmpty().withMessage("Ime je obavezno")
    .isLength({ min: 2, max: 50 }).withMessage("Ime mora imati između 2 i 50 karaktera"),

  body("lastName")
    .trim()
    .notEmpty().withMessage("Prezime je obavezno")
    .isLength({ min: 2, max: 50 }).withMessage("Prezime mora imati između 2 i 50 karaktera"),

  body("email")
    .trim()
    .notEmpty().withMessage("Email je obavezan")
    .isEmail().withMessage("Neispravan email format")
    .normalizeEmail({ gmail_remove_dots: false }),

  body("phone")
    .optional({ values: "falsy" })
    .trim()
    .isLength({ max: 30 }).withMessage("Telefon nije validan"),

  body("topic")
    .optional()
    .trim()
    .isLength({ max: 150 }).withMessage("Tema može imati najviše 150 karaktera"),

  // for a voucher request the details below replace the free-text message, so it is optional there
  body("message")
    .if((value, { req }) => !isVoucherTopic(req.body?.topic) && !hasClubChoice(req.body))
    .trim()
    .notEmpty().withMessage("Poruka je obavezna")
    .isLength({ min: 10, max: 5000 }).withMessage("Poruka mora imati između 10 i 5000 karaktera"),
  body("message")
    .if((value, { req }) => isVoucherTopic(req.body?.topic) || hasClubChoice(req.body))
    .optional({ values: "falsy" })
    .trim()
    .isLength({ max: 5000 }).withMessage("Poruka može imati najviše 5000 karaktera"),
  body("clubInterest")
    .if((value, { req }) => isClubTopic(req.body?.topic))
    .optional({ values: "falsy" })
    .isIn(CLUB_INTEREST_OPTIONS.map((o) => o.value)).withMessage("Izaberite šta vas zanima"),
  body("clubTime")
    .if((value, { req }) => isClubTopic(req.body?.topic))
    .optional({ values: "falsy" })
    .isIn(CLUB_TIME_OPTIONS.map((o) => o.value)).withMessage("Neispravan termin"),

  body("voucherKind").if(whenVoucher).isIn(VOUCHER_KINDS).withMessage("Izaberite vrstu vaučera"),
  body("voucherService")
    .if(whenVoucher)
    .if((value, { req }) => req.body?.voucherKind === "service")
    .trim().notEmpty().withMessage("Izaberite uslugu").isLength({ max: 150 }).withMessage("Naziv usluge je predugačak"),
  body("voucherAmount")
    .if(whenVoucher)
    .if((value, { req }) => req.body?.voucherKind === "amount")
    .custom((value) => {
      const n = parseVoucherAmount(value);
      return n !== null && n >= 500 && n <= 200000;
    }).withMessage("Iznos mora biti između 500 i 200.000 RSD"),
  body("voucherRecipientEmail")
    .if(whenVoucher)
    .trim().notEmpty().withMessage("Email primaoca je obavezan").isEmail().withMessage("Neispravan email primaoca"),
  body("voucherRecipientName").if(whenVoucher).optional({ values: "falsy" }).trim().isLength({ max: 100 }).withMessage("Ime primaoca je predugačko"),
  body("voucherFrom").if(whenVoucher).optional({ values: "falsy" }).trim().isLength({ max: 100 }).withMessage("Potpis je predugačak"),
  body("voucherNote").if(whenVoucher).optional({ values: "falsy" }).trim().isLength({ max: 300 }).withMessage("Poruka na vaučeru može imati najviše 300 karaktera"),
  body("voucherPayment").if(whenVoucher).isIn(VOUCHER_PAYMENTS).withMessage("Izaberite način uplate"),

  body("consent")
    .custom((value) => value === true || value === "true" || value === "on")
    .withMessage("Morate prihvatiti uslove korišćenja"),

  collectValidationErrors,
];

export const validateContactStatus = [
  body("status")
    .trim()
    .notEmpty().withMessage("Status je obavezan")
    .isIn(["new", "read", "replied", "archived"]).withMessage("Status mora biti: new, read, replied ili archived"),

  collectValidationErrors,
];

export const validateContactId = mongoIdParamValidator("contactId", "poruke");

export default { validateContactCreate, validateContactStatus, validateContactId };