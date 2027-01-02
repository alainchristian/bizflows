# Report 017 — Close the Gaps Before Going Online

Branch: `supervision/017` (branched from `main` at `9334535`)

## Commits (in order)

1. **Part A (`484fbdb`)**: `feat(security): centrally reject NUL and unpaired surrogates across all routes (Part A)`
2. **Part B (`6320233`)**: `feat(email): cap concurrent document sends and dispatch auth mail post-commit (Part B)`
3. **Part C (`0b80844`)**: `feat(ops): add Redis/DB health check, graceful shutdown, backup/restore scripts, and Linux guide (Part C)`

---

## Part A — No server errors from text input

- Added `backend/src/common/middleware/reject-unsafe-text.middleware.ts` (`RejectUnsafeTextMiddleware`, `stringHasNulOrLoneSurrogate`, `valueHasNulOrLoneSurrogate`).
- Wired `RejectUnsafeTextMiddleware` in `backend/src/app.module.ts` on `{*path}` immediately after `PublicDocumentHeadersMiddleware` and before `TenantContextMiddleware`, so unsafe input is rejected with `400 Bad Request` before any DB transaction opens.
- Checks every request body (recursively across nested objects, arrays, and object keys), query string (decoded and parsed values/keys), and URL path (raw and decoded) across tenant, platform, and public routes without silently altering any input.
- Existing stricter public quotation validation rules remain untouched.
- Added e2e coverage in `backend/test/unsafe-text-rejection.e2e-spec.ts`.

---

## Part B — Mail must not block the app (REVIEW-010 E1, E2)

### B1 — Protecting the DB pool against a silent/hanging SMTP server

- **Design choice**: Added `DocumentEmailLimiterService` (`backend/src/common/email/document-email-limiter.service.ts`), wired into `InvoicesService.send()` and `QuotationsService.send()`, capping simultaneous synchronous document email sends strictly below `DB_POOL_MAX` (`EMAIL_SEND_MAX_CONCURRENT`, defaulting to `min(floor(DB_POOL_MAX / 2), DB_POOL_MAX - 2)` and always clamped to `<= DB_POOL_MAX - 1`).
- **Rationale**: `send()` holds a `FOR UPDATE` row lock across PDF generation, storage upload, SMTP delivery, and the `status` / `emailed_at` update so that a failed SMTP call rolls back cleanly (never marking a document sent/emailed when nothing was sent) and two concurrent sends on the same draft can never double-send. Bounding concurrent document sends strictly below `DB_POOL_MAX` guarantees that even when SMTP hangs on every socket, excess sends fail fast with `503 Service Unavailable` (releasing their DB connection immediately) and login / ordinary requests always have free pool connections.
- Added optional `EMAIL_SEND_MAX_CONCURRENT` validation in `backend/src/config/env.validation.ts` and documented it in `docs/deployment.md`.
- Updated `backend/test/connection-pool.e2e-spec.ts` F2 to expect `200..499` or intentional `503` (never `500`) under 20 simultaneous sends.

### B2 — Failed send never marks document sent/emailed

- Verified in `backend/test/mail-non-blocking.e2e-spec.ts` and `backend/test/proxy-and-smtp-timeout.e2e-spec.ts`: when SMTP hangs and times out (or returns `503` over the concurrency cap), every affected draft invoice remains `status: 'draft'` with `sentAt: null` and `emailedAt: null`.

### B3 — Non-blocking post-commit auth mail

- Added `afterCommitCallbacks`, `runAfterCommit(cb)`, and `drainAfterCommitCallbacks()` to `backend/src/common/tenant-context/tenant-context.store.ts`, and updated `backend/src/common/tenant-context/tenant-transaction.interceptor.ts` to drain and invoke callbacks via `setImmediate` **only after** `commitTransaction()` and `release()` succeed (never on rollback).
- Updated `backend/src/auth/auth.service.ts`:
  - `register` commits the user and verification token first, then dispatches the verification email asynchronously via `setImmediate` so the HTTP response does not wait on SMTP.
  - `resendVerification` queues the verification email via `tenantContext.runAfterCommit(...)` so mail is sent only after the DB commit and never blocks the HTTP response.
  - `forgotPassword` continues returning an identical response in similar time whether the account exists or not and dispatches reset mail asynchronously post-commit.
  - All mail failures are logged with only the error message (no tokens, no email addresses).
  - `TeamService.inviteMember` does not send SMTP mail synchronously, so invitation responses never wait on SMTP.
