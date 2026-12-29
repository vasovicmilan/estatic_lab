# Business Reports

The platform tracks two distinct kinds of reporting. `10-logs-and-audit-trail.md` covers the site's **operational** health — traffic, errors, response times. This file covers the **business** numbers — how much is being earned and through which channels: bookings, the shop, packages, commissions, and coupons. Different questions, so different reporting systems, though they share the same underlying pattern (a live current period, a saved history per period, email delivery with a PDF attachment).

## What a report contains

Every business report has eight sections:

- **Bookings** — total appointments, revenue, the no-show rate, a breakdown by appointment status, and revenue broken down by service (all variants of one service together) and by employee.
- **Shop** — total orders, revenue, average order value, and best-selling products. Orders are counted by the day they were placed, revenue by the day they were **completed**, less returned goods.
- **Packages** — how many packages were sold in the period and how the revenue is arrived at: list value (gross) minus the discounts given (coupons / bundle discount) equals the package revenue. Also shown: average package price, a per-package breakdown, sessions sold vs. redeemed in the period, how many purchases used a coupon, and how many were cancelled (cancelled sales are excluded from revenue but listed separately so the difference is visible). A package is recognized in the period it was **sold**; appointments paid from a package carry a price of 0 and add no revenue, so nothing is counted twice. Reports saved before this breakdown existed show only the package count and revenue, with a note saying so.
- **Total revenue** — the sum of revenue from completed appointments, completed orders, sold packages and payments for issued vouchers (enabled modules only), shown at the top of the report, in the email, in the PDF and on the overview.
- **Money** — how much was really received and how much is still awaited:
  - **Collected**: payments recorded in the period plus payments for issued vouchers, less refunds, split into cash and bank transfer.
  - **Expected**: the unpaid remainder of the appointments, orders and packages of that period, with the part already delivered but unpaid shown separately.
  - The two need not add up to the revenue, since a payment can arrive in another period. Club membership fees are not included. Reports saved before the ledger existed have no such block.
- **Commissions** — how much employees and partners earned and how much has already been paid out to them in that period (see `07-employee-compensation.md` and `08-payouts-and-balances.md` for how those figures themselves are calculated).
- **Coupons** — how many times coupons were redeemed and the total discount given, broken down per coupon.
- **Vouchers** — issued, paid and redeemed value (see the vouchers section below).

## Periods

The report exists in five variants: daily, weekly, monthly, quarterly, and yearly. Each period's boundaries (exactly when a "day" or "week" starts and ends) are computed in the business's own timezone (Europe/Belgrade), not the server's UTC clock - without that, a two-hour shift at the boundary would push some late-evening appointments into the wrong day.

## Current period vs. history

This is the most important distinction to understand about the system: the **current, still-in-progress period** and the **history of completed periods** work in fundamentally different ways.

The current period - today, say, before the day is over - is never saved to the database. Instead, every time the business reports dashboard loads in admin, the numbers are recomputed live, at that exact moment, directly from whatever appointments and orders exist so far. This is deliberate: a period that's still running doesn't have final numbers yet, so persisting a "current snapshot" wouldn't make sense - it would already be stale a minute later. The same principle is used for operational reporting in `10-logs-and-audit-trail.md`.

Once a period actually ends (a full day, a full week, and so on has passed), the system generates and saves its report, which then shows up in history. An order is often completed, paid or returned only later, so the report **keeps being updated for 100 days**: every night for the last few periods (`business-report-refresh`) and whenever it is opened. The email shows the state at the moment it was sent. Older reports no longer change.

## Automatic and manual generation

Each period type has a scheduled nightly job that, as soon as that period ends, computes and saves its final report and emails it to the admin. The same thing can be triggered manually, following the same pattern as the operational reports:

```
npm run report:business-daily
npm run report:business-weekly
npm run report:business-monthly
npm run report:business-quarterly
npm run report:business-yearly
```

This is useful for generating the previous period's report immediately without waiting for the nightly cycle, or for manually verifying that reporting is working correctly.

## Email and PDF

Every saved (non-current) report is emailed to the admin, showing the same numbers as the admin view. A **PDF version** of the report is attached to that email too - suited for archiving or sharing outside the system. That same PDF can also be downloaded later, at any time, from any saved report's detail page in admin, via the "Preuzmi PDF" button.

PDF generation can't block the email from sending - if the PDF fails to build for any reason, the email with the numbers still goes out, just without the attachment.

Every PDF report on the platform (business reports and order confirmations alike) embeds a font that correctly renders every Serbian Latin character (š, đ, č, ć, ž). The default fonts built into the PDF library the platform uses don't support them - without the embedded font, those letters would either disappear or render incorrectly in the PDF.

## Where this all shows up in admin

The business reports landing page (`/admin/poslovni-izvestaji`) shows all five period types live, clearly labeled as such. Each period type has its own history (`/admin/poslovni-izvestaji/istorija/:type`), and every saved period has its own detail page with the full category breakdown and a PDF download button. In the history tables you can sort by clicking a column header (period, count and revenue of appointments, orders and packages); the "Total revenue" column is computed, so it is not sortable. The same applies to the log history.

## Vouchers in the report

A voucher is a paid item, not a discount. Therefore:

- Voucher money is counted **when it is issued** (`amountPaid`, cancelled ones excluded) and enters total revenue as its own "Vouchers" line. An appointment paid with a voucher only carries the client's top-up, so nothing is counted twice.
- Voucher redemptions are **not** part of the coupons' "discount given" nor of package discounts; packages paid with a voucher get a separate "covered by voucher" amount (`voucherCovered`).
- The "Vouchers" block shows issued, paid and redeemed value; it appears on the overview, in the email and in the PDF. If the coupons module is off, vouchers are not counted in the total.

## Analytics (live, with charts)

`/admin/poslovni-izvestaji/analitika` (same `view_business_reports` permission as the other reports) is separate from the stored reports: **nothing is persisted**, the numbers are computed live for the chosen period (30 days, 90 days, current month, 6 or 12 months) and each is compared with the equally long period before it (▲/▼ percent; for cancellations a drop is good, so it is green).

The focus is **status** - what was done, what is only booked, what was lost:

- **Appointments and services** - completed / booked (pending + confirmed) / cancelled / rejected / no-show; over time, per service (stacked bars + table with the lost share), lost value at list price, who cancels or rejects (client, admin, therapist, system), calendar load by weekday and hour.
- **Packages** - active / used up / expired / cancelled, per package with session usage and amount collected excluding cancelled.
- **Shop and products** - done (completed + delivered) / in progress / cancelled / returned and refunded; per product in units, with revenue of completed orders.
- **Coupons** - redemptions and discount given over time, where they are used (appointments, packages, orders), origin (manual, wheel, voucher), most used codes, and how many redemptions were given back because of cancellations.

Time boundaries and day/month bucketing use the business timezone. Appointments are counted by appointment day, orders and packages by creation day, coupons by redemption day. Sections of disabled modules (booking, shop, coupons) are neither computed nor shown.

Layers: aggregations in `business-analytics.repository.js`; orchestration, comparison and status grouping in `business-analytics.service.js`; formatting and chart configs in `business-analytics.presenter.js`. Charts use Chart.js (`src/public/js/chart.umd.min.js`) through `views/admin/components/chart.ejs`.
