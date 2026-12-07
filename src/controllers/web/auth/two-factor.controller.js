import twoFactorService from "../../../services/two-factor.service.js";
import auditLogService from "../../../services/audit-log.service.js";
import { generateSeo } from "../../../seo/index.js";
import { flashAndRedirect } from "../../../utils/flash.util.js";
import { safeRedirectPath } from "../../../utils/html.util.js";
import { logError, logWarn, logInfo } from "../../../utils/logger.util.js";
import { regenerateSession, setSessionUser, sessionUserFrom, saveSession } from "../../../utils/session.util.js";

// Drugi korak prijave za naloge sa pristupom admin panelu (services/two-factor.service.js).
//
// Stanje "lozinka je prošla, kod još nije" čuva se u req.session.twoFactorPending. Dok ono postoji
// a sesija nije prijavljena, korisnik nema nikakav pristup. Isto stanje koristi i već prijavljena
// sesija koja je postala admin posle prijave (unapređenje) ili je nastala pre uvođenja 2FA:
// adminMiddleware je šalje ovde, pa po potvrdi dobija twoFactorVerified.

const PENDING_TTL_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS_PER_CHALLENGE = 5;

async function pageSeo(req, title) {
  return generateSeo("page", { title, description: title, slug: req.originalUrl, noIndex: true }, req);
}

function getPending(req) {
  const pending = req.session?.twoFactorPending;
  if (!pending) return null;
  if (!pending.startedAt || Date.now() - pending.startedAt > PENDING_TTL_MS) {
    delete req.session.twoFactorPending;
    return null;
  }
  return pending;
}

// Početak izazova. `user` je rezultat authService.login/googleAuth (ili korisnik iz sesije).
export async function beginChallenge(req, res, user, { redirectTo = "/", method = "password" } = {}) {
  req.session.twoFactorPending = {
    user: sessionUserFrom(user),
    redirectTo: safeRedirectPath(redirectTo, "/"),
    method,
    startedAt: Date.now(),
    attempts: 0,
  };
  await saveSession(req);
  return res.redirect("/prijava/2fa");
}

async function renderChallenge(req, res, pending, { status = 200, error = null } = {}) {
  const enrolled = await twoFactorService.isEnabledForUser(pending.user.id);
  let enrollment = null;
  if (!enrolled) {
    if (!pending.enrollSecret) {
      const started = await twoFactorService.startEnrollment(pending.user.email);
      pending.enrollSecret = started.secret;
      req.session.twoFactorPending = pending;
    }
    // QR se pravi iz iste tajne pri svakom prikazu, pa osvežavanje stranice ne menja tajnu
    const started = await twoFactorService.startEnrollmentFor(pending.user.email, pending.enrollSecret);
    enrollment = { secret: pending.enrollSecret, qrSvg: started.qrSvg };
  }
  const seo = await pageSeo(req, "Dvostepena provera");
  return res.status(status).render("auth/two-factor", {
    pageTitle: seo.title,
    pageDescription: seo.description,
    seo,
    data: { mode: enrolled ? "verify" : "enroll", enrollment, error, email: pending.user.email, csrfToken: res.locals.csrfToken },
  });
}

export async function challengeForm(req, res, next) {
  try {
    const pending = getPending(req);
    if (!pending) return res.redirect("/prijava");
    return await renderChallenge(req, res, pending);
  } catch (error) {
    logError("[challengeForm] Greška pri prikazu dvostepene provere", error);
    next(error);
  }
}

async function finishLogin(req, res, pending, { method, recoveryLeft, recoveryCodes = null }) {
  const { user, redirectTo } = pending;
  if (pending.method === "session") {
    delete req.session.twoFactorPending;
    req.session.twoFactorVerified = true;
  } else {
    await regenerateSession(req);
    setSessionUser(req, user);
    req.session.twoFactorVerified = true;
  }
  logInfo(`[twoFactor] Korisnik "${user.email}" prošao dvostepenu proveru`, { userId: user.id, method });
  await auditLogService.recordAuditLog({
    actor: { id: user.id, email: user.email, role: user.roleName },
    action: "LOGIN_SUCCEEDED",
    entity: { type: "User", id: user.id },
    changes: { method: { old: null, new: `${pending.method}+2fa(${method})` } },
    req,
    success: true,
  });
  if (recoveryCodes) {
    // posle uključivanja: prvo jednokratan prikaz kodova za oporavak, pa nastavak na traženu stranicu
    req.session.newRecoveryCodes = recoveryCodes;
    req.session.afterCodesRedirect = redirectTo;
    return flashAndRedirect(req, res, "success", "Dvostepena provera je uključena.", "/nalog/2fa/kodovi");
  }
  const message =
    method === "recovery"
      ? `Prijavljeni ste kodom za oporavak. Preostalo kodova: ${recoveryLeft}. Nove možete napraviti na /nalog/2fa.`
      : `Dobrodošli nazad, ${user.firstName}!`;
  return flashAndRedirect(req, res, method === "recovery" ? "warning" : "success", message, redirectTo);
}

