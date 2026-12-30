# Report 015 — Customer accepts or declines a quotation from the share link

- **Branch**: `supervision/015` (branched from `main` at `f3f2fb6`)
- **Commits**:
  - `9b9fb4f` — Part A: `feat(document-sharing,sales): allow customers to accept or decline quotations via share link (Part A)`
  - `340d59e` — Part B: `feat(ui): add public quotation accept/decline flow, response attribution, and outer theme fix (Part B)`
  - `ab3917e` — Part C: `test(document-sharing,sales): add e2e and frontend tests for quotation share-link responses (Part C)`

---

## Summary of Changes

### Part A — Server
- **Migration (`backend/src/database/migrations/1788600000018-AddQuotationResponseFields.ts`)**:
  - Creates enum `quotation_response_source_enum` (`'staff'`, `'share_link'`) and adds nullable columns `response_source`, `responder_name` (`varchar(100)`), and `response_reason` (`varchar(500)`) to `quotations`. Existing quotations answered before this migration remain valid with these columns `NULL`. `down()` drops all three columns and the enum cleanly.
- **Public Accept & Decline Endpoints (`PublicDocumentsController`, `DocumentShareLinksService`)**:
  - `POST /api/v1/public/documents/:token/accept` (`200 OK`) and `POST /api/v1/public/documents/:token/decline` (`200 OK`), covered by the existing `publicShare` per-IP rate limiter and `PublicDocumentHeadersMiddleware` (`Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex`).
  - Input validation (`AcceptPublicQuotationDto`, `DeclinePublicQuotationDto`): `responderName` required, space-trimmed, 2–100 chars; optional `reason` on decline up to 500 chars; custom `NoControlCharactersConstraint` rejects all ASCII control characters (`0x00`–`0x1F`, `0x7F`, including NUL) with `400` (never `500`), without stripping edge control chars prior to validation.
  - **Row-level locking & concurrency safety**:
    - Resolves the token hash via `document_share_link_lookups` on `bizflow_app` with full RLS intact (no `bizflow_system`, no disabled RLS). Refuses invoice tokens with `409`.
    - Acquires `FOR UPDATE` on the quotation row (`quotationsService.lockForUpdate`), then **after acquiring the lock**:
      1. Re-checks `document_share_link_lookups` (`isLookupHashActive(tokenHash)`) — closing any race with concurrent link revocation (`DELETE .../share-link` also locks the quotation row `FOR UPDATE`). Once switching off has succeeded, no answer through that link is accepted (`404`).
      2. Re-checks organization suspension (`404`, identical to unknown/malformed/revoked tokens).
      3. Checks read-only (expired) subscription (`409`).
      4. Checks `quotation.status === 'sent'` (`409` for draft, accepted, rejected, expired).
      5. Compares `quotation.validUntil` against today's date in the business's IANA time zone computed solely from PostgreSQL `SELECT now() AS db_now` (`formatDateInTimezone(dbNow, org.timezone)` — never comparing app server clock with DB clock). Past `validUntil` returns `409` and leaves stored `status` unchanged as `'sent'` (no scheduler added).
  - **Response attribution & audit**:
    - Share-link answers store `status`, `respondedAt = dbNow`, `responseSource = 'share_link'`, `responderName`, and `responseReason` (on decline) via `QuotationsService.recordShareLinkResponse`, and write an audit log (`quotation.accepted` / `quotation.rejected`) with `actorUserId: null` and the typed `responderName` (and `responseReason` if present), never logging the token.
    - Staff `POST /api/v1/sales/quotations/:id/accept` and `/reject` keep `@RequirePermission(Permission.SALES_QUOTATIONS_MANAGE)`, store `responseSource = 'staff'`, and write an audit entry with `actorUserId: user.sub`.
  - **Public quotation JSON**:
    - Adds only `canRespond` (`boolean`), `respondedAt` (`YYYY-MM-DD` in business time zone or `null`), and `responseOutcome` (`'accepted' | 'declined' | null`). Never returns `responderName`, `responseReason`, or `responseSource`.

### Part B — Screens
- **Public document page (`frontend/src/pages/public/PublicDocumentPage.tsx`, `frontend/src/features/document-sharing/api.ts`)**:
  - Shows **Accept** and **Decline** buttons when `doc.canRespond` is true, each opening an accessible Radix `Dialog` showing quotation number, total, an explicit statement that the answer cannot be changed once submitted, required name input, and optional reason input (on decline).
  - Disables buttons while sending, updates immediately on success to show the outcome and date, and on `409` closes the dialog, shows what happened, and reloads the document.
  - When `validUntil` has passed (`status === 'sent'` and `!canRespond`), displays a notice that the quotation is no longer open and to contact the business while keeping **Download PDF**.
  - All requests bypass `apiRequest` so no `Authorization` or `X-Organization-Id` headers are sent.
