# 22. Resilience Against Botnet Attacks and Unnecessary Sessions

Written after the incident of 2026-11-25 (the site was unavailable for about 5 h). Cloudflare stopped 96.5% of the attack, but the rest went straight to the application, which created a MongoDB session for every request. This lists what changed in the code and how to check it.

## What changed

| Change | Where | Effect |
|---|---|---|
| Reading with `req.flash(type)` does not write to the session | `middlewares/flash.middleware.js` | reading messages no longer creates a session |
| The CSRF token is created only when it is printed | `config/csrf.config.js` (`lazyToken`) | an anonymous visit without a form writes no session |
| The meta tag, the footer newsletter form and the testimonial form (home, services, packages, articles) use `csrfTokenSoft` | `views/includes/head.ejs`, `footer.ejs`, `includes/components/testimonial-form.ejs` | empty for an anonymous visitor; a real token only for signed-in users or when the session already has one |
| `GET /csrf-token` | `config/csrf.config.js`, `routes/web/web.routes.js` | JavaScript fetches the token only when submitting a form or an AJAX request (`public/js/main.js`) |
| The global rate limiter comes right after static files | `app.js` | a request that will be refused costs no session, database or log line |
| The 429 response is plain text and the log gets one summary line per minute | `middlewares/rate-limiter.middleware.js` (`globalLimitExceeded`) | no error page rendering and no log line per request |
| `sitemap.xml` and `llms.txt` are cached for 10 minutes | `controllers/web/seo.controller.js` | one database query per 10 minutes instead of about ten per request |
| Request body limit 100 KB, 5 MB only for `/admin` and `/api` | `app.js` | public routes cannot take megabytes per request; an oversized body gets 413 |

## Limiters: what is counted

Real static files never reach the limiter, because `express.static` is mounted before it and answers by itself. So the limiter has **no exemptions by extension or prefix**: such exemptions would let every non-existent "file" (e.g. `/blog/x.txt`), everything under `/api/` outside `/api/v1`, and `/api/v1/...x.json` reach routes, session and database with no limit at all.

| Request | Limit (per minute, per IP address) |
|---|---|
| A real static file | not counted |
| `GET`/`HEAD` of a video or poster under `/uputstva` (exactly those two URL shapes) | `RATE_LIMIT_MEDIA_MAX`, 600, separate counter |
| `/api/v1/...` | `apiLimiter`, `RATE_LIMIT_API_MAX`, 120 |
| Everything else, including non-existent paths and the rest of `/api/` | `globalLimiter`, `RATE_LIMIT_GLOBAL_MAX`, 100 |
| Submitting an order (`POST /korpa/naplata`, `POST /api/v1/orders/checkout`) | `checkoutLimiter`, `RATE_LIMIT_CHECKOUT_MAX`, 5; every order reserves stock. The honeypot field is checked too |
| `/admin` | `adminLimiter` on top of the general one, `RATE_LIMIT_ADMIN_MAX`, 300 |

Consequence: a missing image (404) also uses the visitor's quota, so broken image links should be fixed.

Pages that really show a form (sign-in, registration, contact, booking, cart, admin) still print the token in the form itself, so they still create a session. That is intended: the form is the purpose of the visit, and the limiter protects them before the session.

## How to check after a deploy

1. Number of sessions before and after: `db.sessions.countDocuments()`. Open the site from a private window several times; the number must not grow.
2. In the browser: private window, home page, newsletter sign-up from the footer must work (JavaScript fetches the token on submit).
3. Coupon on booking/cart: applying and removing must work (they use the same token).
4. `curl -I https://<domain>/sitemap.xml` must return `Cache-Control: public, max-age=600`.

## Not in the code, stays on the server

- Finding the cause of the memory exhaustion: run the application with `--max-old-space-size=1024 --heapsnapshot-near-heap-limit=1` (pm2: `--node-args`), then after the next crash analyse the snapshot in Chrome DevTools (Memory).
- `pm2 start ... --max-memory-restart 1G`, so the process restarts before it chokes.
- An external monitor on `/health`. If a Cloudflare rule challenges visitors from outside the region, it needs an exception for `/health` (and must include `and not cf.client.bot`, see `DEPLOYMENT.md`).
- The rate limiter lives in process memory: every restart clears it, and in cluster mode every process would have its own counter. That is why the application runs as **a single instance in fork mode** (see `DEPLOYMENT.md`).


## CSP without `unsafe-inline` in `script-src` and `style-src`

Inline scripts, inline event handlers (`onclick`, `onchange`, `onsubmit`, `onload`) and inline styles were removed from all templates (except e-mails, where mail clients require them). So `script-src` and `style-src` in `config/helmet.config.js` no longer contain `'unsafe-inline'`: even if some input injected `<script>`, `onerror=` or `style=`, the browser would not run it.

| Before | Now |
|---|---|
| `onchange="this.form.submit()"` | `data-auto-submit` attribute (handled by `main.js`) |
| `onsubmit="return confirm(...)"` | `data-confirm="..."` (shared modal, `main.js`) |
| `onclick` for copying a token | `data-copy-target`, `data-select-on-click` |
| inline script for scroll reveal, currency symbol, font `onload` | `public/js/head-init.js` (`data-currency` on `<html>`, `data-async-style` on `<link>`) |
| data for manual booking and manual order in an inline script | `<script type="application/json">` block (not executed) |
| `style="..."` | classes from `public/css/utilities.css` (e.g. `mxw-240`, Bootstrap `border-0`), conditional hiding with `d-none`, bar width through `data-width` |
| `style="..."` in HTML built by presenters and scripts | the same classes; a colour from data (variation dot) is set through `element.style.background`, which CSP allows |
| `<style>` injected by a script as fallback CSS for form steps | removed; the rules are in `public/css/styles.css` and go into `app.min.css` (`npm run build:css`) |

