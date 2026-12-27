import { requireModule } from "../../middlewares/feature.middleware.js";
import { Router } from "express";
import * as UserController from "../../controllers/web/user/user.controller.js";
import { validateProfileUpdate, validateAddressCreate, validateAddressId } from "../../middlewares/validators/user.validator.js";
import { validateChangePassword, validateDeactivateAccount } from "../../middlewares/validators/auth.validator.js";
import { validateAppointmentId, validateAppointmentCancel, validateAppointmentReschedule } from "../../middlewares/validators/appointment.validator.js";
import { validateOrderId, validateOrderCancel } from "../../middlewares/validators/order.validator.js";
import { mongoIdParamValidator } from "../../middlewares/validators/helpers/common.validator.js";
import { validateRegistrationId, validateStaffMember, validateCardId, validateClubPayment, validateStaffSessions, validateSessionId, validateClubMember } from "../../middlewares/validators/club.validator.js";
import * as ClubStaff from "../../controllers/web/user/club-staff.controller.js";
import { requirePermission } from "../../middlewares/permission.middleware.js";
import { PERMISSION } from "../../models/role.model.js";
import * as AuthController from "../../controllers/web/auth/auth.controller.js";

const validatePackagePurchaseId = mongoIdParamValidator("packagePurchaseId", "paketa");

const router = Router();

router.get("/", UserController.profile);
router.get("/termini", requireModule("booking"), UserController.appointments);
router.get("/termini/detalji/:appointmentId", requireModule("booking"), validateAppointmentId, UserController.appointmentDetails);
router.put("/termini/:appointmentId/otkazi", requireModule("booking"), validateAppointmentId, validateAppointmentCancel, UserController.cancelAppointment);
router.put("/termini/:appointmentId/pomeri", requireModule("booking"), validateAppointmentId, validateAppointmentReschedule, UserController.rescheduleAppointment);

router.get("/klub", requireModule("club"), UserController.club);
// trainers: their own members, new cards and renewals
const clubStaff = [requireModule("club"), requirePermission(PERMISSION.MANAGE_CLUB_SCHEDULE)];
router.get("/klub/analitika", ...clubStaff, ClubStaff.analytics);
router.get("/klub/clanovi", ...clubStaff, ClubStaff.members);
router.get("/klub/clanovi/novi", ...clubStaff, ClubStaff.newMemberForm);
router.post("/klub/clanovi", ...clubStaff, validateStaffMember, ClubStaff.createMember);
router.post("/klub/clanovi/:cardId/uplata", ...clubStaff, validateCardId, validateClubPayment, ClubStaff.renew);
router.get("/klub/termini", ...clubStaff, ClubStaff.sessions);
router.post("/klub/termini", ...clubStaff, validateStaffSessions, ClubStaff.createSessions);
router.get("/klub/termini/:sessionId", ...clubStaff, validateSessionId, ClubStaff.sessionDetails);
router.post("/klub/termini/:sessionId/dodaj", ...clubStaff, validateSessionId, validateClubMember, ClubStaff.addMember);
router.post("/klub/termini/:sessionId/obrisi", ...clubStaff, validateSessionId, ClubStaff.removeSession);
router.post("/klub/termini/:sessionId/prijave/:registrationId/dosao", ...clubStaff, validateSessionId, validateRegistrationId, ClubStaff.markAttended);
router.post("/klub/termini/:sessionId/prijave/:registrationId/nije-dosao", ...clubStaff, validateSessionId, validateRegistrationId, ClubStaff.markNoShow);
router.post("/klub/termini/:sessionId/prijave/:registrationId/vrati", ...clubStaff, validateSessionId, validateRegistrationId, ClubStaff.reopen);
router.post("/klub/prijave/:registrationId/otkazi", requireModule("club"), validateRegistrationId, UserController.cancelClubSignUp);

router.get("/paketi", requireModule("booking"), UserController.packages);
router.get("/paketi/detalji/:packagePurchaseId", requireModule("booking"), validatePackagePurchaseId, UserController.packageDetails);

router.get("/porudzbine", requireModule("shop"), UserController.orders);
router.get("/porudzbine/detalji/:orderId", requireModule("shop"), validateOrderId, UserController.orderDetails);
router.put("/porudzbine/:orderId/otkazi", requireModule("shop"), validateOrderId, validateOrderCancel, UserController.cancelOrder);

router.get("/adrese", requireModule("shop"), UserController.addresses);
router.post("/adrese", requireModule("shop"), validateAddressCreate, UserController.addAddress);
router.delete("/adrese/:addressId/ukloni", requireModule("shop"), validateAddressId, UserController.removeAddress);
router.put("/adrese/:addressId/podrazumevana", requireModule("shop"), validateAddressId, UserController.setDefaultAddress);

router.get("/aktivnost", UserController.activity);

router.get("/podesavanja", UserController.settingsForm);
router.put("/podesavanja", validateProfileUpdate, UserController.updateSettings);
router.put("/podesavanja/lozinka", validateChangePassword, AuthController.changePassword);
router.put("/podesavanja/deaktiviraj", validateDeactivateAccount, AuthController.deactivateAccount);

export default router;