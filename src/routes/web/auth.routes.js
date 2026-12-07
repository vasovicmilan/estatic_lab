import { Router } from "express";
import * as AuthController from "../../controllers/web/auth/auth.controller.js";
import {
  validateRegister,
  validateLogin,
  validateRequestPasswordReset,
  validateResetPassword,
} from "../../middlewares/validators/auth.validator.js";
import * as TwoFactorController from "../../controllers/web/auth/two-factor.controller.js";
import { webAuthMiddleware } from "../../middlewares/auth.middleware.js";
import { loginLimiter, registerLimiter, passwordResetLimiter, verificationLimiter, twoFactorLimiter } from "../../middlewares/rate-limiter.middleware.js";

const router = Router();

router.get("/prijava", AuthController.loginForm);
router.post("/prijava", loginLimiter, validateLogin, AuthController.login);
router.get("/prijava/google", loginLimiter, AuthController.redirectToGoogle);
router.get("/prijava/google/callback", loginLimiter, AuthController.googleCallback);

// drugi korak prijave za naloge sa pristupom admin panelu (kod iz aplikacije za autentifikaciju)
router.get("/prijava/2fa", TwoFactorController.challengeForm);
router.post("/prijava/2fa", twoFactorLimiter, TwoFactorController.challengeSubmit);
router.get("/nalog/2fa", webAuthMiddleware, TwoFactorController.statusPage);
router.get("/nalog/2fa/kodovi", webAuthMiddleware, TwoFactorController.recoveryCodesPage);
router.post("/nalog/2fa/kodovi/novi", webAuthMiddleware, TwoFactorController.regenerateCodes);

router.get("/registracija", AuthController.registerForm);
router.post("/registracija", registerLimiter, validateRegister, AuthController.register);

router.get("/odjava", AuthController.logout);

router.get("/verifikacija/:token", verificationLimiter, AuthController.verifyAccount);

router.get("/zaboravljena-lozinka", AuthController.forgotPasswordForm);
router.post("/zaboravljena-lozinka", passwordResetLimiter, validateRequestPasswordReset, AuthController.requestPasswordReset);

router.get("/resetovanje-lozinke/:token", AuthController.resetPasswordForm);
router.post("/resetovanje-lozinke/:token", passwordResetLimiter, validateResetPassword, AuthController.resetPassword);
router.get("/preuzmi-nalog/:token", AuthController.resetPasswordForm);
router.post("/preuzmi-nalog/:token", passwordResetLimiter, validateResetPassword, AuthController.resetPassword);

export default router;