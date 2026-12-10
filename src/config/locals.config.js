import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import userService from "../services/user.service.js";
import { buildOrganizationJsonLd } from "../seo/organization.builder.js";
import { getCurrency, getWorkingHours } from "./runtime-settings.cache.js";
import { logError, logWarn } from "../utils/logger.util.js";
import BUSINESS from "./business.config.js";
import { findGoogleProfileUrl } from "../utils/google-profile.util.js";
import { sessionsLabel } from "../utils/plural.util.js";
import { statusLabel } from "../utils/status-label.util.js";
import { badgeTone, BADGE_COLUMN_KEYS } from "../utils/badge-tone.util.js";
import { FEATURES } from "./features.config.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSET_VERSION = Date.now();

// Read once at server start, not per-request: bootstrap-icons.subset.css
// (see scripts/build-icon-subset.mjs, npm run build:icons) is small enough
// (~2.7 KiB) to inline directly in <head> as a <style> block instead of a
// separate <link>, which removes one full network round-trip from the
// render-blocking critical path - PageSpeed's "Network dependency tree" audit
// showed this CSS -> font chain as the single longest blocking hop even after
// subsetting, because a chained request costs the same latency regardless of
// how small the file is. Falls back to null (head.ejs then links the file
// externally instead) if the build step hasn't been run yet - e.g. a fresh
// clone before its first `npm run build:icons` - so a missing build artifact
// degrades gracefully rather than crashing server startup.
let ICONS_INLINE_CSS = null;
try {
  ICONS_INLINE_CSS = fs.readFileSync(path.join(__dirname, "..", "public", "css", "bootstrap-icons.subset.css"), "utf8");
} catch (error) {
  logWarn("[locals.config] bootstrap-icons.subset.css not found - run `npm run build:icons`. Falling back to external <link>.", {
    error: error.message,
  });
}

// Everything the shared includes (head, navigation, footer) need, with no database or network call.
// The error handler uses it too: a request can fail before localsMiddleware has run (bad request
// body, session store or database down), and the error page must still render.
export function setBaseLocals(req, res) {
  const defaults = {
    currentPath: req.path,
    isLoggedIn: false,
    user: null,
    assetVersion: ASSET_VERSION,
    iconsInlineCss: ICONS_INLINE_CSS,
    business: BUSINESS,
    features: FEATURES,
    currencySymbol: getCurrency().symbol,
    sessionsLabel,
    statusLabel,
    badgeTone,
    badgeColumnKeys: BADGE_COLUMN_KEYS,
    salonWorkingHours: getWorkingHours(),
    success: [],
    error: [],
    info: [],
    warning: [],
    cartCount: 0,
    csrfToken: "",
  };
  for (const [key, value] of Object.entries(defaults)) {
    if (res.locals[key] === undefined) res.locals[key] = value;
  }
}

export async function localsMiddleware(req, res, next) {
  res.locals.currentPath = req.path;
  res.locals.isLoggedIn = !!req.session?.isLoggedIn;
  res.locals.user = req.session?.user || null;
  res.locals.assetVersion = ASSET_VERSION;
  res.locals.iconsInlineCss = ICONS_INLINE_CSS;
  res.locals.orgJsonLd = await buildOrganizationJsonLd(req);
  // Exposed globally (not just via specific presenters) so shared includes
  // like footer.ejs, which render on every page regardless of which
  // controller/presenter built the page, can read address/PIB/matični broj
  // straight from the single source of truth without every presenter having
  // to thread it through.
  res.locals.business = BUSINESS;
  res.locals.googleProfileUrl = findGoogleProfileUrl(BUSINESS.sameAs);
  // Available in every EJS template as `features.shop`/`features.blog`/etc -
  // see features.config.js for what each flag means and how the derived ones
  // (coupons/partners/employees) are computed. Use this to hide nav links,
  // homepage sections, footer content, etc. for a disabled module - the
  // matching requireModule() middleware (feature.middleware.js) is what
  // actually blocks the routes themselves; this is only for what gets shown.
  res.locals.features = FEATURES;
  // Admin-editable (see /admin/sajt) - synchronous cache read, not a DB call
  // (runtime-settings.cache.js). For templates that decorate a raw number with
  // a hardcoded currency label directly (rather than going through a mapper's
  // formatMoney call) - e.g. "Iznos u <%= currencySymbol %>" instead of a
  // literal "Iznos u RSD".
  res.locals.currencySymbol = getCurrency().symbol;
  // "1 seansa / 2 seanse / 5 seansi" - use instead of hand-writing "<%= n %> seansi" in templates
  res.locals.sessionsLabel = sessionsLabel;
  res.locals.statusLabel = statusLabel;
  res.locals.badgeTone = badgeTone;
  res.locals.badgeColumnKeys = BADGE_COLUMN_KEYS;
  // Salon-wide DISPLAY schedule (footer, kontakt) - synchronous cache read,
  // same reasoning as currencySymbol above. NEVER the booking-availability
  // source of truth (that stays Employee.workingHours) - this is only ever
  // rendered for humans to read "kada smo otvoreni", never used to compute a
  // bookable slot. Exposed globally (not just from the contact-page
  // presenter) so footer.ejs, which renders on every page, can show it too.
  res.locals.salonWorkingHours = getWorkingHours();

  res.locals.success = req.flash ? req.flash("success") : [];
  res.locals.error = req.flash ? req.flash("error") : [];
  res.locals.info = req.flash ? req.flash("info") : [];
  res.locals.warning = req.flash ? req.flash("warning") : [];

  try {
    if (req.originalUrl.startsWith("/api")) {
      res.locals.cartCount = 0;
    } else if (res.locals.isLoggedIn && res.locals.user?.id) {
      res.locals.cartCount = await userService.getCartItemCount(res.locals.user.id);
    } else {
      const guestCart = req.session?.cart || [];
      res.locals.cartCount = guestCart.reduce((sum, line) => sum + (line.quantity || 0), 0);
    }
  } catch (error) {
    logError("[localsMiddleware] Failed to compute cart count", error, { userId: res.locals.user?.id });
    res.locals.cartCount = 0;
  }

  next();
}

export default localsMiddleware;