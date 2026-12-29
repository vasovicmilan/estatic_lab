import { Schema, model } from "mongoose";
import { PAYMENT_SOURCES, PAYMENT_METHOD_LABELS } from "../config/payment.config.js";

/**
 * One movement of money: received from a customer ("payment") or given back ("refund"). Entries are never
 * edited or deleted; a mistake is voided and entered again, so the history always explains the balance.
 * The balance itself is also kept on the paid document (`paidAmount`), written in the same transaction.
 */
const PaymentSchema = new Schema(
  {
    kind: { type: String, enum: ["payment", "refund"], required: true },
    sourceType: { type: String, enum: PAYMENT_SOURCES, required: true },
    source: { type: Schema.Types.ObjectId, required: true },
    waived: { type: Number, min: 0 }, // refund only: the part of it that also lowered what the customer owes
    amount: { type: Number, required: true, min: 0.01 },
    method: { type: String, enum: Object.keys(PAYMENT_METHOD_LABELS), required: true },
    paidAt: { type: Date, required: true },
    note: { type: String, trim: true },
    recordedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },

    voidedAt: { type: Date, default: null },
    voidedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    voidReason: { type: String, trim: true },
  },
  { timestamps: true }
);

PaymentSchema.index({ source: 1, paidAt: 1 });
PaymentSchema.index({ paidAt: 1 }); // business reports read a period at a time

export default model("Payment", PaymentSchema);
