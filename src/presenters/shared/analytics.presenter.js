// Small builders for the section shape drawn by views/admin/components/analytics-section.ejs,
// shared by the employee, partner and trainer analytics tabs.
export const COLORS = { blue: "#0d6efd", green: "#198754", red: "#dc3545", grey: "#adb5bd" };

export const kpi = (label, value, hint) => ({ label, value: String(value), ...(hint ? { hint } : {}) });

export const percent = (part, whole) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : "—");

/** series: [{ label, field, color }] over rows that carry a month `label`. */
export function monthlyChart(title, rows, series, { stacked = false } = {}) {
  return {
    title,
    type: "bar",
    wide: true,
    stacked,
    labels: rows.map((r) => r.label),
    datasets: series.map((s) => ({ label: s.label, data: rows.map((r) => r[s.field]), backgroundColor: s.color })),
    empty: rows.every((r) => series.every((s) => !r[s.field])),
  };
}
