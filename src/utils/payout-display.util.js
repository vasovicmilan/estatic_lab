const PAYOUT_STATUS_LABELS = { requested: "Zatraženo", approved: "Odobreno", paid: "Isplaćeno", rejected: "Odbijeno" };

export function translatePayoutStatus(status) {
  return PAYOUT_STATUS_LABELS[status] || status;
}

export default { translatePayoutStatus };
