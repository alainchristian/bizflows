# INSTRUCTION-008 — Two onboarding defects, then CSV export (Step 11E)

Branch: `supervision/008`, created from the current `main`. No pull request. No merge.
Report: `docs/supervision/reports/REPORT-008.md`. Then commit, push, stop.

Do Part A first, in its own commit.

## Part A — defects found in Review 007

**A1. Rwanda and RWF cannot be chosen.** `features/organizations/schemas.ts` has no RW and no RWF, so a business created on screen cannot use RWF, and the catalog cannot price in RWF.
Add countries RW, UG, TZ, BI, CD, SS, ET, ZM and currencies RWF, UGX, TZS, BIF, CDF, SSP, ETB, ZMW. List Rwanda and RWF first. Keep nothing preselected. Check that every place that reads these lists still works, and that an RWF catalog price entered as 5000 is stored as 500000.

**A2. A new business is not the selected one.** With one business already, create a second: the app returns to the first. `OrgSwitcher` sees the new id, does not find it in the cached list, and picks the first entry.
Fix it for both business creation and invitation acceptance. A removed or stale business id must still fall back to a valid one.

Tests: both flows, starting with a business list already cached; and the stale-id fallback. Test A2 in a way that fails on the current code.

## Part B — CSV export

**B1. API.** `GET /reports/export?type=revenue|collections|receivables|receivables_aging|customers|taxes`, permission `reports.reports.export` (owner, admin; member 403).
- Accepts the same filters as the matching report (dates, currency, asOf, search, sort, status and so on) and uses the same queries and definitions, so figures cannot differ from the screen.
- Contains **all** matching rows, not one page. Read in chunks and stream. No "Top N" breakdowns.
- Columns: the detail rows of that report, with dates `YYYY-MM-DD` (UTC), amounts as plain decimals with two places (no thousands separators), and a currency column.
- RFC 4180 quoting, CRLF, UTF-8 with BOM (so Excel shows accented names).
- **Formula injection:** a text cell starting with `=`, `+`, `-`, `@`, tab or carriage return is prefixed with `'`. This includes customer names, emails and references. Numeric cells are not prefixed.
- Filename `bizflow-<type>-<currency>-<from>_<to>.csv` (or `-asof-<date>`). No user text in the filename or headers.
- Organization isolation as for the other reports (RLS stays on; no system or superuser connection).
- Works for a suspended or expired business.
- Write one audit log entry per export: who, type, filters. Not the search text and not the data.
- Errors before the first byte are normal JSON errors. A failure mid-stream must break the download, never end it as if complete.

**B2. Screen.** An "Export CSV" button on each Reports tab (Receivables: one for invoices, one for aging), using the filters on screen, including the customer search. Send the token and organization header as other calls do (not in the URL), including refresh on 401. Show progress and errors; disable while running and while the custom range is incomplete.

Tests (e2e): each type; more rows than one page; filters applied; totals equal the matching report's summary; member 403; another organization's data absent; injection cases; a comma, quote, newline and accented name; suspended organization; audit entry. Frontend: button sends the filters; error shown.

## Not in scope
Report caching, XLSX or PDF, scheduled or emailed exports, platform analytics.

## Rules
No new dependency (say why first if you think one is needed, and stop). No edit to existing migrations. No weakened tests. No disabled RLS.
Before finishing: backend lint, tsc, unit, e2e x3, build; frontend lint, test, build. Put real command output and PowerShell commands in the report.
