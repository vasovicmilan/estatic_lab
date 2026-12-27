import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import * as dbHandler from "../setup/db-handler.js";
import commissionService from "../../../src/services/commission.service.js";
import employeeEarningsService from "../../../src/services/employee-earnings.service.js";
import Appointment from "../../../src/models/appointment.model.js";
import CommissionEntry from "../../../src/models/commission-entry.model.js";

const id = () => new mongoose.Types.ObjectId();

function appointment(employee, startTime, overrides = {}) {
  return {
    user: id(),
    service: id(),
    employee,
    variant: { name: "Standard", duration: 30, price: 2000 },
    startTime: new Date(startTime),
    endTime: new Date(new Date(startTime).getTime() + 30 * 60000),
    status: "completed",
    finalPrice: 2000,
    ...overrides,
  };
}

function commission(employee, earnedAt, amount, status = "earned") {
  return { earnerType: "employee", employee, sourceType: "appointment", appointment: id(), baseValue: amount * 10, rate: 10, amount, status, earnedAt: new Date(earnedAt) };
}

describe("employee earnings for the admin profile", () => {
  before(async () => {
    await dbHandler.connect();
  });
  after(async () => {
    await dbHandler.closeDatabase();
  });
  afterEach(async () => {
    await dbHandler.clearDatabase();
  });

  it("sums only this employee's completed appointments and earned commission, per Belgrade month", async () => {
    const employee = id();
    await Appointment.insertMany([
      appointment(employee, "2026-12-10T10:00:00Z"),
      appointment(employee, "2026-12-11T10:00:00Z", { finalPrice: 0, packagePurchase: id() }),
      appointment(employee, "2026-11-30T23:30:00Z"), // already December in Belgrade
      appointment(employee, "2026-11-05T10:00:00Z"),
      appointment(employee, "2024-03-05T10:00:00Z"), // older than 12 months
      appointment(employee, "2026-12-12T10:00:00Z", { status: "cancelled" }),
      appointment(id(), "2026-12-12T10:00:00Z"),
    ]);
    await CommissionEntry.insertMany([
      commission(employee, "2026-12-10T11:00:00Z", 200),
      commission(employee, "2024-03-05T11:00:00Z", 100),
      commission(employee, "2026-12-11T11:00:00Z", 999, "reversed"),
      commission(id(), "2026-12-10T11:00:00Z", 500),
    ]);

    const result = await employeeEarningsService.getEmployeeEarnings(employee.toString(), { now: new Date("2026-12-26T12:00:00Z") });
    const december = result.months.at(-1);

    assert.equal(result.months.length, 12);
    assert.deepEqual([december.count, december.fromPackage, december.charged, december.commission], [3, 1, 4000, 200]);
    assert.equal(result.months.at(-2).charged, 2000);
    assert.deepEqual([result.period.count, result.period.charged, result.period.commission], [4, 6000, 200]);
    assert.deepEqual([result.allTime.count, result.allTime.charged, result.allTime.commission], [5, 8000, 300]);
  });

  it("sums a partner's earned commission and the sales behind it", async () => {
    const partner = id();
    const entry = (earnedAt, baseValue, amount, status = "earned") => ({ earnerType: "partner", partner, sourceType: "order", order: id(), baseValue, rate: 10, amount, status, earnedAt: new Date(earnedAt) });
    await CommissionEntry.insertMany([
      entry("2026-12-01T10:00:00Z", 5000, 500),
      entry("2026-12-02T10:00:00Z", 1000, 100),
      entry("2024-01-02T10:00:00Z", 2000, 200),
      entry("2026-12-03T10:00:00Z", 9000, 900, "pending"),
    ]);

    const result = await commissionService.getPartnerEarnings(partner.toString(), { now: new Date("2026-12-26T12:00:00Z") });

    assert.deepEqual([result.months.at(-1).count, result.months.at(-1).base, result.months.at(-1).commission], [2, 6000, 600]);
    assert.deepEqual(result.allTime, { base: 8000, commission: 800 });
  });
});
