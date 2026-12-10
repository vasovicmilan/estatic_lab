import { BUSINESS } from "../../config/business.config.js";
import { truncate, escape, buildCanonical, buildBreadcrumbJsonLd, buildAggregateRatingJsonLd, buildReviewJsonLd, buildFaqPageJsonLd } from "../utils.seo.js";
import { getCurrency, getShopPolicy } from "../../config/runtime-settings.cache.js";

// Mora da prati Uslove korišćenja (site-content-defaults.js, čl. 9): 14 dana, povratnu dostavu plaća kupac.
function buildReturnPolicy(country) {
  return {
    "@type": "MerchantReturnPolicy",
    applicableCountry: country,
    returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow",
    merchantReturnDays: 14,
    returnMethod: "https://schema.org/ReturnByMail",
    returnFees: "https://schema.org/ReturnFeesCustomerResponsibility",
  };
}

// Samo za redovnu dostavu (ista fiksna cena kao u korpi); za kabaste artikle cena se procenjuje ručno.
function buildShippingDetails(country) {
  const price = getShopPolicy().defaultShippingPrice;
  if (typeof price !== "number") return undefined;
  return {
    "@type": "OfferShippingDetails",
    shippingRate: { "@type": "MonetaryAmount", value: price, currency: getCurrency().code },
    shippingDestination: { "@type": "DefinedRegion", addressCountry: country },
  };
}

// One Offer per active variation, carrying each variation's own price/sku/stock -
// this is what lets Google (and price-aware AI answer engines) show real
// availability instead of guessing "in stock" from page text.
function buildProductOffers(product, canonical) {
  const variants = (product.varijante || []).filter((v) => v.aktivna !== false && typeof v.cena === "number");
  if (variants.length === 0) return undefined;
  const country = BUSINESS.address?.addressCountry || "RS";
  const returnPolicy = buildReturnPolicy(country);
  const shipping = product.redovnaDostava ? buildShippingDetails(country) : undefined;
  return variants.map((v) => ({
    "@type": "Offer",
    name: v.naziv,
    ...(v.sku ? { sku: v.sku } : {}),
    url: canonical,
    priceCurrency: getCurrency().code,
    price: v.cena,
    availability: v.naStanju ? "https://schema.org/InStock" : product.poNarudzbini ? "https://schema.org/BackOrder" : "https://schema.org/OutOfStock",
    hasMerchantReturnPolicy: returnPolicy,
    ...(shipping ? { shippingDetails: shipping } : {}),
  }));
}

function buildProductJsonLd(product, canonical, imageUrl, siteName) {
  // "Cena na upit": cena u varijanti je samo interna (placeholder), pa se ne sme objaviti
  const offers = product.naUpit ? undefined : buildProductOffers(product, canonical);
  const aggregateRating = buildAggregateRatingJsonLd(product.ratingSummary);
  const review = buildReviewJsonLd(product.recenzije);
  // Google traži offers, review ili aggregateRating - bez ijednog bi Product bio neispravan
  if (product.naUpit && !aggregateRating && !review) return null;

  return {
    "@context": "https://schema.org",
    "@type": "Product",
    "@id": canonical,
    name: product.naziv,
    description: truncate(product.kratakOpis || product.dugiOpisTekst || "", 300),
    image: imageUrl,
    ...(product.sku ? { sku: product.sku } : {}),
    ...(product.brend ? { brand: { "@type": "Brand", name: product.brend } } : {}),
    ...(offers ? { offers } : {}),
    ...(aggregateRating ? { aggregateRating } : {}),
    ...(review ? { review } : {}),
  };
}

export async function buildProductSeo(product, req, siteConfig = {}) {
  const siteName = siteConfig.siteName || BUSINESS.name;
  const defaultImage = siteConfig.defaultImage || "/images/site/default-og.webp";
  const title = product.naziv ? `${escape(product.naziv)} | ${siteName}` : siteName;
  const description = truncate(product.kratakOpis || product.dugiOpisTekst || siteConfig.defaultDescription || "");
  const canonical = buildCanonical(req, `/prodavnica/${product.slug}`);
  const imageUrl = product.slika?.url || defaultImage;

  const breadcrumb = buildBreadcrumbJsonLd([
    { name: "Početna", url: buildCanonical(req, "/") },
    { name: "Prodavnica", url: buildCanonical(req, "/prodavnica") },
    { name: product.naziv, url: canonical },
  ]);
  const faqPage = buildFaqPageJsonLd(product.faq);
  const jsonLd = [buildProductJsonLd(product, canonical, imageUrl, siteName), faqPage, breadcrumb].filter(Boolean);

  return {
    title,
    description,
    canonical,
    robots: "index, follow",
    jsonLd,
    meta: { keywords: (product.seoKljucneReci || []).join(", ") },
    og: { title, description, url: canonical, type: "product", image: imageUrl, site_name: siteName },
    twitter: { card: "summary_large_image", title, description, image: imageUrl },
  };
}

export default { buildProductSeo };