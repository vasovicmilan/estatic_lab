import { describe, it, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import eventEmitter from "../../../src/events/event.emitter.js";
import appointmentRepo from "../../../src/repositories/appointment.repository.js";
import userService from "../../../src/services/user.service.js";
import serviceService from "../../../src/services/service.service.js";
import availabilityService from "../../../src/services/availability.service.js";
import couponService from "../../../src/services/coupon.service.js";
import employeeService from "../../../src/services/employee.service.js";
import employeeTimeOffService from "../../../src/services/employee-time-off.service.js";
import externalBusyIntervalService from "../../../src/services/external-busy-interval.service.js";
import packagePurchaseService from "../../../src/services/package-purchase.service.js";
import * as appointmentService from "../../../src/services/appointment.service.js";
import { zonedInputToUtcDate } from "../../../src/utils/date.time.util.js";
import siteSettingsRepo from "../../../src/repositories/site-settings.repository.js";
import { loadRuntimeSettings } from "../../../src/config/runtime-settings.cache.js";
import {
  buildAppointment,
  buildEmployee,
  buildUser,
  buildPackagePurchase,
  buildServicePackageVariant,
  id,
} from "../../helpers/factories.js";

// No appointment is waiting for a therapist unless a test says so (the query needs a database).
mock.method(appointmentRepo, "findUnassignedAppointments", async () => []);

// Pinned to a safe mid-day hour, not just "now + 24h" - a raw offset preserves
// whatever time-of-day the suite happens to run at, and if that's late evening,
// start + a service's duration can spill past midnight into the next calendar
// day. Working hours are checked per calendar day (see working-hours.util.js's
// isEmployeeWorkingAt), so a booking that straddles two days can never be fully
// covered by a single day's slot even with an "all day" 00:00-23:59 window -
// this avoids that entirely, the same way booking.http.test.js's futureStartTime()
// already does.
function tomorrowAt10() {
  const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
  d.setHours(10, 0, 0, 0);
  return d;
}

// reassign / reschedule / reopen now run their final overlap check + write in a transaction under
// a schedule lock (scheduling-lock.model.js) - fake the session and the lock write for all tests.
beforeEach((t) => {
  t.mock.method(mongoose, "startSession", async () => fakeSession());
  t.mock.method(appointmentRepo, "lockSchedules", async () => {});
});

describe("appointment.service", () => {
  describe("getAppointmentById - access control", () => {
    it("throws 404 when the appointment doesn't exist", async (t) => {
      t.mock.method(appointmentRepo, "findAppointmentById", async () => null);
      await assert.rejects(() => appointmentService.getAppointmentById("missing", id(), "user"), (err) => err.statusCode === 404);
    });

    it("lets the owning user see their own appointment", async (t) => {
      const owner = buildUser();
      const appointment = buildAppointment({ user: owner });
      t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);

      await appointmentService.getAppointmentById(appointment._id.toString(), owner._id.toString(), "user");
    });

    it("forbids a different user from viewing someone else's appointment", async (t) => {
      const appointment = buildAppointment({ user: buildUser() });
      t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);

      await assert.rejects(
        () => appointmentService.getAppointmentById(appointment._id.toString(), id().toString(), "user"),
        (err) => err.statusCode === 403
      );
    });

    it("lets the assigned employee view it, even if they weren't the explicitly chosen one", async (t) => {
      const employeeUser = buildEmployee();
      const appointment = buildAppointment({ employee: null, assignedTo: employeeUser });
      t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);

      await appointmentService.getAppointmentById(appointment._id.toString(), employeeUser._id.toString(), "employee");
    });

    it("forbids an unrelated employee from viewing it", async (t) => {
      const appointment = buildAppointment({ employee: buildEmployee(), assignedTo: null });
      t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);

      await assert.rejects(
        () => appointmentService.getAppointmentById(appointment._id.toString(), id().toString(), "employee"),
        (err) => err.statusCode === 403
      );
    });

    it("always lets admin through regardless of ownership", async (t) => {
      const appointment = buildAppointment({ user: buildUser() });
      t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);

      await appointmentService.getAppointmentById(appointment._id.toString(), id().toString(), "admin");
    });
  });

  describe("status transitions", () => {
    it("confirmAppointment moves a pending appointment to confirmed for admin", async (t) => {
      let current = buildAppointment({ status: "pending" });
      t.mock.method(appointmentRepo, "findAppointmentById", async () => current);
      t.mock.method(appointmentRepo, "updateAppointmentById", async (appId, patch) => {
        current = { ...current, ...patch };
        return current;
      });

      const result = await appointmentService.confirmAppointment(current._id.toString(), id().toString(), "admin");

      assert.equal(result.status, "Potvrđeno");
    });

    it("refuses to confirm an already-completed appointment (no such transition exists)", async (t) => {
      const appointment = buildAppointment({ status: "completed" });
      t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);

      await assert.rejects(
        () => appointmentService.confirmAppointment(appointment._id.toString(), id().toString(), "admin"),
        (err) => err.statusCode === 400
      );
    });

    it("a plain 'user' cannot confirm an appointment (only admin/employee can)", async (t) => {
      const owner = buildUser();
      const appointment = buildAppointment({ status: "pending", user: owner });
      t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);

      await assert.rejects(
        () => appointmentService.confirmAppointment(appointment._id.toString(), owner._id.toString(), "user"),
        (err) => err.statusCode === 400
      );
    });

    it("rejectAppointment records the reason and actor", async (t) => {
      const employeeUser = buildEmployee();
      const appointment = buildAppointment({ status: "pending", employee: employeeUser, assignedTo: null });
      t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);
      let updatePayload;
      t.mock.method(appointmentRepo, "updateAppointmentById", async (appId, patch) => {
        updatePayload = patch;
        return { ...appointment, ...patch };
      });

      await appointmentService.rejectAppointment(appointment._id.toString(), "Nema termina", employeeUser._id.toString(), "employee");

      assert.equal(updatePayload.status, "rejected");
      assert.equal(updatePayload.rejectedBy, "employee");
      assert.equal(updatePayload.rejectionReason, "Nema termina");
    });
  });

  describe("cancelAppointment - the 24h rule", () => {
    it("blocks a user from cancelling less than 24h before the appointment", async (t) => {
      const soon = new Date(Date.now() + 2 * 60 * 60 * 1000);
      const owner = buildUser();
      const appointment = buildAppointment({ status: "confirmed", user: owner, startTime: soon });
      t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);

      await assert.rejects(
        () => appointmentService.cancelAppointment(appointment._id.toString(), "predomislio sam se", owner._id.toString(), "user"),
        (err) => err.statusCode === 400
      );
    });

    it("allows a user to cancel with more than 24h notice", async (t) => {
      const farEnough = new Date(Date.now() + 48 * 60 * 60 * 1000);
      const owner = buildUser();
      const appointment = buildAppointment({ status: "confirmed", user: owner, startTime: farEnough });
      t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);
      t.mock.method(appointmentRepo, "updateAppointmentById", async () => ({ ...appointment, status: "cancelled" }));

      await appointmentService.cancelAppointment(appointment._id.toString(), "predomislio sam se", owner._id.toString(), "user");
    });

    it("the 24h rule does NOT apply to admin cancellations", async (t) => {
      const soon = new Date(Date.now() + 30 * 60 * 1000);
      const appointment = buildAppointment({ status: "confirmed", startTime: soon });
      t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);
      t.mock.method(appointmentRepo, "updateAppointmentById", async () => ({ ...appointment, status: "cancelled" }));

      await appointmentService.cancelAppointment(appointment._id.toString(), "razlog admina", id().toString(), "admin");
    });
  });

  describe("reassignAppointment", () => {
    // covers every day, all day - buildAppointment()'s default startTime is a fixed
    // date, but using a full week here keeps this robust if that default ever changes
    const alwaysWorking = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"].map((day) => ({
      day,
      slots: [{ from: "00:00", to: "23:59" }],
    }));

    it("refuses to reassign to an employee who's busy at that time", async (t) => {
      const appointment = buildAppointment();
      t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);
      t.mock.method(employeeService, "getEmployeeByIdRaw", async () => buildEmployee({ workingHours: alwaysWorking }));
      t.mock.method(appointmentRepo, "findOverlappingAppointments", async () => [buildAppointment()]);

      await assert.rejects(
        () => appointmentService.reassignAppointment(appointment._id.toString(), id().toString(), id().toString()),
        (err) => err.statusCode === 400
      );
    });

    it("refuses to reassign to an employee who isn't scheduled to work at that time", async (t) => {
      const appointment = buildAppointment();
      t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);
      t.mock.method(employeeService, "getEmployeeByIdRaw", async () => buildEmployee({ workingHours: [] }));

      await assert.rejects(
        () => appointmentService.reassignAppointment(appointment._id.toString(), id().toString(), id().toString()),
        (err) => err.statusCode === 400
      );
    });

    it("refuses to reassign to an employee who has a SrediMe (external) block at that time, even though no appointment of ours overlaps", async (t) => {
      const appointment = buildAppointment();
      t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);
      t.mock.method(employeeService, "getEmployeeByIdRaw", async () => buildEmployee({ workingHours: alwaysWorking }));
      t.mock.method(appointmentRepo, "findOverlappingAppointments", async () => []);
      t.mock.method(externalBusyIntervalService, "hasOverlappingExternalInterval", async () => true);
      t.mock.method(appointmentRepo, "updateAppointmentById", async () => {
        throw new Error("must not write - the SrediMe check has to reject first");
      });

      await assert.rejects(
        () => appointmentService.reassignAppointment(appointment._id.toString(), id().toString(), id().toString()),
        (err) => err.statusCode === 400 && /SrediMe/.test(err.message)
      );
    });

    it("reassigns successfully when the new employee is free and on shift", async (t) => {
      const appointment = buildAppointment();
      const newEmployeeId = id();
      t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);
      t.mock.method(employeeService, "getEmployeeByIdRaw", async () => buildEmployee({ _id: newEmployeeId, workingHours: alwaysWorking }));
      t.mock.method(appointmentRepo, "findOverlappingAppointments", async () => []);
      t.mock.method(externalBusyIntervalService, "hasOverlappingExternalInterval", async () => false);
      t.mock.method(employeeService, "getEmployeeNameById", async () => "Nova Terapeutkinja");
      let updatePayload;
      t.mock.method(appointmentRepo, "updateAppointmentById", async (appId, patch) => {
        updatePayload = patch;
        return { ...appointment, ...patch };
      });

      await appointmentService.reassignAppointment(appointment._id.toString(), newEmployeeId.toString(), id().toString());

      assert.equal(updatePayload.assignedBy, "admin");
      // was previously asserting `null` here, matching a bug where reassignAppointment
      // always wrote assignedTo: null regardless of who was actually assigned - it must
      // now match the employee being assigned, or the admin detail page's "assigned
      // therapist" display and the /admin/termini unassigned-queue filter break silently
      assert.equal(String(updatePayload.assignedTo), String(newEmployeeId));
      assert.equal(updatePayload.employeeSnapshot.name, "Nova Terapeutkinja");
    });

    it("takes the schedule lock of the NEW employee and re-checks overlap inside the transaction (write-skew guard)", async (t) => {
      const appointment = buildAppointment();
      const newEmployeeId = id();
      t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);
      t.mock.method(employeeService, "getEmployeeByIdRaw", async () => buildEmployee({ _id: newEmployeeId, workingHours: alwaysWorking }));
      // free on the first (plain) read, taken by the time the locked re-check runs
      let reads = 0;
      t.mock.method(appointmentRepo, "findOverlappingAppointments", async () => (reads++ === 0 ? [] : [buildAppointment()]));
      t.mock.method(externalBusyIntervalService, "hasOverlappingExternalInterval", async () => false);
      t.mock.method(employeeService, "getEmployeeNameById", async () => "Nova");
      const updateMock = t.mock.method(appointmentRepo, "updateAppointmentById", async () => ({}));
      const lockMock = appointmentRepo.lockSchedules;

      await assert.rejects(
        () => appointmentService.reassignAppointment(appointment._id.toString(), newEmployeeId.toString(), id().toString()),
        (err) => err.statusCode === 400
      );
      assert.deepEqual(lockMock.mock.calls[0].arguments[0].employeeIds.map(String), [String(newEmployeeId)]);
      assert.equal(updateMock.mock.calls.length, 0);
    });
  });

  describe("rescheduleAppointment", () => {
    // Same "always working" fixture as the reassignAppointment tests above -
    // isEmployeeWorkingAt just needs to not be the thing that rejects the move
    // in these cases.
    const alwaysWorking = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"].map((day) => ({
      day,
      slots: [{ from: "00:00", to: "23:59" }],
    }));

    // Far enough in the future that the tiered reschedule window (24h cutoff/
    // 4h same-day floor, see runtime-settings.cache.js's defaults) is always
    // "any_day" for every actor, so these tests only exercise the timezone
    // conversion and the admin lead-time bypass, not the tiered window rules
    // (those already have their own coverage in appointment-cancellation.util.test.js).
    function farFutureAppointment(overrides = {}) {
      const startTime = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
      return buildAppointment({ employee: null, resources: [], status: "pending", startTime, ...overrides });
    }

    it("interprets a naive datetime-local newStartTime as Belgrade wall-clock time, not the server's own local time", async (t) => {
      // no therapist assigned yet: somebody must be free at the new time
      t.mock.method(availabilityService, "findAvailableEmployees", async () => [buildEmployee()]);
      const appointment = farFutureAppointment();
      t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);
      let updatePayload;
      t.mock.method(appointmentRepo, "updateAppointmentById", async (appId, patch) => {
        updatePayload = patch;
        return { ...appointment, ...patch };
      });

      // "2027-06-15T14:00" is what an <input type="datetime-local"> submits -
      // no timezone info attached. Naively handing that to `new Date()` on a
      // server running in UTC would store 14:00 UTC (16:00 Belgrade in June,
      // CEST) - the exact "2 hours ahead" bug. It must instead land on the
      // real UTC instant for 14:00 Europe/Belgrade.
      await appointmentService.rescheduleAppointment(appointment._id.toString(), "2027-06-15T14:00", id().toString(), "admin");

      assert.equal(updatePayload.startTime.toISOString(), zonedInputToUtcDate("2027-06-15T14:00").toISOString());
    });

    it("lets admin reschedule to right now, bypassing the minimum-lead-time floor other actors are held to", async (t) => {
      // no therapist assigned yet: somebody must be free at the new time
      t.mock.method(availabilityService, "findAvailableEmployees", async () => [buildEmployee()]);
      const appointment = farFutureAppointment();
      t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);
      t.mock.method(appointmentRepo, "updateAppointmentById", async (appId, patch) => ({ ...appointment, ...patch }));

      const almostNow = new Date(Date.now() + 60 * 1000); // 1 minute out - well under the 30-minute floor
      await appointmentService.rescheduleAppointment(appointment._id.toString(), almostNow, id().toString(), "admin");
      // no rejection thrown - that's the assertion
    });

    it("still enforces the minimum-lead-time floor for a non-admin actor (employee)", async (t) => {
      const appointment = farFutureAppointment();
      t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);
      // canAccessAppointment for an employee actor checks against employee/assignedTo -
      // farFutureAppointment sets employee: null (to skip the working-hours/overlap
      // checks below), so it must be the fixture's own assignedTo employee acting here.
      const employeeActorId = appointment.assignedTo._id.toString();

      const almostNow = new Date(Date.now() + 60 * 1000); // 1 minute out - well under the 30-minute floor
      await assert.rejects(
        () => appointmentService.rescheduleAppointment(appointment._id.toString(), almostNow, employeeActorId, "employee"),
        (err) => err.statusCode === 400
      );
    });

    describe("with an assigned employee (availability of the NEW window)", () => {
      function withEmployee(t, { external, own = [] }) {
        const employeeId = id();
        const appointment = buildAppointment({ employee: employeeId, resources: [], status: "pending", startTime: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) });
        t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);
        t.mock.method(employeeService, "getEmployeeByIdRaw", async () => buildEmployee({ _id: employeeId, workingHours: alwaysWorking }));
        t.mock.method(appointmentRepo, "findOverlappingAppointments", async () => own);
        t.mock.method(externalBusyIntervalService, "hasOverlappingExternalInterval", async () => external);
        t.mock.method(employeeTimeOffService, "hasOverlappingTimeOff", async () => false);
        return appointment;
      }

      it("rejects a move onto a window where the employee has a SrediMe (external) block", async (t) => {
        const appointment = withEmployee(t, { external: true });
        t.mock.method(appointmentRepo, "updateAppointmentById", async () => {
          throw new Error("must not write - the SrediMe check has to reject first");
        });

        await assert.rejects(
          () => appointmentService.rescheduleAppointment(appointment._id.toString(), "2027-06-15T14:00", id().toString(), "admin"),
          (err) => err.statusCode === 400 && /SrediMe/.test(err.message)
        );
      });

      it("rejects a move onto a window that overlaps another appointment of the same employee", async (t) => {
        const appointment = withEmployee(t, { external: false, own: [buildAppointment()] });
        await assert.rejects(
          () => appointmentService.rescheduleAppointment(appointment._id.toString(), "2027-06-15T14:00", id().toString(), "admin"),
          (err) => err.statusCode === 400
        );
      });

      it("moves normally when the employee is working and free (no own overlap, no SrediMe block)", async (t) => {
        const appointment = withEmployee(t, { external: false });
        let updatePayload;
        t.mock.method(appointmentRepo, "updateAppointmentById", async (appId, patch) => {
          updatePayload = patch;
          return { ...appointment, ...patch };
        });

        await appointmentService.rescheduleAppointment(appointment._id.toString(), "2027-06-15T14:00", id().toString(), "admin");
        assert.equal(updatePayload.startTime.toISOString(), zonedInputToUtcDate("2027-06-15T14:00").toISOString());
      });
    });
  });
});

