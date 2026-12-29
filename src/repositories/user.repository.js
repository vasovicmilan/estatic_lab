import User from "../models/user.model.js";
import { buildUserFilter } from "./filters/user.filter.js";
import { resolveLimit, resolveSkip, buildPaginationMeta } from "../utils/pagination.util.js";

function applyPopulate(query, populateFields = []) {
  for (const field of populateFields) {
    query = query.populate(field);
  }
  return query;
}

export async function createUser(data, { session } = {}) {
  const [user] = await User.create([data], { session });
  return user;
}

// withPassword opts back into the `select: false` password field (see
// findUserByEmailWithPassword below) without exposing the hash itself to
// callers - only used where a mapper needs to derive a hasPassword boolean.
export async function findUserById(id, { populateFields = [], session, withPassword = false } = {}) {
  let query = User.findById(id).session(session || null);
  if (withPassword) query = query.select("+password");
  query = applyPopulate(query, populateFields);
  return query.lean();
}

// password is `select: false` on the schema - only this finder opts back in, so a stray
// findUserById never accidentally leaks a password hash into a mapper/presenter
export async function findUserByEmailWithPassword(email, { populateFields = [], session } = {}) {
  let query = User.findOne({ email: email.toLowerCase().trim() })
    .select("+password")
    .session(session || null);
  for (const field of populateFields) query = query.populate(field);
  return query.lean();
}

export async function findUserByEmail(email, { populateFields = [], session } = {}) {
  let query = User.findOne({ email: email.toLowerCase().trim() }).session(session || null);
  query = applyPopulate(query, populateFields);
  return query.lean();
}

export async function findUserByIdWithPassword(id, { session } = {}) {
  return User.findById(id).select("+password").session(session || null).lean();
}

export async function findUserByGoogleId(googleId, { session } = {}) {
  return User.findOne({ googleId }).session(session || null).lean();
}

export async function findUserByResetToken(token, { session } = {}) {
  return User.findOne({ resetToken: token, resetTokenExpiration: { $gt: new Date() } })
    .select("+password")
    .session(session || null)
    .lean();
}

export async function findUserByConfirmToken(token, { session } = {}) {
  return User.findOne({ confirmToken: token, confirmTokenExpiration: { $gt: new Date() } })
    .session(session || null)
    .lean();
}

// populateFields is applied ONCE, as a single populated query - this is the pattern that
// replaces the manual Promise.all-per-document population loop flagged as an N+1 elsewhere
export async function findUsers({
  search = "",
  limit = 20,
  page = 1,
  filters = {},
  populateFields = [{ path: "role", select: "name permissions" }],
  sort = { createdAt: -1, _id: -1 },
  session,
} = {}) {
  const filter = buildUserFilter({ search, ...filters });
  const resolvedLimit = resolveLimit(limit);
  const skip = resolveSkip(page, resolvedLimit);

  let query = User.find(filter)
    .sort(sort)
    .skip(skip)
    .limit(resolvedLimit)
    .session(session || null);
  query = applyPopulate(query, populateFields);

  const [data, total] = await Promise.all([
    query.lean(),
    User.countDocuments(filter).session(session || null),
  ]);

  return { data, ...buildPaginationMeta({ total, page, limit }) };
}

export async function findActiveUsersByRoles(roleIds, { session } = {}) {
  return User.find({ role: { $in: roleIds }, status: "active" }).select("firstName lastName").sort({ firstName: 1, lastName: 1, _id: 1 }).session(session || null).lean();
}

export async function updateUserById(id, updateData, { session } = {}) {
  return User.findByIdAndUpdate(id, updateData, { returnDocument: "after", runValidators: true, session }).lean();
}

export async function updateLastLogin(id, { session } = {}) {
  return User.findByIdAndUpdate(id, { lastLogin: new Date() }, { returnDocument: "after", session }).lean();
}

export async function deleteUserById(id, { session } = {}) {
  return User.findByIdAndDelete(id, { session }).lean();
}

export async function countUsers(filters = {}, { session } = {}) {
  return User.countDocuments(buildUserFilter(filters)).session(session || null);
}

