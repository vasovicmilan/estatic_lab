import userRepo from "../repositories/user.repository.js";
import orderRepo from "../repositories/order.repository.js";
import appointmentRepo from "../repositories/appointment.repository.js";
import packagePurchaseRepo from "../repositories/package-purchase.repository.js";
import employeeRepo from "../repositories/employee.repository.js";
import partnerRepo from "../repositories/partner.repository.js";
import * as clubRepo from "../repositories/club.repository.js";
import clubPrivacyService from "./club-privacy.service.js";
import roleService from "./role.service.js";
import productService from "./product.service.js";
import { mapUsersForAdminList, mapUserForAdminDetail, mapUserForProfile, mapUserAddresses, mapUserCart } from "../mappers/user.mapper.js";
import { hashPassword, comparePasswords, generateRandomToken } from "../utils/crypto.util.js";
import { validationError, notFound, conflict, unauthorized, badRequest } from "../utils/error.util.js";
import { logInfo } from "../utils/logger.util.js";
import { buildPhoneRecord } from "../utils/phone.util.js";
import { buildAddressRecord } from "../utils/address.util.js";
import { getPasswordProblem } from "../utils/password-policy.util.js";

// Ista pravila kao u validatoru (utils/password-policy.util.js): servis ih proverava i sam, jer se poziva
// i iz tokova koji ne prolaze kroz validator (npr. zakazani poslovi, API, budući pozivi).
function assertPasswordPolicy(password) {
  const problem = getPasswordProblem(password);
  if (problem) badRequest(problem);
}

const RESET_TOKEN_TTL_MS = 60 * 60 * 1000; // 1h
const CONFIRM_TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24h

function validateRegistrationData(data) {
  if (!data) validationError("data");
  if (!data.email) validationError("email");
  if (!data.password) validationError("password");
  if (!data.firstName) validationError("firstName");
  if (!data.lastName) validationError("lastName");
  if (data.password !== (data.passwordConfirm || data.confirmedPassword)) {
    badRequest("Lozinke se ne poklapaju");
  }
  assertPasswordPolicy(data.password);
}

export async function listUsers({ search = "", status, role, provider, excludeUserId = null, limit = 10, page = 1, sort = undefined } = {}) {
  const result = await userRepo.findUsers({
    search,
    limit,
    page,
    filters: { status, role, provider, excludeId: excludeUserId },
    populateFields: [{ path: "role", select: "name permissions" }],
    ...(sort ? { sort } : {}),
  });
  return { data: mapUsersForAdminList(result.data), total: result.total, page: result.page, limit: result.limit, totalPages: result.totalPages };
}

export async function getUserById(userId) {
  if (!userId) validationError("userId");
  const user = await userRepo.findUserById(userId, { populateFields: [{ path: "role", select: "name permissions" }] });
  if (!user) notFound("Korisnik");
  return mapUserForAdminDetail(user);
}

export async function findUserProfile(userId) {
  if (!userId) validationError("userId");
  const user = await userRepo.findUserById(userId, { populateFields: [{ path: "role", select: "name" }], withPassword: true });
  if (!user) notFound("Korisnik");
  return mapUserForProfile(user);
}

export async function findUserByEmail(email) {
  if (!email) return null;
  return userRepo.findUserByEmail(email, { populateFields: [{ path: "role", select: "name permissions" }] });
}

export async function findUserForLogin(email) {
  if (!email) validationError("email");
  return userRepo.findUserByEmailWithPassword(email, { populateFields: [{ path: "role", select: "name permissions" }] });
}

async function resolveRegistrationRole() {
  const userCount = await userRepo.countUsers();
  const isFirstUser = userCount === 0;

  if (isFirstUser) {
    const adminRole = await roleService.findRoleByName("admin");
    if (!adminRole) badRequest("Rola 'admin' nije konfigurisana - pokrenite seed rola pre registracije");
    return { role: adminRole, isFirstUser: true };
  }

  const userRole = await roleService.findRoleByName("user");
  if (!userRole) badRequest("Podrazumevana rola za korisnike nije konfigurisana");
  return { role: userRole, isFirstUser: false };
}

