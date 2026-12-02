import { Schema, model } from "mongoose";

// One document = one period in which an employee is NOT available, on top of the
// weekly template in Employee.workingHours. The template says "Monday 09-17";
// this says "but not 12-15 December" (godisnji, bolovanje, sajam...). Entered by
// the employee themself (/moj-nalog/nedostupnost) or by an admin for anyone
// (/admin/nedostupnost), and read by availability.service.js and
// appointment.service.js exactly like any other busy interval - without the
// booking buffer, since it is a hard block, not an appointment.
//
// Never deletes or moves existing appointments: creating a period that overlaps
// booked appointments only WARNS (see employee-time-off.service.js), so nothing
// is cancelled behind anyone's back.
export const TIME_OFF_REASONS = ["godisnji", "bolovanje", "sajam", "obuka", "licno", "ostalo"];

const EmployeeTimeOffSchema = new Schema(
  {
    employee: {
      type: Schema.Types.ObjectId,
      ref: "Employee",
      required: true,
      index: true,
    },

    startTime: { type: Date, required: true },
    endTime: { type: Date, required: true },

    // true for whole-day periods (00:00 of the first day to 24:00 of the last
    // day, Belgrade time); false when the employee is only out for some hours.
    allDay: { type: Boolean, default: true },

    reason: {
      type: String,
      enum: TIME_OFF_REASONS,
      default: "ostalo",
    },

    note: { type: String, trim: true, maxlength: 300, default: null },

    createdBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    createdByRole: { type: String, enum: ["employee", "admin"], default: "employee" },
  },
  { timestamps: true }
);

// the one query availability needs: every period of one employee overlapping a window
EmployeeTimeOffSchema.index({ employee: 1, startTime: 1, endTime: 1 });

export default model("EmployeeTimeOff", EmployeeTimeOffSchema);
