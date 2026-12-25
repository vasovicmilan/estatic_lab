import mongoose from "mongoose";

const { Schema } = mongoose;

const ClubSessionSchema = new Schema(
  {
    event: { type: Schema.Types.ObjectId, ref: "ClubEvent", required: true },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    capacity: { type: Number, required: true, min: 1 },
    registeredCount: { type: Number, default: 0, min: 0 },
    host: { type: String, trim: true, maxlength: 100, default: "" },
    status: { type: String, enum: ["scheduled", "cancelled"], default: "scheduled" },
  },
  { timestamps: true }
);

ClubSessionSchema.index({ status: 1, startsAt: 1 });
ClubSessionSchema.index({ event: 1, startsAt: 1 });

export default mongoose.model("ClubSession", ClubSessionSchema);
