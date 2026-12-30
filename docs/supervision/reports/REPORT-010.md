# REPORT-010

- **Branch**: `supervision/010`
- **Base commit (`main`)**: `096ef2933c67bb51d55aeb910b40a39b9bc204ea`
- **Head commit (before report commit)**: `8d4d83b`

## Per task

### Part A — Two test defects (REVIEW-009 T1, T2)
- **Status**: done
- **Commit**: `1c44393`
- **Files changed**:
  - `backend/test/connection-pool.e2e-spec.ts`: added `await app.listen(0);` after `await app.init();`.
  - `backend/test/invoicing.e2e-spec.ts`: built the backdated `due_date` in both overdue-job tests from the UTC day (`Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1)` formatted as `YYYY-MM-DD`). No production code and no assertions changed.
  - `backend/test/utils/backdate-for-testing.ts`: widened test helper `value` parameter from `Date` to `Date | string` so `YYYY-MM-DD` UTC dates pass straight through to PostgreSQL `date` columns regardless of local timezone.
- **How verified**: Ran the full e2e suite with `TZ=Pacific/Kiritimati` (UTC+14) both immediately after Part A (20/20 files, 191/191 tests) and on the final branch (22/22 files, 196/196 tests). Nothing failed under `TZ=Pacific/Kiritimati`.

### Part B — Refuse to start with unsafe production settings
- **Status**: done
- **Commit**: `35a47fb`
- **Files changed**:
  - `backend/src/config/env.validation.ts`: added `CORS_ORIGINS` to `envValidationSchema`, implemented `collectProductionEnvErrors()` and `validateEnv()` enforcing all production rules when `NODE_ENV=production` (JWT secrets >= 32 chars, distinct, and not `.env.example` values; DB URLs not using any repository dev password; `EMAIL_DRIVER=smtp`, non-empty `SMTP_HOST`, and `SMTP_FROM_ADDRESS` not at `bizflow.example`; `STORAGE_DRIVER` not `memory` and all driver-specific required settings present including `STORAGE_LOCAL_SIGNING_SECRET`, `STORAGE_LOCAL_DIR`, `API_PUBLIC_URL` for `local` and `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_REGION` for `s3`; `APP_BASE_URL` `https:` and not localhost; `CORS_ORIGINS` non-empty, no `*`, no localhost). All failing settings are named in one error message and no secret/password values are ever printed. Development and test continue to behave as before.
  - `backend/src/app.module.ts`: switched `ConfigModule.forRoot` from `validationSchema` to `validate: validateEnv`.
  - `backend/src/config/env.validation.spec.ts`: 35 unit tests covering valid production configs (`s3` and `local`), every rule failing on its own, multi-failure aggregation without leaking values, and unchanged `development`/`test` behavior.
- **How verified**: `npm run test` (35/35 in `env.validation.spec.ts`, 232/232 total).

### Part C — Database role passwords
- **Status**: done
- **Commit**: `6851419` (plus `8d4d83b` for e2e group isolation in `vitest.config.e2e.ts`)
- **Files changed**:
  - `backend/src/database/scripts/set-role-passwords.ts`: connects via `MIGRATION_DATABASE_URL` (`logging: false`), extracts and URL-decodes passwords from `DATABASE_URL`, `SYSTEM_DATABASE_URL`, and `PLATFORM_DATABASE_URL`, and updates `bizflow_app`, `bizflow_system`, and `bizflow_platform` inside one transaction using `set_config('bizflow.tmp_role_password', $1, true)` + `EXECUTE format('ALTER ROLE %I WITH PASSWORD %L', ...)` so passwords never appear in SQL text and quotes/`$`/`$$`/special characters are handled natively by PostgreSQL. Never prints or logs any password or SQL; safe to run twice.
  - `backend/package.json`: added `"db:set-role-passwords": "tsx src/database/scripts/set-role-passwords.ts"`.
  - `backend/test/set-role-passwords.e2e-spec.ts`: tests CLI execution and stdout/stderr redaction, idempotent second run, passwords containing `'`, `"`, `$`, and `$$`, login with new passwords, refusal of old passwords, and guaranteed restoration of original passwords in `finally`.
  - `backend/vitest.config.e2e.ts`: runs `set-role-passwords.e2e-spec.ts` in its own `sequence.groupOrder` after parallel e2e tests so rotating cluster-wide role passwords never races concurrent e2e suites.
