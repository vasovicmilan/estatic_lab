import "../setup/enable-club.js";
import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { createTestApp, closeTestApp, clearTestDatabase } from "../setup/test-app.js";
import { seedWorld, createProduct, createService, createPackage, createEmployee, createPartner } from "../../helpers/world.js";
import { signIn } from "../../helpers/actors.js";

const model = (name) => mongoose.model(name);

describe("deleting, payouts and opening hours (HTTP)", () => {
  let app;
  let admin;
  let world;

  before(async () => {
    app = await createTestApp();
  });
  after(closeTestApp);
  beforeEach(async () => {
    await clearTestDatabase();
    admin = await signIn(app, "admin");
    world = await seedWorld({ admin: admin.user });
  });

  it("deletes what nothing depends on, and leaves no dangling link", async () => {
    const product = await createProduct({ name: "Slobodan" });
    const service = await createService({ name: "Slobodna" });
    await model("Product").updateOne({ _id: world.product._id }, { relatedProducts: [product._id] });
    const wrong = [];
    for (const [name, doc, url] of [
      ["Product", product, "/admin/proizvodi"], ["Service", service, "/admin/usluge"], ["Package", await createPackage(world.service), "/admin/paketi"], ["Employee", await createEmployee(), "/admin/zaposleni"],
      ["Partner", await createPartner(), "/admin/partneri"], ["Expert", world.expert, "/admin/eksperti"], ["Category", world.productCategory, "/admin/kategorije"], ["Tag", world.tag, "/admin/tagovi"],
      ["Resource", world.resource, "/admin/resursi"], ["Post", world.post, "/admin/blog"], ["Testimonial", world.testimonial, "/admin/testimoniali"], ["Campaign", world.campaign, "/admin/newsletter/kampanje"],
      ["BusinessPartner", world.businessPartner, "/admin/saradnici"], ["Material", world.material, "/admin/materijali"], ["Lead", world.lead, "/admin/tocak"],
    ]) {
      const res = await admin.delete(`${url}/${doc._id}`);
      if (res.status !== 302 || (await model(name).findById(doc._id))) wrong.push(`${name} -> ${res.status}`);
      if ((await admin.delete(`${url}/${doc._id}`)).status >= 500) wrong.push(`${name}: drugo brisanje`);
    }
    assert.deepEqual(wrong, []);
    const page = await admin.agent.get(`/prodavnica/${world.product.slug}`);
    assert.equal(page.status, 200);
    assert.doesNotMatch(page.text, /Slobodan/);
  });

  it("does not delete what live appointments, orders or payouts still need", async () => {
    const wrong = [];
    for (const [name, doc, url] of [["Service", world.service, "/admin/usluge"], ["Product", world.product, "/admin/proizvodi"], ["Package", world.pkg, "/admin/paketi"], ["Employee", world.employee, "/admin/zaposleni"], ["Partner", world.partner, "/admin/partneri"], ["User", world.customer, "/admin/korisnici"]]) {
      await admin.delete(`${url}/${doc._id}`);
      if (!(await model(name).findById(doc._id))) wrong.push(name);
    }
    assert.deepEqual(wrong, []);
  });

  describe("payouts through the API", () => {
    const step = async (action, body = {}) => (await admin.api()).put(`/admin/payout-requests/${world.payoutRequest._id}/${action}`, body);
    const status = async () => (await model("PayoutRequest").findById(world.payoutRequest._id).lean()).status;

    it("approve, then pay - once", async () => {
      assert.equal((await step("approve")).status, 200);
      assert.equal(await status(), "approved");
      const paid = await Promise.all([step("pay"), step("pay")]);
      assert.deepEqual(paid.map((r) => r.status).sort(), [200, 409], JSON.stringify(paid.map((r) => r.body)));
      assert.equal(await status(), "paid");
      assert.equal((await step("reject", { adminNote: "kasno" })).status, 409);
      assert.equal(await status(), "paid");
    });

    it("a rejected request stays rejected", async () => {
      assert.equal((await step("reject", { adminNote: "Nema računa" })).status, 200);
      assert.equal((await step("pay")).status, 409);
      assert.equal(await status(), "rejected");
    });
  });

  it("opening hours and closed days set through the API are what the calendar uses", async () => {
    const api = await admin.api();
    const days = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
    const hours = days.map((day) => ({ day, isOpen: day !== "sunday", from: "09:00", to: "17:00" }));
    assert.equal((await api.put("/admin/site-settings/radno-vreme", { workingHours: hours })).status, 200);
    assert.equal((await api.put("/admin/site-settings/radno-vreme", { workingHours: hours.slice(1) })).status, 400);
    assert.equal((await api.put("/admin/site-settings/neradni-dani", { closedDates: [{ date: "2027-05-01", reason: "Praznik", recurringYearly: true }] })).status, 200);
    const { isDateClosed, getWorkingHours, loadRuntimeSettings } = await import("../../../src/config/runtime-settings.cache.js");
    assert.equal(getWorkingHours().length, 7);
    assert.equal(isDateClosed(new Date("2028-05-01T10:00:00Z")), true);
    assert.equal(isDateClosed(new Date("2027-05-02T10:00:00Z")), false);
    await clearTestDatabase();
    await loadRuntimeSettings();
  });
});
