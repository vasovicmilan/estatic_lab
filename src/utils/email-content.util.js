// Shared body-content builders used across the email templates in ../views/emails.
// These used to live inside _helpers.ejs, included per-template via
// `<% include("_helpers") %>` - that doesn't actually work in EJS: a function
// defined inside an include()'d partial is scoped to that partial's own compiled
// function and never becomes available in the including template, no matter how
// the include is written. (A separate, compounding bug in that same file - a
// literal EJS closing-tag sequence quoted inside a comment - also broke EJS's
// tokenizer itself, which is what actually surfaced in production logs. Both
// together took down every email template that used this file.)
//
// The correct place to share plain JS helpers across many EJS templates is as
// render-time locals, not as an include - see email.service.js's renderTemplate(),
// which spreads these into every template's data automatically. No email template
// needs to import or include anything to use them.

import { escapeHtml } from "./html.util.js";

// Marks markup built by the helpers below, so infoRow can tell it from plain text.
class EmailHtml {
  constructor(html) {
    this.html = html;
  }
  toString() {
    return this.html;
  }
}

const toHtml = (value) => (value instanceof EmailHtml ? value.html : escapeHtml(value));

// Label and value are plain text (names, notes, reasons typed by visitors) and are
// escaped here; only markup from badge() is let through as it is.
export function infoRow(label, value) {
  return `<tr>
    <td style="padding:11px 0; font-size:13px; color:#6b655e; border-bottom:1px solid #f0ebe6; vertical-align:top;">${toHtml(label)}</td>
    <td style="padding:11px 0; font-size:14px; color:#2d2a26; font-weight:600; text-align:right; border-bottom:1px solid #f0ebe6; vertical-align:top;">${toHtml(value)}</td>
  </tr>`;
}

export function infoTable(rowsHtml) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#faf8f6; border-radius:8px; margin:0 0 24px;">
    <tr><td style="padding:6px 20px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rowsHtml}</table>
    </td></tr>
  </table>`;
}

export function statusTone(status) {
  const s = (status || "").toLowerCase();
  if (/(otkaz|odbij|rasprod|greš)/.test(s)) return "red";
  if (/(potvrd|isporuč|završ|odobr|isplać|aktiv)/.test(s)) return "green";
  if (/(čeka|obrad|nisko)/.test(s)) return "amber";
  return "gray";
}

export function badge(text, tone) {
  const tones = { green: ["#e8f3ea", "#2f7a42"], red: ["#fbeae8", "#b3402f"], amber: ["#fdf1de", "#8a5606"], gray: ["#f1efec", "#6b655e"] };
  const c = tones[tone] || tones.gray;
  return new EmailHtml(`<span style="display:inline-block; padding:5px 14px; border-radius:100px; background-color:${c[0]}; color:${c[1]}; font-size:12px; font-weight:700;">${escapeHtml(text)}</span>`);
}

export function ctaButton(url, label) {
  return `<p style="text-align:center; margin:28px 0 4px;">
    <a href="${url}" style="background-color:#7a5c3e; color:#ffffff; padding:14px 32px; border-radius:8px; text-decoration:none; font-size:14px; font-weight:700; display:inline-block;">${label}</a>
  </p>`;
}

export function linkFallback(url) {
  return `<p style="font-size:12px; color:#6b655e; line-height:1.6; margin:20px 0 0; text-align:center;">
    Dugme ne radi? Kopirajte link u pregledač:<br>
    <a href="${url}" style="color:#7a5c3e; word-break:break-all;">${url}</a>
  </p>`;
}

// Dashed-border "coupon" callout - code in a monospace-ish tracked-out block plus a
// one-line description underneath. Used by account-confirmation.ejs and welcome.ejs
// for the auto-issued welcome coupon (see coupon.service.js's ensureWelcomeCoupon).
export function couponBlock(code, description) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:24px 0;">
    <tr><td style="padding:20px; text-align:center; background-color:#faf5ee; border:1.5px dashed #c9a876; border-radius:10px;">
      <p style="margin:0 0 8px; font-size:11px; font-weight:700; letter-spacing:.08em; text-transform:uppercase; color:#7a5c3e;">Vaš poklon kod</p>
      <p style="margin:0 0 8px; font-size:22px; font-weight:800; letter-spacing:.06em; color:#2d2a26;">${escapeHtml(code)}</p>
      <p style="margin:0; font-size:13px; color:#5b564f;">${escapeHtml(description)}</p>
    </td></tr>
  </table>`;
}

export default { infoRow, infoTable, statusTone, badge, ctaButton, linkFallback, couponBlock };