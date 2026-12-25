import { Router } from "express";
import { adminMiddleware } from "../../middlewares/admin.middleware.js";
import { requirePermission, requireAdminForDelete } from "../../middlewares/permission.middleware.js";
import { PERMISSION } from "../../models/role.model.js";
import { adminLimiter } from "../../middlewares/rate-limiter.middleware.js";

import * as DashboardController from "../../controllers/web/admin/dashboard.controller.js";
import roleRoutes from "./admin/role.routes.js";
import userRoutes from "./admin/user.routes.js";
import profileRoutes from "./admin/profile.routes.js";
import employeeRoutes from "./admin/employee.routes.js";
import employeeCardRoutes from "./admin/employee-card.routes.js";
import areaDashboardRoutes from "./admin/area-dashboard.routes.js";
import partnerRoutes from "./admin/partner.routes.js";
import payoutRequestRoutes from "./admin/payout-request.routes.js";
import logSummaryRoutes from "./admin/log-summary.routes.js";
import businessReportRoutes from "./admin/business-report.routes.js";
import expertRoutes from "./admin/expert.routes.js";
import categoryRoutes from "./admin/category.routes.js";
import tagRoutes from "./admin/tag.routes.js";
import resourceRoutes from "./admin/resource.routes.js";
import timeOffRoutes from "./admin/time-off.routes.js";
import serviceRoutes from "./admin/service.routes.js";
import packageRoutes from "./admin/package.routes.js";
import packagePurchaseRoutes from "./admin/package-purchase.routes.js";
import appointmentRoutes from "./admin/appointment.routes.js";
import postRoutes from "./admin/post.routes.js";
import contactRoutes from "./admin/contact.routes.js";
import couponRoutes from "./admin/coupon.routes.js";
import wheelRoutes from "./admin/wheel.routes.js";
import { requireModule } from "../../middlewares/feature.middleware.js";
import voucherRoutes from "./admin/voucher.routes.js";
import clubRoutes from "./admin/club.routes.js";
import newsletterRoutes from "./admin/news-letter.routes.js";
import campaignRoutes from "./admin/campaign.routes.js";
import materialRoutes from "./admin/material.routes.js";
import apiTokenRoutes from "./admin/api-token.routes.js";
import testimonialRoutes from "./admin/testimonial.routes.js";
import businessPartnerRoutes from "./admin/business-partner.routes.js";
import productRoutes from "./admin/product.routes.js";
import orderRoutes from "./admin/order.routes.js";
import temporaryOrderRoutes from "./admin/temporary-order.routes.js";
import siteSettingsRoutes from "./admin/site-settings.routes.js";
import siteContentRoutes from "./admin/site-content.routes.js";

const router = Router();

router.use(adminMiddleware);
router.use(adminLimiter);
// trajno brisanje je rezervisano za rolu "admin" - isto pravilo kao na /api/v1/admin. Mora da stoji
// IZNAD svih router.use(...) montiranja da bi pokrilo svaku DELETE rutu panela.
router.use(requireAdminForDelete);

router.get("/", DashboardController.dashboard);
router.use("/pregled", areaDashboardRoutes);

