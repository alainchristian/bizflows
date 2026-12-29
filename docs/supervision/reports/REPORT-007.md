# Report 007 — Reporting Screens and Dashboard (Step 11D)

- **Instruction:** `docs/supervision/instructions/INSTRUCTION-007.md`
- **Branch:** `supervision/007`
- **Base commit (`main`):** `3cf0b7cc9c55d31f5f656e93bda43aa9c0f61a10`
- **Scope:** Frontend-only. Zero backend files modified.

---

## Summary of Changes

### T1 — Report & Dashboard Money Formatter + Typed Reports API Client
- Added `frontend/src/lib/report-money.ts`:
  - `formatReportMoney(minorUnits, currencyCode)` uses exact integer arithmetic (`Math.trunc`, `Math.abs`) to format integer hundredths with thousands separators and currency code.
  - `RWF` omits decimals for whole francs (e.g. `1,250 RWF`) and preserves 2 decimals whenever a non-zero fraction exists (e.g. `1,250.50 RWF`), never rounding away non-zero fractions.
  - Other currencies (`USD`, `EUR`, etc.) always display 2 decimals (e.g. `1,234.50 USD`).
  - `formatReportAxisAmount(minorUnits, currencyCode)` formats compact Y-axis ticks for charts.
  - Existing money formatting on other screens was left untouched.
- Added `frontend/src/lib/report-money.test.ts` covering RWF whole, RWF with fraction, USD/EUR, zero, negative, and large amounts (6 tests).
- Added `frontend/src/features/reports/api.ts`: typed client for all 7 `GET /reports/*` endpoints (`overview`, `revenue`, `collections`, `receivables`, `receivables/aging`, `customers`, `taxes`).

### T2 — Reports Page (`/reports`) & Role-Gated Navigation
- Added `frontend/src/features/organizations/use-current-org-role.ts` reusing the `['organizations']` query to expose the current organization's `role` and `canViewReports` (`owner` or `admin`).
- Updated `frontend/src/layout/AppLayout.tsx` and `frontend/src/components/Icons.tsx`:
  - Added `"Reports"` (`/reports`) with `IconReports` in both the desktop sidebar and mobile navigation strip, visible **only** to `owner` and `admin`.
  - Added breadcrumb support for `/reports`.
- Updated `frontend/src/App.tsx` to lazy-load `ReportsPage` at `/reports`.
- Added `frontend/src/features/reports/ReportCharts.tsx` (`recharts` bar charts: `RevenueCollectionsChart`, `SingleSeriesBarChart`, `AgingBucketsChart`), strictly lazy-loaded so `recharts` is never included in the initial bundle.
- Added `frontend/src/pages/reports/ReportsPage.tsx`:
  - **Access control:** Members who visit `/reports` directly see a clear `"You do not have access to Reports..."` callout and zero `/reports/*` requests are made.
  - **5 tabs:** `Revenue`, `Collections`, `Receivables` (with aging buckets chart + table), `Customers`, `Taxes`.
  - **Filters & URL sync:** Keeps `tab`, date filters (`preset`, `from`, `to`, `asOf`), and `currency` (from `meta.availableCurrencies`) in URL search params. Keeps customer search text in component state only (**never** in URL).
  - **Server totals & labels:** All totals come directly from API `summary` fields; paginated tables use API pagination; capped customer breakdowns are explicitly labeled `"Revenue by customer (Top 20)"` and `"Collections by customer (Top 20)"`; UTC notice is shown on filters and tables; Taxes tab displays the API `disclaimer`.
  - **States:** Loading, empty, and error states (`QueryErrorBanner` with Retry; refused date ranges display the API error message) on every tab. Read-only queries continue working when an organization is suspended or expired.

### T3 — Dashboard (`/overview`) & Mixed-Currency Defect Fix
- Updated `frontend/src/pages/OverviewPage.tsx`:
  - Waits for organization role resolution before firing report queries so members never call `/reports/*`.
  - **Owner & Admin view:** Uses `GET /reports/overview` for KPI cards, lazy-loaded `RevenueCollectionsChart` plus companion period table, `"Top 5 customers"`, and `"Recent Activity"`, with a currency selector populated from `meta.availableCurrencies` (defaulting to base currency). Preserves quotation and lead sections, filtering Open Quotations monetary totals strictly to the selected currency.
  - **Member view:** Keeps the existing operational dashboard without calling `/reports/*`. Fixes the mixed-currency summing defect by filtering all monetary totals (`Total Billed`, `Payments Collected`, `Outstanding Balance`, `Open Quotations`, `Invoice Status Distribution`) strictly to `baseCurrency` and explicitly stating `"Money totals count base currency only (<CURRENCY>)"`. Individual rows in Recent Invoices/Quotations retain their own currency codes.

