import "../setup/enable-club.js";
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import mongoose from "mongoose";
import sharp from "sharp";
import { createTestApp, closeTestApp } from "../setup/test-app.js";
import { seedWorld, createProduct, createService, inDays } from "../../helpers/world.js";
import { signIn } from "../../helpers/actors.js";
import { readForms, submitForm } from "../../helpers/form.js";

const model = (name) => mongoose.model(name);
const faq = [{ question: "Da li boli?", answer: "Ne, <b>nimalo</b>.", order: 1 }];
const content = [
  { type: "heading", text: "Naslov \"pod navodnicima\"", level: 2, order: 0 },
  { type: "list", items: ["Prvo", "Drugo & trece"], ordered: true, order: 1 },
];

// Everything an admin can fill in, so that a field the form forgets shows up as a lost value.
async function fillOptionalFields(w) {
  const other = await createProduct({ name: "Ulje" });
  const image = { img: "/images/x/y.webp", imgDesc: "Druga slika" };
  const set = (name, doc, values) => model(name).findByIdAndUpdate(doc._id, values, { runValidators: true });
  await set("Product", w.product, {
    slug: "krema-za-lice-2", productKind: "named", brand: "Marka", longDescription: content, categories: [w.productCategory._id], relatedProducts: [other._id], crossSellProducts: [other._id],
    relatedServices: [w.service._id], relatedPosts: [w.post._id], faq, badge: "sale", shippingClass: "freight", priceOnRequest: true, madeToOrder: true, seoKeywords: ["krema", "lice"], gallery: [image],
    variations: [{ ...w.product.variations[0].toObject(), compareAtPrice: 2500, priceEur: 17, compareAtPriceEur: 21, lowStockThreshold: 2, isBest: true, sku: "v-1", order: 3 }],
  });
  await set("Service", w.service, {
    slug: "relaks-masaza-2", longDescription: "Dug opis\nu dva reda", resources: [w.resource._id], seoKeywords: ["masaza"], seoTitle: "SEO naslov", seoDescription: "SEO opis", defaultDuration: 45, highlight: true,
    ctaText: "Rezervisi", features: [{ name: "Toplo", slug: "toplo", description: "Opis", icon: "bi bi-heart", order: 2 }], comparisonColumns: ["A", "B"], comparisonTable: [{ label: "Red", values: ["1", "2"] }],
    faq, relatedProducts: [w.product._id], relatedPosts: [w.post._id], equipmentNote: { text: "Oprema", buttonText: "Vidi", buttonUrl: "/prodavnica" }, gallery: [image],
    packages: [{ ...w.service.packages[0].toObject(), basePrice: 3500, totalPriceEur: 25, basePriceEur: 30, badge: "HIT", isBest: true, order: 1, sessions: 2 }],
  });
  await set("Package", w.pkg, {
    slug: "dan-za-sebe-2", shortDescription: "Kratko", basePrice: 9000, totalPriceEur: 68, basePriceEur: 75, totalDuration: 180, badge: "HIT", isBest: true, order: 4, faq, categories: [w.serviceCategory._id], tags: [w.tag._id],
    seoKeywords: ["dan"], seoTitle: "SEO", seoDescription: "Opis", gallery: [image],
  });
  await set("Post", w.post, { slug: "kako-se-opustiti-2", content, seo: { title: "SEO", description: "Opis", keywords: ["mir"], isIndexable: false }, isFeatured: true, featuredOrder: 3 });
  await set("Expert", w.expert, { slug: "mina-minic-2", specializations: ["Lice", "Telo"], socialLinks: { instagram: "https://instagram.com/mina", website: "https://mina.rs" }, order: 5 });
  await set("Category", w.serviceCategory, { slug: "masaze-2", longDescription: "Dugo", content, seoTitle: "SEO", seoDescription: "Opis", isIndexable: false, "meta.priority": 3, featureImage: image });
  await set("Tag", w.tag, { slug: "opustanje-2", isIndexable: false });
  await set("Campaign", w.campaign, { content, targetInterests: ["general"], targetSources: ["footer"], onlyUnusedCoupon: true, status: "scheduled", scheduledFor: inDays(5) });
  await set("BusinessPartner", w.businessPartner, { slug: "uniforme-2", content, address: "Glavna 1", geo: { latitude: 45.25, longitude: 19.84 }, ctaLabel: "Idi", seo: { title: "SEO", description: "Opis", keywords: ["odeca"] } });
  await set("Coupon", w.coupon, {
    maxDiscountAmount: 1000, minValue: 500, maxUses: 20, maxUsesPerUser: 2, applicableServices: [w.service._id], applicablePackages: [w.pkg._id], validFrom: new Date("2026-01-01T00:00:00Z"), validUntil: new Date("2030-01-31T22:59:59.999Z"),
    productDiscount: { discountType: "fixed", discountValue: 300, minOrderValue: 1500, applicableProducts: [w.product._id], excludedCategories: [w.productCategory._id] },
  });
  await set("Employee", w.employee, { notes: "Interno", googleCalendarId: "ana@kalendar.rs", commissionRate: 35 });
  await set("Partner", w.partner, { notes: "Interno", maxCommissionAmountServices: 900, maxCommissionAmountProducts: 400 });
  await set("Resource", w.resource, { capacity: 3, notes: "Sprat 2" });
  await set("Wheel", w.wheel, { segments: ["usluge"] });
  await set("Material", w.material, { description: "Opis fajla" });
}

