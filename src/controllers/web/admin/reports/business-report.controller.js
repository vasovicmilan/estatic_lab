import businessReportService from "../../../../services/business-report.service.js";
import businessAnalyticsService from "../../../../services/business-analytics.service.js";
import { FEATURES } from "../../../../config/features.config.js";
import { prepareBusinessAnalyticsData, resolveAnalyticsTab } from "../../../../presenters/admin/reports/business-analytics.presenter.js";
import { resolveAdminLimit } from "../../../../utils/pagination.util.js";
import {
  prepareBusinessReportDashboardData,
  prepareBusinessReportHistoryData,
  prepareBusinessReportDetailData,
  SORT_MAP,
} from "../../../../presenters/admin/reports/business-report.presenter.js";
import { resolveAdminSort } from "../../../../utils/admin-list.util.js";
import { generateBusinessReportPdf } from "../../../../utils/business-report-pdf.util.js";
import { logError } from "../../../../utils/logger.util.js";
import { flashAndRedirect } from "../../../../utils/flash.util.js";
import auditLogService from "../../../../services/audit-log.service.js";

const PERIOD_TYPES = ["daily", "weekly", "monthly", "quarterly", "yearly"];
const PERIOD_LABELS = {
  daily: "Dnevni poslovni izveštaj",
  weekly: "Nedeljni poslovni izveštaj",
  monthly: "Mesečni poslovni izveštaj",
  quarterly: "Kvartalni poslovni izveštaj",
  yearly: "Godišnji poslovni izveštaj",
};

export async function businessReportDashboard(req, res, next) {
  try {
    const entries = await Promise.all(PERIOD_TYPES.map(async (periodType) => [periodType, await businessReportService.getCurrentPeriodSummaryLive(periodType)]));
    const summariesByType = Object.fromEntries(entries);
    const viewData = prepareBusinessReportDashboardData(summariesByType);

    return res.render("admin/reports/dashboard", {
      pageTitle: "Poslovni izveštaji",
      pageDescription: "Pregled zakazivanja, prodaje, paketa, provizija i kupona",
      data: viewData,
    });
  } catch (error) {
    logError("[businessReportDashboard] Greška pri učitavanju pregleda poslovnih izveštaja", error, { userId: req.session?.user?.id });
    next(error);
  }
}

/** Live analytics over a chosen window (?period=30d|90d|mesec|6m|12m), one tab at a time (?tab=): charts + status comparison tables. */
export async function businessAnalytics(req, res, next) {
  try {
    const enabled = { booking: FEATURES.booking, shop: FEATURES.shop, coupons: FEATURES.coupons, club: FEATURES.club };
    const { tabs, active } = resolveAnalyticsTab(String(req.query.tab || ""), enabled);
    // only the open tab's numbers are computed
    const analytics = await businessAnalyticsService.getAnalytics({
      range: String(req.query.period || ""),
      modules: { booking: false, shop: false, coupons: false, club: false, ...(active ? { [active.module]: true } : {}) },
    });
    // "termini" and "paketi" share the booking module - keep only the one that was asked for
    if (active?.key === "termini") analytics.packages = null;
    if (active?.key === "paketi") analytics.appointments = null;
    const viewData = prepareBusinessAnalyticsData(analytics, { tabs, activeTab: active?.key ?? null });

    return res.render("admin/reports/analytics", {
      pageTitle: "Poslovna analitika",
      pageDescription: "Termini, usluge, paketi, prodavnica, klub i kuponi, uz poređenje sa prethodnim periodom",
      data: viewData,
    });
  } catch (error) {
    logError("[businessAnalytics] Greška pri učitavanju poslovne analitike", error, { userId: req.session?.user?.id });
    next(error);
  }
}

