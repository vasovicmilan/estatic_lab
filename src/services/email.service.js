import { FEATURES } from "../config/features.config.js";
import ejs from "ejs";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import emailProvider from "../integrations/email/email.provider.js";
import { logError } from "../utils/logger.util.js";
import { generateOrderInvoicePdf } from "../utils/invoice-pdf.util.js";
import { generateBusinessReportPdf } from "../utils/business-report-pdf.util.js";
import { getReportTotals, getMoneySplit, getPackageBreakdown } from "../utils/business-report-totals.util.js";
import { infoRow, infoTable, statusTone, badge, ctaButton, linkFallback, couponBlock } from "../utils/email-content.util.js";
import { escapeHtml } from "../utils/html.util.js";
import { formatDate, formatDateTime, getZonedComponents } from "../utils/date.time.util.js";
import { getCurrency } from "../config/runtime-settings.cache.js";
import { formatMoney } from "../utils/price.util.js";
import { WELCOME_COUPON_CODE, WELCOME_COUPON_DISCOUNT_VALUE, CART_ABANDONMENT_COUPON_CODE, CART_ABANDONMENT_COUPON_DISCOUNT_VALUE } from "../config/marketing.config.js";
import { BUSINESS } from "../config/business.config.js";
import { CLUB_PUBLIC_NAME } from "../config/club.config.js";
import { buildSiteUrl, buildLink } from "../utils/link.builder.js";
import { personalizeText } from "../utils/email-personalization.util.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const TEMPLATES_PATH = path.join(__dirname, "..", "views", "emails");

const BASE_URL = BUSINESS.siteUrl; // static assets/logo only - action links go through link.builder.js
// Read per call (not captured at import): name / contact e-mail / admin-notification e-mail are
// editable in Podešavanja sajta -> Podaci o firmi and applied live to the shared BUSINESS object.
const siteName = () => BUSINESS.name;
const supportEmail = () => BUSINESS.email;
const adminEmail = () => BUSINESS.adminEmail || BUSINESS.email;

// Exported (unlike this file's other internal helpers) specifically so tests
// can render a real template through the exact same locals every actual
// email goes through - SITE_NAME, formatMoney, infoRow, etc. - rather than
// hand-rolling a duplicate list that silently drifts out of sync whenever
// this list changes. (Which is exactly what broke
// test/integration/jobs/business-report-jobs.test.js: its own local
// ejs.render() call didn't know about SITE_NAME.)
export async function renderTemplate(templateName, data) {
  try {
    const templatePath = path.join(TEMPLATES_PATH, `${templateName}.ejs`);
    const templateContent = fs.readFileSync(templatePath, "utf8");

    return ejs.render(
      templateContent,
      {
        // uključeni moduli su dostupni svakom mejl šablonu (npr. izveštaj krije sekcije isključenih modula)
        features: FEATURES,
        ...data,
        BASE_URL,
        SITE_NAME: siteName(),
        SUPPORT_EMAIL: supportEmail(),
        // Cosmetic (copyright footer year), but same principle as everywhere else -
        // was server-local (UTC) getFullYear(), which only ever disagrees with
        // Belgrade in the ~1-2h window around New Year's - cheap to just get right.
        currentYear: getZonedComponents(new Date()).year,
        currencySymbol: getCurrency().symbol,
        formatMoney,
        escapeHtml,
        infoRow,
        infoTable,
        statusTone,
        badge,
        ctaButton,
        linkFallback,
        couponBlock,
      },
      { cache: false, filename: templatePath, root: TEMPLATES_PATH }
    );
  } catch (error) {
    logError(`[EMAIL] Template error (${templateName})`, error);
    throw error;
  }
}

// Admin-facing notifications all get a "[SiteName] [TAG] ..." subject instead of a
// free-form sentence, so a Gmail filter matching subject:"[TERMIN]" (etc.) can
// auto-label/auto-file them - one filter per category instead of guessing at wording.
function adminSubject(tag, summary) {
  return `[${siteName()}] [${tag}] ${summary}`;
}

