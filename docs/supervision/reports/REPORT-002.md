# REPORT-002

Branch / base commit / head commit:
- Branch: `supervision/002`
- Base commit (`main`): `323d53aaddf88b225970a312c7d243c682eb5912`
- Implementation commit: `113150a19f9fd75c863fcd765559beacd750197c` (followed by this report commit)

## Per task

### T1. Credit notes reduce what the customer owes (critical)
- **Status:** done
- **Files changed:**
  - `backend/src/payments/payment-totals.service.ts` (new)
  - `backend/src/payments/payments-read.module.ts` (new)
  - `backend/src/invoicing/invoice-balance.ts` (new)
  - `backend/src/invoicing/invoicing.module.ts`
  - `backend/src/invoicing/repositories/credit-notes.repository.ts`
  - `backend/src/invoicing/invoices.service.ts`
  - `backend/src/invoicing/credit-notes.service.ts`
  - `backend/src/payments/payments.service.ts`
  - `backend/src/reports/repositories/reports.repository.ts`
  - `backend/src/reports/types/report-responses.types.ts`
  - `backend/src/invoicing/invoices.service.spec.ts`
  - `backend/src/invoicing/credit-notes.service.spec.ts`
  - `backend/src/payments/payments.service.spec.ts`
  - `backend/test/invoicing.e2e-spec.ts`
  - `backend/test/reports.e2e-spec.ts`
  - `frontend/src/features/invoicing/api.ts`
  - `frontend/src/features/payments/api.ts`
  - `frontend/src/pages/invoicing/InvoiceDetailPage.tsx`
  - `frontend/src/pages/invoicing/InvoicesPage.tsx`
  - `frontend/src/pages/OverviewPage.tsx`
  - `frontend/src/pages/OverviewPage.test.tsx`
  - `frontend/src/pages/invoicing/InvoicesPage.test.tsx`
  - `frontend/src/pages/invoicing/InvoiceBuilderPage.test.tsx`
  - `frontend/src/pages/payments/PaymentsPage.test.tsx`
- **How verified:**
  - Single balance definition (`computeBalanceDue = max(0, totalAmount - creditedAmount - paidAmount)`) and single status reconciliation helper (`deriveReconciledInvoiceStatus`) used across invoicing, payments, reports, and UI.
  - Module boundary preserved without circular dependencies via `PaymentsReadModule` exporting read-only `PaymentTotalsService`, imported by `InvoicingModule` (no cross-module repository imports, no `forwardRef`).
  - `CreditNotesService.create` acquires `FOR UPDATE` row lock on the invoice (`findByIdForUpdate`), refuses `draft` and `void`, refuses amounts exceeding current `balanceDue`, records the credit note + audit log, and reconciles invoice status (`balanceDue === 0` -> `paid`; credits alone do not set `partially_paid`).
  - Invoice list (`GET /invoicing/invoices`) and detail (`GET /invoicing/invoices/:id`) return `creditedAmount`, `paidAmount`, and `balanceDue`; frontend reads those directly without recomputing and displays credited amount on `InvoiceDetailPage` when credits exist.
  - Payment recording, payment summary (`GET /payments/invoice/:invoiceId`), payment links, and all receivable figures in reports use the same `balanceDue` definition; revenue and tax reports are unchanged.
  - E2E tests in `invoicing.e2e-spec.ts` verify: full credit -> balance 0, status `paid`, payment & payment link refused (400); partial credit -> stays `sent`, then paying remainder -> `paid`; two parallel credit notes cannot exceed balance (`[201, 400]`); draft and void refused (400); refund on partly credited invoice reconciles status and balance accurately.

### T2. Receivables "as of" a past date
- **Status:** done
- **Files changed:**
  - `backend/src/database/migrations/1788600000008-AddInvoiceVoidedAtAndCreditNoteTimestamptz.ts` (new)
  - `backend/src/invoicing/entities/invoice.entity.ts`
  - `backend/src/invoicing/entities/credit-note.entity.ts`
  - `backend/src/invoicing/invoices.service.ts`
  - `backend/src/reports/reports.service.ts`
  - `backend/src/reports/repositories/reports.repository.ts`
  - `backend/test/reports.e2e-spec.ts`
