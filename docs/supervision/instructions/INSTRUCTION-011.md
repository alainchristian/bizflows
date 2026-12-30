# INSTRUCTION-011 — Cancel a wrong payment, suspended screens, platform figures

Branch: `supervision/011`, created from the current `main`. No pull request. No merge.
Report: `docs/supervision/reports/REPORT-011.md`. Then commit, push, stop.
One commit per part.

## Part A — restore guide (REVIEW-010 G1, G2). Do this first.
1. Create the new database while connected to the `postgres` database; `bizflow` may not exist on a new server.
2. Say that the administrator role must have the same name as on the source server, and give the command that creates it on a new server.
Follow the steps once on a newly created PostgreSQL server (or cluster), if you can; paste the output, or say that you could not.

## Part B — cancel a subscription payment recorded by mistake
`POST /platform/organizations/:id/payments/:paymentId/cancel { reason }`, permission `PLATFORM_BILLING_RECORD`.
- Nothing is deleted or rewritten: amount, dates and reference stay. The cancellation records who, when and why (reason required, 1–500 characters) and writes a platform audit log.
- Only the most recent payment that is not already cancelled can be cancelled.
- The subscription returns exactly to what it was before that payment (plan, `paid_until`, `free_chosen_at`). Store that previous state when a payment is recorded. Payments recorded before this change have none: refuse them with a clear message.
- Refuse (409) if the subscription no longer matches what the payment set, for example the business chose Free after it lapsed.
- A cancelled payment's reference can be recorded again for the same business; among payments that are not cancelled it stays unique, enforced by the database.
- One transaction, under the same subscription row lock as recording. Two simultaneous cancellations: one succeeds. Cancel racing a new payment leaves a consistent result.
- `bizflow_app` and `bizflow_system` get no access to anything new. Note that default privileges grant them everything on a new table: revoke, and test it. Payment history stays append-only for everything except marking the cancellation.
- Screen: the business page marks cancelled payments with the reason, and offers "Cancel payment" with a confirmation on the latest one.

## Part C — suspended businesses: no dead buttons
While suspended, every control that would change data is disabled with a short explanation, on every tenant screen (lists, detail pages, forms, team, settings, catalog, tax), including a form opened by its address. Viewing and exporting stay enabled. Use one shared way to decide this, not a check copied per page. The server rules do not change.
In the report, list each screen and the controls you disabled.

## Part D — figures on the platform overview
`GET /platform/overview`, permission `PLATFORM_OVERVIEW_VIEW`:
- businesses by subscription state and by plan, using the same state rules as the app (one definition), plus the suspended count;
- subscription money received in each of the last 12 calendar months **in UTC**, grouped by whatever currencies the payments use (no fixed list of currencies in the new code), never added together, excluding cancelled payments;
- businesses whose trial or paid time ends in the next 14 days, soonest first, with a link.
Show these on `/platform`. Counting is done in the database, not by loading every row. Nothing from tenants' own data (their customers, invoices, money) is read.

## Not in scope
Real e-mail (REVIEW-010 E1, E2 stay deferred), refunds, changing plan mid-period, online payment, tenant-facing payment history.

## Product rule (added by the Product Owner)
BizFlow serves businesses worldwide. No new code may assume a country, currency or time zone (Rwanda, RWF, Kigali or any other). Removing the existing assumptions is the next instruction; do not do it here.

## Rules
New migration files only; `down` must work. No new dependency (say why first and stop). No disabled RLS. No weakened tests. If a new table or grant changes the permission check in `docs/deployment.md`, update its expected output.
e2e tests for every rule in B and D; frontend tests for B, C and D.
Before finishing: backend lint, tsc, unit, e2e x3, migration revert and re-run, build; frontend lint, test, build. Put real command output in the report.
