# REPORT-003

- **Branch:** `supervision/003`
- **Base commit:** `e716f15abf49f4f275082ad22b85b055d1c64106` (`main`)
- **Head commit:** See `git log -1` on `supervision/003` (this report is committed alongside the implementation)

## Per task

### T0 — Fix unparseable `paidAt` on `POST /payments`
- **Status:** done
- **Files changed:**
  - `backend/src/payments/payments.service.ts`
  - `backend/test/payments.e2e-spec.ts`
- **How verified:** Added `Number.isNaN(paidAt.getTime())` check throwing `BadRequestException('Invalid payment date')` (400). Verified by new E2E test `returns 400 (never 500) for an unparseable ISO week date in paidAt (T0)` in `backend/test/payments.e2e-spec.ts` (passed in all 3 consecutive E2E runs).

### T1 — Database migration for platform identity & least-privilege role
- **Status:** done
- **Files changed:**
  - `backend/src/database/migrations/1788600000009-CreatePlatformIdentity.ts`
  - `backend/test/platform.e2e-spec.ts`
- **How verified:**
  - Reads `bizflow_platform` password from `PLATFORM_DATABASE_URL` (no password hard-coded in migration or source; throws a clear error if unset or missing password).
  - Creates `platform_users_role_enum`, `platform_users`, `platform_audit_logs` (all timestamps `timestamptz`), and `BEFORE UPDATE OR DELETE` trigger `reject_platform_audit_log_mutation()`.
  - Revokes all privileges on both tables from `PUBLIC`, `bizflow_app`, and `bizflow_system`; grants `USAGE ON SCHEMA public`, `SELECT, UPDATE ("last_login_at")` on `platform_users`, and `SELECT, INSERT` on `platform_audit_logs` to `bizflow_platform`.
  - Verified `migration:run -> migration:revert -> migration:run` on `bizflow_test`, `migration:run` on `bizflow`, and E2E privilege/denial/trigger checks in `backend/test/platform.e2e-spec.ts`.

### T2 — Isolated `backend/src/platform/` module & endpoints
- **Status:** done
- **Files changed:**
  - `backend/src/platform/platform-role.enum.ts`
  - `backend/src/platform/platform-permission.enum.ts`
  - `backend/src/platform/platform-role-permissions.ts`
  - `backend/src/platform/entities/platform-user.entity.ts`
  - `backend/src/platform/entities/platform-audit-log.entity.ts`
  - `backend/src/platform/platform-data-source.service.ts`
  - `backend/src/platform/dto/platform-login.dto.ts`
  - `backend/src/platform/dto/platform-audit-logs-query.dto.ts`
  - `backend/src/platform/decorators/current-platform-user.decorator.ts`
  - `backend/src/platform/decorators/require-platform-permission.decorator.ts`
  - `backend/src/platform/guards/platform-auth.guard.ts`
  - `backend/src/platform/guards/platform-permission.guard.ts`
  - `backend/src/platform/platform-audit.service.ts`
  - `backend/src/platform/platform-auth.service.ts`
  - `backend/src/platform/platform-auth.controller.ts`
  - `backend/src/platform/platform-audit.controller.ts`
  - `backend/src/platform/platform.module.ts`
  - `backend/src/app.module.ts`
  - `backend/src/config/env.validation.ts`
  - `backend/vitest.config.e2e.ts`
  - `backend/src/platform/platform-auth.service.spec.ts`
  - `backend/test/platform.e2e-spec.ts`
- **How verified:**
  - Dedicated `PlatformDataSourceService` (`PLATFORM_DATABASE_URL`), excluded `api/v1/platform` and `api/v1/platform/{*path}` from `TenantContextMiddleware`.
  - Joi validation requires `PLATFORM_DATABASE_URL` and `PLATFORM_JWT_SECRET` (≥32 chars, distinct from both `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET`).
  - HS256 JWT (`aud: 'bizflow-platform'`, 30m, no refresh token); per-request `isActive` and `tokenVersion` checks; `owner`-only permission guard; throttled `POST /platform/auth/login` with constant-time dummy hash, uniform 401 message, and audit rows for both `platform.login_succeeded` and `platform.login_failed`; `GET /platform/auth/me`; `GET /platform/audit-logs` (paginated, newest first); no registration/create-user endpoint.
  - Verified by unit tests (`platform-auth.service.spec.ts`, 4 tests) and E2E tests (`platform.e2e-spec.ts`, 8 tests across 3 consecutive runs).