The rule is guarded by `test/unit/views/no-inline-code.test.js` (fails if an inline script, `on*` attribute, `<style>` or `style=` returns, in templates, presenters and `public/js`), and the CSP settings by `test/unit/config/helmet-csp.test.js`.

If production shows a leftover inline script (the browser console says it was blocked), `CSP_ALLOW_INLINE_SCRIPTS=true` in `.env` and a restart temporarily restore the old behaviour without a new deploy.

The same switch exists for styles: `CSP_ALLOW_INLINE_STYLES=true`. Styles that libraries (Bootstrap, the image viewer) set from JavaScript through `element.style` are not blocked by CSP. Bootstrap and fonts come from `style-src` sources (`'self'`, `cdn.jsdelivr.net`, `fonts.googleapis.com`). E-mails and campaign content keep inline styles because mail clients require them.

## Password rules

When a password is created or changed (registration, reset, account claim, change in settings, first password through the API):

| Rule | Value |
|---|---|
| Minimum length | 10 characters |
| Content | at least one lowercase letter, one uppercase letter and one digit (č, ć, š, đ, ž and Cyrillic count) |
| Maximum length | 72 bytes (bcrypt cuts off the rest, so longer passwords are refused) |

The error message names **every** rule the password breaks, and the form always shows the list of conditions, ticked off while the user types (`data-password-rules`, `public/js/main.js`).

- The only place for the rules is `src/utils/password-policy.util.js` (`PASSWORD_MIN_LENGTH`, `getPasswordProblem`), used by the validators (`auth.validator.js`), the service (`user.service.js`) and templates (`passwordPolicy` in `config/view-engine.config.js`).
- **Sign-in does not check the rules**: accounts with older, weaker passwords can still sign in. The rules apply when a new password is set.
- The JSON API (`/api/v1/auth/register`, `reset-password`, `/me/password`, `/me/set-password`) uses the same validator.
- Tests: `test/unit/utils/password-policy.util.test.js` and `test/unit/validators/password-policy.validator.test.js`.
- A special character is not required (it adds less than length and is harder to type on a phone).

## Two-step verification for administrators (TOTP)

Every account with `access_admin_panel` enters a six-digit authenticator code after the password (or Google sign-in). The rule follows the **role at sign-in time**, not how the account became an admin.

| Situation | What happens |
|---|---|
| Admin without it enabled | After the password gets a QR code page, scans it and enters the first code. Only then are they signed in and see the recovery codes (once). |
| Admin with it enabled | Enters the app code after the password or Google sign-in. Until then the session is not signed in. |
| Account promoted to admin while signed in (or a session older than 2FA) | The first request to `/admin` sends it to the same step (`adminMiddleware`), then back to the requested page. |
| Ordinary user, employee, partner | No change. |

- **Google sign-in does not count as a second factor**, so an admin still enters the code.
- **Storage:** the secret is encrypted (AES, same key as other sensitive fields); the 8 single-use recovery codes are stored only as SHA-256 hashes. A TOTP code works once, with a tolerance of ±1 step (30 s).
- **Guessing:** 5 wrong codes void the challenge, 5 wrong per account lock verification for 15 minutes (kept in `user.twoFactor`), plus an IP limit (`twoFactorLimiter`, 10 attempts per 15 min).
- **Lost phone:** use a recovery code (new ones at `/nalog/2fa`). Without them another admin clicks "Reset two-step verification" in the user details (not on themselves). A sole admin runs `npm run admin:reset-2fa -- email@example.com` on the server.
- **API:** see `15-api-v1-reference.md`.
- **Switching off:** `ADMIN_2FA_REQUIRED=false` (development and tests only). On by default.
- **Audit:** `TWO_FACTOR_ENABLED`, `TWO_FACTOR_CODES_REGENERATED`, `TWO_FACTOR_RESET`; failed codes are logged as `LOGIN_FAILED`.
- Code: `services/two-factor.service.js`, `utils/totp.util.js` (RFC 6238, checked against the RFC test vectors), `controllers/web/auth/two-factor.controller.js`, `views/auth/two-factor*.ejs`.
- JWT tokens issued before 2FA last at most a day, so wait that out or raise `tokenValidAfter` for all admins.

## SrediMe ICS address (SSRF protection)

An admin enters the ICS address and the server fetches it every 15 minutes. Without checks it could point to the local network or the server metadata address, so there are three layers (`utils/ics-url.util.js`):

1. **Shape and domain** (on save and on every fetch): `https` only, no user name, no IP address, no special port, and the domain must be in `SREDIME_ICS_ALLOWED_HOSTS` (default `sredime.rs,sredime.com`; subdomains count, look-alikes such as `evilsredime.rs` do not).
2. **Resolved address:** if any resolved address is loopback, private, link-local (`169.254.x.x`), CGNAT, multicast or an IPv6 equivalent, the request is not sent.
3. **Redirects** are not followed automatically: each hop (at most 3) passes checks 1 and 2. The response is limited to 5 MB and 15 s.

An address already saved on another domain stops syncing (logged; appointments stay) until the domain is added or the address changed. The remaining small risk is DNS rebinding between the check and the request.
