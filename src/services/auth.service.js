import eventEmitter from "../events/event.emitter.js";
import userService from "./user.service.js";
import employeeService from "./employee.service.js";
import partnerService from "./partner.service.js";
import { comparePasswords, signJwt, verifyJwt } from "../utils/crypto.util.js";
import twoFactorService from "./two-factor.service.js";
import { validationError, unauthorized, badRequest } from "../utils/error.util.js";
import { logInfo } from "../utils/logger.util.js";

export async function register(data) {
  const result = await userService.registerUser(data);

  if (!result.isFirstUser) {
    eventEmitter.emit("user:registered", {
      email: result.email,
      firstName: result.firstName,
      lastName: result.lastName,
      userId: result.id,
      confirmToken: result.confirmToken,
    });
  } else {
    logInfo("First user registered - auto-activated as admin, no confirmation email needed", { userId: result.id, email: result.email });
  }

  return result;
}

export async function login(email, password) {
  if (!email) validationError("email");
  if (!password) validationError("password");

  const user = await userService.findUserForLogin(email);
  if (!user) unauthorized("Pogrešan email ili lozinka");
  if (!user.password) unauthorized("Ovaj nalog je povezan sa Google prijavom");

  if (user.status === "suspended") unauthorized("Vaš nalog je suspendovan");
  if (user.status === "pending") unauthorized("Nalog nije potvrđen. Proverite vaš email.");

  const isValid = await comparePasswords(password, user.password);
  if (!isValid) unauthorized("Pogrešan email ili lozinka");

  await userService.updateLastLogin(user._id);
  if (user.status === "inactive") {
    await userService.updateUserStatus(user._id, "active");
  }

  return buildLoginResult(user);
}

// Drugi korak za API: posle ispravne lozinke nalog sa pristupom admin panelu dobija samo kratkotrajan
// "challenge" token (važi 5 minuta, samo za /auth/2fa/verify), a pravi token tek posle ispravnog koda.
// Nalog bez uključene dvostepene provere ne dobija ništa: uključuje se jednom, prijavom na veb sajt.
export function signTwoFactorChallenge(user) {
  return signJwt({ id: user.id, email: user.email, purpose: "2fa-challenge" }, { expiresIn: "5m" });
}

export async function completeTwoFactorLogin(challengeToken, code) {
  let decoded;
  try {
    decoded = verifyJwt(challengeToken);
  } catch {
    unauthorized("Token za dvostepenu proveru nije validan ili je istekao");
  }
  if (decoded?.purpose !== "2fa-challenge" || !decoded.email) unauthorized("Token za dvostepenu proveru nije validan ili je istekao");

  const check = await twoFactorService.verifyLoginCode(decoded.id, code);
  if (!check.ok) unauthorized(check.locked ? "Previše pogrešnih kodova, pokušajte ponovo za 15 minuta" : "Kod nije ispravan");

  const user = await userService.findUserForLogin(decoded.email);
  if (!user || user.status !== "active") unauthorized("Nalog nije aktivan");
  return buildLoginResult(user);
}

async function buildLoginResult(user) {
  // an admin (or anyone) can also have an Employee profile - see employee.service.js's
  // createEmployee, which no longer overwrites an existing higher-priority role when
  // that happens. Checked here, once, at login, same snapshot-into-session convention
  // already used for roleName/permissions, rather than a DB lookup on every request.
  const employee = await employeeService.findEmployeeByUserId(user._id).catch(() => null);
  // same reasoning and same convention for Partner
  const partner = await partnerService.findPartnerByUserId(user._id).catch(() => null);

  const roleId = (user.role?._id || user.role).toString();
  const roleName = user.role?.name || "user";
  const permissions = user.role?.permissions || [];
  const isEmployee = !!employee;
  const isPartner = !!partner;

  // Token payload now mirrors setSessionUser's session shape (roleName/permissions/
  // isEmployee/isPartner), not just {id, email, role} - previously apiAuthMiddleware
  // would decode a token and set req.user, but adminMiddleware/requirePermission/
  // employeeMiddleware/partnerMiddleware all read req.session.user, so a Bearer-token
  // request could never actually pass any of those gates even with a valid token, and
  // even once those middlewares are fixed to read req.user, the old token shape had
  // nothing for them to check. The embedded roleName/permissions are only the value at
  // login: apiAuthMiddleware replaces them with the current ones from the database on
  // every request (see auth.middleware.js's currentRoleFields).
  const token = signJwt({ id: user._id, email: user.email, roleId, roleName, permissions, isEmployee, isPartner });

  logInfo("User logged in", { userId: user._id, email: user.email });

  return {
    id: user._id.toString(),
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    roleId,
    roleName,
    permissions,
    isEmployee,
    isPartner,
    token,
  };
}

