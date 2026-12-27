import clubEventService from "../services/club-event.service.js";
import { logInfo, logError } from "../utils/logger.util.js";
import { alertError } from "../services/telegram-alert.service.js";

export async function runClubReminders() {
  try {
    const sent = await clubEventService.sendDueReminders();
    if (sent > 0) logInfo(`[cron] club-reminders: sent ${sent} reminder(s)`);
  } catch (error) {
    logError("[cron] club-reminders failed", error);
    alertError('Zakazani zadatak "club-reminders" nije uspeo', { job: "club-reminders", errorMessage: error.message });
  }
}

export default { runClubReminders };
