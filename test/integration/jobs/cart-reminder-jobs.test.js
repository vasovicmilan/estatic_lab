import { describe, it, before, after, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { createTestApp, closeTestApp, clearTestDatabase } from "../setup/test-app.js";
import { createCustomer, createProduct } from "../../helpers/world.js";

const HOUR = 60 * 60 * 1000;

describe("cart reminders (integration)", () => {
  let jobs;
  let config;
  let mails;
  let userRepo;

  before(async () => {
    await createTestApp();
    jobs = await import("../../../src/jobs/cart-reminder-jobs.js");
    config = await import("../../../src/config/cart-reminder.config.js");
    ({ default: userRepo } = await import("../../../src/repositories/user.repository.js"));
    const { default: emailProvider } = await import("../../../src/integrations/email/email.provider.js");
    mock.method(emailProvider, "sendEmail", async (mail) => {
      if (mail.to === "pukne@example.com") throw new Error("SMTP");
      mails.push(mail);
    });
  });
  after(async () => {
    mock.restoreAll();
    await closeTestApp();
  });
  beforeEach(async () => {
    await clearTestDatabase();
    mails = [];
  });

  const abandoned = async (hours, { product, ...overrides } = {}) => {
    const item = product || (await createProduct());
    return createCustomer({ cart: [{ product: item._id, variant: item.variations[0]._id, quantity: 2 }], cartUpdatedAt: new Date(Date.now() - hours * HOUR), ...overrides });
  };
  const reload = (user) => mongoose.model("User").findById(user._id).lean();

  it("reminds once about a cart left long enough, and leaves a fresh one alone", async () => {
    const [old] = [await abandoned(config.CART_REMINDER_STAGE1_HOURS + 1), await abandoned(config.CART_REMINDER_STAGE1_HOURS - 1)];
    await jobs.runCartReminderStage1();
    await jobs.runCartReminderStage1();
    assert.deepEqual(mails.map((m) => m.to), [old.email]);
    assert.match(mails[0].html, /Krema Za Lice/);
    assert.equal((await reload(old)).cartReminderStage, 1);
  });

  it("offers the discount only after the first reminder, and not again within the cool-down", async () => {
    const hours = config.CART_REMINDER_STAGE2_HOURS + 1;
    const due = await abandoned(hours, { cartReminderStage: 1 });
    await abandoned(hours, { cartReminderStage: 0 });
    await abandoned(hours, { cartReminderStage: 1, cartDiscountOfferedAt: new Date(Date.now() - HOUR) });
    const again = await abandoned(hours, { cartReminderStage: 1, cartDiscountOfferedAt: new Date(Date.now() - (config.CART_DISCOUNT_COOLDOWN_DAYS + 1) * 24 * HOUR) });
    await jobs.runCartReminderStage2();
    await jobs.runCartReminderStage2();
    assert.deepEqual(mails.map((m) => m.to).sort(), [due.email, again.email].sort());
    const coupon = await mongoose.model("Coupon").findOne().lean();
    assert.ok(mails[0].html.includes(coupon.code));
  });

  it("starts over when the customer touches the cart", async () => {
    const user = await abandoned(config.CART_REMINDER_STAGE1_HOURS + 1);
    await jobs.runCartReminderStage1();
    const other = await createProduct({ name: "Ulje" });
    await userRepo.addCartItem(user._id, { product: other._id, variant: other.variations[0]._id });
    assert.equal((await reload(user)).cartReminderStage, 0);
    await jobs.runCartReminderStage1();
    assert.equal(mails.length, 1);
  });

  it("says nothing about a cart whose products are gone", async () => {
    await abandoned(config.CART_REMINDER_STAGE1_HOURS + 1, { product: await createProduct({ isActive: false }) });
    await jobs.runCartReminderStage1();
    assert.equal(mails.length, 0);
  });

  it("does not write to closed or suspended accounts", async () => {
    for (const status of ["suspended", "inactive"]) await abandoned(config.CART_REMINDER_STAGE1_HOURS + 1, { status });
    await jobs.runCartReminderStage1();
    assert.deepEqual(mails.map((m) => m.to), []);
  });

  it("one failed e-mail does not stop the others, and is tried again later", async () => {
    const failing = await abandoned(config.CART_REMINDER_STAGE1_HOURS + 1, { email: "pukne@example.com" });
    const other = await abandoned(config.CART_REMINDER_STAGE1_HOURS + 1);
    await jobs.runCartReminderStage1();
    assert.deepEqual(mails.map((m) => m.to), [other.email]);
    assert.equal((await reload(failing)).cartReminderStage, 0);
  });
});