export async function googleAuth(googleData) {
  if (!googleData?.email) validationError("email");
  if (!googleData?.googleId) validationError("googleId");

  const created = await userService.findOrCreateGoogleUser(googleData);
  await userService.updateLastLogin(created._id);

  // findOrCreateGoogleUser doesn't populate role - re-fetch so the session gets a role name
  const user = await userService.findUserByEmail(created.email);

  const isNewUser = !user.createdAt || Date.now() - new Date(user.createdAt).getTime() < 5000;
  const employee = await employeeService.findEmployeeByUserId(user._id).catch(() => null);
  const partner = await partnerService.findPartnerByUserId(user._id).catch(() => null);

  const roleId = (user.role?._id || user.role).toString();
  const roleName = user.role?.name || "user";
  const permissions = user.role?.permissions || [];
  const isEmployee = !!employee;
  const isPartner = !!partner;

  // Same reasoning as login()'s token above - payload mirrors the session shape so
  // adminMiddleware/requirePermission/employeeMiddleware/partnerMiddleware can gate a
  // Bearer-token request the same way they gate a session one.
  const token = signJwt({ id: user._id, email: user.email, roleId, roleName, permissions, isEmployee, isPartner });

  if (isNewUser) {
    eventEmitter.emit("user:registered", { email: user.email, firstName: user.firstName, lastName: user.lastName, userId: user._id, provider: "google" });
  }

  return {
    user: {
      id: user._id.toString(),
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      roleId,
      roleName,
      permissions,
      isEmployee,
      isPartner,
      token,
    },
    isNewUser,
  };
}

export async function verifyAccount(token) {
  if (!token) validationError("token");
  const result = await userService.confirmAccount(token);
  eventEmitter.emit("user:confirmed", result);
  return result;
}

export async function requestPasswordReset(email) {
  if (!email) validationError("email");
  // findUserForLogin (not findUserByEmail) - same "does this account exist" lookup,
  // but also opts back into the select:false password field, which is the only way
  // to tell here whether this is a Google-only account (no password yet) so the
  // email sent below can say "set a password" instead of "reset your password".
  const user = await userService.findUserForLogin(email);
  // deliberately the same response whether or not the email exists - don't leak
  // account existence through response timing/content
  if (!user) return { message: "Ako email postoji, poslat je link za reset lozinke" };

  const result = await userService.setPasswordResetToken(user._id);
  eventEmitter.emit("user:password_reset_requested", {
    email: user.email,
    firstName: user.firstName,
    resetToken: result.token,
    // Google-only account, never had a local password - reuses the exact same
    // reset-token link/flow, just with different email wording (see
    // email.service.js's sendPasswordResetEmail / views/emails/password-reset.ejs).
    // A user who already has a password keeps getting the normal "reset" copy.
    isPasswordSetup: !user.password,
  });
  return { message: "Ako email postoji, poslat je link za reset lozinke" };
}

export async function resetPassword(token, newPassword, confirmPassword) {
  if (!token) validationError("token");
  if (!newPassword) validationError("newPassword");
  if (newPassword !== confirmPassword) badRequest("Lozinke se ne poklapaju");

  const result = await userService.resetPassword(token, newPassword);
  eventEmitter.emit("user:password_changed", result);
  return result;
}

export async function changePassword(userId, oldPassword, newPassword, confirmPassword) {
  if (newPassword !== confirmPassword) badRequest("Lozinke se ne poklapaju");
  const result = await userService.changePassword(userId, oldPassword, newPassword);
  eventEmitter.emit("user:password_changed", result);
  return result;
}

// Manual, profile-page equivalent of the forgot-password "set a password" path
// above: same restriction (only when the account has no password yet), same
// user:password_changed notification email, just triggered by the logged-in
// user directly instead of via an emailed token link.
export async function setPassword(userId, newPassword, confirmPassword) {
  if (newPassword !== confirmPassword) badRequest("Lozinke se ne poklapaju");
  const result = await userService.setPassword(userId, newPassword);
  eventEmitter.emit("user:password_changed", result);
  return result;
}

export async function deactivateAccount(userId, password) {
  const result = await userService.deactivateAccount(userId, password);
  eventEmitter.emit("user:deactivated", result);
  return result;
}

export async function resendVerificationEmail(email) {
  if (!email) validationError("email");
  const user = await userService.findUserByEmail(email);
  if (!user) return { message: "Ako email postoji, poslat je novi verifikacioni link" };
  if (user.confirmed) badRequest("Nalog je već verifikovan");

  const result = await userService.setPasswordResetToken(user._id);
  eventEmitter.emit("user:confirmation_resent", { email: user.email, firstName: user.firstName, confirmToken: result.token });
  return { message: "Ako email postoji, poslat je novi verifikacioni link" };
}

export async function verifyAccountByAdmin(userId) {
  if (!userId) validationError("userId");
  return userService.verifyUserByAdmin(userId);
}

export default {
  register,
  login,
  signTwoFactorChallenge,
  completeTwoFactorLogin,
  googleAuth,
  verifyAccount,
  requestPasswordReset,
  resetPassword,
  changePassword,
  setPassword,
  deactivateAccount,
  resendVerificationEmail,
  verifyAccountByAdmin,
};