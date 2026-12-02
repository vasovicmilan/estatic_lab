import { body, param } from "express-validator";
import { collectValidationErrors } from "./collect-validation-errors.js";
import { TIME_OFF_REASONS } from "../../models/employee-time-off.model.js";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const validateTimeOffCreate = [
  body("employeeId").optional({ values: "falsy" }).isMongoId().withMessage("Neispravan zaposleni"),
  body("dateFrom").matches(DATE_RE).withMessage("Izaberite datum početka"),
  body("dateTo").optional({ values: "falsy" }).matches(DATE_RE).withMessage("Neispravan datum završetka"),
  body("timeFrom").optional({ values: "falsy" }).matches(TIME_RE).withMessage("Neispravno vreme početka"),
  body("timeTo").optional({ values: "falsy" }).matches(TIME_RE).withMessage("Neispravno vreme završetka"),
  body("reason").optional({ values: "falsy" }).isIn(TIME_OFF_REASONS).withMessage("Neispravan razlog"),
  body("note").optional({ values: "falsy" }).isString().isLength({ max: 300 }).withMessage("Napomena može imati najviše 300 karaktera"),
  collectValidationErrors,
];

export const validateTimeOffId = [param("timeOffId").isMongoId().withMessage("Neispravan ID"), collectValidationErrors];
