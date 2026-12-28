import * as authService from "../../../services/auth.service.js";
import {
  prepareLoginFormData,
  prepareRegisterFormData,
  prepareForgotPasswordFormData,
  prepareResetPasswordFormData,
} from "../../../presenters/auth/auth.presenter.js";
import { generateSeo } from "../../../seo/index.js";
import { logError, logWarn, logInfo } from "../../../utils/logger.util.js";
import { flashAndRedirect } from "../../../utils/flash.util.js";
import { generateRandomToken } from "../../../utils/crypto.util.js";
import auditLogService from "../../../services/audit-log.service.js";
import { safeRedirectPath } from "../../../utils/html.util.js";
import { regenerateSession, setSessionUser } from "../../../utils/session.util.js";
import twoFactorService from "../../../services/two-factor.service.js";
import { beginChallenge } from "./two-factor.controller.js";

// Login/register/reset-password are all public (no auth wall - see auth.routes.js),
// but none of them are content worth indexing, and the reset/claim-account links in
// particular carry a one-time token in the URL that must never end up indexed or
// cached by a search engine. All noindex, same convention as booking/shop controllers.
async function authSeo(req, { title, description }) {
  return generateSeo("page", { title, description, slug: req.originalUrl, noIndex: true }, req);
}

async function exchangeGoogleCodeForProfile(code) {
  const tokenUrl = "https://oauth2.googleapis.com/token";
  const params = new URLSearchParams({
    code,
    client_id: process.env.GOOGLE_CLIENT_ID,
    client_secret: process.env.GOOGLE_CLIENT_SECRET,
    redirect_uri: process.env.GOOGLE_REDIRECT_URI,
    grant_type: "authorization_code",
  });
  const tokenResponse = await fetch(tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params,
  });
  if (!tokenResponse.ok) {
    throw new Error("Failed to exchange code for token");
  }
  const tokenData = await tokenResponse.json();
  const { access_token } = tokenData;
  const userInfoResponse = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
    headers: { Authorization: `Bearer ${access_token}` },
  });
  if (!userInfoResponse.ok) {
    throw new Error("Failed to fetch user info");
  }
  const profile = await userInfoResponse.json();
  return {
    googleId: profile.id,
    email: profile.email,
    firstName: profile.given_name || "Korisnik",
    lastName: profile.family_name || "",
    avatar: profile.picture || "",
    // Google only vouches for the address when this is true; linking an existing
    // local account by e-mail without it would let an unverified address take over
    // someone else's account (see authService.googleAuth).
    emailVerified: profile.verified_email === true,
  };
}

export async function loginForm(req, res, next) {
  try {
    if (req.session?.isLoggedIn) return res.redirect("/");
    const viewData = prepareLoginFormData({ redirectTo: safeRedirectPath(req.query.redirect, "/") });
    const seo = await authSeo(req, { title: "Prijava", description: "Prijavite se na vaš nalog" });
    return res.render("auth/_auth-form", {
      pageTitle: seo.title,
      pageDescription: seo.description,
      seo,
      data: { ...viewData, csrfToken: res.locals.csrfToken },
    });
  } catch (error) {
    logError("[loginForm] Greška pri prikazu forme za prijavu", error);
    next(error);
  }
}

