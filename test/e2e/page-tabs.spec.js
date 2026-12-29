import { test, expect } from "@playwright/test";
import { connectDb, disconnectDb } from "./helpers/db.js";
import { registerAndLoginViaUI, promoteToAdmin, seedCustomer, seedOrder, seedProduct, dismissCookieConsent, expectFlashSuccess, seedEmployee, seedService, loginViaUI } from "./helpers/e2e-helpers.js";
import Category from "../../src/models/category.model.js";
import Coupon from "../../src/models/coupon.model.js";
import EmployeeCard from "../../src/models/employee-card.model.js";

const tab = (page, name) => page.getByRole("tab", { name, exact: true });

test.describe("Tabs on long pages", () => {
  test.beforeAll(async () => {
    await connectDb();
  });
  test.afterAll(async () => {
    await disconnectDb();
  });

  test("admin stays on the same tab after saving, and is warned about unsaved changes", async ({ page }) => {
    const email = `e2e-tabs-${Date.now()}@example.com`;
    await registerAndLoginViaUI(page, { email, firstName: "Admin", lastName: "Nalog" });
    await promoteToAdmin(page, email);

    const order = await seedOrder({ customer: await seedCustomer(), status: "delivered", subtotal: 3000 });
    await page.goto(`/admin/porudzbine/detalji/${order._id}`);
    await expect(page.locator("#payment-amount")).toBeHidden();
    await page.getByRole("button", { name: "Uplate i vraćanje" }).click();
    await page.locator("#payment-amount").fill("1000");
    await page.getByRole("button", { name: "Evidentiraj uplatu" }).click();
    await expectFlashSuccess(page);
    await expect(tab(page, "Uplate i vraćanje")).toHaveAttribute("aria-selected", "true");
    await page.reload();
    await expect(tab(page, "Pregled")).toHaveAttribute("aria-selected", "true");

    await page.goto("/admin/sajt");
    await tab(page, "Firma").click();
    await expect(page.locator("#bufferMinutes")).toBeHidden();
    await page.locator("#businessAlternateName").fill("Drugi naziv");
    await page.getByRole("button", { name: "Sačuvaj izmene" }).click();
    await expectFlashSuccess(page);
    await expect(page.locator("#businessAlternateName")).toBeVisible();
    await expect(page.locator("#businessAlternateName")).toHaveValue("Drugi naziv");

    await page.locator("#businessAlternateName").fill("Nesačuvano");
    await tab(page, "Radno vreme").click();
    await expect(page.getByRole("button", { name: "Sačuvaj izmene" })).toBeHidden();
    const warning = page.waitForEvent("dialog");
    await page.getByRole("button", { name: "Sačuvaj radno vreme" }).click({ noWaitAfter: true });
    const dialog = await warning;
    expect(dialog.type()).toBe("beforeunload");
    await dialog.dismiss();
    await tab(page, "Firma").click();
    await expect(page.locator("#businessAlternateName")).toHaveValue("Nesačuvano");
    page.on("dialog", (d) => d.accept());
  });

  test("the header stays still when the page is scrolled only a little", async ({ page }) => {
    await page.goto("/");
    await dismissCookieConsent(page);
    for (const top of [8, 9, 10, 12, 14]) {
      const heights = await page.evaluate(async (y) => {
        const nav = document.querySelector(".navbar.sticky-top");
        window.scrollTo({ top: y, behavior: "instant" });
        const seen = new Set();
        const end = performance.now() + 900;
        while (performance.now() < end) {
          await new Promise((done) => requestAnimationFrame(done));
          seen.add(Math.round(nav.getBoundingClientRect().height));
        }
        return [...seen];
      }, top);
      expect(heights, `scrolled ${top}px`).toHaveLength(1);
    }
  });

  test("on a phone the customer sees the total before confirming", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const product = await seedProduct({ price: 1000 });
    await page.goto(`/prodavnica/${product.slug}`);
    await dismissCookieConsent(page);
    await page.getByRole("button", { name: "Dodaj u korpu" }).click();
    await page.goto("/korpa/naplata");
    const total = await page.locator("form [data-order-total]").boundingBox();
    const button = await page.getByRole("button", { name: "Potvrdi porudžbinu" }).boundingBox();
    expect(total.y).toBeLessThan(button.y);
  });
});

