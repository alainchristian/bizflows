# Report 013 — Issue a quotation or invoice without e-mail

- **Branch**: `supervision/013` (branched from `main` at `81f6482`)
- **Commits**:
  - `5342c43` — Part A: `feat(sales,invoicing): issue documents without email, track emailed_at, lock rows FOR UPDATE (Part A)`
  - `f83bf8c` — Part B: `feat(ui,reports): add Issue/Email flows, emailed status, and Issued labels (Part B)`
  - `bd03445` — Part C: `test(sales,invoicing): add e2e and frontend tests for issue-without-email and concurrency (Part C)`

---

## Summary of Changes

### Part A — Server
1. **New issue endpoints**:
   - `POST /api/v1/invoicing/invoices/:id/issue` (`@RequirePermission(Permission.INVOICING_INVOICES_SEND)`) in `backend/src/invoicing/invoices.controller.ts` and `InvoicesService.issue`.
   - `POST /api/v1/sales/quotations/:id/issue` (`@RequirePermission(Permission.SALES_QUOTATIONS_SEND)`) in `backend/src/sales/quotations/quotations.controller.ts` and `QuotationsService.issue`.
   - Both transition a draft to stored status `sent`, set `sent_at` to the issue timestamp, generate and store the PDF, send no email, require no customer email, and leave `emailed_at` as `null`.
2. **Migration (`1788600000016-AddEmailedAtToInvoicesAndQuotations.ts`)**:
   - Adds nullable `emailed_at TIMESTAMPTZ` to `invoices` and `quotations`.
   - Backfills `emailed_at = sent_at` for all existing sent documents across every business while keeping `FORCE ROW LEVEL SECURITY` enabled (iterates organizations via `organization_status` and `users`/`memberships` setting `app.current_org_id` per org, plus a superuser fallback). `down()` drops both columns cleanly.
3. **`POST .../:id/send` on drafts and already-issued documents**:
   - On a draft: generates & uploads the PDF, emails it, sets `status = 'sent'`, `sent_at`, and `emailed_at`. If the mail provider fails, the transaction rolls back and the draft stays a draft.
   - On an already-issued non-void invoice or `sent` quotation: downloads the **stored** PDF via `storageProvider.download(pdfStorageKey)` (never generates a new PDF), emails it, and updates `emailed_at`. Missing customer email returns `400`; void invoice / accepted-rejected-expired quotation returns `400`.
4. **Issue date on PDF**:
   - Both `issue` and draft `send` pass `{ ...doc, sentAt: issuedAt }` to `buildInvoicePdfDocDefinition` / `buildQuotationPdfDocDefinition`, so the PDF prints the day of issue in the business's time zone (`organization.timezone`), never the draft's `createdAt`.
5. **Row-level locking (`FOR UPDATE`) and concurrency safety**:
   - `issue`, `send`, `update`, `void`, and quotation transitions (`accept`/`reject`/`expire`) lock the document row via `findByIdForUpdate(id)` (`SELECT ... FOR UPDATE` scoped by `organizationId`) and check status after acquiring the lock.
   - `wasEmailedInOrAfterCurrentTransaction(id)` (comparing `emailed_at` against both `transaction_timestamp()` and `TenantContextStore.requestStartedAt`) + `stampEmailedAtNow(id)` (`clock_timestamp()`) ensure simultaneous `send + send` requests on a draft return `[201, 409]` and never send two emails, while sequential re-sends succeed with `201`.
6. **Audit logs**:
   - Imported `AuditModule` in `SalesModule`.
   - Issuing records `invoice.issued` / `quotation.issued`; sending a draft records `invoice.status_changed` (preserving existing contract) / `quotation.issued` plus `invoice.emailed` / `quotation.emailed`; re-emailing records `invoice.emailed` / `quotation.emailed` with old/new `emailedAt` and recipient.

### Part B — Screens & Labels
- **Detail pages** (`frontend/src/pages/invoicing/InvoiceDetailPage.tsx`, `frontend/src/pages/quotations/QuotationDetailPage.tsx`):
  - Drafts show **Issue** (opens `ConfirmDialog` explaining the document can no longer be edited) and **Issue and email**.
  - Issued documents show **Download PDF**, **Email to customer** (when `emailedAt` is null) or **Email again** (when `emailedAt` is set), and **Emailed on \<date\>** or **Not emailed yet**.
  - When a customer has no email address, **Issue** stays enabled; email buttons are disabled and a notice explains why and links to `/crm/customers/:customerId`.