export async function login(req, res, next) {
  try {
    const redirectTo = safeRedirectPath(req.body.redirectTo, "/");

    if (req.validationErrors) {
      logWarn("[login] Validacione greške pri prijavi", { validationErrors: req.validationErrors, email: req.body?.email });
      const viewData = prepareLoginFormData({ errors: req.validationErrors, formData: req.body, redirectTo });
      return res.status(400).render("auth/_auth-form", {
        pageTitle: "Prijava",
        pageDescription: "Prijavite se na vaš nalog",
        seo: await authSeo(req, { title: "Prijava", description: "Prijavite se na vaš nalog" }),
        data: { ...viewData, csrfToken: res.locals.csrfToken },
      });
    }

    const user = await authService.login(req.body?.email, req.body.password);
    await regenerateSession(req);

    // Nalog sa pristupom admin panelu mora da prođe i drugi korak: sesija ostaje neprijavljena
    // dok se ne unese kod iz aplikacije (two-factor.controller.js).
    if (twoFactorService.isRequiredFor(user.permissions)) {
      return beginChallenge(req, res, user, { redirectTo, method: "password" });
    }

    setSessionUser(req, user);

    logInfo(`[login] Korisnik "${user.email}" uspešno prijavljen`, { userId: user.id });
    await auditLogService.recordAuditLog({
      actor: { id: user.id, email: user.email, role: user.roleName },
      action: "LOGIN_SUCCEEDED",
      entity: { type: "User", id: user.id },
      req,
      success: true,
    });

    return flashAndRedirect(req, res, "success", `Dobrodošli nazad, ${user.firstName}!`, redirectTo);
  } catch (error) {
    logError("[login] Greška pri prijavi", error, { email: req.body?.email });
    // Actor here is only the attempted email, never a resolved user id - there is
    // no logged-in user yet, and the error message itself (authService.login) is
    // deliberately the same generic "Pogrešan email ili lozinka" whether the email
    // doesn't exist or the password is just wrong, so this audit entry must not
    // leak that distinction either - errorMessage is just the same generic text.
    await auditLogService.recordAuditLog({
      actor: { id: null, email: req.body?.email || null, role: null },
      action: "LOGIN_FAILED",
      req,
      success: false,
      errorMessage: error.message,
    });

    if (error.statusCode === 401 || error.statusCode === 400) {
      const viewData = prepareLoginFormData({ errors: { general: error.message }, formData: req.body, redirectTo: safeRedirectPath(req.body.redirectTo, "/") });
      return res.status(error.statusCode).render("auth/_auth-form", {
        pageTitle: "Prijava",
        pageDescription: "Prijavite se na vaš nalog",
        seo: await authSeo(req, { title: "Prijava", description: "Prijavite se na vaš nalog" }),
        data: { ...viewData, csrfToken: res.locals.csrfToken },
      });
    }
    next(error);
  }
}

export async function registerForm(req, res, next) {
  try {
    if (req.session?.isLoggedIn) return res.redirect("/");
    const viewData = prepareRegisterFormData({});
    const seo = await authSeo(req, { title: "Registracija", description: "Kreirajte novi nalog" });
    return res.render("auth/_auth-form", {
      pageTitle: seo.title,
      pageDescription: seo.description,
      seo,
      data: { ...viewData, csrfToken: res.locals.csrfToken },
    });
  } catch (error) {
    logError("[registerForm] Greška pri prikazu forme za registraciju", error);
    next(error);
  }
}

export async function register(req, res, next) {
  try {
    if (req.validationErrors) {
      logWarn("[register] Validacione greške pri registraciji", { validationErrors: req.validationErrors, email: req.body?.email });
      const viewData = prepareRegisterFormData({ errors: req.validationErrors, formData: req.body });
      return res.status(400).render("auth/_auth-form", {
        pageTitle: "Registracija",
        pageDescription: "Kreirajte novi nalog",
        seo: await authSeo(req, { title: "Registracija", description: "Kreirajte novi nalog" }),
        data: { ...viewData, csrfToken: res.locals.csrfToken },
      });
    }

    const result = await authService.register(req.body);
    logInfo(`[register] Nalog kreiran: "${result.email}"`, { userId: result.id, isFirstUser: result.isFirstUser });
    await auditLogService.recordAuditLog({
      actor: { id: result.id, email: result.email, role: null },
      action: "USER_REGISTERED",
      entity: { type: "User", id: result.id },
      changes: { method: { old: null, new: "password" } },
      req,
      success: true,
    });

    return flashAndRedirect(
      req,
      res,
      "success",
      result.isFirstUser
        ? "Nalog je uspešno kreiran kao administrator. Možete se prijaviti."
        : "Nalog je uspešno kreiran! Proverite vaš email da biste potvrdili registraciju.",
      "/prijava"
    );
  } catch (error) {
    logError("[register] Greška pri registraciji", error, { body: { ...req.body, password: "***", passwordConfirm: "***" } });

    if (error.statusCode === 400 || error.statusCode === 409) {
      const viewData = prepareRegisterFormData({ errors: { general: error.message }, formData: req.body });
      return res.status(error.statusCode).render("auth/_auth-form", {
        pageTitle: "Registracija",
        pageDescription: "Kreirajte novi nalog",
        seo: await authSeo(req, { title: "Registracija", description: "Kreirajte novi nalog" }),
        data: { ...viewData, csrfToken: res.locals.csrfToken },
      });
    }
    next(error);
  }
}

