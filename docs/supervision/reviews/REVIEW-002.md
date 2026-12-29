# REVIEW-002 — verdict: REWORK (two fixes, one small)

Branch `supervision/002`, commits `113150a` and `394ec0d`. Date: 2026-12-29.

Good work overall. Both fixes below are narrow. Do not redo anything else.

## Verified independently (Node 24, PostgreSQL 16, fresh database)

- Backend: lint and `tsc --noEmit` clean, unit 183/183, e2e 150/150 three times, and again with the database time zone set to Pacific/Auckland, America/Buenos_Aires and UTC. Build OK.
- Frontend: tests 63/63, build OK, only the 5 earlier lint warnings.
- No test removed or weakened. The one changed expectation (credit note now reduces receivables) is correct. No existing migration edited, no new dependency.
- Migration 008 on a database with existing data: ran cleanly, credit note times unchanged.
- Live: 20 parallel 3000 credit notes on 10000 gave exactly 3; 20 credit-versus-payment races never exceeded the balance; draft, void and paid invoices refused; idempotent retry after full payment works; payment link refused at zero balance and offered again after refund; invoice list, receivables and overview totals agree; other organization 404/403; member cannot issue credit notes.
- Browser: credited amount and balance display correctly; over-large credit note shows a plain message; dashboard, invoices, quotations and customers show the error with a working Retry.

Deviation accepted: e2e timeouts raised to 30 s.

## R1 — A past-due invoice with a part payment is not "overdue" (required)

Reproduced: invoice due 10 days ago, 2000 of 10000 paid, then the overdue job marks it `overdue`.

- Invoice page: `overdue`. Receivables report row: `partially_paid`.
- `/reports/receivables?status=overdue` does not contain it. Before this branch it did.
- A credit note on it changes the stored status from `overdue` back to `partially_paid`.

**Rule, everywhere (stored status and report-derived status):**

1. balance 0 → `paid`
2. else due date before the day in question (UTC) → `overdue`, whether or not anything was paid
3. else paid > 0 → `partially_paid`
4. else `sent`

Apply it in `deriveReconciledInvoiceStatus` and in both SQL `CASE` expressions in `reports.repository.ts` (one of them may be shared). This also applies when a payment or refund is recorded on a past-due invoice.
In the overdue job, replace `CURRENT_DATE` with the UTC date `(now() AT TIME ZONE 'UTC')::date` so job, reconciliation and reports use the same day.
Check that the status state machine allows every transition this rule produces.

**Accept:** e2e for a past-due, part-paid invoice: stays `overdue` after a payment, after a credit note and after a refund; the receivables report shows `overdue` and the `status=overdue` filter includes it. A not-yet-due, part-paid invoice is still `partially_paid`. You may change an existing expectation only where it asserts `partially_paid` on a past-due invoice; list each one in the report.

## R2 — A future payment date splits the figures (required)

Reproduced: `POST /payments` with `paidAt` 30 days ahead is accepted. The invoice shows `paid` with balance 0, while receivables and overview still count the full amount as owed.

Refuse a `paidAt` more than 5 minutes after the server's current time (400 with a plain message). Past dates stay allowed.
**Accept:** e2e for refused future date and accepted past date. Also list (read only) any dev-database payments with `paid_at` in the future.

## Finish

Same checks as before. Add the results as a "Rework 1" section in `docs/supervision/reports/REPORT-002.md`, commit, push `supervision/002`, stop. No merge, no pull request.

## Observations (not part of this rework)

- **Naive timestamp columns.** Most `created_at`/`updated_at` columns have no time zone. With the database on America/Buenos_Aires and the server process on UTC+2, a new invoice's `createdAt` was 5 hours behind the real time. Convert these columns to `timestamptz` in a later instruction, before real data. Do not do it now.
- Before production: migration 008's `voided_at` backfill needs a migration user that is not subject to row-level security, like the earlier email migration. Otherwise it updates nothing, and old void invoices drop out of historical reports.
- `PaymentsPage` and `InvoiceDetailPage` could use `QueryErrorBanner` later.

---

## Review of Rework 1: ACCEPTED

Commits `31cc332` and `4b95905`. Date: 2026-12-29.

- R1 done. Live: a past-due, part-paid invoice stays `overdue` after the job and after a credit note; the report row and the `status=overdue` filter agree.
- R2 done. Live: +1 hour and tomorrow refused; +4 minutes, today and local UTC+2 "now" accepted.
- Re-run independently (Node 24, PostgreSQL 16, fresh database): unit 184/184, e2e 152/152 three times and again with database time zones Pacific/Auckland, America/Buenos_Aires and UTC; frontend 63/63; builds OK.
- No existing test changed.

Carry into a later instruction: a week-date `paidAt` such as `2027-W10-1` returns 500 instead of 400 (older than this branch); the naive timestamp columns noted above.
