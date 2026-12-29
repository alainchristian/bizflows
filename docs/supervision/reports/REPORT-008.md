# Report 008 — Two Onboarding Defects (Part A) and CSV Export (Step 11E, Part B)

- **Instruction:** `docs/supervision/instructions/INSTRUCTION-008.md`
- **Branch:** `supervision/008`
- **Base commit (`main`):** `5d8af82`
- **Part A commit:** `72462d7` (`fix(frontend): add regional countries/currencies and keep new organization selected (INSTRUCTION-008 Part A)`)
- **Dependencies added:** None.
- **Migrations modified:** None.

---

## Part A — Onboarding Defects (Committed Separately in `72462d7`)

### A1 — Regional Countries & Currencies (Rwanda & RWF First)
- Updated `frontend/src/features/organizations/schemas.ts`:
  - Added countries `RW, UG, TZ, BI, CD, SS, ET, ZM` with **Rwanda (`RW`)** listed first.
  - Added currencies `RWF, UGX, TZS, BIF, CDF, SSP, ETB, ZMW` with **Rwandan Franc (`RWF`)** listed first.
  - Nothing is preselected in any form (`CreateOrganizationPage`, `CatalogPage`, `InvoiceBuilderPage`, `QuotationBuilderPage` all default to `''`).
  - Verified `toPriceAmount('5000') === 500000` (integer hundredths) in `frontend/src/features/catalog/schemas.test.ts`.

### A2 — Keep Newly Created / Joined Organization Selected
- Updated `frontend/src/pages/organizations/CreateOrganizationPage.tsx`: inserts the newly created organization into the `['organizations']` React Query cache via `setQueryData` before calling `setCurrentOrganizationId(organization.id)` and invalidating `['organizations']`.
- Updated `frontend/src/pages/invitations/InvitationAcceptPage.tsx`: fetches the fresh `['organizations']` list via `queryClient.fetchQuery` before setting `currentOrganizationId` and navigating to `/account`.
- Updated `frontend/src/components/OrgSwitcher.tsx`: waits for `!isFetching` before falling back to `organizations[0].id` when `currentOrganizationId` is missing from the list, preserving stale/removed org fallback without clobbering a freshly selected organization during an in-flight refetch.
- Tests added/updated:
  - `frontend/src/pages/organizations/CreateOrganizationPage.test.tsx`: verifies RW/RWF ordering, nothing preselected, and creating a second RWF business with `['organizations']` already cached and `OrgSwitcher` mounted (keeps `org-2` selected — fails on the previous code).
  - `frontend/src/pages/invitations/InvitationAcceptPage.test.tsx`: verifies accepting an invitation with an older business list cached keeps the newly joined organization selected when navigating to `/account` with `OrgSwitcher`.
  - `frontend/src/components/OrgSwitcher.test.tsx`: verifies stale/removed organization ID still falls back to `org-1`.

---

## Part B — CSV Export (Step 11E)

### B1 — Backend API (`GET /reports/export`)
- Added `backend/src/reports/dto/report-export-query.dto.ts` (`ReportExportType`: `revenue`, `collections`, `receivables`, `receivables_aging`, `customers`, `taxes`, extending `ReportQueryDto`).
- Added `backend/src/reports/csv.util.ts` and `backend/src/reports/csv.util.spec.ts` (5 unit tests):
  - UTF-8 with BOM (`\uFEFF`), CRLF (`\r\n`), RFC 4180 quoting (commas, double-quotes, newlines, UTF-8 accents).
  - Plain 2-decimal amounts with no thousands separators (`formatCsvAmount`), UTC `YYYY-MM-DD` dates (`formatCsvDate`), and a `Currency` column.
  - Formula-injection protection: text cells starting with `=`, `+`, `-`, `@`, `\t`, or `\r` are prefixed with `'`; numeric cells are never prefixed.
- Added `backend/src/reports/reports-export.service.ts` and `backend/src/reports/reports-export.service.spec.ts` (1 unit test for mid-stream `res.destroy(err)`):
  - Reuses the exact same `ReportsRepository` queries and `ReportsService` window/asOf logic as the JSON report endpoints, reading in chunks of 200 rows and streaming all matching rows with backpressure handling (no "Top N" breakdowns).
  - Safe filenames (`bizflow-<type>-<currency>-<from>_<to>.csv` or `bizflow-<type>-<currency>-asof-<date>.csv`) with zero user-supplied free text in filenames or headers.
  - Pre-stream validation, first-chunk fetch, and audit logging happen before writing headers/first byte so pre-stream errors return normal JSON errors. Mid-stream errors call `res.destroy(err)` (never `res.end()`).
  - Records one `audit_logs` entry per export (`action: 'report.exported'`, `entityType: 'report_export'`, `actorUserId`, `type`, and filters — explicitly excluding `search` text and row data).