- **Does re-running any migration reset a password?**
  - Running `npm run migration:run` on an already-migrated database does **not** re-execute already-applied migrations (TypeORM skips them via the `migrations` table), so no password is reset.
  - Even if `1788549000000-CreateAppRole.ts` or `1788600000000-CreateSystemRole.ts` `up()` is executed while `bizflow_app` / `bizflow_system` already exist, both guard creation with `IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = ...)` and do **not** run `ALTER ROLE`.
  - However, **reverting and re-running** `CreateAppRole` or `CreateSystemRole` (`down()` executes `DROP ROLE IF EXISTS ...`, then `up()` recreates the role with the hard-coded dev password) **does** reset `bizflow_app` / `bizflow_system` to their dev passwords, and running migrations on a fresh database initially creates them with dev passwords.
  - `1788600000009-CreatePlatformIdentity.ts` executes `ELSE ALTER ROLE bizflow_platform WITH LOGIN PASSWORD ...` using the password from `PLATFORM_DATABASE_URL`, so reverting and re-running it sets `bizflow_platform`'s password to whatever is currently in `PLATFORM_DATABASE_URL` (not a hard-coded password).
  - Therefore, run `npm run db:set-role-passwords` after initial migrations and after any migration revert/re-run.
- **How verified**: `npm run db:set-role-passwords` and `test/set-role-passwords.e2e-spec.ts` across all 5 full e2e runs.

### Part D — Behind a web server, and slow mail
- **Status**: done
- **Commit**: `ec605ca`
- **Files changed**:
  - `backend/src/config/env.validation.ts`: added `TRUST_PROXY_HOPS` (integer >= 0, default `0`) and `SMTP_TIMEOUT_MS` (positive integer, default `10000`).
  - `backend/src/common/config/trust-proxy.config.ts` & `backend/src/main.ts`: configures Express `trust proxy` from `TRUST_PROXY_HOPS` (`hops > 0 ? hops : false`).
  - `backend/src/common/email/smtp-email.provider.ts`: applies `SMTP_TIMEOUT_MS` to `connectionTimeout`, `greetingTimeout`, and `socketTimeout`.
  - `backend/src/auth/auth.service.ts`: `resendVerification` now issues the token and dispatches `deliverVerificationMail` via `setImmediate(...)` after the response (matching `forgotPassword`), logging failures safely without exposing the token or link.
  - `backend/test/proxy-and-smtp-timeout.e2e-spec.ts`: tests `TRUST_PROXY_HOPS=0` (forged `X-Forwarded-For` ignored, cannot escape limit), `TRUST_PROXY_HOPS=1` (counts per real client behind one proxy, ignores forged leftmost hop), and `SMTP_TIMEOUT_MS=500` against a local TCP server that accepts and stays silent (send fails in time, invoice remains `draft` / `sentAt: null`, `/health` and `/auth/me` continue working).
  - `backend/test/email-verification.e2e-spec.ts`: updated resend verification checks to wait for async delivery and added a test proving `POST /auth/resend-verification` returns immediately without waiting for a slow email provider.
- **How verified**: `test/proxy-and-smtp-timeout.e2e-spec.ts`, `test/email-verification.e2e-spec.ts`, and all 5 full e2e runs.

### Part E — Deployment notes
- **Status**: done
- **Commit**: `7e890cd`
- **Files changed**:
  - `docs/deployment.md`: documents every production environment variable (backend + frontend `VITE_API_URL`), the single-instance in-memory rate-limit constraint, secret generation, deployment/startup order (`migration:run` -> `db:set-role-passwords` -> `platform:create-owner` -> `start:prod`), and database (`pg_dump` / `pg_restore`) + document (`S3_BUCKET` / `STORAGE_LOCAL_DIR`) backup and restore commands.
