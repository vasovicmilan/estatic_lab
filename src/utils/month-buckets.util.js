import { APP_TIMEZONE } from "./date.time.util.js";

const MONTH_NAMES = ["jan", "feb", "mar", "apr", "maj", "jun", "jul", "avg", "sep", "okt", "nov", "dec"];

/**
 * The last `months` calendar months in the business timezone, oldest first, as
 * { key: "YYYY-MM", label: "dec 26" }. `key` matches Mongo's $dateToString "%Y-%m".
 */
export function lastMonths(months = 12, now = new Date()) {
  const [year, month] = new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIMEZONE, year: "numeric", month: "2-digit" })
    .format(now)
    .split("-")
    .map(Number);

  return Array.from({ length: months }, (_, i) => {
    const d = new Date(Date.UTC(year, month - 1 - (months - 1 - i), 1));
    return {
      key: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`,
      label: `${MONTH_NAMES[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}`,
    };
  });
}

export default { lastMonths };
