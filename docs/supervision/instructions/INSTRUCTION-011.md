# INSTRUCTION-011 — Worldwide use, wrong payments, suspended screens, platform figures

Branch: `supervision/011`, created from the current `main`. No pull request. No merge.
Report: `docs/supervision/reports/REPORT-011.md`. Then commit, push, stop.
One commit per part (more are fine inside a large part). Order: **A, E, B, C, D**. Push after each part, so work can be checked early.

## Part A — restore guide (REVIEW-010 G1, G2). Do this first.
1. Create the new database while connected to the `postgres` database; `bizflow` may not exist on a new server.
2. Say that the administrator role must have the same name as on the source server, and give the command that creates it on a new server.
Follow the steps once on a newly created PostgreSQL server (or cluster), if you can; paste the output, or say that you could not.

## Part E — worldwide use (do after Part A)
BizFlow serves businesses worldwide. No code may assume a country, currency or time zone (Rwanda, RWF, Kigali or any other). Data that exists stays correct; stored amounts keep their current unit (hundredths).

**E1. Countries and currencies.** Offer every ISO 3166 country and ISO 4217 currency in use, from one definition shared by validation and screens (`Intl` can supply names; no new dependency). The server rejects unknown codes. Nothing is preselected.
**E2. Decimals.** One shared way to format and read amounts, using each currency's own number of decimals, on every screen, CSV and PDF. Currencies without decimals accept whole amounts only. Currencies with more than two decimals (for example KWD) cannot be stored in hundredths: do not offer them yet, and list them in the report. Format numbers and dates for the user's browser; no hard-coded `en-US` on screens.
**E3. Never add different currencies.** Every total, chart and share (lists, overview, customer pages, reports, exports) is per currency. No "currency of the first row". List in the report each place you checked.
**E4. Business time zone.** An IANA zone, suggested from the browser at sign-up, editable by the owner in settings, validated by the server. "Today" for overdue, report periods and their day or month grouping, and dates on screens and PDFs use the business's zone. Existing businesses keep their stored value; an invalid value behaves as UTC. The monthly plan limit stays on UTC months, so changing zone cannot reset it. Test with zones ahead of and behind UTC, including a daylight-saving change.
**E5. BizFlow's own prices.** Plan prices are held per currency, not in `monthly_price_rwf` / `monthly_price_usd` columns. USD is the default and always present; the platform owner can add or remove other currencies. Migrate existing prices without loss. A payment can be recorded only in a currency that has a price for that plan; remove the fixed RWF/USD check, the RWF default and the whole-francs wording. The billing page shows the price in the business's currency when there is one, otherwise USD. Plan prices and subscription amounts are `bigint`, with a limit that suits large-number currencies. Add `card` to the payment methods and use neutral wording for the reference.
The new price table: `bizflow_app` and `bizflow_system` may only read it (revoke the default grants, and test it).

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
Translating the app into other languages, currencies with more than two decimals, automatic exchange rates, real e-mail (REVIEW-010 E1, E2 stay deferred), refunds, changing plan mid-period, online payment, tenant-facing payment history.

## Rules
New migration files only; `down` must work. No new dependency (say why first and stop). No disabled RLS. No weakened tests. If a new table or grant changes the permission check in `docs/deployment.md`, update its expected output.
e2e tests for every rule in B, D and E; frontend tests for B, C, D and E.
Before finishing: backend lint, tsc, unit, e2e x3, migration revert and re-run, build; frontend lint, test, build. Put real command output in the report.
