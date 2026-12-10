import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import BUSINESS, { DEFAULT_BUSINESS, resolveBusiness, applyBusinessSettings, toPhoneHref } from "../../../src/config/business.config.js";
import siteSettingsRepo from "../../../src/repositories/site-settings.repository.js";
import { loadRuntimeSettings, getShopPolicy } from "../../../src/config/runtime-settings.cache.js";

describe("business settings (admin-editable business identity)", () => {
  afterEach(() => applyBusinessSettings(null));

  it("resolveBusiness with nothing stored returns the code/env defaults", () => {
    assert.deepEqual(resolveBusiness(undefined), DEFAULT_BUSINESS);
  });

  it("overlays stored values and derives phoneHref and the full address", () => {
    const b = resolveBusiness({
      name: "Novi Salon",
      phone: "065 123 456",
      email: "info@example.rs",
      address: { streetAddress: "Bulevar 1", addressLocality: "Beograd", postalCode: "11000", addressCountry: "RS" },
      sameAs: ["https://instagram.com/x"],
      taxId: "",
    });
    assert.equal(b.name, "Novi Salon");
    assert.equal(b.phoneHref, "+38165123456");
    assert.equal(b.address.full, "Bulevar 1, 11000 Beograd, Republika Srbija");
    assert.deepEqual(b.sameAs, ["https://instagram.com/x"]);
    assert.equal(b.taxId, null); // cleared on purpose
    assert.equal(b.adminEmail, "info@example.rs"); // follows the edited contact email
    assert.equal(b.legalName, DEFAULT_BUSINESS.legalName); // untouched field keeps its default
  });

  it("applyBusinessSettings mutates the shared BUSINESS object in place", () => {
    const ref = BUSINESS;
    applyBusinessSettings({ name: "Live Name" });
    assert.equal(ref.name, "Live Name");
    applyBusinessSettings(null);
    assert.equal(ref.name, DEFAULT_BUSINESS.name);
  });

  it("toPhoneHref normalises local and international formats", () => {
    assert.equal(toPhoneHref("+381 65 977 4000"), "+381659774000");
    assert.equal(toPhoneHref("065 977 4001"), "+381659774001");
    assert.equal(toPhoneHref("00381659774000"), "+381659774000");
    assert.equal(toPhoneHref("065 977 4000"), "+381659774000");
  });

  it("salon phone and B2B phone are separate, each with its own tel: href", () => {
    const d = resolveBusiness(null);
    assert.equal(d.phone, "+381 65 977 4001");
    assert.equal(d.phoneHref, "+381659774001");
    assert.equal(d.b2bPhone, "+381 65 977 4000");
    assert.equal(d.b2bPhoneHref, "+381659774000");
  });

  it("a stored B2B phone overrides the default; clearing it hides it", () => {
    assert.equal(resolveBusiness({ b2bPhone: "064 111 222" }).b2bPhoneHref, "+38164111222");
    const cleared = resolveBusiness({ b2bPhone: "" });
    assert.equal(cleared.b2bPhone, null);
    assert.equal(cleared.b2bPhoneHref, "");
  });

  it("runtime cache applies stored business + shop policy on load", async (t) => {
    t.mock.method(siteSettingsRepo, "findOrCreateSiteSettings", async () => ({
      business: { name: "Cached Name", address: { streetAddress: "A 1", addressLocality: "NS" } },
      shopPolicy: { defaultShippingPrice: 777, orderCommissionGraceDays: 30 },
    }));
    await loadRuntimeSettings();
    assert.equal(BUSINESS.name, "Cached Name");
    assert.deepEqual(getShopPolicy(), { defaultShippingPrice: 777, orderCommissionGraceDays: 30 });
  });
});

describe("resolveBusiness - B2B Instagram", () => {
  it("keeps the default when nothing is stored, takes a stored link and lets an empty string clear it", () => {
    assert.match(resolveBusiness({}).b2bInstagram, /instagram\.com/);
    assert.equal(resolveBusiness({ b2bInstagram: "https://www.instagram.com/x" }).b2bInstagram, "https://www.instagram.com/x");
    assert.equal(resolveBusiness({ b2bInstagram: "" }).b2bInstagram, null);
  });
});
