import { Schema, model } from "mongoose";

// A club membership plan: a price for a number of visits. A simplified package - no services or variants.
const ClubPlanSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    description: { type: String, default: "", trim: true, maxlength: 1500 },
    price: { type: Number, required: true, min: 0 },
    visits: { type: Number, required: true, min: 1, max: 1000 },
    // null = the visits never expire
    validDays: { type: Number, default: null, min: 1 },
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true }
);

export default model("ClubPlan", ClubPlanSchema);
