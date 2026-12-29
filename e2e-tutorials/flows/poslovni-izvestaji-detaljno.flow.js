import { expect } from "../scripts/tutorial.fixture.js";
import {
  seedAdminUser, adminSignInViaNav, navigateAdminViaMenu, clickVisibly, scrollToSmoothly, scrollToTop, focusIfPresent, clickPageTab,
} from "../scripts/slow-actions.js";
import {
  seedService, seedEmployee, seedCustomer, seedAppointment, seedProduct, seedOrder, seedPartner, seedCoupon, seedPackage, seedCommissionEntry,
} from "../../test/e2e/helpers/e2e-helpers.js";
import Order from "../../src/models/order.model.js";
import Coupon from "../../src/models/coupon.model.js";
import PackagePurchase from "../../src/models/package-purchase.model.js";
import businessReportService from "../../src/services/business-report.service.js";

/**
 * Shared flow of "poslovni-izvestaji-detaljno" / "-mobilni" - the business reports explained block by
 * block: the five periods on the overview, the history of saved reports, and what one saved report
 * contains. In production the cron job saves the finished periods; here the two summaries are
 * generated directly so the history and the detail page have something to show.
 */
/** One ordinary working day, so that every block of the report has something to explain. */
async function seedWorkingDay() {
  const massage = await seedService({ price: 3500, duration: 45 });
  const facial = await seedService({ price: 5200, duration: 60 });
  const customer = await seedCustomer();
  for (const [service, count] of [[massage, 3], [facial, 2]]) {
    const { employee, user } = await seedEmployee({ service });
    for (let i = 0; i < count; i++) {
      await seedAppointment({ service, employeeRecord: employee, employeeUser: user, status: "completed", customer, daysAhead: 0 });
    }
    await seedCommissionEntry({ earnerType: "employee", employee, amount: service.packages[0].totalPrice * count * 0.2, rate: 20 });
  }

  const { partner } = await seedPartner({ commissionRateServices: 10, commissionRateProducts: 5 });
  const coupon = await seedCoupon({ partner, productDiscount: { discountType: "percentage", discountValue: 10 } });
  const product = await seedProduct({ price: 2400 });
  const order = await seedOrder({ customer, status: "completed", subtotal: 2400, product, coupon, discountApplied: 240 });
  await Order.updateOne({ _id: order._id }, { completedAt: new Date() });
  await seedOrder({ customer, status: "delivered", subtotal: 2400, product }); // delivered, not paid yet: "očekivano"
  await Coupon.updateOne({ _id: coupon._id }, { $push: { usageHistory: { user: customer._id, order: order._id, discountAmount: 240, usedAt: new Date() } } });
  await seedCommissionEntry({ earnerType: "partner", partner, order, sourceType: "order", amount: 108, rate: 5 });

  const pack = await seedPackage({ service: massage, sessions: 5, totalPrice: 15000 });
  await PackagePurchase.create({
    user: customer._id,
    userSnapshot: { firstName: customer.firstName, lastName: customer.lastName },
    package: pack._id,
    items: [{ service: massage._id, servicePackageId: massage.packages[0]._id, sessionsTotal: 5, unitPrice: 3000 }],
    originalPrice: 15000,
    pricePaid: 15000,
    purchasedBy: customer._id,
  });
}

export async function run({ page, tut, mobile }) {
  const adminEmail = `tutorial-izvestaji2-admin-${Date.now()}@example.com`;
  await seedAdminUser({ email: adminEmail, firstName: "Admin", lastName: "Nalog" });
  await seedWorkingDay();
  await businessReportService.generateSummary("daily");
  await businessReportService.generateSummary("monthly");

  await adminSignInViaNav(page, tut, undefined, { mobile, email: adminEmail });
  await navigateAdminViaMenu(page, tut, undefined, { groupLabel: "Poslovni izveštaji", itemLabel: "Pregled", stepIdPrefix: "admin-izvestaji", mobile });

  await tut.step("izvestaji-periodi", async () => {
    await expect(page).toHaveURL(/\/admin\/poslovni-izvestaji/);
    await focusIfPresent(page.locator("main .card").first());
  });

  await tut.step("izvestaji-uzivo", async () => {
    await focusIfPresent(page.getByText("Uživo", { exact: true }));
  });

  await tut.step("izvestaji-istorija-klik", async () => {
    const link = page.locator('a[href="/admin/poslovni-izvestaji/istorija/daily"]').locator("visible=true").first();
    await scrollToSmoothly(link);
    await link.click({ timeout: 10000 });
    await expect(page).toHaveURL(/\/istorija\/daily/);
  });

  await tut.step("izvestaji-istorija-lista", async () => {
    await focusIfPresent(page.locator("table").first());
  });

  await tut.step("izvestaji-detalji-klik", async () => {
    const detalji = page.getByRole("link", { name: "Detalji" }).locator("visible=true").first();
    await scrollToSmoothly(detalji);
    await detalji.click({ timeout: 10000 });
    await expect(page).toHaveURL(/\/istorija\/daily\/.+/);
  });

  await tut.step("izvestaji-detalj-zaglavlje", async () => {
    await scrollToTop(page);
    await focusIfPresent(page.locator("h1").first());
  });

  await tut.step("izvestaji-detalj-prihod", async () => {
    await focusIfPresent(page.getByRole("heading", { name: "Ukupan prihod" }));
    await focusIfPresent(page.getByRole("heading", { name: "Naplata", exact: true }));
  });

  // the report is split into tabs; each opens at the top of the page
  const openTab = async (label) => {
    await scrollToTop(page);
    await clickPageTab(page, label);
  };

  await tut.step("izvestaji-detalj-termini", async () => {
    await openTab("Termini i paketi");
    await focusIfPresent(page.locator(".card-header", { hasText: "Po usluzi" }));
    await focusIfPresent(page.locator(".card-header", { hasText: "Po terapeutu" }));
  });

  await tut.step("izvestaji-detalj-paketi", async () => {
    await focusIfPresent(page.locator(".card-header", { hasText: "Obračun prodatih paketa" }));
    await focusIfPresent(page.locator(".card-header", { hasText: "Po paketu" }));
  });

  await tut.step("izvestaji-detalj-prodavnica", async () => {
    await openTab("Prodavnica");
    await focusIfPresent(page.locator(".card-header", { hasText: "Najprodavaniji proizvodi" }));
  });

  await tut.step("izvestaji-detalj-provizije-kuponi", async () => {
    await openTab("Provizije");
    await focusIfPresent(page.getByRole("heading", { name: "Provizije" }));
    await openTab(/^Kuponi/);
    await focusIfPresent(page.locator(".card-header", { hasText: "Po kuponu" }));
  });

  await tut.step("izvestaji-detalj-pdf", async () => {
    await scrollToTop(page);
    await focusIfPresent(page.getByRole("link", { name: /Preuzmi PDF/ }));
  });
}