// ==================== ACCOUNT ====================

// what a general coupon can be spent on, as far as this installation is concerned
function couponScopeText({ shop, booking }) {
  return [FEATURES.shop && shop, FEATURES.booking && booking].filter(Boolean).join(" ili ");
}

export async function sendAccountConfirmationEmail({ email, firstName }, confirmToken) {
  const html = await renderTemplate("account-confirmation", {
    firstName,
    // BUG FIX: this had a stray "/auth" prefix that no route actually has -
    // auth.routes.js's own routes (see its own file) are all mounted at root
    // ("/verifikacija/:token", "/prijava", "/registracija", etc. - the site
    // deliberately uses short URLs, not "/auth/verifikacija"), so this exact
    // link 404d for every single registration and every "resend
    // verification email" click, unconditionally - not timing-dependent, not
    // a prescan-bot issue. Checked every other link this file builds against
    // its real mounted route (see the comment on the private
    // /verifikacija/:token below) - this was the only one out of sync.
    confirmationUrl: buildLink("verifyAccount", { token: confirmToken }),
    couponCode: WELCOME_COUPON_CODE,
    couponDiscount: WELCOME_COUPON_DISCOUNT_VALUE,
    couponScope: couponScopeText({ shop: "porudžbinu", booking: "uslugu ili paket" }),
  });
  return emailProvider.sendEmail({ to: email, subject: `Dobrodošli u ${siteName()} - potvrdite vaš nalog`, html });
}

// Google sign-ins skip account confirmation entirely (their email is already
// verified by Google - see auth.service.js's googleAuth / email.listener.js's
// user:registered handler), so this is their one and only "you're in" moment.
// Without it a Google-registered user got no email at all and no welcome coupon,
// unlike the password/registration flow above.
export async function sendWelcomeEmail({ email, firstName }) {
  const html = await renderTemplate("welcome", {
    firstName,
    couponCode: WELCOME_COUPON_CODE,
    couponDiscount: WELCOME_COUPON_DISCOUNT_VALUE,
    couponScope: couponScopeText({ shop: "porudžbinu", booking: "uslugu ili paket" }),
  });
  return emailProvider.sendEmail({ to: email, subject: `Dobrodošli u ${siteName()}!`, html });
}

// sent when a guest booking auto-creates a lightweight account - invites them to set a
// password using the same reset-token flow as "forgot password" (see user.service.js)
export async function sendClaimAccountEmail({ email, firstName }, resetToken, { source } = {}) {
  const isClub = source === "club";
  const html = await renderTemplate("password-reset", {
    firstName,
    resetUrl: buildLink("claimAccount", { token: resetToken }),
    isAccountClaim: true,
    isClubClaim: isClub,
  });
  const subject = isClub ? `Vaša članska kartica - preuzmite vaš ${siteName()} nalog` : `Vaš termin je zakazan - preuzmite vaš ${siteName()} nalog`;
  return emailProvider.sendEmail({ to: email, subject, html });
}

// isPasswordSetup: forgot-password used on a Google-only account (no local password
// on file yet) - same reset-token link/flow as a normal reset, just rendered with
// "set a password" copy instead of "reset your password" (see password-reset.ejs).
// A user who already has a password never gets this flag set.
export async function sendPasswordResetEmail({ email, firstName }, resetToken, { isPasswordSetup = false } = {}) {
  const html = await renderTemplate("password-reset", {
    firstName,
    resetUrl: buildLink("resetPassword", { token: resetToken }),
    isAccountClaim: false,
    isPasswordSetup,
  });
  const subject = isPasswordSetup ? `Podesite lozinku za nalog - ${siteName()}` : `Reset lozinke - ${siteName()}`;
  return emailProvider.sendEmail({ to: email, subject, html });
}