- **Quotation detail page (`frontend/src/pages/quotations/QuotationDetailPage.tsx`, `frontend/src/lib/report-money.ts`)**:
  - Displays `"Accepted by <name> via share link on <YYYY-MM-DD HH:mm>"` (or `"Declined by <name> via share link on <YYYY-MM-DD HH:mm>"` with `"Reason: <reason>"`) in the business's time zone, and `"Accepted/Declined (recorded by staff) on <YYYY-MM-DD HH:mm>"` for staff answers.
- **REVIEW-014 note fix (`frontend/src/components/AppThemeShell.tsx`, `frontend/src/lib/device-theme.ts`, `frontend/src/main.tsx`)**:
  - Moved `<BrowserRouter>` above `<AppThemeShell>` so on `/d/:token` the outermost Radix `<Theme>` and `document.documentElement` follow `prefers-color-scheme` directly — with no outer `.dark` class wrapping `/d/:token` even when the app's persisted theme is `'dark'` — without changing or saving `useThemeStore`.

### Part C — Tests
- Added `backend/test/quotation-share-response.e2e-spec.ts` covering every Part A & Part C rule: accept/decline lifecycle, hidden name/reason on public JSON, staff & link attribution and audit logs (without token), idempotent single conversion of accepted quotation to invoice, 400 validation (missing/short/over-long/NUL/control chars), 409 refusals (draft, already answered, past `validUntil`, read-only org while viewing still 200, invoice token), `validUntil === today` accepted in a business timezone whose calendar date differs from UTC, identical 404 across suspended/unknown/malformed/switched-off tokens, 5 repeated concurrency rounds each for `accept+accept`, `accept+decline`, `public vs staff`, and `public vs revoke`, and `429` rate limit on both `/accept` and `/decline`.
- Updated `backend/test/document-share-links.e2e-spec.ts` expected `PublicQuotationResponse` keys and `backend/vitest.config.e2e.ts` default `PUBLIC_SHARE_THROTTLE_LIMIT`.
- Added frontend tests in `frontend/src/components/AppThemeShell.test.tsx`, `frontend/src/pages/public/PublicDocumentPage.test.tsx`, and `frontend/src/pages/quotations/QuotationDetailPage.test.tsx`.

---

## Verification Output

### 1. Backend Lint, Typecheck, Unit Tests, and Build

```text
=== BACKEND LINT ===
> backend@0.0.1 lint
> oxlint src/ test/

Found 0 warnings and 0 errors.
Finished in 105ms on 311 files with 96 rules using 8 threads.

=== BACKEND TSC ===
tsc exit: 0

=== BACKEND UNIT ===
> backend@0.0.1 test
> vitest run

 Test Files  27 passed (27)
      Tests  253 passed (253)
   Start at  22:46:41
   Duration  9.30s (transform 7.73s, setup 0ms, import 39.16s, tests 3.65s, environment 8ms)

=== BACKEND BUILD ===
> backend@0.0.1 build
> nest build
build exit: 0
```

### 2. Migrations: Empty DB (all 28 + revert + re-run) & Copy DB with Existing Data (revert + re-run)

```text
Created bizflow_empty_015 and bizflow_copy_015 (template bizflow_test)
=== EMPTY DB: RUN ALL 28 MIGRATIONS ===
28 migrations were found in the source code.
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

=== EMPTY DB: REVERT LATEST ===
Migration AddQuotationResponseFields1788600000018 has been reverted successfully.

=== EMPTY DB: RE-RUN LATEST ===
28 migrations were found in the source code.
Migration AddQuotationResponseFields1788600000018 has been executed successfully.

=== COPY DB (EXISTING DATA): REVERT LATEST ===
Migration AddQuotationResponseFields1788600000018 has been reverted successfully.

=== COPY DB (EXISTING DATA): RE-RUN LATEST ===
28 migrations were found in the source code.
Migration AddQuotationResponseFields1788600000018 has been executed successfully.
Dropped temporary verification databases
```

### 3. Backend E2E Tests (3 Consecutive Runs)

```text
=== BACKEND E2E RUN 1 OF 3 ===
> backend@0.0.1 test:e2e
> vitest run --config ./vitest.config.e2e.ts --no-file-parallelism

 Test Files  28 passed (28)
      Tests  227 passed (227)
   Start at  22:49:24
   Duration  187.84s (transform 5.61s, setup 0ms, import 51.32s, tests 131.46s, environment 3ms)

=== BACKEND E2E RUN 2 OF 3 ===
> backend@0.0.1 test:e2e
> vitest run --config ./vitest.config.e2e.ts --no-file-parallelism

 Test Files  28 passed (28)
      Tests  227 passed (227)
   Start at  22:52:33
   Duration  218.00s (transform 5.53s, setup 0ms, import 56.20s, tests 156.16s, environment 3ms)

=== BACKEND E2E RUN 3 OF 3 ===
> backend@0.0.1 test:e2e
> vitest run --config ./vitest.config.e2e.ts --no-file-parallelism

 Test Files  28 passed (28)
      Tests  227 passed (227)
   Start at  22:56:12
   Duration  220.64s (transform 4.51s, setup 0ms, import 52.39s, tests 162.69s, environment 3ms)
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

 Test Files  42 passed (42)
      Tests  159 passed (159)
   Start at  22:47:43
   Duration  47.43s (tests 39%, environment 29%, import 22%, setup 5%, transform 4%)

=== FRONTEND BUILD ===
> frontend@0.0.0 build
> tsc -b && vite build

✓ built in 2.70s
```

