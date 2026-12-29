# REVIEW-006 — Verdict: ACCEPTED

Branch `supervision/006`, commit 57c36b0. Reviewed 29 December 2026.

Plan changes are renewal-only, and paid months start when the trial ends. No rework.

## Verified by the supervisor
On a fresh database (Node 24, PostgreSQL 16): backend lint and tsc clean, unit 190/190, e2e 179/179 three times and again under three database time zones, build. Frontend 83/83, build. No migration or dependency added.

The one changed existing assertion (`active` to `trialing` for a payment made during a trial) follows from T2 and is declared in the report.

Live probes:
- Payment during trial: stays `trialing` with Business limits; the paid period starts at the trial end (within 1 ms); after the trial the Starter limits apply.
- A different plan while paid time is in the future: 409 `PLAN_CHANGE_NOT_ALLOWED`, nothing written. Refused one minute before the end, accepted one minute after it.
- Same plan extends. Choose Free then pay works. A second business (no trial) starts its period at once.
- Parallel payments for two different plans, 20 businesses: each accepted exactly one plan.
- Screens: refusal message with plan and date; "Your Starter plan starts on ..." and no trial warning after prepaying.

## Note
Payments recorded during a trial **before** this change started counting at once, so their overlap with the trial is now lost. Relevant only if such a payment was recorded for a real business.