const EDIT_FORMS = [
  ["proizvod", "Product", "product", (id) => `/admin/proizvodi/izmena/${id}`],
  ["proizvod SEO", "Product", "product", (id) => `/admin/proizvodi/${id}/seo`],
  ["proizvod galerija", "Product", "product", (id) => `/admin/proizvodi/${id}/galerija`],
  ["usluga", "Service", "service", (id) => `/admin/usluge/izmena/${id}`],
  ["usluga SEO", "Service", "service", (id) => `/admin/usluge/${id}/seo`],
  ["usluga galerija", "Service", "service", (id) => `/admin/usluge/${id}/galerija`],
  ["paket", "Package", "pkg", (id) => `/admin/paketi/izmena/${id}`],
  ["paket SEO", "Package", "pkg", (id) => `/admin/paketi/${id}/seo`],
  ["paket galerija", "Package", "pkg", (id) => `/admin/paketi/${id}/galerija`],
  ["clanak", "Post", "post", (id) => `/admin/blog/izmena/${id}`],
  ["clanak SEO", "Post", "post", (id) => `/admin/blog/${id}/seo`],
  ["strucnjak", "Expert", "expert", (id) => `/admin/eksperti/izmena/${id}`],
  ["kategorija", "Category", "serviceCategory", (id) => `/admin/kategorije/izmena/${id}`],
  ["tag", "Tag", "tag", (id) => `/admin/tagovi/izmena/${id}`],
  ["resurs", "Resource", "resource", (id) => `/admin/resursi/izmena/${id}`],
  ["kampanja", "Campaign", "campaign", (id) => `/admin/newsletter/kampanje/izmena/${id}`],
  ["saradnik", "BusinessPartner", "businessPartner", (id) => `/admin/saradnici/izmena/${id}`],
  ["kupon", "Coupon", "coupon", (id) => `/admin/kuponi/izmena/${id}`],
  ["zaposleni", "Employee", "employee", (id) => `/admin/zaposleni/izmena/${id}`],
  ["partner", "Partner", "partner", (id) => `/admin/partneri/izmena/${id}`],
  ["materijal", "Material", "material", (id) => `/admin/materijali/izmena/${id}`],
  ["tocak", "Wheel", "wheel", (id) => `/admin/tocak/tockovi/${id}/izmena`],
  ["nagrada", "WheelPrize", "prize", (id) => `/admin/tocak/nagrade/${id}/izmena`],
  ["klub kartica", "ClubCard", "card", (id) => `/admin/klub/kartice/izmena/${id}`],
  ["klub plan", "ClubPlan", "plan", (id) => `/admin/klub/planovi/izmena/${id}`],
  ["klub dogadjaj", "ClubEvent", "event", (id) => `/admin/klub/dogadjaji/izmena/${id}`],
  ["klub termin", "ClubSession", "session", (id) => `/admin/klub/termini/izmena/${id}`],
  ["rola", "Role", "role", (id) => `/admin/role/izmena/${id}`],
];

const isEmpty = (v) => v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0) || (typeof v === "object" && Object.values(v).every(isEmpty));

/** Values that changed; an empty value written differently (null, "", []) and generated ids are not a change. */
function changes(before, after, at = "") {
  if (isEmpty(before) && isEmpty(after)) return [];
  if (before && after && typeof before === "object" && typeof after === "object") {
    return [...new Set([...Object.keys(before), ...Object.keys(after)])]
      .filter((key) => !["updatedAt", "__v"].includes(key) && !(key === "_id" && at))
      .flatMap((key) => changes(before[key], after[key], at ? `${at}.${key}` : key));
  }
  return before === after ? [] : [`${at}: ${JSON.stringify(before)} -> ${JSON.stringify(after)}`];
}