// Fakes mongoose's own session object - bookAppointment calls mongoose.startSession()/
// session.withTransaction()/session.endSession() directly, a real driver-level
// operation no repository/service mock can intercept.
function fakeSession() {
  return {
    withTransaction: async (fn) => fn(),
    endSession: async () => {},
  };
}

// Salon-wide closed day (site-settings.model.js's closedDates) enforcement for
// the two booking/reschedule paths that used to skip isDateClosed entirely -
// see availability.service.test.js's own "closed-day override" describe for
// the sibling coverage of the "find available" search path (getAvailableSlots/
// findAvailableEmployees), which was never the bug here. Drives the real
// runtime-settings.cache.js cache via the real loadRuntimeSettings() (not a
// stubbed isDateClosed), the same way availability.service.test.js does, so
// this exercises the exact same code path production traffic does.
describe("closed-date enforcement (explicit-employeeId booking + reschedule)", () => {
  async function setClosedDates(t, closedDates) {
    t.mock.method(siteSettingsRepo, "findOrCreateSiteSettings", async () => ({
      bookingPolicy: {},
      currency: {},
      workingHours: [],
      closedDates,
    }));
    await loadRuntimeSettings();
  }

  // every test in this describe must leave the shared in-memory cache back at
  // "no closed dates" - otherwise a closed date set by one test would leak
  // into and silently fail every unrelated test that runs afterwards in this
  // same process.
  function restoreNoClosedDates(t) {
    t.after(async () => {
      t.mock.method(siteSettingsRepo, "findOrCreateSiteSettings", async () => ({
        bookingPolicy: {},
        currency: {},
        workingHours: [],
        closedDates: [],
      }));
      await loadRuntimeSettings();
    });
  }

  const alwaysWorking = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"].map((day) => ({
    day,
    slots: [{ from: "00:00", to: "23:59" }],
  }));

  it("rejects booking with an explicitly chosen employeeId when the target date is closed", async (t) => {
    restoreNoClosedDates(t);
    const closedStart = tomorrowAt10();
    await setClosedDates(t, [{ date: closedStart, reason: "Praznik", recurringYearly: false }]);

    const chosen = buildEmployee();
    t.mock.method(mongoose, "startSession", async () => fakeSession());
    t.mock.method(serviceService, "getActiveVariant", async () => ({ variant: buildServicePackageVariant({ totalPrice: 2800, duration: 40 }) }));
    t.mock.method(userService, "findUserByEmail", async () => null);
    // must never be reached - the closed-day check must short-circuit before
    // this (the first employeeId-specific lookup) is ever called
    const getEmployeeMock = t.mock.method(employeeService, "getEmployeeByIdRaw", async () => ({ ...chosen, workingHours: alwaysWorking }));

    await assert.rejects(
      () =>
        appointmentService.bookAppointment({
          serviceId: id().toString(),
          servicePackageId: id().toString(),
          employeeId: chosen._id.toString(),
          startTime: closedStart,
          contact: { firstName: "Ana", email: "ana@example.com" },
        }),
      (err) => err.statusCode === 400
    );
    assert.equal(getEmployeeMock.mock.calls.length, 0);
  });

  it("still books normally with an explicitly chosen employeeId on a non-closed date (regression)", async (t) => {
    restoreNoClosedDates(t);
    const openStart = tomorrowAt10();
    // a DIFFERENT date is closed - proves the check is date-specific, not a
    // blanket "any closedDates entry exists" short-circuit
    const otherClosedDate = new Date(openStart.getTime() + 10 * 24 * 60 * 60 * 1000);
    await setClosedDates(t, [{ date: otherClosedDate, reason: "Praznik", recurringYearly: false }]);

    const chosen = buildEmployee();
    t.mock.method(mongoose, "startSession", async () => fakeSession());
    t.mock.method(userService, "findUserByEmail", async () => null);
    t.mock.method(userService, "createGuestUser", async () => buildUser());
    t.mock.method(userService, "findUserById", async () => buildUser());
    t.mock.method(serviceService, "getActiveVariant", async () => ({ variant: buildServicePackageVariant({ totalPrice: 2800, duration: 40 }) }));
    t.mock.method(employeeService, "getEmployeeByIdRaw", async () => ({ ...chosen, workingHours: alwaysWorking }));
    t.mock.method(appointmentRepo, "findOverlappingAppointments", async () => []);
    t.mock.method(appointmentRepo, "findAppointmentById", async () => buildAppointment());
    t.mock.method(employeeService, "getEmployeeNameById", async () => "Izabrana Terapeutkinja");

    let createdPayload;
    t.mock.method(appointmentRepo, "createAppointment", async (data) => {
      createdPayload = data;
      return { ...data, _id: id() };
    });

    const serviceId = id();
    chosen.services = [serviceId];
    t.mock.method(externalBusyIntervalService, "hasOverlappingExternalInterval", async () => false);
    t.mock.method(employeeTimeOffService, "hasOverlappingTimeOff", async () => false);
    await appointmentService.bookAppointment({
      serviceId: serviceId.toString(),
      servicePackageId: id().toString(),
      employeeId: chosen._id.toString(),
      startTime: openStart,
      contact: { firstName: "Ana", email: "ana@example.com" },
    });

    assert.equal(String(createdPayload.employee), String(chosen._id));
  });

  it("rejects rescheduling an appointment onto a closed date", async (t) => {
    restoreNoClosedDates(t);
    // far enough out that the tiered reschedule window is always "any_day" -
    // this test is only about the closed-date check, not the tiered window
    const newStart = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    newStart.setHours(10, 0, 0, 0);
    await setClosedDates(t, [{ date: newStart, reason: "Praznik", recurringYearly: false }]);

    const appointment = buildAppointment({ employee: null, resources: [], status: "pending", startTime: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000) });
    t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);
    t.mock.method(appointmentRepo, "updateAppointmentById", async () => {
      throw new Error("should never be reached - closed-date check must run first");
    });

    await assert.rejects(
      () => appointmentService.rescheduleAppointment(appointment._id.toString(), newStart, id().toString(), "admin"),
      (err) => err.statusCode === 400
    );
  });

  it("rejects rescheduling onto a closed date even for an admin actor (no staff-override bypass for this check)", async (t) => {
    restoreNoClosedDates(t);
    const newStart = new Date(Date.now() + 5 * 60 * 1000); // 5 minutes out - well under any non-admin lead-time floor, admin normally bypasses that
    await setClosedDates(t, [{ date: newStart, reason: "Praznik", recurringYearly: false }]);

    const appointment = buildAppointment({ employee: null, resources: [], status: "pending", startTime: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000) });
    t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);

    await assert.rejects(
      () => appointmentService.rescheduleAppointment(appointment._id.toString(), newStart, id().toString(), "admin"),
      (err) => err.statusCode === 400
    );
  });

  it("still reschedules normally onto a non-closed date (regression)", async (t) => {
    // no therapist assigned yet: somebody must be free at the new time
    t.mock.method(availabilityService, "findAvailableEmployees", async () => [buildEmployee()]);
    restoreNoClosedDates(t);
    const newStart = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    newStart.setHours(10, 0, 0, 0);
    // a DIFFERENT date is closed - proves the check is date-specific
    const otherClosedDate = new Date(newStart.getTime() + 10 * 24 * 60 * 60 * 1000);
    await setClosedDates(t, [{ date: otherClosedDate, reason: "Praznik", recurringYearly: false }]);

    const appointment = buildAppointment({ employee: null, resources: [], status: "pending", startTime: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000) });
    t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);
    let updatePayload;
    t.mock.method(appointmentRepo, "updateAppointmentById", async (appId, patch) => {
      updatePayload = patch;
      return { ...appointment, ...patch };
    });

    await appointmentService.rescheduleAppointment(appointment._id.toString(), newStart, id().toString(), "admin");

    assert.equal(updatePayload.startTime.toISOString(), newStart.toISOString());
  });

  it("also rejects an explicit-employeeId booking on a recurring-yearly closed date, matched by month/day regardless of year", async (t) => {
    restoreNoClosedDates(t);
    const targetStart = tomorrowAt10();
    // stored with a totally different YEAR, but the same month/day - recurringYearly
    // must match on month/day alone (see runtime-settings.cache.js's isDateClosed)
    const recurringStoredDate = new Date(targetStart);
    recurringStoredDate.setFullYear(targetStart.getFullYear() - 5);
    await setClosedDates(t, [{ date: recurringStoredDate, reason: "Novogodišnji praznik", recurringYearly: true }]);

    const chosen = buildEmployee();
    t.mock.method(mongoose, "startSession", async () => fakeSession());
    t.mock.method(serviceService, "getActiveVariant", async () => ({ variant: buildServicePackageVariant({ totalPrice: 2800, duration: 40 }) }));
    t.mock.method(userService, "findUserByEmail", async () => null);
    const getEmployeeMock = t.mock.method(employeeService, "getEmployeeByIdRaw", async () => ({ ...chosen, workingHours: alwaysWorking }));

    await assert.rejects(
      () =>
        appointmentService.bookAppointment({
          serviceId: id().toString(),
          servicePackageId: id().toString(),
          employeeId: chosen._id.toString(),
          startTime: targetStart,
          contact: { firstName: "Ana", email: "ana@example.com" },
        }),
      (err) => err.statusCode === 400
    );
    assert.equal(getEmployeeMock.mock.calls.length, 0);
  });
});