test.describe("Long forms and portals", () => {
  test.beforeAll(async () => {
    await connectDb();
  });
  test.afterAll(async () => {
    await disconnectDb();
  });

  async function openAsAdmin(page) {
    const email = `e2e-steps-${Date.now()}@example.com`;
    await registerAndLoginViaUI(page, { email, firstName: "Admin", lastName: "Nalog" });
    await promoteToAdmin(page, email);
  }
  const step = (page, name) => page.locator(".form-steps-tab", { hasText: name });

  test("a coupon is created step by step, and an error opens the step it belongs to", async ({ page }) => {
    await openAsAdmin(page);
    const code = `KORACI${Date.now()}`;
    await page.goto("/admin/kuponi/dodavanje");
    const save = page.locator("[data-submit-btn]");
    await expect(save).toBeHidden();
    await step(page, "Trajanje i ograničenja").click();
    await page.locator("#maxUses").fill("7");
    await save.click();
    await expect(page.locator("#code")).toBeVisible(); // the missing code is on the first step

    await page.locator("#code").fill(code);
    await page.locator("#discountValue").fill("15");
    await step(page, "Trajanje i ograničenja").click();
    await expect(page.locator("#maxUses")).toHaveValue("7");
    await save.click();
    await expectFlashSuccess(page);
    const coupon = await Coupon.findOne({ code });
    expect([coupon.discountValue, coupon.maxUses]).toEqual([15, 7]);
  });

  test("a manual order goes through products, customer, address and price", async ({ page }) => {
    await openAsAdmin(page);
    const product = await seedProduct({ price: 1200 });
    const email = `e2e-rucna-${Date.now()}@example.com`;
    await page.goto("/admin/porudzbine/rucno-kreiranje");
    const row = page.locator("[data-manual-row]").first();
    await row.locator('select[aria-label="Proizvod"]').selectOption(String(product._id));
    await row.locator('select[aria-label="Varijanta"]').selectOption({ index: 1 });
    const next = page.getByRole("button", { name: "Dalje" });
    await next.click();
    for (const [id, value] of Object.entries({ firstName: "Mira", email, phone: "0641112223" })) await page.locator(`#${id}`).fill(value);
    await next.click();
    for (const [id, value] of Object.entries({ addressCity: "Novi Sad", addressPostalCode: "21000", addressStreet: "Glavna", addressNumber: "5" })) await page.locator(`#${id}`).fill(value);
    await next.click();
    await expect(page.locator("[data-manual-summary-total]")).toContainText("1200");
    await page.getByRole("button", { name: "Kreiraj porudžbinu" }).click();
    await expectFlashSuccess(page);
    await expect(page).toHaveURL(/\/admin\/porudzbine\/detalji\//);
  });

  test("editing one section of a text page keeps the closed ones", async ({ page }) => {
    await openAsAdmin(page);
    await page.goto("/admin/sajt/sadrzaj/o-nama");
    const input = page.locator('[data-sc-input="sections"]');
    const before = JSON.parse(await input.inputValue());
    expect(before.length).toBeGreaterThan(1);
    const second = page.locator("[data-sc-sections] > [data-sc-rows] > div").nth(1);
    await expect(second.locator('[data-sc-part="title"]').first()).toBeHidden();
    await second.getByRole("button", { name: /^Sekcija 2/ }).click();
    await second.locator('[data-sc-part="title"]').first().fill("Izmenjen naslov");
    await page.locator("[data-submit-btn]").click();
    await expectFlashSuccess(page);
    await page.goto("/admin/sajt/sadrzaj/o-nama");
    const expected = before.map((section, i) => (i === 1 ? { ...section, title: "Izmenjen naslov" } : section));
    expect(JSON.parse(await input.inputValue())).toEqual(expected);
  });

  test("on a phone the therapist reaches the card through Više, and one button saves all its tabs", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const { user, employee } = await seedEmployee({ service: await seedService() });
    await loginViaUI(page, { email: user.email });
    await dismissCookieConsent(page);
    await page.goto("/moj-nalog");
    const labels = page.locator(".portal-bottom-nav-label");
    expect(await labels.evaluateAll((all) => all.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.textContent))).toEqual([]);
    await page.getByRole("button", { name: "Više" }).click();
    await page.locator(".portal-bottom-nav").getByRole("link", { name: "Vizitka" }).click();

    await page.locator("#title").fill("Kozmetičar");
    await tab(page, "Šta se prikazuje").click();
    await expect(page.locator("#title")).toBeHidden();
    await page.locator('textarea[name="bio"]').fill("Kratak opis");
    await page.getByRole("button", { name: "Sačuvaj vizitku" }).click();
    await expectFlashSuccess(page);
    await expect(tab(page, "Šta se prikazuje")).toHaveAttribute("aria-selected", "true");
    const card = await EmployeeCard.findOne({ employee: employee._id });
    expect([card.title, card.bio]).toEqual(["Kozmetičar", "Kratak opis"]);
    await tab(page, "Link i QR kod").click();
    await expect(page.getByRole("button", { name: "Sačuvaj vizitku" })).toBeHidden();
    await expect(page.getByRole("link", { name: "PNG" })).toBeVisible();
  });

  test("the category form offers only parents of the chosen domain, and the order address can be corrected", async ({ page }) => {
    const stamp = Date.now();
    const email = `e2e-parents-${stamp}@example.com`;
    await Category.create([
      { name: `Usluzna ${stamp}`, slug: `usluzna-${stamp}`, domain: "service", shortDescription: "Opis" },
      { name: `Prodajna ${stamp}`, slug: `prodajna-${stamp}`, domain: "product", shortDescription: "Opis" },
    ]);
    await registerAndLoginViaUI(page, { email, firstName: "Admin", lastName: "Nalog" });
    await promoteToAdmin(page, email);

    await page.goto("/admin/kategorije/dodavanje");
    const parent = page.locator("#parent");
    await page.locator("#domain").selectOption("service");
    await expect(parent.locator("option", { hasText: `Usluzna ${stamp}` })).toHaveCount(1);
    await expect(parent.locator("option", { hasText: `Prodajna ${stamp}` })).toHaveCount(0);
    await parent.selectOption({ label: `Usluzna ${stamp}` });
    await page.locator("#domain").selectOption("product");
    await expect(parent).toHaveValue("");
    await expect(parent.locator("option", { hasText: `Usluzna ${stamp}` })).toHaveCount(0);
    await expect(parent.locator("option", { hasText: `Prodajna ${stamp}` })).toHaveCount(1);

    const order = await seedOrder({ customer: await seedCustomer(), status: "pending", subtotal: 3000 });
    await page.goto(`/admin/porudzbine/detalji/${order._id}`);
    await page.locator("#contact-phone").fill("065 999 8887");
    await page.locator("#contact-city").fill("Nis");
    await page.getByRole("button", { name: "Sačuvaj kontakt" }).click();
    await expectFlashSuccess(page);
    await expect(page.locator("#contact-city")).toHaveValue("Nis");
    await expect(page.locator("#contact-phone")).toHaveValue("0659998887");
  });
});