- Wired `@Get('export')` with `@RequirePermission(Permission.REPORTS_EXPORT)` (`reports.reports.export` — owner/admin allowed, member `403`, suspended/expired allowed) in `backend/src/reports/reports.controller.ts` and imported `AuditModule` in `backend/src/reports/reports.module.ts`.
- Added `backend/test/reports-export.e2e-spec.ts` (2 comprehensive E2E tests):
  - All 6 export types, >1 page rows (28 invoices > default pageSize 25), filters applied, CSV totals equal matching JSON report summaries, member `403` / admin `200`, cross-org isolation, suspended business `200`, audit log verification (no `search` text stored), pre-stream JSON `400` errors, formula injection (`=`, `+`, `-`, `@`, `\t`, `\r` in customer names and payment references; numeric cells unprefixed), and RFC 4180 quoting with comma, quote, newline, and accented characters.

### B2 — Frontend Export CSV UI
- Added `apiDownloadBlob` in `frontend/src/lib/api.ts`: sends `Authorization: Bearer <token>` and `X-Organization-Id` headers (never in URL), supports 401 token refresh, parses JSON error payloads into `ApiError`, and extracts filename from `Content-Disposition`.
- Added `exportReportCsv` in `frontend/src/features/reports/api.ts`.
- Updated `frontend/src/pages/reports/ReportsPage.tsx`:
  - Added `"Export CSV"` button on Revenue, Collections, Customers, and Taxes tabs, and two buttons on Receivables (`"Export invoices CSV"` and `"Export aging CSV"`).
  - Uses current screen filters (including customer search on Customers), shows `"Exporting..."` progress, displays errors in a red alert callout, and disables while running or while Custom range is incomplete.
- Updated `frontend/src/pages/reports/ReportsPage.test.tsx` (+1 test, 12 total) verifying filter forwarding (including customer search), custom-range disable, both Receivables export buttons, and error display.

---

## Verification Results

### Frontend (`d:\projects\bizflows\frontend`)

#### 1. `npm run lint`
```text
> frontend@0.0.0 lint
> oxlint

Found 5 warnings and 0 errors.
Finished in 140ms on 122 files with 116 rules using 8 threads.
```
*(All 5 warnings are pre-existing in untouched files; 0 warnings/errors in new or modified files.)*

#### 2. `npx vitest run --pool=threads --maxWorkers=2`
```text
 Test Files  31 passed (31)
      Tests  110 passed (110)
   Duration  102.82s
```

#### 3. `npm run build`
```text
> frontend@0.0.0 build
> tsc -b && vite build

dist/assets/OverviewPage-B6uKV7x4.js                     25.44 kB │ gzip:   5.12 kB
dist/assets/ReportsPage-CpXptEjs.js                      37.06 kB │ gzip:   5.99 kB
dist/assets/index-BUeuT1mM.js                           432.57 kB │ gzip: 131.87 kB
dist/assets/ReportCharts-C11jHhIl.js                    438.32 kB │ gzip: 124.20 kB

✓ built in 2.02s
```

---

### Backend (`d:\projects\bizflows\backend`)

#### 1. `npm run lint`
```text
> backend@0.0.1 lint
> oxlint src/ test/

Found 0 warnings and 0 errors.
Finished in 44ms on 264 files with 96 rules using 8 threads.
```

#### 2. `npx tsc --noEmit`
Exited with code `0` (0 errors).

#### 3. `npm run test`
```text
 Test Files  24 passed (24)
      Tests  196 passed (196)
   Duration  11.93s
```

#### 4. `npm run test:e2e -- --maxWorkers=2` (3 consecutive runs)
- **Run 1:** `Test Files 17 passed (17) | Tests 181 passed (181) | Duration 133.58s`
- **Run 2:** `Test Files 17 passed (17) | Tests 181 passed (181) | Duration 117.09s`
- **Run 3:** `Test Files 17 passed (17) | Tests 181 passed (181) | Duration 124.89s`

#### 5. `npm run build`
```text
> backend@0.0.1 build
> nest build
```
Exited with code `0`.

---

## Local Verification Commands (Windows PowerShell)