export async function businessReportHistoryList(req, res, next) {
  try {
    const { periodType } = req.params;
    if (!PERIOD_TYPES.includes(periodType)) {
      return flashAndRedirect(req, res, "error", "Nepoznat tip perioda", "/admin/poslovni-izvestaji");
    }

    const { page = 1, limit } = req.query;
    const result = await businessReportService.listSummaries(periodType, {
      page: parseInt(page, 10) || 1,
      limit: resolveAdminLimit(limit, 25),
      sort: resolveAdminSort(req.query, SORT_MAP),
    });
    const viewData = prepareBusinessReportHistoryData(periodType, result, req.query);

    return res.render("admin/reports/history", {
      pageTitle: `Istorija - ${viewData.periodLabel} izveštaji`,
      pageDescription: "Pregled prethodnih izveštaja",
      data: viewData,
    });
  } catch (error) {
    logError("[businessReportHistoryList] Greška pri učitavanju istorije poslovnih izveštaja", error, { ...req.params, ...req.query, userId: req.session?.user?.id });
    next(error);
  }
}

export async function businessReportDetail(req, res, next) {
  try {
    const { periodType, periodKey } = req.params;
    if (!PERIOD_TYPES.includes(periodType)) {
      return flashAndRedirect(req, res, "error", "Nepoznat tip perioda", "/admin/poslovni-izvestaji");
    }

    const summary = await businessReportService.getSummary(periodType, periodKey);
    if (!summary) {
      return flashAndRedirect(req, res, "error", `Nema sačuvanog izveštaja za ${periodKey}`, `/admin/poslovni-izvestaji/istorija/${periodType}`);
    }

    const viewData = prepareBusinessReportDetailData(summary);

    return res.render("admin/reports/detail", {
      pageTitle: `Poslovni izveštaj - ${periodKey}`,
      pageDescription: `Detalji za ${periodKey}`,
      data: viewData,
    });
  } catch (error) {
    logError("[businessReportDetail] Greška pri učitavanju detalja poslovnog izveštaja", error, { ...req.params, userId: req.session?.user?.id });
    next(error);
  }
}

export async function businessReportDownloadPdf(req, res, next) {
  try {
    const { periodType, periodKey } = req.params;
    if (!PERIOD_TYPES.includes(periodType)) {
      return flashAndRedirect(req, res, "error", "Nepoznat tip perioda", "/admin/poslovni-izvestaji");
    }

    // Deliberately the RAW summary (businessReportService.getSummary, not run
    // through prepareBusinessReportDetailData) - the presenter above already
    // formats every number through formatMoney() for HTML display, and
    // generateBusinessReportPdf does that formatting itself. Feeding it the
    // presenter's already-formatted strings would double-format them.
    const summary = await businessReportService.getSummary(periodType, periodKey);
    if (!summary) {
      return flashAndRedirect(req, res, "error", `Nema sačuvanog izveštaja za ${periodKey}`, `/admin/poslovni-izvestaji/istorija/${periodType}`);
    }

    const rangeLabel = `${new Date(summary.periodStart).toLocaleDateString("sr-RS")} - ${new Date(summary.periodEnd.getTime() - 1).toLocaleDateString("sr-RS")}`;
    const pdfBuffer = await generateBusinessReportPdf(PERIOD_LABELS[periodType], rangeLabel, summary);

    await auditLogService.recordAuditLog({
      actor: req.session?.user,
      action: "BUSINESS_REPORT_DOWNLOADED",
      entity: { type: "BusinessReport", id: null },
      changes: { period: { old: null, new: `${periodType}:${periodKey}` } },
      req,
      success: true,
    });

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="poslovni-izvestaj-${periodKey}.pdf"`);
    return res.send(pdfBuffer);
  } catch (error) {
    logError("[businessReportDownloadPdf] Greška pri generisanju PDF izveštaja", error, { ...req.params, userId: req.session?.user?.id });
    next(error);
  }
}

export default { businessReportDashboard, businessReportHistoryList, businessReportDetail, businessReportDownloadPdf };
