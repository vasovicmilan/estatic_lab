import { body, param } from "express-validator";
import { collectValidationErrors } from "./collect-validation-errors.js";
import { mongoIdParamValidator, isPhoneNumber } from "./helpers/common.validator.js";
import { CLUB_PAYMENT_METHODS } from "../../models/club-payment.model.js";
import { CLUB_EVENT_TYPES, CLUB_EVENT_VISIBILITY } from "../../models/club-event.model.js";

const amount = body("amountPaid").optional({ values: "falsy" }).isFloat({ min: 0, max: 10000000 }).withMessage("Neispravan uplaćeni iznos");
const method = body("method").optional({ values: "falsy" }).isIn(CLUB_PAYMENT_METHODS).withMessage("Nepoznat način uplate");

export const validateClubCard = [
  body("userId").isMongoId().withMessage("Izaberite korisnika"),
  body("referredById").isMongoId().withMessage("Izaberite ko je doveo člana"),
  body("planId").optional({ values: "falsy" }).isMongoId().withMessage("Neispravan plan"),
  amount,
  method,
  body("notes").optional({ values: "falsy" }).trim().isLength({ max: 300 }).withMessage("Napomena može imati najviše 300 karaktera"),
  collectValidationErrors,
];

export const validateStaffMember = [
  body("email").trim().notEmpty().withMessage("Email je obavezan").isEmail().withMessage("Neispravan email format"),
  body("firstName").trim().isLength({ min: 2, max: 50 }).withMessage("Ime mora imati između 2 i 50 karaktera"),
  body("lastName").trim().isLength({ min: 2, max: 50 }).withMessage("Prezime mora imati između 2 i 50 karaktera"),
  body("phone").trim().custom((v) => /^\+?[\d\s/().-]{8,20}$/.test(v) && v.replace(/\D/g, "").length >= 8).withMessage("Unesite ispravan broj telefona"),
  body("referredById").optional({ values: "falsy" }).isMongoId().withMessage("Neispravan izbor"),
  body("planId").optional({ values: "falsy" }).isMongoId().withMessage("Neispravan plan"),
  method,
  body("notes").optional({ values: "falsy" }).trim().isLength({ max: 300 }).withMessage("Napomena može imati najviše 300 karaktera"),
  collectValidationErrors,
];

export const validateClubPayment = [body("planId").isMongoId().withMessage("Izaberite plan"), amount, method, collectValidationErrors];

export const validateClubStatus = [body("status").isIn(["active", "paused"]).withMessage("Nepoznat status"), collectValidationErrors];

export const validateClubPlan = [
  body("name").trim().notEmpty().withMessage("Naziv je obavezan").isLength({ max: 80 }).withMessage("Naziv može imati najviše 80 karaktera"),
  body("description").optional().isString().trim().isLength({ max: 1500 }).withMessage("Opis može imati najviše 1500 karaktera"),
  body("price").isFloat({ min: 0, max: 10000000 }).withMessage("Neispravna cena"),
  body("visits").isInt({ min: 1, max: 1000 }).withMessage("Broj dolazaka mora biti od 1 do 1000"),
  body("validDays").optional({ values: "falsy" }).isInt({ min: 1, max: 3650 }).withMessage("Rok mora biti od 1 do 3650 dana"),
  collectValidationErrors,
];

export const validateCardId = mongoIdParamValidator("cardId", "kartice");
export const validatePaymentId = mongoIdParamValidator("paymentId", "uplate");
export const validateAttendanceId = mongoIdParamValidator("attendanceId", "dolaska");
export const validatePlanId = mongoIdParamValidator("planId", "plana");

export const validateClubEvent = [
  body("name").trim().notEmpty().withMessage("Naziv je obavezan").isLength({ max: 120 }).withMessage("Naziv može imati najviše 120 karaktera"),
  body("type").isIn(CLUB_EVENT_TYPES).withMessage("Nepoznat tip događaja"),
  body("visibility").isIn(CLUB_EVENT_VISIBILITY).withMessage("Nepoznata vidljivost"),
  body("categoryId").optional({ values: "falsy" }).isMongoId().withMessage("Neispravna kategorija"),
  body("durationMinutes").isInt({ min: 15, max: 1440 }).withMessage("Trajanje mora biti od 15 do 1440 minuta"),
  body("capacity").isInt({ min: 1, max: 1000 }).withMessage("Broj mesta mora biti od 1 do 1000"),
  body("price").optional({ values: "falsy" }).isFloat({ min: 0, max: 10000000 }).withMessage("Neispravna cena"),
  body("shortDescription").optional({ values: "falsy" }).isLength({ max: 250 }).withMessage("Kratak opis može imati najviše 250 karaktera"),
  body("description").optional({ values: "falsy" }).isLength({ max: 5000 }).withMessage("Opis može imati najviše 5000 karaktera"),
  collectValidationErrors,
];