export async function redirectToGoogle(req, res) {
  const state = generateRandomToken(16);
  req.session.googleOAuthState = state;
  
  const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${process.env.GOOGLE_CLIENT_ID}&redirect_uri=${process.env.GOOGLE_REDIRECT_URI}&response_type=code&scope=email%20profile&state=${state}`;
  res.redirect(authUrl);
}

export async function googleCallback(req, res, next) {
  try {
    const { code, state } = req.query;

    const expectedState = req.session.googleOAuthState;
    delete req.session.googleOAuthState;

    if (!state || state !== expectedState) {
      logWarn("[googleCallback] State parametar se ne poklapa - moguć CSRF pokušaj");
      await auditLogService.recordAuditLog({
        actor: { id: null, email: null, role: null },
        action: "LOGIN_FAILED",
        changes: { method: { old: null, new: "google" } },
        req,
        success: false,
        errorMessage: "Google OAuth state se ne poklapa",
      });
      return flashAndRedirect(req, res, "error", "Sesija je istekla, pokušajte ponovo.", "/prijava");
    }

    if (!code) {
      logWarn("[googleCallback] Nedostaje autorizacioni kod");
      return flashAndRedirect(req, res, "error", "Nedostaje autorizacioni kod.", "/prijava");
    }

    const googleProfile = await exchangeGoogleCodeForProfile(code);

    const { isNewUser, user } = await authService.googleAuth({
      googleId: googleProfile.googleId,
      email: googleProfile.email,
      firstName: googleProfile.firstName,
      lastName: googleProfile.lastName,
      avatar: googleProfile.avatar,
      emailVerified: googleProfile.emailVerified,
    });

    await regenerateSession(req);

    // Googleova provera se ne računa kao drugi faktor: admin i posle Google prijave unosi kod.
    if (twoFactorService.isRequiredFor(user.permissions)) {
      if (isNewUser) {
        await auditLogService.recordAuditLog({ actor: { id: user.id, email: user.email, role: user.roleName }, action: "USER_REGISTERED", entity: { type: "User", id: user.id }, changes: { method: { old: null, new: "google" } }, req, success: true });
      }
      return beginChallenge(req, res, user, { redirectTo: "/", method: "google" });
    }

    setSessionUser(req, user);

    logInfo(`[googleCallback] Google prijava uspešna za "${user.email}"`, { userId: user.id, isNewUser });
    const googleActor = { id: user.id, email: user.email, role: user.roleName };
    const googleMethod = { method: { old: null, new: "google" } };
    if (isNewUser) {
      await auditLogService.recordAuditLog({ actor: googleActor, action: "USER_REGISTERED", entity: { type: "User", id: user.id }, changes: googleMethod, req, success: true });
    }
    await auditLogService.recordAuditLog({ actor: googleActor, action: "LOGIN_SUCCEEDED", entity: { type: "User", id: user.id }, changes: googleMethod, req, success: true });

    return flashAndRedirect(
      req,
      res,
      "success",
      isNewUser ? `Dobrodošli, ${user.firstName}!` : `Dobrodošli nazad, ${user.firstName}!`,
      "/"
    );
  } catch (error) {
    logError("[googleCallback] Greška pri Google prijavi", error);
    await auditLogService.recordAuditLog({
      actor: { id: null, email: null, role: null },
      action: "LOGIN_FAILED",
      changes: { method: { old: null, new: "google" } },
      req,
      success: false,
      errorMessage: error.message,
    });
    return flashAndRedirect(req, res, "error", "Prijava preko Google-a nije uspela. Pokušajte ponovo.", "/prijava");
  }
}

export async function logout(req, res, next) {
  const user = req.session?.user;
  // Recorded BEFORE session.destroy, not in its callback - by the time that
  // callback runs the session (and so req.session.user) is already gone, and
  // buildAuditActor-style logging needs the actor captured while it's still there.
  if (user) {
    await auditLogService.recordAuditLog({
      actor: user,
      action: "LOGOUT",
      entity: { type: "User", id: user.id },
      req,
      success: true,
    });
  }
  req.session.destroy((err) => {
    if (err) {
      logError("[logout] Greška pri uništavanju sesije", err, { email: user?.email });
      return next(err);
    }
    logInfo(`[logout] Korisnik "${user?.email}" odjavljen`, { email: user?.email });
    res.clearCookie("connect.sid");
    return res.redirect("/");
  });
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
    return flashAndRedirect(req, res, "success", `Nalog je uspešno potvrđen, ${result.firstName}! Možete se prijaviti.`, "/prijava");
  } catch (error) {
    logError("[verifyAccount] Greška pri verifikaciji naloga", error, { token: req.params.token });
    await auditLogService.recordAuditLog({
      actor: { id: null, email: null, role: null },
      action: "ACCOUNT_VERIFIED",
      entity: { type: "User", id: null },
      req,
      success: false,
      errorMessage: error.message,
    });
    return flashAndRedirect(req, res, "error", error.message || "Link za verifikaciju je nevažeći ili istekao.", "/prijava");
  }
}

export async function forgotPasswordForm(req, res, next) {
  try {
    const viewData = prepareForgotPasswordFormData({});
    const seo = await authSeo(req, { title: "Zaboravljena lozinka", description: "Resetujte vašu lozinku" });
    return res.render("auth/_auth-form", {
      pageTitle: seo.title,
      pageDescription: seo.description,
      seo,
      data: { ...viewData, csrfToken: res.locals.csrfToken },
    });
  } catch (error) {
    logError("[forgotPasswordForm] Greška pri prikazu forme", error);
    next(error);
  }
}

export async function requestPasswordReset(req, res, next) {
  try {
    if (req.validationErrors) {
      const viewData = prepareForgotPasswordFormData({ errors: req.validationErrors, formData: req.body });
      return res.status(400).render("auth/_auth-form", {
        pageTitle: "Zaboravljena lozinka",
        pageDescription: "Resetujte vašu lozinku",
        seo: await authSeo(req, { title: "Zaboravljena lozinka", description: "Resetujte vašu lozinku" }),
        data: { ...viewData, csrfToken: res.locals.csrfToken },
      });
    }

    const result = await authService.requestPasswordReset(req.body?.email);
    // Same for existing and unknown emails (the service answers identically too) - the entry
    // records only that a reset was asked for this address, never whether an account exists.
    await auditLogService.recordAuditLog({
      actor: { id: null, email: req.body?.email || null, role: null },
      action: "PASSWORD_RESET_REQUESTED",
      req,
      success: true,
    });
    return flashAndRedirect(req, res, "success", result.message, "/prijava");
  } catch (error) {
    logError("[requestPasswordReset] Greška pri zahtevu za reset lozinke", error, { email: req.body?.email });
    next(error);
  }
}

export async function resetPasswordForm(req, res, next) {
  try {
    const isAccountClaim = req.path.startsWith("/preuzmi-nalog");
    const viewData = prepareResetPasswordFormData(req.params.token, { isAccountClaim });
    const seo = await authSeo(req, { title: "Nova lozinka", description: "Postavite novu lozinku" });
    return res.render("auth/_auth-form", {
      pageTitle: seo.title,
      pageDescription: seo.description,
      seo,
      data: { ...viewData, csrfToken: res.locals.csrfToken },
    });
  } catch (error) {
    logError("[resetPasswordForm] Greška pri prikazu forme", error, { token: req.params.token });
    next(error);
  }
}

export async function resetPassword(req, res, next) {
  try {
    if (req.validationErrors) {
      const isAccountClaim = req.path.startsWith("/preuzmi-nalog");
      const viewData = prepareResetPasswordFormData(req.params.token, { errors: req.validationErrors, isAccountClaim });
      return res.status(400).render("auth/_auth-form", {
        pageTitle: "Nova lozinka",
        pageDescription: "Postavite novu lozinku",
        seo: await authSeo(req, { title: "Nova lozinka", description: "Postavite novu lozinku" }),
        data: { ...viewData, csrfToken: res.locals.csrfToken },
      });
    }

    const result = await authService.resetPassword(req.params.token, req.body.newPassword, req.body.confirmPassword);
    await auditLogService.recordAuditLog({
      actor: { id: null, email: result?.email || null, role: null },
      action: result?.wasPasswordSetup ? "PASSWORD_SET" : "PASSWORD_RESET",
      entity: { type: "User", id: null },
      req,
      success: true,
    });
    return flashAndRedirect(req, res, "success", "Lozinka je uspešno promenjena. Možete se prijaviti.", "/prijava");
  } catch (error) {
    logError("[resetPassword] Greška pri resetovanju lozinke", error, { token: req.params.token });
    await auditLogService.recordAuditLog({
      actor: { id: null, email: null, role: null },
      action: "PASSWORD_RESET",
      entity: { type: "User", id: null },
      req,
      success: false,
      errorMessage: error.message,
    });

    if (error.statusCode === 400) {
      const isAccountClaim = req.path.startsWith("/preuzmi-nalog");
      const viewData = prepareResetPasswordFormData(req.params.token, { errors: { general: error.message }, isAccountClaim });
      return res.status(400).render("auth/_auth-form", {
        pageTitle: "Nova lozinka",
        pageDescription: "Postavite novu lozinku",
        seo: await authSeo(req, { title: "Nova lozinka", description: "Postavite novu lozinku" }),
        data: { ...viewData, csrfToken: res.locals.csrfToken },
      });
    }
    next(error);
  }
}

export async function changePassword(req, res, next) {
  try {
    if (req.validationErrors) {
      return flashAndRedirect(req, res, "error", Object.values(req.validationErrors).join(", "), "/nalog/podesavanja");
    }

    await authService.changePassword(req.session.user.id, req.body.oldPassword, req.body.newPassword, req.body.confirmPassword);
    logInfo(`[changePassword] Korisnik #${req.session.user.id} promenio lozinku`, { userId: req.session.user.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "PASSWORD_CHANGED",
      entity: { type: "User", id: req.session.user.id },
      req,
      success: true,
    });

    return flashAndRedirect(req, res, "success", "Lozinka je uspešno promenjena", "/nalog/podesavanja");
  } catch (error) {
    logError("[changePassword] Greška pri promeni lozinke", error, { userId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "PASSWORD_CHANGED",
      entity: { type: "User", id: req.session?.user?.id },
      req,
      success: false,
      errorMessage: error.message,
    });
    if (error.statusCode) {
      return flashAndRedirect(req, res, "error", error.message, "/nalog/podesavanja");
    }
    next(error);
  }
}

