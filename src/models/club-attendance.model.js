import { Schema, model } from "mongoose";

// One visit taken off a payment. A mistake is voided, never deleted, so the trail stays.
const ClubAttendanceSchema = new Schema(
  {
    card: { type: Schema.Types.ObjectId, ref: "ClubCard", required: true },
    payment: { type: Schema.Types.ObjectId, ref: "ClubPayment", required: true },
    // set when the visit was recorded from an event sign-up
    session: { type: Schema.Types.ObjectId, ref: "ClubSession", default: null },
    attendedAt: { type: Date, default: Date.now },
    recordedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    voidedAt: { type: Date, default: null },
    voidedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

ClubAttendanceSchema.index({ card: 1, attendedAt: -1 });

export default model("ClubAttendance", ClubAttendanceSchema);
