import * as authService from "../../../services/auth.service.js";
import { logError, logInfo } from "../../../utils/logger.util.js";
import auditLogService from "../../../services/audit-log.service.js";
import twoFactorService from "../../../services/two-factor.service.js";
import { forbidden, badRequest } from "../../../utils/error.util.js";

// This API surface is stateless JWT auth (see this file's header comment) - there
// is no server-side session to destroy, so unlike the web controller there is no
// LOGOUT here. Login, registration, verification and the password-reset flow are all
// audited below; changePassword/deactivateAccount live in me.controller.js.

// Every action here calls the exact same auth.service.js functions the web
// controller (controllers/web/auth/auth.controller.js) calls - no business logic
// duplicated. The difference is entirely in what happens with the result: the web
// controller sets req.session.user and redirects; these just return the JSON the
// service already produces. auth.service.js's login()/googleAuth() already embed
// roleName/permissions/isEmployee/isPartner directly in the signed JWT (see
// auth.middleware.js's apiAuthMiddleware), so the token returned here is
// immediately usable as a Bearer token against every gated /api/v1 route.

export async function register(req, res, next) {
  try {
    const result = await authService.register(req.body);
    logInfo(`[api/register] Nalog kreiran: "${result.email}"`, { userId: result.id, isFirstUser: result.isFirstUser });
    await auditLogService.recordAuditLog({
      actor: { id: result.id, email: result.email, role: null },
      action: "USER_REGISTERED",
      entity: { type: "User", id: result.id },
      changes: { method: { old: null, new: "password" } },
      req,
      success: true,
    });

    return res.status(201).json({
      success: true,
      data: {
        id: result.id,
        email: result.email,
        isFirstUser: result.isFirstUser,
        message: result.isFirstUser
          ? "Nalog je uspešno kreiran kao administrator."
          : "Nalog je uspešno kreiran. Proverite email da biste potvrdili registraciju.",
      },
    });
  } catch (error) {
    logError("[api/register] Greška pri registraciji", error, { body: { ...req.body, password: "***", passwordConfirm: "***" } });
    next(error);
  }
}

export async function login(req, res, next) {
  try {
    const user = await authService.login(req.body?.email, req.body.password);

    // Nalog sa pristupom admin panelu ne dobija token samo uz lozinku: vraća se kratkotrajan
    // challenge, a token tek posle POST /auth/2fa/verify. Ko još nema dvostepenu proveru, mora
    // da je uključi jednom prijavom na veb sajt (QR kod se prikazuje samo tamo).
    if (twoFactorService.isRequiredFor(user.permissions)) {
      if (!(await twoFactorService.isEnabledForUser(user.id))) {
        throw forbidden("Za administratorski nalog je potrebna dvostepena provera. Uključite je prijavom na veb sajt, pa se zatim prijavite ovde.");
      }
      return res.json({ success: true, data: { twoFactorRequired: true, challengeToken: authService.signTwoFactorChallenge(user) } });
    }

    return await respondWithLogin(req, res, user);
  } catch (error) {
    return await handleLoginError(req, res, next, error);
  }
}

export async function verifyTwoFactor(req, res, next) {
  try {
    const { challengeToken, code } = req.body || {};
    if (!challengeToken || !code) throw badRequest("Nedostaje challengeToken ili code");
    const user = await authService.completeTwoFactorLogin(challengeToken, code);
    return await respondWithLogin(req, res, user);
  } catch (error) {
    return await handleLoginError(req, res, next, error);
  }
}

async function respondWithLogin(req, res, user) {
  logInfo(`[api/login] Korisnik "${user.email}" uspešno prijavljen`, { userId: user.id });
  await auditLogService.recordAuditLog({
    actor: { id: user.id, email: user.email, role: user.roleName },
    action: "LOGIN_SUCCEEDED",
    entity: { type: "User", id: user.id },
    req,
    success: true,
  });

  return res.json({
    success: true,
    data: {
      token: user.token,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        roleName: user.roleName,
        permissions: user.permissions,
        isEmployee: user.isEmployee,
        isPartner: user.isPartner,
      },
    },
  });
}