```powershell
# Backend checks
Set-Location d:\projects\bizflows\backend
npm run lint
npx tsc --noEmit
npm run test
npm run test:e2e -- --maxWorkers=2
npm run build

# Frontend checks
Set-Location d:\projects\bizflows\frontend
npm run lint
npx vitest run --pool=threads --maxWorkers=2
npm run build
```

---

## Rework 1 (`REVIEW-008.md` — E1 to E4)

### Fixes Applied (No new dependencies, no migrations, Part A untouched)
- **E1 & E2 (Single-query export, 50,000-row limit, `StreamableFile` return, deterministic tie-breaker sort keys):**
  - Replaced the `LIMIT/OFFSET` chunk loop and manual `res.write` / `once(res, 'drain')` / `res.destroy` streaming in `backend/src/reports/reports-export.service.ts` with a single query (`page = 1`, `limit = maxRows + 1`, default `50_001` via injectable token `REPORTS_EXPORT_MAX_ROWS`).
  - If more than `maxRows` rows match, throws HTTP `400` (`BadRequestException`) asking for a narrower date range or filter (never truncates, and writes no audit log).
  - Builds the complete UTF-8 CSV `Buffer` and returns it from `ReportsController.exportCsv` as `StreamableFile` with `@Res({ passthrough: true })`, so `TenantContextInterceptor` commits and releases the PostgreSQL pooled connection immediately when the handler returns (before response bytes are transmitted to the client).
  - Added unique final tie-breaker sort keys (`i.id ASC`, `p.id ASC`, `invoice_id ASC`, `customer_id ASC`) to every paginated report query (and customer breakdowns) in `backend/src/reports/repositories/reports.repository.ts`.
- **E3 (CORS `Content-Disposition`):**
  - Extracted `buildCorsOptions()` in `backend/src/common/config/cors.config.ts` with `exposedHeaders: ['Content-Disposition']` and wired it into `backend/src/main.ts`.
- **E4 (Negative "Days Overdue" in receivables CSV):**
  - Clamped `daysOverdue` in `ReportsExportService` (`Math.max(0, r.daysOverdue)`) so invoices not yet due write `0` instead of negative values.

### Tests Added
- `backend/src/reports/reports-export.service.spec.ts` (2 tests):
  - Verifies single-query fetch (`page = 1`, `limit = maxRows + 1`), HTTP `400` rejection above injectable `maxRows` (with zero audit log written), and full export at `maxRows`.
  - Verifies negative `daysOverdue` (`-17`) is written as `0` while positive `daysOverdue` (`12`) is preserved.
- `backend/test/reports-export.e2e-spec.ts` (4 tests, +2 new):
  - Bulk-inserts 205 open receivables invoices with identical `due_date` (`2027-12-31`) and `total_amount` (`10000`), verifying:
    - CORS exposes `Content-Disposition` (`Access-Control-Expose-Headers: Content-Disposition`) with `bizflow-receivables-USD-asof-...csv`.
    - Export CSV contains all 205 unique invoice numbers exactly once and `Days Overdue === '0'` for every future-due invoice.
    - On-screen pagination (`page=1..3`, `pageSize=100`) returns all 205 unique `invoiceId`s with zero duplicates and zero missing IDs.
    - `pg_stat_activity` reports `0` `bizflow_app` connections `"idle in transaction"` after the export handler returns.
  - Overrides injectable `REPORTS_EXPORT_MAX_ROWS` to `5` and verifies exporting 6 invoices returns JSON HTTP `400` asking for a narrower date range.

### Verification Output (`d:\projects\bizflows\backend`)

#### 1. `npm run lint`
```text
> backend@0.0.1 lint
> oxlint src/ test/

Found 0 warnings and 0 errors.
Finished in 66ms on 265 files with 96 rules using 8 threads.
```

#### 2. `npx tsc --noEmit`
Exited with code `0` (0 errors).

#### 3. `npm run test`
```text
 Test Files  24 passed (24)
      Tests  197 passed (197)
   Duration  5.32s
```

#### 4. `npm run test:e2e -- --maxWorkers=2` (3 consecutive runs)
- **Run 1:** `Test Files 17 passed (17) | Tests 183 passed (183) | Duration 89.31s`
- **Run 2:** `Test Files 17 passed (17) | Tests 183 passed (183) | Duration 127.33s`
- **Run 3:** `Test Files 17 passed (17) | Tests 183 passed (183) | Duration 102.88s`

#### 5. `npm run build`
```text
> backend@0.0.1 build
> nest build
```
Exited with code `0`.