// wasPasswordSetup: the account had no password before this (Google-only account
// via forgot-password or the profile "set password" endpoint, or a guest account
// being claimed) - copy reads "password set" instead of "password changed".
export async function sendPasswordChangedEmail({ email, firstName }, { wasPasswordSetup = false } = {}) {
  const html = await renderTemplate("password-changed", { firstName, wasPasswordSetup });
  const subject = wasPasswordSetup ? `Lozinka je podešena - ${siteName()}` : `Vaša lozinka je promenjena - ${siteName()}`;
  return emailProvider.sendEmail({ to: email, subject, html });
}

export async function sendAccountDeactivatedEmail({ email, firstName }) {
  const html = await renderTemplate("account-deactivated", { firstName });
  return emailProvider.sendEmail({ to: email, subject: `Nalog deaktiviran - ${siteName()}`, html });
}

// ==================== APPOINTMENTS ====================

export async function sendAppointmentReceivedEmail({ email, firstName }, appointment) {
  const html = await renderTemplate("appointment-received", { firstName, appointment, manageUrl: buildLink("accountAppointments") });
  return emailProvider.sendEmail({ to: email, subject: `Zahtev za termin primljen - ${siteName()}`, html });
}

export async function sendAppointmentConfirmedEmail({ email, firstName }, appointment) {
  const html = await renderTemplate("appointment-confirmation", { firstName, appointment });
  return emailProvider.sendEmail({ to: email, subject: `Termin potvrđen - ${siteName()}`, html });
}

export async function sendAppointmentCancelledEmail({ email, firstName }, appointment) {
  const html = await renderTemplate("appointment-cancelled", { firstName, appointment });
  return emailProvider.sendEmail({ to: email, subject: `Termin otkazan - ${siteName()}`, html });
}

export async function sendAppointmentRescheduledEmail({ email, firstName }, appointment, { oldStartTime, newStartTime }) {
  const html = await renderTemplate("appointment-rescheduled", {
    firstName,
    appointment,
    oldTime: formatDateTime(oldStartTime),
    newTime: formatDateTime(newStartTime),
    manageUrl: buildLink("accountAppointments"),
  });
  return emailProvider.sendEmail({ to: email, subject: `Termin pomeren - ${siteName()}`, html });
}

// Same news for the therapist the appointment is assigned to.
export async function sendEmployeeAppointmentRescheduledEmail({ email, firstName }, appointment, { oldStartTime, newStartTime }) {
  const html = await renderTemplate("employee-appointment-rescheduled", {
    firstName,
    appointment,
    oldTime: formatDateTime(oldStartTime),
    newTime: formatDateTime(newStartTime),
    manageUrl: buildLink("employeeAppointments"),
  });
  return emailProvider.sendEmail({ to: email, subject: `Pomeren termin u vašem rasporedu - ${siteName()}`, html });
}

// One template, reused for both the 24h and 4h reminder (see
// appointment-reminder-jobs.js) - the subject line is the only thing that
// differs between the two, the body always shows the actual date/time rather
// than claiming "tomorrow"/"in 4 hours", which stays accurate even if a
// reminder ends up firing later than its usual window (e.g. after downtime -
// see appointment.repository.js's findAppointmentsDueForReminder).
export async function sendAppointmentReminderEmail({ email, firstName }, appointment, hoursBefore) {
  const html = await renderTemplate("appointment-reminder", { firstName, appointment });
  const subject = hoursBefore >= 24 ? `Podsetnik: termin sutra - ${siteName()}` : `Podsetnik: termin danas - ${siteName()}`;
  return emailProvider.sendEmail({ to: email, subject, html });
}

