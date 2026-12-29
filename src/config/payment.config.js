export const PAYMENT_SOURCE = Object.freeze({ ORDER: "order", APPOINTMENT: "appointment", PACKAGE_PURCHASE: "package_purchase" });
export const PAYMENT_SOURCES = Object.values(PAYMENT_SOURCE);

export const PAYMENT_METHOD_LABELS = Object.freeze({
  cash: "Keš",
  bank_transfer: "Na račun",
  card: "Kartica",
  // money taken before payments were recorded; never offered in a form
  legacy: "Pre uvođenja evidencije uplata",
});

// the choice "still not paid" in the forms where a payment can be recorded along the way
export const NOT_PAID = "none";

/** @param {{ cardEnabled?: boolean }} [policy] */
export function selectableMethods({ cardEnabled = false } = {}) {
  return cardEnabled ? ["cash", "bank_transfer", "card"] : ["cash", "bank_transfer"];
}
