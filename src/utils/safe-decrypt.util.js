import { logError } from "./logger.util.js";

// A list page decrypts hundreds of values; one line a minute per kind is enough to notice.
const LOG_WINDOW_MS = 60 * 1000;
const lastLogged = new Map();

/**
 * Runs `decryptFn` and returns null when it fails, so one damaged value never breaks a page -
 * but the failure is logged, because a wrong AES_SECRET would otherwise look like empty data.
 */
export function safeDecrypt(decryptFn, kind) {
  try {
    return decryptFn();
  } catch (error) {
    const now = Date.now();
    if (now - (lastLogged.get(kind) || 0) >= LOG_WINDOW_MS) {
      lastLogged.set(kind, now);
      logError(`Dešifrovanje nije uspelo (${kind}) - proveriti AES_SECRET i podatak u bazi`, error);
    }
    return null;
  }
}

export default { safeDecrypt };
