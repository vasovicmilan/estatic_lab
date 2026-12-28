import { escapeRegex } from "../utils/regex.util.js";
import Employee from "../models/employee.model.js";
import User from "../models/user.model.js";
import { buildEmployeeFilter } from "./filters/employee.filter.js";
import { resolveLimit, resolveSkip, buildPaginationMeta } from "../utils/pagination.util.js";

function applyPopulate(query, populateFields = []) {
  for (const field of populateFields) {
    query = query.populate(field);
  }
  return query;
}

export async function createEmployee(data, { session } = {}) {
  const [employee] = await Employee.create([data], { session });
  return employee;
}

export async function findAllEmployeeUserIds({ session } = {}) {
  const employees = await Employee.find({}).select("userId").session(session || null).lean();
  return employees.map((e) => e.userId.toString());
}

export async function findEmployeeById(id, { populateFields = [], session } = {}) {
  let query = Employee.findById(id).session(session || null);
  query = applyPopulate(query, populateFields);
  return query.lean();
}

export async function findEmployeeByUserId(userId, { populateFields = [], session } = {}) {
  let query = Employee.findOne({ userId }).session(session || null);
  query = applyPopulate(query, populateFields);
  return query.lean();
}

// used by the availability engine to find every employee who can perform a given
// service, and by the admin appointment-assignment dropdown (which passes
// populateFields to get display names)
export async function findEmployeesByService(serviceId, { onlyActive = true, populateFields = [], session } = {}) {
  const filter = { services: serviceId };
  if (onlyActive) filter.isActive = true;
  let query = Employee.find(filter).session(session || null);
  query = applyPopulate(query, populateFields);
  return query.lean();
}

export async function findEmployees({
  limit = 20,
  page = 1,
  filters = {},
  populateFields = [{ path: "userId", select: "firstName lastName email phone" }],
  sort = { createdAt: -1, _id: -1 },
  session,
} = {}) {
  // `search` isn't a field on Employee itself - name/email live on the
  // populated User (see userId ref above) - so resolve it to a set of
  // matching userIds first, then filter Employee by that set.
  const { search, ...restFilters } = filters;
  let resolvedFilters = restFilters;
  if (search) {
    const matchingUsers = await User.find({
      $or: [
        { firstName: { $regex: escapeRegex(search), $options: "i" } },
        { lastName: { $regex: escapeRegex(search), $options: "i" } },
        { email: { $regex: escapeRegex(search), $options: "i" } },
      ],
    })
      .select("_id")
      .session(session || null)
      .lean();
    resolvedFilters = { ...restFilters, userId: { $in: matchingUsers.map((u) => u._id) } };
  }

  const filter = buildEmployeeFilter(resolvedFilters);
  const resolvedLimit = resolveLimit(limit);
  const skip = resolveSkip(page, resolvedLimit);

  let query = Employee.find(filter)
    .sort(sort)
    .skip(skip)
    .limit(resolvedLimit)
    .session(session || null);
  query = applyPopulate(query, populateFields);

  const [data, total] = await Promise.all([
    query.lean(),
    Employee.countDocuments(filter).session(session || null),
  ]);

  return { data, ...buildPaginationMeta({ total, page, limit }) };
}

export async function updateEmployeeById(id, updateData, { session } = {}) {
  return Employee.findByIdAndUpdate(id, updateData, { returnDocument: "after", runValidators: true, session }).lean();
}

export async function deleteEmployeeById(id, { session } = {}) {
  return Employee.findByIdAndDelete(id, { session }).lean();
}

export async function countEmployees(filters = {}, { session } = {}) {
  return Employee.countDocuments(buildEmployeeFilter(filters)).session(session || null);
}

// Called when a Service is deleted - Employee.services[] is current "who can perform
// this" configuration, not a promise to anyone, so it's safe to auto-clean rather
// than block the Service deletion on it.
export async function pullServiceFromAllEmployees(serviceId, { session } = {}) {
  return Employee.updateMany({ services: serviceId }, { $pull: { services: serviceId } }, { session });
}

// Lean workingHours-only projection for employee.service.js's aggregate business
// hours derivation (feeds the site-wide Organization JSON-LD) - no need for full
// employee documents just to read everyone's schedule.
export async function findActiveEmployeesWorkingHours() {
  return Employee.find({ isActive: true }, { workingHours: 1 }).lean();
}

// Used by jobs/sredime-jobs.js - only employees who actually have a feed
// configured are worth a network round trip on every cron tick. $nin: [null, ""]
// covers both "never set" (null default) and an accidentally-saved empty string.
export async function findEmployeesWithSredimeIcsUrl() {
  return Employee.find({ sredimeIcsUrl: { $nin: [null, ""] } }, { sredimeIcsUrl: 1 }).lean();
}

export async function findActiveEmployeeUserIds() {
  const employees = await Employee.find({ isActive: true }).select("userId").lean();
  return employees.map((e) => String(e.userId));
}

export default {
  findActiveEmployeeUserIds,
  createEmployee,
  findAllEmployeeUserIds,
  findEmployeeById,
  findEmployeeByUserId,
  findEmployeesByService,
  findEmployees,
  updateEmployeeById,
  deleteEmployeeById,
  countEmployees,
  pullServiceFromAllEmployees,
  findActiveEmployeesWorkingHours,
  findEmployeesWithSredimeIcsUrl,
}