describe("bookAppointment - employee assignment", () => {
  it("auto-assigns when exactly one employee is free - no real choice is being deferred", async (t) => {
    const soleFreeEmployee = buildEmployee();

    t.mock.method(mongoose, "startSession", async () => fakeSession());
    t.mock.method(userService, "findUserByEmail", async () => null);
    t.mock.method(userService, "createGuestUser", async () => buildUser());
    t.mock.method(userService, "findUserById", async () => buildUser());
    t.mock.method(serviceService, "getActiveVariant", async () => ({ variant: buildServicePackageVariant({ totalPrice: 2800, duration: 40 }) }));
    // called twice in the happy path: once before the transaction, once as the
    // in-transaction re-check - both need to agree "exactly one, and it's this one"
    t.mock.method(availabilityService, "findAvailableEmployees", async () => [soleFreeEmployee]);
    t.mock.method(employeeService, "getEmployeeNameById", async () => soleFreeEmployee.userId?.firstName || "Terapeutkinja");
    t.mock.method(appointmentRepo, "findOverlappingAppointments", async () => []);
    t.mock.method(appointmentRepo, "findAppointmentById", async () => buildAppointment());

    let createdPayload;
    t.mock.method(appointmentRepo, "createAppointment", async (data) => {
      createdPayload = data;
      return { ...data, _id: id() };
    });

    await appointmentService.bookAppointment({
      serviceId: id().toString(),
      servicePackageId: id().toString(),
      startTime: tomorrowAt10(),
      contact: { firstName: "Ana", email: "ana@example.com" },
    });

    assert.equal(String(createdPayload.employee), String(soleFreeEmployee._id));
    assert.equal(String(createdPayload.assignedTo), String(soleFreeEmployee._id));
    assert.equal(createdPayload.assignedBy, "system");
    assert.ok(createdPayload.assignedAt);
  });

  it("leaves the appointment unassigned when 2+ employees are genuinely free - a real choice for an admin", async (t) => {
    t.mock.method(mongoose, "startSession", async () => fakeSession());
    t.mock.method(userService, "findUserByEmail", async () => null);
    t.mock.method(userService, "createGuestUser", async () => buildUser());
    t.mock.method(userService, "findUserById", async () => buildUser());
    t.mock.method(serviceService, "getActiveVariant", async () => ({ variant: buildServicePackageVariant({ totalPrice: 2800, duration: 40 }) }));
    // two DIFFERENT employees are free - genuine ambiguity, nothing should be
    // auto-decided; assignment is left for an admin to pick (see reassignAppointment)
    t.mock.method(availabilityService, "findAvailableEmployees", async () => [buildEmployee(), buildEmployee()]);
    t.mock.method(appointmentRepo, "findOverlappingAppointments", async () => []);
    t.mock.method(appointmentRepo, "findAppointmentById", async () => buildAppointment());

    let createdPayload;
    t.mock.method(appointmentRepo, "createAppointment", async (data) => {
      createdPayload = data;
      return { ...data, _id: id() };
    });

    await appointmentService.bookAppointment({
      serviceId: id().toString(),
      servicePackageId: id().toString(),
      startTime: tomorrowAt10(),
      contact: { firstName: "Ana", email: "ana@example.com" },
    });

    assert.equal(createdPayload.employee, null);
    assert.equal(createdPayload.assignedTo, null);
    assert.equal(createdPayload.assignedBy, null);
    assert.equal(createdPayload.assignedAt, null);
  });

  it("rejects the booking when no employee is free at all, even though nobody was explicitly chosen", async (t) => {
    t.mock.method(mongoose, "startSession", async () => fakeSession());
    t.mock.method(userService, "findUserByEmail", async () => null);
    t.mock.method(serviceService, "getActiveVariant", async () => ({ variant: buildServicePackageVariant({ totalPrice: 2800, duration: 40 }) }));
    t.mock.method(availabilityService, "findAvailableEmployees", async () => []);

    await assert.rejects(
      () =>
        appointmentService.bookAppointment({
          serviceId: id().toString(),
          servicePackageId: id().toString(),
          startTime: tomorrowAt10(),
          contact: { firstName: "Ana", email: "ana@example.com" },
        }),
      (err) => err.statusCode === 400
    );
  });

  it("honors an explicitly chosen employee - that's a real customer choice, not automatic assignment", async (t) => {
    const chosen = buildEmployee();
    // covers every day/time - this test's startTime is Date.now()+24h (dynamic), and
    // the explicit-employeeId path now also verifies working hours (defense in depth)
    const alwaysWorking = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"].map((day) => ({
      day,
      slots: [{ from: "00:00", to: "23:59" }],
    }));

    t.mock.method(mongoose, "startSession", async () => fakeSession());
    t.mock.method(userService, "findUserByEmail", async () => null);
    t.mock.method(userService, "createGuestUser", async () => buildUser());
    t.mock.method(userService, "findUserById", async () => buildUser());
    t.mock.method(serviceService, "getActiveVariant", async () => ({ variant: buildServicePackageVariant({ totalPrice: 2800, duration: 40 }) }));
    t.mock.method(employeeService, "getEmployeeByIdRaw", async () => ({ ...chosen, workingHours: alwaysWorking }));
    t.mock.method(appointmentRepo, "findOverlappingAppointments", async () => []);
    t.mock.method(appointmentRepo, "findAppointmentById", async () => buildAppointment());
    t.mock.method(employeeService, "getEmployeeNameById", async () => "Izabrana Terapeutkinja");

    let createdPayload;
    t.mock.method(appointmentRepo, "createAppointment", async (data) => {
      createdPayload = data;
      return { ...data, _id: id() };
    });

    const serviceId = id();
    chosen.services = [serviceId];
    t.mock.method(externalBusyIntervalService, "hasOverlappingExternalInterval", async () => false);
    t.mock.method(employeeTimeOffService, "hasOverlappingTimeOff", async () => false);
    await appointmentService.bookAppointment({
      serviceId: serviceId.toString(),
      servicePackageId: id().toString(),
      employeeId: chosen._id.toString(),
      startTime: tomorrowAt10(),
      contact: { firstName: "Ana", email: "ana@example.com" },
    });

    assert.equal(String(createdPayload.employee), String(chosen._id));
    assert.equal(createdPayload.assignedTo, null);
    assert.equal(createdPayload.assignedBy, null);
    assert.equal(createdPayload.employeeSnapshot.name, "Izabrana Terapeutkinja");
  });
});