export async function registerUser(data) {
  validateRegistrationData(data);

  const existing = await userRepo.findUserByEmail(data.email);
  if (existing) conflict("Nalog sa ovim email-om već postoji");

  const { role, isFirstUser } = await resolveRegistrationRole();

  const passwordHash = await hashPassword(data.password);
  const confirmToken = generateRandomToken();

  const created = await userRepo.createUser({
    email: data.email.toLowerCase().trim(),
    password: passwordHash,
    firstName: data.firstName,
    lastName: data.lastName,
    phone: buildPhoneRecord(data.phone),
    role: role._id,
    provider: "local",
    // the first user has no one to send/click a confirmation link, so skip straight to active
    status: isFirstUser ? "active" : "pending",
    confirmed: isFirstUser,
    confirmToken: isFirstUser ? null : confirmToken,
    confirmTokenExpiration: isFirstUser ? null : new Date(Date.now() + CONFIRM_TOKEN_TTL_MS),
  });

  logInfo("User registered", { userId: created._id, email: created.email, isFirstUser, roleName: role.name });

  return { id: created._id.toString(), email: created.email, firstName: created.firstName, lastName: created.lastName, confirmToken: isFirstUser ? null : confirmToken, isFirstUser };
}

// Same account-state rules login() applies to password sign-in: a suspended or
// not-yet-confirmed account must not get in through the Google door either.
function assertGoogleLoginAllowed(user) {
  if (user.status === "suspended") unauthorized("Vaš nalog je suspendovan");
  if (user.status === "pending") unauthorized("Nalog nije potvrđen. Proverite vaš email.");
}

export async function findOrCreateGoogleUser(googleData) {
  if (!googleData?.email) validationError("email");
  if (!googleData?.googleId) validationError("googleId");

  let user = await userRepo.findUserByGoogleId(googleData.googleId);
  if (user) {
    assertGoogleLoginAllowed(user);
    return user;
  }

  // an account may already exist locally under the same email - link the Google id
  // instead of creating a duplicate account. Only when Google itself says the address
  // is verified: otherwise whoever controls an unverified Google-side address could
  // attach their Google id to somebody else's local account and sign in as them.
  user = await userRepo.findUserByEmail(googleData.email);
  if (user) {
    assertGoogleLoginAllowed(user);
    if (googleData.emailVerified !== true) {
      unauthorized("Google nalog nema potvrđenu email adresu");
    }
    return userRepo.updateUserById(user._id, {
      googleId: googleData.googleId,
      avatar: user.avatar || googleData.avatar || "",
    });
  }

  if (googleData.emailVerified !== true) {
    unauthorized("Google nalog nema potvrđenu email adresu");
  }

  const { role, isFirstUser } = await resolveRegistrationRole();

  const created = await userRepo.createUser({
    email: googleData.email.toLowerCase().trim(),
    firstName: googleData.firstName || "Korisnik",
    lastName: googleData.lastName || "",
    googleId: googleData.googleId,
    avatar: googleData.avatar || "",
    provider: "google",
    role: role._id,
    status: "active",
    confirmed: true,
  });

  if (isFirstUser) {
    logInfo("First user registered via Google - auto-promoted to admin", { userId: created._id, email: created.email });
  }

  logInfo("User registered via Google", { userId: created._id, email: created.email });
  return created;
}

/**
 * Core of the guest-booking flow (see appointment.service.js). Looked up BEFORE the
 * booking transaction starts (read-only); if no account exists, the caller creates one
 * INSIDE the same transaction as the appointment write, passing the session through here.
 * `status: "guest"` + resetToken doubles as the "claim your account" link - same email
 * flow as a normal password reset.
 */
