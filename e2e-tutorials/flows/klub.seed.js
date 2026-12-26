import bcrypt from "bcryptjs";
import User from "../../src/models/user.model.js";
import Role from "../../src/models/role.model.js";
import Post from "../../src/models/post.model.js";
import Category from "../../src/models/category.model.js";
import ClubPlan from "../../src/models/club-plan.model.js";
import ClubCard from "../../src/models/club-card.model.js";
import ClubEvent from "../../src/models/club-event.model.js";
import ClubPayment from "../../src/models/club-payment.model.js";
import ClubAttendance from "../../src/models/club-attendance.model.js";
import ClubSession from "../../src/models/club-session.model.js";
import ClubRegistration from "../../src/models/club-registration.model.js";
import clubService from "../../src/services/club.service.js";
import clubEventService from "../../src/services/club-event.service.js";
import { expect } from "../scripts/tutorial.fixture.js";

/**
 * Demo data shared by the club tutorials ("klub-*"). Everything goes through the real services, so the
 * cards, visits and sign-ups on screen are consistent. All recordings of a run share one database, so
 * every call starts the club from scratch: no recording shows what an earlier one left behind.
 */
export const PASSWORD = "Lozinka1234";
export const TRAINER_EMAIL = "milica.trener@example.com";
export const MEMBER_EMAIL = "jovana.clanica@example.com";
export const NEW_MEMBER_EMAIL = "marija.nova@example.com";
export const PLAN_NAME = "Mesečna članarina";
export const EVENT_NAME = "Zdrav doručak";
export const EVENT_SLUG = "zdrav-dorucak";

const picture = (name, imgDesc) => ({ img: `/images/demo/${name}-medium.webp`, imgDesc });

/** An active account with the given role; returned as is when it already exists. */
export async function ensureUser({ email, firstName, lastName, role = "user" }) {
  const existing = await User.findOne({ email });
  if (existing) return existing;
  const found = await Role.findOne({ name: role });
  if (!found) throw new Error(`Role "${role}" not found - run tutorials with ENABLED_MODULES containing "club"`);
  return User.create({
    firstName,
    lastName,
    email,
    password: await bcrypt.hash(PASSWORD, 12),
    role: found._id,
    status: "active",
    confirmed: true,
  });
}

/** Local "YYYY-MM-DDTHH:mm", `days` from today - the value of a datetime-local field. */
export function slot(days, time) {
  const date = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${time}`;
}

async function createEvent(data, image, sessions) {
  const event = await clubEventService.createEvent({ isActive: "1", ...data }, image);
  for (const s of sessions) await clubEventService.addSessions(String(event._id), s);
  return event;
}

async function ensurePosts(authorId) {
  let category = await Category.findOne({ slug: "klub-zdrav-dorucak", domain: "post" });
  category ??= await Category.create({ name: "Klub Zdrav Doručak", slug: "klub-zdrav-dorucak", domain: "post" });
  const posts = [
    ["Doručak koji drži do ručka", "Šta staviti na tanjir da energija potraje.", "klub-dorucak"],
    ["Šta nam govori merenje", "Zašto kilaža nije jedini broj koji treba pratiti.", "klub-merenje"],
    ["Kako izgleda skin party", "Druženje uz negu kože i probanje preparata.", "klub-skin-party"],
  ];
  for (const [i, [title, excerpt, image]] of posts.entries()) {
    const slug = `demo-klub-${i + 1}`;
    if (await Post.exists({ slug })) continue;
    await Post.create({
      title,
      slug,
      excerpt,
      coverImage: picture(image, title),
      categories: [category._id],
      author: authorId,
      status: "published",
      publishedAt: new Date(Date.now() - i * 1000),
    });
  }
}

export async function seedClub() {
  await Promise.all([ClubPlan, ClubCard, ClubPayment, ClubAttendance, ClubEvent, ClubSession, ClubRegistration].map((model) => model.deleteMany({})));
  const trainer = await ensureUser({ email: TRAINER_EMAIL, firstName: "Milica", lastName: "Ilić", role: "club trainer" });
  const member = await ensureUser({ email: MEMBER_EMAIL, firstName: "Jovana", lastName: "Petrović" });
  const trainerId = String(trainer._id);

  const plan = await clubService.createPlan({
    name: PLAN_NAME,
    price: 6500,
    visits: 10,
    validDays: 30,
    isActive: "1",
    description: "10 doručaka u 30 dana, svaki sa šejkom, čajem i alojom.\nMerenje i razgovor o rezultatima.",
  });

  const hosts = [trainerId];
  const breakfast = await createEvent(
    { name: EVENT_NAME, type: "redovni", visibility: "public", durationMinutes: 60, capacity: 10, price: 0,
      shortDescription: "Zajednički doručak, merenje i razgovor o navikama.",
      description: "Dođite gladni i radoznali. Doručkujemo zajedno i razgovaramo o navikama.\n\nPrvi put možete doći kao gost." },
    picture("klub-dorucak", "Zajednički doručak"),
    [1, 2, 3].map((day) => ({ startsAt: slot(day, "09:00"), hosts }))
  );
  await createEvent(
    { name: "Skin party", type: "poseban", visibility: "public", durationMinutes: 120, capacity: 8, price: 1200,
      shortDescription: "Veče posvećeno nezi kože, uz analizu i probanje preparata.",
      description: "Radimo analizu kože i zajedno probamo preparate." },
    picture("klub-skin-party", "Skin party"),
    [{ startsAt: slot(9, "18:00"), hosts }]
  );

  const card = await clubService.issueCard({ userId: String(member._id), referredById: trainerId }, trainerId);
  await clubService.recordPayment(String(card._id), { planId: String(plan._id), method: "cash" }, trainerId);
  await clubService.recordVisit(String(card._id), trainerId, new Date(slot(-2, "09:05")));

  await ensurePosts(trainer._id);
  return { trainer, member, plan, card, breakfast };
}

/** Clicks "Potvrdi" in the site's confirmation window that every form with data-confirm opens. */
export async function confirmInModal(page) {
  const button = page.locator("#confirmActionButton");
  await expect(button).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(1200); // the viewer reads the question before it is answered
  await button.click({ timeout: 10_000 });
  await page.waitForLoadState("networkidle");
}
