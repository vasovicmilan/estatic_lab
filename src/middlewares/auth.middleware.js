import { verifyJwt } from "../utils/crypto.util.js";
import { AuthenticationError } from "../utils/error.util.js";
import userRepo from "../repositories/user.repository.js";
import { authenticateApiToken, looksLikeApiToken } from "../services/api-token.service.js";

// Statuses a verified Bearer token is allowed to act as. Anything else (suspended,
// re-deactivated, anonymized/deleted, still pending) means the account is not
// currently usable even though the JWT signature itself is still valid.
const USABLE_STATUSES = new Set(["active"]);

// Role name and permissions are copied into the session / JWT at login, so on their own
// they would stay as they were until the user signs in again (up to 14 days for a web
// session). Both auth paths overwrite that copy with what the database says now.
// `role === undefined` means the lookup did not return the field (leave the copy alone);
// `role === null` means the account points at a role that no longer exists - no permissions.
export function currentRoleFields(authState) {
  const role = authState?.role;
  if (role === undefined) return {};
  if (role === null) return { roleId: null, roleName: "user", permissions: [] };
  if (!role.name) return {}; // not populated - nothing reliable to copy
  return { roleId: String(role._id), roleName: role.name, permissions: [...(role.permissions || [])] };
}

// A verified JWT's signature/expiry alone says nothing about whether the account
// has since been suspended or deactivated - jwt.verify (crypto.util.js's
// verifyJwt) only proves the token was issued by us and hasn't expired yet, and
// this middleware previously trusted its payload entirely with no DB lookup at
// all. That's exactly the gap a prior security audit found: suspending a user
// flips their `status` in the DB, but any token issued before that kept passing
// auth until it naturally expired (see user.model.js's `status`/`tokenValidAfter`
// field comments). This one lightweight, projected-fields-only lookup (see
// user.repository.js's findAuthStateById) closes it: reject if the account isn't
// currently "active", or if the token was issued (`iat`) before tokenValidAfter -
// i.e. before the account's last suspend/deactivate.
async function assertTokenStillValid(decoded) {
  // A token issued for one specific purpose (today only the 2FA challenge, see auth.service.js's
  // signTwoFactorChallenge) is signed with the same secret but is NOT an access token. Role and
  // permissions are read from the database below, so accepting it here would skip the second factor.
  if (decoded.purpose) {
    throw new AuthenticationError("Token nije validan ili je istekao");
  }
  const authState = await userRepo.findAuthStateById(decoded.id);
  if (!authState) {
    throw new AuthenticationError("Nalog ne postoji");
  }
  if (authState.status === "suspended") {
    throw new AuthenticationError("Nalog je suspendovan.");
  }
  if (!USABLE_STATUSES.has(authState.status)) {
    throw new AuthenticationError("Nalog nije aktivan.");
  }
  if (authState.tokenValidAfter && decoded.iat && decoded.iat * 1000 < new Date(authState.tokenValidAfter).getTime()) {
    throw new AuthenticationError("Nalog je suspendovan.");
  }
  return authState;
}

// Web sessions live for days and carry a snapshot of role/permissions taken at
// login, so on their own they would keep working after an admin suspends the
// account, changes its role or a password reset revokes credentials. This runs
// early on every request (mounted in app.js, before locals) and, at most once per
// SESSION_RECHECK_MS per session, re-reads the account's auth state (status,
// tokenValidAfter and the role, the same fields the Bearer-token path checks). A
// session that no longer qualifies is logged out in place; one that does gets its
// role name and permissions refreshed, so editing a role applies within
// SESSION_RECHECK_MS without logging anyone out. If the lookup itself fails the
// session is left alone - an outage must not log everybody out.
export const SESSION_RECHECK_MS = 60 * 1000;

export async function sessionRevalidation(req, res, next) {
  const session = req.session;
  if (!session?.isLoggedIn || !session.user?.id) return next();

  const now = Date.now();
  if (session.authCheckedAt && now - session.authCheckedAt < SESSION_RECHECK_MS) return next();

  try {
    const authState = await userRepo.findAuthStateById(session.user.id);
    const revokedAt = authState?.tokenValidAfter ? new Date(authState.tokenValidAfter).getTime() : 0;
    // sessions created before loginAt existed are treated as stale only by status
    const staleByTime = revokedAt && session.loginAt && session.loginAt < revokedAt;
    if (!authState || !USABLE_STATUSES.has(authState.status) || staleByTime) {
      session.isLoggedIn = false;
      delete session.user;
      delete session.loginAt;
      delete session.authCheckedAt;
      return next();
    }
    Object.assign(session.user, currentRoleFields(authState));
    session.authCheckedAt = now;
  } catch (error) {
    // keep the session, retry on the next request
  }
  next();
}

export function webAuthMiddleware(req, res, next) {
  if (req.session?.isLoggedIn) {
    req.user = req.session.user;
    return next();
  }

  req.flash("error", "Morate biti prijavljeni da biste pristupili ovoj stranici");
  return res.redirect(`/prijava?redirect=${encodeURIComponent(req.originalUrl)}`);
}

export function optionalWebAuth(req, res, next) {
  if (req.session?.isLoggedIn) {
    req.user = req.session.user;
  }
  next();
}

export async function apiAuthMiddleware(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader?.startsWith("Bearer ")) {
    return next(new AuthenticationError("Nedostaje token za autorizaciju"));
  }

  // Router-level apiAuthMiddleware runs more than once per request (mount + each route file);
  // a token request that already passed the first time is not re-checked against the database.
  if (req.user?.via === "api-token") return next();

  const rawToken = authHeader.split(" ")[1];
  if (looksLikeApiToken(rawToken)) {
    // API tokeni (elk_...) važe SAMO za admin API; nikad za /me, /employee, /partner, korpu...
    if (!req.originalUrl.startsWith("/api/v1/admin")) {
      return next(new AuthenticationError("Ovaj token ne važi za tražene rute."));
    }
    try {
      req.user = await authenticateApiToken(rawToken, { ip: req.ip });
      return next();
    } catch (error) {
      return next(error instanceof AuthenticationError ? error : new AuthenticationError("Token nije validan ili je istekao"));
    }
  }

  let decoded;
  try {
    const token = rawToken;
    // verifyJwt (crypto.util.js) instead of calling the jsonwebtoken library
    // directly here - same JWT_SECRET validation-at-startup and single place that
    // knows how tokens are signed/verified, rather than this file quietly
    // reaching around that service with its own `import jwt from "jsonwebtoken"`.
    decoded = verifyJwt(token);
  } catch (error) {
    return next(new AuthenticationError("Token nije validan ili je istekao"));
  }

  let authState;
  try {
    authState = await assertTokenStillValid(decoded);
  } catch (error) {
    return next(error instanceof AuthenticationError ? error : new AuthenticationError("Token nije validan ili je istekao"));
  }

  req.user = { ...decoded, ...currentRoleFields(authState) };
  next();
}

export async function optionalApiAuth(req, res, next) {
  const authHeader = req.headers.authorization;

  if (authHeader?.startsWith("Bearer ")) {
    try {
      const decoded = verifyJwt(authHeader.split(" ")[1]);
      const authState = await assertTokenStillValid(decoded);
      req.user = { ...decoded, ...currentRoleFields(authState) };
    } catch (error) {
      // not logged in (or account suspended/deactivated since the token was
      // issued) - ignore, this is optional
    }
  }
  next();
}
