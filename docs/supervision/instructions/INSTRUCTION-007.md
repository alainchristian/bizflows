# INSTRUCTION-007 — Reporting screens and dashboard

Branch: `supervision/007`, created from the current `main`. No pull request. No merge.
Report: `docs/supervision/reports/REPORT-007.md`. Then commit, push, stop.

Step 11D. The seven `GET /reports/*` endpoints already exist. This instruction is frontend only.
If an endpoint returns a wrong or missing figure, do not work around it and do not change the backend: describe it under "Observations" with the request and response.

## Defect to fix (found by the supervisor)
`pages/OverviewPage.tsx` sums invoices, payments and quotations of **all currencies** and labels the result with the organization's base currency (100 USD + 100 RWF is shown as 200 RWF).

## T1. One money formatter for dashboard and reports
- Input: integer hundredths and a currency code (BizFlow stores hundredths for every currency, RWF included).
- Thousands separators, currency code shown. RWF: no decimals, except when the amount has a non-zero fraction, which is then shown. Other currencies: two decimals. Never round a value away.
- Do not change money display on other existing screens.

## T2. Reports
- Menu item "Reports", visible only to owner and admin (role of the current organization). A member who opens `/reports` sees a clear "no access" message and no report request is made. The API stays the enforcement.
- Tabs: Revenue, Collections, Receivables (with aging), Customers, Taxes.
- Filters: date preset or custom from/to; currency, from `meta.availableCurrencies`; "as of" date on Receivables. Customers: search, sort, pages. Lists with pagination use the API's pages.
- Keep tab, dates and currency in the URL. Do not put the customer search text in the URL.
- Totals come from the API `summary`, never from adding up the rows on the current page.
- Where the API returns a capped breakdown (see `reports.repository.ts`), label it "Top N".
- Say that dates are in UTC. Show the Taxes `disclaimer`.
- Loading, empty and error states on every tab. A refused date range shows the API's message.
- Reports stay readable when the business is suspended or expired.

## T3. Dashboard
- Owner and admin: use `GET /reports/overview` for the cards, a revenue and collections chart, top customers and recent activity, with a currency selector (default: base currency). Keep the quotation and lead information.
- Member (no `reports.view`): keep the current dashboard, but every money total counts the base currency only, and says so. Do not call the reports API.
- No screen may add amounts of different currencies.

## Charts
`recharts` is the only new dependency allowed. Load it only with the screens that draw charts (lazy chunk). Every chart also has its figures as text or a table. Do not add menu items for modules that do not exist.

## Tests
- Formatter: RWF whole, RWF with fraction, USD, zero, negative, large.
- Each tab: data, empty, error.
- Member: no menu item, no reports request, "no access" on `/reports`.
- Changing currency or dates sends the matching query.
- Mixed-currency invoices and payments: the member dashboard totals only the base currency.
- At 390 px wide the page does not scroll sideways (tables may scroll inside their box). State how you checked.

## Not in scope
CSV export (next instruction), report caching, platform analytics, backend changes.

## Rules
No other new dependency. No edit to existing migrations. No weakened tests. No disabled RLS.
Before finishing: backend lint, tsc, unit, e2e x3, build; frontend lint, test, build (list the chunk sizes). Put real command output and PowerShell commands in the report.
