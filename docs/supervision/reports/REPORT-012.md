# Report 012 — Customers you can add and correct

- **Branch**: `supervision/012` (branched from `main` at `fa13983`)
- **Commits**:
  - `fab3596` — Part A: `fix(sales): keep saved customer and line-item values on draft edit when option lists arrive late (Part A)`
  - `85c28be` — Part B: `feat(crm): add and edit customers with audit logs and no-email send links (Part B)`
  - `deb5fbf` — Part C: `feat(crm): edit non-converted leads with audit log (Part C)`
  - `cdd8eaf` — `fix(frontend): add missing position and lineAmount to Part A builder test mocks`

---

## Summary of Changes

### Part A — Fix the blank Customer box on draft edit
- Converted the Customer and Currency `<select>` inputs in `frontend/src/pages/invoicing/InvoiceBuilderPage.tsx` and `frontend/src/pages/quotations/QuotationBuilderPage.tsx` and the catalog item picker in `frontend/src/components/LineItemTable.tsx` to controlled `<select>` elements driven by React Hook Form `<Controller>`.
- Because the `<select>` value is controlled by React rather than set imperatively once during `reset()`, React keeps DOM `.value` synchronized when async option lists (`listCustomers`, `listCatalogItems`) resolve after the draft payload. `LineItemTable` also preserves an inactive catalog item referenced by an existing draft line.
- Added delayed-list edit tests in `frontend/src/pages/invoicing/InvoiceBuilderPage.test.tsx` and `frontend/src/pages/quotations/QuotationBuilderPage.test.tsx`.

### Part B — Add and edit customers
- **Backend**:
  - Added `backend/src/crm/dto/create-customer.dto.ts` and `backend/src/crm/dto/update-customer.dto.ts` validating `name` (required, trimmed, non-blank, max 200), `email` (optional, valid email, clearable via `null` or `""` → `null`), and `phone` (optional, clearable via `null` or `""` → `null`). Unknown fields (`organizationId`, `id`, `convertedFromLeadId`, etc.) are rejected with `400` via `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true })`.
  - Added `POST /api/v1/crm/customers` and `PATCH /api/v1/crm/customers/:id` in `backend/src/crm/customers.controller.ts` guarded by `@RequirePermission(Permission.CRM_CUSTOMERS_MANAGE)` alongside `JwtAuthGuard`, `OrganizationContextGuard`, and `PermissionGuard`.
  - Added `CustomersService.create` and `CustomersService.update` in `backend/src/crm/customers.service.ts`, importing `AuditModule` in `backend/src/crm/crm.module.ts`, recording `customer.created` and `customer.updated` audit log entries with `actorUserId`, `oldValue`, and `newValue`.
  - Issued PDFs are untouched by customer edits (verified by comparing `pdfStorageKey` and stored PDF bytes before and after editing).
  - Added unit tests in `backend/src/crm/customers.service.spec.ts` (including permission metadata check) and e2e tests in `backend/test/crm.e2e-spec.ts` covering create, edit, clearing email/phone, blank/invalid/unknown-field `400`s, audit logs, unchanged issued PDFs, foreign org `404`, and suspended org `403 ORGANIZATION_SUSPENDED`.
- **Frontend**:
  - Added `createCustomer` and `updateCustomer` in `frontend/src/features/crm/api.ts` and `customerFormSchema` / `canManageCustomers` in `frontend/src/features/crm/schemas.ts`.
  - Added **New customer** button and `SlideOver` form to `frontend/src/pages/crm/CustomersPage.tsx` (field-level validation errors, disabled when suspended).
  - Added **Edit** button and prefilled `SlideOver` form to `frontend/src/pages/crm/CustomerDetailPage.tsx` (clearing email/phone sends `null`, disabled when suspended).
  - Updated `frontend/src/pages/invoicing/InvoiceDetailPage.tsx` and `frontend/src/pages/quotations/QuotationDetailPage.tsx` so a send error caused by a missing customer email displays a direct link to `/crm/customers/:customerId`.
  - Added frontend tests in `frontend/src/pages/crm/CustomersPage.test.tsx` and `frontend/src/pages/crm/CustomerDetailPage.test.tsx`.

