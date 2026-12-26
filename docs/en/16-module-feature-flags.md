# Module Feature Flags (blog/shop/booking/club)

White-label clients don't always buy the whole system - some want only booking, some only the shop, some only the blog, or any combination. `ENABLED_MODULES` (in `.env`, see `.env.example`) decides which parts of the platform exist for a given deployment.

## Why an env var, not the admin panel

Deliberately a **deploy-time** decision (in `.env`), not something an admin edits live in the panel (unlike currency/booking policy/commission, which are DB-backed in `runtime-settings.cache.js`). Which modules exist is decided when a client's server is set up (see `DEPLOYMENT.md` - one `pm2` process per client), not something that changes day to day - turning booking off isn't a "preference", it changes what data and permissions even make sense.

## Base modules, plus derived ones

```
ENABLED_MODULES=blog,shop,booking   # any combination, including just one
```

Every combination is valid, including a single module. A fourth module, `club`, is off until named (see the end of this document); the three above are the default. An unrecognized value in the list crashes the server immediately at startup, with a clear error (`src/config/features.config.js`) - better to refuse to start than run quietly wrong.

Five **derived** flags aren't set directly, they're computed from the base modules:

| Flag | On when | Why |
|---|---|---|
| `coupons` | `shop` OR `booking` | A coupon is meaningless without at least one channel to apply it to; it exists as soon as either does |
| `partners` (the affiliate/referral program, `/moj-partner-nalog`) | `shop` OR `booking` | A partner earns commission on orders and/or appointments - needs at least one to mean anything |
| `employees` (`/moj-nalog`) | `booking` | An employee fulfils appointments - there's no concept of staff without booking |
| `vouchers` (gift vouchers) | `booking` | A voucher is spent on appointments and packages; shop coupons work without it |
| `team` (`/nas-tim`, experts) | `booking` | "Our team" presents the people who perform the services; a shop or blog alone has no use for it |

Packages (`/paketi`) relate exclusively to services (confirmed), so they're part of the `booking` module, no flag of their own.

**Important**: `/saradnici` (business-partner.controller.js - the "our collaborators/sponsors" marketing page) is **not** gated by any flag - it's general marketing content, a completely separate concept from the affiliate program above despite the similar name.

## How it's applied

Two forms, depending on whether a file serves one module or several:

- **Mount-level gating** - when the WHOLE file is single-purpose (e.g. `booking.routes.js`), `requireModule("booking")` goes right on `router.use("/booking", requireModule("booking"), bookingRoutes)` in `index.routes.js`. Simplest, most readable.
- **Per-route gating** - when a file mixes resources from more than one module in the same router (e.g. `admin-catalog.routes.js` serves both services/packages AND products), `requireModule(...)` goes on EACH route individually, the exact same way `requirePermission(...)` already goes per-route in those same files - no need to split the file, just add one more middleware next to the existing one on the same line.

