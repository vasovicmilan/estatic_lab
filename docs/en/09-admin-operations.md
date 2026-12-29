# Admin Operations

This is a summary of what an administrator can see and manage across the platform. Individual areas are covered in more depth in their own files; this one is the map.

**Permanent deletion** anywhere in the admin area is reserved for the `admin` role, on the web panel and through the API; other roles deactivate or archive (see `01-users-roles-permissions.md`).

## Catalog management

Full control over what's offered and sold: services and their variants, multi-session packages and what they bundle, physical products and their variations, and the categories and tags used to organize all of it. The content side of the site — blog posts and general marketing content — is managed the same way.

## People management

Administrators manage every account type on the platform:

- **Users** — general customer accounts, including their status and role.
- **Employees** — staff profiles, their compensation setup, the services they're qualified for, their working hours, and (optionally) the calendar-sync configuration described in `11-external-integrations.md`.
- **Partners** — referral-program participants and their commission rate.

Promoting a user into an Employee or Partner profile is handled with the safeguard described in `01-users-roles-permissions.md`, so it never accidentally reduces someone's existing access.

## Bookings and orders

Administrators have full visibility into every appointment and every shop order, and can move either through its lifecycle on behalf of a customer or staff member when needed — confirming, completing, cancelling, reassigning to a different staff member, rescheduling to a new time, and so on, following the same rules described in `02-services-booking-appointments.md` and `04-shop-products-orders.md`.

An admin can also create an appointment directly from the admin panel (`/admin/termini/rucno-kreiranje`) instead of a customer booking it themselves — for walk-ins, giveaways, prizes, and similar cases. This can optionally set a hand-picked price for that one appointment instead of the service's catalog price - see `02-services-booking-appointments.md` for the full mechanics and why this is kept separate from the coupon system. Currently admin-only in practice - employees don't have access to the `/admin` panel at all (they have their own separate portal), though the service layer is already built to support them too if that's ever opened up.

## Package purchases

Since package purchases are recorded by an administrator rather than self-served by the customer (see `03-packages-and-purchases.md`), this is also where a package purchase actually gets created — selecting the customer, the package, and optionally applying a discount code, with the resulting price shown before the purchase is finalized.

## Marketing tools

Discount codes, referral-linked coupons, and the payout side of the partner program are all managed from the admin panel, alongside general marketing content like the newsletter and testimonials.

Vouchers (`/admin/vauceri`): issue paid gift vouchers with an email to the recipient, re-send and cancel; the details page shows the remaining amount and usage history (see `05-coupons-and-discounts.md`).

## Long forms and pages

- **Forms in steps:** product, service, package, post, employee, coupon, associate, expert, category and manual order. For a new record the save button is on the last step; when editing it is always visible. If a field is wrong, the step that holds it opens (for a manual order the errors are listed at the top of the form).
- **Site texts:** every saved section or item is collapsed to its title. Clicking the title opens it.
- **Employee working hours:** every day is one row with its hours, and the "Izmeni" button opens the day.
- **Report details** are split into the tabs Prihod i naplata (revenue and payments), Termini i paketi (appointments and packages), Prodavnica (shop), Provizije (commissions) and Kuponi i vaučeri (coupons and vouchers), and **blog analytics** has a tab for each area. The report PDF still contains everything.

## Appointment and order details

The status, the buttons that change it and the amounts (due, collected, remaining) are always visible, at the top of the page on a phone. The rest is in the tabs **Pregled** (overview), **Uplate** (payments; **Uplate i vraćanje**, payments and returns, on an order) and **Istorija** (history). Assigning a therapist and rescheduling are on the overview tab. The payments tab is not shown when there is nothing to charge (e.g. a visit covered by a package). The same tab stays open after saving.

## Site content and settings

The admin panel (Content & Marketing > Site Settings, `/admin/sajt`) edits everything in one singleton `SiteSettings` document, with no code change or redeploy needed:

The page is split into the tabs **Zakazivanje** (booking), **Firma** (business), **Prodavnica i plaćanje** (shop and payment), **Radno vreme** (opening hours) and **Neradni dani** (closed days). The first three are one form and one button saves all three; opening hours and closed days are saved separately. The same tab stays open after saving, and if another form has unsaved changes the browser warns before they are lost.

- **Hero image** — the homepage's headline image. If it's never been set by hand, the code's default image is used instead.
- **Booking policy** — the gap between appointments, the slot grid step, the self-cancellation cutoff, the reschedule thresholds (see `02-services-booking-appointments.md`). Values are stored in the database and read through `runtime-settings.cache.js`.
- **Currency** — code, display symbol, and symbol position. Only controls how a price is *displayed* (e.g. "2500 RSD" vs "€2500") - it doesn't change the underlying data or convert between currencies.