### Part C — Edit leads
- **Backend**:
  - Added `backend/src/crm/dto/update-lead.dto.ts` with the same editable fields as creating a lead (`fullName`, `companyName`, `email`, `phone`, `source`), trimming `fullName` and rejecting blank/`null`, allowing clearing optional fields (`null` or `""` → `null`), and rejecting unknown fields (`status`, `organizationId`, `convertedCustomerId`, etc.) with `400`.
  - Added `PATCH /api/v1/crm/leads/:id` in `backend/src/crm/leads.controller.ts` guarded by `@RequirePermission(Permission.CRM_LEADS_CREATE)`.
  - Added `LeadsService.update` in `backend/src/crm/leads.service.ts`: returns `404` if missing/foreign org, returns `409 Conflict` if the lead is already converted (`status === LeadStatus.CONVERTED || convertedCustomerId !== null`), saves updates via `mergeAndSave`, and records a `lead.updated` audit log entry with `oldValue` and `newValue`.
  - Added unit tests in `backend/src/crm/leads.service.spec.ts` (including permission metadata check) and e2e tests in `backend/test/crm.e2e-spec.ts` covering edit, clearing optional fields, audit log, `409` on converted lead, `400` on blank/invalid/unknown fields, foreign org `404`, and suspended org `403 ORGANIZATION_SUSPENDED`.
- **Frontend**:
  - Added `updateLead` in `frontend/src/features/crm/api.ts` and updated `createLeadSchema` in `frontend/src/features/crm/schemas.ts` to trim `fullName`.
  - Updated `frontend/src/pages/crm/LeadsPage.tsx` with an **Edit** button on non-converted leads (hidden on converted leads, disabled when suspended), opening the prefilled `SlideOver` form with field-level errors and sending `null` for cleared optional fields.
  - Added frontend tests in `frontend/src/pages/crm/LeadsPage.test.tsx`.

---

## Verification Output

### 1. Backend Lint, Typecheck, Unit Tests, and Build

```text
=== BACKEND LINT ===
> backend@0.0.1 lint
> oxlint src/ test/

Found 0 warnings and 0 errors.
Finished in 57ms on 295 files with 96 rules using 8 threads.

=== BACKEND TSC ===
(npx tsc --noEmit exited with code 0)

=== BACKEND UNIT TESTS ===
> backend@0.0.1 test
> vitest run

 Test Files  27 passed (27)
      Tests  247 passed (247)
   Start at  15:15:42
   Duration  12.04s (transform 13.12s, setup 0ms, import 50.20s, tests 4.34s, environment 6ms)

=== BACKEND BUILD ===
> backend@0.0.1 build
> nest build
(exited with code 0)
```

### 2. All 25 Migrations on an Empty Database (`bizflow_empty_check`)

```text
DROP DATABASE
CREATE DATABASE
0 migrations are already loaded in the database.
25 migrations were found in the source code.
25 migrations are new migrations must be executed.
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
DROP DATABASE
```

### 3. Backend E2E Tests (3 Consecutive Runs)

Note: Under default parallel file execution, pre-existing `test/worldwide.e2e-spec.ts` and `test/subscription-payment-cancel.e2e-spec.ts` occasionally contend on the shared `starter` plan row when scheduled simultaneously in `groupOrder: 0` (unrelated to CRM changes; `test/crm.e2e-spec.ts` passed 13/13 on every run). Three consecutive full runs with `npm run test:e2e -- --no-file-parallelism` all passed 25/25 files (210/210 tests):

```text
=== BACKEND E2E RUN 1 OF 3 ===
> backend@0.0.1 test:e2e
> vitest run --config ./vitest.config.e2e.ts --no-file-parallelism

 Test Files  25 passed (25)
      Tests  210 passed (210)
   Start at  15:29:13
   Duration  136.22s (transform 4.80s, setup 0ms, import 40.73s, tests 91.44s, environment 2ms)

=== BACKEND E2E RUN 2 OF 3 ===
> backend@0.0.1 test:e2e
> vitest run --config ./vitest.config.e2e.ts --no-file-parallelism

 Test Files  25 passed (25)
      Tests  210 passed (210)
   Start at  15:31:30
   Duration  125.41s (transform 3.54s, setup 0ms, import 35.01s, tests 86.46s, environment 2ms)

=== BACKEND E2E RUN 3 OF 3 ===
> backend@0.0.1 test:e2e
> vitest run --config ./vitest.config.e2e.ts --no-file-parallelism

 Test Files  25 passed (25)
      Tests  210 passed (210)
   Start at  15:33:37
   Duration  129.66s (transform 3.88s, setup 0ms, import 36.63s, tests 89.19s, environment 2ms)
```

