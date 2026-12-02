import { Schema, model } from "mongoose";

const CommissionEntrySchema = new Schema(
  {
    earnerType: {
      type: String,
      enum: ["employee", "partner"],
      required: true,
      index: true,
    },
    // exactly one of these two is set, matching earnerType - the same
    // one-of-several-refs pattern already used for CouponUsageSchema's
    // appointment/packagePurchase/order targets
    employee: {
      type: Schema.Types.ObjectId,
      ref: "Employee",
      default: null,
    },
    // frozen at creation time (from Appointment.employeeSnapshot, since that's who
    // actually performed the work this commission is for) - only set when
    // earnerType is "employee". Same reasoning as Appointment.contactSnapshot: the
    // Employee document can later be deleted (see employee.service.js's
    // deleteEmployeeById), but a financial record must stay readable forever.
    employeeSnapshot: {
      name: { type: String, default: null },
    },
    partner: {
      type: Schema.Types.ObjectId,
      ref: "Partner",
      default: null,
    },

    sourceType: {
      type: String,
      enum: ["appointment", "order", "package_purchase"],
      required: true,
    },
    // exactly one of these three is set, matching sourceType
    appointment: {
      type: Schema.Types.ObjectId,
      ref: "Appointment",
      default: null,
    },
    order: {
      type: Schema.Types.ObjectId,
      ref: "Order",
      default: null,
    },
    packagePurchase: {
      type: Schema.Types.ObjectId,
      ref: "PackagePurchase",
      default: null,
    },

    // the value the commission was calculated against - the discounted price for
    // a partner-referred sale, the service/order value for an employee's own cut
    baseValue: {
      type: Number,
      required: true,
      min: 0,
    },
    rate: {
      type: Number,
      required: true,
      min: 0,
      max: 100,
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },

    status: {
      type: String,
      enum: ["pending", "earned", "reversed"],
      default: "pending",
      index: true,
    },
    earnedAt: { type: Date, default: null },
    reversedAt: { type: Date, default: null },
    reversalReason: { type: String, trim: true },
  },
  { timestamps: true }
);

CommissionEntrySchema.index({ employee: 1, status: 1 });
CommissionEntrySchema.index({ partner: 1, status: 1 });

// One commission per (source, earner type): the "was it already recorded?" count-then-insert in
// commission.service.js is not safe on its own against two racing "completed" events (or two
// processes), which would have credited the same money twice. An appointment can legitimately
// have one employee entry AND one partner entry, hence earnerType in the key. Partial indexes,
// because each entry has exactly one of the three source fields.
CommissionEntrySchema.index(
  { sourceType: 1, appointment: 1, earnerType: 1 },
  { unique: true, partialFilterExpression: { appointment: { $type: "objectId" } }, name: "uniq_commission_appointment_earner" }
);
CommissionEntrySchema.index(
  { sourceType: 1, order: 1, earnerType: 1 },
  { unique: true, partialFilterExpression: { order: { $type: "objectId" } }, name: "uniq_commission_order_earner" }
);
CommissionEntrySchema.index(
  { sourceType: 1, packagePurchase: 1, earnerType: 1 },
  { unique: true, partialFilterExpression: { packagePurchase: { $type: "objectId" } }, name: "uniq_commission_package_earner" }
);

export default model("CommissionEntry", CommissionEntrySchema);