**`src/middlewares/feature.middleware.js`** - `requireModule("shop")`; if the module is off, returns a plain **404** (not 403 - to a visitor, a disabled module simply doesn't exist on this deployment, same as a route that was never there).

**`src/config/locals.config.js`** - `res.locals.features` available in every EJS template globally (`<% if (features.shop) { %>...<% } %>`), for hiding nav/sections.

## What IS gated today

**Navigation and content** (`src/views/includes/navigation.ejs`, `home.ejs`):
- Public nav - links to Services/Packages (booking), Shop (shop), Blog (blog), Partner program (partners) and "Our team" (team) are hidden
- "Book an appointment" button → booking; cart icon → shop
- Account dropdown (desktop and mobile) - "My appointments" → booking; "My orders"/"My addresses"/"Cart" → shop
- Admin sidebar - data-driven (`adminNavGroups`), each item has an optional `feature` property; an item without one is always visible (general content - roles, categories/tags, users, newsletter, etc.). An empty group (e.g. "Booking" when booking is off) doesn't render at all. "Payouts" is visible as soon as either employees or partners exist, since it covers commission for both
- Homepage (`index.service.js`'s `getLandingPageData()`) - a disabled module's data **isn't even queried** (not just hidden after fetching); `home.ejs` already checks `data.X.length > 0` per section, so an empty result automatically removes that section with zero template changes
- Footer (`footer.ejs`) - same module-specific links hidden as the header nav
- Sitemap (`sitemap.service.js`) - both the static landing-page entries (`/usluge`, `/prodavnica`, `/blog`) and the per-record entries (individual services/products/posts, plus their categories/tags) are skipped for a disabled module - this also covers a client who used to have a module enabled: leftover DB records from before don't leave dead, 404-ing sitemap entries behind
- `llms.txt` (`llms-txt.service.js`) - same idea as the sitemap; the whole "Prodavnica" section (not just its items) is skipped when `shop` is off, rather than left as an empty heading with a dead link

Web side (`web.routes.js`), mount-level - each router is single-purpose:
- `/blog` → `blog`
- `/usluge`, `/paketi`, `/zakazivanje`, `/moj-nalog` → `booking` (`/moj-nalog` additionally via `employees`)
- `/prodavnica`, `/korpa` → `shop`
- `/kupon/*` → `coupons`
- `/moj-partner-nalog`, `/partnerski-program` → `partners`
- `/nas-tim` → `team`
- `/klub-zdrav-dorucak` (and the redirect from `/klub`) → `club`

API v1 (`index.routes.js`), mount-level where the file is already single-purpose:
- `/api/v1/booking` → `booking`
- `/api/v1/employee` → `employees`
- `/api/v1/partner` → `partners`
- `/api/v1/admin/appointments` → `booking`
- `/api/v1/admin/package-purchases` → `booking`
- `/api/v1/admin/orders`, `/api/v1/cart` → `shop`

API v1, **per-route** inside files that mix modules:
- `catalog.routes.js` (public) - `/services`, `/packages` → `booking`; `/products` → `shop`; `/blog/posts` → `blog`; `/team`, `/team/intro`, `/team/:slug` → `team`; `/business-partners` NOT gated (business partners are deliberately independent)
- `admin-catalog.routes.js` - services/packages → `booking`, products → `shop`
- `admin-marketing.routes.js` - posts → `blog`, coupons → `coupons`; newsletter/testimonials/business-partners/contacts/campaigns NOT gated (general marketing content, not tied to any one module)
- `admin-taxonomy.routes.js` - resources → `booking`; roles/categories/tags NOT gated (roles always exist, categories/tags are polymorphic across domains)
- `admin-people.routes.js` - employees → `employees`, partners → `partners`; experts → `team`; users NOT gated
- `admin-uploads.routes.js` - gated by the `:type` in the URL: `services`/`packages` → `booking`, `products` → `shop`, `posts` → `blog`, `partners` → `partners`; other types NOT gated

## What is not gated, and the SEO/robots check

**Admin panel nav** - already gated, see above.

**Structured data / SEO metadata** - reviewed and aligned with the modules. The business data injected on every page (`organization.builder.js`) picks its type from the enabled modules (`HealthAndBeautyBusiness` with booking, `Store` with the shop only, otherwise `Organization`) and does not publish opening hours without booking. The blocks with prices (`Offer`, `Product`) only arise on service, package and product pages, and those return 404 for a disabled module, so they do not exist. Details are in `18-marketing-seo-blog-newsletter.md`.

**robots.txt** - module-aware (`buildRobotsTxt` in `seo.controller.js`, covered by `test/unit/controllers/robots.test.js`): the `Disallow: /zakazivanje` rule exists only when booking is enabled, since on an instance without it that path does not exist and there is nothing to disallow. The other rules (`/admin`, `/nalog`, `/moj-nalog`, `/newsletter/odjava`) always apply.

**What would still be worth doing (not missing work, a check):** occasionally check key pages with an external structured-data tool after bigger changes.

## New client instance (e.g. shop + blog only): `WHITE_LABEL=true`

For a new client set alongside `ENABLED_MODULES` (e.g. `shop,blog`): `WHITE_LABEL=true`, `SITE_NAME`, `BASE_URL`, `SUPPORT_EMAIL`.

- **Business identity** (`business.config.js`) falls back to neutral empty values instead of Estetik Lab's tax id, address, phone, geo, socials; admin fills them in *Site settings → Business*. Empty fields are omitted from JSON-LD/footer/contact.
- **Initial content** (`config/site-content-seed.js`): on the FIRST creation of the `SiteContent` singleton, neutral content is written instead of Estetik Lab copy (hero CTAs pointing at enabled modules, empty "why us"/"about", shop-only FAQ, SEO titles with the site name, privacy policy/terms with sections only for enabled modules). Existing databases are untouched. Legal texts are a starting point – have them reviewed.
- Cron jobs, API list-intro/page-seo/partnership endpoints, the home hero links, admin content cards, site-settings groups, the admin dashboard, account tabs, and the Angular header/footer/home/admin menu + `moduleGuard` all follow the enabled modules. `/business-info` exposes `moduli` and `slogan`.
- Estetik Lab itself (no `WHITE_LABEL`) is unchanged.


## The `club` module (membership)

The fourth module, **off until it is named**: `ENABLED_MODULES=blog,shop,booking,club`. After turning it on run `node src/database/seeds/run-roles-seed.js` (adds the "club member" and "club trainer" roles and three permissions), then sign in again.

It gates `/klub-zdrav-dorucak` (`/klub` redirects to it), `/admin/klub`, `/nalog/klub`, the club page texts and SEO entry, the `club` domain in categories and tags, the club options in the contact form, newsletter and prize wheel, sitemap entries and the reminder job. Details are in `23-club-membership.md`.