- **How verified**: Cross-checked every variable name, default, and CLI command against `backend/src/config/env.validation.ts`, `backend/package.json`, `backend/src/main.ts`, `backend/src/common/storage/*`, `backend/src/common/email/*`, and `frontend/src/*/api.ts`.

---

## Command output

### Backend: lint, tsc --noEmit, unit tests, build

```text
=== BACKEND LINT ===

> backend@0.0.1 lint
> oxlint src/ test/

Found 0 warnings and 0 errors.
Finished in 25ms on 280 files with 96 rules using 8 threads.

=== BACKEND TSC ===
(npx tsc --noEmit exited with code 0, no output)

=== BACKEND UNIT ===

> backend@0.0.1 test
> vitest run

 RUN  v4.1.11 D:/projects/bizflows/backend

 ✓ src/config/env.validation.spec.ts (35 tests) 137ms
 ✓ src/app.controller.spec.ts (1 test) 397ms
 ✓ src/platform/platform-auth.service.spec.ts (4 tests) 113ms
 ✓ src/auth/auth.service.spec.ts (11 tests) 2195ms
 ✓ src/organizations/organizations.service.spec.ts (6 tests) 27ms
 ✓ src/reports/reports-export.service.spec.ts (2 tests) 439ms
 ✓ src/organizations/team.service.spec.ts (8 tests) 63ms
 ✓ src/sales/quotations/quotations.service.spec.ts (12 tests) 235ms
 ✓ src/sales/tax-calculation.service.spec.ts (16 tests) 20ms
 ✓ src/payments/payments.service.spec.ts (11 tests) 66ms
 ✓ src/invoicing/invoices.service.spec.ts (11 tests) 181ms
 ✓ src/common/database/tenant-scoped.repository.spec.ts (7 tests) 22ms
 ✓ src/sales/catalog-items.service.spec.ts (8 tests) 22ms
 ✓ src/sales/tax-rules.service.spec.ts (5 tests) 118ms
 ✓ src/common/guards/organization-context.guard.spec.ts (9 tests) 140ms
 ✓ src/invoicing/invoice-status.state-machine.spec.ts (28 tests) 18ms
 ✓ src/crm/customers.service.spec.ts (4 tests) 17ms
 ✓ src/invoicing/credit-notes.service.spec.ts (4 tests) 21ms
 ✓ src/crm/leads.service.spec.ts (4 tests) 17ms
 ✓ src/sales/quotations/quotation-status.state-machine.spec.ts (18 tests) 14ms
 ✓ src/common/permissions/role-permissions.spec.ts (9 tests) 13ms
 ✓ src/reports/csv.util.spec.ts (5 tests) 8ms
 ✓ src/reports/reports.service.spec.ts (6 tests) 19ms
 ✓ src/common/guards/permission.guard.spec.ts (5 tests) 13ms
 ✓ src/users/users.service.spec.ts (3 tests) 11ms

 Test Files  25 passed (25)
      Tests  232 passed (232)
   Start at  09:17:17
   Duration  11.24s (transform 16.54s, setup 0ms, import 49.04s, tests 4.33s, environment 6ms)

=== BACKEND BUILD ===

> backend@0.0.1 build
> nest build
(exited with code 0)
```

### Backend: e2e x3, e2e with `DB_POOL_MAX=1`, and e2e with `TZ=Pacific/Kiritimati`

