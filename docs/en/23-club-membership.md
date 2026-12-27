# 23. Club and Membership (the `club` module)

The public name is **Klub Zdrav Doručak** ("Healthy Breakfast Club", `src/config/club.config.js`); in code and `.env` the module is `club`. Turn it on with `ENABLED_MODULES=blog,shop,booking,club`, then run `node src/database/seeds/run-roles-seed.js`. While it is off, every club page returns 404 and no menu shows it.

## Basic decisions

- **No health data or measurement results are stored.** A measurement is an ordinary service; the club only remembers who paid, who came and who signed up.
- **A visit is taken off when attendance is recorded**, not at sign-up.
- **No partner commission on membership payments.**
- **Personal data is not copied onto the card** - name, e-mail and phone are read from the account. A sign-up for a term is the exception, because a guest has no account.
- **A guest without an account** can join public events (name, e-mail, phone and consent).

## Roles and permissions

| Role | Priority | Club permissions |
|---|---|---|
| `club member` | 42 | `access_club` |
| `club trainer` | 45 | `access_club`, `manage_club_schedule` |
| `employee` | 50 | `access_club`, `manage_club_schedule` |
| `admin` | 100 | everything, including `manage_club` |

Issuing a card raises the role to `club member` only when the current one is lower; accounts with admin panel access keep their role. A role change requires signing in again. The trainer role is assigned by an administrator.

## Plans, cards, payments and visits

- **Plan**: name, price, number of visits, validity in days (empty = no expiry), a description members see. A plan with payments cannot be deleted, only switched off.
- **Card**: one per user, active or paused. **Who brought the member** is required when the card is created.
- **Payment**: a copy of the plan name and visit count at the time of payment. Amount and method can be corrected; a payment with no visit used can be cancelled.
- **Visit**: taken from the payment that expires first. A second entry within one minute is refused. A voided visit goes back to the card.

## Events, terms and sign-ups

- An **event** is `redovni` (regular, uses a visit from the card) or `poseban` (special, own price or free); visibility is public or members only.
- A **term** has a date, a capacity and **hosts** (accounts with `manage_club_schedule`). It can repeat for up to 26 weeks. The public page shows only the hosts' names.
- A **sign-up** holds a place. A confirmation with a cancellation link is sent, a reminder a day ahead, and a notice if the term moves or is cancelled.
- A term with sign-ups cannot be deleted: cancel it first. A term with recorded attendance stays in history.

## Who does what

| Action | Member | Trainer / employee (`/nalog/klub/...`) | Admin (`/admin/klub`) |
|---|---|---|---|
| Sees own card, payments and visits | yes | yes | yes |
| Signs up and cancels a sign-up | yes | yes | yes |
| New card (also for a guest) | - | yes | yes |
| New membership payment | - | own members only, at plan price | yes, also with another amount |
| Correct or cancel a payment | - | - | yes |
| Add terms | - | only with themselves as host, for an active event | yes |
| Record attendance on a term | - | own terms only | yes |
| Cancel or move a term | - | - | yes |
| Delete a term | - | own empty term with no other host | yes |

**"My members"** are those the trainer brought in or opened a card for. As the person who brought a member, a trainer picks themselves, someone on the team, a partner or one of their own members. On a term a trainer can add only their own members; the administrator adds the others. Charges for special events are noted by the administrator.

## Public page and marketing

- `/klub-zdrav-dorucak` (`/klub` redirects), event pages at `/klub-zdrav-dorucak/dogadjaji/:slug`.
- Texts, steps and questions: **Site texts → Club page**; search title and description: **Page SEO**.
- The bottom of the page lists up to 6 newest posts from the blog categories named in the same form.
- The page and active events are in `sitemap.xml`, the page also in `llms.txt`; FAQ and breadcrumb structured data are included.
- The contact form has a club topic (interest and preferred time), the newsletter has a "club" interest, and each prize wheel picks which options it offers.
- Categories and tags have a separate `club` domain.

## Reports, audit and deletion

- Admin analytics has a club section (payments, visits, new cards, sign-ups). The daily and periodic business report e-mails do not cover the club.
- Every change from the panel or by a trainer goes into the audit log (`CLUB_*`).
- An account with a card cannot be permanently deleted. **Anonymization** cancels upcoming sign-ups, removes name, e-mail and phone from all sign-ups and pauses the card; payments and visits stay. See `14-data-integrity-and-deletion.md`.

## Not there yet

- A JSON API (`/api/v1`) for the club: only the public page texts can be updated (`PUT /api/v1/admin/site-content/klub`).
- Exporting the sign-up list.

## Where it lives in the code

`services/club.service.js` (plans, cards, payments, visits), `services/club-event.service.js` (events, terms, sign-ups), `services/club-privacy.service.js` (anonymization), `repositories/club*.js`, `controllers/web/{admin/club,public,user}`, `jobs/club-reminder-jobs.js`.

## Trainer analytics

`/nalog/klub/analitika` (permission `manage_club_schedule`): the members the trainer brought in or opened a card for, visits and new cards per month, memberships due for renewal (2 visits or fewer, or ending within 7 days) and fill and attendance rates of the terms they host. Payment amounts are not shown.
