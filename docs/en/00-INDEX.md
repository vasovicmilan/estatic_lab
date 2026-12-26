# Estetik Lab — Documentation Index

This documentation is split into focused files, each covering one area of the business end to end: what it does, why it's designed that way, and how the pieces fit together. Read the index below to find the right file for what you need.

| File | Covers |
|---|---|
| `01-users-roles-permissions.md` | Account types, roles, permission model, promotion safeguards |
| `02-services-booking-appointments.md` | Service catalog, the booking flow, appointment lifecycle |
| `03-packages-and-purchases.md` | Multi-session package bundles, how they're sold, how sessions get consumed |
| `04-shop-products-orders.md` | Product catalog, cart, checkout, order lifecycle |
| `05-coupons-and-discounts.md` | Discount codes, how they apply, what they can restrict |
| `06-affiliate-partner-program.md` | The referral program end to end: capture, attribution, commission, payout |
| `07-employee-compensation.md` | Salary vs. commission employees, how commission is calculated, including package-consumed sessions |
| `08-payouts-and-balances.md` | How an earner's payable balance is calculated and how money actually moves |
| `09-admin-operations.md` | What administrators can see and do across the platform |
| `10-logs-and-audit-trail.md` | Operational visibility and accountability — who did what, and site health reporting |
| `11-external-integrations.md` | Two-way sync with Google Calendar (per-employee calendars) and the SrediMe booking marketplace |
| `12-testing.md` | The three test layers (unit, integration, E2E), what each covers, how to run them, and patterns/gotchas discovered while writing E2E tests |
| `13-business-reports.md` | Business reports (bookings, shop, packages, commissions, coupons) — live current period vs. saved history, automatic and manual generation, email and PDF |
| `14-data-integrity-and-deletion.md` | What happens when any record gets deleted — when it's blocked, when it's auto-cleaned from related records, and when it's deliberately left alone because the display layer already tolerates a deleted reference |
| `15-api-v1-reference.md` | The JSON API (`/api/v1`) — authentication (JWT), authorization, response shape, and the full route list per resource with the permission each one requires |
| `16-module-feature-flags.md` | The `ENABLED_MODULES` env var — how blog/shop/booking/club can be independently turned on/off per client, derived flags (coupons/partners/employees/vouchers/team), and what's not gated yet |
| `17-backups.md` | Daily local backup of the database and uploaded images/videos — what's covered, server setup (`mongodump`/cron), restore instructions, and what's still missing (offsite copies) |
| `18-marketing-seo-blog-newsletter.md` | Marketing: SEO (meta, structured data, sitemap, robots), AI optimization (`llms.txt`), blog and newsletter campaigns, automatic emails, limits |
| `19-video-tutorials.md` | Video tutorials on `/uputstva`: recording, subtitles, publishing, role-based access, `npm run tutorials:all` |
| `20-wheels-materials-employee-card-eur.md` | Multiple prize wheels and leads, downloadable materials, the public employee card (vCard, QR), prices in euros |
| `21-claude-assistant-access.md` | Claude as an assistant: API tokens, role, route allowlist, forced drafts, revocation, pause, audit, rollout |
| `22-attack-resilience.md` | Resilience against botnet attacks: sessions only when needed (flash, CSRF), limiter before the session, sitemap cache, request body limit, rate-limit rules, post-deploy check |
| `23-club-membership.md` | The `club` module: membership plans, cards, payments and visits, events and terms, trainer rights, public page |

Each file stands on its own — you don't need to read them in order, though `06` (affiliate program) draws on concepts from `03`, `05`, and `07`, `11` builds on the appointment lifecycle described in `02`, and `14` (deletion) is most useful once you already know the entities described in `02`, `03`, and `04`.