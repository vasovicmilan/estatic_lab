import { formatDateTime } from "../utils/date.time.util.js";
import { formatPrice, formatMoney, strikeOldPrice } from "../utils/price.util.js";
import { formatEur, formatEurRange } from "../utils/eur-price.util.js";
import { renderContentBlocks, contentBlocksToPlainText } from "../utils/content-blocks.util.js";
import { formatImage } from "../utils/image-format.util.js";
import { MEASUREMENTS, sizeRank, inferProductKind } from "../utils/variation.util.js";

const BADGE_LABELS = {
  none: null,
  featured: "Istaknuto",
  sale: "Na akciji",
};

function translateBadge(badge) {
  return BADGE_LABELS[badge] ?? null;
}

const SHIPPING_CLASS_LABELS = {
  standard: "Redovna pošta",
  freight: "Veliki/težak artikal - cena dostave se procenjuje ručno",
};

function translateShippingClass(shippingClass) {
  return SHIPPING_CLASS_LABELS[shippingClass] || SHIPPING_CLASS_LABELS.standard;
}

function getCategoryNames(product) {
  if (!product.categories || !Array.isArray(product.categories)) return [];
  return product.categories.filter((c) => c && typeof c === "object" && c.name).map((c) => c.name);
}

function getTagNames(product) {
  if (!product.tags || !Array.isArray(product.tags)) return [];
  return product.tags.filter((t) => t && typeof t === "object" && t.name).map((t) => t.name);
}

// optional EUR price next to the range - only when EVERY active variation has one (utils/eur-price.util.js)
function getEurRange(product) {
  if (product.priceOnRequest) return null;
  return formatEurRange((product.variations || []).filter((v) => v.isActive).map((v) => v.priceEur));
}

function getPriceRange(product) {
  if (product.priceOnRequest) return "Cena na upit";
  const prices = (product.variations || []).filter((v) => v.isActive).map((v) => v.price);
  if (!prices.length) return null;
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  return min === max ? formatMoney(min) : `${formatPrice(min)} - ${formatMoney(max)}`;
}

// Same rule as the public post queries (status published + publishedAt not in the
// future). A populated post without a `status` (e.g. a bare ObjectId-shaped stub) is
// treated as not visible - better to hide a link than to leak a draft.
function isPostPubliclyVisible(post) {
  if (post.status !== "published") return false;
  return !post.publishedAt || new Date(post.publishedAt) <= new Date();
}

function getTotalStock(product) {
  return (product.variations || []).reduce((sum, v) => sum + (v.stock || 0), 0);
}

function mapVariations(variations = []) {
  // BUG FIX: this used to just .map() in whatever order the variations
  // array happened to be in (insertion order) - the order/isBest fields
  // were mapped through as redosled/najbolja below, but nothing ever
  // actually sorted by them, so an admin's chosen display order had no
  // visible effect at all. isBest first (an explicit admin call, not
  // inferred from price - see the schema's own comment), then by order
  // ascending, then _id as a final stable tiebreaker so two variations
  // tied on both never silently swap position between renders.
  const sorted = [...variations].sort((a, b) => {
    if (a.isBest !== b.isBest) return a.isBest ? -1 : 1;
    if ((a.order || 0) !== (b.order || 0)) return (a.order || 0) - (b.order || 0);
    if (sizeRank(a.size) !== sizeRank(b.size)) return sizeRank(a.size) - sizeRank(b.size);
    return String(a._id).localeCompare(String(b._id));
  });
  return sorted.map((v) => ({
    id: v._id?.toString(),
    naziv: v.label,
    velicina: v.size || null,
    boja: v.color || null,
    bojaHex: v.colorHex || null,
    materijal: v.material || null,
    mere: MEASUREMENTS.filter((m) => v[m.name] != null).map((m) => ({ naziv: m.label, vrednost: v[m.name] })),
    sku: v.sku || null,
    cena: v.price,
    staraCena: strikeOldPrice(v.compareAtPrice, v.price) || null,
    cenaEur: formatEur(v.priceEur),
    staraCenaEur: strikeOldPrice(v.compareAtPriceEur, v.priceEur) ? formatEur(v.compareAtPriceEur) : null,
    stanje: v.stock,
    pragNiskogStanja: v.lowStockThreshold,
    naStanju: v.stock > 0,
    slika: formatImage(v.image),
    redosled: v.order,
    najbolja: !!v.isBest,
    aktivna: v.isActive,
  }));
}