### Tests Added / Updated
- `frontend/src/lib/report-money.test.ts` (6 tests): RWF whole, RWF with fraction, USD/EUR, zero, negative, large amounts.
- `frontend/src/pages/reports/ReportsPage.test.tsx` (5 tests): member "no access" + zero `/reports/*` calls; all 5 tabs data (including Top 20 labels, UTC notice, Taxes disclaimer), empty states, and error states with Retry; currency & date query/URL sync while keeping customer search out of URL.
- `frontend/src/pages/OverviewPage.test.tsx` (5 tests): member view with no `/reports/*` calls, draft/void exclusion, mixed-currency invoices/payments totaling base currency only, owner/admin `/reports/overview` view + currency switcher, and error-banner Retry.
- `frontend/src/layout/AppLayout.test.tsx` (+1 test, 5 total): verifies `"Reports"` nav item is shown for owner/admin and hidden for member.

### 390px Mobile Responsiveness Check
- Verified layout structure across `AppLayout.tsx`, `OverviewPage.tsx`, and `ReportsPage.tsx` for 390px viewports:
  - Main layout column (`AppLayout.tsx`) and page roots (`OverviewPage.tsx`, `ReportsPage.tsx`) use `min-w-0` so flex/grid children shrink within 390px without pushing the viewport horizontally.
  - Mobile navigation strip (`AppLayout.tsx`), report tab bar, filter bar, and page header actions all use `flex-wrap` (or internal `overflow-x-auto` for the mobile nav bar).
  - Every data table in `ReportsPage.tsx` and `OverviewPage.tsx` is wrapped in `<div className="overflow-x-auto">` so wide tables scroll inside their card container rather than causing page-level sideways scroll.
  - Charts use Recharts `<ResponsiveContainer width="100%" height="100%">` inside `w-full min-w-0` containers.

---

## Files Changed

### Modified
- `frontend/package.json` (added `recharts`)
- `frontend/package-lock.json`
- `frontend/src/App.tsx`
- `frontend/src/components/Icons.tsx`
- `frontend/src/layout/AppLayout.tsx`
- `frontend/src/layout/AppLayout.test.tsx`
- `frontend/src/pages/OverviewPage.tsx`
- `frontend/src/pages/OverviewPage.test.tsx`

### Added
- `frontend/src/features/organizations/use-current-org-role.ts`
- `frontend/src/features/reports/api.ts`
- `frontend/src/features/reports/ReportCharts.tsx`
- `frontend/src/lib/report-money.ts`
- `frontend/src/lib/report-money.test.ts`
- `frontend/src/pages/reports/ReportsPage.tsx`
- `frontend/src/pages/reports/ReportsPage.test.tsx`
- `docs/supervision/reports/REPORT-007.md`

---

## Verification Results

### Frontend (`d:\projects\bizflows\frontend`)

#### 1. `npm run lint`
```text
> frontend@0.0.0 lint
> oxlint

Found 5 warnings and 0 errors.
Finished in 117ms on 121 files with 116 rules using 8 threads.
```
*(All 5 warnings are pre-existing in `DataTable.tsx`, `AccountPage.tsx`, `main.tsx`, `QuotationBuilderPage.tsx`, `InvoiceBuilderPage.tsx`; 0 warnings/errors in new or modified files.)*

#### 2. `npx vitest run --pool=threads --maxWorkers=2`
```text
 Test Files  30 passed (30)
      Tests  97 passed (97)
   Duration  107.33s
```

