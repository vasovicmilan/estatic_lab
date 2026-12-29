import { FEATURES } from "../config/features.config.js";
import { statusLabel } from "./status-label.util.js";
import { BUSINESS } from "../config/business.config.js";
import PDFDocument from "pdfkit";
import { formatMoney } from "./price.util.js";
import { registerReportFonts } from "./pdf-fonts.util.js";
import { getReportTotals, getMoneySplit, getPackageBreakdown } from "./business-report-totals.util.js";

// Živi podaci firme (Podešavanja sajta > Podaci o firmi), ne zamrznuta kopija.
const COMPANY = {
  get name() { return BUSINESS.legalName; },
  get address() { return BUSINESS.address.full; },
  get email() { return BUSINESS.email; },
};


const PAGE = { left: 50, right: 545, width: 495 };
const MIN_BOTTOM_MARGIN = 90; // leave room before the page's bottom edge before starting a new block

function statusSummary(byStatus) {
  return (byStatus || []).map((s) => `${statusLabel(s.label)}: ${s.count}`).join(", ") || "Nema podataka";
}

/**
 * Builds a PDF version of the business report and resolves to a Buffer, ready
 * to attach to an email or send as an admin download - same shape/promise
 * pattern as generateOrderInvoicePdf below, and the same section layout and
 * numbers as admin-business-report.ejs (email HTML), just laid out for print
 * instead of an inbox.
 */