export async function createGuestUser({ firstName, lastName, email, phone }, { session } = {}) {
  if (!email) validationError("email");
  if (!firstName) validationError("firstName");

  const role = await roleService.findRoleByName("user");
  if (!role) badRequest("Podrazumevana rola za korisnike nije konfigurisana");

  const resetToken = generateRandomToken();

  const created = await userRepo.createUser(
    {
      email: email.toLowerCase().trim(),
      firstName,
      lastName: lastName || "",
      phone: buildPhoneRecord(phone),
      role: role._id,
      provider: "local",
      status: "guest",
      confirmed: false,
      resetToken,
      resetTokenExpiration: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), // 30 days to claim
    },
    { session }
  );

  return created;
}

export async function confirmAccount(token) {
  if (!token) validationError("token");
  const user = await userRepo.findUserByConfirmToken(token);
  if (!user) badRequest("Link za potvrdu naloga je nevažeći ili istekao");

  await userRepo.updateUserById(user._id, {
    confirmed: true,
    status: "active",
    confirmToken: null,
    confirmTokenExpiration: null,
  });

  logInfo("Account confirmed", { userId: user._id, email: user.email });
  return { email: user.email, firstName: user.firstName };
}

export async function setPasswordResetToken(userId) {
  if (!userId) validationError("userId");
  const token = generateRandomToken();
  await userRepo.updateUserById(userId, {
    resetToken: token,
    resetTokenExpiration: new Date(Date.now() + RESET_TOKEN_TTL_MS),
  });
  return { token };
}

export async function resetPassword(token, newPassword) {
  if (!token) validationError("token");
  if (!newPassword) validationError("newPassword");
  assertPasswordPolicy(newPassword);

  const user = await userRepo.findUserByResetToken(token);
  if (!user) badRequest("Link za reset lozinke je nevažeći ili istekao");

  const passwordHash = await hashPassword(newPassword);
  const wasGuest = user.status === "guest";
  // Covers both the guest-claim case and a Google-only account using "forgot
  // password" to set a local password for the first time - either way there was
  // no password on file before this call, so the confirmation email sent for
  // user:password_changed below should read "password set", not "changed".
  const wasPasswordSetup = !user.password;

  await userRepo.updateUserById(user._id, {
    password: passwordHash,
    resetToken: null,
    resetTokenExpiration: null,
    // a reset means the old credentials may be compromised - drop every session/token issued before it
    tokenValidAfter: new Date(),
    // claiming a guest account also confirms it, since they proved control of the inbox
    ...(wasGuest ? { status: "active", confirmed: true } : {}),
  });

  logInfo("Password reset", { userId: user._id, wasGuest, wasPasswordSetup });
  return { email: user.email, firstName: user.firstName, wasPasswordSetup };
}

export async function changePassword(userId, oldPassword, newPassword) {
  if (!userId) validationError("userId");
  if (!oldPassword) validationError("oldPassword");
  if (!newPassword) validationError("newPassword");
  assertPasswordPolicy(newPassword);

  const user = await userRepo.findUserByIdWithPassword(userId);
  if (!user) notFound("Korisnik");
  if (!user.password) badRequest("Nalog nema podešenu lozinku (prijavljeni ste preko Google-a)");

  const isValid = await comparePasswords(oldPassword, user.password);
  if (!isValid) unauthorized("Trenutna lozinka nije ispravna");

  const passwordHash = await hashPassword(newPassword);
  await userRepo.updateUserById(userId, { password: passwordHash });

  logInfo("Password changed", { userId });
  return { email: user.email, firstName: user.firstName };
}

