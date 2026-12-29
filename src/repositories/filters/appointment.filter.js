import { escapeRegex } from "../../utils/regex.util.js";

/**
 * Builds the Mongo filter object for Appointment list queries.
 *
 * Role-scoping lives here (not ad hoc in the service) because "what can this role see"
 * is a query-shape concern: an employee needs appointments where they're the assigned
 * OR chosen therapist, OR appointments still unassigned - that's filter logic, not
 * business logic, so it belongs next to the other filter builders.
 */
export function buildAppointmentFilter({
  search = "",
  userId = null,
  employeeId = null,
  serviceId = null,
  packagePurchaseId = null,
  status = null,
  statusIn = null,
  dateFrom = null,
  dateTo = null,
  unassignedOnly = false,
  unclosedOnly = false,
} = {}) {
  const filter = {};

  if (userId) filter.user = userId;

  if (employeeId) {
    filter.$or = [{ employee: employeeId }, { assignedTo: employeeId }];
  }

  if (unassignedOnly) {
    filter.employee = null;
    filter.assignedTo = null;
    filter.status = "pending";
  }

  if (serviceId) filter.service = serviceId;

  if (packagePurchaseId) filter.packagePurchase = packagePurchaseId;

  if (status) filter.status = status;
  if (statusIn) filter.status = { $in: statusIn };

  // the visit is over, but nobody marked it completed, no-show or cancelled
  if (unclosedOnly) {
    filter.status = { $in: ["pending", "confirmed"] };
    filter.endTime = { $lt: new Date() };
  }

  if (dateFrom || dateTo) {
    filter.startTime = {};
    if (dateFrom) filter.startTime.$gte = dateFrom;
    if (dateTo) filter.startTime.$lt = dateTo;
  }

  if (search) {
    // matches against the contact snapshot, since appointments aren't always tied to a
    // fully-populated user record worth regex-searching through a $lookup
    const matches = [
      { "contactSnapshot.firstName": { $regex: escapeRegex(search), $options: "i" } },
      { "contactSnapshot.lastName": { $regex: escapeRegex(search), $options: "i" } },
      { "contactSnapshot.email": { $regex: escapeRegex(search), $options: "i" } },
    ];
    // search narrows the employee scope above - it must never be OR-ed into it
    if (filter.$or) filter.$and = [{ $or: matches }];
    else filter.$or = matches;
  }

  return filter;
}
