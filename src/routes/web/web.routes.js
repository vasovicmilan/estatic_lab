import { Router } from "express";
import { webAuthMiddleware, optionalWebAuth } from "../../middlewares/auth.middleware.js";
import { requireModule } from "../../middlewares/feature.middleware.js";
import * as IndexController from "../../controllers/web/index.controller.js";
import * as SeoController from "../../controllers/web/seo.controller.js";
import { contactLimiter, newsletterLimiter, testimonialLimiter, couponLimiter, wheelLimiter } from "../../middlewares/rate-limiter.middleware.js";
import * as CouponController from "../../controllers/web/public/coupon.controller.js";
import * as WheelController from "../../controllers/web/public/wheel.controller.js";
import * as MaterialController from "../../controllers/web/public/material.controller.js";
import * as EmployeeCardPublicController from "../../controllers/web/public/employee-card.controller.js";
import { validateWheelSpin } from "../../middlewares/validators/wheel.validator.js";
import * as BusinessPartnerController from "../../controllers/web/public/business-partner.controller.js";
import { validateContactCreate } from "../../middlewares/validators/contact.validator.js";
import { validateNewsletterSubscribe } from "../../middlewares/validators/newsletter.validator.js";
import { validateTestimonialSubmit } from "../../middlewares/validators/testimonial.validator.js";
import { validateHoneypot } from "../../middlewares/validators/spam.validator.js";

import adminRoutes from "./admin.routes.js";
import authRoutes from "./auth.routes.js";
import blogRoutes from "./blog.routes.js";
import serviceRoutes from "./service.routes.js";
import packageRoutes from "./package.routes.js";
import bookingRoutes from "./booking.routes.js";
import teamRoutes from "./team.routes.js";
import userRoutes from "./user.routes.js";
import employeeRoutes from "./employee.routes.js";
import partnerRoutes from "./partner.routes.js";
import productRoutes from "./product.routes.js";
import shopRoutes from "./shop.routes.js";
import clubRoutes from "./club.routes.js";
import { CLUB_PATH } from "../../config/club.config.js";
import tutorialRoutes from "./tutorial.routes.js";

import { csrfTokenEndpoint } from "../../config/csrf.config.js";

const router = Router();

router.use(optionalWebAuth);

router.get("/csrf-token", csrfTokenEndpoint);
router.get("/robots.txt", SeoController.robotsTxt);
router.get("/sitemap.xml", SeoController.sitemapXml);
router.get("/llms.txt", SeoController.llmsTxt);

router.get("/", IndexController.homePage);

// static pages
router.get("/o-nama", IndexController.aboutPage);
router.get("/partnerski-program", requireModule("partners"), IndexController.partnershipPage);
router.get("/politika-privatnosti", IndexController.privacyPage);
router.get("/uslovi-koriscenja", IndexController.termsPage);
router.get("/faq", IndexController.faqPage);
router.get("/kontakt", IndexController.contactPage);

// prize wheel for fairs/events (reached through a QR code) - see wheel.service.js
router.get("/tocak", WheelController.wheelPage);
router.get("/tocak/:slug", WheelController.wheelPage);

// downloadable materials (offers, brochures) reached through a QR code or a newsletter button -
// see material.service.js. The files live outside src/public, only these routes serve them.
router.get("/materijali/:slug", MaterialController.materialPage);
router.get("/materijali/:slug/preuzmi", MaterialController.materialDownload);
router.get("/materijali/:slug/pregled", MaterialController.materialPreview);

// javna vizitka zaposlenog (QR kod) - deo modula "employees"
router.get("/vizitka/:slug", requireModule("employees"), EmployeeCardPublicController.cardPage);
router.get("/vizitka/:slug/kontakt.vcf", requireModule("employees"), EmployeeCardPublicController.cardVCard);
router.post("/tocak/vrti", wheelLimiter, validateHoneypot, validateWheelSpin, WheelController.spinWheel);

router.get("/saradnici", BusinessPartnerController.businessPartnerList);
router.get("/saradnici/:slug", BusinessPartnerController.businessPartnerDetails);

router.post(
  "/kontakt",
  contactLimiter,
  validateHoneypot,
  validateContactCreate,
  IndexController.submitContact
);

router.post(
  "/newsletter/prijava",
  newsletterLimiter,
  validateHoneypot,
  validateNewsletterSubscribe,
  IndexController.submitNewsletter
);

router.get("/newsletter/odjava/:token", IndexController.unsubscribeNewsletter);

router.post(
  "/testimonials/posalji",
  testimonialLimiter,
  validateHoneypot,
  validateTestimonialSubmit,
  IndexController.submitTestimonial
);

router.get("/klub", requireModule("klub"), (req, res) => res.redirect(301, CLUB_PATH));
router.use(CLUB_PATH, requireModule("klub"), clubRoutes);
router.use("/nas-tim", requireModule("team"), teamRoutes);
// /uputstva - in-app video tutorials; which ones are shown (and streamable) depends on the
// visitor: guest / user / partner / employee / admin - see tutorial-video.service.js
router.use("/uputstva", tutorialRoutes);
router.use("/usluge", requireModule("booking"), serviceRoutes);
router.use("/paketi", requireModule("booking"), packageRoutes);
router.use("/blog", requireModule("blog"), blogRoutes);
router.use("/zakazivanje", requireModule("booking"), bookingRoutes);
router.use("/prodavnica", requireModule("shop"), productRoutes);

router.post("/kupon/primeni", requireModule("coupons"), couponLimiter, CouponController.applyCoupon);
router.post("/kupon/ukloni", requireModule("coupons"), CouponController.removeCoupon);
router.use("/korpa", requireModule("shop"), shopRoutes);

router.use("/", authRoutes);

router.use("/admin", webAuthMiddleware, adminRoutes);
router.use("/nalog", webAuthMiddleware, userRoutes);
router.use("/moj-nalog", requireModule("employees"), webAuthMiddleware, employeeRoutes);
router.use("/moj-partner-nalog", requireModule("partners"), webAuthMiddleware, partnerRoutes);

export default router;