// Lets a user who has never had a local password (today: Google-only accounts -
// see user.model.js's password field, select:false and simply unset until a
// password exists) set one for the first time from their own profile, without
// going through the forgot-password email flow. Deliberately refuses when a
// password already exists - that account already went through registration or a
// previous set/reset/change, so any further password update belongs to
// changePassword (which requires proving the current password), not this.
export async function setPassword(userId, newPassword) {
  if (!userId) validationError("userId");
  if (!newPassword) validationError("newPassword");
  assertPasswordPolicy(newPassword);

  const user = await userRepo.findUserByIdWithPassword(userId);
  if (!user) notFound("Korisnik");
  if (user.password) badRequest("Nalog već ima podešenu lozinku. Koristite promenu lozinke.");

  const passwordHash = await hashPassword(newPassword);
  await userRepo.updateUserById(userId, { password: passwordHash });

  logInfo("Password set for the first time", { userId });
  // login() only ever checks user.password (not `provider`) to decide whether an
  // account can use email+password auth - persisting the hash above is already
  // enough to make that check pass, no separate "hasPassword"/provider flip needed.
  return { email: user.email, firstName: user.firstName, wasPasswordSetup: true };
}

export async function deactivateAccount(userId, password) {
  if (!userId) validationError("userId");
  const user = await userRepo.findUserByIdWithPassword(userId);
  if (!user) notFound("Korisnik");

  if (user.password) {
    if (!password) validationError("password");
    const isValid = await comparePasswords(password, user.password);
    if (!isValid) unauthorized("Lozinka nije ispravna");
  }

  // tokenValidAfter revokes any Bearer token already issued for this account (see
  // user.model.js's field comment and auth.middleware.js's apiAuthMiddleware) - the
  // session itself is destroyed by the caller (auth.controller.js/me.controller.js),
  // but a Bearer-token client has no session for that to touch.
  await userRepo.updateUserById(userId, { status: "inactive", tokenValidAfter: new Date() });
  logInfo("Account deactivated", { userId });
  return { email: user.email, firstName: user.firstName };
}

/**
 * The "right to be forgotten" path - scrubs PII on the live account but keeps the
 * document and its ObjectId, so every historical Order/Appointment/PackagePurchase
 * reference stays valid (those already carry their own contactSnapshot/userSnapshot
 * of what the name actually was at the time, so nothing there needs to change).
 * This is deliberately NOT the same as deactivateAccount above: deactivation just
 * pauses login and leaves all PII intact and reversible; this permanently destroys
 * it and is not reversible. Distinct from a true hard delete (deleteUser below),
 * which removes the document entirely and is only safe when nothing references it.
 */
export async function anonymizeUser(userId, { actorId = null } = {}) {
  if (!userId) validationError("userId");
  assertNotOwnAccount(userId, actorId);
  const existing = await userRepo.findUserById(userId);
  if (!existing) notFound("Korisnik");

  // first, while the account still carries the e-mail the sign-ups were made with
  await clubPrivacyService.eraseClubData(userId, existing.email);

  await userRepo.updateUserById(userId, {
    $set: {
      status: "deleted",
      firstName: "Obrisan",
      lastName: "korisnik",
      email: `obrisan-${userId}@obrisan.local`,
      phone: { hash: null, encrypted: null },
      addresses: [],
      cart: [],
      avatar: "",
      password: null,
      resetToken: null,
      resetTokenExpiration: null,
      confirmToken: null,
      confirmTokenExpiration: null,
    },
    // googleId is sparse+unique - setting it to null would still count as "has the
    // field" for a sparse index, so a second anonymized account would collide on
    // uniqueness. $unset removes it entirely, matching how an account without
    // Google sign-in never had the field in the first place.
    $unset: { googleId: 1 },
  });

  logInfo("User anonymized", { userId });
  return { success: true };
}

export async function updateProfile(userId, data) {
  if (!userId) validationError("userId");
  const allowed = { firstName: data.firstName, lastName: data.lastName };
  if (data.phone !== undefined) {
    allowed.phone = buildPhoneRecord(data.phone);
  }
  const updated = await userRepo.updateUserById(userId, allowed);
  if (!updated) notFound("Korisnik");
  return mapUserForProfile(updated);
}

// The only admin must not be able to lock themselves out; another admin can still do it for them.
function assertNotOwnAccount(userId, actorId) {
  if (actorId && String(actorId) === String(userId)) badRequest("Sopstveni nalog ne možete da blokirate, obrišete niti da mu promenite rolu.");
}

