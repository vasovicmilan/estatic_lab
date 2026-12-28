# The Affiliate / Partner Program

This is the platform's referral system: partners refer customers via a personal link, and earn commission on what those referrals purchase. This file covers the whole program end to end.

## How a referral gets attributed

Each partner has a unique referral code, embedded in a personal link they share (`beautymedica.rs/?code=THEIRCODE`, or a link to a specific service, package, or product with the same code attached). The moment anyone visits the site with that code in the URL — any page, not just the homepage — it's remembered for that visitor for the next 30 days, regardless of how many other pages they browse in the meantime or whether they complete a purchase on that same visit.

This means a partner gets credit correctly even when a referred customer browses around for a while, leaves, and comes back later to actually book or buy something — as long as it's within that 30-day window.

## Where attribution is applied automatically

When a referred visitor reaches the point of actually completing a booking or a checkout, their remembered referral code is automatically applied as a discount — the customer gets the benefit of the partner's code without needing to remember or re-enter it themselves. This happens independently for bookings and for shop checkouts, so a visitor who was referred while browsing a service can still get that same referral properly recognized later if they instead end up buying something from the shop, and vice versa.

## Careful attribution on general inquiries

The one place referral attribution is handled deliberately narrowly is the general contact form. A referral is only ever attached to a contact submission when the visitor reached the contact page for a *specific* reason tied to that referral — for example, following a "get in touch about this package" link. A visitor who was referred at some point but later submits a completely unrelated, general inquiry does not have that inquiry attributed to the referral. This protects against a partner receiving credit for something that had nothing to do with their referral in the first place.

## What actually earns a partner commission

Commission is generated specifically when a referral code that belongs to a partner is used on a purchase — a booking, a package purchase, or a shop order. An ordinary promotional discount code (one not tied to any partner) never generates commission, regardless of how it's used; only a genuine referral code does.

Three kinds of purchases can generate partner commission, and each is handled with timing appropriate to how reversible that type of purchase actually is:

- **A booked appointment** — commission becomes payable as soon as the appointment is marked completed. Once a service has actually been delivered, there's nothing left that could still reverse it.
- **A shop order** — commission starts out pending and is recognised only for an order that went the normal way: right away when it becomes **Completed**, or automatically when it is **Delivered** and the return window has passed since delivery (14 days by default, changeable in settings). In any other status (pending, processing, shipped) the commission stays pending, however old the order is. If the order is cancelled or returned, the commission is reversed, even when it was already recognised (a late return). If it was also paid out by then, the partner is below zero and the next earnings cover it. If a cancelled order is reopened, a reversed commission goes back to pending and the same rules apply again.
- **A package purchase** — since a package is paid for and recorded at the time of purchase (not through an online payment that could still be disputed), commission on it becomes payable immediately. If the package purchase is later cancelled, the commission that was already credited for it is properly reversed.

## Partners and staff commission are independent of each other

A referred package purchase and the staff commission earned later when someone actually uses a session from that package are two entirely separate things. A partner earns their commission once, when the referral led to the sale itself. Separately, if a commission-based staff member performs a session from that package, their own commission is calculated on the real value of the service they performed — see `07-employee-compensation.md` for exactly how that's valued fairly even though the customer isn't paying anything new at that specific appointment.

## An employee who is also a partner (business card)

The same person can have both an employee profile and a partner profile. This is the intended way for an employee to earn from the customers they bring: their business card (`/vizitka/:slug`) carries a coupon tied to them (`Coupon.employee`), and that coupon also has the `partner` field pointing at their partner profile. The card is only the link between the two worlds; the system has no separate mechanism for this.

What is recorded when a customer comes through the card, books with that employee, and the appointment is completed:
- **Partner commission** (`earnerType: partner`): the partner's rate for services and packages (or for products) on the amount the customer actually paid, after the coupon discount, with the optional cap.
- **Commission for the work** (`earnerType: employee`), only if the employee is on commission: their percentage on the same amount, with the per-session minimum when the price was lowered by a coupon (see `07-employee-compensation.md`). A salaried employee has no such entry.

The partner commission is not deducted from the employee's base: both percentages are calculated from the same paid price. Example: a 5,000 RSD service, 5% coupon, 4,750 RSD paid. A partner at 10% gets 475 RSD, an employee on 30% commission gets 1,425 RSD. The two entries are of different types, so they do not collide (the unique index includes `earnerType`). Balances and payouts are separate: the employee sees the work earnings in "My account" and the partner earnings in "Partner account". Access to the partner account depends on having a partner profile, not on the role.

## Separate rates for services/packages and for products

Every partner has **two independent commission rates** — one for bookings and package purchases, another for shop orders — rather than a single flat rate across the board. The reason is the product catalog: it ranges from small consumables to devices worth several thousand euros, so a rate that makes sense for an appointment rarely makes sense for that kind of sale too.

Alongside each of those two rates, a partner can optionally have an **upper cap on the commission amount per individual transaction** — independent of the rate itself. This is the last line of defense: even if a rate is mistakenly set too high for some specific case, a single transaction can't generate a disproportionately large commission.

## Requesting and receiving payment

A partner can see, at any time, their running totals: how much they've earned in total, how much has already been paid out to them, how much is currently reserved (payout requests not yet paid), and how much is genuinely available to request right now. They can request a payout for any amount up to what's currently available.

An administrator reviews payout requests and can approve them, mark them paid, or decline them with an explanation — or record a payout directly without waiting for a request, for cases handled outside the normal request flow (after it is written, the balance is checked again against what is available, so a double click cannot pay out more than was earned). Whichever path is used, the partner is notified by email the moment their payout's status changes, so they always know where things stand without needing to ask.

## The partner's own dashboard

Every partner has a personal account area covering:

- An overview of their current balance and a quick way to request a payout.
- A full, searchable history of every commission they've earned, filterable by status and by what kind of purchase it came from.
- A full history of every payout they've requested and its outcome.
- A "catalog" page listing services, packages, and (when the code covers products) products from the site, each with their personal referral link already built in and ready to copy — so sharing a specific offer doesn't require constructing a link by hand. The product list is **filtered to actual eligibility** for the partner's code — it respects both the whitelist (`applicableProducts`, if set) and any excluded product categories (see `05-coupons-and-discounts.md`), so a partner never gets a link that looks like it works but silently doesn't discount at checkout. When a code excludes a category, the page names it explicitly rather than just having those items silently vanish with no explanation.

## One commission per source

For the same appointment, order or package purchase there can be at most one commission per kind of earner (employee, partner); a unique index in the database guarantees this, not only a check before writing. A repeated "completed" event or simultaneous requests therefore cannot book the same commission twice. Production note: the indexes are built on first start - if duplicates already exist in the database, clean them first.

## Partner analytics

The **Analytics** tab (`/moj-partner-nalog/analitika`): commission and sales per month, sales by source, code usage and the number of club members the partner brought in. No customer names or contacts. Commissions and Payouts are its sub-tabs.
