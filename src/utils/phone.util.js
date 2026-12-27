import { encrypt, decrypt, sha256 } from "./crypto.util.js";
import { safeDecrypt } from "./safe-decrypt.util.js";
import { normalizePhone, canonicalPhone } from "./phone-format.util.js";

export function buildPhoneRecord(rawPhone) {
  const normalized = normalizePhone(rawPhone);
  if (!normalized) return null;
  return {
    hash: sha256(canonicalPhone(normalized)),
    encrypted: encrypt(normalized),
  };
}

export function decryptPhone(phoneRecord) {
  if (!phoneRecord) return null;
  if (typeof phoneRecord === "string") return phoneRecord || null;
  if (!phoneRecord.encrypted) return null;
  return safeDecrypt(() => decrypt(phoneRecord.encrypted), "phone");
}

export default { buildPhoneRecord, decryptPhone };