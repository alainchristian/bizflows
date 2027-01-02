# Report 016 — Show new customer answers on the dashboard

- **Branch**: `supervision/016` (branched from `main` at `7303c43`)
- **Commits**:
  - `7201fe1` — Part A: `feat(sales): track and list unseen customer quotation answers with mark-seen endpoints (Part A)`
  - `f932b7a` — Part B: `feat(ui): add Customer answers block to dashboard with mark-seen controls (Part B)`
  - `0af7db1` — Part C: `test(sales,ui): add e2e and frontend tests for unseen customer answers on dashboard (Part C)`

---

## Summary of Changes

### Part A — Server
- **Migration (`backend/src/database/migrations/1788600000019-AddQuotationResponseSeenFields.ts`)**:
  - Adds nullable `response_seen_at TIMESTAMPTZ` and `response_seen_by_user_id uuid` (FK to `users(id) ON DELETE RESTRICT`) to `quotations`, plus partial index `IDX_quotations_unseen_share_responses` on `(organization_id, responded_at DESC, id DESC) WHERE response_source = 'share_link' AND response_seen_at IS NULL AND status IN ('accepted', 'rejected')`.
  - Pre-existing share-link answers have `response_seen_at IS NULL` and count as new; staff answers (`response_source = 'staff'`) are never listed as new. `down()` cleanly drops the index, FK constraint, and both columns.
- **Unseen Answers & Mark-Seen Endpoints (`QuotationsController`, `QuotationsService`, `QuotationsRepository`)**:
  - `GET /api/v1/sales/quotations/unseen-answers` (`@RequirePermission(Permission.SALES_QUOTATIONS_VIEW)`):
    - Returns `{ totalCount, canMarkSeen, items }` where `items` holds at most 20 unseen share-link answers ordered newest-first (`responded_at DESC, id DESC`), each with `quotationId`, `quotationNumber`, `customerName`, `outcome` (`'accepted' | 'declined'`), `responderName`, `reason`, `respondedAt`, `totalAmount`, and `currencyCode`.
    - `canMarkSeen` is computed server-side from `roleHasPermission(membership.role, Permission.SALES_QUOTATIONS_MANAGE)`.
    - Available when reading is allowed (including read-only and suspended businesses).
  - `POST /api/v1/sales/quotations/:id/mark-response-seen` (`@RequirePermission(Permission.SALES_QUOTATIONS_MANAGE)`, `200 OK`):
    - Locks the quotation `FOR UPDATE` (`404` for missing/foreign business; `409` for unanswered or staff-answered quotations).
    - Atomically stamps `response_seen_at = now(), response_seen_by_user_id = actorUserId` only `WHERE response_seen_at IS NULL`, keeping the first seen timestamp and user on repeated or simultaneous calls and changing nothing else on the quotation.
  - `POST /api/v1/sales/quotations/unseen-answers/mark-all-seen` (`@RequirePermission(Permission.SALES_QUOTATIONS_MANAGE)`, `200 OK`):
    - Accepts `MarkAllAnswersSeenDto { upToQuotationId }` (`404` for missing/foreign business; `409` for unanswered or staff-answered quotations).
    - Updates unseen share-link answers directly inside PostgreSQL using `(q.responded_at, q.id) <= (ref.responded_at, ref.id)` (preserving full PostgreSQL microsecond precision with no JS `Date` clock/rounding drift), so any answer arriving after the newest shown row stays unseen.
    - Both write endpoints automatically enforce suspended (`403 ORGANIZATION_SUSPENDED`) and read-only (`403 SUBSCRIPTION_REQUIRED`) guards via `OrganizationContextGuard`.

### Part B — Screens
- **`CustomerAnswersCard` (`frontend/src/components/CustomerAnswersCard.tsx`, `frontend/src/pages/OverviewPage.tsx`, `frontend/src/features/quotations/api.ts`)**:
  - Rendered on both `OwnerAdminDashboard` and `MemberDashboard` (keyed by `currentOrganizationId`).
  - Displays `"Customer answers"` with total count badge, quotation links (`/quotations/:id`), `"Accepted"` / `"Declined"` badges (never `"Rejected"`), responder name, optional reason (with `break-words` wrapping for 375 px screens), and timestamps formatted in the business's time zone (`formatUtcDateTime`).
  - Shows only `"No new customer answers."` with no action buttons when empty; hides `"Mark as seen"` and `"Mark all as seen"` when `canMarkSeen` is `false`.
  - Refreshes on dashboard mount (`refetchOnMount: 'always'`), tab visibility (`refetchOnWindowFocus: 'always'`), and window focus (`window.addEventListener('focus', ...)`), with no `keepPreviousData` so switching business never flashes the previous business's answers.
  - Opening a quotation detail page does not mark it seen.

