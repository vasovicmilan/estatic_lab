# Services, Booking & Appointments

## The service catalog

A **Service** is a treatment the business offers (a type of massage, a facial, an equipment-based treatment, etc.). Each Service can have multiple **variants** — different durations, different session counts, different prices for what is fundamentally the same treatment. A customer booking a service always picks a specific variant, not just the service itself.

## The booking flow

Booking is a guided, three-step process:

1. **Choose a variant** of the service the customer wants.
2. **Choose a time slot** — either with a specific staff member, or without choosing one (see below how such an appointment is assigned).
3. **Confirm contact details**, and optionally apply a discount code at this point.

Slot availability is calculated from each staff member's working hours, minus whatever appointments they already have booked, with a 30-minute buffer built in on both sides of each existing appointment so back-to-back bookings don't run into each other without any breathing room for cleanup or prep. This same calculation also accounts for any bookings that came in through SrediMe, an external booking marketplace the business also lists on — see `11-external-integrations.md` for how that sync works.

> The numbers quoted throughout this document (30-minute buffer, 24-hour cancellation cutoff, etc.) are **defaults** - an admin can change any of them at any time through `/admin/sajt` (Booking Policy), no code change or server restart needed. See `09-admin-operations.md`.

### Booking policy - what the admin configures

Every value below is edited in `/admin/sajt` (**Zakazivanje** tab), takes effect immediately (no restart), and has a default used until changed:

| Setting | Default | What it does |
|---|---|---|
| Buffer between appointments (`bufferMinutes`) | 30 min | Time reserved before and after each appointment for preparation/cleaning |
| Slot step (`slotGridMinutes`) | 30 min | The spacing at which slots are offered: 15, 30, 45 min or 1 hour (09:00, 10:00...). Allowed range 5-240; 0 is rejected because it would hang slot generation |
| Minimum notice for a new booking (`bookingMinLeadMinutes`) | 60 min | A slot starting sooner than "now + notice" is neither offered nor accepted by the server. At 11:51 with 60 min notice the first offered slot is 13:00 (12:51 rounded up to the grid). Admin/staff creating a booking manually are exempt |
| Self-service cancellation cutoff (`userCancellationCutoffHours`) | 24 h | How far ahead a customer may cancel on their own |
| Reschedule cutoff / same-day floor (`rescheduleCutoffHours`, `rescheduleSameDayFloorHours`) | 24 h / 4 h | See "Modifying an existing appointment" |
| Minimum notice for a new time (`rescheduleMinLeadMinutes`) | 30 min | Same idea as the notice above, but for **rescheduling** an existing appointment |

The notice is an instant comparison, so it does not depend on the time zone or on daylight-saving changes. The same check runs in two places - when the slot list is built and when the booking is written - so a stale open page or a hand-made request cannot book a slot that is too soon.

When a customer doesn't request a specific staff member, the system checks who is genuinely free for that service at the moment of booking and assigns the appointment only if that is exactly one person — checked at the exact instant the appointment is created, so two customers booking the same slot at the same time can't both succeed and end up double-booked. If more than one staff member is genuinely free, the appointment is deliberately left unassigned rather than picked arbitrarily, so an administrator makes that call instead.

An unassigned appointment still **holds a seat**: a new booking (and moving or reopening an existing one) is accepted only if enough therapists remain for every appointment waiting to be assigned. Who performs which service, who is on shift and who is already busy are all taken into account, so three customers can't book the same time with two therapists. A full time is no longer offered in the calendar. An administrator assigning a therapist is not restricted by this rule.

## What a booking costs

A booked appointment is priced one of two ways, and only ever one of them for any single appointment:

- **Paid normally** — the variant's listed price, minus a discount code if one was applied.
- **Covered by an existing package** — if the customer has previously purchased a multi-session package that includes this service, they can use one of their remaining sessions instead of paying again. In this case, there's no new charge for the appointment itself — the cost was already covered when the package was purchased.

These two paths are mutually exclusive by design: an appointment paid for with a package can't *also* carry its own separate discount code, since there's no new payment for a coupon to discount in the first place.

On the contact-details step, the "Appointment summary" shows the price, the coupon discount and the **total** as soon as a coupon is applied or removed (the same as "Your order" in the shop). The server always computes the final price itself (`finalPrice`), so the display is a preview only. An appointment is shown in the admin and in the customer's account as the **service name** on one line and the **variant** on another.

A phone needs at least 6 digits (30 characters at most), in any usual notation. The same check (`isPhoneNumber`) covers public and manual booking, shop checkout, the manual order and editing the order contact, on the site and through the API. Text without digits cannot be stored as a number, which would leave the salon with no way to call the customer. The same applies to registration, the profile and the contact form, where the phone is optional and may stay empty (`optionalPhoneField`), and to a guest signing up for a club event, where it is required. The prize wheel and adding a club member have their own, stricter check of at least 8 digits.

## The lifecycle of an appointment

An appointment moves through a defined set of stages:

