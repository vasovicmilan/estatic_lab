import "../setup/enable-club.js";
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import mongoose from "mongoose";
import { createTestApp, closeTestApp } from "../setup/test-app.js";
import { seedWorld, createProduct, createService, createCustomer, inDays } from "../../helpers/world.js";
import { signIn } from "../../helpers/actors.js";
import { readForms, submitForm } from "../../helpers/form.js";
import { getCsrfToken } from "../../helpers/csrf.js";

const model = (name) => mongoose.model(name);

describe("public site with real content (HTTP)", () => {
  let app;
  let world;

  before(async () => {
    app = await createTestApp();
    world = await seedWorld({ club: true });
    await model("Product").updateOne({ _id: world.product._id }, { slug: "krema-za-lice", relatedServices: [world.service._id] });
    await model("Service").updateOne({ _id: world.service._id }, { slug: "relaks-masaza" });
    await model("Package").updateOne({ _id: world.pkg._id }, { slug: "dan-za-sebe", categories: [world.serviceCategory._id] });
    const productTag = await model("Tag").create({ name: "Prirodno", slug: "prirodno", domain: "product" });
    const postTag = await model("Tag").create({ name: "Mir", slug: "mir", domain: "post" });
    await model("Product").updateOne({ _id: world.product._id }, { tags: [productTag._id] });
    await model("Post").updateOne({ _id: world.post._id }, { tags: [postTag._id] });
    await createProduct({ name: "Skriveni Proizvod", slug: "skriveni-proizvod", isActive: false });
    await createService({ name: "Skrivena Usluga", slug: "skrivena-usluga", isActive: false });
    await model("Post").create({ title: "Nedovrsen Clanak", slug: "nedovrsen-clanak", excerpt: "Skica", coverImage: { img: "/images/posts/x.webp", imgDesc: "x" }, author: world.customer._id, status: "draft" });
    await model("Post").create({
      title: "Zakazan Clanak", slug: "zakazan-clanak", excerpt: "Uskoro", coverImage: { img: "/images/posts/x.webp", imgDesc: "x" }, author: world.customer._id, status: "scheduled", scheduledFor: inDays(3),
    });
  });
  after(closeTestApp);

  const get = (url) => request(app).get(url).redirects(0);
  const visitor = async () => {
    const agent = request.agent(app);
    const { token } = await getCsrfToken(agent, "/prijava");
    return { agent, post: (url, body) => agent.post(url).set("X-CSRF-Token", token).redirects(0).send(body), put: (url, body) => agent.put(url).set("X-CSRF-Token", token).redirects(0).send(body) };
  };
  const formOn = async (agent, url, action) => {
    const page = await agent.get(url);
    assert.equal(page.status, 200, url);
    const form = readForms(page.text).find((f) => f.action.startsWith(action));
    assert.ok(form, `nema forme ${action} na ${url}`);
    return form;
  };

  describe("pages", () => {
    const pages = [
      ["/", /Estetik Lab/], ["/o-nama", /./], ["/politika-privatnosti", /./], ["/uslovi-koriscenja", /./], ["/faq", /./], ["/kontakt", /./], ["/partnerski-program", /./],
      ["/usluge", /Relaks Masaza/], ["/usluge/kategorija/masaze", /Relaks Masaza/], ["/usluge/tag/opustanje", /Relaks Masaza/], ["/usluge/relaks-masaza", /60 minuta/],
      ["/paketi", /Dan Za Sebe/], ["/paketi/kategorija/masaze", /Dan Za Sebe/], ["/paketi/dan-za-sebe", /8000/],
      ["/prodavnica", /Krema Za Lice/], ["/prodavnica/kategorija/kreme", /Krema Za Lice/], ["/prodavnica/tag/prirodno", /Krema Za Lice/], ["/prodavnica/krema-za-lice", /50ml/],
      ["/blog", /Kako se opustiti/], ["/blog/kategorija/saveti", /Kako se opustiti/], ["/blog/tag/mir", /Kako se opustiti/], ["/blog/pretraga?q=opustiti", /Kako se opustiti/], ["/blog/kako-se-opustiti", /Tekst/],
      ["/nas-tim", /Mina/], ["/nas-tim/mina-minic", /Kozmeticar/], ["/saradnici", /Uniforme/], ["/saradnici/uniforme", /Radna odeca/],
      ["/materijali/uputstvo", /Uputstvo/], ["/vizitka/anaanic1", /Ana Anic/], ["/tocak/tocak-leto", /./], ["/uputstva", /./], ["/korpa", /./],
    ];
    for (const [url, text] of pages) {
      it(url, async () => {
        const res = await get(url);
        assert.equal(res.status, 200);
        assert.match(res.text, text);
        assert.doesNotMatch(res.text.replace(/<script[\s\S]*?<\/script>/g, ""), /\[object Object\]|>\s*undefined\s*<|\bNaN\b/);
      });
    }

    it("answers 404, not 500, for everything that does not exist", async () => {
      const wrong = [];
      for (const url of ["/usluge/nema", "/usluge/kategorija/nema", "/usluge/tag/nema", "/paketi/nema", "/paketi/kategorija/nema", "/prodavnica/nema", "/prodavnica/kategorija/nema", "/prodavnica/tag/nema", "/blog/nema",
        "/blog/kategorija/nema", "/blog/tag/nema", "/nas-tim/nema", "/saradnici/nema", "/materijali/nema", "/vizitka/nema", "/tocak/nema", "/zakazivanje/nema", "/nema-ove-strane"]) {
        const { status } = await get(url);
        if (status !== 404) wrong.push(`${url} -> ${status}`);
      }
      assert.deepEqual(wrong, []);
    });

    it("never shows what is switched off, unfinished or not yet due", async () => {
      for (const url of ["/", "/usluge", "/prodavnica", "/blog", "/blog/pretraga?q=clanak", "/sitemap.xml", "/llms.txt"]) {
        assert.doesNotMatch((await get(url)).text, /skriven|nedovrsen|zakazan-clanak|Zakazan Clanak/i, url);
      }
      for (const url of ["/usluge/skrivena-usluga", "/prodavnica/skriveni-proizvod", "/blog/nedovrsen-clanak", "/blog/zakazan-clanak", "/zakazivanje/skrivena-usluga"]) assert.equal((await get(url)).status, 404, url);
    });

    it("survives strange filters, pages and search text", async () => {
      const wrong = [];
      for (const url of ["/prodavnica", "/usluge", "/paketi", "/blog", "/blog/pretraga"]) {
        for (const query of ["page=9999", "page=-1", "page=abc", "q=%5B(*%2B", "q[$ne]=1", "sort=nema", "minPrice=abc&maxPrice=-5", `q=${"a".repeat(3000)}`]) {
          const { status } = await get(`${url}?${query}`);
          if (status >= 500) wrong.push(`${url}?${query.slice(0, 40)} -> ${status}`);
        }
      }
      assert.deepEqual(wrong, []);
    });

    it("lists every public page for search engines, and closes the private ones", async () => {
      const { text } = await get("/sitemap.xml");
      for (const url of ["/usluge/relaks-masaza", "/paketi/dan-za-sebe", "/prodavnica/krema-za-lice", "/blog/kako-se-opustiti", "/nas-tim/mina-minic"]) assert.match(text, new RegExp(`${url}<`), url);
      assert.match((await get("/robots.txt")).text, /Disallow: \/admin/);
      assert.match((await get("/llms.txt")).text, /Relaks Masaza/);
    });
  });

  describe("shopping as a guest", () => {
    it("fills the cart, changes it, orders, and confirms from the e-mail link", async () => {
      const product = await createProduct({ name: "Serum", slug: "serum", stock: 5, price: 1500 });
      const { agent, post, put } = await visitor();
      const line = { productId: String(product._id), variantId: String(product.variations[0]._id) };

      await post("/korpa/dodaj", { ...line, quantity: 2 });
      assert.match((await agent.get("/korpa")).text, /3000/);
      await put("/korpa/azuriraj", { ...line, quantity: 3 });
      assert.match((await agent.get("/korpa")).text, /4500/);

      const form = await formOn(agent, "/korpa/naplata", "/korpa/naplata");
      const contact = { firstName: "Iva", lastName: "Ivic", email: "iva-kupac@example.com", phone: "0641234567", city: "Novi Sad", postalCode: "21000", street: "Glavna", number: "1" };
      const refused = await submitForm(agent, form, { ...contact, email: "nije-mejl" });
      assert.equal(refused.status, 400);
      assert.match(refused.text, /value="Iva"/);

      const sent = await submitForm(agent, form, contact);
      assert.equal(sent.headers.location, "/korpa/potvrdite-porudzbinu");
      assert.match((await agent.get("/korpa/potvrdite-porudzbinu")).text, /iva-kupac@example\.com/);
      assert.equal((await agent.get("/korpa/potvrdite-porudzbinu").redirects(0)).headers.location, "/");

      const stock = async () => (await model("Product").findById(product._id).lean()).variations[0].stock;
      assert.equal(await stock(), 2);
      const waiting = await model("TemporaryOrder").findOne({ "contactSnapshot.email": contact.email }).select("+verificationToken").lean();
      const link = `/korpa/potvrda/${waiting._id}/${waiting.verificationToken}`;
      assert.equal((await agent.get(`/korpa/potvrda/${waiting._id}/pogresan`).redirects(0)).status, 302);
      assert.equal(await model("Order").countDocuments({ "contactSnapshot.email": contact.email }), 0);

      assert.equal((await agent.get(link)).status, 200);
      await agent.get(link);
      assert.equal(await model("Order").countDocuments({ "contactSnapshot.email": contact.email }), 1);
      assert.equal(await stock(), 2);
    });

    it("will not take more than there is, and removes a line", async () => {
      const product = await createProduct({ name: "Retko", slug: "retko", stock: 1 });
      const { agent, post } = await visitor();
      const line = { productId: String(product._id), variantId: String(product.variations[0]._id) };
      await post("/korpa/dodaj", { ...line, quantity: 5 });
      const form = await formOn(agent, "/korpa/naplata", "/korpa/naplata");
      const refused = await submitForm(agent, form, { firstName: "Iva", lastName: "", email: "previse@example.com", phone: "0641234567", city: "Novi Sad", postalCode: "21000", street: "Glavna", number: "1" });
      assert.equal(refused.status, 400);
      assert.match(refused.text, /value="previse@example\.com"/);
      assert.equal((await model("Product").findById(product._id).lean()).variations[0].stock, 1);
      assert.match((await agent.get("/korpa")).text, /Retko/);
      await post("/korpa/ukloni", line);
      assert.doesNotMatch((await agent.get("/korpa")).text, /Retko/);
      assert.equal((await agent.get("/korpa/naplata").redirects(0)).headers.location, "/korpa");
    });

    it("a product switched off meanwhile leaves the cart, and the rest can still be ordered", async () => {
      const [kept, gone] = [await createProduct({ name: "Ostaje", slug: "ostaje" }), await createProduct({ name: "Ukinuto", slug: "ukinuto" })];
      const guest = await visitor();
      const member = await signIn(app, "user", { email: "clan-korpa@example.com" });
      for (const who of [guest, member]) for (const p of [kept, gone]) await who.post("/korpa/dodaj", { productId: String(p._id), variantId: String(p.variations[0]._id), quantity: 1 });
      await model("Product").updateOne({ _id: gone._id }, { isActive: false });
      for (const [who, email] of [[guest, "gost-korpa@example.com"], [member, "clan-korpa@example.com"]]) {
        assert.doesNotMatch((await who.agent.get("/korpa")).text, /Ukinuto/, email);
        const form = await formOn(who.agent, "/korpa/naplata", "/korpa/naplata");
        const res = await submitForm(who.agent, form, { firstName: "Iva", lastName: "Ivic", email, phone: "0641234567", city: "Novi Sad", postalCode: "21000", street: "Glavna", number: "1" });
        assert.equal(res.headers.location, "/korpa/potvrdite-porudzbinu", email);
        const order = await model("TemporaryOrder").findOne({ "contactSnapshot.email": email }).lean();
        assert.deepEqual(order.items.map((i) => i.title), ["Ostaje"]);
      }
    });

    it("applies a coupon to the order, once it is valid", async () => {
      await model("Coupon").create({ code: "KORPA10", discountType: "percentage", discountValue: 10, productDiscount: { discountType: "percentage", discountValue: 10 } });
      await model("Coupon").create({ code: "ISTEKAO", discountType: "percentage", discountValue: 10, productDiscount: { discountType: "percentage", discountValue: 10 }, validUntil: inDays(-1) });
      const { agent, post } = await visitor();
      const line = { productId: String(world.product._id), variantId: String(world.product.variations[0]._id), quantity: 1 };
      await post("/korpa/dodaj", line);
      const order = { context: "order", productIds: [line.productId], orderValue: 2000 };
      for (const code of ["ISTEKAO", "NEMA", ""]) assert.equal((await post("/kupon/primeni", { ...order, code })).status, 400, code);
      assert.equal((await post("/kupon/primeni", { ...order, code: "KORPA10", context: "nesto" })).status, 400);
      const applied = await post("/kupon/primeni", { ...order, code: "korpa10" });
      assert.deepEqual([applied.status, applied.body.discountAmount], [200, 200]);
      assert.match((await agent.get("/korpa/naplata")).text, /data-order-discount-value="200"/);
      await post("/kupon/ukloni", {});
      assert.doesNotMatch((await agent.get("/korpa/naplata")).text, /data-order-discount-value="200"/);
    });
  });

  describe("booking step by step", () => {
    it("goes from the service to a free slot to a confirmed request", async () => {
      const { agent } = await visitor();
      const variant = String(world.service.packages[0]._id);
      const day = inDays(6).toISOString().slice(0, 10);
      assert.match((await agent.get("/zakazivanje/relaks-masaza")).text, /60 minuta/);
      const slots = await agent.get(`/zakazivanje/relaks-masaza/termin?servicePackageId=${variant}&date=${day}`);
      assert.equal(slots.status, 200);
      const startTime = slots.text.match(/startTime=([^"&]+)/)?.[1] || slots.text.match(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/)?.[0];
      assert.ok(startTime, "nema slobodnih termina na strani");

      const form = await formOn(agent, `/zakazivanje/relaks-masaza/podaci?servicePackageId=${variant}&startTime=${startTime}`, "/zakazivanje/potvrda");
      const contact = { firstName: "Mia", lastName: "", email: "mia@example.com", phone: "0647654321" };
      assert.equal((await submitForm(agent, form, { ...contact, phone: "x" })).status, 400);
      const booked = await submitForm(agent, form, contact);
      assert.match(booked.headers.location, /^\/zakazivanje\/potvrda\//);
      assert.match((await agent.get(booked.headers.location)).text, /Relaks Masaza/);
      const saved = await model("Appointment").findOne({ "contactSnapshot.email": contact.email }).lean();
      assert.equal(saved.startTime.toISOString(), new Date(decodeURIComponent(startTime)).toISOString());

      const stranger = await request(app).get(booked.headers.location).redirects(0);
      assert.doesNotMatch(stranger.text || "", /mia@example\.com/);
    });

    it("sends the visitor back when a step was skipped or the choice is wrong", async () => {
      for (const url of ["/zakazivanje/relaks-masaza/termin", `/zakazivanje/relaks-masaza/termin?servicePackageId=${world.customer._id}`, "/zakazivanje/relaks-masaza/podaci"]) {
        const res = await get(url);
        assert.deepEqual([res.status, res.headers.location], [302, "/zakazivanje/relaks-masaza"], url);
      }
    });
  });

  describe("forms sent through the API", () => {
    const post = (url, body) => request(app).post(`/api/v1${url}`).send(body);
    const review = { name: "Lena", rating: 5, message: "Sve preporuke za salon!", consentGiven: true };
    const message = { firstName: "Lena", lastName: "Lenic", email: "lena@example.com", topic: "Pitanje", message: "Zanima me cena masaze", consent: true };

    it("saves a message, a review that waits for approval, and a subscriber who can leave", async () => {
      const sent = await post("/contact", message);
      assert.equal(sent.status, 201, JSON.stringify(sent.body));
      assert.ok(await model("Contact").findOne({ email: message.email }));

      assert.equal((await post("/testimonials", review)).status, 201);
      assert.notEqual((await model("Testimonial").findOne({ name: "Lena" })).status, "approved");
      assert.doesNotMatch((await get("/")).text, /Sve preporuke za salon!/);

      assert.equal((await post("/newsletter-subscribe", { email: "lena@example.com", consent: "true" })).status, 201);
      const { unsubscribeToken } = await model("NewsLetter").findOne({ email: "lena@example.com" }).select("+unsubscribeToken").lean();
      assert.equal((await post(`/newsletter/unsubscribe/${unsubscribeToken}`)).status, 200);
      assert.notEqual((await model("NewsLetter").findOne({ email: "lena@example.com" })).status, "subscribed");
    });

    it("refuses robots, missing consent and broken data", async () => {
      const before = await model("Contact").countDocuments();
      for (const [url, body] of [
        ["/contact", { ...message, nickname: "bot" }], ["/contact", { ...message, consent: false }], ["/contact", { ...message, email: "x" }],
        ["/testimonials", { ...review, consentGiven: false }], ["/testimonials", { ...review, rating: 9 }], ["/newsletter-subscribe", { email: "x", consent: "true" }], ["/newsletter-subscribe", { email: "bez@example.com" }],
      ]) assert.equal((await post(url, body)).status, 400, `${url} ${JSON.stringify(body)}`);
      assert.ok((await post("/newsletter/unsubscribe/nepoznat")).status < 500);
      assert.equal(await model("Contact").countDocuments(), before);
    });

    it("does not open the admin side to a customer's API token", async () => {
      await createCustomer();
      const customer = await signIn(app, "user", { email: "obican@example.com" });
      const api = await customer.api();
      for (const url of ["/admin/posts", "/admin/coupons", "/admin/contacts"]) assert.ok([403, 404].includes((await api.get(url)).status), url);
    });
  });
});