export function mapProductsForAdminList(products = []) {
  return products
    .map((product) => {
      if (!product) return null;
      return {
        id: product._id.toString(),
        naziv: product.name,
        slika: formatImage(product.image),
        sku: product.sku,
        slug: product.slug,
        kategorije: getCategoryNames(product),
        cena: getPriceRange(product),
        naUpit: !!product.priceOnRequest,
        poNarudzbini: !!product.madeToOrder,
        stanje: getTotalStock(product),
        brojVarijanti: product.variations?.length || 0,
        oznaka: translateBadge(product.badge),
        aktivan: product.isActive ? "Da" : "Ne",
        kreiran: formatDateTime(product.createdAt),
      };
    })
    .filter(Boolean);
}

export function mapProductForAdminDetail(product) {
  if (!product) return null;

  return {
    id: product._id.toString(),
    naziv: product.name,
    slug: product.slug,
    sku: product.sku,
    kratakOpis: product.shortDescription || "",
    dugiOpis: renderContentBlocks(product.longDescription),
    kategorije: getCategoryNames(product),
    tagovi: getTagNames(product),
    slika: formatImage(product.image),
    galerija: (product.gallery || []).map(formatImage),
    videi: product.videos || [],
    varijante: mapVariations(product.variations),
    stanjeUkupno: getTotalStock(product),
    povezaniProizvodi: (product.relatedProducts || [])
      .filter((p) => p && typeof p === "object" && p.name)
      .map((p) => ({ id: p._id?.toString(), naziv: p.name, slug: p.slug, slika: formatImage(p.image) })),
    uzOvoIde: (product.crossSellProducts || [])
      .filter((p) => p && typeof p === "object" && p.name)
      .map((p) => ({ id: p._id?.toString(), naziv: p.name, slug: p.slug, slika: formatImage(p.image) })),
    povezaneUsluge: (product.relatedServices || [])
      .filter((s) => s && typeof s === "object" && s.name)
      .map((s) => ({ id: s._id?.toString(), naziv: s.name, slug: s.slug, slika: formatImage(s.image) })),
    povezaniPostovi: (product.relatedPosts || [])
      .filter((p) => p && typeof p === "object" && p.title)
      .map((p) => ({ id: p._id?.toString(), naslov: p.title, slug: p.slug, slika: formatImage(p.coverImage) })),
    faq: (product.faq || []).map((f) => ({ pitanje: f.question, odgovor: f.answer })),
    seoKljucneReci: product.seoKeywords || [],
    oznaka: translateBadge(product.badge),
    oznakaRaw: product.badge || "none",
    nacinDostave: translateShippingClass(product.shippingClass),
    nacinDostaveRaw: product.shippingClass || "standard",
    naUpit: !!product.priceOnRequest,
    poNarudzbini: !!product.madeToOrder,
    aktivan: product.isActive,
    vreme: {
      kreiran: formatDateTime(product.createdAt),
      azuriran: formatDateTime(product.updatedAt),
    },
  };
}

// raw-shaped (IDs, not display strings) - used to pre-fill the admin edit form,
// same convention as mapServiceForEdit
export function mapProductForEdit(product) {
  if (!product) return null;

  return {
    id: product._id.toString(),
    name: product.name,
    slug: product.slug,
    sku: product.sku,
    brand: product.brand || "",
    shortDescription: product.shortDescription || "",
    longDescription: product.longDescription || [],
    categories: (product.categories || []).map((c) => c._id?.toString() || c.toString()),
    tags: (product.tags || []).map((t) => t._id?.toString() || t.toString()),
    image: product.image || null,
    gallery: product.gallery || [],
    videos: product.videos || [],
    seoKeywords: product.seoKeywords || [],
    variations: product.variations || [],
    relatedProducts: (product.relatedProducts || []).map((p) => p._id?.toString() || p.toString()),
    crossSellProducts: (product.crossSellProducts || []).map((p) => p._id?.toString() || p.toString()),
    productKind: product.productKind || inferProductKind(product),
    relatedServices: (product.relatedServices || []).map((s) => s._id?.toString() || s.toString()),
    relatedPosts: (product.relatedPosts || []).map((p) => p._id?.toString() || p.toString()),
    faq: product.faq || [],
    badge: product.badge || "none",
    shippingClass: product.shippingClass || "standard",
    priceOnRequest: !!product.priceOnRequest,
    madeToOrder: !!product.madeToOrder,
    isActive: product.isActive,
  };
}

