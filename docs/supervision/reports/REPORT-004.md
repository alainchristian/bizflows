# REPORT-004

- **Branch:** `supervision/004`
- **Base commit:** `3ca67144b6c63fcab601ca570dbc9019b3b33aae` (`main`)
- **Head commit:** See `git log -1` on `supervision/004` (committed alongside this report)

## Per task

### T1 — Database (`organization_status` & platform directory grants)
- **Status:** done
- **Files changed:**
  - `backend/src/database/migrations/1788600000010-CreateOrganizationStatusAndPlatformDirectory.ts`
  - `backend/test/platform-organizations.e2e-spec.ts`
  - `backend/test/platform.e2e-spec.ts`
- **How verified:**
  - Added `organization_status` (`organization_id` PK/FK, `status` enum `active | suspended`, `reason`, `changed_at` `timestamptz`, `changed_by_platform_user_id` FK). No status column added to `organizations`; no row means active.
  - Enabled and forced RLS on `organization_status` (`bizflow_app` sees only `app.current_org_id`; `bizflow_platform` has its own policy).
  - Revoked all on `organization_status` from `PUBLIC`, `bizflow_app`, and `bizflow_system`; granted only `SELECT (organization_id, status)` to `bizflow_app` and `bizflow_system`, and `SELECT, INSERT, UPDATE` to `bizflow_platform`.
  - Granted `bizflow_platform` column-scoped `SELECT` only on `organizations (id, name, country_code, base_currency, timezone, industry, created_at)`, `memberships (organization_id, user_id, role, created_at)`, and `users (id, email, full_name)`, plus additive `FOR SELECT TO bizflow_platform` RLS policies on `organizations` and `memberships` without touching existing policies. No `BYPASSRLS`.
  - Verified `migration:run -> migration:revert -> migration:run` on `bizflow_test`, `migration:run` on `bizflow`, and complete-cluster privilege/denial E2E assertions in `backend/test/platform-organizations.e2e-spec.ts`.

### T2 — Enforcement in the tenant application
- **Status:** done
- **Files changed:**
  - `backend/src/common/organization-status.ts`
  - `backend/src/common/guards/organization-context.guard.ts`
  - `backend/src/common/guards/organization-context.guard.spec.ts`
  - `backend/src/organizations/organizations.service.ts`
  - `backend/src/organizations/organizations.service.spec.ts`
  - `backend/src/organizations/team.service.ts`
  - `backend/src/organizations/team.service.spec.ts`
  - `backend/src/invoicing/jobs/overdue-invoices.service.ts`
  - `backend/test/platform-organizations.e2e-spec.ts`
- **How verified:**
  - `OrganizationContextGuard` queries `organization_status` on every non-`GET`/`HEAD`/`OPTIONS` request (never cached, never from JWT) and returns `403` with `code: 'ORGANIZATION_SUSPENDED'`.
  - `TeamService.acceptInvitation` checks `organization_status` after setting org context and refuses suspended organizations with the same `403 ORGANIZATION_SUSPENDED`.
  - `OverdueInvoicesService.run()` skips organizations with `organization_status.status = 'suspended'` (`FOR UPDATE OF i SKIP LOCKED`) and processes them on the next run after reactivation.
  - `GET /organizations/current` returns `status` (`active | suspended`), never `reason`.
  - **GET-route write audit:** Inspected every `@Get()` controller handler in `backend/src/` (including `GET /invoicing/invoices/:id/pdf`, `GET /sales/quotations/:id/pdf`, `GET /files/local`, all CRM/sales/invoicing/payments/reports/organizations/team/auth/health/platform GET routes). **None write to the database** — PDF download URL endpoints only sign URLs for existing `pdfStorageKey` values.
  - Verified by unit tests (`organization-context.guard.spec.ts`) and dynamic route-discovery E2E in `backend/test/platform-organizations.e2e-spec.ts` (discovers all non-GET routes behind `OrganizationContextGuard` from NestJS metadata and asserts every one returns `403 ORGANIZATION_SUSPENDED` with a pre-suspension token, plus invitation acceptance refusal, reads/PDF URL succeeding, active org unaffected, overdue job skipping/resuming, and post-reactivation writes succeeding).

