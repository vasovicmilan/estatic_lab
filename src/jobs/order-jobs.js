import orderService from "../services/order.service.js";
import auditLogService from "../services/audit-log.service.js";
import { buildSystemActor } from "../utils/audit-actor.util.js";
import { logInfo, logError } from "../utils/logger.util.js";
import { alertError } from "../services/telegram-alert.service.js";

/** Nightly: delivered orders whose return window has passed become completed (see completeDeliveredOrders). */
export async function runOrderAutoCompletion(now = new Date()) {
  const name = "order-auto-completion";
  try {
    const result = await orderService.completeDeliveredOrders({ now });
    if (result.total > 0) {
      await auditLogService.recordAuditLog({
        ...buildSystemActor(),
        action: "ORDERS_AUTO_COMPLETED",
        entity: { type: "Order", id: null },
        changes: { completed: { old: null, new: result.completed }, failed: { old: null, new: result.failed } },
      });
    }
    if (result.failed > 0) alertError(`Porudžbine koje nisu automatski završene: ${result.failed}`, { job: name, ...result });
    logInfo(`[cron] ${name} completed successfully`, result);
  } catch (error) {
    logError(`[cron] ${name} failed`, error);
    alertError(`Zakazani zadatak "${name}" nije uspeo`, { job: name, errorMessage: error.message });
  }
}

export default { runOrderAutoCompletion };