describe("admin forms (HTTP)", () => {
  let app;
  let admin;
  let world;
  let picture;

  before(async () => {
    app = await createTestApp();
    admin = await signIn(app, "admin");
    world = await seedWorld({ admin: admin.user, club: true });
    await fillOptionalFields(world);
    picture = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#a5794f" } }).png().toBuffer();
  });
  after(closeTestApp);

  const load = async (name, id) => JSON.parse(JSON.stringify(await model(name).findById(id).lean()));
  async function openForm(url) {
    const page = await admin.agent.get(url).redirects(0);
    assert.equal(page.status, 200, `${url} -> ${page.status}`);
    const form = readForms(page.text).find((f) => f.method === "POST" && f.action.startsWith("/admin"));
    assert.ok(form, `nema forme na ${url}`);
    return form;
  }
  async function submitted(res) {
    const page = res.status === 302 ? await admin.agent.get(res.headers.location) : res;
    return (page.text.match(/<div[^>]*class="[^"]*(?:alert-danger|alert-warning|invalid-feedback|text-danger small|small text-danger)[^"]*"[^>]*>[\s\S]*?<\/div>/g) || []).map((m) => m.replace(/<[^>]*>|\s+/g, " ").trim()).filter(Boolean).join(" | ");
  }

  describe("opening an edit form and saving it unchanged loses nothing", () => {
    for (const [label, name, key, url] of EDIT_FORMS) {
      it(label, async () => {
        const id = world[key]._id;
        const before = await load(name, id);
        const res = await submitForm(admin.agent, await openForm(url(id)));
        assert.equal(res.status, 302, `${label}: ${await submitted(res)}`);
        assert.equal(await submitted(res), "");
        assert.deepEqual(changes(before, await load(name, id)), []);
      });
    }
  });

  describe("adding something new", () => {
    const cases = [
      ["resurs", "Resource", "/admin/resursi/dodavanje", () => ({ name: "Soba 2", capacity: 2 }), { name: "Soba 2" }],
      ["tag", "Tag", "/admin/tagovi/dodavanje", () => ({ name: "Novi tag", domain: "product" }), { name: "Novi tag" }],
      ["kategorija", "Category", "/admin/kategorije/dodavanje", () => ({ name: "Nova kategorija", domain: "product" }), { name: "Nova kategorija" }],
      ["rola", "Role", "/admin/role/dodavanje", () => ({ name: "urednik", "permissions[]": ["access_admin_panel", "manage_blog"] }), { name: "urednik" }],
      ["kampanja", "Campaign", "/admin/newsletter/kampanje/dodavanje", () => ({ title: "Prolece", subject: "Akcija", content: JSON.stringify(content) }), { title: "Prolece" }],
      ["kupon", "Coupon", "/admin/kuponi/dodavanje", () => ({ code: "novi20", discountType: "percentage", discountValue: 20 }), { code: "NOVI20" }],
      ["strucnjak", "Expert", "/admin/eksperti/dodavanje", () => ({ firstName: "Eva", lastName: "Evic", title: "Terapeut", imageDesc: "Portret" }), { firstName: "Eva" }, "expertImage"],
      ["saradnik", "BusinessPartner", "/admin/saradnici/dodavanje", () => ({ name: "Frizer", shortDescription: "Salon", outboundUrl: "https://frizer.rs", content: JSON.stringify(content), coverImageDesc: "Salon" }), { name: "Frizer" }, "coverImage"],
      ["clanak", "Post", "/admin/blog/dodavanje", () => ({ title: "Novi clanak", excerpt: "Ukratko o tome", content: JSON.stringify(content), status: "draft", coverImageDesc: "Naslovna" }), { title: "Novi clanak" }, "coverImage"],
      ["paket", "Package", "/admin/paketi/dodavanje", () => ({
        name: "Vikend", description: "Opis paketa", totalPrice: 7000, imageDesc: "Paket", items: JSON.stringify([{ service: String(world.service._id), servicePackageId: String(world.service.packages[0]._id), sessions: 2 }]),
      }), { name: "Vikend" }, "packageImage"],
      ["tocak", "Wheel", "/admin/tocak/tockovi/novi", () => ({ name: "Jesen", slug: "jesen" }), { slug: "jesen" }],
      ["nagrada", "WheelPrize", "/admin/tocak/nagrade/nova?tocak=tocak-leto", () => ({
        label: "Popust 5%", shortLabel: "5%", discountType: "percentage", discountValue: 5, weight: 2, validDays: 30, includeProducts: "1",
      }), { label: "Popust 5%" }],
      ["klub plan", "ClubPlan", "/admin/klub/planovi/novi", () => ({ name: "Godisnja", price: 40000, visits: 90, validDays: 365 }), { name: "Godisnja" }],
      ["klub dogadjaj", "ClubEvent", "/admin/klub/dogadjaji/novi", () => ({ name: "Pilates", durationMinutes: 50, capacity: 8 }), { name: "Pilates" }],
    ];

    for (const [label, name, url, values, where, imageField] of cases) {
      it(label, async () => {
        const form = await openForm(url);
        const req = submitForm(admin.agent, form, values());
        const res = await (imageField ? req.attach(imageField, picture, "slika.png") : req);
        assert.equal(res.status, 302, `${label}: ${await submitted(res)}`);
        assert.equal(await submitted(res), "");
        const created = await model(name).findOne(where).lean();
        assert.ok(created, `${label} nije sačuvan`);
        if (imageField) {
          const image = created.image || created.coverImage;
          assert.ok(fs.existsSync(path.join(process.env.UPLOAD_PUBLIC_PATH, image.img)), "slika nije sačuvana na disku");
        }
      });
    }

    it("an empty form is refused with a message, and nothing is created", async () => {
      const wrong = [];
      for (const [label, name, url] of cases) {
        const total = await model(name).countDocuments();
        const res = await submitForm(admin.agent, await openForm(url));
        if (![400, 302].includes(res.status) || !(await submitted(res)) || (await model(name).countDocuments()) !== total) wrong.push(`${label} -> ${res.status}`);
      }
      assert.deepEqual(wrong, []);
    });

    it("keeps what was typed when another field is wrong", async () => {
      const res = await submitForm(admin.agent, await openForm("/admin/kuponi/dodavanje"), { code: "OTKUCANO", discountType: "percentage", discountValue: "abc" });
      assert.equal(res.status, 400);
      assert.match(res.text, /value="OTKUCANO"/);
    });
  });

  it("refuses a file that only pretends to be a picture", async () => {
    const total = await model("Expert").countDocuments();
    const form = await openForm("/admin/eksperti/dodavanje");
    const res = await submitForm(admin.agent, form, { firstName: "Lažni", lastName: "Fajl", title: "X", imageDesc: "x" }).attach("expertImage", Buffer.from("<script>alert(1)</script>"), { filename: "slika.png", contentType: "image/png" });
    assert.equal(res.status, 400);
    assert.equal(await model("Expert").countDocuments(), total);
  });

  it("refuses an upload without the CSRF token", async () => {
    const total = await model("Expert").countDocuments();
    const form = await openForm("/admin/eksperti/dodavanje");
    const res = await submitForm(admin.agent, form, { CSRFToken: "pogresan", firstName: "Eva", lastName: "Evic", title: "X" }).attach("expertImage", picture, "slika.png");
    assert.equal(res.status, 403);
    assert.equal(await model("Expert").countDocuments(), total);
  });

  it("two services may share a name, and both stay editable at their own address", async () => {
    const [first, second] = [await createService({ name: "Ista Usluga", slug: "ista-usluga" }), await createService({ name: "Ista Usluga", slug: "ista-usluga-2" })];
    const res = await submitForm(admin.agent, await openForm(`/admin/usluge/izmena/${second._id}`), { shortDescription: "Izmenjeno" });
    assert.equal(await submitted(res), "");
    const [a, b] = [await load("Service", first._id), await load("Service", second._id)];
    assert.deepEqual([a.slug, b.slug, b.shortDescription], ["ista-usluga", "ista-usluga-2", "Izmenjeno"]);

    await submitForm(admin.agent, await openForm(`/admin/usluge/izmena/${second._id}`), { name: "Novo Ime" });
    assert.equal((await load("Service", second._id)).slug, "novo-ime");
  });

  it("a coupon, a package and a wheel that are valid until a day still work on that day", async () => {
    const lastDay = "2030-06-15";
    await submitForm(admin.agent, await openForm(`/admin/kuponi/izmena/${world.coupon._id}`), { validUntil: lastDay });
    await submitForm(admin.agent, await openForm(`/admin/tocak/tockovi/${world.wheel._id}/izmena`), { validUntil: lastDay });
    await admin.put(`/admin/kupljeni-paketi/${world.packagePurchase._id}`, { expiresAt: lastDay });
    const ends = [(await load("Coupon", world.coupon._id)).validUntil, (await load("Wheel", world.wheel._id)).validUntil, (await load("PackagePurchase", world.packagePurchase._id)).expiresAt];
    assert.deepEqual(ends, Array(3).fill("2030-06-15T21:59:59.999Z"));
    const form = await openForm(`/admin/kuponi/izmena/${world.coupon._id}`);
    assert.equal(form.fields.find(([name]) => name === "validUntil")[1], lastDay);
  });

  it("a role somebody has cannot be deleted from under them", async () => {
    const role = await model("Role").create({ name: "smena", permissions: ["access_admin_panel"] });
    await model("User").updateOne({ _id: world.customer._id }, { role: role._id });
    const refused = await admin.delete(`/admin/role/${role._id}`);
    assert.match(await submitted(refused), /dodeljena korisnicima/);
    assert.ok(await model("Role").findById(role._id));
    await model("User").updateOne({ _id: world.customer._id }, { role: world.role._id });
    await admin.delete(`/admin/role/${role._id}`);
    assert.equal(await model("Role").findById(role._id), null);
  });
});
