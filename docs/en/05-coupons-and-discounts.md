# Coupons & Discounts

## What a Coupon is

A **Coupon** is a discount code redeemable against a booking, a package purchase, or a shop order. It can discount either as a flat amount or as a percentage of the purchase, and can optionally be limited by:

- A date range it's valid within (or no expiry at all, for a code meant to run indefinitely).
- A maximum number of total uses, and/or a maximum number of uses per individual customer (either can be left unlimited).
- Which specific services, packages, or products it's allowed to apply to — or left unrestricted, valid against anything.

## Where a Coupon can be used

The same coupon system serves three different purchase contexts — a service booking, a package purchase, and a shop order. Bookings and package purchases share one common block of the coupon (discount type, value, restrictions) — consistent behavior no matter which of the two the coupon is applied to.

**Shop orders are handled separately.** The product catalog ranges from small consumables to devices worth several thousand euros, so the same percentage or flat amount rarely makes sense for both. A coupon therefore has a **separate, optional block dedicated exclusively to products** — its own discount type, value, and restrictions, entirely independent of the services/packages block. If that block isn't explicitly configured, the coupon **can't be redeemed at all** on a shop order, regardless of what the services/packages block says — a deliberately restrictive default, so a referral or promo code built for services never accidentally ends up applying to an expensive device.

Either block — services/packages or products — can optionally carry an **upper cap on the discount amount**, regardless of whether the discount is a percentage or a flat amount. This matters most for percentage discounts: a rate that's reasonable for a typical service can be disproportionately large once applied to an expensive item, and the cap acts as a safety net.

## Excluding an entire product category from a coupon

The discount cap above solves "the percentage is too high in absolute terms" for an expensive item, but not a different, more fundamental problem: some products (typically large/expensive devices) aren't sold off a fixed catalog discount at all - the price is negotiated individually, device by device. For those, capping the discount isn't enough - it needs to be **excluded entirely**.

Trying to solve this by manually enumerating products (a whitelist of `applicableProducts`, or the reverse - listing everything EXCEPT a handful) doesn't scale: the catalog grows, and every new expensive item would need every existing partner coupon manually updated to stay out of reach. So the product block has a dedicated mechanism for this instead:

- **`Excluded categories`** — an admin marks a whole category (e.g. "Aparati i oprema" / Devices & equipment) as excluded, once, on the coupon itself. Every product currently in that category, or any of its subcategories, is automatically out of reach for this coupon - and, crucially, **every future product** added to that (sub)category is excluded too, automatically, with no further edit to this or any other coupon required.
- **Exclusion always wins.** Even if a product from an excluded category happens to also be individually listed on the whitelist (`applicableProducts`), the category exclusion still decides - there's no guessing about which rule "wins", exclusion is an absolute veto.
- **An order with a mixed cart is rejected outright.** If the cart contains both a covered item and an item from an excluded category, the coupon doesn't apply to that order at all (not partially, on just the "allowed" portion) - the error naming the **specific category** at fault (e.g. "This code doesn't apply to the following items in your cart (category: Aparati i oprema)"), instead of a generic "invalid code" that would leave the customer guessing why. The customer then either removes that item from the cart, or orders it separately without the code.

This mechanism is independent of the discount cap above - they can be combined (a coupon that caps cheaper items and entirely excludes a device category) or used on their own.

## Coupons and the referral program

A Coupon can optionally be linked to a specific **Partner**. This single distinction is what separates an ordinary promotional discount code (a seasonal sale code, a loyalty discount, and so on) from a genuine **referral code** that earns commission for the partner it belongs to when it's used. See `06-affiliate-partner-program.md` for the full referral and commission logic — this file only covers the discount mechanics themselves, which work identically whether or not a code happens to be tied to a partner.

## Welcome coupon

Every registration — password-based or Google — automatically triggers a welcome email carrying the code **DOBRODOSLI10** (10% off), valid for services and packages and, when the shop module is on, for product orders too. The code is shared across every new user; protection against the same user redeeming it more than once relies on the coupon's existing `maxUsesPerUser` limit (default 1), not on minting a separate code per user.

**Coupon return on cancellation.** When an appointment is cancelled, rejected or deleted, the coupon use is given back: `usedCount` is decremented and the user's entry is removed from `usageHistory`, so the user (and the coupon overall) can use it again. The same applies to an order on cancellation. Reopening a cancelled appointment/order spends the coupon again; if a limit (`maxUses` or `maxUsesPerUser`) was reached in the meantime, moving it back to pending fails with a 400. Completed appointments, no-shows and returned orders keep the use.

**Packages.** A coupon used to buy a package is returned automatically when the package is cancelled or deleted *and no session was used or reserved*. Once at least one session was delivered the discount is realised and the use stays spent (an admin can still release it by hand). Cancelling a package is blocked while pending or confirmed appointments still use it.

