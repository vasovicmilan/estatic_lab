import { Router } from "express";
import * as TimeOffController from "../../../controllers/web/admin/time-off.controller.js";
import { validateTimeOffCreate, validateTimeOffId } from "../../../middlewares/validators/time-off.validator.js";

const router = Router();

router.get("/", TimeOffController.page);
router.post("/", validateTimeOffCreate, TimeOffController.create);
// POST (not DELETE): the panel reserves DELETE for the "admin" role (requireAdminForDelete), and
// removing a time-off period is a routine scheduling action for anyone who may manage employees
router.post("/:timeOffId/ukloni", validateTimeOffId, TimeOffController.remove);

export default router;