// personal data is gone for good, so such an account must not come back into use
function assertNotAnonymized(user) {
  if (user.status === "deleted") badRequest("Nalog je anonimizovan i ne može ponovo da se koristi.");
}

export async function updateUserStatus(userId, status, { actorId = null } = {}) {
  if (!userId) validationError("userId");
  if (!status) validationError("status");
  if (status !== "active") assertNotOwnAccount(userId, actorId);
  const existing = await userRepo.findUserById(userId);
  if (!existing) notFound("Korisnik");
  assertNotAnonymized(existing);

  const updateData = { status };
  // Revokes any Bearer token already issued for this account the moment an admin
  // suspends/deactivates it (see user.model.js's tokenValidAfter comment and
  // auth.middleware.js's apiAuthMiddleware) - without this, a token issued before
  // the status change kept passing auth until it naturally expired. Deliberately
  // NOT set when moving to "active"/any other status - see the model field's own
  // comment on why reactivation must not touch it.
  if (status === "suspended" || status === "inactive") {
    updateData.tokenValidAfter = new Date();
  }

  const updated = await userRepo.updateUserById(userId, updateData);
  if (!updated) notFound("Korisnik");
  logInfo("User status changed", { userId, status });
  return mapUserForAdminDetail(updated);
}

export async function updateUserRole(userId, roleId, { actorId = null } = {}) {
  if (!userId) validationError("userId");
  if (!roleId) validationError("roleId");
  assertNotOwnAccount(userId, actorId);
  // tokenValidAfter also ends web sessions started earlier (sessionRevalidation in
  // auth.middleware.js) - their permission snapshot was taken with the old role.
  const updated = await userRepo.updateUserById(userId, { role: roleId, tokenValidAfter: new Date() });
  if (!updated) notFound("Korisnik");
  logInfo("User role changed", { userId, roleId });
  return mapUserForAdminDetail(updated);
}

export async function updateLastLogin(userId) {
  return userRepo.updateLastLogin(userId);
}

export async function verifyUserByAdmin(userId) {
  if (!userId) validationError("userId");
  const existing = await userRepo.findUserById(userId);
  if (!existing) notFound("Korisnik");
  assertNotAnonymized(existing);
  const updated = await userRepo.updateUserById(userId, { confirmed: true, status: "active", confirmToken: null });
  if (!updated) notFound("Korisnik");
  return mapUserForAdminDetail(updated);
}

export async function findUserById(userId) {
  if (!userId) return null;
  return userRepo.findUserById(userId, { populateFields: [{ path: "role", select: "name" }] });
}

/**
 * True hard delete - only safe for an account with genuinely no historical
 * footprint (never ordered, never booked, never bought a package, no staff/partner
 * link). Testimonial is deliberately NOT checked here: it stores its own `name`
 * field independent of the User account (see testimonial.model.js), so a dangling
 * `user` ref there doesn't lose any readable information. For an account that DOES
 * have history, use anonymizeUser above instead - erasing PII without breaking
 * every Order/Appointment/PackagePurchase that references it.
 */
