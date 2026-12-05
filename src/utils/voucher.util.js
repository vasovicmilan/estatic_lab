import crypto from "crypto";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no I, O, 0, 1 - easy to read out loud

/** A voucher code like VAUCER-K7M2QX. Short enough for the 32-character ?code= limit of the referral link. */
export function generateVoucherCode(length = 6) {
  let out = "";
  for (let i = 0; i < length; i++) out += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)];
  return `VAUCER-${out}`;
}

export default { generateVoucherCode };
