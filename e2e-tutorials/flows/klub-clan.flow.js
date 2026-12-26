import { expect } from "../scripts/tutorial.fixture.js";
import { loginViaNavSlowly, openAccountMenuItem, clickVisibly, scrollToSmoothly, focusIfPresent } from "../scripts/slow-actions.js";
import { seedClub, confirmInModal, MEMBER_EMAIL, EVENT_SLUG } from "./klub.seed.js";

/**
 * Shared flow of "klub-clan" / "-mobilni": a member looks at the card (visits left, payments, visits),
 * signs up for a breakfast with one click and cancels the sign-up again.
 */
export async function run({ page, tut, mobile }) {
  await seedClub();
  const heading = (name) => page.locator("main h2", { hasText: name }).first();

  await tut.step("otvaranje-pocetne", async () => {
    await page.goto("/");
    await expect(page.locator("main")).toBeVisible();
  });
  await loginViaNavSlowly(page, tut, { mobile, email: MEMBER_EMAIL });
  await openAccountMenuItem(page, tut, { mobile, href: "/nalog/klub", stepIdPrefix: "clan-klub" });
  await expect(page).toHaveURL(/\/nalog\/klub$/);

  await tut.step("clan-kartica", async () => {
    await focusIfPresent(page.locator("main .card", { hasText: "preostalih dolazaka" }));
  });
  await tut.step("clan-clanarina", async () => {
    await focusIfPresent(page.locator("main .card", { hasText: "Mesečna članarina" }).first());
  });
  await tut.step("clan-uplate", async () => {
    await focusIfPresent(heading("Uplate"));
  });
  await tut.step("clan-dolasci", async () => {
    await focusIfPresent(heading("Dolasci"));
  });

  await tut.step("clan-termini-link", async () => {
    const link = page.getByRole("link", { name: "Pogledaj sledeće termine" });
    await scrollToSmoothly(link);
    await link.click({ timeout: 10_000 });
    await page.waitForLoadState("networkidle");
  });
  await tut.step("clan-bira-termin", async () => {
    // the newest free breakfast in the list; its button opens the event page
    const link = page.locator(`main ul.list-group a[href="/klub-zdrav-dorucak/dogadjaji/${EVENT_SLUG}"]`).first();
    await scrollToSmoothly(link);
    await link.click({ timeout: 10_000 });
    await page.waitForLoadState("networkidle");
  });
  await tut.step("clan-prijava", async () => {
    await clickVisibly(page.locator("main").getByRole("button", { name: "Prijavi se" }).first(), { mobile });
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("Prijavljeni ste").first()).toBeVisible();
  });

  await openAccountMenuItem(page, tut, { mobile, href: "/nalog/klub", stepIdPrefix: "clan-povratak" });
  await tut.step("clan-moje-prijave", async () => {
    await focusIfPresent(heading("Moje prijave"));
  });
  await tut.step("clan-otkazi", async () => {
    await clickVisibly(page.locator("main li").getByRole("button", { name: "Otkaži" }).first(), { mobile });
    await expect(page.locator("#confirmActionModal")).toBeVisible();
  });
  await tut.step("clan-otkazi-potvrda", async () => {
    await confirmInModal(page);
    await expect(page.getByText("Nemate prijavljenih termina")).toBeVisible();
  });
}