router.use("/role", requirePermission(PERMISSION.MANAGE_ROLES), roleRoutes);
router.use("/korisnici", requirePermission(PERMISSION.MANAGE_USERS), userRoutes);
router.use("/profil", profileRoutes);
router.use("/zaposleni", requireModule("employees"), requirePermission(PERMISSION.MANAGE_EMPLOYEES), employeeRoutes);
router.use("/nedostupnost", requireModule("employees"), requirePermission(PERMISSION.MANAGE_EMPLOYEES), timeOffRoutes);
router.use("/vizitke", requireModule("employees"), requirePermission(PERMISSION.MANAGE_EMPLOYEES), employeeCardRoutes);
router.use("/partneri", requireModule("partners"), requirePermission(PERMISSION.MANAGE_PARTNERS), partnerRoutes);
router.use("/isplate", requirePermission(PERMISSION.MANAGE_PAYOUTS), payoutRequestRoutes);
router.use("/logovi", requirePermission(PERMISSION.VIEW_LOGS), logSummaryRoutes);
router.use("/poslovni-izvestaji", requirePermission(PERMISSION.VIEW_BUSINESS_REPORTS), businessReportRoutes);
router.use("/eksperti", requireModule("team"), requirePermission(PERMISSION.MANAGE_EMPLOYEES), expertRoutes);
router.use("/kategorije", requirePermission(PERMISSION.MANAGE_TAXONOMY), categoryRoutes);
router.use("/tagovi", requirePermission(PERMISSION.MANAGE_TAXONOMY), tagRoutes);
router.use("/resursi", requireModule("booking"), requirePermission(PERMISSION.MANAGE_RESOURCES), resourceRoutes);
router.use("/usluge", requireModule("booking"), requirePermission(PERMISSION.MANAGE_SERVICES), serviceRoutes);
router.use("/paketi", requireModule("booking"), requirePermission(PERMISSION.MANAGE_PACKAGES), packageRoutes);
// purchased packages are customer + money data (who bought what, what is left), not catalog:
// they follow the same permission as the appointments they get spent on, so a "services and
// packages" manager edits the catalog without seeing sales
router.use("/kupljeni-paketi", requireModule("booking"), requirePermission(PERMISSION.MANAGE_APPOINTMENTS_ALL), packagePurchaseRoutes);
router.use("/termini", requireModule("booking"), requirePermission(PERMISSION.MANAGE_APPOINTMENTS_ALL), appointmentRoutes);
router.use("/blog", requireModule("blog"), requirePermission(PERMISSION.MANAGE_BLOG), postRoutes);
router.use("/kontakt", requirePermission(PERMISSION.MANAGE_MARKETING), contactRoutes);
router.use("/kuponi", requireModule("coupons"), requirePermission(PERMISSION.MANAGE_COUPONS), couponRoutes);
// vouchers are paid-for money (coupon + what was collected), so they follow the coupon permission
router.use("/vauceri", requireModule("vouchers"), requirePermission(PERMISSION.MANAGE_COUPONS), voucherRoutes);
router.use("/klub", requireModule("club"), requirePermission(PERMISSION.MANAGE_CLUB), clubRoutes);
router.use("/tocak", requirePermission(PERMISSION.MANAGE_MARKETING), wheelRoutes);
router.use("/newsletter", requirePermission(PERMISSION.MANAGE_MARKETING), newsletterRoutes);
// campaign.routes.js existed and was fully wired (controller/validator/views all
// reference /admin/newsletter/kampanje/... - see campaign.presenter.js's sendUrl and
// campaign-send-form.ejs) but was never actually mounted here, so every campaign
// create/edit/send URL in the newsletter section 404'd. Found while tracing call
// sites for the POST->PUT conversion below - mounted at the path the presenter/views
// already assumed.
router.use("/newsletter/kampanje", requirePermission(PERMISSION.MANAGE_MARKETING), campaignRoutes);
router.use("/materijali", requirePermission(PERMISSION.MANAGE_MARKETING), materialRoutes);
// tokeni se prave i opozivaju samo uz manage_roles (u praksi samo admin); tokeni ne mogu da pozovu web rute
router.use("/api-tokeni", requirePermission(PERMISSION.MANAGE_ROLES), apiTokenRoutes);
router.use("/testimoniali", requirePermission(PERMISSION.MANAGE_MARKETING), testimonialRoutes);
router.use("/saradnici", requirePermission(PERMISSION.MANAGE_MARKETING), businessPartnerRoutes);
router.use("/proizvodi", requireModule("shop"), requirePermission(PERMISSION.MANAGE_PRODUCTS), productRoutes);
router.use("/porudzbine", requireModule("shop"), requirePermission(PERMISSION.MANAGE_ORDERS), orderRoutes);
router.use("/privremene-porudzbine", requireModule("shop"), requirePermission(PERMISSION.MANAGE_ORDERS), temporaryOrderRoutes);
router.use("/sajt/sadrzaj", requirePermission(PERMISSION.MANAGE_SITE_CONTENT), siteContentRoutes);
router.use("/sajt", requirePermission(PERMISSION.MANAGE_SITE_CONTENT), siteSettingsRoutes);

export default router;