export function generateBusinessReportPdf(periodLabel, dateRangeLabel, summary) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 50 });
    const chunks = [];

    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    registerReportFonts(doc);
    doc.font("Body");

    function ensureSpace(neededHeight) {
      if (doc.y + neededHeight > doc.page.height - MIN_BOTTOM_MARGIN) {
        doc.addPage();
      }
    }

    function sectionHeading(text) {
      ensureSpace(40);
      doc.moveDown(0.8);
      doc.fontSize(13).fillColor("#000").font("Body-Bold").text(text);
      doc.moveDown(0.3);
      doc.font("Body");
    }

    // A simple two-column label/value line - the PDF equivalent of the email
    // template's statBlock() table cells, just stacked instead of gridded
    // (pdfkit has no HTML-table layout, and a stacked list stays legible at
    // any number of stats without needing fixed column math).
    function statLine(label, value) {
      ensureSpace(18);
      doc.font("Body").fontSize(9).fillColor("#666").text(label, PAGE.left, doc.y, { continued: false });
      doc.font("Mono").fontSize(11).fillColor("#000").text(String(value), PAGE.left, doc.y);
      doc.font("Body");
      doc.moveDown(0.4);
    }

    function breakdownTable(items, emptyText, showValue) {
      ensureSpace(30);
      if (!items || items.length === 0) {
        doc.font("Body").fontSize(9).fillColor("#999").text(emptyText);
        doc.moveDown(0.5);
        return;
      }

      const col = { label: PAGE.left, count: 380, value: 460 };
      ensureSpace(16);
      doc.font("Body").fontSize(8).fillColor("#666");
      doc.text("Stavka", col.label, doc.y, { continued: true, width: col.count - col.label });
      doc.text("Broj", col.count, doc.y, { continued: true, width: col.value - col.count });
      if (showValue) doc.text("Vrednost", col.value, doc.y);
      else doc.text("");
      doc.moveTo(PAGE.left, doc.y + 2).lineTo(PAGE.right, doc.y + 2).strokeColor("#ccc").stroke();
      doc.moveDown(0.4);

      items.forEach((item) => {
        ensureSpace(16);
        const rowY = doc.y;
        doc.font("Body").fontSize(9).fillColor("#000");
        doc.text(item.label, col.label, rowY, { width: col.count - col.label - 10 });
        doc.font("Mono").fontSize(9).fillColor("#000");
        doc.text(String(item.count), col.count, rowY, { width: col.value - col.count - 10 });
        if (showValue) doc.text(formatMoney(item.value), col.value, rowY, { width: PAGE.right - col.value });
        doc.moveDown(0.35);
      });
      doc.moveDown(0.3);
    }

    // ---- Header ----
    doc.fontSize(18).fillColor("#000").font("Body-Bold").text(COMPANY.name);
    doc.font("Body").fontSize(9).fillColor("#666").text(COMPANY.address).text(COMPANY.email);
    doc.moveDown(1.2);

    doc.fillColor("#000").fontSize(15).font("Body-Bold").text(periodLabel);
    doc.font("Body").fontSize(9).fillColor("#666").text(`Period: ${dateRangeLabel}`);
    doc.moveDown(0.5);

    const { appointments, orders, packages, commissions, coupons } = summary;
    const totals = getReportTotals(summary, FEATURES);
    const pkg = getPackageBreakdown(packages);

    // ---- Ukupan prihod ----
    sectionHeading("Ukupan prihod");
    statLine("Ukupan prihod", formatMoney(totals.total));
    if (FEATURES.booking) statLine("Termini", formatMoney(totals.appointments));
    if (FEATURES.shop) statLine("Prodavnica", formatMoney(totals.orders));
    if (FEATURES.booking) statLine("Prodati paketi", formatMoney(totals.packages));
    if (FEATURES.vouchers) statLine("Prodati vaučeri", formatMoney(totals.vouchers));

    // ---- Naplata ----
    const money = getMoneySplit(summary, FEATURES);
    if (money) {
      sectionHeading("Naplata");
      statLine("Naplaćeno (umanjeno za povraćaje)", formatMoney(money.collected.total));
      money.byMethod.forEach((row) => statLine(row.label, formatMoney(row.value)));
      statLine("Povraćaji", `- ${formatMoney(money.collected.refunds)}`);
      statLine("Očekivano (još nije plaćeno)", formatMoney(money.expected.total));
      if (money.expected.overdue > 0) statLine("Od toga već isporučeno, a neplaćeno", formatMoney(money.expected.overdue));
    }

    if (FEATURES.booking) {
    // ---- Zakazivanja ----
    sectionHeading("Zakazivanja");
    statLine("Ukupno termina", appointments.total);
    statLine("Prihod od termina", formatMoney(appointments.revenue));
    statLine("Stopa ne-pojavljivanja", `${appointments.noShowRate}%`);
    statLine("Po statusu", statusSummary(appointments.byStatus));
    doc.fontSize(10).font("Body-Bold").fillColor("#000").text("Po usluzi");
    doc.font("Body");
    breakdownTable(appointments.byService, "Nema završenih termina u ovom periodu.", true);
    doc.fontSize(10).font("Body-Bold").fillColor("#000").text("Po zaposlenom");
    doc.font("Body");
    breakdownTable(appointments.byEmployee, "Nema završenih termina u ovom periodu.", true);
    }

    if (FEATURES.shop) {
    // ---- Prodavnica ----
    sectionHeading("Prodavnica");
    statLine("Ukupno porudžbina", orders.total);
    statLine("Prihod od porudžbina", formatMoney(orders.revenue));
    statLine("Prosečna vrednost porudžbine", formatMoney(orders.avgOrderValue));
    statLine("Po statusu", statusSummary(orders.byStatus));
    doc.fontSize(10).font("Body-Bold").fillColor("#000").text("Po proizvodu");
    doc.font("Body");
    breakdownTable(orders.byProduct, "Nema završenih porudžbina u ovom periodu.", true);
    }

    if (FEATURES.booking) {
    // ---- Paketi ----
    sectionHeading("Paketi");
    statLine("Prodato paketa", pkg.totalPurchased);
    if (pkg.hasBreakdown) {
      statLine("Vrednost po cenovniku (bruto)", formatMoney(pkg.grossValue));
      statLine("Popusti", `- ${formatMoney(pkg.discountTotal)}`);
      if (pkg.voucherCovered > 0) statLine("Plaćeno vaučerom (prihod je kod vaučera)", `- ${formatMoney(pkg.voucherCovered)}`);
    }
    statLine("Prihod od paketa", formatMoney(pkg.revenue));
    if (pkg.hasBreakdown) {
      statLine("Prosečna cena paketa", formatMoney(pkg.avgPrice));
      statLine("Seanse prodate / iskorišćene u periodu", `${pkg.sessionsSold} / ${pkg.sessionsRedeemed}`);
      statLine("Paketa kupljeno uz kupon", pkg.couponPurchases);
      statLine("Otkazano u periodu (nije uračunato)", `${pkg.cancelledCount} (${formatMoney(pkg.cancelledValue)})`);
      doc.fontSize(10).font("Body-Bold").fillColor("#000").text("Po paketu");
      doc.font("Body");
      breakdownTable(pkg.byPackage, "Nijedan paket nije prodat u ovom periodu.", true);
    }
    }

    // ---- Provizije ----
    if (FEATURES.employees || FEATURES.partners) sectionHeading("Provizije");
    if (FEATURES.employees) {
      statLine("Zaposleni - zarađeno", formatMoney(commissions.employeeEarned));
      statLine("Zaposleni - isplaćeno", formatMoney(commissions.employeePaid));
    }
    if (FEATURES.partners) {
      statLine("Partneri - zarađeno", formatMoney(commissions.partnerEarned));
      statLine("Partneri - isplaćeno", formatMoney(commissions.partnerPaid));
    }

    if (FEATURES.coupons) {
    // ---- Kuponi ----
    sectionHeading("Kuponi");
    statLine("Ukupno iskorišćeno", coupons.totalRedemptions);
    statLine("Ukupan dat popust", formatMoney(coupons.totalDiscountGiven));
    breakdownTable(coupons.byCoupon, "Nijedan kupon nije iskorišćen u ovom periodu.", true);

    }

    if (FEATURES.vouchers) {
    // ---- Vaučeri ---- (summaries saved before vouchers existed have no such block)
    const vouchers = summary.vouchers || {};
    sectionHeading("Vaučeri");
    statLine("Izdato / od toga prodato", `${vouchers.issuedCount || 0} / ${vouchers.paidCount || 0}`);
    statLine("Naplaćeno za vaučere (prihod)", formatMoney(totals.vouchers));
    statLine("Potrošeno sa vaučera u periodu", formatMoney(vouchers.redeemedValue || 0));
    }

    doc.moveDown(1.5);
    ensureSpace(24);
    doc.font("Body").fontSize(8).fillColor("#999").text(
      `Automatski generisan izveštaj - ${new Date().toLocaleString("sr-RS")}.`,
      PAGE.left,
      doc.y,
      { width: PAGE.width }
    );

    doc.end();
  });
}

export default { generateBusinessReportPdf };