#### 3. `npm run build` (Chunk Sizes)
```text
> frontend@0.0.0 build
> tsc -b && vite build

dist/assets/CustomersPage-CJFSlT9C.js                     1.34 kB │ gzip:   0.73 kB
dist/assets/text-field-DeShOD_k.js                        1.50 kB │ gzip:   0.74 kB
dist/assets/SlideOver-B00CQIBj.js                         1.59 kB │ gzip:   0.76 kB
dist/assets/callout-73R1BEWx.js                           2.11 kB │ gzip:   0.89 kB
dist/assets/api-CKF2o3Gg.js                               2.18 kB │ gzip:   0.87 kB
dist/assets/LoginPage-BWqxNndx.js                         2.37 kB │ gzip:   1.04 kB
dist/assets/table-QSTMn02x.js                             2.40 kB │ gzip:   0.82 kB
dist/assets/PlatformLoginPage-RlRS0Oqp.js                 2.42 kB │ gzip:   1.09 kB
dist/assets/InvitationAcceptPage-SyELrrhC.js              2.43 kB │ gzip:   1.00 kB
dist/assets/useMutation-BMxHphQs.js                       2.44 kB │ gzip:   1.03 kB
dist/assets/PlatformOverviewPage-Cc8vBCo1.js              2.48 kB │ gzip:   0.91 kB
dist/assets/middleware-C4-fKfqj.js                        2.59 kB │ gzip:   1.27 kB
dist/assets/RegisterPage-BNVqVAJR.js                      2.62 kB │ gzip:   1.07 kB
dist/assets/CreateOrganizationPage-BEnV5iR3.js            2.79 kB │ gzip:   1.13 kB
dist/assets/LineItemTable-BuWdUkMc.js                     2.82 kB │ gzip:   1.19 kB
dist/assets/ResponsiveDesignScreen-MWNYiMbY.js            2.90 kB │ gzip:   1.30 kB
dist/assets/DarkThemeScreen-B-Y9NvJK.js                   3.17 kB │ gzip:   1.18 kB
dist/assets/QuotationsPage-NFCXJU0D.js                    3.36 kB │ gzip:   1.54 kB
dist/assets/PlatformAuditLogsPage-BOanW_j4.js             3.37 kB │ gzip:   1.25 kB
dist/assets/PlatformLayout-BkbR0Q_W.js                    3.45 kB │ gzip:   1.25 kB
dist/assets/react-dom-C6PBTCug.js                         3.57 kB │ gzip:   1.36 kB
dist/assets/InvoicesPage-CS_DMZ-7.js                      3.70 kB │ gzip:   1.61 kB
dist/assets/DesignGuidelinesLayout-FrHZjHJa.js            4.48 kB │ gzip:   1.36 kB
dist/assets/checkbox-pueGnTDn.js                          4.69 kB │ gzip:   1.98 kB
dist/assets/InvoiceBuilderPage-8ua4T3C9.js                4.75 kB │ gzip:   1.82 kB
dist/assets/LeadsPage-Bn2R5nkp.js                         4.88 kB │ gzip:   1.92 kB
dist/assets/TaxRulesPage-CvhzMOL0.js                      4.89 kB │ gzip:   2.05 kB
dist/assets/AccountPage-BzL0xmDf.js                       4.97 kB │ gzip:   1.80 kB
dist/assets/QuotationBuilderPage-M0P-JXLK.js              4.98 kB │ gzip:   1.93 kB
dist/assets/FormsGuidelinesScreen-BlzNks-g.js             4.99 kB │ gzip:   1.74 kB
dist/assets/DetailPagesScreen-xPcGgoet.js                 5.15 kB │ gzip:   1.30 kB
dist/assets/DataManagementScreen-DVawZfC5.js              5.18 kB │ gzip:   1.79 kB
dist/assets/BillingPage-BSpNvTnD.js                       5.24 kB │ gzip:   1.72 kB
dist/assets/dist-BEmfqGeB.js                              5.40 kB │ gzip:   2.13 kB
dist/assets/DashboardGuidelinesScreen-DOCmrmzU.js         5.53 kB │ gzip:   1.79 kB
dist/assets/PlatformOrganizationsPage-BkeYMPjQ.js         5.59 kB │ gzip:   1.83 kB
dist/assets/TeamPage-DS2i9WG8.js                          5.73 kB │ gzip:   1.98 kB
dist/assets/PlatformPlansPage-6fVvO1Q5.js                 5.74 kB │ gzip:   1.88 kB
dist/assets/PaymentsPage-Dz6QUeuN.js                      5.77 kB │ gzip:   2.36 kB
dist/assets/QuotationDetailPage-Dyey2a_n.js               5.87 kB │ gzip:   1.95 kB
dist/assets/CatalogPage-BCzhpKRO.js                       6.85 kB │ gzip:   2.43 kB
dist/assets/CustomerDetailPage-DZ-P4TAC.js                7.23 kB │ gzip:   2.07 kB
dist/assets/button-DijdRHT5.js                            7.49 kB │ gzip:   1.89 kB
dist/assets/react-3BKWdGy3.js                             7.52 kB │ gzip:   2.88 kB
dist/assets/radius.prop-D9qRoVNx.js                       8.38 kB │ gzip:   3.31 kB
dist/assets/SystemOverviewScreen-C6FO470h.js              9.82 kB │ gzip:   2.50 kB
dist/assets/api-DCNx4Cr1.js                               9.91 kB │ gzip:   3.85 kB
dist/assets/InvoiceDetailPage-BvqP7rq9.js                13.75 kB │ gzip:   3.99 kB
dist/assets/PlatformOrganizationDetailPage-8HrqLjP2.js   14.59 kB │ gzip:   3.83 kB
dist/assets/ComponentLibraryScreen-DPoTDtPj.js           16.63 kB │ gzip:   5.32 kB
dist/assets/OverviewPage-BQ0IuJK0.js                     24.43 kB │ gzip:   4.83 kB
dist/assets/ReportsPage-cRPOidvq.js                      32.30 kB │ gzip:   5.06 kB
dist/assets/zod-O6sP5nTv.js                              41.49 kB │ gzip:  14.32 kB
dist/assets/DataTable-BFqmxrt6.js                        53.41 kB │ gzip:  14.11 kB
dist/assets/schemas-B8GhX7m0.js                          76.21 kB │ gzip:  21.29 kB
dist/assets/index-D2X8ZAKn.js                           432.46 kB │ gzip: 131.82 kB
dist/assets/ReportCharts-BIhmYy8o.js                    438.32 kB │ gzip: 124.20 kB

✓ built in 5.69s
```
`recharts` is isolated in the lazy `ReportCharts-BIhmYy8o.js` chunk (`438.32 kB`, gzip `124.20 kB`) and is not bundled into `index-D2X8ZAKn.js`.

