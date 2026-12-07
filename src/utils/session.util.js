// Zajednički deo prijave za veb kontrolere (lozinka, Google, drugi korak 2FA).

// Fresh session id on every successful login (session fixation): whatever id the
// browser had before authenticating is discarded, so it can't be planted by an
// attacker beforehand. Flash messages must be queued AFTER this call.
export function regenerateSession(req) {
  return new Promise((resolve, reject) => {
    if (typeof req.session?.regenerate !== "function") return resolve();
    req.session.regenerate((err) => (err ? reject(err) : resolve()));
  });
}

export function sessionUserFrom(user) {
  return {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    roleId: user.roleId,
    roleName: user.roleName,
    permissions: user.permissions || [],
    isEmployee: !!user.isEmployee,
    isPartner: !!user.isPartner,
  };
}

export function setSessionUser(req, user) {
  req.session.isLoggedIn = true;
  // loginAt / checkedAt drive sessionRevalidation (auth.middleware.js): the session
  // is invalid once the account's tokenValidAfter moves past loginAt.
  req.session.loginAt = Date.now();
  req.session.authCheckedAt = Date.now();
  req.session.user = sessionUserFrom(user);
}

export function saveSession(req) {
  return new Promise((resolve, reject) => req.session.save((err) => (err ? reject(err) : resolve())));
}