### T3 — Platform API
- **Status:** done
- **Files changed:**
  - `backend/src/platform/platform-permission.enum.ts`
  - `backend/src/platform/platform-role-permissions.ts`
  - `backend/src/platform/platform-data-source.service.ts`
  - `backend/src/platform/dto/platform-organizations-query.dto.ts`
  - `backend/src/platform/dto/suspend-organization.dto.ts`
  - `backend/src/platform/platform-organizations.service.ts`
  - `backend/src/platform/platform-organizations.controller.ts`
  - `backend/src/platform/platform.module.ts`
  - `backend/test/platform-organizations.e2e-spec.ts`
- **How verified:**
  - Added static permissions `platform.organizations.read` and `platform.organizations.manage` (granted to `owner`).
  - Added `GET /platform/organizations` (paginated, search by name, filter by status, member count, owner name/email, no money figures/invoices/customers), `GET /platform/organizations/:id` (plus members list and suspension reason/date when suspended), `POST /platform/organizations/:id/suspend` (reason 3–500 chars), and `POST /platform/organizations/:id/reactivate`.
  - Status update and `platform_audit_logs` entry (`platform.organization_suspended` / `platform.organization_reactivated` with reason) execute in a single DB transaction via `PlatformDataSourceService.transaction`.
  - Verified `409` on double-suspend / reactivate-active, `404` on unknown ID, `400` on invalid reason, and `401` for tenant tokens on all four routes.

### T4 — Frontend
- **Status:** done
- **Files changed:**
  - `frontend/src/platform/api.ts`
  - `frontend/src/platform/PlatformLayout.tsx`
  - `frontend/src/platform/PlatformOverviewPage.tsx`
  - `frontend/src/platform/PlatformOrganizationsPage.tsx`
  - `frontend/src/platform/PlatformOrganizationDetailPage.tsx`
  - `frontend/src/platform/PlatformShell.test.tsx`
  - `frontend/src/platform/PlatformOrganizations.test.tsx`
  - `frontend/src/App.tsx`
  - `frontend/src/lib/api.ts`
  - `frontend/src/features/organizations/api.ts`
  - `frontend/src/layout/AppLayout.tsx`
  - `frontend/src/layout/AppLayout.test.tsx`
- **How verified:**
  - Platform sidebar includes "Businesses" and collapses into a mobile top bar + drawer below `md` (works cleanly at 390px width).
  - Platform overview shows only the real total and suspended business counts (no invented metrics or financial figures).
  - Businesses list supports search, status filter, pagination, loading, empty, and error (`Retry`) states; detail page includes members list, Suspend dialog with required reason validation (3–500 chars), and Reactivate confirmation dialog.
  - Tenant `AppLayout` displays the permanent suspension banner (`"This business is suspended. You can view and download, but not make changes."`) when `currentOrg.status === 'suspended'`, disables Quick Create items for the suspended org, and `apiRequest` maps `code === 'ORGANIZATION_SUSPENDED'` to that exact message.
  - Verified by component tests (`PlatformShell.test.tsx`, `PlatformOrganizations.test.tsx`, `AppLayout.test.tsx`), full frontend test suite (24 files / 69 tests), lint, and production build.

### T5 — Carry-over (max `page` cap)
- **Status:** done
- **Files changed:**
  - `backend/src/platform/dto/platform-audit-logs-query.dto.ts`
  - `backend/src/platform/dto/platform-organizations-query.dto.ts`
  - `backend/src/reports/dto/report-query.dto.ts`
  - `backend/test/platform-organizations.e2e-spec.ts`
- **How verified:** Added `@Max(10_000)` to `page` on every paginated DTO (`PlatformAuditLogsQueryDto`, `PlatformOrganizationsQueryDto`, `CustomerPerformanceQueryDto`). Verified `page=1e20` returns `400` (never `500`) on all three paginated endpoints in E2E.

## Product Owner PowerShell commands

Run the new migration against your local dev database:

```powershell
cd backend
npm run migration:run
```