// Used by product.service.js's deleteProductById - unlike Order.items (which
// snapshot title/price/image at purchase time), User.cart[] holds only
// {product, variant, quantity} with no snapshot at all (see cart-item.schema.js's
// own comment on why: the cart is meant to always reflect current price/stock).
// A dangling cart reference would break checkout outright, not just look stale -
// so this has to block, not auto-clean.
export async function countUsersWithProductInCart(productId, { session } = {}) {
  return User.countDocuments({ "cart.product": productId }).session(session || null);
}

// ==================== CART ====================
// {product, variant, quantity} lines only - see cart-item.schema.js. No snapshot
// fields here, so nothing to keep in sync when a product's price or title changes.

export async function incrementCartItemQuantity(userId, product, variant, amount, { session } = {}) {
  return User.findOneAndUpdate(
    { _id: userId, cart: { $elemMatch: { product, variant } } },
    { $inc: { "cart.$[elem].quantity": amount }, $set: { cartUpdatedAt: new Date(), cartReminderStage: 0 } },
    { arrayFilters: [{ "elem.product": product, "elem.variant": variant }], returnDocument: "after", session }
  ).lean();
}

export async function addCartItem(userId, { product, variant = null, quantity = 1 }, { session } = {}) {
  return User.findByIdAndUpdate(
    userId,
    { $push: { cart: { product, variant, quantity } }, $set: { cartUpdatedAt: new Date(), cartReminderStage: 0 } },
    { returnDocument: "after", session }
  ).lean();
}

export async function setCartItemQuantity(userId, cartItemId, quantity, { session } = {}) {
  return User.findOneAndUpdate(
    { _id: userId, "cart._id": cartItemId },
    { $set: { "cart.$.quantity": quantity, cartUpdatedAt: new Date(), cartReminderStage: 0 } },
    { returnDocument: "after", session }
  ).lean();
}

export async function removeCartItem(userId, cartItemId, { session } = {}) {
  return User.findByIdAndUpdate(
    userId,
    { $pull: { cart: { _id: cartItemId } }, $set: { cartUpdatedAt: new Date(), cartReminderStage: 0 } },
    { returnDocument: "after", session }
  ).lean();
}

export async function clearCart(userId, { session } = {}) {
  return User.findByIdAndUpdate(userId, { $set: { cart: [], cartReminderStage: 0 } }, { returnDocument: "after", session }).lean();
}

// used when merging a guest session cart into a just-logged-in user's own cart -
// the merge/dedup arithmetic (matching lines by product+variant, summing quantities)
// belongs in the service layer; this just persists whatever final array it computed
export async function replaceCart(userId, cartItems, { session } = {}) {
  return User.findByIdAndUpdate(
    userId,
    { $set: { cart: cartItems, cartUpdatedAt: new Date(), cartReminderStage: 0 } },
    { returnDocument: "after", session }
  ).lean();
}

// ==================== CART ABANDONMENT ====================
// See user.model.js's cartUpdatedAt/cartReminderStage/cartDiscountOfferedAt
// fields and cart-reminder-jobs.js for how these are used.

export async function findUsersDueForCartReminderStage1(olderThan, { session } = {}) {
  return User.find({
    status: "active",
    "cart.0": { $exists: true },
    cartReminderStage: 0,
    cartUpdatedAt: { $ne: null, $lte: olderThan },
  })
    .select("email firstName cart")
    .session(session || null)
    .lean();
}

export async function findUsersDueForCartReminderStage2(olderThan, cooldownBefore, { session } = {}) {
  return User.find({
    status: "active",
    "cart.0": { $exists: true },
    cartReminderStage: 1,
    cartUpdatedAt: { $ne: null, $lte: olderThan },
    $or: [{ cartDiscountOfferedAt: null }, { cartDiscountOfferedAt: { $lte: cooldownBefore } }],
  })
    .select("email firstName cart")
    .session(session || null)
    .lean();
}