Changes here take effect immediately, without a server restart - the app keeps the current values in memory (`runtime-settings.cache.js`) and refreshes them the moment a change is saved.

This is deliberately separate from `business.config.js`, which stays a static, code-defined place for the default values of the business's identity (name, address, contact...), which values from the admin panel override. Working hours are edited in the admin (`/admin/site-settings/radno-vreme`), and texts such as the "about us" page live in `SiteContent` (see below).

**Payment and reviews**: whether card is offered as a payment method, whether the review request is sent, and the Google link it leads to.

### Site texts

The texts on the public pages (Content & Marketing > Site Texts, `/admin/sajt/sadrzaj`) live in a second singleton document, `SiteContent`, and are edited in the regular web admin panel (the same data is still available through the API, `/api/v1/admin/site-content/*`). Each section has its own edit page:

- **About** (`/o-nama`), **Privacy Policy**, **Terms and Conditions** — an intro plus a list of sections; each section has a title, paragraphs, a list, closing paragraphs and optional sub-sections (one level). Paragraphs may contain HTML (e.g. a link).
- **FAQ** — questions and answers.
- **Partnership program** — intro, steps (the step number is assigned from the order) and highlights.
- **Home intro**, **Why us**, **Team page intro** — the texts and cards on the home page and the team page.
- **Home hero**, **Services / Packages / Blog page intro**, **Shop intro** (intro + trust cards + FAQ), **Contact page & location** (intro, address, Google Maps embed, Google sign-in notice) — stored in the database and exposed through the public API (`GET /api/v1/home`, `/contact-page`, `/list-intro/:page`, `/testimonials`, `/blog/archive/:type/:slug`), so the EJS site and Angular show the same thing.
- **Page SEO** (`/admin/sajt/sadrzaj/seo-stranica`) — SEO title and description for all 14 static/listing pages (home, services, packages, shop, blog, team, partners, contact, About, FAQ, privacy, terms, partnership, club). The backend is the single source of truth: the EJS site and the public API `GET /api/v1/page-seo/:page` (title, description, canonical, robots, OG/Twitter, JSON-LD; home also carries Organization JSON-LD) read the same data, and the Angular frontend only applies it.

A change is visible on the site immediately, and every save is written to the audit log (`SITE_CONTENT_*_UPDATED`). Requires the `manage_site_content` permission.

### SEO keywords

Services, packages, products and blog posts have a dedicated SEO page (`/…/:id/seo`) for keywords; business partners have an SEO title, description and keywords directly in their edit form.

## Oversight and reporting

Administrators have access to operational reporting and an accountability trail covering actions taken across the platform — covered in full in `10-logs-and-audit-trail.md`. Separately, administrators also see the business numbers — bookings, sales, commissions, coupons — covered in `13-business-reports.md`.

## Lists and tables: time split, page size and sorting

- **Appointments by time.** The customer (`/nalog/termini`) and the employee (`/moj-nalog/termini`) see appointments split into **Danas** (today), **Predstojeći** (upcoming) and **Prošli** (past). Today and upcoming share one list and one pager (soonest first), past has its own (latest first), so one day is never cut across two pages. In the admin (`/admin/termini`) the **Vreme** filter does the same (All / Today / Upcoming / Past); it combines with the "from/to date" filters (the tighter bound wins) and picks the natural order unless a column header was clicked. Day boundaries are Belgrade calendar days (`appointment-time-scope.util.js`).
- **Page size.** Every list has a "Po strani" (per page) choice: admin tables (`ADMIN_PAGE_SIZES`), public catalogues (`PUBLIC_PAGE_SIZES`), and the user, employee and partner portals 10 / 20 / 50 (`portal-list.util.js`). `?limit=` only accepts the offered values; anything else falls back to the default.
- **Sorting.** Admin tables: click a column header (`?sortBy=&sortDir=`, whitelisted columns only). Portals: a "Sortiranje" dropdown (`?sort=`): newest/oldest and highest/lowest amount for commissions, payouts and orders; appointments are ordered naturally by time (split above). An unknown value falls back to the default order. Commission tables now also have a **Datum** (date) column.
- **Logs.** Audit and user activity offer "newest/oldest first".

## Telegram notifications

A Telegram group gets a short message for: a new, changed, cancelled or reassigned appointment, a package purchase, a new or changed order, low or zero stock, a new contact message, a new testimonial, a new registration and server errors. No "new appointment" message is sent for a manually entered one. It is set up with `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` and the optional topics (`TELEGRAM_*_THREAD`) in `.env`; without them nothing is sent, and a failed send does not stop the action that triggered it.
