import { Schema, model } from "mongoose";

export const CLUB_CARD_STATUSES = ["active", "paused"];

// One card per user. Payments and visits hang off the card. The person's name, email and phone are
// read from the user (populate) - nothing about them is copied here.
const ClubCardSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    number: { type: String, required: true, unique: true, uppercase: true, trim: true },
    status: { type: String, enum: CLUB_CARD_STATUSES, default: "active", index: true },
    notes: { type: String, default: "", trim: true, maxlength: 300 },
    // the trainer or member who brought this person in ("čiji je")
    referredBy: { type: Schema.Types.ObjectId, ref: "User", default: null, index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

export default model("ClubCard", ClubCardSchema);
