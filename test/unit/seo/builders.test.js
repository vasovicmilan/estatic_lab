import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildCategorySeo } from "../../../src/seo/builders/category.builder.js";
import { buildTagSeo } from "../../../src/seo/builders/tag.builder.js";
import { buildProductSeo } from "../../../src/seo/builders/product.builder.js";
import { buildServiceSeo } from "../../../src/seo/builders/service.builder.js";
import { mapServiceForPublicDetail } from "../../../src/mappers/service.mapper.js";
import { buildPostSeo } from "../../../src/seo/builders/post.builder.js";
import { buildExpertSeo } from "../../../src/seo/builders/expert.builder.js";
import { buildPageSeoWithReq } from "../../../src/seo/builders/page.builder.js";

function fakeReq() {
  return { protocol: "https", get: (h) => (h === "host" ? "beautymedica.rs" : null) };
}

describe("seo builders", () => {
  describe("product offer availability", () => {
    const variant = (overrides) => ({ naziv: "Standard", cena: 1000, aktivna: true, naStanju: true, ...overrides });
    const offersOf = (seo) => (seo.jsonLd || []).find((node) => node["@type"] === "Product")?.offers;

    it("reports InStock / OutOfStock per variation for an ordinary product", async () => {
      const seo = await buildProductSeo({ naziv: "X", slug: "x", varijante: [variant(), variant({ naziv: "B", naStanju: false })] }, fakeReq());
      assert.deepEqual(offersOf(seo).map((o) => o.availability), ["https://schema.org/InStock", "https://schema.org/OutOfStock"]);
    });

    it("reports BackOrder instead of OutOfStock for a made-to-order product", async () => {
      const seo = await buildProductSeo({ naziv: "X", slug: "x", poNarudzbini: true, varijante: [variant(), variant({ naziv: "B", naStanju: false })] }, fakeReq());
      assert.deepEqual(offersOf(seo).map((o) => o.availability), ["https://schema.org/InStock", "https://schema.org/BackOrder"]);
    });
  });

  describe("category/tag canonical routing by domain - regression test for the /usluge vs /prodavnica bug", () => {
    it("buildCategorySeo routes a 'product' domain category to /prodavnica/kategorija/, not /usluge/kategorija/", async () => {
      const seo = await buildCategorySeo({ name: "Elektronika", slug: "elektronika", domain: "product" }, fakeReq());
      assert.equal(seo.canonical, "https://beautymedica.rs/prodavnica/kategorija/elektronika");
    });

    it("buildCategorySeo routes 'post' to /blog/kategorija/ and everything else to /usluge/kategorija/", async () => {
      const post = await buildCategorySeo({ name: "Nega", slug: "nega", domain: "post" }, fakeReq());
      assert.equal(post.canonical, "https://beautymedica.rs/blog/kategorija/nega");

      const service = await buildCategorySeo({ name: "Masaze", slug: "masaze", domain: "service" }, fakeReq());
      assert.equal(service.canonical, "https://beautymedica.rs/usluge/kategorija/masaze");
    });

    it("buildTagSeo routes a 'product' domain tag to /prodavnica/tag/", async () => {
      const seo = await buildTagSeo({ name: "Popularno", slug: "popularno", domain: "product" }, fakeReq());
      assert.equal(seo.canonical, "https://beautymedica.rs/prodavnica/tag/popularno");
    });
  });

  describe("title fallback: named entity | site name, or just site name if unnamed", () => {
    it("buildProductSeo falls back to the bare site name when the product has no name", async () => {
      const seo = await buildProductSeo({ naziv: "", slug: "x" }, fakeReq());
      assert.equal(seo.title, "Estetik Lab");
    });

    it("buildProductSeo escapes HTML in the product name (XSS safety in meta tags)", async () => {
      const seo = await buildProductSeo({ naziv: "<script>alert(1)</script>", slug: "x" }, fakeReq());
      assert.ok(!seo.title.includes("<script>"));
    });

    it("buildTagSeo prefixes the tag name with # in the title", async () => {
      const seo = await buildTagSeo({ name: "Popularno", slug: "popularno", domain: "service" }, fakeReq());
      assert.match(seo.title, /^#Popularno/);
    });
  });

  describe("description fallback chain", () => {
    it("buildProductSeo prefers kratakOpis over dugiOpisTekst", async () => {
      const seo = await buildProductSeo({ naziv: "X", slug: "x", kratakOpis: "Kratak", dugiOpisTekst: "Dugi" }, fakeReq());
      assert.equal(seo.description, "Kratak");
    });

    it("buildProductSeo falls back to dugiOpisTekst when kratakOpis is missing", async () => {
      const seo = await buildProductSeo({ naziv: "X", slug: "x", kratakOpis: "", dugiOpisTekst: "Dugi opis proizvoda" }, fakeReq());
      assert.equal(seo.description, "Dugi opis proizvoda");
    });

    it("falls back to the site's default description as a last resort", async () => {
      const seo = await buildProductSeo({ naziv: "X", slug: "x" }, fakeReq(), { defaultDescription: "Default opis sajta" });
      assert.equal(seo.description, "Default opis sajta");
    });
  });

  describe("robots/noindex logic", () => {
    it("buildServiceSeo sets noindex when isIndexable is explicitly false", async () => {
      const seo = await buildServiceSeo({ naziv: "X", slug: "x", isIndexable: false }, fakeReq());
      assert.equal(seo.robots, "noindex, follow");
    });

    it("buildServiceSeo indexes by default (isIndexable undefined/true)", async () => {
      const seo = await buildServiceSeo({ naziv: "X", slug: "x" }, fakeReq());
      assert.equal(seo.robots, "index, follow");
    });

    it("buildCategorySeo respects both meta.isActive and isIndexable - noindex if either is false", async () => {
      const inactiveMeta = await buildCategorySeo({ name: "X", slug: "x", domain: "service", meta: { isActive: false } }, fakeReq());
      assert.equal(inactiveMeta.robots, "noindex, follow");

      const notIndexable = await buildCategorySeo({ name: "X", slug: "x", domain: "service", isIndexable: false }, fakeReq());
      assert.equal(notIndexable.robots, "noindex, follow");
    });

    it("buildExpertSeo sets noindex for an inactive expert", async () => {
      const seo = await buildExpertSeo({ firstName: "Ana", lastName: "Anic", slug: "ana", isActive: false }, fakeReq());
      assert.equal(seo.robots, "noindex, follow");
    });

    it("buildPageSeoWithReq respects the explicit noIndex flag", async () => {
      const seo = await buildPageSeoWithReq({ title: "Prodavnica", slug: "/prodavnica", noIndex: true }, fakeReq());
      assert.equal(seo.robots, "noindex, follow");
    });

    it("buildProductSeo and buildPostSeo always index (no draft/inactive concept at the SEO layer for these)", async () => {
      const product = await buildProductSeo({ naziv: "X", slug: "x" }, fakeReq());
      assert.equal(product.robots, "index, follow");
      const post = await buildPostSeo({ naslov: "X", slug: "x" }, fakeReq());
      assert.equal(post.robots, "index, follow");
    });
  });

  describe("image fallback chain", () => {
    it("buildProductSeo uses the product's own image, falling back to the site default", async () => {
      const withImage = await buildProductSeo({ naziv: "X", slug: "x", slika: { url: "/images/products/x.webp" } }, fakeReq());
      assert.equal(withImage.og.image, "/images/products/x.webp");

      const withoutImage = await buildProductSeo({ naziv: "X", slug: "x" }, fakeReq(), { defaultImage: "/images/site/og.webp" });
      assert.equal(withoutImage.og.image, "/images/site/og.webp");
    });
  });

  describe("post-specific: article metadata and keywords", () => {
    it("includes article publishedTime/author/section under og.article", async () => {
      const seo = await buildPostSeo(
        { naslov: "Naslov", slug: "naslov", datumObjave: "01.01.2026.", autor: { ime: "Ana Anic" }, kategorije: ["Nega lica"] },
        fakeReq()
      );
      assert.equal(seo.og.article.publishedTime, "01.01.2026.");
      assert.equal(seo.og.article.author, "Ana Anic");
      assert.equal(seo.og.article.section, "Nega lica");
    });

    it("joins keyword arrays into a comma-separated meta.keywords string", async () => {
      const seo = await buildPostSeo({ naslov: "X", slug: "x", seoKljucneReci: ["nega", "koza", "tretman"] }, fakeReq());
      assert.equal(seo.meta.keywords, "nega, koza, tretman");
    });

    it("produces an empty keywords string (not 'undefined') when there are none", async () => {
      const seo = await buildProductSeo({ naziv: "X", slug: "x" }, fakeReq());
      assert.equal(seo.meta.keywords, "");
    });
  });

  describe("Twitter card type varies by whether there's a real image", () => {
    it("uses summary_large_image for entities with photos (product/service/post/expert)", async () => {
      const seo = await buildProductSeo({ naziv: "X", slug: "x" }, fakeReq());
      assert.equal(seo.twitter.card, "summary_large_image");
    });

    it("uses plain summary for entities without photos (category/tag/generic page)", async () => {
      const seo = await buildTagSeo({ name: "X", slug: "x", domain: "service" }, fakeReq());
      assert.equal(seo.twitter.card, "summary");
    });
  });

  describe("FAQPage structured data (Google FAQ rich results)", () => {
    function findFaqPage(jsonLd) {
      return (jsonLd || []).find((node) => node["@type"] === "FAQPage");
    }

    it("buildServiceSeo emits a FAQPage node from service.faq ({pitanje, odgovor} pairs)", async () => {
      const seo = await buildServiceSeo(
        { naziv: "Masaza", slug: "masaza", faq: [{ pitanje: "Koliko traje?", odgovor: "60 minuta." }] },
        fakeReq()
      );
      const faqPage = findFaqPage(seo.jsonLd);
      assert.ok(faqPage, "expected a FAQPage node in jsonLd");
      assert.equal(faqPage.mainEntity[0].name, "Koliko traje?");
      assert.equal(faqPage.mainEntity[0].acceptedAnswer.text, "60 minuta.");
    });

    it("buildServiceSeo omits the FAQPage node entirely when the service has no faq", async () => {
      const seo = await buildServiceSeo({ naziv: "Masaza", slug: "masaza", faq: [] }, fakeReq());
      assert.equal(findFaqPage(seo.jsonLd), undefined);
    });

    it("buildProductSeo emits a FAQPage node from product.faq", async () => {
      const seo = await buildProductSeo(
        { naziv: "Krema", slug: "krema", faq: [{ pitanje: "Za koji tip kože?", odgovor: "Za sve tipove." }] },
        fakeReq()
      );
      const faqPage = findFaqPage(seo.jsonLd);
      assert.ok(faqPage);
      assert.equal(faqPage.mainEntity[0].name, "Za koji tip kože?");
    });

    it("buildCategorySeo emits a FAQPage node from a faq content block, when the category has one", async () => {
      const seo = await buildCategorySeo(
        {
          name: "HL/Skin",
          slug: "hl-skin",
          domain: "product",
          content: [
            {
              type: "faq",
              order: 1,
              faqItems: [{ question: "Da li je pogodno za sve tipove kože?", answer: "Da." }],
            },
          ],
        },
        fakeReq()
      );
      const faqPage = findFaqPage(seo.jsonLd);
      assert.ok(faqPage, "expected a FAQPage node built from the category's content blocks");
      assert.equal(faqPage.mainEntity[0].name, "Da li je pogodno za sve tipove kože?");
    });

    it("buildCategorySeo omits the FAQPage node for an ordinary category with no content blocks", async () => {
      const seo = await buildCategorySeo({ name: "Analiza kože", slug: "analiza-koze", domain: "product" }, fakeReq());
      assert.equal(findFaqPage(seo.jsonLd), undefined);
    });

    it("buildCategorySeo still includes a BreadcrumbList even without FAQ content", async () => {
      const seo = await buildCategorySeo({ name: "Analiza kože", slug: "analiza-koze", domain: "product" }, fakeReq());
      assert.ok(seo.jsonLd.some((node) => node["@type"] === "BreadcrumbList"));
    });
  });
});
describe("SEO builders - brend, povraćaj, dostava i cene usluga", () => {
  const base = { naziv: "X", slug: "x", varijante: [{ naziv: "A", cena: 100, naStanju: true }] };
  const productNode = (seo) => seo.jsonLd.find((n) => n["@type"] === "Product");

  it("uses the product's own brand and omits it when unknown", async () => {
    const withBrand = await buildProductSeo({ ...base, brend: "Herbalife" }, fakeReq());
    assert.equal(productNode(withBrand).brand.name, "Herbalife");
    const without = await buildProductSeo(base, fakeReq());
    assert.equal(productNode(without).brand, undefined);
  });

  it("adds the 14-day return policy, and shipping only for regular delivery", async () => {
    const regular = productNode(await buildProductSeo({ ...base, redovnaDostava: true }, fakeReq())).offers[0];
    assert.equal(regular.hasMerchantReturnPolicy.merchantReturnDays, 14);
    assert.equal(typeof regular.shippingDetails.shippingRate.value, "number");
    const freight = productNode(await buildProductSeo({ ...base, redovnaDostava: false }, fakeReq())).offers[0];
    assert.equal(freight.shippingDetails, undefined);
  });

  it("emits service offers from the real public mapper output", async () => {
    const service = mapServiceForPublicDetail({
      _id: "1", name: "Masaza", slug: "masaza",
      packages: [{ name: "1x", sessions: 1, duration: 60, totalPrice: 3000, isActive: true }],
    });
    const seo = await buildServiceSeo(service, fakeReq());
    const node = seo.jsonLd.find((n) => n["@type"] === "Service");
    assert.equal(node.offers[0].price, 3000);
  });
});

describe("SEO builders - cena na upit", () => {
  it("never publishes the placeholder price of a price-on-request product", async () => {
    const seo = await buildProductSeo({ naziv: "X", slug: "x", naUpit: true, varijante: [{ naziv: "A", cena: 12345, naStanju: false }] }, fakeReq());
    assert.ok(!JSON.stringify(seo.jsonLd).includes("12345"));
    assert.equal(seo.jsonLd.find((n) => n["@type"] === "Product"), undefined);
  });
});
