import * as userService from "../../../../services/user.service.js";
import userActivityLogService from "../../../../services/user-activity-log.service.js";
import { resolveAdminLimit } from "../../../../utils/pagination.util.js";
import * as authService from "../../../../services/auth.service.js";
import * as roleService from "../../../../services/role.service.js";
import { prepareUserListData, prepareUserDetailsData, prepareUserEditFormData } from "../../../../presenters/admin/auth/user.presenter.js";
import { SORT_MAP } from "../../../../presenters/admin/auth/user.presenter.js";
import { resolveAdminSort } from "../../../../utils/admin-list.util.js";
import { logError, logWarn, logInfo } from "../../../../utils/logger.util.js";
import { flashAndRedirect } from "../../../../utils/flash.util.js";
import auditLogService from "../../../../services/audit-log.service.js";
import twoFactorService from "../../../../services/two-factor.service.js";

export async function listUsers(req, res, next) {
  try {
    const { search, status, role, provider, page = 1, limit } = req.query;

    const [result, roleOptions] = await Promise.all([
      userService.listUsers({
        search: search || "",
        status: status || undefined,
        role: role || undefined,
        provider: provider || undefined,
        excludeUserId: req.session?.user?.id,
        page: parseInt(page, 10) || 1,
        limit: resolveAdminLimit(limit),
      sort: resolveAdminSort(req.query, SORT_MAP),
      }),
      roleService.getRolesForSelect(),
    ]);

    const viewData = prepareUserListData(result, req.query, roleOptions);

    return res.render("admin/_list", {
      pageTitle: search ? `Pretraga: ${search}` : "Korisnici",
      pageDescription: "Pregled svih korisnika",
      data: viewData,
    });
  } catch (error) {
    logError("[listUsers] Greška pri učitavanju liste korisnika", error, { ...req.query, userId: req.session?.user?.id });
    next(error);
  }
}

export async function userDetails(req, res, next) {
  try {
    const { userId } = req.params;
    const user = await userService.getUserById(userId);
    const roleOptions = await roleService.getRolesForSelect();
    const viewData = prepareUserDetailsData(user, roleOptions, { isOwnAccount: String(userId) === String(req.session?.user?.id) });

    return res.render("admin/_details", {
      pageTitle: `Korisnik - ${user.imePrezime}`,
      pageDescription: user.email,
      data: viewData,
    });
  } catch (error) {
    logError("[userDetails] Greška pri učitavanju detalja korisnika", error, {
      userId: req.params.userId,
      adminId: req.session?.user?.id,
    });
    next(error);
  }
}

export async function updateUserStatus(req, res, next) {
  try {
    const { userId } = req.params;

    if (req.validationErrors) {
      logWarn(`[updateUserStatus] Validacione greške za userId=${userId}`, { validationErrors: req.validationErrors, adminId: req.session?.user?.id });
      return flashAndRedirect(req, res, "error", Object.values(req.validationErrors).join(", "), `/admin/korisnici/detalji/${userId}`);
    }

    const existing = await userService.getUserById(userId).catch(() => null);
    await userService.updateUserStatus(userId, req.body.status, { actorId: req.session?.user?.id });
    logInfo(`[updateUserStatus] Status korisnika #${userId} promenjen na "${req.body.status}"`, { userId, adminId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "USER_STATUS_CHANGED",
      entity: { type: "User", id: userId },
      changes: { status: { old: existing?.statusRaw || null, new: req.body.status } },
      req,
      success: true,
    });

    return flashAndRedirect(req, res, "success", "Status korisnika je uspešno promenjen", `/admin/korisnici/detalji/${userId}`);
  } catch (error) {
    logError("[updateUserStatus] Greška pri promeni statusa korisnika", error, {
      userId: req.params.userId,
      requestedStatus: req.body.status,
      adminId: req.session?.user?.id,
    });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "USER_STATUS_CHANGED",
      entity: { type: "User", id: req.params.userId },
      req,
      success: false,
      errorMessage: error.message,
    });
    if (error.statusCode) {
      return flashAndRedirect(req, res, "error", error.message, `/admin/korisnici/detalji/${req.params.userId}`);
    }
    next(error);
  }
}

