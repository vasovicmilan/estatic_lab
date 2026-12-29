import { test, expect } from "@playwright/test";
import { connectDb, disconnectDb } from "./helpers/db.js";
import { registerAndLoginViaUI, promoteToAdmin, seedService, expectFlashSuccess } from "./helpers/e2e-helpers.js";
import Voucher from "../../src/models/voucher.model.js";

test.describe("Issuing a voucher", () => {
  test.beforeAll(async () => {
    await connectDb();
  });
  test.afterAll(async () => {
    await disconnectDb();
  });

  test("admin issues a single-use voucher for one service, paid by bank transfer", async ({ page }) => {
    const email = `e2e-voucher-${Date.now()}@example.com`;
    const recipient = `gost-${Date.now()}@example.com`;
    await registerAndLoginViaUI(page, { email, firstName: "Admin", lastName: "Nalog" });
    await promoteToAdmin(page, email);
    const service = await seedService();

    await page.goto("/admin/vauceri/novi");
    await page.locator("#recipientEmail").fill(recipient);
    const services = page.locator('[data-multiselect-name="services"]');
    await services.locator("[data-multiselect-source]").selectOption(String(service._id));
    await services.locator("[data-multiselect-add]").click();
    await page.locator("#amountPaid").fill("2000");
    await page.locator("#paymentNote").fill("prenos na račun");
    await page.getByRole("button", { name: "Napravi i pošalji vaučer" }).click();
    await expectFlashSuccess(page);

    const voucher = await Voucher.findOne({ recipientEmail: recipient }).populate("coupon").lean();
    expect(voucher.services.map(String)).toEqual([String(service._id)]);
    expect(voucher.amountPaid).toBe(2000);
    expect(voucher.coupon.maxUses).toBe(1);
  });
});
