import blogAnalyticsService from "../../../../services/blog-analytics.service.js";
import { prepareBlogAnalyticsData } from "../../../../presenters/admin/blog/blog-analytics.presenter.js";
import { logError } from "../../../../utils/logger.util.js";

/** Live blog analytics: reads, topics and formats, reader-to-subscriber conversion, SEO checklist. */
export async function blogAnalytics(req, res, next) {
  try {
    const viewData = prepareBlogAnalyticsData(await blogAnalyticsService.getBlogAnalytics());
    return res.render("admin/post/analytics", {
      pageTitle: "Analitika bloga",
      pageDescription: "Čitanost, teme i formati, pretplatnici sa članaka i provera SEO kvaliteta",
      data: viewData,
    });
  } catch (error) {
    logError("[blogAnalytics] Greška pri učitavanju analitike bloga", error, { adminId: req.session?.user?.id });
    next(error);
  }
}

export default { blogAnalytics };
