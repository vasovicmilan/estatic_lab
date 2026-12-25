import mongoose from "mongoose";
import ImageSchema from "./schemas/image.schema.js";

const { Schema } = mongoose;

export const CLUB_EVENT_TYPES = ["redovni", "poseban"];
export const CLUB_EVENT_VISIBILITY = ["public", "members"];

const ClubEventSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    slug: { type: String, required: true, unique: true, trim: true },
    type: { type: String, enum: CLUB_EVENT_TYPES, default: "redovni" },
    visibility: { type: String, enum: CLUB_EVENT_VISIBILITY, default: "public" },
    category: { type: Schema.Types.ObjectId, ref: "Category", default: null },
    shortDescription: { type: String, trim: true, maxlength: 250, default: "" },
    description: { type: String, trim: true, maxlength: 5000, default: "" },
    coverImage: { type: ImageSchema, default: null },
    durationMinutes: { type: Number, required: true, min: 15, max: 1440, default: 60 },
    capacity: { type: Number, required: true, min: 1, max: 1000, default: 10 },
    price: { type: Number, min: 0, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export default mongoose.model("ClubEvent", ClubEventSchema);
