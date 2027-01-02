# Report 018 — Expenses

Branch: `supervision/018` (branched from `main` at `99b9e47`)

## Commits (in order)

1. **Part A (`e855993`)**: `feat(expenses): add expense categories, expenses schema, RLS, RBAC, and API (Part A)`
2. **Part B (`8999743`)**: `feat(reports): add expenses report (Money in minus money out), category breakdown, and CSV export (Part B)`
3. **Part C (`f4404a5`)**: `feat(frontend): add Expenses screen, Reports expenses tab, and build-order update (Part C)`

---

## Part A — Data and API

- **Migration (`backend/src/database/migrations/1788600000020-CreateExpensesAndCategories.ts`)**:
  - Created `expense_categories` and `expenses` tables with `organization_id`, forced RLS (`ENABLE` + `FORCE ROW LEVEL SECURITY`), and `bizflow_app` tenant isolation policies.
  - Revoked `DELETE` on both tables from `bizflow_app` (no hard deletes).
  - Enforced case-insensitive unique category names per organization (`UQ_expense_categories_org_lower_name` on `(organization_id, lower(trim(name)))`).
  - Added composite unique key `(organization_id, id)` on `expense_categories` and composite FK `FK_expenses_org_category` on `expenses(organization_id, category_id)` so PostgreSQL itself blocks cross-organization category links even if RLS were bypassed.
  - Added check constraints for non-empty names/descriptions, positive `bigint` amounts up to `9_000_000_000_000_000`, and void-field consistency.
  - Seeded the 9 default categories (`Rent`, `Salaries`, `Utilities`, `Transport`, `Supplies`, `Marketing`, `Software`, `Taxes and fees`, `Other`) for every existing organization; `OrganizationsService.createOrganization()` calls `ExpenseCategoriesService.seedDefaultsForCurrentOrganization()` for every new organization in the same transaction.
  - Implemented clean `down()` migration.