export async function deactivateAccount(req, res, next) {
  try {
    const user = req.session.user;
    await authService.deactivateAccount(user.id, req.body.password);
    // Recorded before the session is replaced for the same reason as logout - req.session.user
    // won't exist any more once the callback runs.
    await auditLogService.recordAuditLog({
      actor: user,
      action: "ACCOUNT_DEACTIVATED",
      entity: { type: "User", id: user.id },
      req,
      success: true,
    });
    const email = user.email;

    // regenerate, not destroy: the goodbye message below needs a session to live in. With destroy()
    // req.flash threw inside this callback, which became an unhandled rejection - and server.js
    // stops the whole process on one of those.
    req.session.regenerate((err) => {
      if (err) {
        logError("[deactivateAccount] Greška pri uništavanju sesije", err, { email });
        return next(err);
      }
      return flashAndRedirect(req, res, "success", "Vaš nalog je deaktiviran.", "/prijava");
    });
  } catch (error) {
    logError("[deactivateAccount] Greška pri deaktivaciji naloga", error, { userId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "ACCOUNT_DEACTIVATED",
      entity: { type: "User", id: req.session?.user?.id },
      req,
      success: false,
      errorMessage: error.message,
    });
    if (error.statusCode) {
      return flashAndRedirect(req, res, "error", error.message, "/nalog/podesavanja");
    }
    next(error);
  }
}

export default {
  loginForm,
  login,
  registerForm,
  register,
  redirectToGoogle,
  googleCallback,
  logout,
  verifyAccount,
  forgotPasswordForm,
  requestPasswordReset,
  resetPasswordForm,
  resetPassword,
  changePassword,
  deactivateAccount,
};