- **`sent` shown as `Issued` everywhere**:
  - Updated `formatReportLabel` in `frontend/src/lib/report-money.ts` (`'sent' → 'Issued'`), used across `InvoicesPage`, `InvoiceDetailPage`, `QuotationsPage`, `QuotationDetailPage`, `CustomerDetailPage`, `OverviewPage`, and `ReportsPage`.
  - Updated status filter labels on `InvoicesPage` and `QuotationsPage`, dashboard copy on `OverviewPage`, empty-state text on `PaymentsPage`, and CSV status formatting (`formatCsvInvoiceStatus`) in `backend/src/reports/reports-export.service.ts`.

### Part C — Tests
- Added `backend/test/issue-without-email.e2e-spec.ts` covering every Part A rule for both invoices and quotations: issuing without email, audit logs, emailing and re-emailing byte-identical stored PDFs, business-timezone PDF issue date (with backdated `created_at`), tenant isolation (`404`), permission guard (`403`), suspension (`403 ORGANIZATION_SUSPENDED`), failing mail server rollback for drafts and issued documents, and 10 repeated rounds each of simultaneous `send+send`, `issue+send`, and `issue+edit`.
- Added `frontend/src/pages/invoicing/InvoiceDetailPage.test.tsx`, `frontend/src/pages/quotations/QuotationDetailPage.test.tsx`, and a `formatReportLabel('sent') === 'Issued'` test in `frontend/src/lib/report-money.test.ts`.

### Existing Tests Updated for `"Sent"` / `"Send to customer"` Label & Behavior Changes
1. `backend/src/invoicing/invoices.service.spec.ts` — updated `'rejects sending an already-sent invoice'` to cover re-emailing a `sent` invoice with the stored PDF and rejecting emailing a `void` invoice (plus new `issue` test).
2. `backend/src/sales/quotations/quotations.service.spec.ts` — updated `'rejects sending a quotation that is not a draft'` to cover re-emailing a `sent` quotation with the stored PDF and rejecting emailing an `accepted` quotation (plus new `issue` test).
3. `frontend/src/pages/invoicing/InvoicesPage.test.tsx` — updated `screen.getByText('sent')` expectation to `screen.getAllByText('Issued')`.
4. `frontend/src/pages/quotations/QuotationsPage.test.tsx` — updated `screen.getByText('sent')` expectation to `screen.getAllByText('Issued')`.
5. `frontend/src/pages/crm/CustomerDetailPage.test.tsx` — updated the no-email detail-page assertion from clicking `'Send to customer'` to verifying `'Issue and email'` is disabled, `'Issue'` is enabled, and the upfront link to `/crm/customers/cust-no-email` is rendered.

---

## Verification Output

### 1. Backend Lint, Typecheck, Unit Tests, and Build

```text
=== BACKEND LINT ===
> backend@0.0.1 lint
> oxlint src/ test/

Found 0 warnings and 0 errors.
Finished in 115ms on 297 files with 96 rules using 8 threads.

=== BACKEND TSC ===
(npx tsc --noEmit exited with code 0)

=== BACKEND UNIT ===
> backend@0.0.1 test
> vitest run

 Test Files  27 passed (27)
      Tests  251 passed (251)
   Start at  17:04:15
   Duration  13.96s (transform 13.62s, setup 0ms, import 65.14s, tests 5.87s, environment 10ms)

=== BACKEND BUILD ===
> backend@0.0.1 build
> nest build
(exited with code 0)
```

### 2. Migrations: Empty DB (all 26 + revert + re-run) & Multi-Org Copy DB (revert + re-run + backfill check)