describe("bookAppointment - manual price override (admin/employee only)", () => {
  it("rejects priceOverride when no privileged actorRole is given", async () => {
    await assert.rejects(
      () =>
        appointmentService.bookAppointment({
          serviceId: id().toString(),
          servicePackageId: id().toString(),
          startTime: tomorrowAt10(),
          contact: { firstName: "Ana", email: "ana@example.com" },
          priceOverride: 500,
        }),
      (err) => err.statusCode === 403
    );
  });

  it("rejects priceOverride when actorRole is a plain user, not admin/employee", async () => {
    await assert.rejects(
      () =>
        appointmentService.bookAppointment({
          serviceId: id().toString(),
          servicePackageId: id().toString(),
          startTime: tomorrowAt10(),
          contact: { firstName: "Ana", email: "ana@example.com" },
          priceOverride: 500,
          actorRole: "user",
        }),
      (err) => err.statusCode === 403
    );
  });

  it("rejects a negative or non-numeric priceOverride even from a privileged actor", async () => {
    await assert.rejects(
      () =>
        appointmentService.bookAppointment({
          serviceId: id().toString(),
          servicePackageId: id().toString(),
          startTime: tomorrowAt10(),
          contact: { firstName: "Ana", email: "ana@example.com" },
          priceOverride: -50,
          actorRole: "admin",
        }),
      (err) => err.statusCode === 400
    );
  });

  it("rejects combining priceOverride with a coupon code", async () => {
    await assert.rejects(
      () =>
        appointmentService.bookAppointment({
          serviceId: id().toString(),
          servicePackageId: id().toString(),
          startTime: tomorrowAt10(),
          contact: { firstName: "Ana", email: "ana@example.com" },
          priceOverride: 500,
          actorRole: "admin",
          couponCode: "SOMECODE",
        }),
      (err) => err.statusCode === 400
    );
  });

  it("rejects combining priceOverride with packagePurchaseId", async () => {
    await assert.rejects(
      () =>
        appointmentService.bookAppointment({
          serviceId: id().toString(),
          servicePackageId: id().toString(),
          startTime: tomorrowAt10(),
          isLoggedIn: true,
          userId: id().toString(),
          contact: { firstName: "Ana", email: "ana@example.com" },
          priceOverride: 500,
          actorRole: "admin",
          packagePurchaseId: id().toString(),
        }),
      (err) => err.statusCode === 400
    );
  });

  it("stores the overridden price as both variant.price and finalPrice, and flags manualBooking", async (t) => {
    const soleFreeEmployee = buildEmployee();

    t.mock.method(mongoose, "startSession", async () => fakeSession());
    t.mock.method(userService, "findUserByEmail", async () => null);
    t.mock.method(userService, "createGuestUser", async () => buildUser());
    t.mock.method(userService, "findUserById", async () => buildUser());
    // catalog price is 2800 - the override below should win everywhere, not this
    t.mock.method(serviceService, "getActiveVariant", async () => ({ variant: buildServicePackageVariant({ totalPrice: 2800, duration: 40 }) }));
    t.mock.method(availabilityService, "findAvailableEmployees", async () => [soleFreeEmployee]);
    t.mock.method(employeeService, "getEmployeeNameById", async () => "Terapeutkinja");
    t.mock.method(appointmentRepo, "findOverlappingAppointments", async () => []);
    t.mock.method(appointmentRepo, "findAppointmentById", async () => buildAppointment());

    let createdPayload;
    t.mock.method(appointmentRepo, "createAppointment", async (data) => {
      createdPayload = data;
      return { ...data, _id: id() };
    });

    await appointmentService.bookAppointment({
      serviceId: id().toString(),
      servicePackageId: id().toString(),
      startTime: tomorrowAt10(),
      contact: { firstName: "Dobitnica", email: "dobitnica@example.com" },
      priceOverride: 500,
      actorRole: "admin",
    });

    assert.equal(createdPayload.variant.price, 500);
    assert.equal(createdPayload.finalPrice, 500);
    assert.equal(createdPayload.discountApplied, 0);
    assert.equal(createdPayload.manualBooking, true);
    assert.equal(createdPayload.coupon, null);
  });

  it("treats a priceOverride of exactly 0 (a fully free giveaway) as a real override, not a missing one", async (t) => {
    const soleFreeEmployee = buildEmployee();

    t.mock.method(mongoose, "startSession", async () => fakeSession());
    t.mock.method(userService, "findUserByEmail", async () => null);
    t.mock.method(userService, "createGuestUser", async () => buildUser());
    t.mock.method(userService, "findUserById", async () => buildUser());
    t.mock.method(serviceService, "getActiveVariant", async () => ({ variant: buildServicePackageVariant({ totalPrice: 2800, duration: 40 }) }));
    t.mock.method(availabilityService, "findAvailableEmployees", async () => [soleFreeEmployee]);
    t.mock.method(employeeService, "getEmployeeNameById", async () => "Terapeutkinja");
    t.mock.method(appointmentRepo, "findOverlappingAppointments", async () => []);
    t.mock.method(appointmentRepo, "findAppointmentById", async () => buildAppointment());

    let createdPayload;
    t.mock.method(appointmentRepo, "createAppointment", async (data) => {
      createdPayload = data;
      return { ...data, _id: id() };
    });

    // a start time in the past is allowed for a manual/override booking (e.g.
    // logging a walk-in that already happened) - proves the guard skip keys off
    // priceOverride being non-null, not off it being truthy
    const pastStart = new Date(Date.now() - 60 * 60 * 1000);

    await appointmentService.bookAppointment({
      serviceId: id().toString(),
      servicePackageId: id().toString(),
      startTime: pastStart,
      contact: { firstName: "Dobitnik", email: "dobitnik@example.com" },
      priceOverride: 0,
      actorRole: "admin",
    });

    assert.equal(createdPayload.variant.price, 0);
    assert.equal(createdPayload.finalPrice, 0);
    assert.equal(createdPayload.manualBooking, true);
  });

  it("leaves manualBooking false and price untouched for a normal (non-override) booking", async (t) => {
    const soleFreeEmployee = buildEmployee();

    t.mock.method(mongoose, "startSession", async () => fakeSession());
    t.mock.method(userService, "findUserByEmail", async () => null);
    t.mock.method(userService, "createGuestUser", async () => buildUser());
    t.mock.method(userService, "findUserById", async () => buildUser());
    t.mock.method(serviceService, "getActiveVariant", async () => ({ variant: buildServicePackageVariant({ totalPrice: 2800, duration: 40 }) }));
    t.mock.method(availabilityService, "findAvailableEmployees", async () => [soleFreeEmployee]);
    t.mock.method(employeeService, "getEmployeeNameById", async () => "Terapeutkinja");
    t.mock.method(appointmentRepo, "findOverlappingAppointments", async () => []);
    t.mock.method(appointmentRepo, "findAppointmentById", async () => buildAppointment());

    let createdPayload;
    t.mock.method(appointmentRepo, "createAppointment", async (data) => {
      createdPayload = data;
      return { ...data, _id: id() };
    });

    await appointmentService.bookAppointment({
      serviceId: id().toString(),
      servicePackageId: id().toString(),
      startTime: tomorrowAt10(),
      contact: { firstName: "Ana", email: "ana@example.com" },
    });

    assert.equal(createdPayload.variant.price, 2800);
    assert.equal(createdPayload.finalPrice, 2800);
    assert.equal(createdPayload.manualBooking, false);
  });
});

