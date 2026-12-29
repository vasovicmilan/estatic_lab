import paymentService from "../../../services/payment.service.js";
import auditLogService from "../../../services/audit-log.service.js";
import { recordFailedAction } from "./record-failed-action.js";
import { flashAndRedirect } from "../../../utils/flash.util.js";
import { logError } from "../../../utils/logger.util.js";

/** "Uplate" on the order, appointment and package pages: the same two actions, only the owner differs. */
export function createPaymentHandlers({ sourceType, idParam, entityType, detailsUrl }) {
  async function run(req, res, next, { action, message, work }) {
    const id = req.params[idParam];
    const back = `${detailsUrl}/${id}`;
    if (req.validationErrors) return flashAndRedirect(req, res, "error", Object.values(req.validationErrors).join(", "), back);
    try {
      const entry = await work(id, req.session?.user?.id);
      await auditLogService.recordAuditLog({
        actor: req.session?.user,
        action,
        entity: { type: entityType, id },
        changes: { [entry.vrsta === "refund" ? "povracaj" : "uplata"]: { old: null, new: `${entry.iznos} (${entry.nacin})` } },
        req,
        success: true,
      });
      return flashAndRedirect(req, res, "success", message(entry), back);
    } catch (error) {
      logError(`[${action}] Greška`, error, { id, userId: req.session?.user?.id });
      await recordFailedAction(req, { action, entityType, entityId: id, error });
      if (error.statusCode) return flashAndRedirect(req, res, "error", error.message, back);
      next(error);
    }
  }

  return {
    recordPayment: (req, res, next) =>
      run(req, res, next, {
        action: "PAYMENT_RECORDED",
        message: (entry) => (entry.vrsta === "refund" ? "Povraćaj je evidentiran" : "Uplata je evidentirana"),
        work: (id, userId) => paymentService.recordMovement(sourceType, id, req.body, userId),
      }),
    voidPayment: (req, res, next) =>
      run(req, res, next, {
        action: "PAYMENT_VOIDED",
        message: () => "Unos je storniran",
        work: (id, userId) => paymentService.voidMovement(sourceType, id, req.params.paymentId, req.body.reason, userId),
      }),
  };
}

export default { createPaymentHandlers };