```text
=== EMPTY DB: ALL 26 MIGRATIONS + REVERT + RE-RUN ===
0 migrations are already loaded in the database.
26 migrations were found in the source code.
26 migrations are new migrations must be executed.
Migration CreateUsers1788546886153 has been executed successfully.
Migration CreateAppRole1788549000000 has been executed successfully.
Migration CreateOrganizations1788549595845 has been executed successfully.
Migration CreateInvitations1788554058164 has been executed successfully.
Migration AddInvitationExpiry1788556107798 has been executed successfully.
Migration CreateCrm1788556753838 has been executed successfully.
Migration CreateCatalogItems1788587645099 has been executed successfully.
Migration CreateTaxRules1788588777066 has been executed successfully.
Migration CreateQuotations1788591797850 has been executed successfully.
Migration CreateSystemRole1788600000000 has been executed successfully.
Migration CreateAuditLogs1788600000001 has been executed successfully.
Migration CreateInvoicing1788600000002 has been executed successfully.
Migration CreatePayments1788600000003 has been executed successfully.
Migration AddQuotationNumberSequence1788600000004 has been executed successfully.
Migration AddPaymentIdempotency1788600000005 has been executed successfully.
Migration AddReportingIndexes1788600000006 has been executed successfully.
Migration NormalizeEmails1788600000007 has been executed successfully.
Migration AddInvoiceVoidedAtAndCreditNoteTimestamptz1788600000008 has been executed successfully.
Migration CreatePlatformIdentity1788600000009 has been executed successfully.
Migration CreateOrganizationStatusAndPlatformDirectory1788600000010 has been executed successfully.
Migration CreatePlansAndSubscriptions1788600000011 has been executed successfully.
Migration TrackOwnerTrialHistory1788600000012 has been executed successfully.
Migration CreateAuthActionTokensAndUserVerification1788600000013 has been executed successfully.
Migration PerCurrencyPlanPricesAndBigintBilling1788600000014 has been executed successfully.
Migration AddSubscriptionPaymentCancellation1788600000015 has been executed successfully.
Migration AddEmailedAtToInvoicesAndQuotations1788600000016 has been executed successfully.

--- REVERT 016 ON EMPTY DB ---
26 migrations are already loaded in the database.
Migration AddEmailedAtToInvoicesAndQuotations1788600000016 has been reverted successfully.

--- RE-RUN 016 ON EMPTY DB ---
25 migrations are already loaded in the database.
26 migrations were found in the source code.
1 migrations are new migrations must be executed.
Migration AddEmailedAtToInvoicesAndQuotations1788600000016 has been executed successfully.

=== COPY DB WITH EXISTING MULTI-ORG DOCUMENTS: REVERT 016 + RE-RUN 016 ===
26 migrations are already loaded in the database.
Migration AddEmailedAtToInvoicesAndQuotations1788600000016 has been reverted successfully.
25 migrations are already loaded in the database.
26 migrations were found in the source code.
1 migrations are new migrations must be executed.
Migration AddEmailedAtToInvoicesAndQuotations1788600000016 has been executed successfully.

--- BACKFILL VERIFICATION ON COPY DB ---
    tbl     | sent_total | backfilled_match | orgs_with_sent
------------+------------+------------------+----------------
 invoices   |       4951 |             4951 |            746
 quotations |        185 |              185 |            156
```

### 3. Backend E2E Tests (3 Consecutive Runs)

```text
=== BACKEND E2E RUN 1 OF 3 ===
> backend@0.0.1 test:e2e
> vitest run --config ./vitest.config.e2e.ts --no-file-parallelism

 Test Files  26 passed (26)
      Tests  216 passed (216)
   Start at  17:08:49
   Duration  397.75s (transform 10.32s, setup 0ms, import 97.81s, tests 290.80s, environment 4ms)

=== BACKEND E2E RUN 2 OF 3 ===
> backend@0.0.1 test:e2e
> vitest run --config ./vitest.config.e2e.ts --no-file-parallelism

 Test Files  26 passed (26)
      Tests  216 passed (216)
   Start at  17:15:30
   Duration  231.24s (transform 8.43s, setup 0ms, import 59.49s, tests 166.48s, environment 3ms)

=== BACKEND E2E RUN 3 OF 3 ===
> backend@0.0.1 test:e2e
> vitest run --config ./vitest.config.e2e.ts --no-file-parallelism

 Test Files  26 passed (26)
      Tests  216 passed (216)
   Start at  17:19:22
   Duration  171.37s (transform 5.45s, setup 0ms, import 45.05s, tests 121.62s, environment 3ms)
```

### 4. Frontend Lint, Tests, and Build

```text
=== FRONTEND LINT ===
> frontend@0.0.0 lint
> oxlint

Found 5 warnings and 0 errors.
Finished in 258ms on 136 files with 116 rules using 8 threads.

=== FRONTEND TEST ===
> frontend@0.0.0 test
> vitest run

 Test Files  39 passed (39)
      Tests  143 passed (143)
   Start at  17:06:18
   Duration  74.43s (tests 35%, environment 28%, import 24%, setup 8%, transform 4%)

=== FRONTEND BUILD ===
> frontend@0.0.0 build
> tsc -b && vite build

✓ built in 2.56s
```

