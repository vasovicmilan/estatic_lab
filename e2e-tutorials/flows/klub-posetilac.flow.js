import ClubRegistration from "../../src/models/club-registration.model.js";
import { expect, typeSlowly } from "../scripts/tutorial.fixture.js";
import { clickMainNavLink, clickVisibly, scrollToSmoothly, focusIfPresent } from "../scripts/slow-actions.js";
import { seedClub, EVENT_SLUG } from "./klub.seed.js";

/**
 * Shared flow of "klub-posetilac" / "-mobilni": a guest finds the breakfast club from the menu, reads the
 * page, signs up for a breakfast without an account and then cancels through the link from the e-mail.
 */
export async function run({ page, tut, mobile }) {
  await seedClub();
  const guest = { firstName: "Ana", lastName: "Jovanović", email: `ana.gost.${Date.now()}@example.com`, phone: "0641234567" };
  const section = (name) => page.locator("main h2", { hasText: name }).first();

  await tut.step("otvaranje-pocetne", async () => {
    await page.goto("/");
    await expect(page.locator("main")).toBeVisible();
  });
  await clickMainNavLink(page, tut, { mobile, href: "/klub-zdrav-dorucak", id: "nav-klub" });
  await expect(page).toHaveURL(/\/klub-zdrav-dorucak$/);

  await tut.step("klub-uvod", async () => {
    await focusIfPresent(page.locator("main h1"));
  });
  await tut.step("klub-koraci", async () => {
    await focusIfPresent(page.locator("main .section-eyebrow", { hasText: "1. korak" }));
  });
  await tut.step("klub-termini", async () => {
    await focusIfPresent(page.locator("main ul.list-group").first());
  });
  await tut.step("klub-dogadjaji", async () => {
    await focusIfPresent(page.locator("main .card-img-top").first());
  });
  await tut.step("klub-pitanja", async () => {
    await focusIfPresent(section(/pitanja/i));
  });
  await tut.step("klub-objave", async () => {
    await focusIfPresent(page.getByRole("link", { name: /Sve objave/ }));
  });

  await tut.step("klub-otvara-dogadjaj", async () => {
    const link = page.locator(`main .card a.stretched-link[href="/klub-zdrav-dorucak/dogadjaji/${EVENT_SLUG}"]`);
    await scrollToSmoothly(link);
    await link.click({ timeout: 10_000 });
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveURL(new RegExp(`/dogadjaji/${EVENT_SLUG}$`));
  });

  const term = page.locator("main details").first();
  await tut.step("klub-bira-termin", async () => {
    const summary = term.locator("summary");
    await scrollToSmoothly(summary);
    await summary.click({ timeout: 10_000 });
    await expect(term.locator('input[name="firstName"]')).toBeVisible();
  });
  await tut.step("klub-prijava-podaci", async () => {
    await typeSlowly(term.locator('input[name="firstName"]'), guest.firstName);
    await typeSlowly(term.locator('input[name="lastName"]'), guest.lastName);
    await typeSlowly(term.locator('input[name="email"]'), guest.email);
    await typeSlowly(term.locator('input[name="phone"]'), guest.phone);
    await term.locator('input[name="consent"]').check();
  });
  await tut.step("klub-prijava-salje", async () => {
    await clickVisibly(term.getByRole("button", { name: "Pošalji prijavu" }), { mobile });
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("Poslali smo potvrdu")).toBeVisible();
  });

  // the confirmation e-mail carries this link; a tutorial has no mailbox, so it is opened directly
  const registration = await ClubRegistration.findOne({ email: guest.email }).lean();
  await tut.step("klub-link-iz-mejla", async () => {
    await page.goto(`/klub-zdrav-dorucak/odjava/${registration.cancelToken}`);
    await expect(page.locator("main h1")).toBeVisible();
  });
  await tut.step("klub-otkazivanje", async () => {
    await clickVisibly(page.locator("main").getByRole("button", { name: "Otkaži prijavu" }), { mobile });
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("Prijava je otkazana")).toBeVisible();
  });

  await tut.step("klub-javite-se", async () => {
    const link = page.locator('main a[href*="tema=Klub"]').first();
    await scrollToSmoothly(link);
    await link.click({ timeout: 10_000 });
    await page.waitForLoadState("networkidle");
    await expect(page).toHaveURL(/\/kontakt\?tema=Klub/);
  });
  await tut.step("klub-kontakt-forma", async () => {
    await focusIfPresent(page.locator("main form").first());
  });
}
