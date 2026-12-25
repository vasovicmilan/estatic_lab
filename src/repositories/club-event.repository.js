import ClubEvent from "../models/club-event.model.js";
import ClubSession from "../models/club-session.model.js";
import ClubRegistration from "../models/club-registration.model.js";

const withCategory = { path: "category", select: "name" };

// ---- events ----

export const findEvents = (filter = {}) => ClubEvent.find(filter).sort({ name: 1, _id: 1 }).populate(withCategory).lean();
export const findEventById = (id) => ClubEvent.findById(id).populate(withCategory).lean();
export const findEventBySlug = (slug) => ClubEvent.findOne({ slug }).populate(withCategory).lean();
export const eventSlugExists = async (slug) => Boolean(await ClubEvent.exists({ slug }));
export const createEvent = async (data) => (await ClubEvent.create(data)).toObject();
export const updateEvent = (id, data) => ClubEvent.findByIdAndUpdate(id, data, { returnDocument: "after", runValidators: true }).lean();

// ---- sessions ----

const withHosts = { path: "hosts", select: "firstName lastName" };

export const createSessions = async (list) => (await ClubSession.create(list, { ordered: true })).map((d) => d.toObject());
export const findSessionById = (id) => ClubSession.findById(id).populate("event").populate(withHosts).lean();
export const findSessions = (filter = {}, { sort = { startsAt: 1 }, limit = 100 } = {}) =>
  ClubSession.find(filter).sort(sort).limit(limit).populate("event").populate(withHosts).lean();

// takes a place only while one is free - the condition and the increment are a single operation
export const setSessionHosts = (sessionId, hosts) => ClubSession.findByIdAndUpdate(sessionId, { hosts }, { returnDocument: "after" }).lean();

export const takePlace = (sessionId, now, { session } = {}) =>
  ClubSession.findOneAndUpdate(
    { _id: sessionId, status: "scheduled", startsAt: { $gt: now }, $expr: { $lt: ["$registeredCount", "$capacity"] } },
    { $inc: { registeredCount: 1 } },
    { returnDocument: "after", session }
  ).lean();

export const freePlace = (sessionId, { session } = {}) =>
  ClubSession.findOneAndUpdate({ _id: sessionId, registeredCount: { $gt: 0 } }, { $inc: { registeredCount: -1 } }, { returnDocument: "after", session }).lean();

// the front desk may add an extra chair, so no capacity condition here
export const addPlace = (sessionId, { session } = {}) => ClubSession.updateOne({ _id: sessionId }, { $inc: { registeredCount: 1 } }, { session });

export const cancelSession = (sessionId) =>
  ClubSession.findOneAndUpdate({ _id: sessionId, status: "scheduled" }, { status: "cancelled", registeredCount: 0 }, { returnDocument: "after" }).lean();

// ---- registrations ----

export async function createRegistration(data, { session } = {}) {
  const [created] = await ClubRegistration.create([data], { session });
  return created.toObject();
}

export const findRegistrationById = (id) => ClubRegistration.findById(id).lean();
export const findRegistrationByToken = (cancelToken) => ClubRegistration.findOne({ cancelToken }).lean();
export const findRegistrations = (filter = {}) => ClubRegistration.find(filter).sort({ createdAt: 1, _id: 1 }).lean();

/** Changes a registration only while it still has one of the expected statuses. */
export const moveRegistration = (id, fromStatuses, update, { session } = {}) =>
  ClubRegistration.findOneAndUpdate({ _id: id, status: { $in: fromStatuses } }, update, { returnDocument: "after", session }).lean();

export const updateRegistration = (id, update) => ClubRegistration.findByIdAndUpdate(id, update, { returnDocument: "after" }).lean();

export const reopenByAttendance = (attendanceId) =>
  ClubRegistration.updateOne({ attendance: attendanceId, status: "attended" }, { status: "registered", attendance: null });

export const cancelSessionRegistrations = (sessionId) =>
  ClubRegistration.updateMany({ session: sessionId, status: "registered" }, { status: "cancelled", active: false });

// ---- editing and removing ----

export const deleteEvent = (id) => ClubEvent.findByIdAndDelete(id).lean();

/** The new capacity is accepted only while it still covers everyone signed up. */
export const updateSession = (sessionId, data) =>
  ClubSession.findOneAndUpdate({ _id: sessionId, status: "scheduled", registeredCount: { $lte: data.capacity } }, data, { returnDocument: "after", runValidators: true }).lean();

// only a term nobody holds a place on - a sign-up that lands in between keeps it
export const deleteEmptySession = (sessionId) => ClubSession.findOneAndDelete({ _id: sessionId, registeredCount: 0 }).lean();

export const deleteRegistrations = (filter) => ClubRegistration.deleteMany(filter);
// removes a person's contact data from their sign-ups (the sign-up itself stays for the counts)
export const scrubRegistrations = (ids) =>
  ClubRegistration.updateMany({ _id: { $in: ids } }, { firstName: "Obrisan", lastName: "korisnik", email: "", phone: null });

export const detachCard = (cardId) => ClubRegistration.updateMany({ card: cardId }, { card: null });
