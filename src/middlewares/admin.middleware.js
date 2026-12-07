import { AppError, AuthenticationError, isApiRequest } from "../utils/error.util.js";
import twoFactorService from "../services/two-factor.service.js";
import { beginChallenge } from "../controllers/web/auth/two-factor.controller.js";

export function adminMiddleware(req, res, next) {
  // req.user is set by whichever auth ran before this - webAuthMiddleware (session)
  // for the web app, apiAuthMiddleware (Bearer JWT) for a future /api mount. Checking
  // req.session directly here (as this used to) meant a valid Bearer token could never
  // actually pass this gate, even once apiAuthMiddleware verified it and set req.user -
  // this middleware was still looking at a session that a token-only request never has.
  if (!req.user) {
    if (isApiRequest(req)) {
      return next(new AuthenticationError("Morate biti prijavljeni"));
    }
    req.flash("error", "Morate biti prijavljeni");
    return res.redirect(`/prijava?redirect=${encodeURIComponent(req.originalUrl)}`);
  }

  const permissions = req.user.permissions || [];
  if (!permissions.includes("access_admin_panel")) {
    return next(new AppError("Nemate pravo pristupa admin panelu", 403));
  }

  // Dvostepena provera: veb sesija admina mora da je prošla drugi korak. Ovo hvata i sesije koje
  // su nastale pre uvođenja 2FA i naloge unapređene u admina dok su prijavljeni. Bearer tokeni se
  // ne proveravaju ovde: oni se izdaju tek posle drugog koraka (controllers/api/v1/auth.controller.js).
  const isWebSession = req.session?.isLoggedIn && req.user === req.session.user;
  if (isWebSession && twoFactorService.isRequiredFor(permissions) && !req.session.twoFactorVerified) {
    if (isApiRequest(req)) return next(new AuthenticationError("Potrebna je dvostepena provera"));
    return beginChallenge(req, res, req.session.user, { redirectTo: req.method === "GET" ? req.originalUrl : "/admin", method: "session" }).catch(next);
  }

  next();
}