No new environment variables are required for this instruction.

## Command output

### Backend `lint` & `tsc --noEmit`
```text
> backend@0.0.1 lint
> oxlint src/ test/

Found 0 warnings and 0 errors.
Finished in 55ms on 250 files with 96 rules using 8 threads.

(npx tsc --noEmit exited with code 0, no output)
```

### Backend `test` (unit tests)
```text
> backend@0.0.1 test
> vitest run

 RUN  v4.1.11 D:/projects/bizflows/backend

 ✓ src/common/guards/organization-context.guard.spec.ts (9 tests) 24ms
 ✓ src/platform/platform-auth.service.spec.ts (4 tests) 233ms
 ... (20 other test files) ...

 Test Files  22 passed (22)
      Tests  190 passed (190)
   Start at  15:45:57
   Duration  8.64s
```

### Backend migration `up -> down -> up` (`bizflow_test`) and `up` (`bizflow`)
```text
=== MIGRATION UP (bizflow_test) ===
19 migrations are already loaded in the database.
20 migrations were found in the source code.
Migration CreateOrganizationStatusAndPlatformDirectory1788600000010 has been executed successfully.
query: COMMIT

=== MIGRATION DOWN (bizflow_test) ===
Migration CreateOrganizationStatusAndPlatformDirectory1788600000010 has been reverted successfully.
query: COMMIT

=== MIGRATION UP AGAIN (bizflow_test) ===
Migration CreateOrganizationStatusAndPlatformDirectory1788600000010 has been executed successfully.
query: COMMIT

=== MIGRATION UP (dev bizflow) ===
Migration CreateOrganizationStatusAndPlatformDirectory1788600000010 has been executed successfully.
query: COMMIT
```

### Backend `test:e2e` (3 consecutive runs)
```text
=== E2E RUN 1/3 ===
 ✓ test/platform-organizations.e2e-spec.ts (4 tests) 11909ms
 Test Files  15 passed (15)
      Tests  165 passed (165)
   Duration  34.25s

=== E2E RUN 2/3 ===
 ✓ test/platform-organizations.e2e-spec.ts (4 tests) 9311ms
 Test Files  15 passed (15)
      Tests  165 passed (165)
   Duration  31.44s

=== E2E RUN 3/3 ===
 ✓ test/platform-organizations.e2e-spec.ts (4 tests) 13640ms
 Test Files  15 passed (15)
      Tests  165 passed (165)
   Duration  41.71s
```

### Backend `build`
```text
> backend@0.0.1 build
> nest build
(exited with code 0)
```

### Frontend `lint`, `test` (`npx vitest run --maxWorkers=2`), and `build`
```text
> frontend@0.0.0 lint
> oxlint

Found 5 warnings and 0 errors.
Finished in 54ms on 106 files with 116 rules using 8 threads.

 RUN  v5.0.0 D:/projects/bizflows/frontend

 ✓ src/platform/PlatformOrganizations.test.tsx (2 tests) 3135ms
 ✓ src/platform/PlatformShell.test.tsx (3 tests) 1087ms
 ✓ src/layout/AppLayout.test.tsx (1 test) 341ms
 ... (21 other test files) ...

 Test Files  24 passed (24)
      Tests  69 passed (69)
   Duration  36.40s

> frontend@0.0.0 build
> tsc -b && vite build

dist/assets/PlatformOverviewPage-DNUcgD7L.js              2.48 kB │ gzip:   0.91 kB
dist/assets/PlatformLayout-C7r4zrO5.js                    3.36 kB │ gzip:   1.22 kB
dist/assets/PlatformAuditLogsPage-mWH1lk7T.js             3.37 kB │ gzip:   1.25 kB
dist/assets/PlatformOrganizationsPage-CtwjFLpY.js         4.99 kB │ gzip:   1.71 kB
dist/assets/PlatformOrganizationDetailPage-CrJOmwpl.js    7.45 kB │ gzip:   2.48 kB
✓ built in 1.69s
```

## Migrations added
- `backend/src/database/migrations/1788600000010-CreateOrganizationStatusAndPlatformDirectory.ts` (`CreateOrganizationStatusAndPlatformDirectory1788600000010`)

