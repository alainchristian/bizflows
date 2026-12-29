# REVIEW-007 — Reporting screens and dashboard

Branch `supervision/007`, commit `37ac2b6`. **Verdict: REWORK** (not merged).

## Checked and passing
- Fresh database: backend lint/tsc, unit 190, e2e 179 (6 runs), migration revert/re-run, build. No backend files changed.
- Frontend: lint (0 errors, 5 warnings in unchanged files), 97 tests, build. `recharts` is the only new dependency and is in a lazy chunk.
- In a browser with RWF and USD data, a refund and a member account: totals match the data; currencies are not added together; member sees base currency only, no Reports menu, no `/reports` request; 390 px has no sideways page scroll; all seven report endpoints answer 200 for a suspended business; no page errors.

## To fix (same branch)

**R1. A failed business list is treated as "you are a member".**
Make `GET /organizations` return 500. After the retries the owner sees "You do not have access to Reports", and the dashboard silently becomes the member dashboard.
Fix: `useCurrentOrganizationRole` exposes the error and a retry. Reports and dashboard show an error with Retry. Choose a view only when the role is known.

**R2. The chosen currency follows you into another business.**
Choose USD, switch to a business that has no USD: dashboard and Reports show "0.00 USD" everywhere, as if there were no data.
Fix: when the current business changes, drop the chosen currency, the page number and the customer search. Opening a `/reports?currency=USD` link for the same business must still work. The currency box must also keep showing the chosen currency while loading or after an error (today it says "Base currency").

**R3. "Days overdue" shows negative numbers** (`-17` for an invoice due in 17 days). Show "—" when the invoice is not overdue.

**R4. Tables lack the date being filtered on.**
Collections → Transactions has no date: show the payment date, and the refund date for refunded rows. Revenue → Invoices and Taxes → By invoice need the issue date. `YYYY-MM-DD`, UTC.

**R5. Choosing "Custom range" shows a red error at once.**
Until both dates are set, send no request and ask for them in neutral text. A reversed range still shows the API's message.

**R6. The screen blanks on every change.**
Changing the dashboard currency replaces the whole dashboard with "Loading dashboard...". In Customers, every typed letter sends a request and removes the table.
Fix: keep the previous figures, visibly marked as updating, until the new ones arrive (never show old figures under a new currency label without that mark). Wait about 300 ms after typing before searching.

**R7. Raw values on screen.** "Partially_paid" in Recent Activity; "cash", "bank transfer" in Transactions. Show "Partially paid", "Cash", "Bank transfer".

**R8. Top 5 lists customers with nothing in that currency** (all three figures 0). Hide rows where invoiced, collected and outstanding are all zero.

## Rules
Frontend only. No new dependency. No weakened tests. Add a test for each of R1–R6 and R8.
Update `REPORT-007.md` with a "Rework 1" section and real command output, commit, push, stop.

---

## Re-review of Rework 1 — commit `202c2a4`

**Verdict: ACCEPTED.**

- Frontend: 105 tests (3 runs), lint (5 warnings, none new), build. No backend or dependency change since `37ac2b6`, so the backend results above still stand.
- R1–R8 confirmed in a browser: failed business list shows an error with Retry; currency resets on business switch and a same-business link still works; days overdue shows "—"; dates present in all three tables; incomplete custom range sends nothing; old figures are marked "Updating" while new ones load; labels readable; zero rows hidden. 390 px has no sideways scroll.
- Removed test lines are only replaced imports and the search test, which still checks the search text stays out of the URL.

## Found in this round, older than 007 (not Gemini's change here)
1. **Rwanda and RWF are not offered in "Create your organization".** A business created on screen cannot use RWF as its base currency. Earlier reviews created businesses through the API and missed this.
2. **Creating a second business switches back to the first one** (`OrgSwitcher` sees a stale list before it is refetched). The same pattern is likely in invitation acceptance.

## Minor, carried over
If a dashboard currency change fails, the whole dashboard shows the error and Retry repeats the same currency; leaving the page resets it.
