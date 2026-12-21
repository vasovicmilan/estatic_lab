import { Schema, model } from "mongoose";
import ImageSchema from "./schemas/image.schema.js";
import VideoSchema from "./schemas/video.schema.js";
import FAQSchema from "./schemas/faq.schema.js";

const PackageItemSchema = new Schema(
  {
    service: {
      type: Schema.Types.ObjectId,
      ref: "Service",
      required: true,
    },
    servicePackageId: {
      type: Schema.Types.ObjectId,
      required: true,
    },
    sessions: {
      type: Number,
      required: true,
      min: 1,
      default: 1,
    },
  },
  { _id: false }
);

const PackageSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },

    description: { type: String, required: true },
    shortDescription: { type: String, trim: true },

    items: {
      type: [PackageItemSchema],
      validate: {
        validator: (v) => v && v.length > 0,
        message: "Paket mora sadržati bar jednu uslugu.",
      },
    },

    totalPrice: { type: Number, required: true, min: 0 },
    basePrice: { type: Number, min: 0 },
    // optional EUR price shown next to totalPrice/basePrice - presentation only, see utils/eur-price.util.js
    totalPriceEur: { type: Number, min: 0, default: null, set: (v) => (v === "" ? null : v) },
    basePriceEur: { type: Number, min: 0, default: null, set: (v) => (v === "" ? null : v) },
    totalDuration: { type: Number, min: 0 },

    badge: { type: String, trim: true },
    isBest: { type: Boolean, default: false },
    order: { type: Number, default: 0 },

    image: ImageSchema,
    gallery: [ImageSchema],
    videos: [VideoSchema],

    seoKeywords: [String],
    // Opcioni SEO naslov/opis za Google rezultat. Prazno = naslov se gradi od naziva
    // ("{naziv} | {sajt}"), opis od kratkog opisa. Postavlja se u admin SEO formi.
    seoTitle: { type: String, trim: true, maxlength: 70, default: "" },
    seoDescription: { type: String, trim: true, maxlength: 170, default: "" },

    categories: [{ type: Schema.Types.ObjectId, ref: "Category" }],
    tags: [{ type: Schema.Types.ObjectId, ref: "Tag" }],

    faq: [FAQSchema],

    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true }
);

PackageSchema.index({ categories: 1 });
PackageSchema.index({ tags: 1 });
PackageSchema.index({ "items.service": 1 });
PackageSchema.index({ "items.servicePackageId": 1 });

export default model("Package", PackageSchema);