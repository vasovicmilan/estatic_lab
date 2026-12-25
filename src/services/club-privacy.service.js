// What the club keeps about a person, when their account is anonymized or deleted. Uses the club
// repositories only, so user.service can call it without importing the club services back.
import * as clubRepo from "../repositories/club.repository.js";
import * as eventRepo from "../repositories/club-event.repository.js";

/**
 * Cancels upcoming sign-ups (frees the place), removes the contact data copied onto every sign-up
 * (by account and by e-mail, so guest sign-ups are covered) and pauses the card without its note.
 * Payments and visits stay, as orders and appointments do. Runs even with the module switched off.
 */
export async function eraseClubData(userId, email = "", now = new Date()) {
  const card = await clubRepo.findCardByUser(userId);
  if (card) await clubRepo.updateCard(card._id, { status: "paused", notes: "" });

  const match = [{ user: userId }];
  if (email) match.push({ email: String(email).toLowerCase() });
  const registrations = await eventRepo.findRegistrations({ $or: match });

  for (const registration of registrations.filter((r) => r.status === "registered")) {
    const term = await eventRepo.findSessionById(registration.session);
    if (!term || new Date(term.startsAt) <= now) continue;
    const moved = await eventRepo.moveRegistration(registration._id, ["registered"], { status: "cancelled", active: false });
    if (moved) await eventRepo.freePlace(registration.session);
  }

  if (registrations.length) await eventRepo.scrubRegistrations(registrations.map((r) => r._id));
  return { card: Boolean(card), registrations: registrations.length };
}

export default { eraseClubData };
