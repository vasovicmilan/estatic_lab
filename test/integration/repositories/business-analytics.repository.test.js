import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import * as dbHandler from "../setup/db-handler.js";
import analyticsRepo from "../../../src/repositories/business-analytics.repository.js";
import Appointment from "../../../src/models/appointment.model.js";
import Order from "../../../src/models/order.model.js";
import PackagePurchase from "../../../src/models/package-purchase.model.js";
import Coupon from "../../../src/models/coupon.model.js";
import Service from "../../../src/models/service.model.js";
import Package from "../../../src/models/package.model.js";
import "../../../src/models/user.model.js";
import "../../../src/models/employee.model.js";

const FROM = new Date("2026-12-01T00:00:00.000Z");
const TO = new Date("2027-01-01T00:00:00.000Z");
const oid = () => new mongoose.Types.ObjectId();

function appointment(overrides = {}) {
  const start = overrides.startTime || new Date("2026-12-10T09:00:00.000Z");
  return {
    user: oid(),
    service: oid(),
    variant: { name: "60 minuta", duration: 60, price: 3000 },
    startTime: start,
    endTime: new Date(start.getTime() + 3600000),
    status: "completed",
    finalPrice: 3000,
    contactSnapshot: { firstName: "Marko", lastName: "M", email: "m@example.com", phone: { hash: "h", encrypted: "e" } },
    ...overrides,
  };
}