export async function updateUserRole(req, res, next) {
  try {
    const { userId } = req.params;

    if (req.validationErrors) {
      logWarn(`[updateUserRole] Validacione greške za userId=${userId}`, { validationErrors: req.validationErrors, adminId: req.session?.user?.id });
      return flashAndRedirect(req, res, "error", Object.values(req.validationErrors).join(", "), `/admin/korisnici/detalji/${userId}`);
    }

    const existing = await userService.getUserById(userId).catch(() => null);
    await userService.updateUserRole(userId, req.body.role, { actorId: req.session?.user?.id });
    logInfo(`[updateUserRole] Rola korisnika #${userId} promenjena`, { userId, newRole: req.body.role, adminId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "USER_ROLE_CHANGED",
      entity: { type: "User", id: userId },
      changes: { roleId: { old: existing?.roleId || null, new: req.body.role } },
      req,
      success: true,
    });

    return flashAndRedirect(req, res, "success", "Rola korisnika je uspešno promenjena", `/admin/korisnici/detalji/${userId}`);
  } catch (error) {
    logError("[updateUserRole] Greška pri promeni role korisnika", error, {
      userId: req.params.userId,
      requestedRole: req.body.role,
      adminId: req.session?.user?.id,
    });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "USER_ROLE_CHANGED",
      entity: { type: "User", id: req.params.userId },
      req,
      success: false,
      errorMessage: error.message,
    });
    if (error.statusCode) {
      return flashAndRedirect(req, res, "error", error.message, `/admin/korisnici/detalji/${req.params.userId}`);
    }
    next(error);
  }
}

export async function verifyUser(req, res, next) {
  try {
    const { userId } = req.params;
    await authService.verifyAccountByAdmin(userId);
    logInfo(`[verifyUser] Korisnik #${userId} ručno verifikovan od strane admina`, { userId, adminId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "USER_VERIFIED_BY_ADMIN",
      entity: { type: "User", id: userId },
      req,
      success: true,
    });
    return flashAndRedirect(req, res, "success", "Nalog korisnika je uspešno verifikovan", `/admin/korisnici/detalji/${userId}`);
  } catch (error) {
    logError("[verifyUser] Greška pri verifikaciji korisnika", error, { userId: req.params.userId, adminId: req.session?.user?.id });
    if (error.statusCode) {
      return flashAndRedirect(req, res, "error", error.message, `/admin/korisnici/detalji/${req.params.userId}`);
    }
    next(error);
  }
}

// Izgubljen telefon: briše dvostepenu proveru tog naloga i opoziva njegove sesije i tokene. Svoj nalog
// ne može da resetuje sam, da zaključan ili otet admin nalog ne bi sam sebi skinuo zaštitu.
export async function resetUserTwoFactor(req, res, next) {
  const { userId } = req.params;
  try {
    if (String(userId) === String(req.session?.user?.id)) {
      return flashAndRedirect(req, res, "error", "Dvostepenu proveru ne možete da resetujete sebi. Obratite se drugom administratoru ili koristite komandu na serveru.", `/admin/korisnici/detalji/${userId}`);
    }
    await twoFactorService.resetForUser(userId);
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "TWO_FACTOR_RESET",
      entity: { type: "User", id: userId },
      req,
      success: true,
    });
    return flashAndRedirect(req, res, "success", "Dvostepena provera je resetovana. Korisnik je odjavljen i pri sledećoj prijavi je ponovo uključuje.", `/admin/korisnici/detalji/${userId}`);
  } catch (error) {
    logError("[resetUserTwoFactor] Greška pri resetu dvostepene provere", error, { userId, adminId: req.session?.user?.id });
    next(error);
  }
}

export async function deleteUser(req, res, next) {
  try {
    const { userId } = req.params;
    await userService.deleteUser(userId, { actorId: req.session?.user?.id });
    logInfo(`[deleteUser] Korisnik #${userId} obrisan`, { userId, adminId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "USER_DELETED",
      entity: { type: "User", id: userId },
      req,
      success: true,
    });
    // the erased address must not live on in the 2-year audit trail (see scrubActorEmail)
    await auditLogService.scrubActorEmail(userId);
    await userActivityLogService.deleteForUser(userId);
    return flashAndRedirect(req, res, "success", "Korisnik je uspešno obrisan", "/admin/korisnici");
  } catch (error) {
    logError("[deleteUser] Greška pri brisanju korisnika", error, { userId: req.params.userId, adminId: req.session?.user?.id });
    if (error.statusCode) {
      return flashAndRedirect(req, res, "error", error.message, "/admin/korisnici");
    }
    next(error);
  }
}