export async function deleteUser(userId, { actorId = null } = {}) {
  if (!userId) validationError("userId");
  assertNotOwnAccount(userId, actorId);
  const existing = await userRepo.findUserById(userId);
  if (!existing) notFound("Korisnik");

  const [orderCount, appointmentCount, purchaseCount, employee, partner, clubCard] = await Promise.all([
    orderRepo.countOrders({ user: userId }),
    appointmentRepo.countAppointments({ userId }),
    packagePurchaseRepo.countPackagePurchases({ user: userId }),
    employeeRepo.findEmployeeByUserId(userId),
    partnerRepo.findPartnerByUserId(userId),
    clubRepo.findCardByUser(userId),
  ]);

  if (orderCount > 0) badRequest("Korisnik ima porudžbine - ne može biti trajno obrisan. Koristite brisanje ličnih podataka umesto toga.");
  if (appointmentCount > 0) badRequest("Korisnik ima termine - ne može biti trajno obrisan. Koristite brisanje ličnih podataka umesto toga.");
  if (purchaseCount > 0) badRequest("Korisnik ima kupljene pakete - ne može biti trajno obrisan. Koristite brisanje ličnih podataka umesto toga.");
  if (employee) badRequest("Korisnik je povezan sa profilom zaposlenog - prvo uklonite tu vezu.");
  if (partner) badRequest("Korisnik je povezan sa profilom partnera - prvo uklonite tu vezu.");

  if (clubCard) badRequest("Korisnik ima člansku karticu kluba - prvo obrišite karticu ili koristite brisanje ličnih podataka.");

  await clubPrivacyService.eraseClubData(userId, existing.email);
  await userRepo.deleteUserById(userId);
  logInfo("User deleted", { userId });
  return { success: true };
}

// ==================== CART ====================
// Cart lines are deliberately NOT a stock reservation - stock is only actually
// reserved at checkout (see temporary-order.service.js). Adding to cart just checks
// the variant currently exists and is active; a soft "prekoracenje" flag (see
// mapUserCart) tells the UI when a line now exceeds available stock, but nothing
// here blocks it - the authoritative check happens once, at checkout.

const CART_PRODUCT_POPULATE = [{ path: "cart.product", select: "name slug sku image isActive variations shippingClass" }];

export async function getCart(userId) {
  if (!userId) validationError("userId");
  const user = await userRepo.findUserById(userId, { populateFields: CART_PRODUCT_POPULATE });
  if (!user) notFound("Korisnik");
  return mapUserCart(user);
}

// Cheap total-item-count for the nav cart badge - no product population, just sums
// quantities from the raw cart array. Never throws on a missing user (returns 0
// instead) since this runs on every page load via locals.config.js, not from a
// request a user can retry.
export async function getCartItemCount(userId) {
  if (!userId) return 0;
  const user = await userRepo.findUserCartQuantities(userId);
  if (!user) return 0;
  return (user.cart || []).reduce((sum, line) => sum + (line.quantity || 0), 0);
}

// ==================== CART ABANDONMENT ====================
// Thin pass-throughs to the repository queries - cart-reminder-jobs.js is the
// only caller, kept here rather than having the job import the repository
// directly, same layering as everywhere else in the codebase.

export async function findUsersDueForCartReminderStage1(olderThan) {
  return userRepo.findUsersDueForCartReminderStage1(olderThan);
}

export async function findUsersDueForCartReminderStage2(olderThan, cooldownBefore) {
  return userRepo.findUsersDueForCartReminderStage2(olderThan, cooldownBefore);
}

export async function markCartReminderSent(userId, stage) {
  return userRepo.markCartReminderSent(userId, stage);
}

export async function addToCart(userId, { productId, variantId, quantity = 1 }) {
  if (!userId) validationError("userId");
  if (!productId) validationError("productId");
  if (!variantId) validationError("variantId");
  if (!quantity || quantity <= 0) validationError("quantity");

  // throws if the variant doesn't exist or isn't active
  await productService.getVariationRaw(productId, variantId);

  const incremented = await userRepo.incrementCartItemQuantity(userId, productId, variantId, quantity);
  if (!incremented) {
    await userRepo.addCartItem(userId, { product: productId, variant: variantId, quantity });
  }

  logInfo("Cart item added", { userId, productId, variantId, quantity });
  return getCart(userId);
}

export async function updateCartItemQuantity(userId, cartItemId, quantity) {
  if (!userId) validationError("userId");
  if (!cartItemId) validationError("cartItemId");
  if (quantity == null) validationError("quantity");

  if (quantity <= 0) {
    await userRepo.removeCartItem(userId, cartItemId);
  } else {
    const updated = await userRepo.setCartItemQuantity(userId, cartItemId, quantity);
    if (!updated) notFound("Stavka korpe");
  }

  return getCart(userId);
}

