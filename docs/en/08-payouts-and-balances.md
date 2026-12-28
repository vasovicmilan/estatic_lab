# Payouts & Balances

This applies equally to both earner types the platform tracks commission for: **partners** (referral commission) and **commission-based employees** (service commission).

## How an earner's balance is calculated

At any moment, an earner's financial position is made up of three numbers:

- **Earned** — the total commission they've accumulated, across everything they've earned commission on.
- **Paid** — the total that has already actually been paid out to them.
- **Reserved** — amounts in payout requests that were sent or approved but not yet paid, so the same money cannot be requested twice. Commission that is still waiting (for example the order return window) is not part of "Earned" at all.

Their genuinely **available** balance — what they can actually request or be paid right now — is their total earned, minus what's already been paid, minus whatever is still reserved. This calculation is always based on real, current figures rather than a running tally that could drift out of sync, so it accurately reflects the true state of their account at the moment it's checked, including anything paid out since the last time it was looked at.

## Requesting a payout

An earner can submit a request for any amount up to their currently available balance. The system won't accept a request for more than that, so there's no way to request money that isn't genuinely available yet.

## How a request gets resolved

An administrator reviewing a payout request can:

- **Approve** it, marking it as accepted and in progress.
- **Mark it paid**, once the money has actually been sent.
- **Reject** it, with an explanatory note the earner can see.

Only a request that is **pending or approved** can be rejected. A paid request cannot be rejected, and an already rejected one cannot be rejected again (409 error), so the earner gets no second email and the original reason is kept.

A request can be approved or paid only while the earnings cover it. If a commission was reversed in the meantime (returned order), approving and paying are refused (409 error) and the administrator should reject the request. If the reversed commission had already been paid out, the available balance stays 0 until new earnings cover the difference.

Separately, an administrator can also **record a payout directly** — for situations where money changed hands outside the normal request flow (a cash payment made in person, for instance) and simply needs to be reflected in the system afterward, without the earner needing to have submitted a request for it first.

Whichever path is used, the earner is notified by email the moment their payout's status changes, including the reason if a request is declined — so they're never left wondering what happened to a request they submitted.