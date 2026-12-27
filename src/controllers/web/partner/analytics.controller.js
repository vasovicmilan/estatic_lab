import partnerService from "../../../services/partner.service.js";
import partnerAnalyticsService from "../../../services/partner-analytics.service.js";
import { preparePartnerAnalytics } from "../../../presenters/partner/partner-analytics.presenter.js";
import { renderAnalytics } from "../shared/render-analytics.js";
import { logError } from "../../../utils/logger.util.js";

export async function analytics(req, res, next) {
  try {
    const userId = req.session.user.id;
    const partner = await partnerService.findPartnerByUserId(userId);
    const data = await partnerAnalyticsService.getPartnerAnalytics({ partnerId: String(partner._id), userId });
    renderAnalytics(res, { portal: "partner", title: "Moja analitika", sections: preparePartnerAnalytics(data) });
  } catch (error) {
    logError("[partnerAnalytics] Greška pri učitavanju analitike partnera", error, { userId: req.session?.user?.id });
    next(error);
  }
}

export default { analytics };
