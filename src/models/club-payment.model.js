import { Schema, model } from "mongoose";

export const CLUB_PAYMENT_METHODS = ["cash", "card", "bank"];

// Money received outside the system (there is no online payment) and the visits it bought.
// The plan's name, price and visit count are frozen here, so editing a plan never changes history.
const ClubPaymentSchema = new Schema(
  {
    card: { type: Schema.Types.ObjectId, ref: "ClubCard", required: true, index: true },
    plan: { type: Schema.Types.ObjectId, ref: "ClubPlan", required: true },
    planName: { type: String, required: true },
    visitsTotal: { type: Number, required: true, min: 1 },
    visitsUsed: { type: Number, default: 0, min: 0 },
    amountPaid: { type: Number, required: true, min: 0 },
    method: { type: String, enum: CLUB_PAYMENT_METHODS, default: "cash" },
    paidAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, default: null },
    status: { type: String, enum: ["active", "cancelled"], default: "active" },
    recordedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

ClubPaymentSchema.index({ paidAt: -1 });

export default model("ClubPayment", ClubPaymentSchema);