// true for exactly one caller: the client was not asked for a review since `askedBefore`, and now is
export async function claimReviewRequest(userId, askedBefore, now = new Date()) {
  const result = await User.updateOne(
    { _id: userId, $or: [{ reviewRequestedAt: null }, { reviewRequestedAt: { $lt: askedBefore } }] },
    { $set: { reviewRequestedAt: now } }
  );
  return result.modifiedCount === 1;
}

export async function markCartReminderSent(userId, stage, { session } = {}) {
  const update = { cartReminderStage: stage, cartReminderSentAt: new Date() };
  if (stage === 2) update.cartDiscountOfferedAt = new Date();
  return User.findByIdAndUpdate(userId, { $set: update }, { session }).lean();
}

// ==================== ADDRESSES ====================

export async function addAddressToUser(userId, addressRecord, { session } = {}) {
  return User.findByIdAndUpdate(
    userId,
    { $push: { addresses: addressRecord } },
    { returnDocument: "after", session }
  ).lean();
}

export async function removeAddressFromUser(userId, addressId, { session } = {}) {
  return User.findByIdAndUpdate(
    userId,
    { $pull: { addresses: { _id: addressId } } },
    { returnDocument: "after", session }
  ).lean();
}

// Two separate writes, not atomic across both - acceptable here since this is a
// low-contention, single-user-initiated action, same tradeoff already made for
// other admin-side multi-step mutations in this codebase.
export async function setDefaultAddress(userId, addressId, { session } = {}) {
  await User.updateOne({ _id: userId }, { $set: { "addresses.$[].isDefault": false } }, { session });
  return User.findOneAndUpdate(
    { _id: userId, "addresses._id": addressId },
    { $set: { "addresses.$.isDefault": true } },
    { returnDocument: "after", session }
  ).lean();
}

// Projects only `cart` instead of the full document - this runs on every page load
// (see locals.config.js's nav cart-count badge), so it stays as cheap as possible
// rather than reusing the full findUserById + populate path getCart() uses.
export async function findUserCartQuantities(userId, { session } = {}) {
  return User.findById(userId).select("cart").session(session || null).lean();
}

// Same reasoning as findUserCartQuantities above - runs on every Bearer-token
// request (auth.middleware.js's apiAuthMiddleware/optionalApiAuth), so it
// projects only what that revocation check needs (see user.model.js's
// tokenValidAfter) instead of the full document findUserById returns. The role is
// populated with just its name + permissions, so a permission change takes effect for
// people who are already signed in (see auth.middleware.js's currentRoleFields).
export async function findAuthStateById(userId, { session } = {}) {
  return User.findById(userId)
    .select("status tokenValidAfter role")
    .populate({ path: "role", select: "name permissions" })
    .session(session || null)
    .lean();
}

// --- dvostepena provera (vidi services/two-factor.service.js) ---

export async function findTwoFactorState(userId, { session } = {}) {
  return User.findById(userId)
    .select("+twoFactor.secret +twoFactor.recoveryCodes +twoFactor.lastStep +twoFactor.failedAttempts +twoFactor.lockedUntil twoFactor.enabled twoFactor.confirmedAt")
    .session(session || null)
    .lean();
}

export async function saveTwoFactor(userId, { secretEncrypted, recoveryHashes, lastStep }, { session } = {}) {
  return User.updateOne(
    { _id: userId },
    {
      $set: {
        "twoFactor.enabled": true,
        "twoFactor.secret": secretEncrypted,
        "twoFactor.recoveryCodes": recoveryHashes,
        "twoFactor.lastStep": lastStep,
        "twoFactor.confirmedAt": new Date(),
      },
      $unset: { "twoFactor.failedAttempts": "", "twoFactor.lockedUntil": "" },
    },
    { session }
  );
}

// Jedan TOTP kod važi samo jednom: korak se upisuje samo ako je veći od poslednjeg
// iskorišćenog, i to u jednom upitu, pa dva istovremena zahteva ne mogu oba da prođu.
export async function advanceTwoFactorStep(userId, step, { session } = {}) {
  const result = await User.updateOne(
    { _id: userId, $or: [{ "twoFactor.lastStep": { $exists: false } }, { "twoFactor.lastStep": null }, { "twoFactor.lastStep": { $lt: step } }] },
    { $set: { "twoFactor.lastStep": step } },
    { session }
  );
  return result.modifiedCount === 1;
}

