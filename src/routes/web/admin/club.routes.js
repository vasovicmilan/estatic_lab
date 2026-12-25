import { Router } from "express";
import * as Club from "../../../controllers/web/admin/club/club.controller.js";
import * as Event from "../../../controllers/web/admin/club/club-event.controller.js";
import { csrfAfterMulter } from "../../../config/csrf.config.js";
import { processMultipleUploads } from "../../../config/multer.config.js";
import * as v from "../../../middlewares/validators/club.validator.js";
import { validateSearch } from "../../../middlewares/validators/search.validator.js";

const router = Router();
const eventUploads = processMultipleUploads([{ name: "coverImage", maxCount: 1, type: "club" }]);

router.get("/", validateSearch, Club.listCards);
router.get("/kartice/nova", Club.newCardForm);
router.post("/kartice", v.validateClubCard, Club.createCard);
router.get("/kartice/izmena/:cardId", v.validateCardId, Club.editCardForm);
router.post("/kartice/:cardId", v.validateCardId, v.validateClubCardEdit, Club.updateCard);
router.delete("/kartice/:cardId", v.validateCardId, Club.deleteCard);
router.post("/kartice/:cardId/uplata/:paymentId", v.validateCardId, v.validatePaymentId, v.validateClubPaymentEdit, Club.updatePayment);
router.get("/kartice/:cardId", v.validateCardId, Club.cardDetails);
router.post("/kartice/:cardId/uplata", v.validateCardId, v.validateClubPayment, Club.addPayment);
router.post("/kartice/:cardId/uplata/:paymentId/ponisti", v.validateCardId, v.validatePaymentId, Club.cancelPayment);
router.post("/kartice/:cardId/dolazak", v.validateCardId, Club.addVisit);
router.post("/kartice/:cardId/dolazak/:attendanceId/ponisti", v.validateCardId, v.validateAttendanceId, Club.voidVisit);
router.post("/kartice/:cardId/status", v.validateCardId, v.validateClubStatus, Club.changeStatus);
router.get("/planovi", Club.listPlans);
router.get("/planovi/novi", Club.newPlanForm);
router.post("/planovi", v.validateClubPlan, Club.savePlan);
router.get("/planovi/izmena/:planId", v.validatePlanId, Club.editPlanForm);
router.post("/planovi/:planId", v.validatePlanId, v.validateClubPlan, Club.savePlan);

router.delete("/planovi/:planId", v.validatePlanId, Club.deletePlan);

router.get("/dogadjaji", Event.listEvents);
router.get("/dogadjaji/novi", Event.newEventForm);
router.post("/dogadjaji", ...eventUploads, csrfAfterMulter, v.validateClubEvent, Event.saveEvent);
router.get("/dogadjaji/izmena/:eventId", v.validateEventId, Event.editEventForm);
router.get("/dogadjaji/:eventId", v.validateEventId, Event.eventDetails);
router.post("/dogadjaji/:eventId", v.validateEventId, ...eventUploads, csrfAfterMulter, v.validateClubEvent, Event.saveEvent);
router.delete("/dogadjaji/:eventId", v.validateEventId, Event.deleteEvent);
router.post("/dogadjaji/:eventId/termini", v.validateEventId, v.validateClubSessions, Event.addSessions);

router.get("/termini", Event.listSessions);
router.get("/termini/izmena/:sessionId", v.validateSessionId, Event.editSessionForm);
router.post("/termini/:sessionId", v.validateSessionId, v.validateClubSessionEdit, Event.updateSession);
router.delete("/termini/:sessionId", v.validateSessionId, Event.deleteSession);
router.delete("/termini/:sessionId/prijave/:registrationId", v.validateSessionId, v.validateRegistrationId, Event.deleteRegistration);
router.get("/termini/:sessionId", v.validateSessionId, Event.sessionDetails);
router.post("/termini/:sessionId/domacini", v.validateSessionId, v.validateClubHosts, Event.saveHosts);
router.post("/termini/:sessionId/otkazi", v.validateSessionId, Event.cancelSession);
router.post("/termini/:sessionId/dodaj", v.validateSessionId, v.validateClubMember, Event.addMember);
router.post("/termini/:sessionId/prijave/:registrationId/dosao", v.validateSessionId, v.validateRegistrationId, v.validateClubAttendance, Event.markAttended);
router.post("/termini/:sessionId/prijave/:registrationId/nije-dosao", v.validateSessionId, v.validateRegistrationId, Event.markNoShow);
router.post("/termini/:sessionId/prijave/:registrationId/vrati", v.validateSessionId, v.validateRegistrationId, Event.reopenRegistration);
router.post("/termini/:sessionId/prijave/:registrationId/otkazi", v.validateSessionId, v.validateRegistrationId, Event.cancelRegistration);

export default router;