---

## Rework 1 (REVIEW-015 G1–G4)

### Changes
- **G1 & G2 — Unicode name/reason validation & unpaired surrogate rejection** (`backend/src/document-sharing/dto/respond-public-quotation.dto.ts`, `frontend/src/pages/public/PublicDocumentPage.tsx`):
  - Trims all Unicode space separators (`\p{Zs}`), `U+200B`, and `U+FEFF` at the edges without stripping ASCII controls prior to validation.
  - Requires `responderName` to contain at least two letters or numbers in any script (`[\p{L}\p{N}]`), rejecting invisible/punctuation-only names with `400` on both server and screen.
  - Rejects ASCII C0 controls (`U+0000`–`U+001F`), DEL (`U+007F`), C1 controls (`U+0080`–`U+009F`), bidirectional override/isolate controls (`U+202A`–`U+202E`, `U+2066`–`U+2069`), and unpaired UTF-16 surrogates (`U+D800`–`U+DFFF` not forming a valid pair) in both `responderName` and `reason` with `400` (never `500`), while preserving `U+200C` (ZWNJ) and `U+200D` (ZWJ) inside names.
- **G3 — Link switched off while public page is open** (`frontend/src/pages/public/PublicDocumentPage.tsx`):
  - On a `404` response from `POST /accept` or `POST /decline`, closes the confirmation dialog and transitions the page to the `"Document not found"` state (removing Accept/Decline buttons).
- **G4 — Consistent `"Declined"` wording on public badge** (`frontend/src/pages/public/PublicDocumentPage.tsx`):
  - Maps quotation status `'rejected'` to `"Declined"` in `getStatusDisplay` so the badge matches `"Quotation declined on ..."`.
- **Tests added**:
  - `backend/test/quotation-share-response.e2e-spec.ts`: verifies every G1 and G2 input returns `400` while the quotation remains `'sent'`, and verifies a two-character non-Latin name (`"李明"`) with surrounding Unicode spaces and a name containing `U+200C` (ZWNJ) are both accepted (`200`).
  - `frontend/src/pages/public/PublicDocumentPage.test.tsx`: verifies G3 (404 from POST closes dialog and renders `"Document not found"`), G4 (`"Declined"` badge, never `"Rejected"`), and G1 client-side rejection of invisible Unicode-space names.

### Verification Output

```text
=== BACKEND LINT ===
> backend@0.0.1 lint
> oxlint src/ test/

Found 0 warnings and 0 errors.
Finished in 77ms on 311 files with 96 rules using 8 threads.

=== BACKEND TSC ===
tsc exit: 0

=== BACKEND UNIT ===
> backend@0.0.1 test
> vitest run

 Test Files  27 passed (27)
      Tests  253 passed (253)
   Start at  23:32:12
   Duration  10.42s (transform 9.95s, setup 0ms, import 44.53s, tests 4.04s, environment 15ms)

=== BACKEND BUILD ===
> backend@0.0.1 build
> nest build
build exit: 0

=== BACKEND E2E RUN 1 OF 3 ===
> backend@0.0.1 test:e2e
> vitest run --config ./vitest.config.e2e.ts --no-file-parallelism

 Test Files  28 passed (28)
      Tests  227 passed (227)
   Start at  23:34:24
   Duration  227.77s (transform 6.04s, setup 0ms, import 59.10s, tests 162.74s, environment 3ms)

=== BACKEND E2E RUN 2 OF 3 ===
> backend@0.0.1 test:e2e
> vitest run --config ./vitest.config.e2e.ts --no-file-parallelism

 Test Files  28 passed (28)
      Tests  227 passed (227)
   Start at  23:38:14
   Duration  232.81s (transform 5.64s, setup 0ms, import 60.76s, tests 165.92s, environment 3ms)

=== BACKEND E2E RUN 3 OF 3 ===
> backend@0.0.1 test:e2e
> vitest run --config ./vitest.config.e2e.ts --no-file-parallelism

 Test Files  28 passed (28)
      Tests  227 passed (227)
   Start at  23:42:08
   Duration  232.44s (transform 5.55s, setup 0ms, import 58.39s, tests 167.90s, environment 3ms)

=== FRONTEND LINT ===
> frontend@0.0.0 lint
> oxlint

Found 5 warnings and 0 errors.

=== FRONTEND TEST ===
> frontend@0.0.0 test
> vitest run

 Test Files  42 passed (42)
      Tests  161 passed (161)
   Start at  23:32:43
   Duration  59.60s (import 36%, tests 32%, environment 23%, setup 6%, transform 3%)

=== FRONTEND BUILD ===
> frontend@0.0.0 build
> tsc -b && vite build

✓ built in 8.98s
```
