import { formatMoney } from "../../utils/price.util.js";
import { toDateInputValue } from "../../utils/date.time.util.js";
import { NOT_PAID } from "../../config/payment.config.js";

/** The "Uplate" card on the order, appointment and package pages. `actionUrl` is the record's own /uplate address. */
export function buildPaymentSection(payments, actionUrl) {
  if (!payments) return [];
  // nothing to charge and nothing ever charged (a visit covered by a package, a gift)
  if (!payments.zaNaplatu && !payments.placeno && payments.stavke.length === 0) return [];
  return [
    {
      title: "Uplate",
      type: "custom",
      content: "payment-panel",
      data: {
        actionUrl,
        today: toDateInputValue(new Date()),
        rows: [
          { label: "Za naplatu", value: formatMoney(payments.zaNaplatu) },
          { label: "Naplaćeno", value: formatMoney(payments.placeno) },
          ...(payments.preostalo > 0 ? [{ label: "Preostalo", value: formatMoney(payments.preostalo), tone: "text-danger" }] : []),
          ...(payments.zaPovracaj > 0 ? [{ label: "Za povraćaj kupcu", value: formatMoney(payments.zaPovracaj), tone: "text-warning-emphasis" }] : []),
        ],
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

export default { buildPaymentSection, buildPaymentChoice, buildRefundChoice };
