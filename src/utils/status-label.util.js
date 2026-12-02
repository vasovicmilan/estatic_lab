// One place that turns raw status codes stored in Mongo into the words the panel should
// show. Reports aggregate by raw status ("completed: 11") and used to print it as-is.
export const STATUS_LABELS = {
  pending: "Na čekanju",
  confirmed: "Potvrđeno",
  completed: "Završeno",
  cancelled: "Otkazano",
  rejected: "Odbijeno",
  no_show: "Nije se pojavio/la",
  processing: "U obradi",
  shipped: "Poslato",
  delivered: "Dostavljeno",
  returned: "Vraćeno",
  refunded: "Povraćaj novca",
  active: "Aktivan",
  expired: "Istekao",
  paid: "Plaćeno",
  approved: "Odobreno",
  draft: "Nacrt",
  published: "Objavljeno",
};

export function statusLabel(raw) {
  return STATUS_LABELS[raw] || raw;
}

export default { STATUS_LABELS, statusLabel };
