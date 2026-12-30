# Report 014 — Secure link to share a quotation or invoice

- **Branch**: `supervision/014` (branched from `main` at `39c6292`)
- **Commits**:
  - `34ff174` — Part A: `feat(document-sharing): add secure document share links and public endpoints (Part A)`
  - `8d4e5f9` — Part B: `feat(ui): add share link controls, public document page, and remove payment link UI (Part B)`
  - `f752e39` — Part C: `test(document-sharing): add e2e and frontend tests for share links and public document page (Part C)`

---

## Public Lookup Design (RLS-Safe, No `bizflow_system`, No Disabled RLS)

To resolve an unauthenticated public token to its owning business **without** using the `bizflow_system` connection, **without** disabling or bypassing RLS, and **without** ever exposing raw tokens outside single-tenant RLS:

1. **Two RLS-enforced tables** (`1788600000017-CreateDocumentShareLinks.ts`):
   - `document_share_links`:
     - Stores `id`, `organization_id`, `document_type` (`'invoice' | 'quotation'`), `document_id`, `token_hash` (SHA-256 hex, `UNIQUE`), `token` (nullable raw base64url token, cleared to `NULL` on revoke), `created_by_user_id`, `created_at`, `revoked_at`.
     - Enforces at most one active link per document at the database level via partial unique index `UQ_document_share_links_active_doc` on `(organization_id, document_type, document_id) WHERE revoked_at IS NULL`.
     - Protected by `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY` with a strict single-tenant policy (`organization_id::text = current_setting('app.current_org_id', true)`). Raw tokens exist **only** in this table.
   - `document_share_link_lookups`:
     - Stores **only** `(share_link_id, token_hash, organization_id, document_type, document_id)` — **never** the raw token. Rows exist only while the corresponding share link is active (deleted atomically when revoked).
     - Protected by `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY`:
       - `SELECT` policy for `bizflow_app`: allows a row only when `"token_hash" = NULLIF(current_setting('app.share_token_hash', true), '')` **or** `"organization_id"::text = current_setting('app.current_org_id', true)`.
       - `INSERT` / `UPDATE` / `DELETE` policies for `bizflow_app`: strictly require `"organization_id"::text = current_setting('app.current_org_id', true)`.
2. **Public request execution flow (single `bizflow_app` transaction)**:
   - Public routes (`/api/v1/public/documents/:token` and `/api/v1/public/documents/:token/pdf`) run through the standard `TenantContextMiddleware` (lazy `QueryRunner` on the default `bizflow_app` `DataSource` with `NOBYPASSRLS`) — never `bizflow_system`.
   - Format validation (`/^[A-Za-z0-9_-]{43}$/`) rejects malformed tokens with `404` before acquiring a database connection.
   - For well-formed tokens, the service computes `SHA-256(token)`, opens the request's transaction, runs `SELECT set_config('app.share_token_hash', $1, true)`, and queries `document_share_link_lookups WHERE token_hash = $1 LIMIT 1`. RLS exposes at most the single active row matching that exact 256-bit hash.
   - If found, the service calls `tenantContext.setOrganizationId(row.organizationId)` (`SELECT set_config('app.current_org_id', $1, true)`), scoping every subsequent query (`organization_status`, `organizations`, `invoices`/`quotations`, `customers`, `payments`, `credit_notes`) to that single business under full PostgreSQL RLS.
   - Suspension check (`getOrganizationStatus`) runs immediately under that org context; suspended businesses return the exact same `404` as malformed, unknown, and switched-off tokens. Read-only (expired) businesses are not blocked, so their existing share links keep working.

---

## Summary of Changes

