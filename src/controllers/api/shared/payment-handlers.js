import paymentService from "../../../services/payment.service.js";
import auditLogService from "../../../services/audit-log.service.js";
import { buildAuditActor } from "../../../utils/audit-actor.util.js";
import { logError } from "../../../utils/logger.util.js";

/** API counterpart of controllers/web/shared/payment-handlers.js. */
export function createPaymentApiHandlers({ sourceType, idParam, entityType }) {
  async function change(req, res, next, { action, status, work }) {
    const id = req.params[idParam];
    const entity = { type: entityType, id };
    try {
      const entry = await work(id);
      const changes = { [entry.vrsta === "refund" ? "povracaj" : "uplata"]: { old: null, new: `${entry.iznos} (${entry.nacin})` } };
      await auditLogService.recordAuditLog({ ...buildAuditActor(req), action, entity, changes });
      return res.status(status).json({ success: true, data: await paymentService.getPaymentOverview(sourceType, id) });
    } catch (error) {
      logError(`[api/${action}] Greška`, error, { id });
      await auditLogService.recordAuditLog({ ...buildAuditActor(req, { success: false, errorMessage: error.message }), action, entity });
      next(error);
    }
  }

  return {
    async listPayments(req, res, next) {
      try {
        return res.json({ success: true, data: await paymentService.getPaymentOverview(sourceType, req.params[idParam]) });
      } catch (error) {
        logError("[api/listPayments] Greška", error, { id: req.params[idParam] });
        next(error);
      }
    },
    recordPayment: (req, res, next) =>
      change(req, res, next, { action: "PAYMENT_RECORDED", status: 201, work: (id) => paymentService.recordMovement(sourceType, id, req.body, req.user.id) }),
    voidPayment: (req, res, next) =>
      change(req, res, next, { action: "PAYMENT_VOIDED", status: 200, work: (id) => paymentService.voidMovement(sourceType, id, req.params.paymentId, req.body.reason, req.user.id) }),
  };
}

export default { createPaymentApiHandlers };
