import { describe, it } from "node:test";
import assert from "node:assert/strict";
import commissionRepo from "../../../src/repositories/commission-entry.repository.js";
import appointmentService from "../../../src/services/appointment.service.js";
import orderService from "../../../src/services/order.service.js";
import packagePurchaseService from "../../../src/services/package-purchase.service.js";
import commissionService from "../../../src/services/commission.service.js";
import { buildAppointment, buildEmployee, buildOrder, buildPartner, buildCoupon, id } from "../../helpers/factories.js";

function stubAll(t, { appointments = [], orders = [], packages = [], recorded = new Set() } = {}) {
  t.mock.method(appointmentService, "listCompletedAppointmentIdsSince", async () => appointments);
  t.mock.method(orderService, "listPartnerOrderIdsSince", async () => orders);
  t.mock.method(packagePurchaseService, "listCouponPurchaseIdsSince", async () => packages);
  t.mock.method(commissionRepo, "findRecordedSourceIds", async () => recorded);
  t.mock.method(commissionRepo, "countCommissionEntries", async () => 0);
}

describe("commission.service recordMissingCommissions", () => {
  it("does nothing for sources that already have a commission entry", async (t) => {
    const a = id();
    stubAll(t, { appointments: [a], recorded: new Set([String(a)]) });
    const getMock = t.mock.method(appointmentService, "getAppointmentForCommission", async () => null);
    const createMock = t.mock.method(commissionRepo, "createCommissionEntry", async () => ({}));

    const result = await commissionService.recordMissingCommissions({ orders: false, packages: false });

    assert.equal(getMock.mock.calls.length, 0);
    assert.equal(createMock.mock.calls.length, 0);
    assert.equal(result.appointmentsChecked, 0);
  });

  it("records the commission for a completed appointment that has none", async (t) => {
    const employee = buildEmployee({ payType: "commission", commissionRate: 20 });
    const appointment = buildAppointment({ employee, finalPrice: 4000, packagePurchase: null, coupon: null });
    stubAll(t, { appointments: [appointment._id] });
    t.mock.method(appointmentService, "getAppointmentForCommission", async () => appointment);
    const createMock = t.mock.method(commissionRepo, "createCommissionEntry", async () => ({}));

    const result = await commissionService.recordMissingCommissions({ orders: false, packages: false });

    assert.equal(createMock.mock.calls.length, 1);
    assert.equal(createMock.mock.calls[0].arguments[0].earnerType, "employee");
    assert.equal(createMock.mock.calls[0].arguments[0].amount, 800);
    assert.equal(result.appointmentsChecked, 1);
  });

  it("asks for orders without the terminal no-commission statuses", async (t) => {
    stubAll(t);
    const listMock = t.mock.method(orderService, "listPartnerOrderIdsSince", async () => []);

    await commissionService.recordMissingCommissions({ appointments: false, packages: false });

    assert.deepEqual(listMock.mock.calls[0].arguments[1].excludeStatuses, ["cancelled", "returned", "refunded"]);
  });

  it("records a pending order commission and promotes it right away when the order is already completed", async (t) => {
    const partner = buildPartner({ commissionRateProducts: 10 });
    const order = buildOrder({ totalPrice: 5000, coupon: buildCoupon({ partner }) });
    stubAll(t, { orders: [{ id: order._id, status: "completed" }] });
    t.mock.method(orderService, "getOrderForCommission", async () => order);
    const createMock = t.mock.method(commissionRepo, "createCommissionEntry", async () => ({}));
    const pending = { _id: id() };
    t.mock.method(commissionRepo, "findUnearnedCommissionByOrder", async () => pending);
    const updateMock = t.mock.method(commissionRepo, "updateCommissionEntryById", async () => ({}));

    await commissionService.recordMissingCommissions({ appointments: false, packages: false });

    assert.equal(createMock.mock.calls[0].arguments[0].status, "pending");
    assert.equal(updateMock.mock.calls[0].arguments[1].status, "earned");
  });

  it("keeps going when one source throws", async (t) => {
    const bad = id();
    const good = buildAppointment({ employee: buildEmployee({ payType: "commission", commissionRate: 10 }), finalPrice: 1000, packagePurchase: null, coupon: null });
    stubAll(t, { appointments: [bad, good._id] });
    t.mock.method(appointmentService, "getAppointmentForCommission", async (appointmentId) => {
      if (appointmentId === String(bad)) throw new Error("db down");
      return good;
    });
    t.mock.method(commissionRepo, "createCommissionEntry", async () => ({}));

    const result = await commissionService.recordMissingCommissions({ orders: false, packages: false });

    assert.equal(result.appointmentsChecked, 1);
  });
});

describe("commission-entry filter createdSince", () => {
  it("translates createdSince into a createdAt lower bound", async () => {
    const { buildCommissionEntryFilter } = await import("../../../src/repositories/filters/commission-entry.filter.js");
    const d = new Date();
    assert.deepEqual(buildCommissionEntryFilter({ createdSince: d }), { createdAt: { $gte: d } });
  });
});
