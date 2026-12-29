import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { createTestApp, closeTestApp } from "../setup/test-app.js";
import { registerAndLogin, ensureRole } from "../../helpers/session.js";
import { listRoutes, fillPath } from "../../helpers/routes.js";
import { seedWorld } from "../../helpers/world.js";
import Role from "../../../src/models/role.model.js";

// Every staff account may read these with panel access alone.
const OPEN_TO_PANEL = new Set(["GET /api/v1/admin/dashboard", "GET /api/v1/admin/profile", "PUT /api/v1/admin/profile"]);
// The club module is off in .env.test, and its routes have to answer 404 then.
const CLUB_ONLY = new Set(["PUT /api/v1/admin/site-content/klub"]);

describe("API v1: every route (HTTP)", () => {
  let app;
  let routes;
  let params;
  const tokens = {};

  const label = (route) => `${route.method.toUpperCase()} ${route.path}`;
  const call = (route, who, query = "") => {
    const req = request(app)[route.method](fillPath(route, params) + query).redirects(0);
    return who ? req.set("Authorization", `Bearer ${tokens[who]}`) : req;
  };
  const under = (...areas) => routes.filter((r) => areas.some((a) => r.path === `/api/v1/${a}` || r.path.startsWith(`/api/v1/${a}/`)));

  before(async () => {
    app = await createTestApp();
    routes = await listRoutes("api/v1/index.routes.js", "/api/v1");
    await ensureRole("user");
    await Role.create({ name: "recepcija", priority: 30, permissions: ["access_admin_panel"] });
    const users = {};
    for (const [who, roleName] of Object.entries({ admin: "admin", panelOnly: "recepcija", customer: "user" })) {
      const email = `${who.toLowerCase()}@example.com`;
      users[who] = await registerAndLogin(request.agent(app), { email, roleName });
      const res = await request(app).post("/api/v1/auth/login").send({ email, password: "Lozinka1234" });
      tokens[who] = res.body.data.token;
    }

    const w = await seedWorld({ admin: users.admin });
    params = {
      appointmentId: w.appointment._id, campaignId: w.campaign._id, categoryId: w.serviceCategory._id, contactId: w.contact._id, couponId: w.coupon._id,
      date: "2026-01-05", employeeId: w.employee._id, expertId: w.expert._id, materialId: w.material._id,
      orderId: (r) => (r.path.includes("temporary") ? w.temporaryOrder._id : w.order._id), packageId: w.pkg._id, packagePurchaseId: w.packagePurchase._id,
      partnerId: (r) => (r.path.includes("business") ? w.businessPartner._id : w.partner._id), paymentId: w.order._id, periodKey: "2026-01-05", periodType: "daily", postId: w.post._id,
      productId: w.product._id, requestId: w.payoutRequest._id, resourceId: w.resource._id, roleId: w.role._id, serviceId: w.service._id,
      subscriberId: w.subscriber._id, tagId: w.tag._id, testimonialId: w.testimonial._id, userId: w.customer._id, addressId: w.customer._id,
      type: (r) => (r.path.includes("archive") ? "kategorija" : "services"), page: (r) => (r.path.includes("intro") ? "services" : "home"),
      token: "nepostojeci-token", serviceSlug: w.service.slug,
      slug: (r) => ({ services: w.service.slug, packages: w.pkg.slug, products: w.product.slug, team: w.expert.slug, "business-partners": w.businessPartner.slug })[r.path.split("/")[3]]
        || (r.path.includes("archive") ? "saveti" : w.post.slug),
    };
  });

  after(async () => {
    await closeTestApp();
  });

  it("finds the whole API, so the checks below cannot pass on an empty list", () => {
    assert.ok(routes.length > 200, `pronađeno samo ${routes.length} ruta`);
  });

  it("answers 401 without a token on every private route", async () => {
    const wrong = [];
    for (const route of under("admin", "me", "employee", "partner", "cart")) {
      const res = await call(route, null);
      if (res.status !== 401) wrong.push(`${label(route)} -> ${res.status}`);
    }
    assert.deepEqual(wrong, []);
  });

  it("answers 403 to a customer on every admin, employee and partner route", async () => {
    const wrong = [];
    for (const route of under("admin", "employee", "partner")) {
      const res = await call(route, "customer");
      if (res.status !== 403) wrong.push(`${label(route)} -> ${res.status}`);
    }
    assert.deepEqual(wrong, []);
  });

  it("answers 403 to staff without the permission of that section", async () => {
    const wrong = [];
    for (const route of under("admin")) {
      if (OPEN_TO_PANEL.has(label(route)) || CLUB_ONLY.has(label(route))) continue;
      const res = await call(route, "panelOnly");
      if (res.status !== 403) wrong.push(`${label(route)} -> ${res.status}`);
    }
    assert.deepEqual(wrong, []);
  });

  it("answers 404 for a route of a module that is switched off", async () => {
    for (const route of routes.filter((r) => CLUB_ONLY.has(label(r)))) {
      assert.equal((await call(route, "admin")).status, 404, label(route));
    }
  });

  it("returns data to the admin from every admin GET", async () => {
    const wrong = [];
    for (const route of under("admin").filter((r) => r.method === "get")) {
      if (route.path.endsWith("/check-package")) continue; // needs a whole booking in the query, covered by the manual booking tests
      const res = await call(route, "admin");
      const pdf = res.headers["content-type"]?.includes("pdf");
      if (res.status !== 200 || (!pdf && (res.body.success !== true || res.body.data == null))) wrong.push(`${label(route)} -> ${res.status} ${JSON.stringify(res.body).slice(0, 120)}`);
    }
    assert.deepEqual(wrong, []);
  });

  it("returns data to anyone from every public GET", async () => {
    const wrong = [];
    const skip = new Set(["GET /api/v1/auth/me", "GET /api/v1/auth/verify/:token", "GET /api/v1/orders/:orderId/confirm/:token", "GET /api/v1/booking/:serviceSlug/slots"]);
    const privateRoutes = new Set(under("admin", "me", "employee", "partner", "cart"));
    for (const route of routes.filter((r) => r.method === "get" && !privateRoutes.has(r) && !skip.has(label(r)))) {
      const res = await call(route, null);
      if (res.status !== 200 || res.body.success !== true) wrong.push(`${label(route)} -> ${res.status} ${JSON.stringify(res.body).slice(0, 120)}`);
    }
    assert.deepEqual(wrong, []);
  });

  it("answers 404, never 500, for an unknown slug", async () => {
    const wrong = [];
    for (const area of ["services", "packages", "products", "team", "blog/posts", "business-partners", "blog/archive/kategorija", "list-intro", "page-seo"]) {
      const res = await request(app).get(`/api/v1/${area}/nema-toga`);
      if (res.status !== 404) wrong.push(`${area} -> ${res.status}`);
    }
    assert.deepEqual(wrong, []);
  });

  it("never exposes secrets or another person's contact data on a public route", async () => {
    const wrong = [];
    for (const area of ["services", "packages", "products", "team", "blog/posts", "business-partners", "testimonials", "home"]) {
      const body = JSON.stringify((await request(app).get(`/api/v1/${area}`)).body);
      for (const secret of ["password", "tokenHash", "commissionRate", "unsubscribeToken", "@example.com"]) {
        if (body.includes(secret)) wrong.push(`${area} sadrži "${secret}"`);
      }
    }
    assert.deepEqual(wrong, []);
  });
});