### Part C — Tests
- Added `backend/test/unseen-customer-answers.e2e-spec.ts` covering: share-link answers listed newest-first, staff answers excluded, mark-one business-wide without altering other fields, repeated & simultaneous marking keeping first seen time/user, mark-all with an answer arriving in between staying new, 404 across businesses, 409 for draft/sent/staff quotations, permissions (`403` and `canMarkSeen: false`), read-only and suspended rules (read 200, write 403), and >20 unseen answers (23 total, 20 returned, all 23 marked seen).
- Added `frontend/src/components/CustomerAnswersCard.test.tsx` and updated `frontend/src/pages/OverviewPage.test.tsx` covering empty state, count/links/Declined label/business-timezone formatting, mark one & mark all, hidden buttons when `canMarkSeen: false`, window-focus refresh, and business switch with no flash.

---

## Verification Output

### 1. Backend Lint, Typecheck, Unit Tests, and Build

```text
=== BACKEND LINT ===
> backend@0.0.1 lint
> oxlint src/ test/

Found 0 warnings and 0 errors.
Finished in 87ms on 314 files with 96 rules using 8 threads.

=== BACKEND TSC ===
tsc exit: 0

=== BACKEND UNIT ===
> backend@0.0.1 test
> vitest run

 Test Files  27 passed (27)
      Tests  253 passed (253)
   Start at  11:19:19
   Duration  7.64s (transform 5.30s, setup 0ms, import 32.70s, tests 2.30s, environment 7ms)

=== BACKEND BUILD ===
> backend@0.0.1 build
> nest build
build exit: 0
```

### 2. Migrations: Empty DB (all 29 + revert + re-run) & Copy DB with Existing Data (revert + re-run)

```text
Created bizflow_empty_016 and bizflow_copy_016 (template bizflow_test)
=== EMPTY DB: RUN ALL 29 MIGRATIONS ===
29 migrations were found in the source code.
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
Migration CreateDocumentShareLinks1788600000017 has been executed successfully.
Migration AddQuotationResponseFields1788600000018 has been executed successfully.
Migration AddQuotationResponseSeenFields1788600000019 has been executed successfully.

=== EMPTY DB: REVERT LATEST ===
Migration AddQuotationResponseSeenFields1788600000019 has been reverted successfully.

=== EMPTY DB: RE-RUN LATEST ===
29 migrations were found in the source code.
Migration AddQuotationResponseSeenFields1788600000019 has been executed successfully.

=== COPY DB (EXISTING DATA): REVERT LATEST ===
Migration AddQuotationResponseSeenFields1788600000019 has been reverted successfully.

=== COPY DB (EXISTING DATA): RE-RUN LATEST ===
29 migrations were found in the source code.
Migration AddQuotationResponseSeenFields1788600000019 has been executed successfully.
Dropped temporary verification databases
```

### 3. Backend E2E Tests (3 Consecutive Runs)

```text
=== BACKEND E2E RUN 1 OF 3 ===
> backend@0.0.1 test:e2e
> vitest run --config ./vitest.config.e2e.ts --no-file-parallelism

 Test Files  29 passed (29)
      Tests  231 passed (231)
   Start at  11:22:51
   Duration  255.77s (transform 6.06s, setup 0ms, import 68.28s, tests 180.34s, environment 10ms)

=== BACKEND E2E RUN 2 OF 3 ===
> backend@0.0.1 test:e2e
> vitest run --config ./vitest.config.e2e.ts --no-file-parallelism

 Test Files  29 passed (29)
      Tests  231 passed (231)
   Start at  11:27:09
   Duration  220.69s (transform 4.47s, setup 0ms, import 57.51s, tests 157.01s, environment 3ms)

=== BACKEND E2E RUN 3 OF 3 ===
> backend@0.0.1 test:e2e
> vitest run --config ./vitest.config.e2e.ts --no-file-parallelism

 Test Files  29 passed (29)
      Tests  231 passed (231)
   Start at  11:30:54
   Duration  213.69s (transform 4.14s, setup 0ms, import 60.03s, tests 147.08s, environment 4ms)
```

### 4. Frontend Lint, Unit/Component Tests, and Build

```text
=== FRONTEND LINT ===
> frontend@0.0.0 lint
> oxlint

Found 5 warnings and 0 errors.

=== FRONTEND TEST ===
> frontend@0.0.0 test
> vitest run

 Test Files  43 passed (43)
      Tests  165 passed (165)
   Start at  11:20:06
   Duration  45.67s (tests 33%, environment 33%, import 25%, setup 6%, transform 3%)

=== FRONTEND BUILD ===
> frontend@0.0.0 build
> tsc -b && vite build

✓ built in 1.32s
```