// ONE email per employee per day, covering every confirmed appointment they
// have that day - not one email per appointment like
// sendAppointmentReminderEmail above. An employee juggling 8 appointments in a
// day doesn't want 8 separate "you have an appointment" emails; a single
// digest is what's actually skimmable. `when` mirrors the "sutra"/"danas"
// split used for the customer reminder's subject, just scoped per-employee
// instead of per-appointment (see jobs/employee-reminder-jobs.js: "sutra" is
// the 19:00 evening-before run, "danas" is the 08:00 morning-of run). Called
// once per employee who has at least one appointment that day - an employee
// with zero appointments simply isn't in the list the job builds, so there's
// no "no appointments today" email to send here; that's a job-level decision,
// not something this function needs to special-case.
export async function sendEmployeeDailyDigestEmail({ email, firstName }, appointments, { when } = {}) {
  const html = await renderTemplate("employee-daily-digest", { firstName, appointments, when });
  const subject = when === "sutra" ? `Vaši termini za sutra - ${siteName()}` : `Vaši termini za danas - ${siteName()}`;
  return emailProvider.sendEmail({ to: email, subject, html });
}

// generic fallback for rejected/completed/no_show status changes
export async function sendAppointmentStatusUpdateEmail({ email, firstName }, appointment, status) {
  const html = await renderTemplate("appointment-status-update", { firstName, appointment, status });
  return emailProvider.sendEmail({ to: email, subject: `Status termina ažuriran - ${siteName()}`, html });
}

// `review` = { googleUrl, siteUrl } when the client is asked for a review, null for a plain thank-you
export async function sendAppointmentCompletedEmail({ email, firstName }, appointment, { review = null } = {}) {
  const html = await renderTemplate("appointment-completed", { firstName, appointment, review, bookUrl: buildLink("services") });
  return emailProvider.sendEmail({ to: email, subject: `Hvala na poseti - ${siteName()}`, html });
}

// covers approved/paid/rejected - one partner or commission-employee at a time
export async function sendPayoutStatusUpdateEmail({ email, firstName }, payoutRequest, status) {
  const html = await renderTemplate("payout-status-update", { firstName, payoutRequest, status });
  return emailProvider.sendEmail({ to: email, subject: `Status zahteva za isplatu ažuriran - ${siteName()}`, html });
}

// sent to the EMPLOYEE when an appointment is (re)assigned to them by an admin
export async function sendAppointmentReassignedEmail({ email, firstName }, appointment) {
  const html = await renderTemplate("appointment-reassigned-employee", { firstName, appointment, manageUrl: buildLink("employeeAppointments") });
  return emailProvider.sendEmail({ to: email, subject: `Novi termin dodeljen - ${siteName()}`, html });
}

// Sent to the employee the new booking landed on (explicitly chosen by the customer,
// or auto-assigned because they were the only one free) - previously only the admin
// and the customer were told, so the person who actually has to do the treatment
// found out only from the daily digest / by opening their calendar.
export async function sendEmployeeNewAppointmentEmail({ email, firstName }, appointment) {
  const html = await renderTemplate("employee-new-appointment", { firstName, appointment, manageUrl: buildLink("employeeAppointments") });
  return emailProvider.sendEmail({ to: email, subject: `Nova rezervacija - ${siteName()}`, html });
}

export async function notifyAdminNewAppointment(appointment) {
  const html = await renderTemplate("admin-new-appointment", { appointment, adminUrl: buildLink("adminAppointment", { id: appointment.id }) });
  const summary = `${appointment.korisnik?.ime || "Klijent"} - ${appointment.usluga?.naziv || "usluga"} (${appointment.termin?.pocetak || ""})`;
  return emailProvider.sendEmail({ to: adminEmail(), subject: adminSubject("TERMIN", summary), html });
}

export async function notifyAdminAppointmentCancelled(appointment) {
  const html = await renderTemplate("admin-appointment-cancelled", { appointment });
  const summary = `Otkazan - ${appointment.korisnik?.ime || "Klijent"} (${appointment.usluga?.naziv || "usluga"})`;
  return emailProvider.sendEmail({ to: adminEmail(), subject: adminSubject("TERMIN", summary), html });
}

