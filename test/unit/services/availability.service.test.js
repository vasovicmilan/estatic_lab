import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import employeeRepo from "../../../src/repositories/employee.repository.js";
import appointmentRepo from "../../../src/repositories/appointment.repository.js";
import employeeTimeOffRepo from "../../../src/repositories/employee-time-off.repository.js";
import externalBusyIntervalRepo from "../../../src/repositories/external-busy-interval.repository.js";
import serviceService from "../../../src/services/service.service.js";
import * as availabilityService from "../../../src/services/availability.service.js";
import { buildEmployee, buildServicePackageVariant, id } from "../../helpers/factories.js";
import { getZonedComponents } from "../../../src/utils/date.time.util.js";
import { timeStringToDate } from "../../../src/utils/working-hours.util.js";
import siteSettingsRepo from "../../../src/repositories/site-settings.repository.js";
import { loadRuntimeSettings } from "../../../src/config/runtime-settings.cache.js";

// No appointment is waiting for a therapist unless a test says so (the query needs a database).
mock.method(appointmentRepo, "findUnassignedAppointments", async () => []);

// Slot instants are real UTC Date objects representing Belgrade wall-clock
// time - reading them back with Date's own getHours()/getMinutes() answers
// "what hour is this in the TEST RUNNER's own timezone", not Belgrade, so
// assertions have to go through the same Belgrade-aware conversion the app
// itself now uses everywhere.
function belgradeTimeLabel(date) {
  const { hour, minute } = getZonedComponents(date);
  return `${hour}:${String(minute).padStart(2, "0")}`;
}

const DAY_NAMES = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

// always a future date (never rejected as "in the past"), with its real weekday name
// computed at test-run time so the fixture's workingHours always matches
function futureDateOnDay() {
  const date = new Date();
  date.setDate(date.getDate() + 14);
  date.setHours(0, 0, 0, 0);
  return { date, dayName: DAY_NAMES[date.getDay()] };
}