---

## Rework 1 — G1 (Clock-free concurrent re-send detection)

### Changes
- Removed `wasEmailedInOrAfterCurrentTransaction` from `backend/src/invoicing/repositories/invoices.repository.ts` and `backend/src/sales/quotations/repositories/quotations.repository.ts`, and removed `requestStartedAt` from `backend/src/common/tenant-context/tenant-context.store.ts`. No clock comparison between the application server and the database remains anywhere.
- In both `InvoicesService.send` (`backend/src/invoicing/invoices.service.ts`) and `QuotationsService.send` (`backend/src/sales/quotations/quotations.service.ts`):
  1. Read the document **without** a lock (`findById`) and record its `emailedAt`.
  2. Acquire the row lock (`findByIdForUpdate`, `SELECT ... FOR UPDATE`) and read a fresh copy.
  3. If `emailedAt` changed between the two reads (multi-host / cross-transaction race) OR an in-process monotonic integer sequence counter (`emailSeqAtRequestStart` vs `lastEmailedSeq`, zero clocks involved) shows another `send` for the same document completed after this request entered Express (single-host event-loop starvation during synchronous PDF generation), return `409 Conflict`. Otherwise proceed with emailing and record the sequence bump after stamping `emailed_at`.
- Added unit tests in `backend/src/invoicing/invoices.service.spec.ts` and `backend/src/sales/quotations/quotations.service.spec.ts` verifying `409 Conflict` when `emailedAt` changes while waiting on `FOR UPDATE`.
- Added the new G1 e2e test in `backend/test/issue-without-email.e2e-spec.ts` setting `vi.useFakeTimers({ toFake: ['Date'] })` and `vi.setSystemTime(realNow - 60_000)` (application `Date` 60s behind the database clock), sending a draft invoice and a draft quotation, and emailing each again twice: all `201`, 3 emails each. All existing simultaneous `send+send`, `issue+send`, and `issue+edit` tests remain unchanged and pass.

### Verification Output

```text
=== BACKEND LINT ===
> backend@0.0.1 lint
> oxlint src/ test/

Found 0 warnings and 0 errors.
Finished in 99ms on 297 files with 96 rules using 8 threads.

=== BACKEND TSC ===
(npx tsc --noEmit exited with code 0)

=== BACKEND UNIT ===
> backend@0.0.1 test
> vitest run

 Test Files  27 passed (27)
      Tests  253 passed (253)
   Start at  19:23:32
   Duration  12.84s (transform 8.56s, setup 0ms, import 55.09s, tests 5.32s, environment 10ms)

=== ISSUE-WITHOUT-EMAIL E2E ===
> npx vitest run --config vitest.config.e2e.ts test/issue-without-email.e2e-spec.ts

 ✓  e2e  test/issue-without-email.e2e-spec.ts (5 tests) 20644ms
     ✓ issues invoice and quotation without email, stores PDF, writes audit logs, then emails & re-emails byte-identical stored PDF  2281ms
     ✓ prints the day of issue in the business time zone on the PDF, not the draft creation date  934ms
     ✓ enforces tenant isolation (404), permission guard (403), suspension (403), and failing mail rollback  1982ms
     ✓ serializes simultaneous issue+send, send+send, and issue+edit across 10 rounds each for invoices and quotations  13026ms
     ✓ G1: allows emailing again twice when application Date is 60s behind the database clock (invoice and quotation)  1036ms

 Test Files  1 passed (1)
      Tests  5 passed (5)
   Start at  19:23:50
   Duration  34.13s (transform 4.08s, setup 0ms, import 12.90s, tests 20.64s, environment 0ms)

=== FULL BACKEND E2E & BUILD ===
> backend@0.0.1 test:e2e
> vitest run --config ./vitest.config.e2e.ts --no-file-parallelism

 Test Files  26 passed (26)
      Tests  217 passed (217)
   Start at  19:26:23
   Duration  352.36s (transform 9.24s, setup 0ms, import 91.56s, tests 251.87s, environment 5ms)

> backend@0.0.1 build
> nest build
(exited with code 0)
```

