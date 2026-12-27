import { encrypt, decrypt } from "./crypto.util.js";
import { safeDecrypt } from "./safe-decrypt.util.js";

export function encryptField(value) {
  if (!value) return undefined;
  return encrypt(String(value).trim());
}

export function decryptField(value) {
  if (!value) return null;
  return safeDecrypt(() => decrypt(value), "field");
}

export default { encryptField, decryptField };