const hostRules = [
  // the multiselect also posts an empty "hosts" value, dropped here
  body("hosts").customSanitizer((value) => [value ?? []].flat().filter(Boolean)),
  body("hosts").isArray({ max: 20 }).withMessage("Neispravan izbor domaćina"),
  body("hosts.*").isMongoId().withMessage("Neispravan domaćin"),
];

export const validateClubSessions = [
  body("startsAt").matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/).withMessage("Unesite datum i vreme"),
  body("capacity").optional({ values: "falsy" }).isInt({ min: 1, max: 1000 }).withMessage("Broj mesta mora biti od 1 do 1000"),
  body("repeatWeeks").optional({ values: "falsy" }).isInt({ min: 1, max: 26 }).withMessage("Ponavljanje je od 1 do 26 nedelja"),
  ...hostRules,
  collectValidationErrors,
];

export const validateStaffSessions = [
  body("eventId").isMongoId().withMessage("Izaberite događaj"),
  body("startsAt").matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/).withMessage("Unesite datum i vreme"),
  body("capacity").optional({ values: "falsy" }).isInt({ min: 1, max: 1000 }).withMessage("Broj mesta mora biti od 1 do 1000"),
  body("repeatWeeks").optional({ values: "falsy" }).isInt({ min: 1, max: 26 }).withMessage("Ponavljanje je od 1 do 26 nedelja"),
  collectValidationErrors,
];

export const validateClubHosts = [...hostRules, collectValidationErrors];

export const validateClubAttendance = [amount, method, collectValidationErrors];

export const validateClubMember = [body("cardId").isMongoId().withMessage("Izaberite člana"), collectValidationErrors];

// a signed-in person is taken from the account; only a guest fills in the form
const guest = (value, { req }) => !req.session?.user;

export const validateClubSignUp = [
  body("firstName").if(guest).trim().isLength({ min: 2, max: 50 }).withMessage("Ime mora imati između 2 i 50 karaktera"),
  body("lastName").if(guest).trim().isLength({ min: 2, max: 50 }).withMessage("Prezime mora imati između 2 i 50 karaktera"),
  body("email").if(guest).trim().isEmail().withMessage("Neispravan email").normalizeEmail({ gmail_remove_dots: false }),
  body("phone").if(guest).trim().custom(isPhoneNumber).withMessage("Unesite ispravan broj telefona"),
  body("consent").if(guest).equals("true").withMessage("Morate prihvatiti politiku privatnosti"),
  collectValidationErrors,
];

export const validateEventId = mongoIdParamValidator("eventId", "događaja");
export const validateSessionId = mongoIdParamValidator("sessionId", "termina");
export const validateRegistrationId = mongoIdParamValidator("registrationId", "prijave");
export const validateCancelToken = [param("token").isHexadecimal().isLength({ min: 48, max: 48 }).withMessage("Neispravan link"), collectValidationErrors];

export const validateClubCardEdit = [
  body("notes").optional({ values: "falsy" }).trim().isLength({ max: 300 }).withMessage("Napomena može imati najviše 300 karaktera"),
  body("status").isIn(["active", "paused"]).withMessage("Nepoznat status"),
  body("referredById").optional({ values: "falsy" }).isMongoId().withMessage("Neispravan izbor"),
  collectValidationErrors,
];

export const validateClubPaymentEdit = [
  body("amountPaid").isFloat({ min: 0, max: 10000000 }).withMessage("Neispravan uplaćeni iznos"),
  body("method").isIn(CLUB_PAYMENT_METHODS).withMessage("Nepoznat način uplate"),
  collectValidationErrors,
];

export const validateClubSessionEdit = [
  body("startsAt").matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/).withMessage("Unesite datum i vreme"),
  body("capacity").isInt({ min: 1, max: 1000 }).withMessage("Broj mesta mora biti od 1 do 1000"),
  ...hostRules,
  collectValidationErrors,
];