describe("createManualAppointment - admin/employee wrapper", () => {
  it("rejects when actorRole isn't admin or employee", async () => {
    await assert.rejects(
      () =>
        appointmentService.createManualAppointment(
          { serviceId: id().toString(), servicePackageId: id().toString(), startTime: tomorrowAt10(), contact: { firstName: "Ana", email: "ana@example.com" } },
          { actorId: id().toString(), actorRole: "user" }
        ),
      (err) => err.statusCode === 403
    );
  });

  it("throws 404 when existingUserId doesn't resolve to a real user", async (t) => {
    t.mock.method(userService, "findUserById", async () => null);

    await assert.rejects(
      () =>
        appointmentService.createManualAppointment(
          {
            serviceId: id().toString(),
            servicePackageId: id().toString(),
            startTime: tomorrowAt10(),
            existingUserId: id().toString(),
            contact: {},
          },
          { actorId: id().toString(), actorRole: "admin" }
        ),
      (err) => err.statusCode === 404
    );
  });

  it("fills in contact info from the existing user's own record when the form left it blank", async (t) => {
    const soleFreeEmployee = buildEmployee();
    const existingUser = buildUser({ firstName: "Marija", lastName: "Petrović", email: "marija@example.com" });

    t.mock.method(userService, "findUserById", async (uid) => (String(uid) === String(existingUser._id) ? existingUser : buildUser()));
    t.mock.method(mongoose, "startSession", async () => fakeSession());
    t.mock.method(serviceService, "getActiveVariant", async () => ({ variant: buildServicePackageVariant({ totalPrice: 3000, duration: 40 }) }));
    t.mock.method(availabilityService, "findAvailableEmployees", async () => [soleFreeEmployee]);
    t.mock.method(employeeService, "getEmployeeNameById", async () => "Terapeutkinja");
    t.mock.method(appointmentRepo, "findOverlappingAppointments", async () => []);
    t.mock.method(appointmentRepo, "findAppointmentById", async () => buildAppointment());

    let createdPayload;
    t.mock.method(appointmentRepo, "createAppointment", async (data) => {
      createdPayload = data;
      return { ...data, _id: id() };
    });

    await appointmentService.createManualAppointment(
      {
        serviceId: id().toString(),
        servicePackageId: id().toString(),
        startTime: tomorrowAt10(),
        existingUserId: existingUser._id.toString(),
        contact: { firstName: "", lastName: "", email: "", phone: "" },
        priceOverride: 750,
      },
      { actorId: id().toString(), actorRole: "admin" }
    );

    assert.equal(createdPayload.contactSnapshot.firstName, "Marija");
    assert.equal(createdPayload.contactSnapshot.email, "marija@example.com");
    assert.equal(String(createdPayload.user), String(existingUser._id));
    assert.equal(createdPayload.variant.price, 750);
    assert.equal(createdPayload.manualBooking, true);
  });

  it("strips any couponCode a caller might still pass, and strips packagePurchaseId too when there's no logged-in existing user to own it", async (t) => {
    const soleFreeEmployee = buildEmployee();

    t.mock.method(userService, "findUserByEmail", async () => null);
    t.mock.method(userService, "createGuestUser", async () => buildUser());
    t.mock.method(userService, "findUserById", async () => buildUser());
    t.mock.method(mongoose, "startSession", async () => fakeSession());
    t.mock.method(serviceService, "getActiveVariant", async () => ({ variant: buildServicePackageVariant({ totalPrice: 3000, duration: 40 }) }));
    t.mock.method(availabilityService, "findAvailableEmployees", async () => [soleFreeEmployee]);
    t.mock.method(employeeService, "getEmployeeNameById", async () => "Terapeutkinja");
    t.mock.method(employeeService, "getEmployeeByIdRaw", async () => ({ userId: id() }));
    t.mock.method(appointmentRepo, "findOverlappingAppointments", async () => []);
    t.mock.method(appointmentRepo, "findAppointmentById", async () => buildAppointment());
    t.mock.method(appointmentRepo, "updateAppointmentById", async () => ({}));
    const couponMock = t.mock.method(couponService, "validateCouponForBooking", async () => {
      throw new Error("should never be called for a manual booking");
    });
    const assertUsableMock = t.mock.method(packagePurchaseService, "assertUsablePurchase", async () => {
      throw new Error("should never be called - no existingUserId means no account to own a package purchase");
    });

    let createdPayload;
    t.mock.method(appointmentRepo, "createAppointment", async (data) => {
      createdPayload = data;
      return { ...data, _id: id() };
    });

    await appointmentService.createManualAppointment(
      {
        serviceId: id().toString(),
        servicePackageId: id().toString(),
        startTime: tomorrowAt10(),
        contact: { firstName: "Nagrada", email: "nagrada@example.com" },
        priceOverride: 0,
        couponCode: "SHOULDBESTRIPPED",
        // no existingUserId - a guest/walk-in has no account, so this can never
        // resolve to anything real regardless of what's sent
        packagePurchaseId: id().toString(),
      },
      { actorId: id().toString(), actorRole: "employee" }
    );

    assert.equal(couponMock.mock.calls.length, 0);
    assert.equal(assertUsableMock.mock.calls.length, 0);
    assert.equal(createdPayload.packagePurchase, null);
  });

  describe("automatic status of manually created appointments", () => {
    function wire(t, startTime) {
      const emp = buildEmployee();
      const statusLog = [];
      let current = "pending";
      t.mock.method(userService, "findUserByEmail", async () => null);
      t.mock.method(userService, "createGuestUser", async () => buildUser());
      t.mock.method(userService, "findUserById", async () => buildUser());
      t.mock.method(serviceService, "getActiveVariant", async () => ({ variant: buildServicePackageVariant({ totalPrice: 3000, duration: 40 }) }));
      t.mock.method(availabilityService, "findAvailableEmployees", async () => [emp]);
      t.mock.method(employeeService, "getEmployeeNameById", async () => "Terapeutkinja");
      t.mock.method(employeeService, "getEmployeeByIdRaw", async () => ({ userId: id() }));
      t.mock.method(appointmentRepo, "findOverlappingAppointments", async () => []);
      t.mock.method(appointmentRepo, "findAppointmentById", async () => buildAppointment({ status: current, employee: emp._id }));
      t.mock.method(appointmentRepo, "createAppointment", async (data) => ({ ...data, _id: id() }));
      t.mock.method(appointmentRepo, "updateAppointmentById", async (_id, patch) => {
        if (patch.status) { statusLog.push(patch.status); current = patch.status; }
        return {};
      });
      const events = [];
      t.mock.method(eventEmitter, "emit", (name, payload) => { events.push({ name, payload }); return true; });
      const run = (extra = {}) =>
        appointmentService.createManualAppointment(
          { serviceId: id().toString(), servicePackageId: id().toString(), startTime, contact: { firstName: "Ana", email: "ana@example.com" }, ...extra },
          { actorId: id().toString(), actorRole: "admin" }
        );
      return { run, statusLog, events };
    }

    it("future appointment: goes straight to confirmed, customer and therapist are notified once", async (t) => {
      const { run, statusLog, events } = wire(t, tomorrowAt10());
      await run();
      assert.deepEqual(statusLog, ["confirmed"]);
      const created = events.find((e) => e.name === "appointment:created").payload;
      assert.equal(created.manual, true);
      assert.equal(created.historical, false);
      assert.equal(created.notifyCustomer, true);
      assert.equal(created.notifyEmployee, true);
      assert.ok(events.filter((e) => e.name === "appointment:status_changed").every((e) => e.payload.silent === true), "status steps must not send their own mails");
    });

    it("appointment that is already over: confirmed -> completed, customer mail off by default, therapist not notified", async (t) => {
      const { run, statusLog, events } = wire(t, new Date(Date.now() - 3 * 24 * 60 * 60 * 1000));
      await run();
      assert.deepEqual(statusLog, ["confirmed", "completed"]);
      const created = events.find((e) => e.name === "appointment:created").payload;
      assert.equal(created.historical, true);
      assert.equal(created.notifyCustomer, false);
      assert.equal(created.notifyEmployee, false);
      // commission listener still gets the completed transition
      assert.ok(events.some((e) => e.name === "appointment:status_changed" && e.payload.status === "completed"));
    });

    it("admin can explicitly ask for the customer to be notified, or not, either way", async (t) => {
      const a = wire(t, tomorrowAt10());
      await a.run({ notifyCustomer: false });
      assert.equal(a.events.find((e) => e.name === "appointment:created").payload.notifyCustomer, false);
    });
  });

  it("forwards packagePurchaseId through to bookAppointment when an existing user is selected and no price override is used", async (t) => {
    const purchase = buildPackagePurchase();
    const existingUser = buildUser({ _id: purchase.user });

    t.mock.method(userService, "findUserById", async () => existingUser);
    t.mock.method(mongoose, "startSession", async () => fakeSession());
    t.mock.method(serviceService, "getActiveVariant", async () => ({ variant: buildServicePackageVariant({ totalPrice: 3000, duration: 60 }) }));
    t.mock.method(availabilityService, "findAvailableEmployees", async () => [buildEmployee()]);
    t.mock.method(employeeService, "getEmployeeNameById", async () => "Terapeutkinja");
    const assertUsableMock = t.mock.method(packagePurchaseService, "assertUsablePurchase", async () => purchase);
    t.mock.method(packagePurchaseService, "reserveSession", async () => {});
    t.mock.method(appointmentRepo, "findOverlappingAppointments", async () => []);
    t.mock.method(appointmentRepo, "findAppointmentById", async () => buildAppointment());

    let createdPayload;
    t.mock.method(appointmentRepo, "createAppointment", async (data) => {
      createdPayload = data;
      return { ...data, _id: id() };
    });

    await appointmentService.createManualAppointment(
      {
        serviceId: purchase.items[0].service.toString(),
        servicePackageId: purchase.items[0].servicePackageId.toString(),
        startTime: tomorrowAt10(),
        existingUserId: existingUser._id.toString(),
        contact: {},
        packagePurchaseId: purchase._id.toString(),
      },
      { actorId: id().toString(), actorRole: "admin" }
    );

    assert.equal(assertUsableMock.mock.calls.length, 1);
    assert.equal(String(createdPayload.packagePurchase), String(purchase._id));
    assert.equal(createdPayload.finalPrice, 0);
    // manualBooking only reflects an explicit price override (see bookAppointment) -
    // a package-covered manual booking with no override isn't a "hand-priced" gift
    assert.equal(createdPayload.manualBooking, false);
  });
});