// ==================== ORDERS ====================

export async function sendOrderConfirmationRequestEmail({ email, firstName }, { temporaryOrderId, verificationToken, tokenExpiration }) {
  const html = await renderTemplate("order-confirmation-request", {
    firstName,
    confirmUrl: buildLink("orderConfirm", { orderId: temporaryOrderId, token: verificationToken }),
    tokenExpiration: formatDateTime(tokenExpiration),
  });
  return emailProvider.sendEmail({ to: email, subject: `Potvrdite porudžbinu - ${siteName()}`, html });
}

// Sent instead of sendOrderConfirmationRequestEmail above when the order needs a
// shipping quote (temporary-order.service.js's createTemporaryOrder) - purely
// informational, no confirm link/token involved yet. See
// sendShippingQuoteReadyEmail below for the actual actionable follow-up.
export async function sendOrderPendingQuoteEmail({ email, firstName }) {
  const html = await renderTemplate("order-pending-shipping-quote", { firstName });
  return emailProvider.sendEmail({ to: email, subject: `Vaša porudžbina je primljena - ${siteName()}`, html });
}

// The real, actionable confirm-request email for a freight order - sent once an
// admin has set the real shipping price (temporary-order.service.js's
// updateTemporaryOrderShipping), with a freshly generated token so the link is
// guaranteed valid for the full window from THIS moment, not from checkout time.
export async function sendShippingQuoteReadyEmail({ email, firstName }, { temporaryOrderId, verificationToken, tokenExpiration, shippingAmount, totalPrice }) {
  const html = await renderTemplate("order-shipping-quote-ready", {
    firstName,
    confirmUrl: buildLink("orderConfirm", { orderId: temporaryOrderId, token: verificationToken }),
    tokenExpiration: formatDateTime(tokenExpiration),
    shippingAmount: formatMoney(shippingAmount),
    totalPrice: formatMoney(totalPrice),
  });
  return emailProvider.sendEmail({ to: email, subject: `Cena dostave je spremna - ${siteName()}`, html });
}

export async function sendOrderReceivedEmail({ email, firstName }, order) {
  const html = await renderTemplate("order-received", { firstName, order, manageUrl: buildLink("accountOrders") });

  let attachments = [];
  try {
    const pdfBuffer = await generateOrderInvoicePdf(order);
    attachments = [{ filename: `porudzbina-${order.id}.pdf`, content: pdfBuffer, contentType: "application/pdf" }];
  } catch (error) {
    logError("[EMAIL] Failed to generate order invoice PDF - sending confirmation without it", error, { orderId: order.id });
  }

  return emailProvider.sendEmail({ to: email, subject: `Porudžbina potvrđena - ${siteName()}`, html, attachments });
}

// generic fallback for processing/shipped/delivered/completed/cancelled/returned/refunded
export async function sendOrderStatusUpdateEmail({ email, firstName }, order, status) {
  const html = await renderTemplate("order-status-update", { firstName, order, status });
  return emailProvider.sendEmail({ to: email, subject: `Status porudžbine ažuriran - ${siteName()}`, html });
}

export async function notifyAdminNewOrder(order) {
  const html = await renderTemplate("admin-new-order", { order, adminUrl: buildLink("adminOrder", { id: order.id }) });
  const summary = `${order.korisnik?.ime || "Klijent"} - ${order.ukupnaCena || ""}`;
  return emailProvider.sendEmail({ to: adminEmail(), subject: adminSubject("PORUDŽBINA", summary), html });
}

// only fired when the CUSTOMER cancels their own order - admin already knows about
// cancellations they trigger themselves, same reasoning as notifyAdminAppointmentCancelled
export async function notifyAdminOrderCancelled(order) {
  const html = await renderTemplate("admin-order-cancelled", { order, adminUrl: buildLink("adminOrder", { id: order.id }) });
  const summary = `Otkazano od kupca - ${order.korisnik?.ime || "Klijent"} (${order.ukupnaCena || ""})`;
  return emailProvider.sendEmail({ to: adminEmail(), subject: adminSubject("PORUDŽBINA", summary), html });
}

