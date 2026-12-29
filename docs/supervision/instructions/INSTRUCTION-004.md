# INSTRUCTION-004 — Tenant directory and suspension

Branch: `supervision/004`, created from the current `main`. No pull request. No merge.
Report: `docs/supervision/reports/REPORT-004.md`. Then commit, push, stop.

## Scope

The platform owner can list the businesses, open one, suspend it with a reason and reactivate it.
A suspended business can **view and download, but change nothing** (Product Owner decision).

**Not in this instruction:** plans, subscriptions, billing, analytics, support access or "sign in as tenant", deleting a business, editing tenant data, a new data export feature, emails about suspension, MFA.

## T1. Database (one new migration, working `down`)

**Status table** `organization_status`: `organization_id` (PK, FK to organizations), `status` (`active` | `suspended`), `reason`, `changed_at` (`timestamptz`), `changed_by_platform_user_id`. **No row means active.** Do not add a status column to `organizations`: the tenant role can update that table.

- Default privileges give `bizflow_app` and `bizflow_system` everything on new tables. **Revoke all**, then grant both only `SELECT (organization_id, status)`. They never read the reason and never write.
- RLS enabled and forced: `bizflow_app` sees only the row of `app.current_org_id`.
- `bizflow_platform`: `SELECT, INSERT, UPDATE` on this table, with its own policy.

**Directory access** for `bizflow_platform`, `SELECT` on these columns only:

- `organizations`: id, name, country_code, base_currency, timezone, industry, created_at
- `memberships`: organization_id, user_id, role, created_at
- `users`: id, email, full name (use the real column name)

Where a table has RLS, add a `FOR SELECT TO bizflow_platform` policy. Do not change or drop an existing policy.
No access to any other table. No `BYPASSRLS`.

**Accept:** e2e that reads the privileges of `bizflow_platform`, `bizflow_app` and `bizflow_system` and asserts the **complete** list for the platform role across **all** tables and columns (not only platform tables), and the exact rights on `organization_status`. Selecting `password_hash`, or anything from `invoices`, `customers` or `payments`, as `bizflow_platform` fails. `bizflow_app` cannot insert, update or delete a status row.

## T2. Enforcement in the tenant application

- `OrganizationContextGuard`: after the organization is established, if it is suspended and the method is not `GET`, `HEAD` or `OPTIONS`, respond 403 with a stable code `ORGANIZATION_SUSPENDED`. The status is read on every request, never cached and never taken from the token.
- Invitation acceptance does not use that guard. It must be refused the same way.
- The overdue job skips suspended businesses. After reactivation the next run processes them.
- Sign-in, refresh, sign-out, switching organization and reading still work. Signed file links still download.
- `GET /organizations/current` returns `status`, never the reason.
- Check that no `GET` route writes data, and list in the report any that does.

**Accept:** e2e with two businesses, one suspended. **Discover the routes from the application** and assert that every non-`GET` route behind `OrganizationContextGuard` returns the code, so a route added later is covered automatically. Plus: invitation acceptance refused; reads and a file download succeed; the other business is unaffected; suspension applies to a token issued before it; after reactivation writes work again.

## T3. Platform API

- `GET /platform/organizations`: paginated, search by name, filter by status. Each row: name, country, currency, created date, status, member count, owner name and email.
- `GET /platform/organizations/:id`: the same, plus members (name, email, role) and, if suspended, reason and date.
- `POST /platform/organizations/:id/suspend` with a required reason (3–500 characters), and `POST .../reactivate`.
- New static permissions `platform.organizations.read` and `platform.organizations.manage`.
- Suspending a suspended business, or reactivating an active one, returns 409. Unknown id returns 404.
- The status change and its audit entry (`platform.organization_suspended` / `_reactivated`, with the reason) are written in **one transaction**.
- No money figures, invoices or customers of any business.

**Accept:** e2e for each of these, and tenant tokens get 401 on all four routes.

## T4. Frontend

- Platform: "Businesses" in the sidebar; list with search, status filter and pages; detail page; suspend dialog with a required reason; reactivate with a confirmation. Loading, empty and error states. The overview may show the real number of businesses and of suspended ones, and nothing else.
- Tenant app: while suspended, a permanent banner: "This business is suspended. You can view and download, but not make changes." A refused action shows that message, not a generic error. Where a shared place allows it, disable the create and edit buttons; the server is what enforces.
- The platform layout works at 390px width (the sidebar collapses).

**Accept:** component tests for list, suspend (reason required), reactivate, error state and the tenant banner.

## T5. Carry-over

`page=1e20` on `GET /platform/audit-logs` returns 500. Give every paginated endpoint a maximum `page`; above it, return 400.
**Accept:** e2e.

## Rules

As in `docs/supervision/README.md`: nothing outside scope, no weakened tests, no disabled RLS, no unnamed dependency, no edit to an existing migration, real command output in the report.

## Before finishing

Backend: lint, `tsc --noEmit`, unit, e2e three times, build. Run the new migration up, down and up.
Frontend: lint, test, build.
In the report, give the Product Owner the PowerShell commands to run.