describe("bookAppointment - package purchase payment", () => {
  it("rejects packagePurchaseId when the booker isn't logged in", async () => {
    await assert.rejects(
      () =>
        appointmentService.bookAppointment({
          serviceId: id().toString(),
          servicePackageId: id().toString(),
          startTime: tomorrowAt10(),
          isLoggedIn: false,
          contact: { firstName: "Gost", email: "gost@example.com" },
          packagePurchaseId: id().toString(),
        }),
      (err) => err.statusCode === 400
    );
  });

  it("sets finalPrice to 0 and stores the packagePurchase reference when payment is via package", async (t) => {
    const purchase = buildPackagePurchase();
    const loggedInUser = buildUser({ _id: purchase.user });

    t.mock.method(mongoose, "startSession", async () => fakeSession());
    t.mock.method(userService, "findUserById", async () => loggedInUser);
    t.mock.method(serviceService, "getActiveVariant", async () => ({ variant: buildServicePackageVariant({ totalPrice: 3000, duration: 60 }) }));
    t.mock.method(availabilityService, "findAvailableEmployees", async () => [buildEmployee()]);
    t.mock.method(employeeService, "getEmployeeNameById", async () => "Terapeutkinja");
    t.mock.method(packagePurchaseService, "assertUsablePurchase", async () => purchase);
    t.mock.method(packagePurchaseService, "reserveSession", async () => {});

    let createdPayload;
    t.mock.method(appointmentRepo, "createAppointment", async (data) => {
      createdPayload = data;
      return { ...data, _id: id() };
    });
    t.mock.method(appointmentRepo, "findOverlappingAppointments", async () => []);
    t.mock.method(appointmentRepo, "findAppointmentById", async () => buildAppointment());

    await appointmentService.bookAppointment({
      serviceId: purchase.items[0].service.toString(),
      servicePackageId: purchase.items[0].servicePackageId.toString(),
      startTime: tomorrowAt10(),
      isLoggedIn: true,
      userId: purchase.user.toString(),
      contact: { firstName: "Ana", email: "ana@example.com" },
      packagePurchaseId: purchase._id.toString(),
    });

    assert.equal(createdPayload.finalPrice, 0);
    assert.equal(String(createdPayload.packagePurchase), String(purchase._id));
    assert.equal(createdPayload.coupon, null, "package payment and coupon are mutually exclusive");
  });

  it("skips coupon validation entirely when a packagePurchaseId is provided", async (t) => {
    const purchase = buildPackagePurchase();
    const loggedInUser = buildUser({ _id: purchase.user });

    t.mock.method(mongoose, "startSession", async () => fakeSession());
    t.mock.method(userService, "findUserById", async () => loggedInUser);
    t.mock.method(serviceService, "getActiveVariant", async () => ({ variant: buildServicePackageVariant({ totalPrice: 3000, duration: 60 }) }));
    t.mock.method(availabilityService, "findAvailableEmployees", async () => [buildEmployee()]);
    t.mock.method(employeeService, "getEmployeeNameById", async () => "Terapeutkinja");
    t.mock.method(packagePurchaseService, "assertUsablePurchase", async () => purchase);
    t.mock.method(packagePurchaseService, "reserveSession", async () => {});
    const couponMock = t.mock.method(couponService, "validateCouponForBooking", async () => {
      throw new Error("should never be called");
    });
    t.mock.method(appointmentRepo, "createAppointment", async (data) => ({ ...data, _id: id() }));
    t.mock.method(appointmentRepo, "findOverlappingAppointments", async () => []);
    t.mock.method(appointmentRepo, "findAppointmentById", async () => buildAppointment());

    await appointmentService.bookAppointment({
      serviceId: purchase.items[0].service.toString(),
      servicePackageId: purchase.items[0].servicePackageId.toString(),
      startTime: tomorrowAt10(),
      isLoggedIn: true,
      userId: purchase.user.toString(),
      contact: { firstName: "Ana", email: "ana@example.com" },
      packagePurchaseId: purchase._id.toString(),
      couponCode: "SHOULDBEIGNORED",
    });

    assert.equal(couponMock.mock.calls.length, 0);
  });

  it("reserves a session at booking time - does NOT commit/consume it yet", async (t) => {
    const purchase = buildPackagePurchase();
    const loggedInUser = buildUser({ _id: purchase.user });

    t.mock.method(mongoose, "startSession", async () => fakeSession());
    t.mock.method(userService, "findUserById", async () => loggedInUser);
    t.mock.method(serviceService, "getActiveVariant", async () => ({ variant: buildServicePackageVariant({ totalPrice: 3000, duration: 60 }) }));
    t.mock.method(availabilityService, "findAvailableEmployees", async () => [buildEmployee()]);
    t.mock.method(employeeService, "getEmployeeNameById", async () => "Terapeutkinja");
    t.mock.method(packagePurchaseService, "assertUsablePurchase", async () => purchase);
    const reserveMock = t.mock.method(packagePurchaseService, "reserveSession", async () => {});
    const commitMock = t.mock.method(packagePurchaseService, "commitSession", async () => {});
    t.mock.method(appointmentRepo, "createAppointment", async (data) => ({ ...data, _id: id() }));
    t.mock.method(appointmentRepo, "findOverlappingAppointments", async () => []);
    t.mock.method(appointmentRepo, "findAppointmentById", async () => buildAppointment());

    await appointmentService.bookAppointment({
      serviceId: purchase.items[0].service.toString(),
      servicePackageId: purchase.items[0].servicePackageId.toString(),
      startTime: tomorrowAt10(),
      isLoggedIn: true,
      userId: purchase.user.toString(),
      contact: { firstName: "Ana", email: "ana@example.com" },
      packagePurchaseId: purchase._id.toString(),
    });

    assert.equal(reserveMock.mock.calls.length, 1);
    assert.equal(String(reserveMock.mock.calls[0].arguments[0]), String(purchase._id));
    assert.equal(commitMock.mock.calls.length, 0);
  });
});

