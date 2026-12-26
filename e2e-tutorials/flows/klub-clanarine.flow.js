import ClubPlan from "../../src/models/club-plan.model.js";
import { expect, typeSlowly } from "../scripts/tutorial.fixture.js";
import {
  seedAdminUser, adminSignInViaNav, navigateAdminViaMenu, clickAdminCreateButton, selectOptionVisibly, clickVisibly, scrollToSmoothly, focusIfPresent,
} from "../scripts/slow-actions.js";
import { seedClub, ensureUser, confirmInModal } from "./klub.seed.js";

const NEW_PLAN = "Paket 5 doručaka";

/**
 * Shared flow of "klub-clanarine" / "-mobilni": the owner makes a membership plan, opens a card, records
 * the payment and a visit, and takes a wrong visit back.
 */
export async function run({ page, tut, mobile }) {
  const { trainer } = await seedClub();
  const adminEmail = `tutorial-klub-admin-${Date.now()}@example.com`;
  await seedAdminUser({ email: adminEmail, firstName: "Admin", lastName: "Nalog" });
  const guest = await ensureUser({ email: "nikola.markovic@example.com", firstName: "Nikola", lastName: "Marković" });

  const click = async (locator) => {
    await clickVisibly(locator, { mobile });
    await page.waitForLoadState("networkidle");
  };
  const save = () => click(page.locator("main [data-submit-btn]"));
  const choose = async (selector, text) => {
    const value = await page.locator(`${selector} option`, { hasText: text }).first().getAttribute("value");
    await selectOptionVisibly(page.locator(selector), value);
  };

  await adminSignInViaNav(page, tut, undefined, { mobile, email: adminEmail });
  await navigateAdminViaMenu(page, tut, undefined, { groupLabel: "Klub", itemLabel: "Planovi", stepIdPrefix: "admin-planovi", mobile });
  await tut.step("plan-lista", async () => {
    await expect(page).toHaveURL(/\/admin\/klub\/planovi$/);
    await focusIfPresent(page.locator("main table").first());
  });
  await clickAdminCreateButton(page, tut, undefined, { createLabel: "Novi plan", stepIdPrefix: "plan-novi" });
  await tut.step("plan-forma", async () => {
    await typeSlowly(page.locator("#name"), NEW_PLAN);
    await typeSlowly(page.locator("#price"), "3500");
    // the field comes pre-filled, so it is replaced, not typed into
    await page.locator("#visits").fill("5");
    await typeSlowly(page.locator("#validDays"), "30");
    await page.locator("#isActive").check();
    await typeSlowly(page.locator("#description"), "Pet doručaka u mesec dana.");
  });
  await tut.step("plan-cuva", async () => {
    await save();
    await expect(page).toHaveURL(/\/admin\/klub\/planovi$/);
    expect((await ClubPlan.findOne({ name: NEW_PLAN })).visits).toBe(5);
  });

  await navigateAdminViaMenu(page, tut, undefined, { groupLabel: "Klub", itemLabel: "Kartice", stepIdPrefix: "admin-kartice", mobile });
  await tut.step("kartice-lista", async () => {
    await expect(page).toHaveURL(/\/admin\/klub$/);
    await focusIfPresent(page.locator("main table").first());
  });
  await clickAdminCreateButton(page, tut, undefined, { createLabel: "Nova kartica", stepIdPrefix: "kartica-nova" });
  await tut.step("kartica-korisnik", async () => {
    await choose("#userId", "nikola.markovic@example.com");
  });
  await tut.step("kartica-doveo", async () => {
    await selectOptionVisibly(page.locator("#referredById"), String(trainer._id));
  });
  await tut.step("kartica-uplata", async () => {
    await choose("#planId", NEW_PLAN);
    await focusIfPresent(page.locator("#amountPaid"));
    await focusIfPresent(page.locator("#method"));
  });
  await tut.step("kartica-cuva", async () => {
    await save();
    await expect(page).toHaveURL(/\/admin\/klub\/kartice\/[a-f0-9]{24}$/);
  });
  await tut.step("kartica-detalji", async () => {
    await focusIfPresent(page.locator("main table").first());
  });
  await tut.step("kartica-nova-uplata", async () => {
    await focusIfPresent(page.locator("#club-plan"));
  });
  await tut.step("kartica-dolazak", async () => {
    await clickVisibly(page.getByRole("button", { name: "Evidentiraj dolazak" }), { mobile });
    await expect(page.locator("#confirmActionModal")).toBeVisible();
  });
  await tut.step("kartica-dolazak-potvrda", async () => {
    await confirmInModal(page);
    await expect(page.getByText("Dolazak je evidentiran")).toBeVisible();
  });
  const visit = page.locator("main li.list-group-item", { has: page.getByRole("button", { name: "Poništi" }) }).first();
  await tut.step("kartica-dolasci", async () => {
    await focusIfPresent(visit);
  });
  await tut.step("kartica-ponisti-dolazak", async () => {
    await clickVisibly(visit.getByRole("button", { name: "Poništi" }), { mobile });
    await confirmInModal(page);
    await expect(page.getByText("vraćen na karticu")).toBeVisible();
  });
  await tut.step("kartica-status", async () => {
    await scrollToSmoothly(page.getByRole("button", { name: "Pauziraj karticu" }));
    await focusIfPresent(page.getByRole("button", { name: "Pauziraj karticu" }));
  });
}
