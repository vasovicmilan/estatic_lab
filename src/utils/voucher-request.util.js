import { FEATURES } from "../config/features.config.js";
import { composeClubMessage, isClubTopic } from "./club-request.util.js";

// A "poklon vaučer" request arrives through the regular contact form: the visitor
// opens /kontakt?tema=Poklon%20vaučer (the existing ?tema= marker) and the form
// shows a few extra fields. Nothing new is stored: the details are written into
// the (encrypted) message text, so the admin reads them in the normal contact
// view / notification and issues the voucher in /admin/vauceri by hand.

export const VOUCHER_TOPIC = "Poklon vaučer";
export const VOUCHER_KINDS = ["service", "amount"];
export const VOUCHER_PAYMENTS = ["salon", "elektronski"];

const KIND_LABELS = { service: "Vaučer za uslugu", amount: "Vaučer na iznos" };
const PAYMENT_LABELS = {
  salon: "Uplata u salonu",
  elektronski: "Elektronska uplata (po dogovoru, pošaljite mi podatke za uplatu)",
};

const norm = (s) => String(s ?? "").trim().toLowerCase();
const clean = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export function isVoucherTopic(topic) {
  // gift vouchers are part of the booking module - without it the topic is just ordinary text
  if (!FEATURES.vouchers) return false;
  return norm(topic) === norm(VOUCHER_TOPIC);
}

/** "5000", "5.000" or "5 000 RSD" -> 5000; anything else (negative, decimals, text) -> null. */
export function parseVoucherAmount(value) {
  const cleaned = String(value ?? "").toLowerCase().replace(/rsd|din\.?|[\s.]/g, "");
  return /^\d{1,9}$/.test(cleaned) && Number(cleaned) > 0 ? Number(cleaned) : null;
}

export function parseVoucherRequest(body = {}) {
  const amount = parseVoucherAmount(body.voucherAmount);
  return {
    kind: VOUCHER_KINDS.includes(body.voucherKind) ? body.voucherKind : null,
    service: clean(body.voucherService, 150),
    amount,
    recipientEmail: clean(body.voucherRecipientEmail, 150).toLowerCase(),
    recipientName: clean(body.voucherRecipientName, 100),
    from: clean(body.voucherFrom, 100),
    note: String(body.voucherNote ?? "").replace(/\r/g, "").trim().slice(0, 300),
    payment: VOUCHER_PAYMENTS.includes(body.voucherPayment) ? body.voucherPayment : null,
  };
}

/** Text block appended to the contact message. */
export function buildVoucherRequestBlock(body = {}) {
  const r = parseVoucherRequest(body);
  const lines = ["--- Zahtev za poklon vaučer ---", `Vrsta: ${KIND_LABELS[r.kind] || "-"}`];
  if (r.kind === "service") lines.push(`Usluga: ${r.service || "-"}`);
  if (r.kind === "amount") lines.push(`Iznos: ${r.amount ? `${r.amount} RSD` : "-"}`);
  lines.push(`Email primaoca: ${r.recipientEmail || "-"}`);
  if (r.recipientName) lines.push(`Ime primaoca: ${r.recipientName}`);
  if (r.from) lines.push(`Od koga (potpis): ${r.from}`);
  if (r.note) lines.push(`Poruka na vaučeru: ${r.note}`);
  lines.push(`Način uplate: ${PAYMENT_LABELS[r.payment] || "-"}`);
  return lines.join("\n");
}

/** Message to store: whatever the visitor wrote plus the voucher block (voucher requests only). */
export function composeContactMessage(body = {}) {
  if (isClubTopic(body.topic)) return composeClubMessage(body);
  const text = String(body.message ?? "").trim();
  if (!isVoucherTopic(body.topic)) return text;
  return [text, buildVoucherRequestBlock(body)].filter(Boolean).join("\n\n");
}

export default { VOUCHER_TOPIC, isVoucherTopic, parseVoucherRequest, buildVoucherRequestBlock, composeContactMessage };
