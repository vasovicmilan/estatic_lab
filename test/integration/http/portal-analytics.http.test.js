import "../setup/enable-club.js";
import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import request from "supertest";
import { createTestApp, closeTestApp, clearTestDatabase } from "../setup/test-app.js";
import { registerAndLogin, ensureRole } from "../../helpers/session.js";
import employeeRepo from "../../../src/repositories/employee.repository.js";
import partnerService from "../../../src/services/partner.service.js";
import Appointment from "../../../src/models/appointment.model.js";
import CommissionEntry from "../../../src/models/commission-entry.model.js";
import Role from "../../../src/models/role.model.js";
import ClubCard from "../../../src/models/club-card.model.js";
import User from "../../../src/models/user.model.js";

const id = () => new mongoose.Types.ObjectId();
const DAY = 24 * 60 * 60 * 1000;

function appointment(employee, startTime, overrides = {}) {
  return {
    user: id(),
    service: id(),
    employee,
    variant: { name: "Standard", duration: 30, price: 7777 },
    startTime,
    endTime: new Date(startTime.getTime() + 30 * 60000),
    status: "completed",
    finalPrice: 7777,
    contactSnapshot: { firstName: "Tajna", lastName: "Klijentkinja", email: "tajna@example.com", phone: { hash: "h", encrypted: "e" } },
    ...overrides,
  };
}

async function loginAsEmployee(app, { payType = "commission" } = {}) {
  const agent = request.agent(app);
  let employee;
  await registerAndLogin(agent, {
    email: "radnik@example.com",
    roleName: "employee",
    beforeLogin: async (user) => {
      employee = await employeeRepo.createEmployee({ userId: user._id, isActive: true, payType, ...(payType === "commission" ? { commissionRate: 10 } : {}) });
    },
  });
  return { agent, employeeId: employee._id };
}

describe("analytics tabs of the portals (HTTP)", () => {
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

  it("shows an employee their own work and earnings, but not the business revenue or client names", async () => {
    const { agent, employeeId } = await loginAsEmployee(app);
    const yesterday = new Date(Date.now() - DAY);
    await Appointment.insertMany([appointment(employeeId, yesterday), appointment(employeeId, new Date(Date.now() + DAY), { status: "confirmed" })]);
    await CommissionEntry.create({ earnerType: "employee", employee: employeeId, sourceType: "appointment", appointment: id(), baseValue: 7777, rate: 10, amount: 777, status: "earned", earnedAt: yesterday });

    const work = await agent.get("/moj-nalog/analitika");
    assert.equal(work.status, 200);
    assert.match(work.text, /Moji termini/);
    assert.match(work.text, /data-chart=/);
    assert.match(work.text, /href="\/moj-nalog\/analitika\/zarada"/);
    assert.doesNotMatch(work.text, /Tajna/);

    const earnings = await agent.get("/moj-nalog/analitika/zarada");
    assert.equal(earnings.status, 200);
    assert.match(earnings.text, /Moja zarada/);
    assert.match(earnings.text, /777/);
    assert.doesNotMatch(earnings.text, /7\.?777/);
  });

  it("gives a salaried employee no earnings tab", async () => {
    const { agent } = await loginAsEmployee(app, { payType: "salary" });

    const work = await agent.get("/moj-nalog/analitika");
    assert.equal(work.status, 200);
    assert.doesNotMatch(work.text, /analitika\/zarada/);

    const earnings = await agent.get("/moj-nalog/analitika/zarada");
    assert.equal(earnings.status, 302);
    assert.equal(earnings.headers.location, "/moj-nalog/analitika");
  });

  it("shows a partner only their own sales", async () => {
    const agent = request.agent(app);
    let partner;
    await registerAndLogin(agent, {
      email: "partner@example.com",
      roleName: "user",
      beforeLogin: async (user) => {
        await ensureRole("partner");
        partner = await partnerService.createPartner({ userId: user._id, commissionRateServices: 10, commissionRateProducts: 5 });
      },
    });
    const partnerId = partner.id || partner._id;
    const entry = (owner, baseValue, amount) => ({ earnerType: "partner", partner: owner, sourceType: "order", order: id(), baseValue, rate: 10, amount, status: "earned", earnedAt: new Date() });
    await CommissionEntry.insertMany([entry(partnerId, 4000, 400), entry(id(), 99000, 9900)]);

    const res = await agent.get("/moj-partner-nalog/analitika");
    assert.equal(res.status, 200);
    assert.match(res.text, /Moje preporuke/);
    assert.match(res.text, /4\.?000/);
    assert.doesNotMatch(res.text, /99\.?000/);
  });

  it("shows a trainer the members they brought in", async () => {
    const agent = request.agent(app);
    await ensureRole("admin");
    await Role.create({ name: "club trainer", priority: 45, permissions: ["access_club", "manage_club_schedule"] });
    const trainer = await registerAndLogin(agent, { email: "trener@example.com", roleName: "club trainer" });
    const member = await User.create({ ...(await User.findById(trainer._id).lean()), _id: id(), email: "clan@example.com", firstName: "Mika", lastName: "Clan", googleId: undefined });
    await ClubCard.create({ user: member._id, number: "K-1", referredBy: trainer._id });

    const res = await agent.get("/nalog/klub/analitika");
    assert.equal(res.status, 200);
    assert.match(res.text, /Za obnovu članarine/);
    assert.match(res.text, /Mika Clan/);
  });

  it("keeps the trainer analytics away from an ordinary user and from guests", async () => {
    const agent = request.agent(app);
    await registerAndLogin(agent, { email: "korisnik@example.com", roleName: "user" });

    assert.equal((await agent.get("/nalog/klub/analitika")).status, 403);
    assert.equal((await agent.get("/moj-nalog/analitika")).status, 403);
    assert.equal((await agent.get("/moj-partner-nalog/analitika")).status, 403);
    assert.equal((await request(app).get("/moj-nalog/analitika")).status, 302);
  });
});
