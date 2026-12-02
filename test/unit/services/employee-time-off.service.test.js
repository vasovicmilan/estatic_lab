import { describe, it } from "node:test";
import assert from "node:assert/strict";
import timeOffRepo from "../../../src/repositories/employee-time-off.repository.js";
import appointmentRepo from "../../../src/repositories/appointment.repository.js";
import employeeRepo from "../../../src/repositories/employee.repository.js";
import employeeTimeOffService from "../../../src/services/employee-time-off.service.js";
import { buildEmployee, id } from "../../helpers/factories.js";
import { getZonedComponents } from "../../../src/utils/date.time.util.js";

function futureDateString(daysAhead) {
  const d = new Date(Date.now() + daysAhead * 86400000);
  const { year, month, day } = getZonedComponents(d);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function setup(t, employee, { appointments = [] } = {}) {
  t.mock.method(employeeRepo, "findEmployeeById", async () => employee);
  t.mock.method(appointmentRepo, "findOverlappingAppointments", async () => appointments);
  let saved = null;
  t.mock.method(timeOffRepo, "createTimeOff", async (data) => {
    saved = { _id: id(), ...data };
    return saved;
  });
  return () => saved;
}

describe("employee-time-off.service createTimeOff", () => {
  it("creates a whole-day period spanning first day 00:00 to the end of the last day", async (t) => {
    const employee = buildEmployee();
    const getSaved = setup(t, employee);
    const from = futureDateString(10);
    const to = futureDateString(12);

    const result = await employeeTimeOffService.createTimeOff({
      employeeId: employee._id.toString(), dateFrom: from, dateTo: to, reason: "godisnji",
      actor: { userId: employee.userId, role: "employee" },
    });

    const saved = getSaved();
    assert.equal(saved.allDay, true);
    assert.equal(saved.reason, "godisnji");
    // 3 whole days (DST changes can make it 71h or 73h, never less than 3 days minus an hour)
    const hours = (saved.endTime - saved.startTime) / 3600000;
    assert.ok(hours >= 71 && hours <= 73, `got ${hours}h`);
    assert.deepEqual(result.conflicts, []);
  });

  it("creates an hours-only period for a single day", async (t) => {
    const employee = buildEmployee();
    const getSaved = setup(t, employee);
    const day = futureDateString(5);

    await employeeTimeOffService.createTimeOff({
      employeeId: employee._id.toString(), dateFrom: day, timeFrom: "13:00", timeTo: "15:00",
      actor: { userId: employee.userId, role: "admin" },
    });

    const saved = getSaved();
    assert.equal(saved.allDay, false);
    assert.equal((saved.endTime - saved.startTime) / 3600000, 2);
    assert.equal(saved.createdByRole, "admin");
  });

  it("rejects hours that span several days and an end before the start", async (t) => {
    const employee = buildEmployee();
    setup(t, employee);
    const actor = { userId: employee.userId, role: "admin" };
    await assert.rejects(() => employeeTimeOffService.createTimeOff({ employeeId: employee._id.toString(), dateFrom: futureDateString(5), dateTo: futureDateString(6), timeFrom: "09:00", timeTo: "10:00", actor }));
    await assert.rejects(() => employeeTimeOffService.createTimeOff({ employeeId: employee._id.toString(), dateFrom: futureDateString(5), timeFrom: "15:00", timeTo: "13:00", actor }));
  });

  it("lets an employee create only for themself", async (t) => {
    const employee = buildEmployee();
    setup(t, employee);
    await assert.rejects(
      () => employeeTimeOffService.createTimeOff({ employeeId: employee._id.toString(), dateFrom: futureDateString(5), actor: { userId: id(), role: "employee" } }),
      /samo za sebe/
    );
  });

  it("warns about appointments inside the period but still saves it, and never touches them", async (t) => {
    const employee = buildEmployee();
    const start = new Date(Date.now() + 5 * 86400000);
    const getSaved = setup(t, employee, { appointments: [{ _id: id(), startTime: start, endTime: new Date(start.getTime() + 3600000) }] });
    const day = futureDateString(5);

    const result = await employeeTimeOffService.createTimeOff({
      employeeId: employee._id.toString(), dateFrom: day, actor: { userId: employee.userId, role: "admin" },
    });

    assert.ok(getSaved());
    assert.equal(result.conflicts.length, 1);
  });
});
