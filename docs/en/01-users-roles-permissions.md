# Users, Roles & Permissions

## Account types

Every person who interacts with the platform is a **User**. A User account is the base identity — authentication, contact details, preferences. On top of that base account, a person can additionally hold one specialized profile:

- **Employee** — someone who performs services and can be booked for appointments.
- **Partner** — someone who refers customers to the business via a personal referral link and earns commission on what those referrals purchase.

A single person can, in principle, be more than one of these at once (an employee who is also a partner, for example) — the system is built to support that without conflict.

## Roles

Every User has exactly one **Role**, and a Role is what actually determines what a person can see and do. The seed creates ten roles: four core ones, four auxiliary ones (below) and two club ones (`club member` and `club trainer`, see `23-club-membership.md`).

- **Admin** — full operational control of the platform.
- **Employee** — access to their own calendar, assigned appointments, and (if commission-based) their own earnings.
- **Partner** — access to their own referral tools and earnings.
- **User** — the default role for anyone who registers; can book appointments and manage their own orders.

The auxiliary roles (priority 30 and 20) only get admin panel access plus one area:

- **menadzer bloga** (blog manager) — blog, gallery, SEO, categories and tags.
- **menadzer usluga** (services manager) — services, packages, categories and tags.
- **menadzer prodavnice** (shop manager) — products and the shop. Orders are added to the role by hand when needed.
- **claude asistent** — the account API tokens attach to (see `21-claude-assistant-access.md`); its permissions are only an upper bound that each token narrows further.

Coupons, orders, users, marketing, legal pages, logs and reports stay with the admin. Re-running the seed resets these roles to their defined permissions.

## Permissions

A Role is defined by a list of specific **permissions** — discrete capabilities like managing the product catalog, managing coupons, viewing operational logs, or approving payouts. This is deliberately granular: it means the platform can support a future role like "shop manager" or "marketing coordinator" that has some but not all of Admin's capabilities, without needing new code — just a new Role with the right permission list.

## Promotion safeguards

When someone is promoted into an Employee or Partner profile, the system needs to decide whether their account's Role should change to match. Every role carries a **priority** ranking (Admin highest, then Employee, then Partner, then the default User role lowest). The rule: a promotion only changes someone's role if the new role ranks *higher* than what they already have.

This exists so that promoting, say, an Admin into also being a Partner (so they can test the referral program, or because they genuinely are a business partner too) never accidentally *downgrades* their access — they keep their Admin role, while still gaining a Partner profile underneath it with its own referral link and earnings tracking.
## Your own account and anonymized accounts

An administrator cannot change their own role, or deactivate, suspend, anonymize or delete their own account, in the panel or through the API; only another administrator can. A wrong click can therefore never leave the site without an admin.

An anonymized account (`deleted`) cannot be activated or verified again, because its personal data is gone for good.

## Web sessions: when they stop being valid

A web session (14 days) stores a snapshot of the role and permissions from login time. So that snapshot cannot outlive an account change, `sessionRevalidation` (`auth.middleware.js`) re-checks the account's status and `tokenValidAfter` at most once per 60 seconds per session (the same fields the Bearer-token path uses). The session is logged out if the account is suspended/inactive/deleted, or if `tokenValidAfter` is newer than the login. `tokenValidAfter` moves on suspend/deactivate, on a **change of the user's role** (the user must sign in again) and on **password reset**. If the check itself fails (database unavailable) the session is left alone.

**Editing the permissions of a role itself** logs nobody out, but takes effect without a new sign-in: the same check refreshes the role name and permission list from the database. In a web session that happens within 60 seconds, on the API (JWT) on the very next request. If the user's role no longer exists (it was deleted), the user is left with no permissions. The `isEmployee` and `isPartner` flags are still computed at sign-in.

## Permanent deletion

On top of the area permission, **only the `admin` role may permanently delete in the admin area (web `/admin` and `/api/v1/admin`)** (`requireAdminForDelete`). Manager roles (blog, services, shop) and other custom roles can deactivate or archive. An attempt is written to the audit log as `PERMISSION_DENIED`; delete buttons are not shown to them.

On login (password and Google) the session gets a fresh id (`session.regenerate`), and the `redirect` parameter only accepts a same-site path (`/...`). Google sign-in rejects suspended and unconfirmed accounts, and links to an existing local account by email only when Google returns `verified_email: true`.