- Added `backend/test/mail-non-blocking.e2e-spec.ts` covering `register`, `resend-verification`, `forgot-password`, `invitations`, and 6 simultaneous document sends with `DB_POOL_MAX=4`, `EMAIL_SEND_MAX_CONCURRENT=2` against a silent TCP server.

---

## Part C — Operations

1. **Health check (`backend/src/health/`)**:
   - Added `RedisHealthIndicator` (`backend/src/health/redis.health.ts`) using `ioredis` with a 2-second timeout, `retryStrategy: () => null`, and clean socket disconnect in `finally`.
   - Updated `HealthController` (`backend/src/health/health.controller.ts`) to check `memory_heap`, `database` (`timeout: 2000`), and `redis` (`timeout: 2000`), sanitizing every failure to `{ [key]: { status: 'down' } }` so `503` responses never reveal hosts, ports, URLs, credentials, or driver error strings.
2. **Graceful shutdown (`SIGTERM`)**:
   - Enabled `app.enableShutdownHooks()` in `backend/src/main.ts`.
   - Guarded `SystemDataSourceService.onModuleDestroy()` with `if (this.dataSource?.isInitialized)`.
   - Verified `TypeOrmModule`, `SystemDataSourceService`, `PlatformDataSourceService`, and BullMQ (`@nestjs/bullmq`) close cleanly on shutdown.
   - Added `backend/test/health-and-shutdown.e2e-spec.ts`.
3. **Backup & restore scripts**:
   - Added `scripts/backup.sh` (`set -euo pipefail`, `umask 077`, `pg_dump --format=custom --no-owner`, optional `tar -czf` for `STORAGE_LOCAL_DIR`, removes partial files on error, exits non-zero on failure, never prints passwords or connection URLs).
   - Added `scripts/restore.sh` (`set -euo pipefail`, refuses any non-empty target DB where `public` table count != 0 and refuses non-empty `STORAGE_LOCAL_DIR`, runs `pg_restore --no-owner --single-transaction`, restores documents archive if provided, and verifies the exact 13 expected `role_table_grants` rows).
4. **Linux single-server deployment guide (`docs/deployment.md`)**:
   - Added a complete Linux single-server example with a `systemd` service unit (`KillSignal=SIGTERM`, `TimeoutStopSec=30`), Nginx HTTPS reverse proxy with SPA fallback (`try_files`), security headers, `TRUST_PROXY_HOPS=1`, and a `systemd` timer/service for daily backup + off-server `rsync` copy.
   - Documented `scripts/backup.sh`, `scripts/restore.sh`, and `EMAIL_SEND_MAX_CONCURRENT`.
   - **Doc fix discovered during rehearsal**: Added an explicit note under step 5 ("Start the API") warning not to leave a development `backend/.env` / `.env.local` file containing repository passwords on a production server (because `ConfigModule` loads `.env` if present in `cwd` and `validateEnv()` refuses `MIGRATION_DATABASE_URL` with a dev password).

---

## End-to-End Production Guide Rehearsal

Rehearsed end-to-end on this machine against a brand-new empty PostgreSQL database (`bizflow_rehearsal_017`), production builds (`backend/dist/main.js` and `frontend/dist`), `NODE_ENV=production` with generated non-repo secrets and role passwords, a local test SMTP server, and `STORAGE_DRIVER=local`:

