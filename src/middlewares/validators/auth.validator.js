import { body, param } from "express-validator";
import { collectValidationErrors } from "./collect-validation-errors.js";
import { getPasswordProblem } from "../../utils/password-policy.util.js";

// Pravila za novu lozinku (min. dužina, malo i veliko slovo, broj, najviše 72 bajta) žive u
// utils/password-policy.util.js; poruka navodi sva pravila koja lozinka krši.
const passwordPolicy = (value) => {
  const problem = getPasswordProblem(value);
  if (problem) throw new Error(problem);
  return true;
};

export const validateRegister = [
  body("email")
    .trim()
    .notEmpty().withMessage("Email je obavezan")
    .isEmail().withMessage("Neispravan email format")
    .normalizeEmail({ gmail_remove_dots: false }),

  body("password")
    .notEmpty().withMessage("Lozinka je obavezna").bail()
    .custom(passwordPolicy),

  body("passwordConfirm")
    .notEmpty().withMessage("Potvrda lozinke je obavezna")
    .custom((value, { req }) => {
      if (value !== req.body.password) throw new Error("Lozinke se ne poklapaju");
      return true;
    }),

  body("firstName")
    .trim()
    .notEmpty().withMessage("Ime je obavezno")
    .isLength({ min: 2, max: 50 }).withMessage("Ime mora imati između 2 i 50 karaktera"),

  body("lastName")
    .trim()
    .notEmpty().withMessage("Prezime je obavezno")
    .isLength({ min: 2, max: 50 }).withMessage("Prezime mora imati između 2 i 50 karaktera"),

  body("phone")
    .optional({ values: "falsy" })
    .trim()
    .isLength({ max: 30 }).withMessage("Telefon nije validan"),

  collectValidationErrors,
];

export const validateLogin = [
  body("email")
    .trim()
    .notEmpty().withMessage("Email je obavezan")
    .isEmail().withMessage("Neispravan email format")
    .normalizeEmail({ gmail_remove_dots: false }),

  body("password")
    .notEmpty().withMessage("Lozinka je obavezna"),

  collectValidationErrors,
];

export const validateRequestPasswordReset = [
  body("email")
    .trim()
    .notEmpty().withMessage("Email je obavezan")
    .isEmail().withMessage("Neispravan email format")
    .normalizeEmail({ gmail_remove_dots: false }),

  collectValidationErrors,
];

export const validateResetPassword = [
  param("token")
    .notEmpty().withMessage("Token je obavezan"),

  body("newPassword")
    .notEmpty().withMessage("Lozinka je obavezna").bail()
    .custom(passwordPolicy),

  body("confirmPassword")
    .notEmpty().withMessage("Potvrda lozinke je obavezna")
    .custom((value, { req }) => {
      if (value !== req.body.newPassword) throw new Error("Lozinke se ne poklapaju");
      return true;
    }),

  collectValidationErrors,
];

export const validateChangePassword = [
  body("oldPassword")
    .notEmpty().withMessage("Trenutna lozinka je obavezna"),

  body("newPassword")
    .notEmpty().withMessage("Nova lozinka je obavezna").bail()
    .custom(passwordPolicy),

  body("confirmPassword")
    .notEmpty().withMessage("Potvrda lozinke je obavezna")
    .custom((value, { req }) => {
      if (value !== req.body.newPassword) throw new Error("Lozinke se ne poklapaju");
      return true;
    }),

  collectValidationErrors,
];

// Same shape as validateResetPassword's password fields (password policy, confirm
// match) - no oldPassword field, since this is only reachable when the account
// has none yet (see user.service.js's setPassword).
export const validateSetPassword = [
  body("newPassword")
    .notEmpty().withMessage("Lozinka je obavezna").bail()
    .custom(passwordPolicy),

  body("confirmPassword")
    .notEmpty().withMessage("Potvrda lozinke je obavezna")
    .custom((value, { req }) => {
      if (value !== req.body.newPassword) throw new Error("Lozinke se ne poklapaju");
      return true;
    }),

  collectValidationErrors,
];

export const validateDeactivateAccount = [
  body("password")
    .optional({ values: "falsy" }),

  collectValidationErrors,
];

export const validateResendVerification = [
  body("email")
    .trim()
    .notEmpty().withMessage("Email je obavezan")
    .isEmail().withMessage("Neispravan email format")
    .normalizeEmail({ gmail_remove_dots: false }),

  collectValidationErrors,
];

export default {
  validateRegister,
  validateLogin,
  validateRequestPasswordReset,
  validateResetPassword,
  validateChangePassword,
  validateSetPassword,
  validateDeactivateAccount,
  validateResendVerification,
};