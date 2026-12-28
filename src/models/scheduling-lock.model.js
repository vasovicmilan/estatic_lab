import { Schema, model } from "mongoose";

/**
 * One tiny document per schedulable thing (an employee's calendar, a shared resource).
 * It carries no business data. It exists only so that every transaction that books,
 * moves, reassigns or reopens an appointment WRITES to the same document before it
 * checks for overlaps.
 *
 * Why: MongoDB transactions use snapshot isolation. Two concurrent bookings for the same
 * employee at 10:00 and 10:30 each read "no overlap" from their own snapshot and each
 * insert a different document, so neither write conflicts and the unique
 * (employee, startTime) index only catches an identical start time (write skew). When both
 * transactions also $inc the same lock document, the second one gets a WriteConflict,
 * the driver retries it (withTransaction), and on the retry it sees the first booking.
 *
 * The "day" lock covers unassigned appointments: they belong to no employee, so two of them would
 * otherwise share no lock at all and could both take the last free seat of a term.
 */
const SchedulingLockSchema = new Schema(
  {
    _id: { type: String }, // "employee:<id>" | "resource:<id>" | "day:<YYYY-MM-DD>"
    version: { type: Number, default: 0 },
  },
  { versionKey: false }
);

export default model("SchedulingLock", SchedulingLockSchema);
