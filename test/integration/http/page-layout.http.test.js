import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { createTestApp, closeTestApp } from "../setup/test-app.js";
import { signIn } from "../../helpers/actors.js";
import { getCsrfToken } from "../../helpers/csrf.js";
import { seedWorld, createEmployee } from "../../helpers/world.js";

const tabIds = (html) => [...html.matchAll(/data-tab-target="([^"]+)"/g)].map((m) => m[1]);
/** The part of the page that belongs to one tab: from its panel to the next one. */
const panel = (html, id) => html.split(/(?=data-tab-panel=")/).filter((part) => part.startsWith(`data-tab-panel="${id}"`)).join("");
const beforeTabs = (html) => html.slice(0, html.indexOf("data-page-tabs"));

describe("long pages split into tabs and steps (HTTP)", () => {
  let app;
  let admin;
  let w;

  before(async () => {
    app = await createTestApp();
    admin = await signIn(app, "admin");
    w = await seedWorld({ admin: admin.user });
  });
  after(async () => {
    await closeTestApp();
  });

  it("order details: status and money come first, the rest is in tabs", async () => {
    const { text } = await admin.get(`/admin/porudzbine/detalji/${w.order._id}`);

    assert.deepEqual(tabIds(text), ["pregled", "uplate", "istorija"]);
    assert.match(beforeTabs(text), /Promena statusa/);
    assert.match(beforeTabs(text), /Za naplatu/);
    assert.match(panel(text, "pregled"), /Adresa za dostavu/);
    assert.match(panel(text, "uplate"), /name="amount"/);
    assert.match(panel(text, "istorija"), /Razlog otkazivanja/);
  });

  it("appointment details: therapist and rescheduling stay on the first tab", async () => {
    const { text } = await admin.get(`/admin/termini/detalji/${w.appointment._id}`);

    assert.deepEqual(tabIds(text), ["pregled", "uplate", "istorija"]);
    assert.match(beforeTabs(text), /Promena statusa/);
    assert.match(panel(text, "pregled"), /assignEmployeeSelect/);
    assert.match(panel(text, "pregled"), /name="newStartTime"/);
    assert.match(panel(text, "istorija"), /Razlog odbijanja/);
  });

  it("other details pages keep their layout", async () => {
    const { status, text } = await admin.get(`/admin/kuponi/detalji/${w.coupon._id}`);
    assert.equal(status, 200);
    assert.deepEqual(tabIds(text), []);
  });

  it("site settings: five tabs, and the fields of the first three stay in one form", async () => {
    const { text } = await admin.get("/admin/sajt");

    assert.deepEqual(tabIds(text), ["zakazivanje", "firma", "prodavnica", "radno-vreme", "neradni-dani"]);
    const mainForm = text.slice(text.indexOf('action="/admin/sajt?_method=PUT"'), text.indexOf('action="/admin/sajt/radno-vreme'));
    for (const name of ["bufferMinutes", "businessName", "heroImage", "currencyCode", "defaultShippingPrice", "googleReviewUrl"]) {
      assert.match(mainForm, new RegExp(`name="${name}"`), name);
    }
  });

  it("checkout: every page shows its step, and the total stands above the confirm button", async () => {
    const agent = request.agent(app);
    const { token } = await getCsrfToken(agent, "/prijava");
    await agent.post("/korpa/dodaj").type("form").send({ CSRFToken: token, productId: String(w.product._id), variantId: String(w.product.variants?.[0]?._id ?? w.product.variations[0]._id), quantity: 1 });

    const current = (html) => html.match(/aria-current="step"[\s\S]*?ritual-progress-label">\s*([^<]+?)\s*</)?.[1];
    assert.equal(current((await agent.get("/korpa")).text), "Korpa");

    const { text } = await agent.get("/korpa/naplata");
    assert.equal(current(text), "Podaci");
    assert.ok(text.indexOf("data-order-total") > 0 && text.indexOf("data-order-total") < text.indexOf("Potvrdi porudžbinu"));
  });

  it("manual order: products, customer, address and price are separate steps of one form", async () => {
    const { text } = await admin.get("/admin/porudzbine/rucno-kreiranje");
    const steps = [...text.matchAll(/data-form-step-start="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(steps, ["Proizvodi", "Kupac", "Adresa", "Cena i napomena"]);
    assert.match(text, /<form[^>]*data-stepped/);
  });

  it("report details: one tab per area, revenue and payments first", async () => {
    const day = "2026-01-05";
    const { status, text } = await admin.get(`/admin/poslovni-izvestaji/istorija/daily/${day}`);
    assert.equal(status, 200);
    assert.deepEqual(tabIds(text), ["prihod", "zakazivanja", "prodavnica", "provizije", "kuponi"]);
    assert.match(panel(text, "prihod"), />Naplata</);
    assert.match(panel(text, "zakazivanja"), />Paketi</);
    assert.doesNotMatch(panel(text, "prihod"), />Provizije</);
  });

  it("blog analytics: every section is a tab", async () => {
    const { text } = await admin.get("/admin/pregled/blog/analitika");
    assert.deepEqual(tabIds(text), ["objavljivanje", "citanost", "teme-i-format", "akcija", "kvalitet"]);
    for (const id of tabIds(text)) assert.match(panel(text, id), new RegExp(`id="${id}"`));
  });

  it("customer portal: a phone shows at most six items, the rest is under Više", async () => {
    const user = await signIn(app, "user");
    const { text } = await user.get("/nalog/adrese");
    const bar = text.slice(text.indexOf('<nav class="portal-bottom-nav"'), text.indexOf("</nav>", text.indexOf('<nav class="portal-bottom-nav"')));
    const [visible, more] = bar.split("data-portal-more");
    assert.deepEqual([...visible.matchAll(/href="([^"]+)"/g)].map((m) => m[1]), ["/nalog", "/nalog/termini", "/nalog/paketi", "/nalog/porudzbine"]);
    assert.deepEqual([...more.matchAll(/href="([^"]+)"/g)].map((m) => m[1]), ["/nalog/adrese", "/nalog/aktivnost", "/nalog/podesavanja"]);
    assert.match(bar, /portal-bottom-nav-item active[^>]*data-portal-more/, "Više je označeno kad je otvorena strana iz njega");
  });

  it("therapist: today's appointments come before the earnings, the card is split into tabs", async () => {
    const me = await signIn(app, "employee", { beforeLogin: (user) => createEmployee({ user, services: [w.service._id] }) });
    const home = (await me.get("/moj-nalog")).text;
    assert.ok(home.indexOf(">Danas<") > 0 && home.indexOf(">Danas<") < home.indexOf("Raspoloživo za isplatu"));

    const card = (await me.get("/moj-nalog/vizitka")).text;
    assert.deepEqual(tabIds(card), ["osnovno", "prikaz", "ponuda", "link"]);
    const form = card.slice(card.indexOf('enctype="multipart/form-data"'), card.indexOf("Sačuvaj vizitku"));
    for (const name of ["isPublic", "displayName", "title", "photo", "showPhone", "showEmail", "bio", "instagram", "facebook", "website", "showServices", "pinnedServices"]) {
      assert.match(form, new RegExp(`name="${name}"`), name);
    }
  });
});
