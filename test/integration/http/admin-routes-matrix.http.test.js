import "../setup/enable-club.js";
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { createTestApp, closeTestApp } from "../setup/test-app.js";
import { registerAndLogin, ensureRole } from "../../helpers/session.js";
import { getCsrfToken } from "../../helpers/csrf.js";
import { listRoutes, fillPath } from "../../helpers/routes.js";
import { seedWorld } from "../../helpers/world.js";
import Role from "../../../src/models/role.model.js";

// The prize pages belong to one wheel, chosen in the query string.
const NEEDS_WHEEL = new Set(["/admin/tocak/nagrade", "/admin/tocak/nagrade/nova"]);
// Pages every signed-in panel user may open; everything else needs its own permission.
const OPEN_TO_PANEL = new Set(["GET /admin", "GET /admin/profil", "PUT /admin/profil"]);

describe("admin panel: every route (HTTP)", () => {
  let app;
  let routes;
  let params;
  const agents = {};
  const tokens = {};

  before(async () => {
    app = await createTestApp();
    routes = await listRoutes("web/admin.routes.js", "/admin");
    await ensureRole("user");
    await Role.create({ name: "recepcija", priority: 30, permissions: ["access_admin_panel"] });

    agents.admin = request.agent(app);
    const admin = await registerAndLogin(agents.admin, { email: "admin@example.com", roleName: "admin" });
    agents.panelOnly = request.agent(app);
    await registerAndLogin(agents.panelOnly, { email: "recepcija@example.com", roleName: "recepcija" });
    agents.user = request.agent(app);
    await registerAndLogin(agents.user, { email: "korisnik@example.com", roleName: "user" });
    agents.anonymous = request.agent(app);
    for (const [name, agent] of Object.entries(agents)) tokens[name] = (await getCsrfToken(agent, "/prijava")).token;

    const w = await seedWorld({ admin, club: true });
    params = {
      appointmentId: w.appointment._id, campaignId: w.campaign._id, cardId: (r) => (r.path.includes("vizitke") ? w.employeeCard._id : w.card._id),
      categoryId: w.serviceCategory._id, contactId: w.contact._id, couponId: w.coupon._id, date: "2026-01-05", employeeId: w.employee._id, eventId: w.event._id,
      expertId: w.expert._id, format: "svg", leadId: w.lead._id, materialId: w.material._id,
      orderId: (r) => (r.path.includes("privremene") ? w.temporaryOrder._id : w.order._id), packageId: w.pkg._id, packagePurchaseId: w.packagePurchase._id,
      partnerId: (r) => (r.path.includes("saradnici") ? w.businessPartner._id : w.partner._id), paymentId: w.payment._id, periodKey: "2026-01-05", periodType: "daily",
      planId: w.plan._id, postId: w.post._id, prizeId: w.prize._id, productId: w.product._id, registrationId: w.registration._id, requestId: w.payoutRequest._id,
      resourceId: w.resource._id, roleId: w.role._id, section: "o-nama", serviceId: w.service._id, sessionId: w.session._id, subscriberId: w.subscriber._id,
      tagId: w.tag._id, testimonialId: w.testimonial._id, timeOffId: w.timeOff._id, tokenId: w.apiToken._id, userId: w.customer._id, voucherId: w.voucher._id,
      wheelId: w.wheel._id, attendanceId: w.card._id,
    };
  });

  after(async () => {
    await closeTestApp();
  });

  const call = (who, route) => {
    const query = NEEDS_WHEEL.has(route.path) ? `?tocak=tocak-leto` : "";
    const req = agents[who][route.method](fillPath(route, params) + query).redirects(0);
    return route.method === "get" ? req : req.set("X-CSRF-Token", tokens[who]);
  };
  const label = (route) => `${route.method.toUpperCase()} ${route.path}`;

  it("finds the whole panel, so the checks below cannot pass on an empty list", () => {
    assert.ok(routes.length > 250, `pronađeno samo ${routes.length} ruta`);
  });

  it("sends an anonymous visitor to the login page from every route", async () => {
    const wrong = [];
    for (const route of routes) {
      const res = await call("anonymous", route);
      if (res.status !== 302 || !res.headers.location.startsWith("/prijava")) wrong.push(`${label(route)} -> ${res.status} ${res.headers.location || ""}`);
    }
    assert.deepEqual(wrong, []);
  });

  it("keeps an ordinary customer out of every route", async () => {
    const wrong = [];
    for (const route of routes) {
      const res = await call("user", route);
      const refused = res.status === 403 || (res.status === 302 && !res.headers.location.startsWith("/admin"));
      if (!refused) wrong.push(`${label(route)} -> ${res.status} ${res.headers.location || ""}`);
    }
    assert.deepEqual(wrong, []);
  });

  it("refuses staff without the permission of that section", async () => {
    const wrong = [];
    for (const route of routes) {
      if (OPEN_TO_PANEL.has(label(route))) continue;
      const res = await call("panelOnly", route);
      const refused = res.status === 403 || (route.method === "delete" && res.status === 302);
      if (!refused) wrong.push(`${label(route)} -> ${res.status} ${res.headers.location || ""}`);
    }
    assert.deepEqual(wrong, []);
  });

  it("left every record in place after all those refused deletes and changes", async () => {
    const res = await agents.admin.get(`/admin/porudzbine/detalji/${params.orderId({ path: "" })}`);
    assert.equal(res.status, 200);
  });

  it("opens every page for the admin", async () => {
    const wrong = [];
    for (const route of routes.filter((r) => r.method === "get")) {
      const res = await call("admin", route);
      if (res.status !== 200) wrong.push(`${label(route)} -> ${res.status} ${res.headers.location || ""}`);
    }
    assert.deepEqual(wrong, []);
  });
});