export async function challengeSubmit(req, res, next) {
  try {
    const pending = getPending(req);
    if (!pending) return res.redirect("/prijava");

    const code = String(req.body?.code || "").trim();
    const userId = pending.user.id;
    const enrolled = await twoFactorService.isEnabledForUser(userId);

    if (!enrolled) {
      const recoveryCodes = await twoFactorService.confirmEnrollment(userId, pending.enrollSecret, code);
      if (!recoveryCodes) return await failAttempt(req, res, pending, "Kod nije ispravan. Proverite da li je vreme na telefonu tačno i pokušajte sa novim kodom.");
      await auditLogService.recordAuditLog({
        actor: { id: userId, email: pending.user.email, role: pending.user.roleName },
        action: "TWO_FACTOR_ENABLED",
        entity: { type: "User", id: userId },
        req,
        success: true,
      });
      await finishLogin(req, res, pending, { method: "enrollment", recoveryCodes });
      return;
    }

    const result = await twoFactorService.verifyLoginCode(userId, code);
    if (!result.ok) {
      await auditLogService.recordAuditLog({
        actor: { id: userId, email: pending.user.email, role: pending.user.roleName },
        action: "LOGIN_FAILED",
        changes: { method: { old: null, new: "2fa" } },
        req,
        success: false,
        errorMessage: result.locked ? "Dvostepena provera je privremeno zaključana" : "Neispravan kod za dvostepenu proveru",
      });
      return await failAttempt(
        req,
        res,
        pending,
        result.locked ? "Previše pogrešnih kodova. Pokušajte ponovo za 15 minuta." : "Kod nije ispravan."
      );
    }
    return await finishLogin(req, res, pending, { method: result.method, recoveryLeft: result.recoveryLeft });
  } catch (error) {
    logError("[challengeSubmit] Greška pri proveri koda", error);
    next(error);
  }
}

async function failAttempt(req, res, pending, message) {
  pending.attempts = (pending.attempts || 0) + 1;
  if (pending.attempts >= MAX_ATTEMPTS_PER_CHALLENGE) {
    logWarn("[twoFactor] Previše pogrešnih kodova, izazov poništen", { userId: pending.user.id });
    delete req.session.twoFactorPending;
    return flashAndRedirect(req, res, "error", "Previše pogrešnih kodova. Prijavite se ponovo.", "/prijava");
  }
  req.session.twoFactorPending = pending;
  return renderChallenge(req, res, pending, { status: 400, error: message });
}

// Kodovi za oporavak se prikazuju jednom, odmah posle uključivanja ili ponovnog pravljenja.
export async function recoveryCodesPage(req, res, next) {
  try {
    const codes = req.session.newRecoveryCodes;
    const continueUrl = safeRedirectPath(req.session.afterCodesRedirect, "/nalog/2fa");
    delete req.session.newRecoveryCodes;
    delete req.session.afterCodesRedirect;
    if (!codes) return res.redirect("/nalog/2fa");
    const seo = await pageSeo(req, "Kodovi za oporavak");
    return res.render("auth/two-factor-codes", { pageTitle: seo.title, pageDescription: seo.description, seo, data: { codes, continueUrl } });
  } catch (error) {
    next(error);
  }
}

export async function statusPage(req, res, next) {
  try {
    const enabled = await twoFactorService.isEnabledForUser(req.session.user.id);
    const seo = await pageSeo(req, "Dvostepena provera");
    return res.render("auth/two-factor-status", {
      pageTitle: seo.title,
      pageDescription: seo.description,
      seo,
      data: { enabled, verified: !!req.session.twoFactorVerified, csrfToken: res.locals.csrfToken },
    });
  } catch (error) {
    next(error);
  }
}

export async function regenerateCodes(req, res, next) {
  try {
    if (!req.session.twoFactorVerified) {
      return flashAndRedirect(req, res, "error", "Prvo se prijavite sa dvostepenom proverom.", "/nalog/2fa");
    }
    const userId = req.session.user.id;
    const codes = await twoFactorService.regenerateRecoveryCodes(userId);
    await auditLogService.recordAuditLog({
      actor: req.session.user,
      action: "TWO_FACTOR_CODES_REGENERATED",
      entity: { type: "User", id: userId },
      req,
      success: true,
    });
    req.session.newRecoveryCodes = codes;
    await saveSession(req);
    return res.redirect("/nalog/2fa/kodovi");
  } catch (error) {
    if (error.statusCode === 400) return flashAndRedirect(req, res, "error", error.message, "/nalog/2fa");
    next(error);
  }
}

export default { beginChallenge, challengeForm, challengeSubmit, recoveryCodesPage, statusPage, regenerateCodes };