### T3 — Operator CLI script `platform:create-owner`
- **Status:** done
- **Files changed:**
  - `backend/src/platform/scripts/create-platform-owner.ts`
  - `backend/package.json`
  - `backend/test/platform.e2e-spec.ts`
- **How verified:**
  - Connects via `MIGRATION_DATABASE_URL`, supports interactive hidden TTY prompt or `PLATFORM_OWNER_PASSWORD` env var, enforces ≥12-char password, lowercases/trims email, refuses duplicates, hashes with `bcryptjs` (cost 12), inserts `platform_users` (`role = 'owner'`) + `platform_audit_logs` (`platform.owner_created`), and never prints the password.
  - Verified via E2E CLI execution against `bizflow_test`. **No real owner account was created in the dev `bizflow` database.**

### T4 — Lazy `/platform` frontend shell
- **Status:** done
- **Files changed:**
  - `frontend/src/platform/auth-store.ts`
  - `frontend/src/platform/api.ts`
  - `frontend/src/platform/RequirePlatformAuth.tsx`
  - `frontend/src/platform/PlatformLayout.tsx`
  - `frontend/src/platform/PlatformLoginPage.tsx`
  - `frontend/src/platform/PlatformOverviewPage.tsx`
  - `frontend/src/platform/PlatformAuditLogsPage.tsx`
  - `frontend/src/platform/PlatformShell.test.tsx`
  - `frontend/src/App.tsx`
- **How verified:**
  - Lazy-loaded routes `/platform/login`, `/platform`, `/platform/audit-logs` (confirmed separate Vite chunks in `npm run build`).
  - Dark sidebar layout ("BizFlow Platform"), independent Zustand `sessionStorage` auth store (`bizflow-platform-auth`), separate API client (no `X-Organization-Id`, clears only platform auth store on 401), loading state + `QueryErrorBanner` with `Retry`, plain overview (signed-in name + sentence that tenant management comes next; no invented numbers/charts), zero links from tenant app to `/platform`.
  - Verified by `frontend/src/platform/PlatformShell.test.tsx` (3 tests), full frontend test suite (22 files / 66 tests), lint, and build.

### T5 — Env example, CI, setup script, and boundary documentation
- **Status:** done
- **Files changed:**
  - `backend/.env.example`
  - `.github/workflows/ci.yml`
  - `scripts/setup-db.ps1`
  - `docs/architecture/platform-boundary.md`
- **How verified:** Added `PLATFORM_DATABASE_URL` and `PLATFORM_JWT_SECRET` to `backend/.env.example` and `.github/workflows/ci.yml`, updated `scripts/setup-db.ps1` header comment, and authored `docs/architecture/platform-boundary.md`.

## Product Owner local setup steps (PowerShell)

1. Add the two new platform environment variables to `backend\.env` (pick a distinct ≥32-character secret for `PLATFORM_JWT_SECRET`):

```powershell
Add-Content -Path backend\.env -Value @"

PLATFORM_DATABASE_URL=postgres://bizflow_platform:bizflow_platform_dev_password@localhost:5432/bizflow
PLATFORM_JWT_SECRET=dev-platform-secret-distinct-from-tenant-0123456789
"@
```

2. Run the new migration (creates the `bizflow_platform` role, `platform_users`, `platform_audit_logs`, trigger, and grants):

```powershell
cd backend
npm run migration:run
```

3. Create your real platform owner account interactively (prompts for a hidden password of at least 12 characters):

```powershell
npm run platform:create-owner -- --email your-email@example.com --name "Your Name"
```

