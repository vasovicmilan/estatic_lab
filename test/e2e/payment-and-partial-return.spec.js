import { test, expect } from "@playwright/test";
import { connectDb, disconnectDb } from "./helpers/db.js";
import { registerAndLoginViaUI, promoteToAdmin, seedCustomer, seedOrder, confirmActionModal, expectFlashSuccess } from "./helpers/e2e-helpers.js";
import Order from "../../src/models/order.model.js";

/** Part of the money, one piece back, the rest on completion - through the real forms - and the report shows it. */
test.describe("Payments and a partial return on an order", () => {
  test.beforeAll(async () => {
    await connectDb();
  });
  test.afterAll(async () => {
    await disconnectDb();
  });

  test("admin records a payment, takes one piece back and collects the rest when completing", async ({ page }) => {
    const customer = await seedCustomer();
    const order = await seedOrder({ customer, status: "delivered", subtotal: 3000 });
    const [item] = order.items;
    await Order.updateOne({ _id: order._id }, { $set: { items: [{ ...item.toObject(), price: 1000, quantity: 3 }] } });

    const email = `e2e-payment-admin-${Date.now()}@example.com`;
    await registerAndLoginViaUI(page, { email, firstName: "Admin", lastName: "Nalog" });
    await promoteToAdmin(page, email);
    await page.goto(`/admin/porudzbine/detalji/${order._id}`);

    await page.getByRole("tab", { name: "Uplate i vraćanje" }).click();
    await page.locator("#payment-amount").fill("1000");
    await page.locator("#payment-method").selectOption({ label: "Na račun" });
    await page.getByRole("button", { name: "Evidentiraj uplatu" }).click();
    await expectFlashSuccess(page);

    await page.locator("#return-0").fill("1");
    await page.getByRole("button", { name: "Evidentiraj vraćanje" }).click();
    await confirmActionModal(page);
    await expectFlashSuccess(page);
    await page.getByRole("tab", { name: "Pregled" }).click();
    await expect(page.getByText("vraćeno: 1 kom.")).toBeVisible();

    await page.getByRole("button", { name: "Označi kao završeno" }).click();
    await confirmActionModal(page);
    await expectFlashSuccess(page);
    const saved = await Order.findById(order._id).lean();
    expect([saved.status, saved.returnedAmount, saved.paidAmount]).toEqual(["completed", 1000, 2000]);

    await page.goto("/admin/poslovni-izvestaji");
    await expect(page.getByText("Naplaćeno").first()).toBeVisible();
    await page.goto("/admin");
  });
});
