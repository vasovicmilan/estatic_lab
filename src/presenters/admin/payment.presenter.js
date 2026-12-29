import { formatMoney } from "../../utils/price.util.js";
import { toDateInputValue } from "../../utils/date.time.util.js";
import { NOT_PAID } from "../../config/payment.config.js";

// nothing to charge and nothing ever charged (a visit covered by a package, a gift)
function hasNothingToPay(payments) {
  return !payments || (!payments.zaNaplatu && !payments.placeno && payments.stavke.length === 0);
}

function totalRows(payments) {
  return [
    { label: "Za naplatu", value: formatMoney(payments.zaNaplatu) },
    { label: "Naplaćeno", value: formatMoney(payments.placeno) },
    ...(payments.preostalo > 0 ? [{ label: "Preostalo", value: formatMoney(payments.preostalo), tone: "text-danger" }] : []),
    ...(payments.zaPovracaj > 0 ? [{ label: "Za povraćaj kupcu", value: formatMoney(payments.zaPovracaj), tone: "text-warning-emphasis" }] : []),
  ];
}

/** The totals that stay visible above the tabs, with a button to the tab that holds the payment forms. */
export function buildPaymentSummary(payments, { tab, tabLabel }) {
  if (hasNothingToPay(payments)) return [];
  return [{ title: "Naplata", type: "custom", content: "payment-summary", data: { rows: totalRows(payments), tab, tabLabel } }];
}

/**
 * The "Uplate" card on the order, appointment and package pages. `actionUrl` is the record's own /uplate
 * address; a page that shows buildPaymentSummary passes `tab`, and the totals are not repeated here.
 */
export function buildPaymentSection(payments, actionUrl, { tab } = {}) {
  if (hasNothingToPay(payments)) return [];
  return [
    {
      title: "Uplate",
      type: "custom",
      content: "payment-panel",
      ...(tab ? { tab } : {}),
      data: {
        actionUrl,
        today: toDateInputValue(new Date()),
        rows: tab ? [] : totalRows(payments),
        remaining: payments.preostalo,
        overpaid: payments.zaPovracaj,
        paid: payments.placeno,
        assumed: payments.preEvidencije,
        methods: payments.nacini,
        entries: payments.stavke.map((entry) => ({ ...entry, iznos: formatMoney(entry.iznos), isRefund: entry.vrsta === "refund" })),
      },
    },
  ];
}

/** "Način plaćanja" next to the button that finishes a sale. Null when there is nothing left to pay. */
export function buildPaymentChoice(payments) {
  if (!payments || payments.preostalo <= 0) return null;
  return {
    label: `Naplata (${formatMoney(payments.preostalo)})`,
    options: [...payments.nacini, { value: NOT_PAID, label: "Još nije plaćeno" }],
  };
}

/** The same next to "Označi kao refundirano". Null when no money was taken. */
export function buildRefundChoice(payments) {
  if (!payments || payments.placeno <= 0) return null;
  return { label: `Povraćaj novca (${formatMoney(payments.placeno)})`, options: payments.nacini };
}

export default { buildPaymentSection, buildPaymentSummary, buildPaymentChoice, buildRefundChoice };
