import EmployeeTimeOff from "../models/employee-time-off.model.js";

export async function createTimeOff(data) {
  const doc = await EmployeeTimeOff.create(data);
  return doc.toObject();
}

export async function findTimeOffById(id) {
  return EmployeeTimeOff.findById(id).lean();
}

export async function deleteTimeOffById(id) {
  return EmployeeTimeOff.findByIdAndDelete(id).lean();
}

// periods of one employee that overlap [rangeStart, rangeEnd)
export async function findByEmployeeAndRange(employeeId, rangeStart, rangeEnd) {
  return EmployeeTimeOff.find({
    employee: employeeId,
    startTime: { $lt: rangeEnd },
    endTime: { $gt: rangeStart },
  })
    .select("startTime endTime")
    .lean();
}

export async function existsOverlapping(employeeId, startTime, endTime) {
  const hit = await EmployeeTimeOff.exists({
    employee: employeeId,
    startTime: { $lt: endTime },
    endTime: { $gt: startTime },
  });
  return Boolean(hit);
}

// upcoming and running periods (endTime in the future), soonest first. Past periods
// are history nobody needs on the screen; `employeeId` null = everyone (admin view).
export async function findUpcoming({ employeeId = null, now = new Date(), limit = 100 } = {}) {
  const filter = { endTime: { $gt: now } };
  if (employeeId) filter.employee = employeeId;
  return EmployeeTimeOff.find(filter)
    .sort({ startTime: 1 })
    .limit(limit)
    .populate({ path: "employee", populate: { path: "userId", select: "firstName lastName" } })
    .lean();
}

export default {
  createTimeOff,
  findTimeOffById,
  deleteTimeOffById,
  findByEmployeeAndRange,
  existsOverlapping,
  findUpcoming,
};
