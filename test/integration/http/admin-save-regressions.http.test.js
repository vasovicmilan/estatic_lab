import "../setup/enable-club.js";
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import sharp from "sharp";
import { createTestApp, closeTestApp } from "../setup/test-app.js";
import { seedWorld, createCustomer, createOrder } from "../../helpers/world.js";
import { signIn } from "../../helpers/actors.js";
import { readForms, submitForm } from "../../helpers/form.js";
import emailProvider from "../../../src/integrations/email/email.provider.js";

// Things an admin did in the panel that reported success and lost the input, or locked the admin out.
const model = (name) => mongoose.model(name);

describe("admin panel saves what the admin entered (HTTP)", () => {
  let app;
  let admin;
  let world;
  let picture;

  before(async () => {
    app = await createTestApp();
    admin = await signIn(app, "admin");
    world = await seedWorld({ admin: admin.user, club: true });
    picture = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#a5794f" } }).png().toBuffer();
  });
  after(closeTestApp);

  const load = (name, id) => model(name).findById(id).lean();
  async function openForm(url, match = "/admin") {
    const page = await admin.agent.get(url).redirects(0);
    assert.equal(page.status, 200, `${url} -> ${page.status}`);
    const form = readForms(page.text).find((f) => f.method === "POST" && f.action.includes(match));
    assert.ok(form, `nema forme ${match} na ${url}`);
    return form;
  }
  const put = async (url, body = {}) => {
    const form = await openForm("/admin/resursi/dodavanje");
    const token = form.fields.find(([name]) => name === "CSRFToken")[1];
    const res = await admin.agent.put(url).type("form").send({ CSRFToken: token, ...body }).redirects(0);
    return (await admin.agent.get(res.headers.location)).text;
  };

  describe("wheel prizes", () => {
    const prize = (over = {}) =>
      model("WheelPrize").create({ wheel: world.wheel._id, key: `n-${new mongoose.Types.ObjectId()}`, label: "Stara", shortLabel: "Stara", weight: 5, discountType: "fixed", discountValue: 500, isActive: true, ...over });

    it("the full edit form saves every field and leaves the prize switched on", async () => {
      const target = await prize();
      await prize();
      const res = await submitForm(admin.agent, await openForm(`/admin/tocak/nagrade/${target._id}/izmena`), {
        label: "Nova nagrada", shortLabel: "Nova", discountType: "percentage", discountValue: 15, serviceSlugs: world.service.slug, color: "#112233",
      });
      assert.equal(res.status, 302);
      const saved = await load("WheelPrize", target._id);
      assert.deepEqual(
        [saved.label, saved.shortLabel, saved.discountType, saved.discountValue, saved.color, saved.isActive, saved.serviceSlugs],
        ["Nova nagrada", "Nova", "percentage", 15, "#112233", true, [world.service.slug]]
      );
    });

    it("the quick edit cannot limit the stock of the fallback prize", async () => {
      const text = await put(`/admin/tocak/nagrade/${world.prize._id}?tocak=${world.wheel.slug}`, { weight: 3, stock: 2, validDays: 30, isActive: "true" });
      assert.match(text, /Rezervna nagrada/);
      assert.equal((await load("WheelPrize", world.prize._id)).stock, null);
    });
  });

  it("a new service can be marked as highlighted in the first step", async () => {
    const form = await openForm("/admin/usluge/dodavanje");
    const res = await submitForm(admin.agent, form, { name: "Istaknuta usluga", imageDesc: "Slika", highlight: ["0", "1"] }).attach("serviceImage", picture, "slika.png");
    assert.equal(res.status, 302);
    assert.equal((await model("Service").findOne({ name: "Istaknuta usluga" }).lean()).highlight, true);
  });

  describe("admin accounts", () => {
    const own = () => `/admin/korisnici/${admin.user._id}`;

    it("an admin cannot suspend, demote, anonymize or delete their own account", async () => {
      const userRole = await model("Role").findOne({ name: "user" });
      const before = await load("User", admin.user._id);
      for (const [url, body] of [[`${own()}/status`, { status: "suspended" }], [`${own()}/status`, { status: "inactive" }], [`${own()}/rola`, { role: String(userRole._id) }], [`${own()}/anonimizuj`, {}]]) {
        assert.match(await put(url, body), /sopstven/i, url);
      }
      const form = await openForm("/admin/resursi/dodavanje");
      await admin.agent.delete(own()).type("form").send({ CSRFToken: form.fields.find(([name]) => name === "CSRFToken")[1] });
      const after = await load("User", admin.user._id);
      assert.ok(after, "nalog je obrisan");
      assert.deepEqual([after.status, String(after.role), after.email], [before.status, String(before.role), before.email]);
    });

    it("does not offer those actions on the admin's own page", async () => {
      const page = (await admin.agent.get(`/admin/korisnici/detalji/${admin.user._id}`)).text;
      assert.doesNotMatch(page, /Promeni rolu|Promeni status|Anonimizuj lične podatke/);
      const other = (await admin.agent.get(`/admin/korisnici/detalji/${world.customer._id}`)).text;
      assert.match(other, /Promeni rolu/);
      assert.match(other, /Anonimizuj lične podatke/);
    });

    it("an anonymized account cannot be brought back", async () => {
      const target = await createCustomer();
      await put(`/admin/korisnici/${target._id}/anonimizuj`);
      assert.match(await put(`/admin/korisnici/${target._id}/status`, { status: "active" }), /anonimizovan/i);
      await put(`/admin/korisnici/${target._id}/verifikuj`);
      assert.equal((await load("User", target._id)).status, "deleted");
      assert.doesNotMatch((await admin.agent.get(`/admin/korisnici/detalji/${target._id}`)).text, /Promeni status/);
    });
  });

  describe("manual entry keeps the form when the contact is wrong", () => {
    const orderFields = () => ({
      "items[0][productId]": world.product._id, "items[0][variantId]": world.product.variations[0]._id, "items[0][quantity]": 1, firstName: "Goca", email: "goca@example.com", phone: "0641234567",
      "address[city]": "Beograd", "address[postalCode]": "11000", "address[street]": "Glavna", "address[number]": "5",
    });
    for (const [label, change, message] of [["one letter name", { firstName: "G" }, /Ime mora imati/], ["letters as a phone", { phone: "abcdefgh" }, /telefon/i]]) {
      it(`order: ${label}`, async () => {
        const res = await submitForm(admin.agent, await openForm("/admin/porudzbine/rucno-kreiranje"), { ...orderFields(), ...change });
        assert.equal(res.status, 400);
        assert.match(res.text, message);
        assert.match(res.text, /goca@example\.com/);
      });
      it(`appointment: ${label}`, async () => {
        const res = await submitForm(admin.agent, await openForm("/admin/termini/rucno-kreiranje"), {
          serviceId: world.service._id, servicePackageId: world.service.packages[0]._id, startTime: "2027-03-03T12:00", firstName: "Goca", email: "goca@example.com", phone: "0641234567", ...change,
        });
        assert.equal(res.status, 400);
        assert.match(res.text, message);
        assert.match(res.text, /goca@example\.com/);
      });
    }
  });

  describe("the image description can be changed without a new image", () => {
    const image = { img: "/images/x/stara.webp", imgDesc: "Stari opis" };
    for (const [label, name, key, field, input, url] of [
      ["category", "Category", "serviceCategory", "featureImage", "categoryImageDesc", (id) => `/admin/kategorije/izmena/${id}`],
      ["expert", "Expert", "expert", "image", "imageDesc", (id) => `/admin/eksperti/izmena/${id}`],
      ["post", "Post", "post", "coverImage", "coverImageDesc", (id) => `/admin/blog/izmena/${id}`],
      ["product", "Product", "product", "image", "imageDesc", (id) => `/admin/proizvodi/izmena/${id}`],
      ["service", "Service", "service", "image", "imageDesc", (id) => `/admin/usluge/izmena/${id}`],
      ["package", "Package", "pkg", "image", "imageDesc", (id) => `/admin/paketi/izmena/${id}`],
      ["business partner", "BusinessPartner", "businessPartner", "coverImage", "coverImageDesc", (id) => `/admin/saradnici/izmena/${id}`],
      ["club event", "ClubEvent", "event", "coverImage", "coverImageDesc", (id) => `/admin/klub/dogadjaji/izmena/${id}`],
    ]) {
      it(label, async () => {
        const id = world[key]._id;
        await model(name).updateOne({ _id: id }, { [field]: image });
        const res = await submitForm(admin.agent, await openForm(url(id)), { [input]: "Novi opis" });
        assert.equal(res.status, 302);
        const saved = (await load(name, id))[field];
        assert.deepEqual([saved.img, saved.imgDesc], [image.img, "Novi opis"]);
      });
    }
  });

  describe("category parent", () => {
    it("offers parents of every domain, each marked with its domain", async () => {
      const page = (await admin.agent.get("/admin/kategorije/dodavanje")).text;
      assert.match(page, new RegExp(`value="${world.productCategory._id}"[^>]*data-group="product"`));
      assert.match(page, new RegExp(`value="${world.serviceCategory._id}"[^>]*data-group="service"`));
    });

    it("saves a product subcategory and refuses a parent from another domain", async () => {
      const form = await openForm("/admin/kategorije/dodavanje");
      assert.equal((await submitForm(admin.agent, form, { name: "Serumi", domain: "product", parent: world.productCategory._id })).status, 302);
      assert.equal(String((await model("Category").findOne({ name: "Serumi" }).lean()).parent), String(world.productCategory._id));
      const wrong = await submitForm(admin.agent, form, { name: "Pogresna", domain: "product", parent: world.serviceCategory._id });
      assert.equal(wrong.status, 400);
      assert.match(wrong.text, /istog domena/);
      assert.equal(await model("Category").countDocuments({ name: "Pogresna" }), 0);
    });
  });

  describe("order contact", () => {
    it("the phone and address can be changed on the order page before it ships", async () => {
      const url = `/admin/porudzbine/detalji/${world.order._id}`;
      const form = await openForm(url, "/kontakt");
      assert.ok(form.fields.some(([name, value]) => name === "address[city]" && value), "forma nije popunjena");
      const res = await submitForm(admin.agent, form, { phone: "0659998887", "address[city]": "Nis", "address[postalCode]": "18000", "address[street]": "Nova", "address[number]": "7" });
      assert.equal(res.status, 302);
      const page = (await admin.agent.get(url)).text;
      for (const text of ["0659998887", "Nis", "18000", "Nova 7"]) assert.ok(page.includes(text), text);
    });

    it("refuses a phone without digits", async () => {
      const text = await put(`/admin/porudzbine/${world.order._id}/kontakt`, { phone: "abcdefgh" });
      assert.match(text, /Neispravan broj telefona/);
    });

    it("is not offered once the order has shipped", async () => {
      const shipped = await createOrder(world.customer, world.product, { status: "shipped" });
      const page = (await admin.agent.get(`/admin/porudzbine/detalji/${shipped._id}`)).text;
      assert.doesNotMatch(page, new RegExp(`${shipped._id}/kontakt`));
    });
  });

  it("a campaign that reached nobody is marked as failed and can be sent again", async (t) => {
    let working = false;
    t.mock.method(emailProvider, "sendEmail", async () => {
      if (!working) throw new Error("provajder ne radi");
      return { messageId: "1" };
    });
    const url = `/admin/newsletter/kampanje/${world.campaign._id}/posalji`;
    assert.match(await put(url), /Nijedan mejl nije poslat/);
    assert.equal((await load("Campaign", world.campaign._id)).status, "failed");
    working = true;
    assert.match(await put(url), /Kampanja je poslata/);
    const sent = await load("Campaign", world.campaign._id);
    assert.deepEqual([sent.status, sent.sentCount > 0, sent.failedCount], ["sent", true, 0]);
  });
});