## Deviations from the instruction
None.

## Observations and open questions
- Updated the denial test in `backend/test/platform.e2e-spec.ts` (from INSTRUCTION-003) so it asserts denial on `invoices`, `customers`, `payments`, and `users.password_hash` rather than asserting zero `SELECT` on `organizations`/`users`, since T1 intentionally grants column-scoped directory `SELECT` on `organizations`, `memberships`, and `users`. The complete privilege inventory across all tables and columns is verified in `backend/test/platform-organizations.e2e-spec.ts`.

## Rework 1

Addressed **R1**, **R2**, and **R3** from `docs/supervision/reviews/REVIEW-004.md` only.

### Changes
- **R1 (Atomic concurrent suspend & reactivate):**
  - `backend/src/platform/platform-organizations.service.ts`:
    - `suspend`: replaced `SELECT ... FOR UPDATE` + unconditional upsert with an atomic conditional `INSERT INTO organization_status ... ON CONFLICT (organization_id) DO UPDATE ... WHERE organization_status.status <> 'suspended' RETURNING organization_id`, throwing `409 ConflictException` before writing any audit entry when 0 rows return.
    - `reactivate`: added `AND status = 'suspended' RETURNING organization_id` to the `UPDATE`, throwing `409 ConflictException` before writing any audit entry when 0 rows return.
  - `backend/test/platform-organizations.e2e-spec.ts`: added E2E test sending 8 parallel `POST .../suspend` requests to 3 brand-new businesses and asserting `[200, 409×7]` + exactly 1 `platform.organization_suspended` audit entry each, followed by 8 parallel `POST .../reactivate` requests asserting `[200, 409×7]` + exactly 1 `platform.organization_reactivated` audit entry each.
- **R2 (Timezone-safe `createdAt` in platform queries):**
  - `backend/src/platform/platform-organizations.service.ts`: cast `o.created_at::timestamptz` (in `list` and `findById`) and `m.created_at::timestamptz` (in `findById`) without altering table columns.
  - `backend/test/platform-organizations.e2e-spec.ts`: added E2E test running against an isolated `AppModule` whose DB connection session timezone differs from Node's timezone, asserting `createdAt` from list, detail, and member rows is within 1 minute of real time.
- **R3 (Reject NUL characters with 400):**
  - `backend/src/platform/dto/platform-organizations-query.dto.ts` (`search`) and `backend/src/platform/dto/suspend-organization.dto.ts` (`reason`): added `@Matches(/^[^\0]*$/)` validation.
  - `backend/test/platform-organizations.e2e-spec.ts`: added E2E test asserting `400` (never `500`) for `GET /platform/organizations?search=abc%00def` and `POST /platform/organizations/:id/suspend` with `{ reason: 'Invalid\u0000reason' }`.

### Command output (Rework 1)

#### Backend `lint`, `tsc --noEmit`, `test`, `build`
```text
> backend@0.0.1 lint
> oxlint src/ test/

Found 0 warnings and 0 errors.
Finished in 127ms on 250 files with 96 rules using 8 threads.

(npx tsc --noEmit exited with code 0, no output)

> backend@0.0.1 test
> vitest run

 Test Files  22 passed (22)
      Tests  190 passed (190)
   Duration  4.83s

> backend@0.0.1 build
> nest build
(exited with code 0)
```

#### Backend `test:e2e` (3 consecutive runs)
```text
=== E2E RUN 1/3 ===
 ✓ test/platform-organizations.e2e-spec.ts (7 tests) 11743ms
 Test Files  15 passed (15)
      Tests  168 passed (168)
   Duration  30.48s

=== E2E RUN 2/3 ===
 ✓ test/platform-organizations.e2e-spec.ts (7 tests) 13644ms
 Test Files  15 passed (15)
      Tests  168 passed (168)
   Duration  33.47s

=== E2E RUN 3/3 ===
 ✓ test/platform-organizations.e2e-spec.ts (7 tests) 12086ms
 Test Files  15 passed (15)
      Tests  168 passed (168)
   Duration  32.36s
```
