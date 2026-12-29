# INSTRUCTION-002: Correct balances, historical receivables, visible errors

Issued by the Technical Supervisor. Rules in `docs/supervision/README.md` apply.

## Before you start
- `git checkout main`, `git pull`, then create branch `supervision/002`.
- Do not open a pull request. Do not start platform administration or Step 11C/D/E.

## T1. Credit notes reduce what the customer owes (critical)
Today a credit note changes no balance. A fully credited invoice stays outstanding, can be paid in full, and still gets a payment link. `CreditNotesService.create` also checks only each note against the invoice total, so several notes can exceed it, and it accepts draft and void invoices.

One definition, used everywhere: `balanceDue = max(0, total - credit notes - completed payments)`.

- Refuse a credit note on a draft or void invoice.
- Refuse a credit note larger than the current `balanceDue`. To credit money already paid, the user refunds the payment first.
- Lock the invoice row while creating a credit note, as payments already do, so parallel requests cannot exceed the balance.
- Reconcile invoice status after a credit note, payment or refund. A `balanceDue` of 0 means `paid`. Credits alone do not make an invoice `partially_paid`.
- Apply the definition to payment recording, the payment summary, payment links, all receivable figures in reports, the invoice page and the dashboard. The invoice list and detail responses return `creditedAmount`, `paidAmount` and `balanceDue`; the frontend does not recompute them. Where credits exist, show the credited amount on the invoice page.
- Keep module boundaries (`CLAUDE.md`) without a circular dependency.
- Revenue and tax reports stay as they are.

Accept when e2e tests show: full credit gives balance 0, status `paid`, payment and payment link refused; partial credit then payment of the rest gives `paid`; two parallel credit notes cannot exceed the balance; draft and void are refused; a refund on a partly credited invoice gives the right balance and status.

## T2. Receivables "as of" a past date
`asOf` currently changes only the overdue cut-off. An invoice created today appears in receivables as of 2020.

For a date D (UTC days), in overview, receivables, aging and customer performance:
- Include only invoices issued (`sent_at`) by the end of D and not voided by the end of D.
- Count payments with `paid_at` by the end of D. A payment refunded after D still counts on D.
- Count credit notes created by the end of D.
- Derive open/overdue/status from those figures, not from the invoice's current status. The `status` filter uses the derived status.
- Add `voided_at` to invoices with a new migration, backfilled from `audit_logs`. Report any void invoice whose date cannot be recovered.
- `credit_notes.created_at` has no time zone. Make sure day boundaries are correct when the database time zone is not UTC (the dev machine is UTC+2).

Accept when e2e tests cover, for one invoice, a date before issue, between issue and payment, after payment, and before and after a refund, a credit note and a void. Include a boundary test close to midnight UTC.

## T3. A failed request must not look like zero
When requests fail, the dashboard shows 0.00 everywhere and "No invoices issued yet".

On `OverviewPage`, `InvoicesPage`, `QuotationsPage` and `CustomersPage`: while loading show a loading state; on failure show a clear message with a Retry button; never show zeros or empty-list text for data that did not load.

Accept when each page has a test for the failure case.

## Existing data
List (read only, change nothing) any invoice in the dev database whose credit notes exceed its total, or whose `balanceDue` is 0 while its status is not `paid`.

## Finish
Backend: lint, `tsc --noEmit`, unit, e2e three times, build. Frontend: lint, test, build. Write `docs/supervision/reports/REPORT-002.md` using the README template, commit, push `supervision/002`, stop. Do not merge.