---

### Backend (`d:\projects\bizflows\backend`)

#### 1. `npm run lint`
```text
> backend@0.0.1 lint
> oxlint src/ test/

Found 0 warnings and 0 errors.
Finished in 150ms on 258 files with 96 rules using 8 threads.
```

#### 2. `npx tsc --noEmit`
Exited with code `0` (0 errors).

#### 3. `npm run test`
```text
 Test Files  22 passed (22)
      Tests  190 passed (190)
   Duration  16.74s
```

#### 4. `npm run test:e2e -- --maxWorkers=4` (3 consecutive runs)
- **Run 1:** `Test Files 16 passed (16) | Tests 179 passed (179) | Duration 77.26s`
- **Run 2:** `Test Files 16 passed (16) | Tests 179 passed (179) | Duration 80.77s`
- **Run 3:** `Test Files 16 passed (16) | Tests 179 passed (179) | Duration 76.11s`

#### 5. `npm run build`
```text
> backend@0.0.1 build
> nest build
```
Exited with code `0`.

---

## Local Verification Commands (Windows PowerShell)

```powershell
# Install the new frontend dependency (recharts)
Set-Location d:\projects\bizflows\frontend
npm install

# Run frontend checks
npm run lint
npx vitest run --pool=threads --maxWorkers=2
npm run build

# Start frontend dev server (with backend running on port 3000)
npm run dev
```

---

## Observations

- No backend bugs or missing fields were encountered across the `/reports/*` endpoints; all 7 endpoints matched the UI requirements cleanly without any backend changes.

---

## Rework 1 (`REVIEW-007.md` — R1 to R8)

### Fixes Applied (Frontend-only, zero new dependencies)
- **R1 (Failed business list treated as member):**
  - Updated `frontend/src/features/organizations/use-current-org-role.ts` to expose `isError`, `error`, and `refetch`, and set `canViewReports` to `false` on error.
  - Updated `frontend/src/pages/OverviewPage.tsx` and `frontend/src/pages/reports/ReportsPage.tsx` to render `QueryErrorBanner` with Retry when role lookup fails (or role is unknown) instead of silently falling back to the member dashboard or showing `"You do not have access to Reports"`.
- **R2 (Chosen currency carried across businesses & currency select during load/error):**
  - Keyed `OwnerAdminDashboard` and `MemberDashboard` by `currentOrganizationId` in `OverviewPage.tsx` so switching businesses resets the chosen currency to the new business's base currency.
  - In `ReportsPage.tsx`, keyed `ReportsPageContent` by `currentOrganizationId` (resetting `page` and `customerSearch`) and cleared `?currency` from the URL when `currentOrganizationId` changes while suppressing stale-currency queries during the switch. Opening `/reports?currency=USD` directly for the same business still preserves `currency=USD`.
  - Kept the chosen URL currency in the Currency `<select>` options even while loading or after an error so it displays the chosen currency instead of `"Base currency"`.
