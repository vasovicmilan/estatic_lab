import path from "path";
import { fileURLToPath } from "url";
import { expect, typeSlowly } from "../scripts/tutorial.fixture.js";
import {
  seedAdminUser, adminSignInViaNav, navigateAdminViaMenu, clickAdminCreateButton, selectOptionVisibly, uploadFileVisibly, clickVisibly, scrollToSmoothly, focusIfPresent,
} from "../scripts/slow-actions.js";
import { seedClub, confirmInModal, slot, MEMBER_EMAIL } from "./klub.seed.js";

const NEW_EVENT = "Prolećni šejk party";
const PICTURE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../fixtures/images/klub-sejk-party.jpg");

/**
 * Shared flow of "klub-dogadjaji" / "-mobilni": the owner makes a special event with a picture, adds a
 * term with a host, runs the sign-up list at the door and sees where the club page's texts are edited.
 */
export async function run({ page, tut, mobile }) {
  const { trainer } = await seedClub();
  const adminEmail = `tutorial-klub-admin-${Date.now()}@example.com`;
  await seedAdminUser({ email: adminEmail, firstName: "Admin", lastName: "Nalog" });

  const click = async (locator) => {
    await clickVisibly(locator, { mobile });
    await page.waitForLoadState("networkidle");
  };

  await adminSignInViaNav(page, tut, undefined, { mobile, email: adminEmail });
  await navigateAdminViaMenu(page, tut, undefined, { groupLabel: "Klub", itemLabel: "Događaji", stepIdPrefix: "admin-dogadjaji", mobile });
  await tut.step("dogadjaji-lista", async () => {
    await expect(page).toHaveURL(/\/admin\/klub\/dogadjaji$/);
    await focusIfPresent(page.locator("main table").first());
  });
  await clickAdminCreateButton(page, tut, undefined, { createLabel: "Novi događaj", stepIdPrefix: "dogadjaj-novi" });
  await tut.step("dogadjaj-osnovno", async () => {
    await typeSlowly(page.locator("#name"), NEW_EVENT);
    await selectOptionVisibly(page.locator("#type"), "poseban");
    await selectOptionVisibly(page.locator("#visibility"), "public");
  });
  await tut.step("dogadjaj-mesta-cena", async () => {
    await page.locator("#durationMinutes").fill("90");
    await page.locator("#capacity").fill("12");
    await page.locator("#price").fill("1200");
    await focusIfPresent(page.locator("#price"));
  });
  await tut.step("dogadjaj-opis-slika", async () => {
    await typeSlowly(page.locator("#shortDescription"), "Veče uz šejkove, muziku i druženje.");
    await uploadFileVisibly(page.locator("#coverImage"), PICTURE);
    await page.locator("#coverImageDesc").fill("Šejk party");
  });
  await tut.step("dogadjaj-cuva", async () => {
    await click(page.locator("main [data-submit-btn]"));
    await expect(page).toHaveURL(/\/admin\/klub\/dogadjaji\/[a-f0-9]{24}$/);
  });

  await tut.step("termin-forma", async () => {
    await page.locator("#club-starts").fill(slot(mobile ? 13 : 12, "18:00"));
    await focusIfPresent(page.locator("#club-starts"));
    await focusIfPresent(page.locator("#club-weeks"));
  });
  await tut.step("termin-domacin", async () => {
    const picker = page.locator("[data-multiselect]").first();
    await selectOptionVisibly(picker.locator("[data-multiselect-source]"), String(trainer._id));
    await click(picker.locator("[data-multiselect-add]"));
    await expect(picker.locator("[data-multiselect-chip]")).toHaveCount(1);
  });
  await tut.step("termin-dodaje", async () => {
    await click(page.getByRole("button", { name: "Dodaj termin" }));
    await expect(page.getByText("Dodato termina: 1")).toBeVisible();
    await scrollToSmoothly(page.getByRole("link", { name: "Prijave", exact: true }).first());
  });
  await tut.step("termin-otvara-prijave", async () => {
    await click(page.getByRole("link", { name: "Prijave", exact: true }).first());
    await expect(page).toHaveURL(/\/admin\/klub\/termini\/[a-f0-9]{24}$/);
  });
  await tut.step("termin-dodaje-clana", async () => {
    const value = await page.locator("#club-member option", { hasText: "Jovana" }).first().getAttribute("value");
    await selectOptionVisibly(page.locator("#club-member"), value);
    await click(page.locator('form[action$="/dodaj"]').getByRole("button", { name: "Dodaj" }));
    await expect(page.getByText(MEMBER_EMAIL)).toBeVisible();
    await scrollToSmoothly(page.locator("main li.list-group-item", { hasText: MEMBER_EMAIL }));
  });
  const row = page.locator("main li.list-group-item", { hasText: MEMBER_EMAIL });
  await tut.step("termin-placanje", async () => {
    await focusIfPresent(row.locator('input[name="amountPaid"]'));
    await focusIfPresent(row.locator('select[name="method"]'));
  });
  await tut.step("termin-dosao", async () => {
    await click(row.getByRole("button", { name: "Došao", exact: true }));
    await expect(row.getByRole("button", { name: "Poništi" })).toBeVisible();
    await scrollToSmoothly(row);
  });
  await tut.step("termin-ponisti", async () => {
    await clickVisibly(row.getByRole("button", { name: "Poništi" }), { mobile });
    await confirmInModal(page);
    await expect(row.getByRole("button", { name: "Došao", exact: true })).toBeVisible();
    await scrollToSmoothly(row);
  });
  await tut.step("termin-otkazivanje", async () => {
    await focusIfPresent(page.getByRole("button", { name: "Otkaži termin" }));
  });

  await navigateAdminViaMenu(page, tut, undefined, { groupLabel: "Klub", itemLabel: "Termini kluba", stepIdPrefix: "admin-termini", mobile });
  await tut.step("termini-lista", async () => {
    await expect(page).toHaveURL(/\/admin\/klub\/termini$/);
    await focusIfPresent(page.locator("main table").first());
  });
  await navigateAdminViaMenu(page, tut, undefined, { groupLabel: "Klub", itemLabel: "Strana kluba", stepIdPrefix: "admin-strana", mobile });
  await tut.step("strana-tekstovi", async () => {
    await expect(page).toHaveURL(/\/admin\/sajt\/sadrzaj\/klub/);
    await focusIfPresent(page.locator("main form input, main form textarea").nth(2));
  });
  await tut.step("strana-kategorije", async () => {
    await focusIfPresent(page.locator('[name="blogCategories"]'));
  });
}