export async function anonymizeUser(req, res, next) {
  try {
    const { userId } = req.params;
    await userService.anonymizeUser(userId, { actorId: req.session?.user?.id });
    logInfo(`[anonymizeUser] Korisnik #${userId} anonimizovan`, { userId, adminId: req.session?.user?.id });
    // Same audit action family as USER_DELETED, but distinct - the record still
    // exists (just scrubbed), unlike a hard delete. Kept out of admin listings
    // regardless (see buildUserFilter), so this audit entry is the only durable
    // trail that the anonymization happened, for whoever it was and when.
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "USER_ANONYMIZED",
      entity: { type: "User", id: userId },
      req,
      success: true,
    });
    // the audit entries only carried the email as free text - drop it from everything this user did
    await auditLogService.scrubActorEmail(userId);
    await userActivityLogService.deleteForUser(userId);
    return flashAndRedirect(req, res, "success", "Lični podaci korisnika su uklonjeni (nalog je anonimizovan)", "/admin/korisnici");
  } catch (error) {
    logError("[anonymizeUser] Greška pri anonimizaciji korisnika", error, { userId: req.params.userId, adminId: req.session?.user?.id });
    if (error.statusCode) {
      return flashAndRedirect(req, res, "error", error.message, "/admin/korisnici");
    }
    next(error);
  }
}

export async function editUserForm(req, res, next) {
  try {
    const { userId } = req.params;
    const user = await userService.getUserById(userId);
    const formData = prepareUserEditFormData(user);

    return res.render("admin/_form", {
      pageTitle: `Izmena - ${user.imePrezime}`,
      pageDescription: user.email,
      data: { ...formData, errors: {}, csrfToken: res.locals.csrfToken },
    });
  } catch (error) {
    logError("[editUserForm] Greška pri učitavanju forme za izmenu korisnika", error, { userId: req.params.userId, adminId: req.session?.user?.id });
    next(error);
  }
}

export async function updateUser(req, res, next) {
  try {
    const { userId } = req.params;

    if (req.validationErrors) {
      logWarn(`[updateUser] Validacione greške za userId=${userId}`, { validationErrors: req.validationErrors, adminId: req.session?.user?.id });
      const user = await userService.getUserById(userId);
      const formData = prepareUserEditFormData(user);
      return res.status(400).render("admin/_form", {
        pageTitle: `Izmena - ${user.imePrezime}`,
        pageDescription: user.email,
        data: { ...formData, errors: req.validationErrors, formData: req.body, csrfToken: res.locals.csrfToken },
      });
    }

    const existing = await userService.findUserProfile(userId).catch(() => null);
    const updated = await userService.updateProfile(userId, req.body);
    logInfo(`[updateUser] Korisnik #${userId} ažuriran od strane admina`, { userId, adminId: req.session?.user?.id });
    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "USER_UPDATED",
      entity: { type: "User", id: userId },
      changes: auditLogService.computeProfileChanges(existing, updated),
      req,
      success: true,
    });

    return flashAndRedirect(req, res, "success", "Korisnik je uspešno ažuriran", `/admin/korisnici/detalji/${userId}`);
  } catch (error) {
    logError("[updateUser] Greška pri ažuriranju korisnika", error, { userId: req.params.userId, body: req.body, adminId: req.session?.user?.id });

    if (error.statusCode === 400 || error.statusCode === 404) {
      const user = await userService.getUserById(req.params.userId).catch(() => null);
      const formData = prepareUserEditFormData(user || { id: req.params.userId });
      return res.status(error.statusCode).render("admin/_form", {
        pageTitle: user ? `Izmena - ${user.imePrezime}` : "Izmena korisnika",
        pageDescription: user?.email || "",
        data: { ...formData, errors: { general: error.message }, formData: req.body, csrfToken: res.locals.csrfToken },
      });
    }
    next(error);
  }
}

export default {
  listUsers,
  userDetails,
  updateUserStatus,
  updateUserRole,
  verifyUser,
  resetUserTwoFactor,
  deleteUser,
  anonymizeUser,
  editUserForm,
  updateUser,
};