// ==================== PRODUCTS ====================

export async function notifyAdminStockAlert({ productId, productName, sku, variantLabel, stock, isOutOfStock }) {
  const html = await renderTemplate("admin-stock-alert", {
    productName,
    sku,
    variantLabel,
    stock,
    isOutOfStock,
    adminUrl: buildLink("adminProductEdit", { id: productId }),
  });
  const label = isOutOfStock ? "RASPRODATO" : "NISKO STANJE";
  return emailProvider.sendEmail({ to: adminEmail(), subject: adminSubject(label, `${productName} - ${variantLabel}`), html });
}

// ==================== PACKAGES ====================

export async function sendPackagePurchaseCreatedEmail({ email, firstName }, purchase) {
  const html = await renderTemplate("package-purchase-created", { firstName, purchase, manageUrl: buildLink("accountPackages") });
  return emailProvider.sendEmail({ to: email, subject: `Vaš paket je aktiviran - ${siteName()}`, html });
}

export async function sendPackagePurchaseCancelledEmail({ email, firstName }, purchase) {
  const html = await renderTemplate("package-purchase-cancelled", { firstName, purchase });
  return emailProvider.sendEmail({ to: email, subject: `Paket otkazan - ${siteName()}`, html });
}

// ==================== MARKETING ====================

export async function notifyAdminNewContact(contact) {
  const html = await renderTemplate("admin-new-contact", { contact, adminUrl: buildLink("adminContact", { id: contact.contactId }) });
  const fullName = `${contact.firstName || ""} ${contact.lastName || ""}`.trim() || "Nepoznat pošiljalac";
  const summary = contact.topic ? `${fullName} - ${contact.topic}` : fullName;
  return emailProvider.sendEmail({ to: adminEmail(), subject: adminSubject("KONTAKT", summary), html });
}

export async function notifyAdminNewTestimonial(testimonial) {
  const html = await renderTemplate("admin-new-testimonial", { testimonial });
  const stars = "★".repeat(testimonial.rating || 0);
  const summary = testimonial.subject ? `${testimonial.name || "Anonimno"} - ${testimonial.subject} (${stars})` : `${testimonial.name || "Anonimno"} (${stars})`;
  return emailProvider.sendEmail({ to: adminEmail(), subject: adminSubject("TESTIMONIJAL", summary), html });
}

// "Uz ovo ide" lines for the cart reminder emails, with absolute links
function emailRecommendations(products = []) {
  return products.map((p) => ({ naziv: p.naziv, cena: p.cena || "", url: buildSiteUrl(`/prodavnica/${p.slug}`) }));
}

export async function sendCartReminderEmail({ email, firstName }, cart, recommendations = []) {
  const html = await renderTemplate("cart-reminder", { firstName, stavke: cart.stavke, cartUrl: buildLink("cart"), preporuke: emailRecommendations(recommendations) });
  return emailProvider.sendEmail({ to: email, subject: `Zaboravili ste nešto u korpi - ${siteName()}`, html });
}

export async function sendCartDiscountEmail({ email, firstName }, cart, recommendations = []) {
  const html = await renderTemplate("cart-discount-offer", {
    firstName,
    stavke: cart.stavke,
    cartUrl: buildLink("cart"),
    couponCode: CART_ABANDONMENT_COUPON_CODE,
    couponDiscount: CART_ABANDONMENT_COUPON_DISCOUNT_VALUE,
    couponScope: couponScopeText({ shop: "porudžbinu iz prodavnice", booking: "uslugu ili paket" }),
    preporuke: emailRecommendations(recommendations),
  });
  return emailProvider.sendEmail({ to: email, subject: `Poklon kod za vašu korpu - ${siteName()}`, html });
}

