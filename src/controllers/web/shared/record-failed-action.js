import auditLogService from "../../../services/audit-log.service.js";

/** A refused status change leaves a trace in the audit log too, the same as through the API. */
export function recordFailedAction(req, { action, entityType, entityId, error }) {
  return auditLogService.recordAuditLog({
    actor: req.session?.user,
    action,
    entity: { type: entityType, id: entityId },
    req,
    success: false,
    errorMessage: error.message,
  });
}

export default { recordFailedAction };
