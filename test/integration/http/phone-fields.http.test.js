import "../setup/enable-club.js";
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import request from "supertest";
import { createTestApp, closeTestApp } from "../setup/test-app.js";
import { seedWorld } from "../../helpers/world.js";
import { signIn } from "../../helpers/actors.js";
import { readForms, submitForm } from "../../helpers/form.js";
import { decryptPhone } from "../../../src/utils/phone.util.js";

// Letters were accepted as a phone and then stored as "no phone": the salon had nobody to call,
// and in the profile the number saved before was erased.
const LETTERS = "abcdefgh";
const model = (name) => mongoose.model(name);

describe("phone fields refuse text that is not a number (HTTP)", () => {
  let app;
  let admin;
  let person;
  let world;

  before(async () => {
    app = await createTestApp();
    admin = await signIn(app, "admin");
    person = await signIn(app, "user", { email: "kupac@example.com" });
    world = await seedWorld({ admin: admin.user, club: true });
  });
  after(closeTestApp);

  async function formOn(agent, url, action) {
    const page = await agent.get(url);
    assert.equal(page.status, 200, url);
    const form = readForms(page.text).find((f) => f.method === "POST" && f.action.includes(action) && f.fields.some(([name]) => name === "phone"));
    assert.ok(form, `nema forme ${action} na ${url}`);
    return form;
  }
  function assertExplained(res, message) {
    assert.equal(res.status, 400);
    assert.match(res.text, message, "poruka se ne vidi na strani");
    assert.match(res.text, new RegExp(`value="${LETTERS}"`), "uneto nije ostalo u formi");
  }
  const phoneOf = async (id) => decryptPhone((await model("User").findById(id).lean()).phone);

  it("registration: no account for letters, one without a phone or with a number", async () => {
    const agent = request.agent(app);
    const fill = (email, phone) => ({ email, phone, firstName: "Mina", lastName: "Minic", password: "Lozinka1234", passwordConfirm: "Lozinka1234" });
    const form = await formOn(agent, "/registracija", "/registracija");
    assertExplained(await submitForm(agent, form, fill("slova@example.com", LETTERS)), /Telefon nije validan/);
    assert.equal(await model("User").countDocuments({ email: "slova@example.com" }), 0);

    await submitForm(agent, form, fill("bez@example.com", ""));
    assert.equal(await model("User").countDocuments({ email: "bez@example.com" }), 1);
    await submitForm(agent, form, fill("broj@example.com", "+381 (0)64/123-45-67"));
    assert.equal(await phoneOf((await model("User").findOne({ email: "broj@example.com" }))._id), "+3810641234567");
  });

  it("profile: letters do not erase the saved phone, an empty field removes it", async () => {
    const save = async (phone) => submitForm(person.agent, await formOn(person.agent, "/nalog/podesavanja", "/nalog/podesavanja"), { phone });
    assert.equal((await save("064 123 4567")).status, 302);
    assertExplained(await save(LETTERS), /Telefon nije validan/);
    assert.equal(await phoneOf(person.user._id), "0641234567");
    assert.equal((await save("  ")).status, 302);
    assert.equal(await phoneOf(person.user._id), null);
  });

  it("profile in the admin panel follows the same rule", async () => {
    const url = `/admin/korisnici/izmena/${world.customer._id}`;
    const form = await formOn(admin.agent, url, "/admin/korisnici");
    assert.equal((await submitForm(admin.agent, form, { phone: "0641234567" })).status, 302);
    assertExplained(await submitForm(admin.agent, form, { phone: LETTERS }), /Telefon nije validan/);
    assert.equal(await phoneOf(world.customer._id), "0641234567");
  });

  it("contact form: explains the phone and saves no message", async () => {
    const agent = request.agent(app);
    const before = await model("Contact").countDocuments();
    const fill = { firstName: "Iva", lastName: "Ivic", email: "iva2@example.com", message: "Zanima me tretman lica", consent: "true" };
    const form = await formOn(agent, "/kontakt", "/kontakt");
    assertExplained(await submitForm(agent, form, { ...fill, phone: LETTERS }), /Telefon nije validan/);
    assert.equal(await model("Contact").countDocuments(), before);
    await submitForm(agent, form, { ...fill, phone: "" });
    assert.equal(await model("Contact").countDocuments(), before + 1);
  });

  it("club event sign-up: takes no place without a number", async () => {
    const agent = request.agent(app);
    const page = `/klub-zdrav-dorucak/dogadjaji/${world.event.slug}`;
    const guest = { firstName: "Gost", lastName: "Gostic", email: "gost@example.com", consent: "true" };
    const count = () => model("ClubRegistration").countDocuments({ email: guest.email });
    const form = await formOn(agent, page, "/prijava");
    const refused = await submitForm(agent, form, { ...guest, phone: LETTERS });
    assert.match(refused.text, /Unesite ispravan broj telefona/);
    assert.match(refused.text, new RegExp(`value="${LETTERS}"`));
    assert.equal(await count(), 0);
    await submitForm(agent, form, { ...guest, phone: "011/123-456" });
    assert.equal(await count(), 1);
  });

  it("the API refuses the same input", async () => {
    const register = await request(app).post("/api/v1/auth/register").send({ email: "api@example.com", password: "Lozinka1234", passwordConfirm: "Lozinka1234", firstName: "Mina", lastName: "Minic", phone: LETTERS });
    assert.equal(register.status, 400);
    assert.equal(await model("User").countDocuments({ email: "api@example.com" }), 0);
    const contact = await request(app).post("/api/v1/contact").send({ firstName: "Iva", lastName: "Ivic", email: "iva3@example.com", message: "Zanima me tretman lica", consent: true, phone: LETTERS });
    assert.equal(contact.status, 400);
    const api = await person.api();
    const profile = await api.put("/me", { phone: LETTERS });
    assert.equal(profile.status, 400);
  });
});
