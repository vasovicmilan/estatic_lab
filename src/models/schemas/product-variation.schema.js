import { Schema } from "mongoose";
import ImageSchema from "./image.schema.js";
import { HEX_COLOR, composeVariationLabel } from "../../utils/variation.util.js";

/**
 * A purchasable variant of a Product - one size/color combination of a garment. All apparel fields
 * are optional (bags, universal items...). `label` is what gets snapshotted onto Order items; it is
 * composed from size and color (see utils/variation.util.js), so it never has to be typed by hand.
 */
const measurement = () => ({ type: Number, min: 0, default: null, set: (v) => (v === "" ? null : v) });

const ProductVariationSchema = new Schema(
  {
    label: {
      type: String,
      required: true,
      trim: true,
    },
    size: { type: String, trim: true, default: "" },
    color: { type: String, trim: true, default: "" },
    // swatch shown on the product page; null = only the color name is shown
    colorHex: {
      type: String,
      trim: true,
      lowercase: true,
      default: null,
      set: (v) => (v === "" ? null : v),
      match: [HEX_COLOR, "Nijansa boje mora biti u obliku #rrggbb"],
    },
    material: { type: String, trim: true, default: "" },
    // measurements in cm
    bust: measurement(),
    waist: measurement(),
    hips: measurement(),
    length: measurement(),
    inseam: measurement(),

    // optional - only needed when a specific variation has its own distinct part/
    // consumable code worth tracking separately from the product's own `sku`
    sku: {
      type: String,
      trim: true,
      default: null,
    },

    price: {
      type: Number,
      required: true,
      min: 0,
    },
    // optional, for showing a struck-through "was" price when discounted - same
    // convention as ServicePackageSchema.basePrice
    compareAtPrice: {
      type: Number,
      min: 0,
    },
    // optional EUR price shown NEXT TO the main one - presentation only, nothing in cart/order/
    // reporting reads it (see utils/eur-price.util.js). Blank -> no EUR price is shown.
    priceEur: {
      type: Number,
      min: 0,
      default: null,
      set: (v) => (v === "" ? null : v),
    },
    compareAtPriceEur: {
      type: Number,
      min: 0,
      default: null,
      set: (v) => (v === "" ? null : v),
    },

    stock: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    // below this quantity, a low-stock Telegram/email alert fires (see product.service.js)
    // - per-variation since a device and a small consumable for it realistically need
    // very different thresholds
    lowStockThreshold: {
      type: Number,
      default: 5,
      min: 0,
    },

    image: {
      type: ImageSchema,
      default: null,
    },

    order: {
      type: Number,
      default: 0,
    },
    // matches ServicePackageSchema's own isBest - an explicit admin flag
    // rather than inferring "best" from price/order, since neither actually
    // means "recommended" (the cheapest variation isn't necessarily the one
    // worth highlighting, and order alone is just display sequence, not a
    // value judgment). Sorting by this - see product.mapper.js's
    // mapVariations - is what makes an admin's "isBest" choice actually
    // surface as "shown first" on the public product page, not just a badge
    // buried wherever it happened to land in insertion order.
    isBest: {
      type: Boolean,
      default: false,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
  },
  { _id: true }
);

ProductVariationSchema.pre("validate", function composeLabel() {
  this.label = composeVariationLabel(this);
});

export default ProductVariationSchema;