### Part A — Server
- **Migration (`backend/src/database/migrations/1788600000017-CreateDocumentShareLinks.ts`)**: Creates `document_share_type_enum`, `document_share_links`, and `document_share_link_lookups` with `ENABLE`/`FORCE ROW LEVEL SECURITY`, policies, and partial unique index. `down()` cleanly drops all policies, indexes, tables, and enum.
- **Document Sharing Module (`backend/src/document-sharing/`)**:
  - **Management endpoints** (`DocumentShareLinksController`):
    - `GET /api/v1/invoicing/invoices/:id/share-link` (`INVOICING_INVOICES_VIEW`)
    - `POST /api/v1/invoicing/invoices/:id/share-link` (`INVOICING_INVOICES_SEND` + `EmailVerifiedGuard`)
    - `DELETE /api/v1/invoicing/invoices/:id/share-link` (`INVOICING_INVOICES_SEND`)
    - `GET /api/v1/sales/quotations/:id/share-link` (`SALES_QUOTATIONS_VIEW`)
    - `POST /api/v1/sales/quotations/:id/share-link` (`SALES_QUOTATIONS_SEND` + `EmailVerifiedGuard`)
    - `DELETE /api/v1/sales/quotations/:id/share-link` (`SALES_QUOTATIONS_SEND`)
  - Locks the parent invoice/quotation row `FOR UPDATE` before creating or revoking so simultaneous creates serialize cleanly to one active link. Refuses drafts and void invoices (`400`).
  - Tokens are 256 random bits (`crypto.randomBytes(32).toString('base64url')`), never derived from IDs or numbers. Links are built from `APP_BASE_URL` (`${APP_BASE_URL}/d/${token}`).
  - Audit entries (`invoice.share_link_created`, `invoice.share_link_revoked`, `quotation.share_link_created`, `quotation.share_link_revoked`) record only `shareLinkId` / `revokedAt` — never the token or hash.
  - **Public endpoints** (`PublicDocumentsController`):
    - `GET /api/v1/public/documents/:token`: returns only `documentType`, `businessName`, `customerName`, `documentNumber`, `issueDate` (formatted in the business's timezone), `dueDate` (invoice) or `validUntil` (quotation), `status`, `totalAmount`, `paidAmount`, `creditedAmount`, `balanceDue` (active invoices only; omitted on void invoices and quotations), and `currency`. No IDs, emails, notes, or other documents.
    - `GET /api/v1/public/documents/:token/pdf`: streams the stored PDF bytes directly from `StorageProvider.download(pdfStorageKey)` via `StreamableFile` (never generates a new PDF; returns `404` for void invoices).
    - Dedicated `publicShare` rate limiter (`PUBLIC_SHARE_THROTTLE_TTL_MS` / `PUBLIC_SHARE_THROTTLE_LIMIT`, skipped on auth/platform-auth routes; `auth`/`refresh` skipped on public routes).
    - `PublicDocumentHeadersMiddleware` sets `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, and `X-Robots-Tag: noindex` on all public document responses (200, 404, 429).

### Part B — Screens
- **Detail pages** (`frontend/src/pages/invoicing/InvoiceDetailPage.tsx`, `frontend/src/pages/quotations/QuotationDetailPage.tsx`, `frontend/src/components/ShareLinkPanel.tsx`):
  - Added **Share link** action on issued invoices (non-draft, non-void) and issued quotations (non-draft) that creates the link if needed and shows it with **Copy link** and **Turn off link** (behind `ConfirmDialog`).
  - Removed the **Payment link** button and its banner from `InvoiceDetailPage.tsx` (leaving backend payment-link code intact).
- **Public document page** (`frontend/src/pages/public/PublicDocumentPage.tsx`, `frontend/src/features/document-sharing/api.ts`, `frontend/src/App.tsx`):
  - Mounted at `/d/:token` outside `RequireAuth`, `AppLayout`, and `AuthLayout` (no menu, no sign-in prompt).
  - Bypasses `apiRequest` and calls `fetch` directly with no `Authorization` or `X-Organization-Id` headers so it works identically whether signed out or signed in.
  - Mobile-friendly layout using the app's light/dark CSS tokens, displays all A4 fields, formats `"sent"` as `"Issued"` and `"void"` as `"Cancelled"` (hiding balance and Download PDF on voided invoices).

### Part C — Tests
- Added `backend/test/document-share-links.e2e-spec.ts` covering all Part A & Part C rules for both invoices and quotations: create/re-read/revoke/rotate lifecycle, exact public field allowlist (no IDs/emails/notes), byte-identical stored PDF streaming without calling `PdfService.generate`, live balance updates after payment and credit note, audit logs with zero token leakage, tenant isolation (`404`), permission guard (`403`), unverified email (`403 EMAIL_NOT_VERIFIED`), draft & void refusal (`400`), identical `404` responses + security headers across malformed/unknown/revoked/suspended tokens, voided invoice cancelled view with `404` PDF, expired business links still working, simultaneous create serialization, and dedicated `429` rate limit independent of auth limits.
- Added `frontend/src/pages/public/PublicDocumentPage.test.tsx` and expanded `InvoiceDetailPage.test.tsx` and `QuotationDetailPage.test.tsx` for Part B.
- Updated `frontend/src/features/organizations/SuspendedControls.test.tsx` to assert the new `Share link` button is disabled on suspended businesses (replacing the removed `Payment link` button) and mock `features/document-sharing/api.ts`.

---

## Verification Output

### 1. Backend Lint, Typecheck, Unit Tests, and Build

```text
=== BACKEND LINT ===
> backend@0.0.1 lint
> oxlint src/ test/

Found 0 warnings and 0 errors.
Finished in 113ms on 307 files with 96 rules using 8 threads.

=== BACKEND TSC ===
tsc exit: 0

=== BACKEND UNIT ===
> backend@0.0.1 test
> vitest run

 Test Files  27 passed (27)
      Tests  253 passed (253)
   Start at  20:26:51
   Duration  14.12s (transform 9.60s, setup 0ms, import 60.97s, tests 7.37s, environment 13ms)

=== BACKEND BUILD ===
> backend@0.0.1 build
> nest build
build exit: 0
```

### 2. Migrations: Empty DB (all 27 + revert + re-run) & Copy DB with Existing Data (revert + re-run)

```text
Created bizflow_empty_014 and bizflow_copy_014 (template bizflow_test)
=== EMPTY DB: RUN ALL 27 MIGRATIONS ===
27 migrations were found in the source code.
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

=== EMPTY DB: REVERT LATEST ===
Migration CreateDocumentShareLinks1788600000017 has been reverted successfully.

=== EMPTY DB: RE-RUN LATEST ===
27 migrations were found in the source code.
Migration CreateDocumentShareLinks1788600000017 has been executed successfully.

=== COPY DB (EXISTING DATA): REVERT LATEST ===
Migration CreateDocumentShareLinks1788600000017 has been reverted successfully.

=== COPY DB (EXISTING DATA): RE-RUN LATEST ===
27 migrations were found in the source code.
Migration CreateDocumentShareLinks1788600000017 has been executed successfully.
Dropped temporary verification databases
```

### 3. Backend E2E Tests (3 Consecutive Runs)

```text
=== BACKEND E2E RUN 1 OF 3 ===
> backend@0.0.1 test:e2e
> vitest run --config ./vitest.config.e2e.ts --no-file-parallelism

 Test Files  27 passed (27)
      Tests  222 passed (222)
   Start at  20:37:54
   Duration  447.45s (transform 13.47s, setup 0ms, import 118.24s, tests 318.43s, environment 7ms)

=== BACKEND E2E RUN 2 OF 3 ===
> backend@0.0.1 test:e2e
> vitest run --config ./vitest.config.e2e.ts --no-file-parallelism

 Test Files  27 passed (27)
      Tests  222 passed (222)
   Start at  20:45:25
   Duration  414.90s (transform 10.64s, setup 0ms, import 110.40s, tests 294.28s, environment 5ms)

=== BACKEND E2E RUN 3 OF 3 ===
> backend@0.0.1 test:e2e
> vitest run --config ./vitest.config.e2e.ts --no-file-parallelism

 Test Files  27 passed (27)
      Tests  222 passed (222)
   Start at  20:52:22
   Duration  407.38s (transform 11.16s, setup 0ms, import 104.25s, tests 293.42s, environment 6ms)
```

### 4. Frontend Lint, Unit/Component Tests, and Build

```text
=== FRONTEND LINT ===
> frontend@0.0.0 lint
> oxlint

Found 5 warnings and 0 errors.
Finished in 241ms on 140 files with 116 rules using 8 threads.

=== FRONTEND TEST ===
> frontend@0.0.0 test
> vitest run

 Test Files  40 passed (40)
      Tests  149 passed (149)
   Start at  20:27:47
   Duration  78.29s (tests 35%, environment 29%, import 25%, setup 7%, transform 4%)

=== FRONTEND BUILD ===
> frontend@0.0.0 build
> tsc -b && vite build

✓ built in 3.23s
```

---

## Rework 1 (REVIEW-014 G1–G4)

### Changes
- **G1 — Clipboard copy feedback & fallback** (`frontend/src/components/ShareLinkPanel.tsx`):
  - Only transitions the button to `"Copied"` after `navigator.clipboard.writeText(url)` actually resolves.
  - When `navigator.clipboard.writeText` is unavailable (e.g. plain HTTP on a network address) or rejects, keeps the button label as `"Copy link"`, displays a status message explaining automatic copy failed, and selects the URL text via `window.getSelection()` so the user can copy it manually.
  - Added `frontend/src/components/ShareLinkPanel.test.tsx` covering successful copy, missing `navigator.clipboard`, and rejected `writeText`.
- **G2 — Hide "Share link" button while an active link is shown** (`frontend/src/pages/invoicing/InvoiceDetailPage.tsx`, `frontend/src/pages/quotations/QuotationDetailPage.tsx`):
  - Rendered the `"Share link"` action button only when `!shareLink?.active`, so once a link is active and shown in `ShareLinkPanel`, no redundant no-op button remains beside it; turning the link off brings the button back.
  - Updated `InvoiceDetailPage.test.tsx` and `QuotationDetailPage.test.tsx` to assert the button hides while active and reappears after revocation.
- **G3 — Public `/d/:token` follows device color scheme without modifying app theme** (`frontend/src/pages/public/PublicDocumentPage.tsx`):
  - Added `useDeviceThemeMode()` reading `window.matchMedia('(prefers-color-scheme: dark)')` (and listening for live `change` events), wrapping the public page in `<Theme appearance={deviceMode}>` and toggling `.dark` on `document.documentElement` while mounted without reading, mutating, or persisting `useThemeStore` / `localStorage`. On unmount, `document.documentElement` is restored to the app's own theme class.
  - Added tests in `frontend/src/pages/public/PublicDocumentPage.test.tsx` verifying both `prefers-color-scheme: dark` (when app theme is `'light'`) and `prefers-color-scheme: light` (when app theme is `'dark'`), confirming `useThemeStore` and `localStorage` remain untouched.
- **G4 — Document new settings** (`backend/.env.example`, `docs/deployment.md`):
  - Added `APP_BASE_URL`, `PUBLIC_SHARE_THROTTLE_TTL_MS`, and `PUBLIC_SHARE_THROTTLE_LIMIT` to `backend/.env.example`.
  - Documented `PUBLIC_SHARE_THROTTLE_TTL_MS` and `PUBLIC_SHARE_THROTTLE_LIMIT` in `docs/deployment.md`, noted that `APP_BASE_URL` also builds public document share links (`/d/:token`), and emphasized that `TRUST_PROXY_HOPS` must be set behind a reverse proxy or all customers share one rate-limit bucket.

### Verification Output

```text
=== BACKEND LINT ===
> backend@0.0.1 lint
> oxlint src/ test/

Found 0 warnings and 0 errors.
Finished in 264ms on 307 files with 96 rules using 8 threads.

=== BACKEND TSC ===
tsc exit: 0

=== FRONTEND LINT ===
> frontend@0.0.0 lint
> oxlint

Found 5 warnings and 0 errors.
Finished in 157ms on 141 files with 116 rules using 8 threads.

=== FRONTEND TEST ===
> frontend@0.0.0 test
> vitest run

 Test Files  41 passed (41)
      Tests  153 passed (153)
   Start at  22:13:14
   Duration  72.64s (tests 36%, environment 29%, import 24%, setup 7%, transform 3%)

=== FRONTEND BUILD ===
> frontend@0.0.0 build
> tsc -b && vite build

✓ built in 12.71s
```