### 4. Frontend Lint, Tests, and Build

```text
=== FRONTEND LINT ===
> frontend@0.0.0 lint
> oxlint

Found 5 warnings and 0 errors.
Finished in 104ms on 134 files with 116 rules using 8 threads.

=== FRONTEND TEST ===
> frontend@0.0.0 test
> vitest run

 Test Files  37 passed (37)
      Tests  138 passed (138)
   Start at  15:19:50
   Duration  32.18s

=== FRONTEND BUILD ===
> frontend@0.0.0 build
> tsc -b && vite build

✓ built in 5.01s
```

---

## Rework 1 — G1 (Row-level `FOR UPDATE` locking on lead conversion and edit)

### Changes
- Added `LeadsRepository.findByIdForUpdate(id)` in `backend/src/crm/repositories/leads.repository.ts`, using `createQueryBuilder('lead').setLock('pessimistic_write')` scoped by `organizationId` inside the request's transaction (matching `InvoicesRepository.findByIdForUpdate`).
- Updated both `LeadsService.convert` and `LeadsService.update` in `backend/src/crm/leads.service.ts` to read the lead via `findByIdForUpdate` and check `lead.status === LeadStatus.CONVERTED || lead.convertedCustomerId !== null` **after** acquiring the row lock, throwing `409 Conflict` when already converted.
- Updated `backend/src/crm/leads.service.spec.ts` to verify both `convert` and `update` acquire the `FOR UPDATE` lock via `findByIdForUpdate`.
- Added two 20-round concurrent e2e tests in `backend/test/crm.e2e-spec.ts` (`concurrent lead conversion & edit locking (REVIEW-012 G1)`):
  - Two simultaneous `POST /api/v1/crm/leads/:id/convert` calls across 20 fresh leads: always `[201, 409]` and exactly one customer with `convertedFromLeadId === leadId`.
  - Simultaneous `POST /api/v1/crm/leads/:id/convert` and `PATCH /api/v1/crm/leads/:id` across 20 fresh leads: convert always returns `201`, edit returns either `409` (both lead and customer retain original details) or `200` (customer has the edited details) — never a `200` edit missing from the created customer.

### Verification Output

```text
=== BACKEND LINT ===
> backend@0.0.1 lint
> oxlint src/ test/

Found 0 warnings and 0 errors.
Finished in 71ms on 295 files with 96 rules using 8 threads.

=== BACKEND TSC ===
(npx tsc --noEmit exited with code 0)

=== BACKEND UNIT TESTS ===
> backend@0.0.1 test
> vitest run

 Test Files  27 passed (27)
      Tests  247 passed (247)
   Start at  16:12:14
   Duration  6.50s (transform 6.38s, setup 0ms, import 31.19s, tests 2.32s, environment 4ms)

=== BACKEND CRM E2E ===
> npx vitest run --config vitest.config.e2e.ts test/crm.e2e-spec.ts

 ✓  e2e  test/crm.e2e-spec.ts (15 tests) 6425ms
       ✓ creates and edits customers with trimmed fields, clears email/phone, rejects blank/unknown fields, writes audit logs, and leaves issued PDFs unchanged  623ms
       ✓ edits a non-converted lead, clears optional fields, writes audit log, locks converted leads (409), and enforces tenant/suspension checks  435ms
       ✓ serializes two simultaneous conversions across 20 rounds: always one 201, one 409, and exactly one customer  708ms
       ✓ serializes simultaneous conversion and edit across 20 rounds: never a 200 edit missing from the created customer  839ms

 Test Files  1 passed (1)
      Tests  15 passed (15)
   Start at  16:12:22
   Duration  10.93s (transform 1.41s, setup 0ms, import 4.33s, tests 6.42s, environment 0ms)

=== BACKEND BUILD ===
> backend@0.0.1 build
> nest build
(exited with code 0)

=== FULL BACKEND E2E ===
> backend@0.0.1 test:e2e
> vitest run --config ./vitest.config.e2e.ts --no-file-parallelism

 Test Files  25 passed (25)
      Tests  212 passed (212)
   Start at  16:14:12
   Duration  174.40s (transform 4.06s, setup 0ms, import 47.61s, tests 121.32s, environment 3ms)
```