async function handleLoginError(req, res, next, error) {
  logError("[api/login] Greška pri prijavi", error, { email: req.body?.email });
  // Same reasoning as the web controller's login: the error message from
  // authService.login is already the same generic "Pogrešan email ili lozinka"
  // whether the email is unknown or the password is wrong, so this entry
  // doesn't leak that distinction either.
  await auditLogService.recordAuditLog({
    actor: { id: null, email: req.body?.email || null, role: null },
    action: "LOGIN_FAILED",
    req,
    success: false,
    errorMessage: error.message,
  });
  return next(error);
}

export async function requestPasswordReset(req, res, next) {
  try {
    await authService.requestPasswordReset(req.body?.email);
    // Recorded identically whether or not the account exists (see the response below) -
    // it only says a reset was requested for this address.
    await auditLogService.recordAuditLog({
      actor: { id: null, email: req.body?.email || null, role: null },
      action: "PASSWORD_RESET_REQUESTED",
      req,
      success: true,
    });
    // Same non-committal response regardless of whether the email exists - avoids
    // leaking which emails are registered (identical reasoning to the web flow).
    return res.json({ success: true, data: { message: "Ako nalog postoji, poslat je email sa uputstvom za resetovanje lozinke." } });
  } catch (error) {
    logError("[api/requestPasswordReset] Greška", error, { email: req.body?.email });
    next(error);
  }
}

export async function resetPassword(req, res, next) {
  try {
    const result = await authService.resetPassword(req.params.token, req.body.newPassword, req.body.confirmPassword);
    await auditLogService.recordAuditLog({
      actor: { id: null, email: result?.email || null, role: null },
      action: result?.wasPasswordSetup ? "PASSWORD_SET" : "PASSWORD_RESET",
      entity: { type: "User", id: null },
      req,
      success: true,
    });
    return res.json({ success: true, data: { message: "Lozinka je uspešno resetovana." } });
  } catch (error) {
    logError("[api/resetPassword] Greška", error, { token: req.params.token });
    await auditLogService.recordAuditLog({
      actor: { id: null, email: null, role: null },
      action: "PASSWORD_RESET",
      entity: { type: "User", id: null },
      req,
      success: false,
      errorMessage: error.message,
    });
    next(error);
  }
}

export async function verifyAccount(req, res, next) {
  try {
    const result = await authService.verifyAccount(req.params.token);
    await auditLogService.recordAuditLog({
      actor: { id: null, email: result.email || null, role: null },
      action: "ACCOUNT_VERIFIED",
      entity: { type: "User", id: null },
      req,
      success: true,
    });
    return res.json({ success: true, data: { email: result.email, message: "Nalog je uspešno verifikovan." } });
  } catch (error) {
    logError("[api/verifyAccount] Greška", error, { token: req.params.token });
    await auditLogService.recordAuditLog({
      actor: { id: null, email: null, role: null },
      action: "ACCOUNT_VERIFIED",
      entity: { type: "User", id: null },
      req,
      success: false,
      errorMessage: error.message,
    });
    next(error);
  }
}

// Returns the authenticated caller's own identity, straight from the verified JWT
// (apiAuthMiddleware already set req.user to the decoded payload - no DB round trip
// needed just to echo back who the token belongs to).
export async function me(req, res) {
  return res.json({
    success: true,
    data: {
      id: req.user.id,
      email: req.user.email,
      roleName: req.user.roleName,
      permissions: req.user.permissions,
      isEmployee: req.user.isEmployee,
      isPartner: req.user.isPartner,
    },
  });
}

export default { register, login, verifyTwoFactor, requestPasswordReset, resetPassword, verifyAccount, me };
