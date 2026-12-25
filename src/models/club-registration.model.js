import mongoose from "mongoose";

const { Schema } = mongoose;

export const CLUB_REGISTRATION_STATUSES = ["registered", "attended", "no_show", "cancelled"];

// Contact data is stored on the sign-up itself because a guest has no account. The phone is encrypted
// like everywhere else (phone.util.js).
const ClubRegistrationSchema = new Schema(
  {
    session: { type: Schema.Types.ObjectId, ref: "ClubSession", required: true },
    card: { type: Schema.Types.ObjectId, ref: "ClubCard", default: null },
    user: { type: Schema.Types.ObjectId, ref: "User", default: null },
    firstName: { type: String, required: true, trim: true, maxlength: 50 },
    lastName: { type: String, required: true, trim: true, maxlength: 50 },
    email: { type: String, trim: true, lowercase: true, default: "" },
    phone: { type: Schema.Types.Mixed, default: null },
    status: { type: String, enum: CLUB_REGISTRATION_STATUSES, default: "registered" },
    // false once cancelled, so the same person can sign up again
    active: { type: Boolean, default: true },
    cancelToken: { type: String, required: true, unique: true },
    reminderSentAt: { type: Date, default: null },
    attendance: { type: Schema.Types.ObjectId, ref: "ClubAttendance", default: null },
    amountPaid: { type: Number, min: 0, default: null },
    method: { type: String, default: null },
  },
  { timestamps: true }
);

ClubRegistrationSchema.index({ session: 1, email: 1 }, { unique: true, partialFilterExpression: { active: true, email: { $gt: "" } } });
ClubRegistrationSchema.index({ session: 1, card: 1 }, { unique: true, partialFilterExpression: { active: true, card: { $type: "objectId" } } });
ClubRegistrationSchema.index({ user: 1, status: 1 });

export default mongoose.model("ClubRegistration", ClubRegistrationSchema);