describe("business-analytics.repository", () => {
  before(() => dbHandler.connect());
  after(() => dbHandler.closeDatabase());
  afterEach(() => dbHandler.clearDatabase());

  it("counts appointments per status inside the window only", async () => {
    await Appointment.insertMany([
      appointment({ status: "completed" }),
      appointment({ status: "completed", startTime: new Date("2026-12-11T10:00:00.000Z") }),
      appointment({ status: "cancelled", cancelledBy: "user", finalPrice: 0 }),
      appointment({ status: "completed", startTime: new Date("2026-11-20T10:00:00.000Z") }), // outside
    ]);
    const rows = await analyticsRepo.appointmentStatusTotals(FROM, TO);
    const by = Object.fromEntries(rows.map((r) => [r.status, r]));
    assert.equal(by.completed.count, 2);
    assert.equal(by.completed.paid, 6000);
    assert.equal(by.completed.listValue, 6000);
    assert.equal(by.cancelled.count, 1);
  });

  it("splits services by status and resolves the service name", async () => {
    const service = await Service.collection.insertOne({ name: "Masaža", isActive: true });
    await Appointment.insertMany([
      appointment({ service: service.insertedId, status: "completed" }),
      appointment({ service: service.insertedId, status: "cancelled", cancelledBy: "admin" }),
    ]);
    const rows = await analyticsRepo.appointmentsByServiceAndStatus(FROM, TO);
    assert.equal(rows.length, 2);
    assert.ok(rows.every((r) => r.name === "Masaža"));
    assert.deepEqual(rows.map((r) => r.status).sort(), ["cancelled", "completed"]);
  });

  it("reports who cancelled, rejected or marked a no-show", async () => {
    await Appointment.insertMany([
      appointment({ status: "cancelled", cancelledBy: "user" }),
      appointment({ status: "cancelled", cancelledBy: "user" }),
      appointment({ status: "rejected", rejectedBy: "employee" }),
      appointment({ status: "no_show", noShowBy: "admin" }),
    ]);
    const rows = await analyticsRepo.appointmentLossesByActor(FROM, TO);
    const key = (r) => `${r.status}.${r.by}`;
    assert.equal(rows.find((r) => key(r) === "cancelled.user").count, 2);
    assert.equal(rows.find((r) => key(r) === "rejected.employee").count, 1);
    assert.equal(rows.find((r) => key(r) === "no_show.admin").count, 1);
  });

  it("buckets appointments by Belgrade day", async () => {
    // 23:30Z on 10 Dec is already 11 Dec in Belgrade
    await Appointment.insertMany([appointment({ startTime: new Date("2026-12-10T23:30:00.000Z") })]);
    const rows = await analyticsRepo.appointmentsByBucketAndStatus(FROM, TO, "day");
    assert.equal(rows[0].bucket, "2026-12-11");
    const monthly = await analyticsRepo.appointmentsByBucketAndStatus(FROM, TO, "month");
    assert.equal(monthly[0].bucket, "2026-12");
  });

  it("returns weekday and local hour of the calendar load, ignoring cancelled slots", async () => {
    // Thu 10 Dec 2026 09:00Z = 10:00 Belgrade; Mongo dayOfWeek: Thursday = 5
    await Appointment.insertMany([appointment(), appointment({ status: "cancelled", cancelledBy: "user" })]);
    const rows = await analyticsRepo.appointmentLoadByWeekdayAndHour(FROM, TO);
    assert.deepEqual(rows, [{ dow: 5, hour: 10, count: 1 }]);
  });

  it("groups products by status with units and value", async () => {
    const productId = oid();
    const item = { product: productId, variant: oid(), title: "ESMA", variantLabel: "50ml", sku: "e1", price: 2000, quantity: 2, image: "/x.webp" };
    const order = (status) => ({ items: [item], subtotal: 4000, totalPrice: 4000, status, user: oid(), contactSnapshot: { firstName: "A", lastName: "B", email: "a@example.com" }, phone: "p", address: {}, cancelToken: `t${Math.random()}` });
    await Order.collection.insertMany([
      { ...order("completed"), createdAt: new Date("2026-12-05T10:00:00Z") },
      { ...order("cancelled"), createdAt: new Date("2026-12-06T10:00:00Z") },
    ]);
    const rows = await analyticsRepo.productsByStatus(FROM, TO);
    const by = Object.fromEntries(rows.map((r) => [r.status, r]));
    assert.equal(by.completed.units, 2);
    assert.equal(by.completed.value, 4000);
    assert.equal(by.cancelled.title, "ESMA");
  });

  it("groups package purchases per package and status with session usage", async () => {
    const pkg = await Package.collection.insertOne({ name: "Paket 10", isActive: true });
    const purchase = (status, used) => ({ user: oid(), package: pkg.insertedId, items: [{ service: oid(), servicePackageId: oid(), sessionsTotal: 10, sessionsUsed: used, sessionsReserved: 0, unitPrice: 3000 }], originalPrice: 30000, discountApplied: 0, pricePaid: 27000, purchasedBy: oid(), status, createdAt: new Date("2026-12-07T10:00:00Z") });
    await PackagePurchase.collection.insertMany([purchase("active", 4), purchase("cancelled", 0)]);
    const rows = await analyticsRepo.packagesByPackageAndStatus(FROM, TO);
    const active = rows.find((r) => r.status === "active");
    assert.equal(active.name, "Paket 10");
    assert.equal(active.sessionsTotal, 10);
    assert.equal(active.sessionsUsed, 4);
    assert.equal(rows.find((r) => r.status === "cancelled").value, 27000);
  });

  it("counts coupon redemptions in the window by coupon, target and origin, and the releases", async () => {
    await Coupon.collection.insertMany([
      {
        code: "TEST10", discountType: "percentage", discountValue: 10, origin: "manual",
        usageHistory: [
          { user: oid(), appointment: oid(), discountAmount: 300, usedAt: new Date("2026-12-05T10:00:00Z") },
          { user: oid(), order: oid(), discountAmount: 200, usedAt: new Date("2026-12-06T10:00:00Z") },
          { user: oid(), appointment: oid(), discountAmount: 999, usedAt: new Date("2026-10-06T10:00:00Z") }, // outside
        ],
        releaseHistory: [{ user: oid(), appointment: oid(), discountAmount: 300, usedAt: new Date("2026-12-05T10:00:00Z"), releasedAt: new Date("2026-12-08T10:00:00Z"), reason: "auto" }],
      },
    ]);
    const byCoupon = await analyticsRepo.couponUsageByCoupon(FROM, TO);
    assert.deepEqual(byCoupon, [{ code: "TEST10", origin: "manual", count: 2, discount: 500 }]);

    const targets = await analyticsRepo.couponUsageByTargetAndOrigin(FROM, TO);
    assert.equal(targets.find((r) => r.target === "appointment").count, 1);
    assert.equal(targets.find((r) => r.target === "order").discount, 200);

    const releases = await analyticsRepo.couponReleases(FROM, TO);
    assert.deepEqual(releases, [{ reason: "auto", count: 1, discount: 300 }]);
  });
});