4. Start backend and frontend as usual, then visit `http://localhost:5173/platform/login`.

## Command output

### Backend `lint` & `tsc --noEmit`
```text
> backend@0.0.1 lint
> oxlint src/ test/

Found 0 warnings and 0 errors.
Finished in 85ms on 243 files with 96 rules using 8 threads.

(npx tsc --noEmit exited with code 0, no output)
```

### Backend `test` (unit tests)
```text
> backend@0.0.1 test
> vitest run

 RUN  v4.1.11 D:/projects/bizflows/backend

 ✓ src/platform/platform-auth.service.spec.ts (4 tests) 381ms
 ... (21 other test files) ...

 Test Files  22 passed (22)
      Tests  188 passed (188)
   Start at  14:32:53
   Duration  16.32s
```

### Backend migration `up -> down -> up` (`bizflow_test`) and `up` (`bizflow`)
```text
=== MIGRATION UP (bizflow_test) ===
18 migrations are already loaded in the database.
19 migrations were found in the source code.
Migration CreatePlatformIdentity1788600000009 has been executed successfully.
query: COMMIT

=== MIGRATION DOWN (bizflow_test) ===
Migration CreatePlatformIdentity1788600000009 has been reverted successfully.
query: COMMIT

=== MIGRATION UP AGAIN (bizflow_test) ===
Migration CreatePlatformIdentity1788600000009 has been executed successfully.
query: COMMIT

=== MIGRATION UP (dev bizflow) ===
Migration CreatePlatformIdentity1788600000009 has been executed successfully.
query: COMMIT
```

### Backend `test:e2e` (3 consecutive runs)
```text
=== E2E RUN 1/3 ===
 ✓ test/platform.e2e-spec.ts (8 tests) 54729ms
 Test Files  14 passed (14)
      Tests  161 passed (161)
   Duration  147.02s

=== E2E RUN 2/3 ===
 ✓ test/platform.e2e-spec.ts (8 tests) 35925ms
 Test Files  14 passed (14)
      Tests  161 passed (161)
   Duration  69.03s

=== E2E RUN 3/3 ===
 ✓ test/platform.e2e-spec.ts (8 tests) 25624ms
 Test Files  14 passed (14)
      Tests  161 passed (161)
   Duration  63.00s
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
Finished in 125ms on 102 files with 116 rules using 8 threads.

 RUN  v5.0.0 D:/projects/bizflows/frontend

 ✓ src/platform/PlatformShell.test.tsx (3 tests) 2030ms
 ... (21 other test files) ...

 Test Files  22 passed (22)
      Tests  66 passed (66)
   Start at  14:43:21
   Duration  43.09s

> frontend@0.0.0 build
> tsc -b && vite build

✓ 493 modules transformed.
dist/assets/RequirePlatformAuth-DrI8MKTB.js          0.32 kB │ gzip:   0.25 kB
dist/assets/PlatformOverviewPage-DfEDjmCi.js         1.40 kB │ gzip:   0.69 kB
dist/assets/PlatformLayout-Cw8KGbO1.js               2.01 kB │ gzip:   0.87 kB
dist/assets/PlatformLoginPage-CRM2yG0h.js            2.42 kB │ gzip:   1.09 kB
dist/assets/PlatformAuditLogsPage-Bda59HRf.js        3.37 kB │ gzip:   1.25 kB
✓ built in 1.28s
```

## Migrations added
- `backend/src/database/migrations/1788600000009-CreatePlatformIdentity.ts` (`CreatePlatformIdentity1788600000009`)

## Deviations from the instruction
None.

## Observations and open questions
- On Windows local Postgres where `bizflow` (dev) and `bizflow_test` (E2E) share cluster-level roles, `CreatePlatformIdentity1788600000009.down()` wraps `DROP ROLE bizflow_platform` in an exception handler for `dependent_objects_still_exist` so reverting on one database succeeds cleanly when the other database still holds grants for the role.
- `create-platform-owner.ts` uses TypeORM's `DataSource` rather than importing `pg` directly so no `@types/pg` dependency was needed.
