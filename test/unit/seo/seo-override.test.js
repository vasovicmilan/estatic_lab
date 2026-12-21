import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildServiceSeo } from "../../../src/seo/builders/service.builder.js";
import { buildPackageSeo } from "../../../src/seo/builders/package.builder.js";
import { buildCategorySeo } from "../../../src/seo/builders/category.builder.js";
import categoryService from "../../../src/services/category.service.js";
import categoryRepo from "../../../src/repositories/category.repository.js";

function fakeReq() {
  return { protocol: "https", get: (h) => (h === "host" ? "beautymedica.rs" : null) };
}

describe("ručni SEO naslov i opis (usluge, paketi, kategorije)", () => {
  it("usluga: seoNaslov/seoOpis imaju prednost nad nazivom i kratkim opisom", async () => {
    const seo = await buildServiceSeo({ naziv: "Laserska epilacija LaseSmooth Pro", slug: "x", kratakOpis: "kratko", seoNaslov: "Laserska epilacija Novi Sad – cene", seoOpis: "Cene od 1.800 RSD" }, fakeReq());
    assert.equal(seo.title, "Laserska epilacija Novi Sad – cene | Estetik Lab");
    assert.equal(seo.description, "Cene od 1.800 RSD");
  });

  it("usluga: bez ručnih polja ostaje naziv | sajt i kratak opis", async () => {
    const seo = await buildServiceSeo({ naziv: "Masaža", slug: "m", kratakOpis: "kratko" }, fakeReq());
    assert.equal(seo.title, "Masaža | Estetik Lab");
    assert.equal(seo.description, "kratko");
  });

  it("paket: seoNaslov/seoOpis imaju prednost, a prazni se vraćaju na automatski", async () => {
    const custom = await buildPackageSeo({ naziv: "6x Pazuh", slug: "p", kratakOpis: "kratko", seoNaslov: "Laser pazuh Novi Sad – 6 tretmana", seoOpis: "Plaćate 5, dobijate 6" }, fakeReq());
    assert.equal(custom.title, "Laser pazuh Novi Sad – 6 tretmana | Estetik Lab");
    assert.equal(custom.description, "Plaćate 5, dobijate 6");
    const auto = await buildPackageSeo({ naziv: "6x Pazuh", slug: "p", kratakOpis: "kratko", seoNaslov: "", seoOpis: "" }, fakeReq());
    assert.equal(auto.title, "6x Pazuh | Estetik Lab");
    assert.equal(auto.description, "kratko");
  });

  it("kategorija: seoTitle/seoDescription imaju prednost nad nazivom i kratkim opisom", async () => {
    const seo = await buildCategorySeo({ name: "Laserska epilacija", slug: "laserska-epilacija", domain: "service", shortDescription: "kratko", seoTitle: "Laserska epilacija Novi Sad – cene i paketi", seoDescription: "Diodni laser, pazuh, noge, intima" }, fakeReq());
    assert.equal(seo.title, "Laserska epilacija Novi Sad – cene i paketi | Estetik Lab");
    assert.equal(seo.description, "Diodni laser, pazuh, noge, intima");
  });

  it("kategorija: bez ručnih polja ostaje naziv | sajt", async () => {
    const seo = await buildCategorySeo({ name: "Laserska epilacija", slug: "laserska-epilacija", domain: "service", shortDescription: "kratko" }, fakeReq());
    assert.equal(seo.title, "Laserska epilacija | Estetik Lab");
  });
});

describe("categoryService.getSitemapCategories", () => {
  it("izbacuje kategorije sa isIndexable=false, a zadržava one bez polja ili sa true", async (t) => {
    t.mock.method(categoryRepo, "findAllCategoriesByDomain", async () => [
      { slug: "a", isIndexable: true },
      { slug: "b", isIndexable: false },
      { slug: "c" },
    ]);
    const result = await categoryService.getSitemapCategories("service");
    assert.deepEqual(result.map((c) => c.slug), ["a", "c"]);
  });
});