**Admin view on the coupon page** (`/admin/kuponi/detalji/:id`): a summary (used/remaining, total discount given, number released), a table of live uses (date, user, appointment/order/package with a link and its current status, discount) and a **release history** (when, whose, automatic or manual, who released it, note). The **Oslobodi** (Release) button next to each use returns the coupon by hand (optional reason; recorded in the audit log as `COUPON_USE_RELEASED`). A released use disappears from the live list and remains only in the release history.

The coupon is created lazily and idempotently on the very first registration ever (`coupon.service.js`'s `ensureWelcomeCoupon`) - there's no need to create it by hand in the admin panel. If it's ever deleted by mistake, the next registration recreates it with the same defaults (10%; it gets a `productDiscount` block only when the shop is on). These are initial values only: an existing coupon is never changed automatically, so product discount for a previously created code is enabled by the admin.

The default settings (percentage, value, code) can be changed at any time directly from the admin panel (Marketing > Coupons) - once created, the coupon behaves like any other and is never overwritten by later calls to `ensureWelcomeCoupon`. The code itself is defined in `src/config/marketing.config.js` (`WELCOME_COUPON_CODE`, `WELCOME_COUPON_DISCOUNT_VALUE`) - if that code is ever changed there, the previously-created coupon under the old code stays in the database as an ordinary coupon and has to be manually deleted/deactivated.

## Cart-abandonment coupon

The second abandoned-cart reminder (see `18-marketing-seo-blog-newsletter.md`) carries the code **VRATISE10** (10% off). The coupon is created automatically and lazily on first send (`ensureCartAbandonmentCoupon`). It is shared by all users, `maxUsesPerUser` is 1, and since it also has a `productDiscount` block it applies to shop products as well as services and packages. The code and percentage live in `src/config/marketing.config.js`.

## Employee business-card code

A coupon can also be tied to an **employee** (the `employee` field, shown as "Employee code - business card" in the form). It makes the business-card link (`/vizitka/:slug`) apply a discount. The `employee` field only links the card to the coupon and creates no commission. What the employee earns for bringing the customer goes through the partner program: the employee also gets a partner profile (same user), and their coupon also gets the `partner` field pointing at it. When an appointment is completed, or an order or package purchase happens, a partner commission is then recorded at that partner's rates (the "Partner account" page, separate balance and payouts). An employee on commission also gets their own percentage for the work done; the two entries are independent (a different `earnerType`), so they do not collide. A salaried employee has no percentage for work, but the partner earnings apply to them too. The card link stores the code in a 30-day cookie, like any `?code=` link. If an employee has several coupons, the newest active, valid and unused one is used (an empty `validFrom` or `validUntil` means no limit; a coupon that reached `maxUses` is skipped). Deleting the employee clears the link from all of their coupons (the coupons stay). See `20-wheels-materials-employee-card-eur.md`.

## Vouchers and coupons with a balance

A **voucher** is a paid gift: the client (or someone buying it for them) pays at the salon or electronically by agreement and an admin issues it under **Marketing → Vouchers** (`/admin/vauceri`, permission `MANAGE_COUPONS`). It is not a new discount system but a thin layer over a unique coupon (`origin: "voucher"`), so the code is applied like any other coupon, including auto-apply from a `?code=` link.

The admin mainly enters the **recipient's email** and the amount that was paid (`amountPaid`; 0 = a gift from the salon). As soon as it is saved, the recipient gets an email with the code (`VAUCER-XXXXXX`) and a button to the booking page with the code already applied (`/zakazivanje/:slug?code=…`, or the services list when the voucher covers several services). The same email can be re-sent from the voucher details.

Two kinds:

- **Service (free treatment)** — a 100% coupon on the chosen services, single use. It does not apply to package purchases or shop products.
- **Amount** — a coupon with a balance (`hasBalance: true`, fixed discount equal to the amount, no use limits). It can be spent over several bookings; the leftover stays on the voucher. The remaining amount is **computed** from the usage history (amount − sum of discounts given), so cancelling an appointment returns the money with no extra step. Double-spending on simultaneous bookings is prevented by an atomic condition in `redeemCoupon`.

Validity defaults to 90 days (max 3 years). States: active, partly used, used, expired, cancelled. Cancelling switches the coupon off; an already-used service voucher cannot be cancelled. Vouchers and wheel coupons are hidden from the regular coupon list (`excludeOrigin`). Effect on reports: see `13-business-reports.md`.

### Voucher request through the contact form

A visitor can order a voucher on their own: `/kontakt?tema=Poklon%20vaučer` (optionally `&vrsta=usluga` or `&vrsta=iznos`) opens the contact form with extra fields: kind (service or amount), service or amount (500–200,000 RSD), recipient email and name, signature, voucher message and **payment method** (at the salon or electronically, by agreement). The free-text message is then optional. There is no schema change: the details are appended to the message as a "--- Zahtev za poklon vaučer ---" block (`src/utils/voucher-request.util.js`), so the admin sees everything in the contact details (`/admin/kontakti`), replies with payment details and issues the voucher in `/admin/vauceri` once the payment arrives. The API (`POST /api/v1/public/contact`) behaves the same. The admin notification email now escapes the message text and keeps line breaks.