```text
=== E2E RUN 1 ===
> backend@0.0.1 test:e2e
> vitest run --config ./vitest.config.e2e.ts

 Test Files  22 passed (22)
      Tests  196 passed (196)
   Start at  09:28:58
   Duration  64.09s (transform 19.86s, setup 0ms, import 130.02s, tests 230.81s, environment 5ms)

=== E2E RUN 2 ===
> backend@0.0.1 test:e2e
> vitest run --config ./vitest.config.e2e.ts

 Test Files  22 passed (22)
      Tests  196 passed (196)
   Start at  09:30:03
   Duration  59.25s (transform 15.67s, setup 0ms, import 108.16s, tests 211.22s, environment 5ms)

=== E2E RUN 3 ===
> backend@0.0.1 test:e2e
> vitest run --config ./vitest.config.e2e.ts

 Test Files  22 passed (22)
      Tests  196 passed (196)
   Start at  09:31:03
   Duration  53.78s (transform 15.53s, setup 0ms, import 98.84s, tests 198.90s, environment 5ms)

=== E2E DB_POOL_MAX=1 ===
> backend@0.0.1 test:e2e
> vitest run --config ./vitest.config.e2e.ts

 Test Files  22 passed (22)
      Tests  196 passed (196)
   Start at  09:31:59
   Duration  55.15s (transform 16.06s, setup 0ms, import 111.08s, tests 185.12s, environment 4ms)

=== E2E TZ=Pacific/Kiritimati ===
> backend@0.0.1 test:e2e
> vitest run --config ./vitest.config.e2e.ts

 ✓  e2e  test/invoicing.e2e-spec.ts (23 tests)
 ✓  e2e  test/connection-pool.e2e-spec.ts (3 tests)
 ✓  e2e  test/proxy-and-smtp-timeout.e2e-spec.ts (3 tests)
 ✓  e2e-platform-orgs  test/platform-organizations.e2e-spec.ts (7 tests) 4143ms
 ✓  e2e-role-passwords  test/set-role-passwords.e2e-spec.ts (1 test) 1484ms

 Test Files  22 passed (22)
      Tests  196 passed (196)
   Start at  21:32:55
   Duration  50.22s (transform 9.89s, setup 0ms, import 98.76s, tests 169.33s, environment 5ms)
```

### Frontend: lint, test, build

```text
=== FRONTEND LINT ===

> frontend@0.0.0 lint
> oxlint

Found 5 warnings and 0 errors.
Finished in 163ms on 127 files with 116 rules using 8 threads.

=== FRONTEND TEST ===

> frontend@0.0.0 test
> vitest run

 RUN  v5.0.0 D:/projects/bizflows/frontend

 Test Files  33 passed (33)
      Tests  117 passed (117)
   Start at  09:21:05
   Duration  30.75s (tests 37%, environment 32%, import 22%, setup 5%, transform 4%)

=== FRONTEND BUILD ===

> frontend@0.0.0 build
> tsc -b && vite build

vite v8.2.2 building client environment for production...
✓ 1106 modules transformed.
✓ built in 8.18s
```

---

## Migrations added

None. No existing migrations were edited.

## Deviations from the instruction

- Added a small sixth commit (`8d4d83b`) to `backend/vitest.config.e2e.ts` placing `platform-organizations.e2e-spec.ts` in its own `sequence.groupOrder` (`1`, between the main parallel e2e group `0` and `set-role-passwords.e2e-spec.ts` in `2`). Both `invoicing.e2e-spec.ts` and `platform-organizations.e2e-spec.ts` invoke the global `OverdueInvoicesService.run()` across all organizations; with the new e2e files added, their parallel timing overlapped and caused intermittent races (`expected 'overdue' to be 'sent'` in `platform-organizations.e2e-spec.ts` or `expected [] to include <id>` in `invoicing.e2e-spec.ts`). No test code or assertions were changed.

## Observations and open questions