export async function sendNewsletterWelcomeEmail({ email }, unsubscribeToken) {
  const html = await renderTemplate("newsletter-welcome", { unsubscribeUrl: buildLink("newsletterUnsubscribe", { token: unsubscribeToken }) });
  return emailProvider.sendEmail({ to: email, subject: `Dobrodošli u ${siteName()} newsletter`, html });
}

export async function sendWheelPrizeEmail({ email, firstName, prizeLabel, couponCode, validUntil }) {
  const html = await renderTemplate("wheel-prize", {
    firstName,
    prizeLabel,
    couponCode,
    validUntilLabel: formatDate(validUntil),
    servicesUrl: FEATURES.booking ? buildLink("services") : `${buildLink("services").replace(/\/usluge$/, "")}/prodavnica`,
  });
  return emailProvider.sendEmail({ to: email, subject: `Vaša nagrada sa točka sreće - ${siteName()}`, html });
}

export async function sendVoucherEmail({ email, recipientName, buyerName, message, label, kind, code, validUntil, serviceSlug }) {
  // the link opens the booking with the code already carried (?code= is captured site-wide and applied at checkout)
  const bookUrl = serviceSlug ? buildLink("booking", { slug: serviceSlug }, { query: { code } }) : buildLink("services", {}, { query: { code } });
  const html = await renderTemplate("voucher", {
    recipientName,
    buyerName,
    message,
    label,
    kind,
    couponCode: code,
    validUntilLabel: formatDate(validUntil),
    bookUrl,
  });
  return emailProvider.sendEmail({ to: email, subject: `Vaš vaučer - ${siteName()}`, html });
}

export async function sendNewsletterCampaign(subscribers, campaign) {
  const results = [];
  for (const subscriber of subscribers) {
    try {
      // {{ime}} / {{ime|rezerva}} in the subject and body - see email-personalization.util.js
      const subject = personalizeText(campaign.subject, subscriber.firstName);
      const html = await renderTemplate("newsletter-campaign", {
        email: subscriber.email,
        campaign: { ...campaign, subject, body: personalizeText(campaign.body, subscriber.firstName, { html: true }) },
        unsubscribeUrl: buildLink("newsletterUnsubscribe", { token: subscriber.unsubscribeToken }),
      });
      const result = await emailProvider.sendEmail({ to: subscriber.email, subject, html });
      results.push({ email: subscriber.email, sent: true, messageId: result.messageId });
    } catch (error) {
      results.push({ email: subscriber.email, sent: false, error: error.message });
    }
  }
  return results;
}

// ==================== ADMIN REPORTS ====================

export async function sendLogReportEmail(periodLabel, dateRangeLabel, summary, attachments = []) {
  const html = await renderTemplate("admin-log-report", { periodLabel, dateRangeLabel, ...summary });
  return emailProvider.sendEmail({ to: adminEmail(), subject: adminSubject("IZVEŠTAJ", `${periodLabel} (${dateRangeLabel})`), html, attachments });
}

// Business metrics (bookings, sales, commissions...) - a genuinely different
// report from sendLogReportEmail above, which covers operational/traffic
// metrics only (see docs section 14's distinction between operational
// reporting and the business side). Kept as a clearly separate function/
// template rather than folding into the same one, since the two answer
// different questions for a different reason to care.
export async function sendBusinessReportEmail(periodLabel, dateRangeLabel, summary) {
  // totals/packageBreakdown come from the same util the admin page and PDF use,
  // so the three can't disagree (and old summaries without the package breakdown still render)
  const html = await renderTemplate("admin-business-report", {
    periodLabel,
    dateRangeLabel,
    ...summary,
    totals: getReportTotals(summary, FEATURES),
    moneySplit: getMoneySplit(summary, FEATURES),
    packageBreakdown: getPackageBreakdown(summary.packages),
  });

  // Same "never let a PDF failure block the email itself" pattern as
  // sendOrderReceivedEmail's invoice attachment above - the HTML report is
  // the essential part, the PDF is a nice-to-have printable/archivable copy.
  let attachments = [];
  try {
    const pdfBuffer = await generateBusinessReportPdf(periodLabel, dateRangeLabel, summary);
    attachments = [{ filename: `poslovni-izvestaj-${summary.periodKey}.pdf`, content: pdfBuffer, contentType: "application/pdf" }];
  } catch (error) {
    logError("[EMAIL] Failed to generate business report PDF - sending report without it", error, { periodLabel, periodKey: summary.periodKey });
  }

  return emailProvider.sendEmail({ to: adminEmail(), subject: adminSubject("POSLOVNI IZVEŠTAJ", `${periodLabel} (${dateRangeLabel})`), html, attachments });
}