describe("completeAppointment / cancelAppointment / rejectAppointment - package session lifecycle", () => {
  it("commits the reservation (reserved -> used) when completed", async (t) => {
    t.mock.method(mongoose, "startSession", async () => fakeSession());
    const purchaseId = id();
    const servicePackageId = id();
    const appointment = buildAppointment({
      status: "confirmed",
      packagePurchase: purchaseId,
      variant: { servicePackageId, name: "60 min", duration: 60, price: 3000 },
    });
    t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);
    t.mock.method(appointmentRepo, "updateAppointmentById", async () => ({ ...appointment, status: "completed" }));
    const commitMock = t.mock.method(packagePurchaseService, "commitSession", async () => {});
    const releaseMock = t.mock.method(packagePurchaseService, "releaseSession", async () => {});

    await appointmentService.completeAppointment(appointment._id.toString(), id().toString(), "admin");

    assert.equal(commitMock.mock.calls.length, 1);
    assert.equal(String(commitMock.mock.calls[0].arguments[0]), String(purchaseId));
    assert.equal(String(commitMock.mock.calls[0].arguments[1]), String(servicePackageId));
    assert.equal(releaseMock.mock.calls.length, 0);
  });

  it("releases the reservation when cancelled by the user", async (t) => {
    t.mock.method(mongoose, "startSession", async () => fakeSession());
    const purchaseId = id();
    const servicePackageId = id();
    const owner = buildUser();
    const appointment = buildAppointment({
      status: "confirmed",
      user: owner,
      packagePurchase: purchaseId,
      variant: { servicePackageId, name: "60 min", duration: 60, price: 3000 },
      startTime: new Date(Date.now() + 48 * 60 * 60 * 1000),
    });
    t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);
    t.mock.method(appointmentRepo, "updateAppointmentById", async () => ({ ...appointment, status: "cancelled" }));
    const releaseMock = t.mock.method(packagePurchaseService, "releaseSession", async () => {});
    const commitMock = t.mock.method(packagePurchaseService, "commitSession", async () => {});

    await appointmentService.cancelAppointment(appointment._id.toString(), "razlog", owner._id.toString(), "user");

    assert.equal(releaseMock.mock.calls.length, 1);
    assert.equal(String(releaseMock.mock.calls[0].arguments[0]), String(purchaseId));
    assert.equal(commitMock.mock.calls.length, 0);
  });

  it("releases the reservation when rejected by the assigned employee", async (t) => {
    t.mock.method(mongoose, "startSession", async () => fakeSession());
    const purchaseId = id();
    const servicePackageId = id();
    const employeeUser = buildEmployee();
    const appointment = buildAppointment({
      status: "pending",
      employee: employeeUser,
      assignedTo: null,
      packagePurchase: purchaseId,
      variant: { servicePackageId, name: "60 min", duration: 60, price: 3000 },
    });
    t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);
    t.mock.method(appointmentRepo, "updateAppointmentById", async () => ({ ...appointment, status: "rejected" }));
    const releaseMock = t.mock.method(packagePurchaseService, "releaseSession", async () => {});

    await appointmentService.rejectAppointment(appointment._id.toString(), "razlog", employeeUser._id.toString(), "employee");

    assert.equal(releaseMock.mock.calls.length, 1);
  });

  // BUG FIX (business rule confirmed with the client): no-show used to release
  // the session back to the pool, same as cancelled/rejected - meaning an
  // unannounced no-show cost the client nothing, indistinguishable from a
  // timely, in-window cancellation. It's now treated like a delivered
  // ("completed") session instead - forfeited, not forgiven - while
  // cancelled/rejected are untouched and still release normally.
  describe("noShowAppointment - package session lifecycle (no-show forfeits the session, unlike a timely cancellation)", () => {
    it("commits (consumes) the session, the same as an actually-completed visit - it does NOT release it back to the pool", async (t) => {
      t.mock.method(mongoose, "startSession", async () => fakeSession());
      const purchaseId = id();
      const servicePackageId = id();
      const employeeUser = buildEmployee();
      const appointment = buildAppointment({
        status: "confirmed",
        employee: employeeUser,
        packagePurchase: purchaseId,
        variant: { servicePackageId, name: "60 min", duration: 60, price: 3000 },
      });
      t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);
      t.mock.method(appointmentRepo, "updateAppointmentById", async () => ({ ...appointment, status: "no_show" }));
      const commitMock = t.mock.method(packagePurchaseService, "commitSession", async () => ({}));
      const releaseMock = t.mock.method(packagePurchaseService, "releaseSession", async () => {});

      await appointmentService.noShowAppointment(appointment._id.toString(), "", employeeUser._id.toString(), "employee");

      assert.equal(commitMock.mock.calls.length, 1);
      assert.equal(String(commitMock.mock.calls[0].arguments[0]), String(purchaseId));
      assert.equal(String(commitMock.mock.calls[0].arguments[1]), String(servicePackageId));
      assert.equal(releaseMock.mock.calls.length, 0, "a no-show must never release the session - that would forgive it, same as a cancellation");
    });

    it("still releases (forgives) the session for an ordinary, timely cancellation - only no_show forfeits", async (t) => {
      t.mock.method(mongoose, "startSession", async () => fakeSession());
      const purchaseId = id();
      const servicePackageId = id();
      const owner = buildUser();
      const appointment = buildAppointment({
        status: "pending",
        user: owner,
        packagePurchase: purchaseId,
        variant: { servicePackageId, name: "60 min", duration: 60, price: 3000 },
        startTime: new Date(Date.now() + 48 * 60 * 60 * 1000),
      });
      t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);
      t.mock.method(appointmentRepo, "updateAppointmentById", async () => ({ ...appointment, status: "cancelled" }));
      const releaseMock = t.mock.method(packagePurchaseService, "releaseSession", async () => {});
      const commitMock = t.mock.method(packagePurchaseService, "commitSession", async () => {});

      await appointmentService.cancelAppointment(appointment._id.toString(), "razlog", owner._id.toString(), "user");

      assert.equal(releaseMock.mock.calls.length, 1);
      assert.equal(commitMock.mock.calls.length, 0);
    });
  });

  // BUG FIX regression tests - see transitionStatus's own comment in
  // appointment.service.js. Reopening (rejected/cancelled/no_show -> pending, admin
  // only per appointment-status-transitions.js) used to fall through the
  // packagePurchase branch with no matching case at all, leaving a "pending"
  // appointment whose session had already been returned to the purchase's pool by
  // the earlier terminal transition - oversellable capacity.
  describe("coupon use is given back when an appointment is cancelled/rejected (and spent again on reopen)", () => {
    function fakeSession(t) {
      t.mock.method(mongoose, "startSession", async () => ({ withTransaction: async (fn) => fn(), endSession: async () => {} }));
    }

    it("releases the coupon use in the same transaction as the cancellation", async (t) => {
      fakeSession(t);
      const couponId = id();
      const appointment = buildAppointment({ status: "pending", coupon: couponId, discountApplied: 400 });
      t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);
      const updateMock = t.mock.method(appointmentRepo, "updateAppointmentById", async () => ({ ...appointment, status: "cancelled" }));
      const releaseMock = t.mock.method(couponService, "releaseCoupon", async () => true);

      await appointmentService.cancelAppointment(appointment._id.toString(), "Predomislio se", id().toString(), "admin");

      assert.equal(releaseMock.mock.calls.length, 1);
      assert.equal(String(releaseMock.mock.calls[0].arguments[0]), String(couponId));
      assert.equal(String(releaseMock.mock.calls[0].arguments[1].appointmentId), String(appointment._id));
      assert.ok(releaseMock.mock.calls[0].arguments[2].session, "release must use the transaction session");
      assert.ok(updateMock.mock.calls[0].arguments[2].session, "the status update must be in the same transaction");
    });

    it("does not touch the coupon when a no-coupon appointment is cancelled", async (t) => {
      const appointment = buildAppointment({ status: "pending", coupon: null });
      t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);
      t.mock.method(appointmentRepo, "updateAppointmentById", async () => ({ ...appointment, status: "cancelled" }));
      const releaseMock = t.mock.method(couponService, "releaseCoupon", async () => true);

      await appointmentService.cancelAppointment(appointment._id.toString(), "x", id().toString(), "admin");
      assert.equal(releaseMock.mock.calls.length, 0);
    });

    it("keeps the coupon use for a no-show (the customer did take the slot)", async (t) => {
      const appointment = buildAppointment({ status: "confirmed", coupon: id() });
      t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);
      t.mock.method(appointmentRepo, "updateAppointmentById", async () => ({ ...appointment, status: "no_show" }));
      const releaseMock = t.mock.method(couponService, "releaseCoupon", async () => true);

      await appointmentService.noShowAppointment(appointment._id.toString(), "", id().toString(), "admin");
      assert.equal(releaseMock.mock.calls.length, 0);
    });

    it("re-claims the coupon use when a cancelled appointment is reopened, and aborts the reopen if the coupon refuses", async (t) => {
      fakeSession(t);
      const couponId = id();
      const appointment = buildAppointment({ status: "cancelled", coupon: couponId, discountApplied: 400 });
      t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);
      const updateMock = t.mock.method(appointmentRepo, "updateAppointmentById", async () => ({ ...appointment, status: "pending" }));
      const reclaimMock = t.mock.method(couponService, "reclaimCoupon", async () => {
        const err = new Error("Kupon je u međuvremenu ponovo iskorišćen");
        err.statusCode = 400;
        throw err;
      });

      await assert.rejects(
        () => appointmentService.reopenAppointment(appointment._id.toString(), id().toString(), "admin"),
        (err) => err.statusCode === 400
      );
      assert.equal(reclaimMock.mock.calls.length, 1);
      // the status is written first, in the SAME transaction, so the failure above rolls it back
      // (the rollback itself is proven against a real database in appointment-transition.http.test.js)
      assert.ok(updateMock.mock.calls[0].arguments[2].session);
    });
  });

  describe("reopenAppointment - slot must still be free", () => {
    it("refuses to reopen when the employee was booked in the meantime, and leaves the package session untouched", async (t) => {
      const appointment = buildAppointment({ status: "cancelled", employee: id(), packagePurchase: id() });
      t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);
      t.mock.method(appointmentRepo, "findOverlappingAppointments", async () => [{ _id: id() }]);
      const updateMock = t.mock.method(appointmentRepo, "updateAppointmentById", async () => ({}));
      const reserveMock = t.mock.method(packagePurchaseService, "reserveSession", async () => ({}));

      await assert.rejects(
        () => appointmentService.reopenAppointment(appointment._id.toString(), id().toString(), "admin"),
        (err) => err.statusCode === 400 && /zauzet/.test(err.message)
      );
      assert.equal(updateMock.mock.calls.length, 0);
      assert.equal(reserveMock.mock.calls.length, 0);
    });
  });

  describe("reopenAppointment - package session lifecycle", () => {
    it("re-reserves a session when reopening a rejected package-covered appointment", async (t) => {
      t.mock.method(mongoose, "startSession", async () => fakeSession());
      const purchaseId = id();
      const servicePackageId = id();
      const appointment = buildAppointment({
        status: "rejected",
        packagePurchase: purchaseId,
        variant: { servicePackageId, name: "60 min", duration: 60, price: 3000 },
      });
      t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);
      t.mock.method(appointmentRepo, "updateAppointmentById", async () => ({ ...appointment, status: "pending" }));
      const reserveMock = t.mock.method(packagePurchaseService, "reserveSession", async () => ({}));
      const releaseMock = t.mock.method(packagePurchaseService, "releaseSession", async () => {});
      const commitMock = t.mock.method(packagePurchaseService, "commitSession", async () => {});

      await appointmentService.reopenAppointment(appointment._id.toString(), id().toString(), "admin");

      assert.equal(reserveMock.mock.calls.length, 1);
      assert.equal(String(reserveMock.mock.calls[0].arguments[0]), String(purchaseId));
      assert.equal(String(reserveMock.mock.calls[0].arguments[1]), String(servicePackageId));
      assert.equal(releaseMock.mock.calls.length, 0);
      assert.equal(commitMock.mock.calls.length, 0);
    });

    it("re-reserves a session when reopening a cancelled package-covered appointment", async (t) => {
      t.mock.method(mongoose, "startSession", async () => fakeSession());
      const purchaseId = id();
      const servicePackageId = id();
      const appointment = buildAppointment({
        status: "cancelled",
        packagePurchase: purchaseId,
        variant: { servicePackageId, name: "60 min", duration: 60, price: 3000 },
      });
      t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);
      t.mock.method(appointmentRepo, "updateAppointmentById", async () => ({ ...appointment, status: "pending" }));
      const reserveMock = t.mock.method(packagePurchaseService, "reserveSession", async () => ({}));

      await appointmentService.reopenAppointment(appointment._id.toString(), id().toString(), "admin");

      assert.equal(reserveMock.mock.calls.length, 1);
    });

    it("un-commits the session when reopening a no_show package-covered appointment (it was consumed, not released, on entry)", async (t) => {
      t.mock.method(mongoose, "startSession", async () => fakeSession());
      const purchaseId = id();
      const servicePackageId = id();
      const appointment = buildAppointment({
        status: "no_show",
        packagePurchase: purchaseId,
        variant: { servicePackageId, name: "60 min", duration: 60, price: 3000 },
      });
      t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);
      t.mock.method(appointmentRepo, "updateAppointmentById", async () => ({ ...appointment, status: "pending" }));
      const uncommitMock = t.mock.method(packagePurchaseService, "uncommitSession", async () => ({}));
      const reserveMock = t.mock.method(packagePurchaseService, "reserveSession", async () => ({}));

      await appointmentService.reopenAppointment(appointment._id.toString(), id().toString(), "admin");

      assert.equal(uncommitMock.mock.calls.length, 1);
      assert.equal(String(uncommitMock.mock.calls[0].arguments[0]), String(purchaseId));
      assert.equal(String(uncommitMock.mock.calls[0].arguments[1]), String(servicePackageId));
      assert.equal(reserveMock.mock.calls.length, 0, "reopening from no_show must NOT reserve a fresh session - that session was never released to begin with");
    });

    it("aborts the reopen (appointment stays in its prior status) when no sessions are left to re-reserve", async (t) => {
      t.mock.method(mongoose, "startSession", async () => fakeSession());
      const purchaseId = id();
      const servicePackageId = id();
      const appointment = buildAppointment({
        status: "cancelled",
        packagePurchase: purchaseId,
        variant: { servicePackageId, name: "60 min", duration: 60, price: 3000 },
      });
      t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);
      const updateMock = t.mock.method(appointmentRepo, "updateAppointmentById", async () => ({ ...appointment, status: "pending" }));
      t.mock.method(packagePurchaseService, "reserveSession", async () => {
        const err = new Error("Nema više preostalih seansi za ovu varijantu u paketu");
        err.statusCode = 400;
        throw err;
      });

      await assert.rejects(() => appointmentService.reopenAppointment(appointment._id.toString(), id().toString(), "admin"));
      // a "pending" appointment with nothing backing it is exactly the broken state this
      // must prevent: the status is written in the SAME transaction as the reservation, so
      // the failure rolls it back (proven on a real database in appointment-transition.http.test.js)
      assert.ok(updateMock.mock.calls[0].arguments[2].session);
    });

    it("aborts the reopen of a no_show appointment when there's nothing left to un-commit (e.g. already reopened by someone else)", async (t) => {
      t.mock.method(mongoose, "startSession", async () => fakeSession());
      const purchaseId = id();
      const servicePackageId = id();
      const appointment = buildAppointment({
        status: "no_show",
        packagePurchase: purchaseId,
        variant: { servicePackageId, name: "60 min", duration: 60, price: 3000 },
      });
      t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);
      const updateMock = t.mock.method(appointmentRepo, "updateAppointmentById", async () => ({ ...appointment, status: "pending" }));
      t.mock.method(packagePurchaseService, "uncommitSession", async () => {
        const err = new Error("Nema iskorišćenu sesiju za ovu varijantu u paketu da bi se poništila");
        err.statusCode = 400;
        throw err;
      });

      await assert.rejects(() => appointmentService.reopenAppointment(appointment._id.toString(), id().toString(), "admin"));
      assert.ok(updateMock.mock.calls[0].arguments[2].session);
    });

    it("does not touch package sessions at all for an a-la-carte (non-package) appointment", async (t) => {
      t.mock.method(mongoose, "startSession", async () => fakeSession());
      const appointment = buildAppointment({ status: "rejected", packagePurchase: null });
      t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);
      t.mock.method(appointmentRepo, "updateAppointmentById", async () => ({ ...appointment, status: "pending" }));
      const reserveMock = t.mock.method(packagePurchaseService, "reserveSession", async () => ({}));

      await appointmentService.reopenAppointment(appointment._id.toString(), id().toString(), "admin");

      assert.equal(reserveMock.mock.calls.length, 0);
    });

    it("only admin is allowed to reopen - employee/user attempts are rejected by the state machine", async (t) => {
      t.mock.method(mongoose, "startSession", async () => fakeSession());
      const employeeUser = buildEmployee();
      // employee is the appointment's own assigned employee, so canAccessAppointment
      // passes - the rejection this test verifies must come from
      // appointment-status-transitions.js's TRANSITIONS table (only "admin" has
      // "pending" listed under cancelled/rejected/no_show), not from access control.
      const appointment = buildAppointment({ status: "cancelled", employee: employeeUser, packagePurchase: null });
      t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);

      await assert.rejects(
        () => appointmentService.reopenAppointment(appointment._id.toString(), employeeUser._id.toString(), "employee"),
        (err) => err.statusCode === 400
      );
    });
  });

  it("does not touch package-purchase lifecycle for an appointment with no packagePurchase", async (t) => {
    t.mock.method(mongoose, "startSession", async () => fakeSession());
    const appointment = buildAppointment({ status: "confirmed", packagePurchase: null });
    t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);
    t.mock.method(appointmentRepo, "updateAppointmentById", async () => ({ ...appointment, status: "completed" }));
    const commitMock = t.mock.method(packagePurchaseService, "commitSession", async () => {});
    const releaseMock = t.mock.method(packagePurchaseService, "releaseSession", async () => {});

    await appointmentService.completeAppointment(appointment._id.toString(), id().toString(), "admin");

    assert.equal(commitMock.mock.calls.length, 0);
    assert.equal(releaseMock.mock.calls.length, 0);
  });

  it("does not commit/release for a transition to 'confirmed' (only completed/cancelled/rejected touch the lifecycle)", async (t) => {
    t.mock.method(mongoose, "startSession", async () => fakeSession());
    const purchaseId = id();
    const servicePackageId = id();
    const appointment = buildAppointment({
      status: "pending",
      packagePurchase: purchaseId,
      variant: { servicePackageId, name: "60 min", duration: 60, price: 3000 },
    });
    t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);
    t.mock.method(appointmentRepo, "updateAppointmentById", async () => ({ ...appointment, status: "confirmed" }));
    const commitMock = t.mock.method(packagePurchaseService, "commitSession", async () => {});
    const releaseMock = t.mock.method(packagePurchaseService, "releaseSession", async () => {});

    await appointmentService.confirmAppointment(appointment._id.toString(), id().toString(), "admin");

    assert.equal(commitMock.mock.calls.length, 0);
    assert.equal(releaseMock.mock.calls.length, 0);
  });
});