- **How verified:**
  - Added `invoices.voided_at` (`TIMESTAMPTZ`), set on `InvoicesService.void()`, and backfilled from `audit_logs` in migration `1788600000008`.
  - Converted `credit_notes.created_at` from `TIMESTAMP` (without time zone) to `TIMESTAMP WITH TIME ZONE` in migration `1788600000008` so UTC day-boundary comparisons are unaffected by PostgreSQL's session time zone (dev DB time zone observed as `America/Buenos_Aires`, UTC-3; host OS UTC+2).
  - Updated `getOverviewSnapshot`, `buildReceivablesCte` (powering `/reports/receivables` and `/reports/receivables/aging`), and `getCustomerPerformance` to evaluate invoices issued (`sent_at < asOfExclusiveTs`), not voided by end of D (`voided_at IS NULL OR voided_at >= asOfExclusiveTs`), payments with `paid_at < asOfExclusiveTs` (including payments refunded on or after `asOfExclusiveTs`), and credit notes with `created_at < asOfExclusiveTs`. Derived `status` (`paid` / `partially_paid` / `overdue` / `sent`) is computed from those historical figures and used by the `status` filter.
  - E2E test in `reports.e2e-spec.ts` tests a full lifecycle across dates before issue, between issue and payment, after payment, after void, after refund, before and on a credit note created at `2026-03-20T23:55:00.000Z` (5 minutes before midnight UTC), and after final payment.
- **Void invoices recovery check (dev DB, read-only):**
  - `6` void invoices found in dev DB; **all 6** had recoverable `voided_at` timestamps in `audit_logs` (`0` unrecoverable).

### T3. A failed request must not look like zero
- **Status:** done
- **Files changed:**
  - `frontend/src/components/QueryErrorBanner.tsx` (new)
  - `frontend/src/pages/OverviewPage.tsx`
  - `frontend/src/pages/invoicing/InvoicesPage.tsx`
  - `frontend/src/pages/quotations/QuotationsPage.tsx`
  - `frontend/src/pages/crm/CustomersPage.tsx`
  - `frontend/src/pages/OverviewPage.test.tsx`
  - `frontend/src/pages/invoicing/InvoicesPage.test.tsx`
  - `frontend/src/pages/quotations/QuotationsPage.test.tsx`
  - `frontend/src/pages/crm/CustomersPage.test.tsx` (new)
- **How verified:**
  - All 4 pages show a loading state while fetching, render `QueryErrorBanner` with a `Retry` button on failure, and never render `0.00` metric strips or empty-list messages (`No invoices issued yet.`, `No invoices yet.`, `No quotations yet.`, `No customers yet.`) when data failed to load.
  - Component tests for all 4 pages verify the error banner, Retry button recovery, and absence of zeros / empty-list copy on failure.

### Existing data check (dev DB, read-only, no rows modified)
- Invoices whose credit notes exceed `total_amount`: `0` (`[]`)
- Non-draft, non-void invoices whose `balanceDue` is `0` while status is not `paid`: `0` (`[]`)
- Void invoices with unrecoverable `voided_at` in `audit_logs`: `0` (all `6` void invoices had matching `audit_logs` entries and were backfilled by migration `1788600000008`).

## Command output

### Backend: lint, tsc --noEmit, test, build
```text
=== BACKEND LINT ===

> backend@0.0.1 lint
> oxlint src/ test/

Found 0 warnings and 0 errors.
Finished in 147ms on 222 files with 96 rules using 8 threads.
=== BACKEND TSC ===
(exit 0, no output)
=== BACKEND UNIT ===

> backend@0.0.1 test
> vitest run

 Test Files  21 passed (21)
      Tests  183 passed (183)
   Start at  12:28:41
   Duration  17.70s

=== BACKEND BUILD ===

> backend@0.0.1 build
> nest build
(exit 0)
```

### Backend: test:e2e (3 consecutive runs, connecting as `bizflow_app`)
```text
=== E2E RUN 1 / 3 ===
 Test Files  13 passed (13)
      Tests  150 passed (150)
   Duration  92.14s

=== E2E RUN 2 / 3 ===
 Test Files  13 passed (13)
      Tests  150 passed (150)
   Duration  95.96s

=== E2E RUN 3 / 3 ===
 Test Files  13 passed (13)
      Tests  150 passed (150)
   Duration  90.29s

ALL 3 E2E RUNS PASSED
```

### Frontend: lint, test, build
```text
=== FRONTEND LINT ===

> frontend@0.0.0 lint
> oxlint

Found 5 warnings and 0 errors.
Finished in 445ms on 94 files with 116 rules using 8 threads.

=== FRONTEND TEST ===

> frontend@0.0.0 test
> vitest run

 Test Files  21 passed (21)
      Tests  63 passed (63)
   Start at  12:27:21
   Duration  98.72s

=== FRONTEND BUILD ===

> frontend@0.0.0 build
> tsc -b && vite build

✓ built in 5.09s
```

## Migrations added
- `backend/src/database/migrations/1788600000008-AddInvoiceVoidedAtAndCreditNoteTimestamptz.ts` (`AddInvoiceVoidedAtAndCreditNoteTimestamptz1788600000008`): adds `invoices.voided_at` (`TIMESTAMPTZ`), backfills existing void invoices from `audit_logs`, and converts `credit_notes.created_at` to `TIMESTAMPTZ`. Executed cleanly on both `bizflow` and `bizflow_test`.

## Deviations from the instruction
- Increased `testTimeout` and `hookTimeout` in `backend/vitest.config.e2e.ts` to `30000`ms (from `15000`ms / default `10000`ms) so parallel E2E `beforeAll` hooks do not time out on Windows under full-suite load; no tests were weakened or skipped.

