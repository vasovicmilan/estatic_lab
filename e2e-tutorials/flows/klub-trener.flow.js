import User from "../../src/models/user.model.js";
import { expect, typeSlowly } from "../scripts/tutorial.fixture.js";
import {
  loginViaNavSlowly, openAccountMenuItem, clickPortalTab, clickVisibly, selectOptionVisibly, scrollToSmoothly, focusIfPresent,
} from "../scripts/slow-actions.js";
import { seedClub, confirmInModal, slot, TRAINER_EMAIL, EVENT_NAME } from "./klub.seed.js";

/**
 * Shared flow of "klub-trener" / "-mobilni": the trainer opens a card for a new guest, renews memberships,
 * adds terms of their own and records who came.
 */
export async function run({ page, tut, mobile }) {
  await seedClub();
  // the two recordings share the database, so each opens a card for a different person
  const person = mobile
    ? { firstName: "Sara", lastName: "Kovač", email: "sara.nova@example.com", phone: "0652223344" }
    : { firstName: "Marija", lastName: "Nikolić", email: "marija.nova@example.com", phone: "0641112233" };
  await User.deleteOne({ email: person.email });
  const fullName = `${person.firstName} ${person.lastName}`;
  const click = async (locator) => {
    await clickVisibly(locator, { mobile });
    await page.waitForLoadState("networkidle");
  };

  await tut.step("otvaranje-pocetne", async () => {
    await page.goto("/");
    await expect(page.locator("main")).toBeVisible();
  });
  await loginViaNavSlowly(page, tut, { mobile, email: TRAINER_EMAIL });
  await openAccountMenuItem(page, tut, { mobile, href: "/nalog/klub", stepIdPrefix: "trener-klub" });
  await expect(page).toHaveURL(/\/nalog\/klub$/);

  await tut.step("trener-dugmad", async () => {
    await focusIfPresent(page.locator("main a.btn", { hasText: "Moji termini kluba" }));
  });
  await tut.step("trener-nova-kartica", async () => {
    await click(page.locator("main a.btn", { hasText: "Nova članska kartica" }));
    await expect(page).toHaveURL(/\/clanovi\/novi$/);
  });
  await tut.step("trener-kartica-podaci", async () => {
    await typeSlowly(page.locator("#m-email"), person.email);
    await typeSlowly(page.locator("#m-first"), person.firstName);
    await typeSlowly(page.locator("#m-last"), person.lastName);
    await typeSlowly(page.locator("#m-phone"), person.phone);
  });
  await tut.step("trener-kartica-doveo", async () => {
    await focusIfPresent(page.locator("#m-referrer"));
  });
  await tut.step("trener-kartica-clanarina", async () => {
    const value = await page.locator("#m-plan option", { hasText: "Mesečna članarina" }).first().getAttribute("value");
    await selectOptionVisibly(page.locator("#m-plan"), value);
    await focusIfPresent(page.locator("#m-method"));
  });
  await tut.step("trener-kartica-cuva", async () => {
    await click(page.getByRole("button", { name: "Napravi karticu" }));
    await expect(page).toHaveURL(/\/nalog\/klub\/clanovi$/);
  });
  const card = page.locator("main .card", { hasText: fullName }).first();
  await tut.step("trener-clanovi", async () => {
    await focusIfPresent(card);
  });
  await tut.step("trener-obnova", async () => {
    await focusIfPresent(card.getByRole("button", { name: "Nova članarina" }));
  });

  await tut.step("trener-tab-klub", async () => {
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
    await clickPortalTab(page, { mobile, label: "Moj klub" });
  });
  await tut.step("trener-termini", async () => {
    await click(page.locator("main a.btn", { hasText: "Moji termini kluba" }));
    await expect(page).toHaveURL(/\/klub\/termini$/);
  });
  await tut.step("trener-novi-termin", async () => {
    const value = await page.locator("#s-event option", { hasText: EVENT_NAME }).first().getAttribute("value");
    await selectOptionVisibly(page.locator("#s-event"), value);
    await page.locator("#s-start").fill(slot(mobile ? 5 : 4, "09:00"));
    await focusIfPresent(page.locator("#s-start"));
    await page.locator("#s-repeat").fill("3");
    await focusIfPresent(page.locator("#s-repeat"));
  });
  await tut.step("trener-termin-dodaje", async () => {
    await click(page.locator("main").getByRole("button", { name: "Dodaj" }));
    await expect(page.getByText("Dodato termina: 3")).toBeVisible();
  });
  await tut.step("trener-otvara-termin", async () => {
    await click(page.locator("main ul.list-group a", { hasText: EVENT_NAME }).first());
    await expect(page).toHaveURL(/\/klub\/termini\/[a-f0-9]{24}$/);
  });

  const row = page.locator("main li.list-group-item", { hasText: fullName });
  await tut.step("trener-dodaje-clana", async () => {
    const value = await page.locator("#a-card option", { hasText: fullName }).first().getAttribute("value");
    await selectOptionVisibly(page.locator("#a-card"), value);
    await click(page.locator("main").getByRole("button", { name: "Dodaj" }));
    await expect(row).toBeVisible();
  });
  await tut.step("trener-dosao", async () => {
    await click(row.getByRole("button", { name: "Došao", exact: true }));
    await expect(row.getByRole("button", { name: "Poništi" })).toBeVisible();
  });
  await tut.step("trener-ponisti", async () => {
    await clickVisibly(row.getByRole("button", { name: "Poništi" }), { mobile });
    await expect(page.locator("#confirmActionModal")).toBeVisible();
  });
  await tut.step("trener-ponisti-potvrda", async () => {
    await confirmInModal(page);
    await expect(row.getByRole("button", { name: "Došao", exact: true })).toBeVisible();
    await scrollToSmoothly(row);
  });
}
