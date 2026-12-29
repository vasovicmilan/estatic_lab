// Small builders for the section shape drawn by views/admin/components/analytics-section.ejs,
// shared by the employee, partner and trainer analytics tabs.
/**
 * One palette for every chart. Each color has 3:1 on the card, and neighbors in the orders used
 * (status groups, CATEGORY_COLORS) stay apart for color-blind readers - keep the order.
 */
export const COLORS = { blue: "#2368a8", green: "#3f8a3a", amber: "#bf7d10", purple: "#7a55b0", red: "#a3293a", teal: "#0f8f80", gray: "#958d7b" };

/** Slices without a meaning of their own, in this order. */
export const CATEGORY_COLORS = [COLORS.blue, COLORS.amber, COLORS.purple, COLORS.green, COLORS.red, COLORS.teal, COLORS.gray];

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
