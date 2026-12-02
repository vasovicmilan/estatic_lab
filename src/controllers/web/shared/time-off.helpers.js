import { REASON_LABELS } from "../../../services/employee-time-off.service.js";
import { TIME_OFF_REASONS } from "../../../models/employee-time-off.model.js";
import { getZonedDateKey } from "../../../utils/date.time.util.js";

export function reasonOptions() {
  return TIME_OFF_REASONS.map((value) => ({ value, label: REASON_LABELS[value] }));
}

export function todayKey() {
  return getZonedDateKey();
}

// one flash line after a successful save - warns (does NOT cancel anything) when the
// period swallows appointments that are already booked
export function conflictWarning(conflicts, appointmentsUrl) {
  if (!conflicts?.length) return null;
  const list = conflicts.slice(0, 5).map((c) => c.pocetak).join(", ");
  const more = conflicts.length > 5 ? ` i još ${conflicts.length - 5}` : "";
  return `Pažnja: u ovom periodu već postoji ${conflicts.length} zakazanih termina (${list}${more}). Nisu menjani — pomerite ih ili otkažite ručno (${appointmentsUrl}).`;
}
