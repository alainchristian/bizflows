# INSTRUCTION-006 — Plan changes and payment during the trial

Branch: `supervision/006`, created from the current `main`. No pull request. No merge.
Report: `docs/supervision/reports/REPORT-006.md`. Then commit, push, stop.

## Decisions by the Product Owner (2026-12-29)

- A business changes plan only at renewal.
- Paid months start when the trial ends. The trial keeps its Business limits to the end.

## T1. Change plan only at renewal
- While `paid_until` is in the future, a payment for a different plan is refused: 409, code `PLAN_CHANGE_NOT_ALLOWED`, with the current plan and `paid_until`. Nothing is written (no payment, no date change).
- A payment for the same plan still extends it at any time.
- Any plan may be paid for once `paid_until` has passed (including the 7-day grace period), or when there has never been a payment.
- Check under the existing lock on the subscription row, so parallel payments for two different plans cannot both succeed.
- The platform payment form shows the reason and the date.

## T2. Paid months start when the trial ends
- The period starts at the latest of now, `paid_until` and `trial_ends_at`.
- Until the trial ends the state stays `trialing` with Business limits, even if a payment is recorded. After that the paid plan applies.
- A business that has paid during its trial gets no "trial ends" warning. Plan & billing shows which plan starts, and on what date. The platform business page shows both the trial end and the paid-until date.

## Tests
- Same plan during a paid period: extends. Different plan: 409 and nothing changed. Different plan in grace and after expiry: accepted.
- Parallel payments for two different plans on a business with no payment: only one plan is accepted.
- Payment during the trial: state and limits unchanged, `paid_until` = trial end + months; after the trial the paid plan's limits apply.
- A second business (no trial): the period starts now.
- Component tests for the refusal message and for the prepaid trial on Plan & billing.

## Rules
Nothing outside this scope. No new dependency. No edit to existing migrations. No weakened tests. No disabled RLS.

Before finishing: backend lint, tsc, unit, e2e x3, build, and migration up/down/up if you add one; frontend lint, test, build. Put real command output and PowerShell commands in the report.