describe("availability.service", () => {
  describe("getAvailableSlots - input validation", () => {
    it("requires serviceId, servicePackageId, and date", async () => {
      await assert.rejects(() => availabilityService.getAvailableSlots({ servicePackageId: "x", date: new Date() }), (err) => err.statusCode === 400);
      await assert.rejects(() => availabilityService.getAvailableSlots({ serviceId: "x", date: new Date() }), (err) => err.statusCode === 400);
      await assert.rejects(() => availabilityService.getAvailableSlots({ serviceId: "x", servicePackageId: "y" }), (err) => err.statusCode === 400);
    });

    it("rejects a date in the past", async () => {
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      await assert.rejects(
        () => availabilityService.getAvailableSlots({ serviceId: "x", servicePackageId: "y", date: yesterday }),
        (err) => err.statusCode === 400
      );
    });
  });

  describe("getAvailableSlots - single employee slot math", () => {
    it("returns evenly-stepped slots covering the full working window when nothing is booked", async (t) => {
      const { date, dayName } = futureDateOnDay();
      const variant = buildServicePackageVariant({ duration: 60 });
      t.mock.method(serviceService, "getActiveVariant", async () => ({ variant, service: {} }));

      const employee = buildEmployee({ workingHours: [{ day: dayName, slots: [{ from: "09:00", to: "12:00" }] }] });
      t.mock.method(employeeRepo, "findEmployeeById", async () => employee);
      t.mock.method(appointmentRepo, "findBusyIntervals", async () => []);
      t.mock.method(employeeTimeOffRepo, "findByEmployeeAndRange", async () => []);
      t.mock.method(externalBusyIntervalRepo, "findByEmployeeAndRange", async () => []);

      const slots = await availabilityService.getAvailableSlots({
        serviceId: id().toString(),
        servicePackageId: id().toString(),
        employeeId: employee._id.toString(),
        date,
      });

      // 09:00-12:00 on the 30-min grid, 60-min service -> 09:00, 09:30, 10:00,
      // 10:30, 11:00 (11:30 would end at 12:30, past the 12:00 close, so it's excluded)
      const slotTimes = slots.map((s) => belgradeTimeLabel(s.startTime));
      assert.deepEqual(slotTimes, ["9:00", "9:30", "10:00", "10:30", "11:00"]);
    });

    it("offers grid-aligned start times independent of the service's own duration (e.g. a 45-min service still starts on :00/:30)", async (t) => {
      const { date, dayName } = futureDateOnDay();
      const variant = buildServicePackageVariant({ duration: 45 });
      t.mock.method(serviceService, "getActiveVariant", async () => ({ variant, service: {} }));

      const employee = buildEmployee({ workingHours: [{ day: dayName, slots: [{ from: "09:00", to: "10:30" }] }] });
      t.mock.method(employeeRepo, "findEmployeeById", async () => employee);
      t.mock.method(appointmentRepo, "findBusyIntervals", async () => []);
      t.mock.method(employeeTimeOffRepo, "findByEmployeeAndRange", async () => []);
      t.mock.method(externalBusyIntervalRepo, "findByEmployeeAndRange", async () => []);

      const slots = await availabilityService.getAvailableSlots({
        serviceId: id().toString(),
        servicePackageId: id().toString(),
        employeeId: employee._id.toString(),
        date,
      });

      // 09:00-10:30, 45-min service, 30-min grid -> 09:00 (ends 09:45), 09:30
      // (ends 10:15). NOT 09:45/10:30 - those would be off-grid start times.
      const slotTimes = slots.map((s) => belgradeTimeLabel(s.startTime));
      assert.deepEqual(slotTimes, ["9:00", "9:30"]);
    });

    it("removes employee time off exactly, with NO buffer around it", async (t) => {
      const { date, dayName } = futureDateOnDay();
      const variant = buildServicePackageVariant({ duration: 60 });
      t.mock.method(serviceService, "getActiveVariant", async () => ({ variant, service: {} }));

      const employee = buildEmployee({ workingHours: [{ day: dayName, slots: [{ from: "09:00", to: "13:00" }] }] });
      t.mock.method(employeeRepo, "findEmployeeById", async () => employee);
      t.mock.method(appointmentRepo, "findBusyIntervals", async () => []);
      t.mock.method(externalBusyIntervalRepo, "findByEmployeeAndRange", async () => []);
      // out 10:00-11:00 -> unlike an appointment there is no 30-min buffer, so 09:00 (ends 10:00) and 11:00 stay bookable
      t.mock.method(employeeTimeOffRepo, "findByEmployeeAndRange", async () => [{ startTime: timeStringToDate(date, "10:00"), endTime: timeStringToDate(date, "11:00") }]);

      const slots = await availabilityService.getAvailableSlots({
        serviceId: id().toString(),
        servicePackageId: id().toString(),
        employeeId: employee._id.toString(),
        date,
      });

      assert.deepEqual(slots.map((s) => belgradeTimeLabel(s.startTime)), ["9:00", "11:00", "11:30", "12:00"]);
    });

    it("offers no slots at all when the employee is out for the whole day", async (t) => {
      const { date, dayName } = futureDateOnDay();
      const variant = buildServicePackageVariant({ duration: 60 });
      t.mock.method(serviceService, "getActiveVariant", async () => ({ variant, service: {} }));

      const employee = buildEmployee({ workingHours: [{ day: dayName, slots: [{ from: "09:00", to: "17:00" }] }] });
      t.mock.method(employeeRepo, "findEmployeeById", async () => employee);
      t.mock.method(appointmentRepo, "findBusyIntervals", async () => []);
      t.mock.method(externalBusyIntervalRepo, "findByEmployeeAndRange", async () => []);
      t.mock.method(employeeTimeOffRepo, "findByEmployeeAndRange", async () => [{ startTime: timeStringToDate(date, "00:00"), endTime: new Date(timeStringToDate(date, "00:00").getTime() + 24 * 3600000) }]);

      const slots = await availabilityService.getAvailableSlots({
        serviceId: id().toString(),
        servicePackageId: id().toString(),
        employeeId: employee._id.toString(),
        date,
      });

      assert.deepEqual(slots, []);
    });

    it("removes the busy interval PLUS a 30-minute buffer on both sides", async (t) => {
      const { date, dayName } = futureDateOnDay();
      const variant = buildServicePackageVariant({ duration: 60 });
      t.mock.method(serviceService, "getActiveVariant", async () => ({ variant, service: {} }));

      const employee = buildEmployee({ workingHours: [{ day: dayName, slots: [{ from: "09:00", to: "13:00" }] }] });
      t.mock.method(employeeRepo, "findEmployeeById", async () => employee);

      const busyStart = timeStringToDate(date, "10:00");
      const busyEnd = timeStringToDate(date, "11:00");
      t.mock.method(appointmentRepo, "findBusyIntervals", async () => [{ startTime: busyStart, endTime: busyEnd }]);
      t.mock.method(employeeTimeOffRepo, "findByEmployeeAndRange", async () => []);
      t.mock.method(externalBusyIntervalRepo, "findByEmployeeAndRange", async () => []);

      const slots = await availabilityService.getAvailableSlots({
        serviceId: id().toString(),
        servicePackageId: id().toString(),
        employeeId: employee._id.toString(),
        date,
      });

      // busy 10:00-11:00 + 30min buffer on each side -> effectively blocked 09:30-11:30.
      // Working hours are 09:00-13:00, so: [09:00-09:30] is only 30min (too short for a
      // 60min slot, so 09:00 must NOT appear), and [11:30-13:00] is 90min - on the 30-min
      // grid that fits two 60-min slots: 11:30 (ends 12:30) and 12:00 (ends 13:00 exactly).
      const slotTimes = slots.map((s) => belgradeTimeLabel(s.startTime));
      assert.deepEqual(slotTimes, ["11:30", "12:00"]);
    });

    it("returns no slots on a day the employee doesn't work", async (t) => {
      const { date } = futureDateOnDay();
      const variant = buildServicePackageVariant({ duration: 60 });
      t.mock.method(serviceService, "getActiveVariant", async () => ({ variant, service: {} }));

      const employee = buildEmployee({ workingHours: [] }); // no working hours at all
      t.mock.method(employeeRepo, "findEmployeeById", async () => employee);
      t.mock.method(appointmentRepo, "findBusyIntervals", async () => []);
      t.mock.method(employeeTimeOffRepo, "findByEmployeeAndRange", async () => []);

      const slots = await availabilityService.getAvailableSlots({
        serviceId: id().toString(),
        servicePackageId: id().toString(),
        employeeId: employee._id.toString(),
        date,
      });

      assert.equal(slots.length, 0);
    });
  });

  describe("getAvailableSlots - multi-employee merge", () => {
    it("merges slots across employees, deduplicating identical start times", async (t) => {
      const { date, dayName } = futureDateOnDay();
      const variant = buildServicePackageVariant({ duration: 60 });
      t.mock.method(serviceService, "getActiveVariant", async () => ({ variant, service: {} }));

      const employeeA = buildEmployee({ workingHours: [{ day: dayName, slots: [{ from: "09:00", to: "10:00" }] }] });
      const employeeB = buildEmployee({ workingHours: [{ day: dayName, slots: [{ from: "09:00", to: "10:00" }] }] });
      t.mock.method(employeeRepo, "findEmployeesByService", async () => [employeeA, employeeB]);
      t.mock.method(appointmentRepo, "findBusyIntervals", async () => []);
      t.mock.method(employeeTimeOffRepo, "findByEmployeeAndRange", async () => []);
      t.mock.method(externalBusyIntervalRepo, "findByEmployeeAndRange", async () => []);

      const slots = await availabilityService.getAvailableSlots({
        serviceId: id().toString(),
        servicePackageId: id().toString(),
        date, // no employeeId -> merge mode
      });

      assert.equal(slots.length, 1, "both employees free at 09:00 should collapse into one slot entry");
      assert.equal(slots[0].employeeIds.length, 2);
    });

    it("returns an empty array when no employee can perform the service", async (t) => {
      const variant = buildServicePackageVariant({ duration: 60 });
      t.mock.method(serviceService, "getActiveVariant", async () => ({ variant, service: {} }));
      t.mock.method(employeeRepo, "findEmployeesByService", async () => []);

      const { date } = futureDateOnDay();
      const slots = await availabilityService.getAvailableSlots({ serviceId: id().toString(), servicePackageId: id().toString(), date });

      assert.deepEqual(slots, []);
    });
  });

  describe("findAvailableEmployees", () => {
    it("returns every free employee who's actually on shift, skipping busy ones", async (t) => {
      const { date, dayName } = futureDateOnDay();
      const start = new Date(date);
      start.setHours(10, 0, 0, 0);
      const end = new Date(start.getTime() + 60 * 60000);

      const workingHours = [{ day: dayName, slots: [{ from: "09:00", to: "17:00" }] }];
      const busyEmployee = buildEmployee({ workingHours });
      const freeEmployee = buildEmployee({ workingHours });
      t.mock.method(employeeRepo, "findEmployeesByService", async () => [busyEmployee, freeEmployee]);
      t.mock.method(appointmentRepo, "findOverlappingAppointments", async (employeeId) =>
        String(employeeId) === String(busyEmployee._id) ? [{ _id: id() }] : []
      );
      t.mock.method(externalBusyIntervalRepo, "existsOverlapping", async () => false);
      t.mock.method(employeeTimeOffRepo, "existsOverlapping", async () => false);

      const result = await availabilityService.findAvailableEmployees(id().toString(), start, end);

      assert.equal(result.length, 1);
      assert.equal(String(result[0]._id), String(freeEmployee._id));
    });

    it("excludes an employee who isn't scheduled to work this window, even with zero conflicting appointments", async (t) => {
      const { date, dayName } = futureDateOnDay();
      const start = new Date(date);
      start.setHours(10, 0, 0, 0);
      const end = new Date(start.getTime() + 60 * 60000);

      // works a DIFFERENT day than the requested slot - has no appointments at all,
      // which would make them look "free" by conflict-checking alone
      const otherDay = dayName === "monday" ? "tuesday" : "monday";
      const offShiftEmployee = buildEmployee({ workingHours: [{ day: otherDay, slots: [{ from: "09:00", to: "17:00" }] }] });
      t.mock.method(employeeRepo, "findEmployeesByService", async () => [offShiftEmployee]);
      t.mock.method(appointmentRepo, "findOverlappingAppointments", async () => []);

      const result = await availabilityService.findAvailableEmployees(id().toString(), start, end);

      assert.deepEqual(result, []);
    });

    it("returns an empty array when every on-shift candidate is busy", async (t) => {
      const { date, dayName } = futureDateOnDay();
      const start = new Date(date);
      start.setHours(10, 0, 0, 0);
      const end = new Date(start.getTime() + 60 * 60000);

      t.mock.method(employeeRepo, "findEmployeesByService", async () => [
        buildEmployee({ workingHours: [{ day: dayName, slots: [{ from: "09:00", to: "17:00" }] }] }),
      ]);
      t.mock.method(appointmentRepo, "findOverlappingAppointments", async () => [{ _id: id() }]);
      t.mock.method(externalBusyIntervalRepo, "existsOverlapping", async () => false);
      t.mock.method(employeeTimeOffRepo, "existsOverlapping", async () => false);

      const result = await availabilityService.findAvailableEmployees(id().toString(), start, end);

      assert.deepEqual(result, []);
    });
  });

  // Salon-wide closed day (site-settings.model.js's closedDates) - a HARD
  // override checked before any individual employee's own Employee.workingHours
  // is even looked at. Drives the real runtime-settings.cache.js cache via the
  // real loadRuntimeSettings() (not a stubbed isDateClosed) so this exercises
  // the exact same code path production traffic does; t.after restores the
  // cache to "no closed dates" afterwards so later tests in this file/process
  // aren't affected by the mutation.
  describe("closed-day override (site-settings.closedDates)", () => {
    it("getAvailableSlots returns no slots at all for a closed day, regardless of any employee's own schedule", async (t) => {
      const { date, dayName } = futureDateOnDay();
      const variant = buildServicePackageVariant({ duration: 60 });
      t.mock.method(serviceService, "getActiveVariant", async () => ({ variant, service: {} }));
      const employee = buildEmployee({ workingHours: [{ day: dayName, slots: [{ from: "09:00", to: "17:00" }] }] });
      t.mock.method(employeeRepo, "findEmployeesByService", async () => [employee]);
      t.mock.method(appointmentRepo, "findBusyIntervals", async () => []);
      t.mock.method(employeeTimeOffRepo, "findByEmployeeAndRange", async () => []);
      t.mock.method(externalBusyIntervalRepo, "findByEmployeeAndRange", async () => []);

      t.mock.method(siteSettingsRepo, "findOrCreateSiteSettings", async () => ({
        bookingPolicy: {},
        currency: {},
        workingHours: [],
        closedDates: [{ date, reason: "Test praznik", recurringYearly: false }],
      }));
      await loadRuntimeSettings();

      const result = await availabilityService.getAvailableSlots({ serviceId: id().toString(), servicePackageId: id().toString(), date });
      assert.deepEqual(result, []);

      // restore the cache to "unconfigured" for any test running after this one
      t.mock.method(siteSettingsRepo, "findOrCreateSiteSettings", async () => ({ bookingPolicy: {}, currency: {}, workingHours: [], closedDates: [] }));
      await loadRuntimeSettings();
    });

    it("findAvailableEmployees rejects a booking attempt on a closed day even with a perfectly free employee", async (t) => {
      const { date, dayName } = futureDateOnDay();
      const start = new Date(date);
      start.setHours(10, 0, 0, 0);
      const end = new Date(start.getTime() + 60 * 60000);

      t.mock.method(employeeRepo, "findEmployeesByService", async () => [
        buildEmployee({ workingHours: [{ day: dayName, slots: [{ from: "09:00", to: "17:00" }] }] }),
      ]);
      t.mock.method(appointmentRepo, "findOverlappingAppointments", async () => []);
      t.mock.method(externalBusyIntervalRepo, "existsOverlapping", async () => false);
      t.mock.method(employeeTimeOffRepo, "existsOverlapping", async () => false);

      t.mock.method(siteSettingsRepo, "findOrCreateSiteSettings", async () => ({
        bookingPolicy: {},
        currency: {},
        workingHours: [],
        closedDates: [{ date, reason: "Test praznik", recurringYearly: false }],
      }));
      await loadRuntimeSettings();

      const result = await availabilityService.findAvailableEmployees(id().toString(), start, end);
      assert.deepEqual(result, []);

      // restore the cache to "unconfigured" for any test running after this one
      t.mock.method(siteSettingsRepo, "findOrCreateSiteSettings", async () => ({ bookingPolicy: {}, currency: {}, workingHours: [], closedDates: [] }));
      await loadRuntimeSettings();
    });
  });
});