export async function removeFromCart(userId, cartItemId) {
  if (!userId) validationError("userId");
  if (!cartItemId) validationError("cartItemId");
  await userRepo.removeCartItem(userId, cartItemId);
  return getCart(userId);
}

export async function clearCart(userId) {
  if (!userId) validationError("userId");
  await userRepo.clearCart(userId);
  return { success: true };
}

/**
 * Merges a guest's session-held cart into their own cart at login - matching
 * quantities of matching (product, variant) pairs are summed, everything else is
 * appended. The merge arithmetic lives here deliberately (not in the repository -
 * see user.repository.js's replaceCart comment): it's business logic, the
 * repository just persists whatever this computes.
 */
export async function mergeGuestCart(userId, guestCartItems = []) {
  if (!userId) validationError("userId");
  if (!guestCartItems.length) return getCart(userId);

  const user = await userRepo.findUserById(userId);
  if (!user) notFound("Korisnik");

  const merged = (user.cart || []).map((line) => ({
    product: line.product.toString(),
    variant: line.variant?.toString() || null,
    quantity: line.quantity,
  }));

  for (const guestLine of guestCartItems) {
    const existing = merged.find(
      (l) => l.product === String(guestLine.productId) && l.variant === (guestLine.variantId ? String(guestLine.variantId) : null)
    );
    if (existing) {
      existing.quantity += guestLine.quantity;
    } else {
      merged.push({ product: guestLine.productId, variant: guestLine.variantId || null, quantity: guestLine.quantity });
    }
  }

  await userRepo.replaceCart(userId, merged);
  logInfo("Guest cart merged", { userId, mergedLines: guestCartItems.length });
  return getCart(userId);
}

// ==================== ADDRESSES ====================

export async function getAddresses(userId) {
  if (!userId) validationError("userId");
  const user = await userRepo.findUserById(userId);
  if (!user) notFound("Korisnik");
  return mapUserAddresses(user);
}

export async function addAddress(userId, addressData) {
  if (!userId) validationError("userId");
  const record = buildAddressRecord(addressData);
  if (!record) badRequest("Nepotpuna adresa");

  await userRepo.addAddressToUser(userId, record);

  if (addressData.isDefault) {
    const user = await userRepo.findUserById(userId);
    const justAdded = (user.addresses || []).find((a) => a.hash === record.hash);
    if (justAdded) await userRepo.setDefaultAddress(userId, justAdded._id);
  }

  logInfo("Address added", { userId });
  return getAddresses(userId);
}

export async function removeAddress(userId, addressId) {
  if (!userId) validationError("userId");
  if (!addressId) validationError("addressId");
  await userRepo.removeAddressFromUser(userId, addressId);
  return getAddresses(userId);
}

export async function setDefaultAddress(userId, addressId) {
  if (!userId) validationError("userId");
  if (!addressId) validationError("addressId");
  const updated = await userRepo.setDefaultAddress(userId, addressId);
  if (!updated) notFound("Adresa");
  return getAddresses(userId);
}

export default {
  listUsers,
  getUserById,
  findUserProfile,
  findUserByEmail,
  findUserForLogin,
  registerUser,
  findOrCreateGoogleUser,
  createGuestUser,
  confirmAccount,
  setPasswordResetToken,
  resetPassword,
  changePassword,
  setPassword,
  deactivateAccount,
  anonymizeUser,
  updateProfile,
  updateUserStatus,
  updateUserRole,
  updateLastLogin,
  findUserById,
  verifyUserByAdmin,
  deleteUser,
  getCart,
  getCartItemCount,
  findUsersDueForCartReminderStage1,
  findUsersDueForCartReminderStage2,
  markCartReminderSent,
  addToCart,
  updateCartItemQuantity,
  removeFromCart,
  clearCart,
  mergeGuestCart,
  getAddresses,
  addAddress,
  removeAddress,
  setDefaultAddress,
};