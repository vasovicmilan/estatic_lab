import crypto from "node:crypto";
import QRCode from "qrcode";
import userRepo from "../repositories/user.repository.js";
import { encrypt, decrypt, sha256 } from "./crypto.service.js";
import { generateTotpSecret, verifyTotp, buildOtpauthUri, getTimeStep } from "../utils/totp.util.js";
import { badRequest } from "../utils/error.util.js";
import { logInfo } from "../utils/logger.util.js";

// Dvostepena provera (TOTP) za naloge sa pristupom admin panelu.
//
// Pravilo je vezano za ROLU u trenutku prijave, a ne za to kako je nalog postao admin: prvi
// nalog u praznoj bazi, nalog koga je admin kasnije unapredio i nalog sa novom rolom prolaze
// isti tok - lozinka (ili Google), pa kod iz aplikacije. Nalog koji još nema 2FA mora da je
// uključi pre nego što dobije prava admina.
//
// ADMIN_2FA_REQUIRED=false isključuje proveru (samo za razvoj i automatske testove).

const RECOVERY_CODE_COUNT = 8;
const ADMIN_PERMISSION = "access_admin_panel";
const RECOVERY_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // bez lako pobrkanih znakova

// Zaštita od pogađanja koda po nalogu (uz ograničenje po IP adresi u rate-limiter.middleware.js):
// posle MAX_FAILURES pogrešnih kodova nalog je zaključan za LOCK_MS. Čuva se u memoriji procesa,
// pa se restartom briše; to je dovoljno jer je cilj samo usporiti pogađanje 6-cifrenog koda.
const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60 * 1000;
const failures = new Map();

function lockState(userId) {
  const entry = failures.get(String(userId));
  if (!entry) return null;
  if (entry.lockedUntil && entry.lockedUntil > Date.now()) return entry;
  if (entry.lockedUntil && entry.lockedUntil <= Date.now()) failures.delete(String(userId));
  return failures.get(String(userId)) || null;
}

export function isLocked(userId) {
  const entry = lockState(userId);
  return !!(entry && entry.lockedUntil && entry.lockedUntil > Date.now());
}

function registerFailure(userId) {
  const key = String(userId);
  const entry = lockState(userId) || { count: 0, lockedUntil: 0 };
  entry.count += 1;
  if (entry.count >= MAX_FAILURES) {
    entry.lockedUntil = Date.now() + LOCK_MS;
    entry.count = 0;
  }
  failures.set(key, entry);
}

export function resetFailuresForTests() {
  failures.clear();
}

export function isTwoFactorEnabledGlobally() {
  return String(process.env.ADMIN_2FA_REQUIRED ?? "true").toLowerCase() !== "false";
}

export function isRequiredFor(permissions) {
  return isTwoFactorEnabledGlobally() && Array.isArray(permissions) && permissions.includes(ADMIN_PERMISSION);
}

function issuerName() {
  return process.env.SITE_NAME || "Estetik Lab";
}

function generateRecoveryCode() {
  const pick = () => RECOVERY_ALPHABET[crypto.randomInt(RECOVERY_ALPHABET.length)];
  const part = () => Array.from({ length: 5 }, pick).join("");
  return `${part()}-${part()}`;
}

function normalizeRecoveryCode(code) {
  return String(code || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function hashRecoveryCode(code) {
  return sha256(normalizeRecoveryCode(code));
}

function looksLikeRecoveryCode(code) {
  return normalizeRecoveryCode(code).length === 10 && !/^\d{6}$/.test(String(code).replace(/\s/g, ""));
}

function buildRecoveryCodes() {
  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, generateRecoveryCode);
  return { codes, hashes: codes.map(hashRecoveryCode) };
}

export async function isEnabledForUser(userId) {
  const state = await userRepo.findTwoFactorState(userId);
  return !!state?.twoFactor?.enabled;
}

// Priprema prikaz za uključivanje: nova tajna (još se ne čuva u bazi) i QR kod kao SVG.
export async function startEnrollment(accountEmail) {
  const secret = generateTotpSecret();
  const uri = buildOtpauthUri({ issuer: issuerName(), account: accountEmail, secret });
  const qrSvg = await QRCode.toString(uri, { type: "svg", margin: 1, width: 220 });
  return { secret, uri, qrSvg };
}

// Isti QR za već izabranu tajnu (osvežavanje stranice ne sme da menja tajnu koju je korisnik skenirao).
export async function startEnrollmentFor(accountEmail, secret) {
  const uri = buildOtpauthUri({ issuer: issuerName(), account: accountEmail, secret });
  const qrSvg = await QRCode.toString(uri, { type: "svg", margin: 1, width: 220 });
  return { secret, uri, qrSvg };
}

// Potvrda: korisnik je uneo prvi kod iz aplikacije, tek tada se tajna čuva. Vraća kodove za
// oporavak u čitljivom obliku - prikazuju se samo jednom.
export async function confirmEnrollment(userId, secret, code) {
  if (!secret) badRequest("Podešavanje je isteklo, počnite ponovo");
  const step = verifyTotp(secret, code);
  if (step === null) return null;
  const { codes, hashes } = buildRecoveryCodes();
  await userRepo.saveTwoFactor(userId, { secretEncrypted: encrypt(secret), recoveryHashes: hashes, lastStep: step });
  logInfo("Dvostepena provera uključena", { userId: String(userId) });
  return codes;
}

// Provera pri prijavi: TOTP kod ili jedan od kodova za oporavak.
// Vraća { ok, method, recoveryLeft } - nikad ne otkriva zašto kod nije prošao.
export async function verifyLoginCode(userId, code) {
  if (isLocked(userId)) return { ok: false, locked: true };

  const state = await userRepo.findTwoFactorState(userId);
  const tf = state?.twoFactor;
  if (!tf?.enabled || !tf.secret) return { ok: false };

  let result;
  if (looksLikeRecoveryCode(code)) {
    const used = await userRepo.consumeRecoveryCode(userId, hashRecoveryCode(code));
    result = used ? { ok: true, method: "recovery", recoveryLeft: Math.max(0, (tf.recoveryCodes?.length || 1) - 1) } : { ok: false };
  } else {
    const step = verifyTotp(decrypt(tf.secret), code, { lastUsedStep: tf.lastStep ?? null });
    const accepted = step !== null && (await userRepo.advanceTwoFactorStep(userId, step));
    result = accepted ? { ok: true, method: "totp" } : { ok: false };
  }

  if (result.ok) failures.delete(String(userId));
  else registerFailure(userId);
  return result;
}

export async function regenerateRecoveryCodes(userId) {
  const { codes, hashes } = buildRecoveryCodes();
  const result = await userRepo.replaceRecoveryCodes(userId, hashes);
  if (!result.modifiedCount) badRequest("Dvostepena provera nije uključena");
  return codes;
}

// Reset (izgubljen telefon): briše tajnu i kodove i opoziva sve sesije i tokene tog naloga.
// Pri sledećoj prijavi admin ponovo prolazi uključivanje.
export async function resetForUser(userId) {
  await userRepo.clearTwoFactor(userId);
  logInfo("Dvostepena provera resetovana", { userId: String(userId) });
}

export { getTimeStep };

export default {
  isTwoFactorEnabledGlobally,
  isRequiredFor,
  isEnabledForUser,
  startEnrollment,
  startEnrollmentFor,
  confirmEnrollment,
  verifyLoginCode,
  isLocked,
  regenerateRecoveryCodes,
  resetForUser,
};
