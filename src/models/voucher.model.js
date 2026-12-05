import { Schema, model } from "mongoose";

// What the voucher is worth: "service" = free treatment(s) (a single-use 100% coupon on the chosen
// services), "amount" = a sum of money that can be spent over several bookings (a coupon with a balance).
export const VOUCHER_KINDS = ["service", "amount"];
export const VOUCHER_STATUSES = ["active", "cancelled"];

// A voucher is a thin record on top of a single-use Coupon (origin "voucher"): the coupon does all the
// discounting, this document keeps who it was issued to, what was paid for it and the email trail.
// The admin issues it AFTER the money has been received in the real world (cash, card terminal,
// bank transfer) - there is no online payment, same as for package purchases.
const VoucherSchema = new Schema(
  {
    coupon: { type: Schema.Types.ObjectId, ref: "Coupon", required: true, unique: true },
    // copy of coupon.code so the list and the email never depend on the coupon still being around
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },

    kind: { type: String, enum: VOUCHER_KINDS, required: true },
    // kind "service": the services the voucher covers (one of them is picked at booking)
    services: [{ type: Schema.Types.ObjectId, ref: "Service" }],
    // kind "amount": value of the voucher in RSD; for "service" this stays null
    amount: { type: Number, default: null, min: 0 },
    // human-readable summary frozen at issue time, e.g. "Relaks masaža 60 min" or "5.000 RSD"
    label: { type: String, required: true, trim: true, maxlength: 200 },

    recipientEmail: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
    recipientName: { type: String, default: "", trim: true, maxlength: 80 },
    buyerName: { type: String, default: "", trim: true, maxlength: 80 },
    message: { type: String, default: "", trim: true, maxlength: 300 }, // optional personal line shown in the email

    // what was actually paid for it (0 = a gift from the salon, not a sale). Reports count this as
    // money taken in on the day the voucher was issued - see business-report.repository.js.
    amountPaid: { type: Number, required: true, min: 0, default: 0 },
    paymentNote: { type: String, default: "", trim: true, maxlength: 200 },

    validUntil: { type: Date, required: true },

    status: { type: String, enum: VOUCHER_STATUSES, default: "active", index: true },
    cancelledAt: { type: Date, default: null },
    cancelledBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    cancelNote: { type: String, default: "", trim: true, maxlength: 200 },

    sentAt: { type: Date, default: null },
    sendCount: { type: Number, default: 0, min: 0 },

    createdBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

VoucherSchema.index({ createdAt: -1 });
VoucherSchema.index({ recipientEmail: 1 });

export default model("Voucher", VoucherSchema);
