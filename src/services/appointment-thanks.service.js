import appointmentRepo from "../repositories/appointment.repository.js";
import userRepo from "../repositories/user.repository.js";
import emailService from "./email.service.js";
import { getReviewPolicy } from "../config/runtime-settings.cache.js";
import { mapAppointment } from "../mappers/appointment.mapper.js";
import { buildLink } from "../utils/link.builder.js";
import { logInfo } from "../utils/logger.util.js";

const DAY = 24 * 60 * 60 * 1000;
const NEWS_FOR_DAYS = 7; // closing an old, forgotten appointment is bookkeeping, not a reason to write to the client
const ASK_AGAIN_AFTER_DAYS = 90;

/**
 * The email after a completed appointment. Everybody gets the same one: a request for a review may not
 * depend on how happy the client was, nor be rewarded (Google's rules). A regular client is asked for a
 * review at most once in 90 days and gets a plain thank-you in between.
 */
export async function sendAppointmentThanks(appointmentId, { now = new Date() } = {}) {
  const appointment = await appointmentRepo.findAppointmentById(appointmentId, {
    populateFields: [
      { path: "user", select: "firstName lastName email phone status" },
      { path: "service", select: "name slug" },
      { path: "employee", populate: { path: "userId", select: "firstName lastName" } },
    ],
  });
  if (!appointment || appointment.status !== "completed") return null;
  if (new Date(appointment.endTime).getTime() < now.getTime() - NEWS_FOR_DAYS * DAY) return null;
  if (["suspended", "deleted"].includes(appointment.user?.status)) return null;

  const details = mapAppointment(appointment, "admin", "detail");
  const { email, ime } = details.korisnik;
  if (!email) return null;

  const { enabled, googleUrl } = getReviewPolicy();
  const askedBefore = new Date(now.getTime() - ASK_AGAIN_AFTER_DAYS * DAY);
  const mayAsk = enabled && appointment.user && (await userRepo.claimReviewRequest(appointment.user._id, askedBefore, now));
  const slug = appointment.service?.slug;
  const review = mayAsk ? { googleUrl, siteUrl: slug ? buildLink("serviceReview", { slug }) : buildLink("services") } : null;

  await emailService.sendAppointmentCompletedEmail({ email, firstName: ime }, details, { review });
  logInfo("Thank-you email sent", { appointmentId, reviewRequested: Boolean(review) });
  return { reviewRequested: Boolean(review) };
}

export default { sendAppointmentThanks };