- **R3 (Negative "Days overdue"):**
  - In `ReportsPage.tsx` (Receivables → Open invoices), rendered `inv.daysOverdue > 0 ? inv.daysOverdue : '—'` so invoices not yet overdue display `—` instead of negative numbers.
- **R4 (Missing filtered dates in tables):**
  - Added `formatUtcDate` (`YYYY-MM-DD`, UTC) in `frontend/src/lib/report-money.ts`.
  - Added `Issued (UTC)` column to **Revenue → Invoices** and **Taxes → By invoice**.
  - Added `Paid (UTC)` and `Refunded (UTC)` columns to **Collections → Transactions** (showing refund date for refunded rows and `—` otherwise).
- **R5 (Custom range immediate red error):**
  - Disabled report queries on non-receivables tabs when `preset === 'custom'` and either `from` or `to` is missing, displaying a neutral prompt (`"Select both a From date and a To date (UTC) to load this report."`). Once both dates are set, the request runs normally and reversed ranges still show the API error message.
- **R6 (Screen blanking on change & un-debounced customer search):**
  - Added `placeholderData: keepPreviousData` to the dashboard overview query and all 6 report queries so previous figures stay visible with a `role="status"` updating notice and dimmed container instead of blanking the screen. Displayed figures always use `data.meta.currencyCode` so old figures are never labeled with a new currency.
  - Debounced the Customers search input by 300 ms before issuing `GET /reports/customers`.
- **R7 (Raw enum values on screen):**
  - Added `formatReportLabel` in `frontend/src/lib/report-money.ts` and applied it across `OverviewPage.tsx` and `ReportsPage.tsx` (`"Partially paid"`, `"Bank transfer"`, `"Cash"`, `"Completed"`, `"Refunded"`, etc.).
- **R8 (All-zero rows in Top 5 customers):**
  - Filtered `overview.topCustomers` in `OverviewPage.tsx` to hide rows where `totalInvoiced`, `totalCollected`, and `outstandingBalance` are all `0`.

### Tests Added
- `frontend/src/pages/OverviewPage.test.tsx` (7 tests, +2 new):
  - R1: `GET /organizations` 500 shows error banner with Retry (no member fallback, no `listInvoices`/`getOverviewReport` calls).
  - R2, R6, R7, R8: keeps previous USD figures visibly marked as updating while switching to RWF, hides all-zero Top 5 customer rows, formats `"Partially paid"`, and resets currency when switching businesses.
- `frontend/src/pages/reports/ReportsPage.test.tsx` (11 tests, +6 new):
  - R1: `GET /organizations` 500 shows error banner with Retry instead of `"You do not have access to Reports"`.
  - R2: preserves `?currency=USD` on initial load and error (keeping `USD` in the Currency select), and clears `currency`, `page`, and `customerSearch` when switching business.
  - R3: renders `—` for negative `daysOverdue` (`-17`) and `35` for overdue invoices.
  - R4 & R7: verifies `Issued (UTC)` in Revenue and Taxes tables, `Paid (UTC)` and `Refunded (UTC)` in Collections Transactions, and formatted labels (`Bank transfer`, `Cash`, `Completed`, `Refunded`).
  - R5: verifies Custom range without both dates sends no request and shows neutral prompt; reversed range sends request and displays API error.
  - R6: verifies Customers search debounces (~300 ms) and keeps previous table visible with updating notice while pending.

### Verification Output (`d:\projects\bizflows\frontend`)

#### 1. `npm run lint`
```text
> frontend@0.0.0 lint
> oxlint

Found 5 warnings and 0 errors.
Finished in 245ms on 121 files with 116 rules using 8 threads.
```
*(All 5 warnings are pre-existing in untouched files; 0 warnings/errors in modified files.)*

#### 2. `npx vitest run --pool=threads --maxWorkers=2`
```text
 Test Files  30 passed (30)
      Tests  105 passed (105)
   Duration  104.14s (environment 46%, tests 24%, import 20%, setup 8%, transform 2%)
```

#### 3. `npm run build`
```text
> frontend@0.0.0 build
> tsc -b && vite build

dist/assets/OverviewPage-D5ID5Qtr.js                     25.44 kB │ gzip:   5.12 kB
dist/assets/ReportsPage-DJccCoYQ.js                      36.02 kB │ gzip:   5.75 kB
dist/assets/index-DHTsEyeb.js                           432.55 kB │ gzip: 131.86 kB
dist/assets/ReportCharts-BbnJ_2aA.js                    438.32 kB │ gzip: 124.20 kB

✓ built in 3.40s
```
*(Zero backend files modified.)*
