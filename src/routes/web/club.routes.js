import { Router } from "express";
import * as Club from "../../controllers/web/public/club.controller.js";
import { validateClubSignUp, validateSessionId, validateCancelToken } from "../../middlewares/validators/club.validator.js";
import { validateHoneypot } from "../../middlewares/validators/spam.validator.js";
import { clubSignupLimiter } from "../../middlewares/rate-limiter.middleware.js";

const router = Router();

router.get("/", Club.clubPage);
router.get("/dogadjaji/:slug", Club.eventPage);
router.post("/termini/:sessionId/prijava", clubSignupLimiter, validateSessionId, validateHoneypot, validateClubSignUp, Club.signUp);
router.get("/odjava/:token", validateCancelToken, Club.cancelPage);
router.post("/odjava/:token", validateCancelToken, Club.cancel);

export default router;
