import crypto from "node:crypto";

// TOTP (RFC 6238) bez spoljnih paketa: HMAC-SHA1, 6 cifara, korak 30 s. To je format koji
// podržavaju sve aplikacije za autentifikaciju (Google Authenticator, Microsoft
// Authenticator, Authy, 1Password, Bitwarden...).

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const TOTP_STEP_SECONDS = 30;
export const TOTP_DIGITS = 6;

export function base32Encode(buffer) {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

export function base32Decode(input) {
  const clean = String(input).replace(/[\s=-]/g, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const char of clean) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index === -1) throw new Error("Neispravan base32 znak");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

// 160 bita, preporučena dužina za HMAC-SHA1.
export function generateTotpSecret() {
  return base32Encode(crypto.randomBytes(20));
}

export function getTimeStep(timeMs = Date.now()) {
  return Math.floor(timeMs / 1000 / TOTP_STEP_SECONDS);
}

export function totpAtStep(secret, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hmac = crypto.createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) | (hmac[offset + 1] << 16) | (hmac[offset + 2] << 8) | hmac[offset + 3];
  return String(binary % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, "0");
}

// Vraća korak (broj) u kome kod važi ili null. Tolerancija je ±1 korak (sat telefona koji
// kasni ili žuri). `lastUsedStep`: kod iz koraka koji je već iskorišćen (ili stariji) se
// odbija, pa isti kod ne može da se upotrebi dvaput.
export function verifyTotp(secret, code, { timeMs = Date.now(), window = 1, lastUsedStep = null } = {}) {
  const submitted = String(code || "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(submitted)) return null;
  const current = getTimeStep(timeMs);
  let match = null;
  for (let offset = -window; offset <= window; offset += 1) {
    const step = current + offset;
    if (step < 0) continue;
    const expected = totpAtStep(secret, step);
    // poređenje u konstantnom vremenu; ne prekida se na prvom pogotku
    if (crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(submitted)) && match === null) {
      match = step;
    }
  }
  if (match === null) return null;
  if (lastUsedStep !== null && lastUsedStep !== undefined && match <= lastUsedStep) return null;
  return match;
}

export function buildOtpauthUri({ issuer, account, secret }) {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  const params = new URLSearchParams({ secret, issuer, algorithm: "SHA1", digits: String(TOTP_DIGITS), period: String(TOTP_STEP_SECONDS) });
  return `otpauth://totp/${label}?${params.toString()}`;
}

export default { generateTotpSecret, verifyTotp, buildOtpauthUri, totpAtStep, getTimeStep, base32Encode, base32Decode };