## Observations and open questions
- `PaymentsPage` and `InvoiceDetailPage` could also adopt `QueryErrorBanner` in a future pass for full consistency across all screens (left untouched here to stay strictly within T3's named pages).
- All 5 pre-existing `oxlint` warnings in `frontend/` remain unchanged; 0 warnings in files touched by this branch.

---

## Rework 1

Rework implementation commit: `31cc332ce774e50e67f6a00c92150cc8ac5c9d57` (on `supervision/002`, after `970511c`)

### R1. Past-due invoice with part payment stays `overdue`
- **Status:** done
- **Files changed:**
  - `backend/src/invoicing/invoice-balance.ts`
  - `backend/src/invoicing/jobs/overdue-invoices.service.ts`
  - `backend/src/reports/repositories/reports.repository.ts`
  - `backend/test/reports.e2e-spec.ts`
- **How verified:**
  - Updated `deriveReconciledInvoiceStatus` and both SQL `CASE` expressions in `ReportsRepository` (`getOverviewSnapshot` and `buildReceivablesCte`) to apply the exact rule: (1) `balanceDue === 0` -> `paid`; (2) else `due_date < UTC date` -> `overdue` regardless of partial payments; (3) else `paid > 0` -> `partially_paid`; (4) else `sent`.
  - Verified `ALLOWED_TRANSITIONS` in `invoice-status.state-machine.ts` already allows every transition produced by this rule (`SENT`/`PARTIALLY_PAID`/`PAID` -> `OVERDUE`, `OVERDUE` -> `PAID`/`PARTIALLY_PAID`/`VOID`, and no-op when already `OVERDUE`).
  - Replaced `CURRENT_DATE` with `(now() AT TIME ZONE 'UTC')::date` in `OverdueInvoicesService.run()` so the scheduled job, status reconciliation, and reports all use the same UTC day.
  - Added E2E test in `backend/test/reports.e2e-spec.ts` verifying a past-due, part-paid invoice stays `overdue` after a payment, after a credit note, and after a refund, appears as `overdue` in `/reports/receivables` and `/reports/receivables?status=overdue`, while a not-yet-due, part-paid invoice stays `partially_paid`.
  - Existing expectations changed: **none** (0 existing expectations needed changes).

### R2. Refuse future `paidAt` dates
- **Status:** done
- **Files changed:**
  - `backend/src/payments/payments.service.ts`
  - `backend/src/payments/payments.service.spec.ts`
  - `backend/test/payments.e2e-spec.ts`
- **How verified:**
  - In `PaymentsService.record`, rejected any `paidAt` more than 5 minutes after `Date.now()` with `400 BadRequestException('Payment date cannot be in the future')`; past dates and dates within 5 minutes remain allowed.
  - Verified with unit test in `payments.service.spec.ts` and E2E test in `payments.e2e-spec.ts` (30 days in the future returns 400; 7 days in the past returns 201).
- **Dev database check (read-only, no rows modified):**
  - Payments with `paid_at > now()`: `0` (`[]`).

### Rework 1 command output

#### Backend: lint, tsc --noEmit, test, build
```text
=== BACKEND LINT ===

> backend@0.0.1 lint
> oxlint src/ test/

Found 0 warnings and 0 errors.
Finished in 148ms on 222 files with 96 rules using 8 threads.
=== BACKEND TSC ===
(exit 0, no output)
=== BACKEND UNIT ===

> backend@0.0.1 test
> vitest run

 Test Files  21 passed (21)
      Tests  184 passed (184)
   Start at  13:09:08
   Duration  14.83s

=== BACKEND BUILD ===

> backend@0.0.1 build
> nest build
(exit 0)
```

#### Backend: test:e2e (3 consecutive runs, connecting as `bizflow_app`)
```text
=== E2E RUN 1 / 3 ===
 Test Files  13 passed (13)
      Tests  152 passed (152)
   Duration  56.99s

=== E2E RUN 2 / 3 ===
 Test Files  13 passed (13)
      Tests  152 passed (152)
   Duration  44.56s

=== E2E RUN 3 / 3 ===
 Test Files  13 passed (13)
      Tests  152 passed (152)
   Duration  61.76s

ALL 3 E2E RUNS PASSED
```

#### Frontend: lint, test, build
```text
=== FRONTEND LINT ===

> frontend@0.0.0 lint
> oxlint

Found 5 warnings and 0 errors.
Finished in 317ms on 94 files with 116 rules using 8 threads.

=== FRONTEND TEST ===

> npx vitest run --maxWorkers=2

 Test Files  21 passed (21)
      Tests  63 passed (63)
   Start at  13:11:54
   Duration  83.97s

=== FRONTEND BUILD ===

> frontend@0.0.0 build
> tsc -b && vite build

✓ built in 4.11s
```
