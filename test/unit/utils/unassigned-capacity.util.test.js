import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildCapacityCheck, maxCoverable } from "../../../src/utils/unassigned-capacity.util.js";

const appt = (start, end, ...options) => ({ start, end, options });

describe("unassigned-capacity.util", () => {
  it("never gives one therapist two overlapping appointments", () => {
    assert.equal(maxCoverable([]), 0);
    assert.equal(maxCoverable([appt(10, 20, "a"), appt(15, 25, "a")]), 1);
    assert.equal(maxCoverable([appt(10, 20, "a"), appt(20, 30, "a")]), 2);
    assert.equal(maxCoverable([appt(10, 20, "a"), appt(20, 30, "a")], 5), 1, "the buffer is part of the appointment");
  });

  it("finds the assignment that covers everyone, not just the first that fits", () => {
    assert.equal(maxCoverable([appt(10, 20, "a", "b"), appt(10, 20, "a")]), 2);
    assert.equal(maxCoverable([appt(10, 20, "a", "b"), appt(12, 40, "a", "b"), appt(25, 35, "a")]), 3);
  });

  it("allows a booking only while the others can still cover what is waiting", () => {
    const one = buildCapacityCheck([appt(10, 20, "a", "b")]);
    assert.equal(one("a", 10, 20), true);
    const two = buildCapacityCheck([appt(10, 20, "a", "b"), appt(10, 20, "a", "b")]);
    assert.equal(two("a", 15, 25), false);
    assert.equal(two("a", 20, 30), true, "a different time is unaffected");
    assert.equal(two("c", 10, 20), true, "so is a therapist who can't do the waiting ones");
  });

  it("an appointment nobody can do, or an already overbooked term, does not block unrelated therapists", () => {
    assert.equal(buildCapacityCheck([appt(10, 20)])("a", 10, 20), true);
    const overbooked = buildCapacityCheck([appt(10, 20, "a"), appt(10, 20, "a")]);
    assert.equal(overbooked("b", 10, 20), true);
    assert.equal(overbooked("a", 10, 20), false);
  });

  it("stays fast on a day with many waiting appointments", () => {
    const staff = ["a", "b", "c", "d", "e", "f", "g", "h"];
    const many = Array.from({ length: 40 }, (_, i) => appt(Math.floor(i / 10) * 60, Math.floor(i / 10) * 60 + 60, ...staff));
    const started = performance.now();
    assert.equal(maxCoverable(many), 32);
    assert.ok(performance.now() - started < 2000);
  });
});
