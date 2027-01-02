# INSTRUCTION-018 — Expenses

Branch: `supervision/018`, created from the current `main`. No pull request. No merge.
Report: `docs/supervision/reports/REPORT-018.md`. Then commit, push, stop.
One commit per part. Order: A, B, C.

## Why
BizFlow shows what a business earns, not what it spends. This is the expenses half of build-order Step 12. Tasks come later, in their own instruction. Follow `CLAUDE.md` and the existing patterns for tenancy, permissions, money, audit and reports.

## Part A — data and API
New module `expenses`, tables `expenses` and `expense_categories`: `organization_id`, forced RLS, `TenantScopedRepository`.

**Categories**
1. Name required, trimmed, unique per organization ignoring case.
2. Can be renamed and archived, never deleted. An archived category stays on old expenses and cannot be chosen for new ones.
3. Every organization, existing (migration) and new, starts with: Rent, Salaries, Utilities, Transport, Supplies, Marketing, Software, Taxes and fees, Other.

**Expenses**
1. Required: date, category, description, amount, currency. Optional: supplier name, payment method, reference.
2. Amount is a positive integer in minor units, with the same currency rules and upper limit as payments. No conversion between currencies. Nothing Rwanda-specific.
3. Date is a calendar date (`date`, not a timestamp), a real date, not later than today in the organization's time zone.
4. The database itself must stop an expense from pointing to another organization's category.
5. No hard delete. An expense can be voided, with a reason; voided ones stay visible, are left out of every total, and cannot be edited or voided again. The app role has no `DELETE` on either table.
6. Create, edit, void and category changes are written to the audit log, with old and new values for edits, in the same transaction.
7. Two people editing or voiding the same expense at once must not silently overwrite each other or void twice.
8. List is paginated, filtered by date range, category, currency and status, and returns totals per currency for the whole filtered set, not just the page.

**Who can do what**
| | Owner, Admin | Member |
|---|---|---|
| Add an expense | yes | yes |
| See expenses and totals | all | only their own |
| Edit, void | yes | no |
| Manage categories | yes | no (can read active ones) |

The "only their own" rule is enforced on the server for the list, single record and totals. Another member's expense answers 404.

Suspended organizations and ended subscriptions behave as for other records: view and export, no changes. Expenses have no plan limit.

## Part B — reports
1. In Reports, for the chosen currency and period: money collected (net of refunds, as the existing reports define it), expenses, and the difference. Label it "Money in minus money out", not "profit".
2. Expenses by category for the same period.
3. CSV export of expenses, using the existing CSV helper (formula-injection safe), with the report export permission.
4. The period boundaries match the existing reports in the organization's time zone: an expense on the first or last day is counted once, in that period.
5. Any report cache is cleared when an expense changes.

## Part C — screens
1. "Expenses" in the menu: list with filters and totals, add, edit, void with confirmation, manage categories.
2. Controls a role cannot use are hidden. Read-only states are explained, as elsewhere.
3. Amounts are entered in normal units and stored in minor units correctly for currencies with 0, 2 and 3 decimals.
4. A double click on Save creates one expense.
5. Works at 375 px and on desktop, light and dark, with keyboard and labels.

## Not in scope
Receipt or file upload; tax on expenses; recurring expenses; approval flow; currency conversion; tasks; hosting or e-mail changes.

## Rules
New migration files only; `down` must work; no test file in the migrations folder. No new dependency (say why first and stop). No disabled RLS, no `bizflow_system` in a request. Use another module's service, not its repository or tables. No weakened tests. Do not compare the app server's clock with the database's clock.
Tests: tenant isolation for both tables, the role table above, read-only states, void and concurrent change, report totals with several currencies and boundary dates.
Before finishing: backend lint, tsc, unit, e2e x3, all migrations on an empty database and on a copy with existing data, revert and re-run, build; frontend lint, test, build. Put real command output in the report. Update `docs/roadmap/build-order.md` or `CLAUDE.md` to show that expenses are done and tasks are not.