// public listing card - no faq/full gallery, just enough to render a grid
export function mapProductForPublicCard(product) {
  if (!product) return null;

  return {
    id: product._id.toString(),
    naziv: product.name,
    slug: product.slug,
    kratakOpis: product.shortDescription || "",
    slika: formatImage(product.image),
    kategorije: getCategoryNames(product),
    cena: getPriceRange(product),
    cenaEur: getEurRange(product),
    naUpit: !!product.priceOnRequest,
    poNarudzbini: !!product.madeToOrder,
    naStanju: getTotalStock(product) > 0,
    oznaka: translateBadge(product.badge),
    oznakaRaw: product.badge || "none",
  };
}

export function mapProductsForPublic(products = []) {
  return products.map(mapProductForPublicCard).filter(Boolean);
}

export function mapProductForPublicDetail(product) {
  if (!product) return null;

  return {
    id: product._id.toString(),
    naziv: product.name,
    slug: product.slug,
    kratakOpis: product.shortDescription || "",
    dugiOpis: renderContentBlocks(product.longDescription),
    dugiOpisTekst: contentBlocksToPlainText(product.longDescription),
    kategorije: getCategoryNames(product),
    tagovi: getTagNames(product),
    slika: formatImage(product.image),
    galerija: (product.gallery || []).map(formatImage),
    videi: product.videos || [],
    varijante: mapVariations((product.variations || []).filter((v) => v.isActive)),
    // Only publicly visible related entities: an inactive product/service or a draft or
    // scheduled post must never leak its name/slug onto a public page just because an
    // admin linked it (populate pulls the raw document regardless of its state).
    povezaniProizvodi: (product.relatedProducts || [])
      .filter((p) => p && typeof p === "object" && p.name && p.isActive !== false)
      .map((p) => ({ id: p._id?.toString(), naziv: p.name, slug: p.slug, slika: formatImage(p.image) })),
    povezaneUsluge: (product.relatedServices || [])
      .filter((s) => s && typeof s === "object" && s.name && s.isActive !== false)
      .map((s) => ({ id: s._id?.toString(), naziv: s.name, slug: s.slug, slika: formatImage(s.image) })),
    povezaniPostovi: (product.relatedPosts || [])
      .filter((p) => p && typeof p === "object" && p.title && isPostPubliclyVisible(p))
      .map((p) => ({ id: p._id?.toString(), naslov: p.title, slug: p.slug, slika: formatImage(p.coverImage) })),
    faq: (product.faq || []).map((f) => ({ pitanje: f.question, odgovor: f.answer })),
    oznaka: translateBadge(product.badge),
    naUpit: !!product.priceOnRequest,
    poNarudzbini: !!product.madeToOrder,
    brend: product.brand || "",
    redovnaDostava: (product.shippingClass || "standard") === "standard",
  };
}

export function mapProductRaw(product) {
  return product;
}

// Same convention as mapCategoryForSelect/mapResourceForSelect (see category.mapper.js/
// resource.mapper.js) - a minimal {id, naziv} shape for populating a <select>/
// multiselect, used by both product.controller.js (relatedProducts on the product's
// own form) and service.controller.js (relatedProducts on the service form).
export function mapProductForSelect(product) {
  if (!product) return null;
  return {
    id: product._id.toString(),
    naziv: product.name,
  };
}

export function mapProductsForSelect(products = []) {
  return products.map(mapProductForSelect).filter(Boolean);
}

export default {
  mapProductsForAdminList,
  mapProductForAdminDetail,
  mapProductForEdit,
  mapProductForPublicCard,
  mapProductsForPublic,
  mapProductForPublicDetail,
  mapProductRaw,
  mapProductForSelect,
  mapProductsForSelect,
};