- `1788600000009-CreatePlatformIdentity.ts` interpolates `PLATFORM_DATABASE_URL`'s password inside a `DO $$ ... $$` block (only escaping `'`). If someone ever runs that initial migration on a brand-new database with a `PLATFORM_DATABASE_URL` password containing `$$`, that historical migration's `DO $$` delimiter would break. Using URL-safe base64 (`openssl rand -base64 48` or `base64url`) avoids `$$`, and `npm run db:set-role-passwords` handles `$$` and all other special characters safely afterwards.
- `POST /auth/register` still awaits `sendVerificationEmailSafely` (which catches errors so registration never fails, but waits up to `SMTP_TIMEOUT_MS` if SMTP is silent). Moving registration verification email dispatch after the response (matching `forgot-password` and `resend-verification`) could be a small follow-up if desired.

---

## Rework 1 — F1 (`docs/deployment.md` PostgreSQL restore procedure)

### Changes made
- Updated `docs/deployment.md` (`PostgreSQL backup` and `PostgreSQL restore`):
  - Replaced the old restore procedure (`migration:run` + `pg_restore --clean`) with restoring **only into a brand-new, empty database** with no migrations run beforehand and no `--clean` flag.
  - Added an explicit warning explaining why restoring over an existing or already-migrated database is not allowed (`ALTER DEFAULT PRIVILEGES` set by migrations causes recreated tables to inherit `SELECT, INSERT, UPDATE, DELETE` grants for `bizflow_app` and `bizflow_system`, which the dump does not revoke).
  - Added the exact `CREATE ROLE` commands for a new PostgreSQL server, including all migration-defined attributes (`NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS` for `bizflow_app` and `bizflow_platform`; `NOSUPERUSER NOCREATEDB NOCREATEROLE BYPASSRLS` for `bizflow_system`).
  - Documented the exact order: stop API -> create roles (new server only) -> create empty database -> `pg_restore --no-owner --single-transaction` -> `npm run db:set-role-passwords` -> verify permissions -> restore documents -> point API at restored database and start.
  - Added the post-restore permission verification query and its exact expected 10-row output.
  - Updated `pg_dump` to pass `--dbname="$MIGRATION_DATABASE_URL"` explicitly (so flags work identically on both GNU and POSIX/Windows `getopt`).
- No application code, test, or migration files were changed. E1 and E2 were not started (deferred per review).

### Verification on a throwaway database (`bizflow_restore_verify_tmp`)

```text
=== 1. pg_dump ===
pg_dump --dbname=postgres://bizflow:***@localhost:5432/bizflow_test --format=custom --no-owner --file=bizflow-throwaway.dump
pg_dump exit=0

=== 2. CREATE DATABASE (empty, no migrations) ===
NOTICE:  database "bizflow_restore_verify_tmp" does not exist, skipping
DROP DATABASE
CREATE DATABASE

=== 3. pg_restore (no --clean) ===
pg_restore --dbname=postgres://bizflow:***@localhost:5432/bizflow_restore_verify_tmp --no-owner --single-transaction bizflow-throwaway.dump
pg_restore exit=0

=== 4. db:set-role-passwords ===
> backend@0.0.1 db:set-role-passwords
> tsx src/database/scripts/set-role-passwords.ts

Updated passwords for roles: bizflow_app, bizflow_system, bizflow_platform.

=== 5. Permission verification query ===
      table_name       |     grantee      |       privileges       
-----------------------+------------------+------------------------
 organization_status   | bizflow_platform | INSERT, SELECT, UPDATE
 plans                 | bizflow_app      | SELECT
 plans                 | bizflow_platform | SELECT
 plans                 | bizflow_system   | SELECT
 platform_audit_logs   | bizflow_platform | INSERT, SELECT
 platform_users        | bizflow_platform | SELECT
 subscription_payments | bizflow_platform | INSERT, SELECT
 subscriptions         | bizflow_app      | SELECT
 subscriptions         | bizflow_platform | SELECT
 subscriptions         | bizflow_system   | SELECT
(10 rows)

=== 6. Prove bizflow_app cannot read platform_users ===
psql -d postgres://bizflow_app:***@localhost:5432/bizflow_restore_verify_tmp -c "SELECT email, password_hash FROM platform_users;"
ERROR:  permission denied for table platform_users
bizflow_app SELECT platform_users exit=1

=== 7. Cleanup throwaway DB and dump ===
DROP DATABASE
```
