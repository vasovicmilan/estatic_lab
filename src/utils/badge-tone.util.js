// Maps a status-like cell text from an admin list ("Da", "Završeno", "Na čekanju"...) to a Bootstrap
// colour, so the state of a row is readable at a glance instead of being plain text. Unknown text
// returns null and stays plain - a column is only turned into badges when its KEY is one of
// BADGE_COLUMN_KEYS (status, aktivna/aktivan...), never guessed from arbitrary text columns.
export const BADGE_COLUMN_KEYS = ["status", "aktivna", "aktivan", "aktivno", "indeksiranje", "istaknuto", "ukljucen"];

const TONES = {
  success: ["da", "aktivna", "aktivan", "aktivno", "završeno", "potvrđeno", "objavljeno", "plaćeno", "isporučeno", "dostavljeno", "odobreno", "iskorišćen", "verifikovan", "dozvoljeno"],
  warning: ["na čekanju", "nacrt", "zakazano", "u obradi", "poslato", "na čekanju potvrde", "u pripremi", "aktivan paket"],
  danger: ["otkazano", "odbijeno", "nije se pojavio/la", "blokiran", "istekao", "propalo"],
  secondary: ["ne", "neaktivna", "neaktivan", "neaktivno", "arhivirano", "zabranjeno"],
};

export function badgeTone(text) {
  if (text === undefined || text === null) return null;
  const key = String(text).trim().toLowerCase();
  for (const [tone, words] of Object.entries(TONES)) {
    if (words.includes(key)) return tone;
  }
  return null;
}

export default { badgeTone, BADGE_COLUMN_KEYS };