describe("findAppointments - sort pass-through", () => {
  it("passes a caller-supplied sort straight through to the repository", async (t) => {
    const mock = t.mock.method(appointmentRepo, "findAppointments", async () => ({ data: [], total: 0, page: 1, limit: 10, totalPages: 1 }));

    await appointmentService.findAppointments({
      requesterId: id().toString(),
      role: "user",
      sort: { startTime: 1, _id: 1 },
    });

    assert.deepEqual(mock.mock.calls[0].arguments[0].sort, { startTime: 1, _id: 1 });
  });

  it("omits `sort` entirely when the caller doesn't supply one, so the repo keeps its own default", async (t) => {
    const mock = t.mock.method(appointmentRepo, "findAppointments", async () => ({ data: [], total: 0, page: 1, limit: 10, totalPages: 1 }));

    await appointmentService.findAppointments({ requesterId: id().toString(), role: "user" });

    assert.equal("sort" in mock.mock.calls[0].arguments[0], false);
  });
});

describe("findAppointmentsDueForReminder / markReminderSent", () => {
  it("maps each raw appointment returned by the repo to the same shape email templates expect", async (t) => {
    const rawDue = buildAppointment({
      status: "confirmed",
      contactSnapshot: { firstName: "Ana", lastName: "Anic", email: "ana@example.com" },
    });

    t.mock.method(appointmentRepo, "findAppointmentsDueForReminder", async (sentAtField, windowHours) => {
      assert.equal(sentAtField, "reminder24hSentAt");
      assert.equal(windowHours, 24);
      return [rawDue];
    });
    t.mock.method(appointmentRepo, "findAppointmentById", async () => rawDue);

    const results = await appointmentService.findAppointmentsDueForReminder("reminder24hSentAt", 24);

    assert.equal(results.length, 1);
    // mapped shape - id is a string, not the raw ObjectId, and the fields the
    // reminder email template reads (appointment.usluga/termin/terapeut) exist
    assert.equal(results[0].id, rawDue._id.toString());
    assert.ok("usluga" in results[0]);
    assert.ok("termin" in results[0]);
    // REGRESSION: appointment-reminder-jobs.js reads appointment.korisnik?.email
    // and appointment.korisnik?.ime to decide who to email and how to greet them -
    // the "user" detail mapper never includes a korisnik field at all (a user
    // doesn't need their own contact info echoed back to them), which silently
    // made every single reminder skip its `if (!email) continue` guard in
    // production. This must come from the "admin" mapper instead, which does
    // include korisnik.ime/korisnik.email.
    assert.equal(results[0].korisnik.email, "ana@example.com");
    assert.equal(results[0].korisnik.ime, "Ana Anic");
  });

  it("returns an empty array without extra lookups when nothing is due", async (t) => {
    t.mock.method(appointmentRepo, "findAppointmentsDueForReminder", async () => []);
    const findByIdMock = t.mock.method(appointmentRepo, "findAppointmentById", async () => buildAppointment());

    const results = await appointmentService.findAppointmentsDueForReminder("reminder4hSentAt", 4);

    assert.deepEqual(results, []);
    assert.equal(findByIdMock.mock.calls.length, 0);
  });

  it("markReminderSent stamps the given field with the current time via updateAppointmentById", async (t) => {
    const appointmentId = id().toString();
    const updateMock = t.mock.method(appointmentRepo, "updateAppointmentById", async (targetId, data) => ({ _id: targetId, ...data }));

    await appointmentService.markReminderSent(appointmentId, "reminder4hSentAt");

    assert.equal(updateMock.mock.calls.length, 1);
    const [calledId, calledData] = updateMock.mock.calls[0].arguments;
    assert.equal(calledId, appointmentId);
    assert.ok(calledData.reminder4hSentAt instanceof Date);
  });
});
describe("bookAppointment - backdating is a staff privilege", () => {
  const yesterday = () => new Date(Date.now() - 24 * 60 * 60 * 1000);
  const base = () => ({
    serviceId: id().toString(),
    servicePackageId: id().toString(),
    startTime: yesterday(),
    contact: { firstName: "Ana", email: "ana@example.com" },
  });

  it("rejects a past start for a public/self-service booking", async () => {
    await assert.rejects(
      () => appointmentService.bookAppointment(base()),
      (err) => err.statusCode === 400 && /prošlosti/.test(err.message)
    );
  });

  for (const role of ["admin", "employee"]) {
    it(`lets ${role} book in the past at the catalog price (no manual price needed) - it gets past the time guards`, async (t) => {
      const sentinel = new Error("reached-service-lookup");
      t.mock.method(serviceService, "getActiveVariant", async () => {
        throw sentinel;
      });
      await assert.rejects(() => appointmentService.bookAppointment({ ...base(), actorRole: role }), (err) => err === sentinel);
    });
  }
});

describe("transitionStatus - one transaction, conditional on the status it read", () => {
  const withPackage = (status) =>
    buildAppointment({ status, packagePurchase: id(), variant: { servicePackageId: id(), name: "60 min", duration: 60, price: 3000 } });

  it("passes the same session to the status write and the package session, and the expected previous status", async (t) => {
    const appointment = withPackage("confirmed");
    const session = fakeSession();
    t.mock.method(mongoose, "startSession", async () => session);
    t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);
    const updateMock = t.mock.method(appointmentRepo, "updateAppointmentById", async () => ({ ...appointment, status: "completed" }));
    const commitMock = t.mock.method(packagePurchaseService, "commitSession", async () => ({ status: "active" }));
    const emitConsumed = t.mock.method(packagePurchaseService, "emitSessionConsumed", () => {});

    await appointmentService.completeAppointment(appointment._id.toString(), id().toString(), "admin");

    assert.equal(updateMock.mock.calls[0].arguments[2].session, session);
    assert.equal(updateMock.mock.calls[0].arguments[2].expectedStatus, "confirmed");
    assert.equal(commitMock.mock.calls[0].arguments[2].session, session);
    assert.equal(emitConsumed.mock.callCount(), 1);
    assert.equal(emitConsumed.mock.calls[0].arguments[2], "active");
  });

  it("touches neither the package nor any listener when the status changed in the meantime", async (t) => {
    const appointment = withPackage("confirmed");
    t.mock.method(mongoose, "startSession", async () => fakeSession());
    t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);
    t.mock.method(appointmentRepo, "updateAppointmentById", async () => null);
    const commitMock = t.mock.method(packagePurchaseService, "commitSession", async () => ({}));
    const emitMock = t.mock.method(eventEmitter, "emit", () => {});

    await assert.rejects(
      () => appointmentService.completeAppointment(appointment._id.toString(), id().toString(), "admin"),
      (err) => err.statusCode === 409
    );
    assert.equal(commitMock.mock.callCount(), 0);
    assert.equal(emitMock.mock.callCount(), 0);
  });

  it("also refuses a stale change for an appointment without a package or coupon", async (t) => {
    const appointment = buildAppointment({ status: "pending" });
    t.mock.method(appointmentRepo, "findAppointmentById", async () => appointment);
    t.mock.method(appointmentRepo, "updateAppointmentById", async () => null);
    const emitMock = t.mock.method(eventEmitter, "emit", () => {});

    await assert.rejects(
      () => appointmentService.confirmAppointment(appointment._id.toString(), id().toString(), "admin"),
      (err) => err.statusCode === 409
    );
    assert.equal(emitMock.mock.callCount(), 0);
  });
});

describe("bookAppointment - explicitly chosen employee must pass the same checks as automatic assignment", () => {
  const alwaysWorking = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"].map((day) => ({
    day,
    slots: [{ from: "00:00", to: "23:59" }],
  }));

  function arrange(t, employeeOverrides = {}, { external = false, timeOff = false } = {}) {
    const serviceId = id();
    const chosen = buildEmployee({ services: [serviceId], workingHours: alwaysWorking, ...employeeOverrides });
    t.mock.method(mongoose, "startSession", async () => fakeSession());
    t.mock.method(userService, "findUserByEmail", async () => null);
    t.mock.method(userService, "createGuestUser", async () => buildUser());
    t.mock.method(userService, "findUserById", async () => buildUser());
    t.mock.method(serviceService, "getActiveVariant", async () => ({ variant: buildServicePackageVariant({ totalPrice: 2800, duration: 40 }) }));
    t.mock.method(employeeService, "getEmployeeByIdRaw", async () => chosen);
    t.mock.method(appointmentRepo, "findOverlappingAppointments", async () => []);
    t.mock.method(externalBusyIntervalService, "hasOverlappingExternalInterval", async () => external);
    t.mock.method(employeeTimeOffService, "hasOverlappingTimeOff", async () => timeOff);
    t.mock.method(appointmentRepo, "createAppointment", async () => {
      throw new Error("must not be created - a check should have rejected first");
    });
    return () =>
      appointmentService.bookAppointment({
        serviceId: serviceId.toString(),
        servicePackageId: id().toString(),
        employeeId: chosen._id.toString(),
        startTime: tomorrowAt10(),
        contact: { firstName: "Ana", email: "ana@example.com" },
      });
  }

  it("rejects a deactivated employee", async (t) => {
    const book = arrange(t, { isActive: false });
    await assert.rejects(book, (err) => err.statusCode === 400 && /nije dostupan/.test(err.message));
  });

  it("rejects an employee who does not perform the service", async (t) => {
    const book = arrange(t, { services: [id()] });
    await assert.rejects(book, (err) => err.statusCode === 400 && /ne radi ovu uslugu/.test(err.message));
  });

  it("rejects a window blocked in the employee's SrediMe calendar", async (t) => {
    const book = arrange(t, {}, { external: true });
    await assert.rejects(book, (err) => err.statusCode === 400);
  });

  it("rejects a window the employee marked as unavailable (time off)", async (t) => {
    const book = arrange(t, {}, { timeOff: true });
    await assert.rejects(book, (err) => err.statusCode === 400 && /nije dostupan/.test(err.message));
  });
});
