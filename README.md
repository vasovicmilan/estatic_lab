# Estetik Lab

Wellness studio booking and e-commerce platform: appointments, multi-session packages, shop orders, a club with membership cards and events, a full partner/affiliate referral program, and two-way calendar sync with Google Calendar and the SrediMe booking marketplace, built on Node.js/Express, MongoDB, and EJS.

**Live site:** [beautymedica.rs](https://beautymedica.rs)

## Documentation

Full business-logic documentation is available in two languages. Each set covers the same ground, in the same order, so you can cross-reference between them by file name.

- 🇬🇧 **English**: [`docs/en/00-INDEX.md`](docs/en/00-INDEX.md)
- 🇷🇸 **Srpski**: [`docs/sr/00-INDEX.md`](docs/sr/00-INDEX.md)

Each set covers:

| # | Topic |
|---|---|
| 01 | Users, Roles & Permissions |
| 02 | Services, Booking & Appointments |
| 03 | Packages & Package Purchases |
| 04 | Shop, Products & Orders |
| 05 | Coupons & Discounts |
| 06 | The Affiliate / Partner Program |
| 07 | Employee Compensation |
| 08 | Payouts & Balances |
| 09 | Admin Operations |
| 10 | Logs & Audit Trail |
| 11 | External Integrations, Google Calendar & SrediMe |
| 12 | Testing |
| 13 | Business Reports |
| 14 | Data Integrity & Deletion Logic |
| 15 | API v1 Reference |
| 16 | Module Feature Flags |
| 17 | Backups |
| 18 | Marketing: SEO, Blog, AI Optimization & Email Campaigns |
| 19 | Video Tutorials (`/uputstva`) |
| 20 | Prize Wheels, Downloadable Materials, Employee Card & EUR Prices |
| 21 | Claude Assistant Access (API tokens) |
| 22 | Resilience Against Attacks & Rate Limiting |
| 23 | Club & Membership (`club` module) |

For a higher-level walkthrough of *why* each part of the system is built the way it is (business challenge, approach, solution, across every domain), see [`BUSINESS-LOGIC.md`](BUSINESS-LOGIC.md) (English) or [`POSLOVNA-LOGIKA.md`](POSLOVNA-LOGIKA.md) (Serbian).

## Admin-configurable settings

Hero image, booking policy (appointment buffer, cancellation/reschedule windows), and currency are all editable from the admin panel (`/admin/sajt`), no code change or redeploy needed, and changes take effect immediately. Everything else about the catalog (services, packages, products, staff) is entered through the admin panel as well. See [`docs/en/09-admin-operations.md`](docs/en/09-admin-operations.md) and [`DEPLOYMENT.md`](DEPLOYMENT.md).

## Stack

Node.js · Express 5 · MongoDB / Mongoose 9 · EJS · Bootstrap 5

CSS and icons are not served straight from `node_modules` - `npm run build:css` (Sass + esbuild) produces a customized, minified Bootstrap build, and `npm run build:icons` (Python `fonttools`) trims the Bootstrap Icons font down to only the icons actually used. See [`DEPLOYMENT.md`](DEPLOYMENT.md) for details and the exact order.

## Testing

Three layers: unit (mocked dependencies), integration (real HTTP requests against an in-memory MongoDB), and E2E (Playwright, real browser against a real running server). The current test counts are kept in one place: [`docs/en/12-testing.md`](docs/en/12-testing.md) / [`docs/sr/12-testiranje.md`](docs/sr/12-testiranje.md). The video tutorials are a separate Playwright suite (see `docs/en/19-video-tutorials.md`).

```bash
npm test              # unit + integration
npx playwright test   # E2E
```

## Deployment

Cloudflare + nginx + PM2 (**one instance, fork mode**) + MongoDB (replica set, required for transactions), one deployment per client (hosted white-label, not multi-tenant).

For onboarding a **new client** (environment setup, the one mandatory seed step, first-admin bootstrap, and what's admin-panel-configurable vs. what still needs a manual code change per client), see [`DEPLOYMENT.md`](DEPLOYMENT.md) and [`.env.example`](.env.example).