- **Pending** — booked, awaiting confirmation.
- **Confirmed** — accepted by staff or admin.
- **Completed** — the appointment took place. This is also the moment any commission tied to the appointment becomes payable (see `07-employee-compensation.md` and `06-affiliate-partner-program.md`).
- **Rejected** — declined before it happened.
- **Cancelled** — called off. A customer cancelling their own appointment is held to a 24-hour-in-advance cutoff, protecting staff against last-minute cancellations; staff and admin can cancel an appointment on the customer's behalf at any notice.
- **No-show** — the appointment was confirmed, but the customer never arrived.

**Reopening** a cancelled, rejected or no-show appointment puts it back to "Pending", but only if the therapist and resources are still free at that time - checked before anything is changed (including the package session). Otherwise the reopen is refused with a message instead of creating a double booking.

**Simultaneous bookings**: booking, rescheduling, reassigning to another therapist and reopening complete the overlap check inside a transaction, after first writing a "lock" for the employee and resources (`SchedulingLock`). Without it, two requests with different but overlapping start times (say 10:00 and 10:30) would both pass the check against their own snapshot of the data and both write an appointment; the unique index only catches an identical start. With the lock, the second request gets a write conflict, retries, sees the first appointment and gets the "slot was just taken" message.

Who is allowed to move an appointment from one stage to another depends on their role — a customer can cancel their own upcoming appointment, but only staff or admin can mark something completed or a no-show.

An appointment with an assigned staff member who has calendar sync configured is also pushed to that staff member's Google Calendar, and kept in step as its status changes — see `11-external-integrations.md` for exactly what triggers a create, an update, or a removal.

## Modifying an existing appointment

Two different things can change about an appointment after it's booked, and they're deliberately separate actions:

- **Reassigning** — changing *who* performs the appointment, without touching the time. Available to an administrator, from the appointment's detail page, to any staff member who is qualified for the service, working at that exact time, and not already booked elsewhere then.
- **Rescheduling** — changing *when* the appointment happens, without touching who performs it. Available to the customer, the assigned staff member, or an administrator.

Rescheduling is governed by how much notice there is before the appointment's *current* start time, for anyone other than an administrator (an administrator can reschedule at any notice):

| Notice before the current start time | What's allowed |
|---|---|
| 24 hours or more | Any future day and time (subject to the same working-hours and availability checks a fresh booking goes through) |
| Between 4 and 24 hours | Still allowed, but only to a different time on the *same calendar day* |
| Less than 4 hours | Not allowed |

Regardless of which tier applies, the newly chosen time always has to be at least 30 minutes from the moment the reschedule is requested — nobody can move an appointment to a time that's already effectively now.

### What is checked at the moment of writing (free / busy)

Rescheduling and reassigning do not trust the dropdown or the view the user saw: the check is repeated **at write time**, as in a new booking. The rows below are one set of rules; the difference is only in what changes.

| Check | Reschedule | Reassign |
|---|---|---|
| Salon closed day (holiday, vacation) | yes, **even for an administrator** | not needed (the time does not change) |
| The employee works at that time (working hours) | yes | yes (for the new employee) |
| No clash with the employee's other appointments, with a 30-minute gap | yes | yes |
| **No SrediMe block** at that time (see `11-external-integrations.md`) | **yes** | **yes** |
| Resource capacity (device, table) | yes | not needed (resources stay the same) |
| Last defence against simultaneous writes | unique (employee, start) index in the database | — |

These checks apply to **every actor, including the administrator**: they protect data integrity (a double-booked employee or device), not only the customer. The administrator bypasses only the time rules from the table above (the 24h/4h tiers and the 30-minute minimum lead). An appointment that has no assigned employee yet skips the employee checks, but the closed day and resources are still checked.


## Staff-created appointments

Besides a customer booking themselves through the public booking flow, an administrator (and any role with admin-panel access and the right to manage appointments; the plain `employee` role does not have that access) can create an appointment directly from the admin panel (`/admin/termini/rucno-kreiranje`) — for walk-in customers who show up without a prior reservation, giveaway/contest prizes, and similar cases where the appointment isn't the result of the customer's own booking.

This flow reuses exactly the same mechanics as public booking (the transactional availability, resource, and overlap checking, automatic/manual staff assignment) — the only differences are where the request comes from, and two additional options public booking doesn't have:

- **Manual price override** — available to admins and employees only (never to public booking), and deliberately **excludes** coupons and package payment for that appointment - combining them would be both mathematically wrong (a coupon discounts the catalog price by a percentage/fixed amount, it doesn't replace it outright) and a security concern (a coupon is a code that could theoretically be replayed; a manual price never leaves the admin panel). An appointment created this way is flagged (`manualBooking` in the database, shown on the appointment's detail page) for transparency and reporting - including whether the performing staff member's commission on it gets the minimum guaranteed floor, see `07-employee-compensation.md`.
- **Paying from the customer's existing package** — when an existing registered customer is selected along with a service/variant that one of their purchased packages covers, the form automatically detects this (the same check public booking uses, `findUsablePurchaseForService`) and offers paying from that package instead of separately - exactly the same mechanism described above under "What booking costs" (the session is reserved at creation, actually consumed only once the appointment is completed). This is deliberately only offered when a manual price override is **not** used - the two are mutually exclusive, same as a coupon.
- **Existing customer or walk-in** — an admin can pick an existing registered customer (their contact info is pulled from their account automatically, unless explicitly typed over), or enter a new customer's details who has no account - in that case a guest account is created, exactly like a public guest booking.
- Unlike public booking, staff-created appointments **allow a past date** (at the catalog price, from a package or with a manual price) - useful for logging something that already happened after the fact (e.g. a walk-in that's already been completed). The no-past rule and the minimum notice apply only to customers' self-service booking.
- **Status is set immediately** (if the appointment has a therapist): a future appointment becomes "confirmed" and one that has already ended (end in the past) becomes "completed", with the usual consequences of "completed" (employee commission, package session consumed). An appointment whose therapist is still unassigned stays "pending".
- **Notifications**: instead of a series of emails (received → confirmed …) there is one. The customer gets a "confirmed" email (the "Notify customer by email" option in the form, which is switched off automatically for past dates because a message about a treatment from two weeks ago only confuses). The therapist is notified about the new appointment, except when they entered it themselves or the appointment is already in the past. The admin gets nothing, since they entered it. Telegram is not triggered for such appointments. A future appointment with an assigned therapist **is written to their Google Calendar**; past ones (entered afterwards) are not.
- The date/time field is always interpreted as the local (Belgrade) wall-clock time the admin actually entered/picked, regardless of which timezone the server process itself runs in - the same rule scheduled blog posts follow (`zonedInputToUtcDate`, see `src/utils/date.time.util.js`).

## Reschedule notification

When an appointment is moved, the customer gets an email with the new and the previous time, whether the admin, the therapist or the customer moved it. No email is sent if the time did not change or if the new time is in the past (a later correction of the records). The assigned therapist gets an email too, unless they moved it themselves.

After a move, reminders go out again for the new time, even if they were already sent for the old one. A customer reminder whose moment has already passed for the new time (e.g. moved to today) is not repeated, because the customer has just received the reschedule email. The therapist's daily digest includes the appointment again if it moved to another day.

## Pre-appointment reminders

For every **confirmed** appointment, the customer automatically gets a reminder email **24 hours** and again **4 hours** before it starts (`src/jobs/appointment-reminder-jobs.js`, window configuration in `src/config/reminder.config.js`). The cron checks every 15 minutes, but the check itself uses a wide time window ("anytime between now and the window edge") rather than a narrow match against the cron's own frequency — each appointment has its own independent flag for whether that reminder has already been sent (`reminder24hSentAt`, `reminder4hSentAt` on the Appointment model), so even if the cron misses a few cycles (e.g. a server restart), the next cycle catches up on any overdue reminders instead of permanently skipping them.

The reminder only goes out for `confirmed` appointments — appointments still awaiting confirmation (`pending`) don't get one, since the appointment isn't settled yet. The email always shows the appointment's actual date/time rather than a relative claim like "tomorrow"/"in a few hours" - deliberately, so it stays accurate even if it ends up going out later than intended (e.g. after extended downtime).

If a third window is ever wanted (e.g. 1 hour before), adding an entry to `reminder.config.js` is enough - both the cron schedule (`scheduler.js`) and the sending logic itself (`appointment-reminder-jobs.js`) are driven by that config, with no further code changes needed.

## Concurrent changes to the same appointment

A status change is written only if the appointment is still in the status that was read. If somebody else changed or deleted it in the meantime (a double click, an admin and an employee at the same moment), the second action gets a 409 error asking to reload the page, and changes nothing.

When a change touches a package session or a coupon, **the appointment status, the session and the coupon are written in one transaction**: all of it happens, or none of it. Deleting an appointment works the same way. One appointment therefore cannot consume or return a session twice. If reopening collides with a slot that has been taken, a clear message is returned and nothing changes.

## Finishing an appointment: payment and thank-you

Completing an appointment asks how it was paid (cash, bank transfer) or "not paid yet"; both the admin and the therapist do this. An appointment covered by a package has nothing to charge. Deleting an appointment voids its payments.

The client then gets a **thank-you email asking for a review** (`appointment-thanks.service.js`), instead of the former "status: completed" one:
- The main button goes to Google (the link is set in the site settings), with the site's own form next to it. Without a Google link only the site remains.
- Everybody gets the same request, with no reward and no picking of happy clients, as Google requires.
- One client is asked at most once in 90 days and gets a plain thank-you in between.
- Nothing is sent for a visit that ended more than 7 days ago, or to a suspended or deleted account.

**Past appointments nobody closed** (pending or confirmed, but over) are shown on the admin home page and in the "Zatvaranje" filter (`/admin/termini?unclosedOnly=true`). Until they are closed there is no revenue and no commission.
