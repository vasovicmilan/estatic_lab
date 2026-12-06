// Product kinds and variation helpers (size / color / material / measurements).

// suggestions for the admin - the schema itself stays a free string
export const CLOTHING_SIZES = [
  "Univerzalna", "XS", "S", "M", "L", "XL", "2XL", "3XL", "4XL",
  "XS/S", "S/M", "M/L", "L/XL", "XL/2XL", "2XL/3XL", "3XL/4XL",
  "26", "27", "28", "29", "30", "31", "32", "33", "34", "35",
];
export const SHOE_SIZES = ["36", "37", "38", "39", "40", "41", "42", "43", "44", "45", "46"];
// one ordering for everything that gets sorted by size
export const SIZES = [...CLOTHING_SIZES, ...SHOE_SIZES.filter((s) => !CLOTHING_SIZES.includes(s))];

// A product's "kind" only decides which fields the admin form offers - every kind is stored in the
// same variation fields, so switching kinds never loses data.
export const PRODUCT_KINDS = [
  { value: "apparel", label: "Odeća", hint: "Veličina, boja, materijal i mere", size: true, color: true, material: true, measurements: true, sizes: CLOTHING_SIZES },
  { value: "footwear", label: "Obuća", hint: "Broj i boja", size: true, color: true, material: true, sizes: SHOE_SIZES },
  { value: "accessory", label: "Torbe i dodaci", hint: "Samo boja", color: true, material: true },
  { value: "single", label: "Jedan artikal", hint: "Jedna cena i zalihe", single: true },
  { value: "named", label: "Varijante po nazivu", hint: "Pakovanje, zapremina, model", name: true },
  { value: "equipment", label: "Uređaj ili oprema", hint: "Modeli, cena na upit, dostava", name: true, delivery: true },
];
export const PRODUCT_KIND_VALUES = PRODUCT_KINDS.map((k) => k.value);

/** For products saved before the kind existed. Returns null when there is nothing to go by. */
export function inferProductKind(product = {}) {
  if (product.priceOnRequest || product.shippingClass === "freight") return "equipment";
  const variations = product.variations || [];
  if (!variations.length) return null;
  if (variations.some((v) => v.size)) {
    return variations.every((v) => !v.size || SHOE_SIZES.includes(v.size)) && variations.some((v) => Number(v.size) >= 36) ? "footwear" : "apparel";
  }
  if (variations.some((v) => v.color)) return "accessory";
  if (variations.length === 1 && (!variations[0].label || variations[0].label === "Standard")) return "single";
  return "named";
}

// flat fields on the variation, in centimetres
export const MEASUREMENTS = [
  { name: "bust", label: "Grudi" },
  { name: "waist", label: "Struk" },
  { name: "hips", label: "Kukovi" },
  { name: "length", label: "Dužina" },
  { name: "inseam", label: "Unutrašnja nogavica" },
];

export const HEX_COLOR = /^#[0-9a-f]{6}$/i;

const clean = (value) => String(value ?? "").trim();

/** "M / Crna" when size or color is set, otherwise the typed label, material or "Standard". */
export function composeVariationLabel(variation = {}) {
  const parts = [clean(variation.size), clean(variation.color)].filter(Boolean);
  if (parts.length) return parts.join(" / ");
  return clean(variation.label) || clean(variation.material) || "Standard";
}

export function sizeRank(size) {
  const index = SIZES.indexOf(clean(size));
  return index === -1 ? SIZES.length : index;
}

export default { SIZES, CLOTHING_SIZES, SHOE_SIZES, PRODUCT_KINDS, PRODUCT_KIND_VALUES, inferProductKind, MEASUREMENTS, HEX_COLOR, composeVariationLabel, sizeRank };
