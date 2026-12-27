import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { createTestApp, closeTestApp, clearTestDatabase } from "../setup/test-app.js";
import { getCsrfToken } from "../../helpers/csrf.js";
import { registerAndLogin, ensureRole } from "../../helpers/session.js";
import employeeRepo from "../../../src/repositories/employee.repository.js";
import userRepo from "../../../src/repositories/user.repository.js";
import mongoose from "mongoose";
import Appointment from "../../../src/models/appointment.model.js";
import CommissionEntry from "../../../src/models/commission-entry.model.js";

describe("admin employee CRUD (HTTP)", () => {
  let app;

  before(async () => {
    app = await createTestApp();
  });

  after(async () => {
    await closeTestApp();
  });

  afterEach(async () => {
    await clearTestDatabase();
  });

  it("creates an employee profile linked to an existing user, promoting their role", async () => {
    const agent = request.agent(app);
    await registerAndLogin(agent, { email: "admin@example.com", roleName: "admin" });
    await ensureRole("employee"); // createEmployee needs this to exist to promote the target user

    const targetUser = await registerAndLogin(request.agent(app), { email: "buduci-zaposleni@example.com", roleName: "user" });

    const { token } = await getCsrfToken(agent, "/admin/zaposleni/dodavanje");
    const res = await agent.post("/admin/zaposleni").type("form").send({
      CSRFToken: token,
      userId: targetUser._id.toString(),
    });

    assert.equal(res.status, 302);

    const created = await employeeRepo.findEmployeeByUserId(targetUser._id);
    assert.ok(created);
    assert.equal(created.isActive, true);

    const promotedUser = await userRepo.findUserById(targetUser._id);
    const employeeRole = await ensureRole("employee");
    assert.equal(String(promotedUser.role), String(employeeRole._id));
  });

  it("shows commission and appointment revenue on the employee's profile", async () => {
    const agent = request.agent(app);
    await registerAndLogin(agent, { email: "admin@example.com", roleName: "admin" });
    await ensureRole("employee");
    const targetUser = await registerAndLogin(request.agent(app), { email: "zarada@example.com", roleName: "user" });
    const { token } = await getCsrfToken(agent, "/admin/zaposleni/dodavanje");
    await agent.post("/admin/zaposleni").type("form").send({ CSRFToken: token, userId: targetUser._id.toString(), payType: "commission", commissionRate: 20 });
    const employee = await employeeRepo.findEmployeeByUserId(targetUser._id);

    const id = () => new mongoose.Types.ObjectId();
    const appointmentId = id();
    const startTime = new Date();
    await Appointment.create({
      _id: appointmentId,
      user: id(),
      service: id(),
      employee: employee._id,
      variant: { name: "Standard", duration: 30, price: 4000 },
      startTime,
      endTime: new Date(startTime.getTime() + 30 * 60000),
      status: "completed",
      discountApplied: 0,
    });
    await CommissionEntry.create({ earnerType: "employee", employee: employee._id, sourceType: "appointment", appointment: appointmentId, baseValue: 4000, rate: 20, amount: 800, status: "earned", earnedAt: startTime });

    const base = `/admin/zaposleni/detalji/${employee._id}`;
    // eleven more, so the full list needs a second page
    await CommissionEntry.insertMany(
      Array.from({ length: 11 }, () => ({ earnerType: "employee", employee: employee._id, sourceType: "appointment", appointment: id(), baseValue: 1000, rate: 20, amount: 200, status: "earned", earnedAt: startTime }))
    );

    const overview = await agent.get(base);
    assert.equal(overview.status, 200);
    assert.match(overview.text, /tab=provizije/);
    assert.doesNotMatch(overview.text, /Zarada od provizije/);

    const earnings = await agent.get(`${base}?tab=zarada`);
    assert.equal(earnings.status, 200);
    assert.match(earnings.text, /Zarada od provizije/);
    assert.match(earnings.text, /Prihod od termina/);
    assert.match(earnings.text, /4000 RSD/);
    assert.match(earnings.text, /admin-charts\.js/);

    const list = await agent.get(`${base}?tab=provizije&page=2`);
    assert.equal(list.status, 200);
    assert.match(list.text, /Sve provizije \(12\)/);
    assert.match(list.text, /Prikazano 11–12 od 12/);

    const payouts = await agent.get(`${base}?tab=isplate`);
    assert.equal(payouts.status, 200);
    assert.match(payouts.text, /Zabeleži isplatu/);

    if (process.env.DUMP_HTML) {
      const fs = await import("node:fs");
      for (const [name, res] of Object.entries({ overview, earnings, list, payouts })) fs.writeFileSync(`${process.env.DUMP_HTML}-${name}.html`, res.text);
    }
  });

  it("rejects creating a second employee profile for the same user", async () => {
    const agent = request.agent(app);
    await registerAndLogin(agent, { email: "admin@example.com", roleName: "admin" });
    await ensureRole("employee");

    const targetUser = await registerAndLogin(request.agent(app), { email: "zaposleni2@example.com", roleName: "user" });

    const { token: token1 } = await getCsrfToken(agent, "/admin/zaposleni/dodavanje");
    await agent.post("/admin/zaposleni").type("form").send({ CSRFToken: token1, userId: targetUser._id.toString() });

    const { token: token2 } = await getCsrfToken(agent, "/admin/zaposleni/dodavanje");
    const res = await agent.post("/admin/zaposleni").type("form").send({ CSRFToken: token2, userId: targetUser._id.toString() });

    assert.equal(res.status, 409);
  });

  it("updates an employee's active status and notes", async () => {
    const agent = request.agent(app);
    await registerAndLogin(agent, { email: "admin@example.com", roleName: "admin" });
    await ensureRole("employee");

    const targetUser = await registerAndLogin(request.agent(app), { email: "zaposleni3@example.com", roleName: "user" });

    const { token: createToken } = await getCsrfToken(agent, "/admin/zaposleni/dodavanje");
    await agent.post("/admin/zaposleni").type("form").send({ CSRFToken: createToken, userId: targetUser._id.toString() });

    const created = await employeeRepo.findEmployeeByUserId(targetUser._id);

    const { token: editToken } = await getCsrfToken(agent, `/admin/zaposleni/izmena/${created._id}`);
    const res = await agent
      .put(`/admin/zaposleni/${created._id}`)
      .type("form")
      .send({ CSRFToken: editToken, isActive: "false", notes: "Na bolovanju" });

    assert.equal(res.status, 302);
    const updated = await employeeRepo.findEmployeeById(created._id);
    assert.equal(updated.isActive, false);
    assert.equal(updated.notes, "Na bolovanju");
  });

  it("updates an employee's working hours as admin, bypassing the ownership check", async () => {
    const agent = request.agent(app);
    await registerAndLogin(agent, { email: "admin@example.com", roleName: "admin" });
    await ensureRole("employee");

    const targetUser = await registerAndLogin(request.agent(app), { email: "zaposleni4@example.com", roleName: "user" });

    const { token: createToken } = await getCsrfToken(agent, "/admin/zaposleni/dodavanje");
    await agent.post("/admin/zaposleni").type("form").send({ CSRFToken: createToken, userId: targetUser._id.toString() });

    const created = await employeeRepo.findEmployeeByUserId(targetUser._id);

    const { token: whToken } = await getCsrfToken(agent, `/admin/zaposleni/izmena/${created._id}`);
    const res = await agent.put(`/admin/zaposleni/${created._id}/radno-vreme`).type("form").send({
      CSRFToken: whToken,
      "workingHours[0][day]": "monday",
      "workingHours[0][slots][0][from]": "09:00",
      "workingHours[0][slots][0][to]": "17:00",
    });

    assert.equal(res.status, 302);
    const updated = await employeeRepo.findEmployeeById(created._id);
    assert.equal(updated.workingHours.length, 1);
  });

  it("deletes an employee", async () => {
    const agent = request.agent(app);
    await registerAndLogin(agent, { email: "admin@example.com", roleName: "admin" });
    await ensureRole("employee");

    const targetUser = await registerAndLogin(request.agent(app), { email: "zaposleni5@example.com", roleName: "user" });

    const { token: createToken } = await getCsrfToken(agent, "/admin/zaposleni/dodavanje");
    await agent.post("/admin/zaposleni").type("form").send({ CSRFToken: createToken, userId: targetUser._id.toString() });

    const created = await employeeRepo.findEmployeeByUserId(targetUser._id);

    const { token: deleteToken } = await getCsrfToken(agent, "/admin/zaposleni/dodavanje");
    const res = await agent.delete(`/admin/zaposleni/${created._id}`).set("X-CSRF-Token", deleteToken);

    assert.equal(res.status, 302);
    const found = await employeeRepo.findEmployeeById(created._id);
    assert.equal(found, null);
  });
});