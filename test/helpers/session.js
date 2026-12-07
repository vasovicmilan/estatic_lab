import { getCsrfToken } from "./csrf.js";
import Role from "../../src/models/role.model.js";
import userRepo from "../../src/repositories/user.repository.js";
import { PERMISSIONS } from "../../src/models/role.model.js";

export async function ensureRole(name) {
  const existing = await Role.findOne({ name });
  if (existing) return existing;

  // matches src/database/seeds/roles.seed.js's real priority values - a role
  // created here with the wrong priority silently breaks anything that compares
  // priorities (e.g. partner.service.js's createPartner only promotes a user's
  // role when currentPriority < partnerRole.priority; a "partner" role stuck at
  // the same priority as "user" would never actually promote anyone)
  const priority = name === "admin" ? 100 : name === "employee" ? 50 : name === "partner" ? 40 : 0;
  const permissions = name === "admin" ? PERMISSIONS : [];

  return Role.create({ name, isDefault: name === "user", priority, permissions });
}

export async function registerAndLogin(agent, { email, roleName, firstName = "Test", lastName = "Korisnik", beforeLogin } = {}) {
  await ensureRole("admin");
  const role = await ensureRole(roleName);

  const { token } = await getCsrfToken(agent, "/registracija");
  await agent.post("/registracija").type("form").send({
    CSRFToken: token,
    email,
    password: "Lozinka1234",
    passwordConfirm: "Lozinka1234",
    firstName,
    lastName,
  });

  const user = await userRepo.findUserByEmail(email);
  await userRepo.updateUserById(user._id, { status: "active", confirmed: true, role: role._id });

  // hook point for state that must exist before login - e.g. an Employee record,
  // since isEmployee is computed once at login time (see auth.service.js) and baked
  // into the session; creating it after login would leave the session stale
  if (beforeLogin) await beforeLogin(user);

  const { token: loginToken } = await getCsrfToken(agent, "/prijava");
  await agent.post("/prijava").type("form").send({ email, password: "Lozinka1234", CSRFToken: loginToken });

  return user;
}

export default { ensureRole, registerAndLogin };