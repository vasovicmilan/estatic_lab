import { Router } from "express";
import * as VoucherController from "../../../controllers/web/admin/marketing/voucher.controller.js";
import { validateVoucherForm, validateVoucherCancel, validateVoucherId } from "../../../middlewares/validators/voucher.validator.js";
import { sanitizeArrayFields } from "../../../middlewares/sanitize-array-fields.middleware.js";
import { validateSearch } from "../../../middlewares/validators/search.validator.js";

const router = Router();

// fixed paths first so none of them can be read as a :voucherId
router.get("/novi", VoucherController.newVoucherForm);
router.post("/", sanitizeArrayFields("services"), validateVoucherForm, VoucherController.createVoucher);
router.get("/detalji/:voucherId", validateVoucherId, VoucherController.voucherDetails);
router.post("/:voucherId/posalji", validateVoucherId, VoucherController.resendVoucher);
router.post("/:voucherId/ponisti", validateVoucherId, validateVoucherCancel, VoucherController.cancelVoucher);
router.get("/", validateSearch, VoucherController.listVouchers);

export default router;