// ==================== CLUB ====================

export async function sendClubRegistrationEmail({ email, firstName }, data) {
  const html = await renderTemplate("club-session", { kind: "registered", firstName, clubName: CLUB_PUBLIC_NAME, ...data });
  return emailProvider.sendEmail({ to: email, subject: `Prijava primljena: ${data.eventName} - ${siteName()}`, html });
}

export async function sendClubReminderEmail({ email, firstName }, data) {
  const html = await renderTemplate("club-session", { kind: "reminder", firstName, clubName: CLUB_PUBLIC_NAME, ...data });
  return emailProvider.sendEmail({ to: email, subject: `Podsetnik: ${data.eventName} - ${siteName()}`, html });
}

export async function sendClubSessionChangedEmail({ email, firstName }, data) {
  const html = await renderTemplate("club-session", { kind: "changed", firstName, clubName: CLUB_PUBLIC_NAME, ...data });
  return emailProvider.sendEmail({ to: email, subject: `Termin pomeren: ${data.eventName} - ${siteName()}`, html });
}

export async function sendClubSessionCancelledEmail({ email, firstName }, data) {
  const html = await renderTemplate("club-session", { kind: "cancelled", firstName, clubName: CLUB_PUBLIC_NAME, ...data });
  return emailProvider.sendEmail({ to: email, subject: `Termin otkazan: ${data.eventName} - ${siteName()}`, html });
}

export default {
  sendClubRegistrationEmail,
  sendClubReminderEmail,
  sendClubSessionCancelledEmail,
  sendClubSessionChangedEmail,
  sendAccountConfirmationEmail,
  sendWelcomeEmail,
  sendClaimAccountEmail,
  sendPasswordResetEmail,
  sendPasswordChangedEmail,
  sendAccountDeactivatedEmail,
  sendAppointmentReceivedEmail,
  sendAppointmentConfirmedEmail,
  sendAppointmentCancelledEmail,
  sendAppointmentReminderEmail,
  sendEmployeeDailyDigestEmail,
  sendAppointmentStatusUpdateEmail,
  sendAppointmentCompletedEmail,
  sendPayoutStatusUpdateEmail,
  sendAppointmentReassignedEmail,
  notifyAdminNewAppointment,
  sendEmployeeNewAppointmentEmail,
  notifyAdminAppointmentCancelled,
  sendOrderConfirmationRequestEmail,
  sendCartReminderEmail,
  sendCartDiscountEmail,
  sendOrderPendingQuoteEmail,
  sendShippingQuoteReadyEmail,
  sendOrderReceivedEmail,
  sendOrderStatusUpdateEmail,
  notifyAdminNewOrder,
  notifyAdminOrderCancelled,
  notifyAdminStockAlert,
  sendPackagePurchaseCreatedEmail,
  sendPackagePurchaseCancelledEmail,
  notifyAdminNewContact,
  notifyAdminNewTestimonial,
  sendNewsletterWelcomeEmail,
  sendWheelPrizeEmail,
  sendVoucherEmail,
  sendNewsletterCampaign,
  sendLogReportEmail,
  sendBusinessReportEmail,
  renderTemplate,
};