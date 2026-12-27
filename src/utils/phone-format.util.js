// Pure text formatting of phone numbers - no secrets and no config, so anything may import it.

export function normalizePhone(raw) {
  if (!raw) return "";
  return String(raw).trim().replace(/[^\d+]/g, "");
}

/**
 * One form per number, used for matching and tel: links: "064 123 4567", "+381 64 123 4567",
 * "00381641234567" and "+381 (0)64 123 4567" are the same phone. A number without a leading
 * 0, 00, + or 381 is left as typed, because its country cannot be known.
 */
export function canonicalPhone(raw) {
  let digits = normalizePhone(raw);
  if (digits.startsWith("00")) digits = `+${digits.slice(2)}`;
  else if (digits.startsWith("0")) digits = `+381${digits.slice(1)}`;
  else if (digits.startsWith("381")) digits = `+${digits}`;
  return digits.replace(/^\+3810/, "+381");
}

export default { normalizePhone, canonicalPhone };
