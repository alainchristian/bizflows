# INSTRUCTION-005 — Plans, trial and subscriptions

Branch: `supervision/005`, created from the current `main`. No pull request. No merge.
Report: `docs/supervision/reports/REPORT-005.md`. Then commit, push, stop.

This is BizFlow billing the business. It is separate from `payments`: no shared table or service (`CLAUDE.md` rule 8).

## Decisions by the Product Owner (2026-12-29)

- Plans at launch: **Free, Starter, Business**.
- Monthly prices in **RWF and USD**, set by the platform owner in the platform screens. None are written in code.
- A new business gets a **30-day trial**. Unpaid at the end, it is view-only until it pays or **chooses Free**.
- At a plan limit, creating more is **blocked**. Existing records stay usable.

Defaults chosen by the supervisor (the Product Owner may change them): starting limits Free 1 user and 10 invoices a month, Starter 3 users, Business 10 users, invoices unlimited on both paid plans; 7 days of grace after a paid period ends; one trial per person.

## T0. Flaky test

The R1 e2e in `platform-organizations.e2e-spec.ts` fails with `ECONNRESET` now and then (see REVIEW-004). Add `await app.listen(0);` after `await app.init();`, and do the same wherever a test sends parallel requests.
**Accept:** that file passes 20 runs in a row.

## T1. Database (new migration, working `down`)

- `plans`: code (`free`, `starter`, `business`), name, monthly price RWF and USD (integer minor units, **null = not set**), max_users, max_invoices_per_month (null = unlimited). Seed the three.
- `subscriptions`: one per organization: plan, trial_ends_at, paid_until, free_chosen_at. `timestamptz`.
- `subscription_payments`: append-only (trigger): organization, plan, currency, amount (minor units), months, method, reference, period start and end, recorded_by (platform user), recorded_at.
- `bizflow_app` and `bizflow_system`: revoke everything, then grant `SELECT` on `plans` and on the organization's own `subscriptions` row (RLS). **No direct write.** The row is created by a trigger when an organization is inserted, and Free is chosen through a `SECURITY DEFINER` function that works only for the current organization, only when it is expired, and can set nothing else. Pin `search_path` and revoke `EXECUTE` from `PUBLIC`.
- The trial goes only to the first business a user ever owns; later ones start expired.
- Existing organizations get a 30-day trial starting when the migration runs.
- `bizflow_platform`: only what T3 needs, column-scoped where it can be.

**Accept:** update the complete privilege e2e for all roles; the tenant role cannot change a plan, date or price by any statement or through the function.

## T2. Rules in the tenant application

The state is computed on each request from the database, never stored by a job, never from the token:

| State | When | Effect |
| --- | --- | --- |
| `trialing` | now before trial_ends_at | Business limits |
| `active` | paid_until plus 7 days not passed | limits of the paid plan |
| `free` | Free chosen and no paid period running | Free limits |
| `expired` | none of the above | view and download only |

- `expired`: non-`GET` requests get 403 `SUBSCRIPTION_REQUIRED`, enforced in the same places as suspension, including invitation acceptance. The only exception is choosing Free. Suspension wins over everything and Free cannot be chosen while suspended.
- **Users limit:** members plus pending invitations. Checked at invitation and again at acceptance. Over the limit after a downgrade, nobody loses access.
- **Invoice limit:** invoices created in the current calendar month (UTC), by any path, voided ones included.
- A refused creation returns 403 `PLAN_LIMIT_REACHED` with the limit and the current count.
- Limits hold under parallel requests (lock per organization).
- A user who owns a suspended business cannot create another (409 or 403 with a clear code).
- The overdue job is unchanged.

**Accept:** e2e for each state and each limit, the boundaries (exactly at the limit, the last day of grace), parallel creation at the limit, the second-business rule, and route discovery for `expired` as in instruction 004.

## T3. Platform

- `GET /platform/plans`, `PATCH /platform/plans/:code` (prices and limits; not the code). Audited with old and new values.
- Business list and detail show plan, state, and trial or paid-until date.
- `POST /platform/organizations/:id/payments`: plan (`starter` or `business`), currency, months (1–24), method (`mobile_money`, `bank_transfer`, `cash`, `other`), reference, amount (minor units). Extends from the later of now and the current paid_until; a change of plan applies at once, with no proration. Refused (409) if that plan has no price in that currency. An amount different from price × months is allowed and flagged in the audit entry. The payment, the new dates and the audit entry are one transaction. A repeated reference for the same business is refused, also in parallel.
- New permissions `platform.plans.manage`, `platform.billing.record`.

**Accept:** e2e, including parallel duplicate payments, and tenant tokens get 401.

## T4. Screens

- Platform: "Plans" page; payment form and payment history on the business page.
- Tenant: a "Plan & billing" page (current plan, state, days left, usage against limits, the three plans with prices in RWF and USD or "Price not set", a "Switch to Free" button when expired, and "To pay, contact BizFlow"). A banner when expired, or in the last 7 days of trial or paid period. Limit errors show the limit and point to this page. Only the owner can switch to Free.
- Money follows the existing convention: stored as hundredths for **every** currency, RWF included (10,000 RWF is stored as 1000000). On the new screens RWF is entered and shown as whole francs, USD with two decimals. Test both conversions. Do not change existing screens or PDFs.

**Accept:** component tests for each banner, the billing page, the limit message, the payment form and the plans page.

## Not in this instruction

Online payment gateways, receipts or invoices to businesses, emails or reminders, proration, refunds of subscription payments, branding or feature switches per plan, usage analytics.

## Rules

As in `docs/supervision/README.md`: nothing outside scope, no weakened tests, no disabled RLS, no unnamed dependency, no edit to an existing migration, real command output in the report. Contact details for payment must not be invented.

## Before finishing

Backend: lint, `tsc --noEmit`, unit, e2e three times, build, migration up, down and up.
Frontend: lint, test, build.
In the report, give the Product Owner the PowerShell commands to run.