// Pogrešan kod: brojač se povećava jednim atomskim upitom (dva istovremena zahteva ne mogu da ga
// "pregaze"). Kad dostigne maxFailures, nalog se zaključava do `lockedUntil` i brojač kreće od nule.
// Vraća { failedAttempts, lockedUntil } posle ove greške.
export async function registerTwoFactorFailure(userId, { maxFailures, lockMs, now = new Date() }, { session } = {}) {
  const updated = await User.findOneAndUpdate(
    { _id: userId },
    { $inc: { "twoFactor.failedAttempts": 1 } },
    { new: true, session }
  ).select("+twoFactor.failedAttempts").lean();
  const failedAttempts = updated?.twoFactor?.failedAttempts ?? 0;
  if (failedAttempts < maxFailures) return { failedAttempts, lockedUntil: null };

  const lockedUntil = new Date(now.getTime() + lockMs);
  await User.updateOne(
    { _id: userId, "twoFactor.failedAttempts": { $gte: maxFailures } },
    { $set: { "twoFactor.lockedUntil": lockedUntil, "twoFactor.failedAttempts": 0 } },
    { session }
  );
  return { failedAttempts: 0, lockedUntil };
}

// Ispravan kod briše brojač i eventualno isteklo zaključavanje.
export async function clearTwoFactorFailures(userId, { session } = {}) {
  return User.updateOne({ _id: userId }, { $unset: { "twoFactor.failedAttempts": "", "twoFactor.lockedUntil": "" } }, { session });
}

export async function consumeRecoveryCode(userId, codeHash, { session } = {}) {
  const result = await User.updateOne({ _id: userId, "twoFactor.recoveryCodes": codeHash }, { $pull: { "twoFactor.recoveryCodes": codeHash } }, { session });
  return result.modifiedCount === 1;
}

export async function replaceRecoveryCodes(userId, recoveryHashes, { session } = {}) {
  return User.updateOne({ _id: userId, "twoFactor.enabled": true }, { $set: { "twoFactor.recoveryCodes": recoveryHashes } }, { session });
}

// Brisanje 2FA zajedno sa opozivom postojećih sesija i tokena (izgubljen telefon).
export async function clearTwoFactor(userId, { session } = {}) {
  return User.updateOne(
    { _id: userId },
    { $set: { "twoFactor.enabled": false, "twoFactor.confirmedAt": null, tokenValidAfter: new Date() }, $unset: { "twoFactor.secret": "", "twoFactor.recoveryCodes": "", "twoFactor.lastStep": "", "twoFactor.failedAttempts": "", "twoFactor.lockedUntil": "" } },
    { session }
  );
}

export async function findNotSuspendedByIds(ids) {
  return User.find({ _id: { $in: ids }, status: { $ne: "suspended" } }).select("firstName lastName").sort({ firstName: 1, lastName: 1, _id: 1 }).lean();
}

export default {
  claimReviewRequest,
  findNotSuspendedByIds,
  findActiveUsersByRoles,
  findTwoFactorState,
  saveTwoFactor,
  advanceTwoFactorStep,
  registerTwoFactorFailure,
  clearTwoFactorFailures,
  consumeRecoveryCode,
  replaceRecoveryCodes,
  clearTwoFactor,
  createUser,
  findUserById,
  findAuthStateById,
  findUserByEmailWithPassword,
  findUserByEmail,
  findUserByIdWithPassword,
  findUserByGoogleId,
  findUserByResetToken,
  findUserByConfirmToken,
  findUsers,
  updateUserById,
  updateLastLogin,
  deleteUserById,
  countUsers,
  countUsersWithProductInCart,
  incrementCartItemQuantity,
  addCartItem,
  setCartItemQuantity,
  removeCartItem,
  clearCart,
  replaceCart,
  addAddressToUser,
  removeAddressFromUser,
  setDefaultAddress,
  findUserCartQuantities,
  findUsersDueForCartReminderStage1,
  findUsersDueForCartReminderStage2,
  markCartReminderSent,
}