// @ts-check
// Pure scheduling math behind "an unassigned appointment still holds a seat".
//
// An appointment left without a therapist (2+ were free, the admin decides who takes it) is nobody's
// calendar entry, but SOMEBODY has to do it. These helpers answer: how many of the unassigned
// appointments can still be covered, given who is able to take each one?

/** @typedef {{ start: number, end: number, options: string[] }} PendingAppointment times in ms */

const NOTHING_TAKEN = 0;

/**
 * The largest number of appointments that can all get a therapist, with nobody doing two at once.
 * `appointments`: [{ start, end, options: [employeeId] }] with times in ms; `bufferMs` is the gap
 * required between two appointments of the same therapist.
 *
 * Sweeps the appointments by start time and remembers only until when each therapist is busy, so
 * the work grows with the number of therapists, not exponentially with the number of appointments.
 *
 * @param {PendingAppointment[]} appointments
 * @param {number} [bufferMs]
 * @returns {number}
 */
export function maxCoverable(appointments, bufferMs = 0) {
  const sorted = [...appointments].sort((a, b) => a.start - b.start);
  const employees = [...new Set(sorted.flatMap((a) => a.options))];
  const indexOf = new Map(employees.map((employeeId, i) => [employeeId, i]));

  // key -> { busyUntil: number[], covered }
  let states = new Map([["", { busyUntil: employees.map(() => NOTHING_TAKEN), covered: 0 }]]);
  for (const appointment of sorted) {
    const next = new Map();
    const keep = (busyUntil, covered) => {
      // a therapist who is free again by now is the same as one who was never busy
      const normalized = busyUntil.map((until) => (until <= appointment.start ? NOTHING_TAKEN : until));
      const key = normalized.join(",");
      const known = next.get(key);
      if (!known || known.covered < covered) next.set(key, { busyUntil: normalized, covered });
    };
    for (const { busyUntil, covered } of states.values()) {
      keep(busyUntil, covered); // left without a therapist
      for (const employeeId of appointment.options) {
        const i = indexOf.get(employeeId);
        if (busyUntil[i] > appointment.start) continue;
        const taken = [...busyUntil];
        taken[i] = appointment.end + bufferMs;
        keep(taken, covered + 1);
      }
    }
    states = next;
  }
  return Math.max(...[...states.values()].map((s) => s.covered));
}

/**
 * Returns canTake(employeeId, start, end): may this therapist be given the window without leaving an
 * unassigned appointment uncovered? Compared with how many can be covered NOW, not with "all of them":
 * appointments nobody can do any more (or a term overbooked earlier) must not block unrelated bookings.
 *
 * @param {PendingAppointment[]} appointments
 * @param {number} [bufferMs]
 * @returns {(employeeId: string, start: number, end: number) => boolean}
 */
export function buildCapacityCheck(appointments, bufferMs = 0) {
  if (!appointments.length) return () => true;
  const coverableNow = maxCoverable(appointments, bufferMs);

  return function canTake(employeeId, start, end) {
    let affected = false;
    const remaining = appointments.map((a) => {
      const collides = a.start < end + bufferMs && a.end + bufferMs > start;
      if (!collides || !a.options.includes(employeeId)) return a;
      affected = true;
      return { ...a, options: a.options.filter((option) => option !== employeeId) };
    });
    return !affected || maxCoverable(remaining, bufferMs) === coverableNow;
  };
}
