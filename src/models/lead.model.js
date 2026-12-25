import { Schema, model } from "mongoose";

// Same { hash, encrypted } shape as schemas/phone.schema.js, but its own sub-schema: that shared one
// already puts a plain index on `hash`, and a second UNIQUE index on the same key (what "one spin per
// phone" needs) makes MongoDB refuse to build either - the app then fails to start.
const LeadPhoneSchema = new Schema(
  {
    hash: { type: String, required: true },
    encrypted: { type: String, required: true },
  },
  { _id: false }
);

// Everything a wheel can offer under "Šta vas najviše zanima?" - each wheel picks its own subset.
// To add a new option, add one line here.
export const LEAD_SEGMENT_OPTIONS = [
  { value: "usluge", label: "Tretmani i masaže", short: "Tretmani" },
  { value: "kozmetika", label: "Kozmetika i nega", short: "Kozmetika" },
  { value: "dorucak", label: "Zdrav doručak", short: "Zdrav doručak" },
  { value: "merenje", label: "Merenje i analiza kože", short: "Merenje i analiza" },
  { value: "klub", label: "Članstvo i druženje u klubu", short: "Klub" },
  { value: "b2b", label: "Saradnja / poslovna ponuda", short: "Saradnja / B2B" },
];

export const LEAD_SEGMENTS = LEAD_SEGMENT_OPTIONS.map((o) => o.value);

// what a wheel shows when nothing is picked
export const DEFAULT_WHEEL_SEGMENTS = ["usluge", "kozmetika", "b2b"];

// A contact collected through the prize wheel (/tocak) at a fair/event. Separate from
// Contact (an inquiry with a message) and NewsLetter (email-only, opt-in): a lead always
// has name + email + phone, one spin each (unique email and unique phone hash), and
// links to the single-use Coupon it won. Newsletter membership is a separate, optional
// consent (consentMarketing) handled through news-letter.service.js's subscribe().
const LeadSchema = new Schema(
  {
    firstName: { type: String, required: true, trim: true },
    // encrypted ciphertext at rest (same convention as Contact.lastName)
    lastName: { type: String, required: true },
    // jedno vrtenje po emailu / telefonu PO TOČKU - isti kontakt sme da zavrti drugi točak
    // (unique indeksi su (wheel,email) i (wheel,phone.hash), vidi dole). Stari unique indeksi
    // email_1 i phone.hash_1 se skidaju skriptom scripts/migrate-multi-wheel.js; namerno nema obične
    // indekse na istim ključevima - isti ključ sa drugim opcijama Mongo odbija da napravi.
    wheel: { type: Schema.Types.ObjectId, ref: "Wheel", required: true, index: true },
    email: { type: String, required: true, trim: true, lowercase: true },
    // { hash, encrypted } - hash is what makes "one spin per phone" possible
    phone: { type: LeadPhoneSchema, required: true },

    segment: { type: String, enum: LEAD_SEGMENTS, required: true, index: true },
    // which QR/event brought them here, e.g. "sajam-ns-2026"
    source: { type: String, trim: true, default: "tocak", index: true },

    consentContact: { type: Boolean, required: true },
    consentMarketing: { type: Boolean, default: false },

    prize: { type: Schema.Types.ObjectId, ref: "WheelPrize", required: true },
    prizeLabel: { type: String, required: true },
    coupon: { type: Schema.Types.ObjectId, ref: "Coupon", required: true },
    couponCode: { type: String, required: true },
    couponValidUntil: { type: Date, required: true },

    ip: String,
    userAgent: String,
  },
  { timestamps: true }
);

LeadSchema.index({ wheel: 1, email: 1 }, { unique: true });
LeadSchema.index({ wheel: 1, "phone.hash": 1 }, { unique: true });
LeadSchema.index({ createdAt: -1 });

export default model("Lead", LeadSchema);