```text
=== 1. Create empty rehearsal DB ===
CREATE DATABASE

=== 2. Run migrations on empty DB ===
0 migrations are already loaded in the database.
29 migrations were found in the source code.
29 migrations are new migrations must be executed.
Migration CreateUsers1788546886153 ... Migration AddQuotationResponseSeenFields1788600000019 executed successfully.

=== 3. Set DB role passwords ===
Updated passwords for roles: bizflow_app, bizflow_system, bizflow_platform.

=== 4. Create platform owner ===
Created platform owner "Rehearsal Owner" <owner@rehearsal.test>

=== 5. Start local test SMTP server & production API (NODE_ENV=production) ===
[NestApplication] Nest application successfully started
[Bootstrap] API listening on port 3177
GET /api/v1/health => {"status":"ok","info":{"memory_heap":{"status":"up"},"database":{"status":"up"},"redis":{"status":"up"}},"error":{},"details":{"memory_heap":{"status":"up"},"database":{"status":"up"},"redis":{"status":"up"}}}

=== 6. Register, verify email via local SMTP, create org, issue quotation, open share link ===
Registered user: founder@rehearsal.test
Email verified using token from local SMTP server.
Created org: 42c26509-2e24-423e-b6ed-d902edf56498 Rehearsal Co
Issued quotation: status: sent emailedAt: 2027-01-02T10:44:51.416Z
Created share link: https://app.rehearsal.test/d/kavxdjzF5e5LAKxq4qrC7VErY2Pde_3JK023Oe6B5AE
Opened public share link: quotation Q-0001 total: 300000
Downloaded public PDF: 19440 bytes, header: %PDF-

=== 7. Stop production API cleanly ===
API exited: {"code":null,"signal":"SIGTERM"}

=== 8. Run scripts/backup.sh ===
Database backup created: .../backups/bizflow-20270102T104451Z.dump
Documents backup created: .../backups/bizflow-documents-20270102T104451Z.tar.gz
Backup completed successfully.

=== 9. Verify scripts/restore.sh refuses a non-empty database ===
Refusal stderr: ERROR: Refusing to restore into non-empty database (found 30 table(s) in schema public).
Create a brand-new, empty database without running migrations and retry.

=== 10. Create brand-new empty DB and run scripts/restore.sh ===
CREATE DATABASE
Database restore completed.
Documents restored into: .../storage_restored
Verifying restored role permissions (expecting 13 rows)...
      table_name       |     grantee      |           privileges           
-----------------------+------------------+--------------------------------
 organization_status   | bizflow_platform | INSERT, SELECT, UPDATE
 plan_prices           | bizflow_app      | SELECT
 plan_prices           | bizflow_platform | DELETE, INSERT, SELECT, UPDATE
 plan_prices           | bizflow_system   | SELECT
 plans                 | bizflow_app      | SELECT
 plans                 | bizflow_platform | SELECT
 plans                 | bizflow_system   | SELECT
 platform_audit_logs   | bizflow_platform | INSERT, SELECT
 platform_users        | bizflow_platform | SELECT
 subscription_payments | bizflow_platform | INSERT, SELECT
 subscriptions         | bizflow_app      | SELECT
 subscriptions         | bizflow_platform | SELECT
 subscriptions         | bizflow_system   | SELECT
(13 rows)

Restore and permission verification succeeded. Next: run 'npm run db:set-role-passwords' in backend/.

=== 11. Verify restored quotation & local PDF file ===
Restored quotations count: 1

=== REHEARSAL PASSED ===
```

Temporary rehearsal databases (`bizflow_rehearsal_017`, `bizflow_rehearsal_017_restored`) were dropped and local dev role passwords were restored afterwards.

---

## Verification Results

### Backend lint, type-check, unit tests, and build

- `npm run lint` (`oxlint src/ test/`): `Found 0 warnings and 0 errors. Finished in 110ms on 320 files with 96 rules using 8 threads.`
- `npx tsc --noEmit`: exit code `0`
- `npm run test` (`vitest run`):
  ```text
  Test Files  27 passed (27)
       Tests  253 passed (253)
    Duration  16.30s
  ```
- `npm run build` (`nest build`): exit code `0`

### Migrations (empty DB and copy DB with existing data)

- **Empty DB (`bizflow_empty_017`)**:
  - `npm run migration:run`: 29/29 migrations executed cleanly
  - `npm run migration:revert`: `AddQuotationResponseSeenFields1788600000019` reverted cleanly
  - `npm run migration:run`: re-applied cleanly
- **Copy DB with existing data (`bizflow_copy_017` cloned from `bizflow_test`)**:
  - `npm run migration:run`: `No migrations are pending`
  - `npm run migration:revert`: `AddQuotationResponseSeenFields1788600000019` reverted cleanly
  - `npm run migration:run`: re-applied cleanly
- Both temporary DBs dropped afterwards.

### Backend E2E x3 (`npm run test:e2e -- --no-file-parallelism`)

- **Run 1 / 3**:
  ```text
  Test Files  32 passed (32)
       Tests  238 passed (238)
    Duration  527.38s
  ```
- **Run 2 / 3**:
  ```text
  Test Files  32 passed (32)
       Tests  238 passed (238)
    Duration  494.82s
  ```
- **Run 3 / 3**:
  ```text
  Test Files  32 passed (32)
       Tests  238 passed (238)
    Duration  474.15s
  ```

### Frontend lint, unit tests, and build

- `npm run lint` (`oxlint`): `Found 5 warnings and 0 errors. Finished in 152ms on 146 files with 116 rules using 8 threads.` (5 pre-existing React compiler warnings; 0 errors)
- `npm run test` (`vitest run`):
  ```text
  Test Files  43 passed (43)
       Tests  165 passed (165)
    Duration  67.91s
  ```
- `npm run build` (`tsc -b && vite build`): `✓ built in 2.51s` (exit code `0`)
