/**
 * Serbian plural forms: 1 seansa / 2-4 seanse / 5+ seansi (and 11-14 always the "many"
 * form, 21 behaves like 1, 22 like 2...). One shared helper instead of hand-written
 * "${n} seansi", which printed "1 seansi".
 */
export function pluralSr(count, one, few, many) {
  const n = Math.abs(Math.trunc(Number(count) || 0));
  const lastTwo = n % 100;
  const last = n % 10;
  if (lastTwo >= 11 && lastTwo <= 14) return many;
  if (last === 1) return one;
  if (last >= 2 && last <= 4) return few;
  return many;
}

export function sessionsLabel(count) {
  return `${count} ${pluralSr(count, "seansa", "seanse", "seansi")}`;
}

export default { pluralSr, sessionsLabel };