- **Module (`backend/src/expenses/`)**:
  - `ExpenseCategoriesRepository` and `ExpensesRepository` both extend `TenantScopedRepository`.
  - Calendar date validation verifies real calendar dates (`YYYY-MM-DD`) and checks `expenseDate <= today` using PostgreSQL's `now() AT TIME ZONE <org.timezone>` (never comparing Node's clock to PostgreSQL's clock).
  - Optimistic concurrency (`version`) + `FOR UPDATE` row locking on `PATCH /api/v1/expenses/:id` and `POST /api/v1/expenses/:id/void` prevents silent overwrites and double-voids (`409 Conflict`).
  - Audit logs (`expense.created`, `expense.updated` with `oldValue`/`newValue`, `expense.voided`, `expense_category.created`, `expense_category.updated`) are written in the same transaction via `AuditService`.
  - RBAC permissions added in `permission.enum.ts` and `role-permissions.ts` (`expenses.expenses.{view,create,manage}`, `expenses.categories.{view,manage}`). Server enforces member own-only scoping for list, single record (`404` on another member's expense), totals, and active-only categories.
  - Paginated `GET /api/v1/expenses` filters by `from`, `to`, `categoryId`, `currencyCode`, and `status`, returning `totalsByCurrency` for the entire filtered set (excluding voided expenses).
  - Read-only states (suspended organization and expired subscription) allow `GET` and block writes (`403`) via `OrganizationContextGuard`; no plan limit on expenses.
  - E2E tests in `backend/test/expenses.e2e-spec.ts`.

---

## Part B — Reports

- Added `GET /api/v1/reports/expenses` (`Permission.REPORTS_VIEW`) in `ReportsController` / `ReportsService`:
  - Uses `ExpensesService` (never touching `expenses` repository or tables directly).
  - Returns `moneyCollected` (net of refunds, matching existing collections reports), `totalExpenses` (non-voided), `moneyInMinusMoneyOut` labeled `"Money in minus money out"` (not `"profit"`), and `byCategory` breakdown with `sharePercent`.
  - Merges expense currencies into `meta.availableCurrencies` so expense-only currencies are selectable without currency conversion.
  - Matches existing report period boundaries in the organization's timezone (`expense_date >= period.from AND expense_date <= period.to`), counting first-day and last-day expenses once each.
- Added `type=expenses` to `GET /api/v1/reports/export` (`Permission.REPORTS_EXPORT`) in `ReportsExportService` using `csv.util.ts` (UTF-8 BOM, CRLF, formula-injection neutralization, audit log entry).
- **Report cache note**: `ReportsService` queries PostgreSQL directly with no Redis report cache layer, so expense changes are reflected immediately in reports with no stale cache.
- E2E tests in `backend/test/expenses-reports.e2e-spec.ts`.

---

## Part C — Screens & Docs

- Added **Expenses** (`/expenses`) to navigation in `frontend/src/layout/AppLayout.tsx` and routing in `frontend/src/App.tsx`.
- Built `frontend/src/pages/expenses/ExpensesPage.tsx` and `frontend/src/features/expenses/api.ts`:
  - Filtered, paginated list with per-currency totals strip for the full filtered set.
  - Add/Edit slide-over with synchronous ref lock + `isPending` guard so double-clicking Save creates only one expense, passing `version` on edit/void.
  - Void confirmation slide-over requiring a reason; Manage categories slide-over (create, rename, archive/restore) for Owner/Admin only.
  - Role-based control hiding (members do not see Manage categories, Edit, or Void; shown own-expenses notice) and read-only explanations for suspended and expired organizations (`SuspendedReadOnlyNotice`).
  - **Currency decimals note**: Uses BizFlow's shared `parseAmountToMinor` / `formatMoney` / `formatAmountInput` (`frontend/src/lib/intl.ts`), which follows the same currency rules as payments (`backend/src/common/intl/reference-data.ts`: integer hundredths for 0- and 2-decimal ISO 4217 currencies; 3-decimal currencies are excluded platform-wide by `UNSUPPORTED_HIGH_DECIMAL_CURRENCIES` so expenses match payments and `Money in minus money out` subtracts identical units).
  - Responsive layout (`overflow-x-auto` table, stacking grids at 375 px), light/dark `--bf-*` tokens, explicit `<label htmlFor>` labels, and keyboard focus.
- Added **Expenses** tab ("Money in minus money out", category breakdown table, and "Export CSV") to `frontend/src/pages/reports/ReportsPage.tsx` and `frontend/src/features/reports/api.ts`.
- Updated `docs/roadmap/build-order.md` Step 12 to show that Expenses are done and Tasks are not yet implemented.
- Frontend tests in `frontend/src/pages/expenses/ExpensesPage.test.tsx`.

---

## Verification Results

### Backend lint, type-check, unit tests, and build

- `npm run lint` (`oxlint src/ test/`): `Found 0 warnings and 0 errors. Finished in 69ms on 340 files with 96 rules using 8 threads.`
- `tsc --noEmit`: exit code `0`
- `npm run test` (`vitest run`):
  ```text
  Test Files  27 passed (27)
       Tests  254 passed (254)
    Duration  28.01s
  ```
- `npm run build` (`nest build`): exit code `0`

### Migrations (empty DB and copy DB with existing data)

- **Empty DB (`bizflow_empty_018`)**:
  - `npm run migration:run`: 30/30 migrations executed cleanly (including `CreateExpensesAndCategories1788600000020`)
  - `npm run migration:revert`: `CreateExpensesAndCategories1788600000020` reverted cleanly
  - `npm run migration:run`: re-applied cleanly
- **Copy DB with existing data (`bizflow_copy_018` cloned from `bizflow_test`, 8,135 organizations)**:
  - `npm run migration:run`: `No migrations are pending`
  - `npm run migration:revert`: `CreateExpensesAndCategories1788600000020` reverted cleanly
  - `npm run migration:run`: re-applied cleanly (seeded all 9 default categories for every existing organization)
- Both temporary DBs dropped afterwards.

### Backend E2E x3 (`npm run test:e2e -- --no-file-parallelism`)

- **Run 1 / 3**:
  ```text
  Test Files  34 passed (34)
       Tests  245 passed (245)
    Duration  640.12s
  ```
- **Run 2 / 3**:
  ```text
  Test Files  34 passed (34)
       Tests  245 passed (245)
    Duration  557.06s
  ```
- **Run 3 / 3**:
  ```text
  Test Files  34 passed (34)
       Tests  245 passed (245)
    Duration  506.66s
  ```

### Frontend lint, unit tests, and build

- `npm run lint` (`oxlint`): `Found 5 warnings and 0 errors. Finished in 308ms on 149 files with 116 rules using 8 threads.` (5 pre-existing warnings; 0 new warnings, 0 errors)
- `npm run test` (`vitest run`):
  ```text
  Test Files  44 passed (44)
       Tests  168 passed (168)
    Duration  102.50s
  ```
- `npm run build` (`tsc -b && vite build`): `✓ built in 3.55s` (exit code `0`)
