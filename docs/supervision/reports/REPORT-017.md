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

---

## Rework 1 (REVIEW-017)

All 8 items under **To fix** in `docs/supervision/reviews/REVIEW-017.md` were fixed and verified:

1. **Executable script permissions & LF line endings (#1)**:
   - Added `.gitattributes` with `*.sh text eol=lf`.
   - Set executable mode via `git update-index --chmod=+x scripts/backup.sh scripts/restore.sh`.
   - Verified with `git ls-files -s scripts`:
     ```text
     100755 9a337e99a5d91262ccaf1c2093f245d6c2315416 0	scripts/backup.sh
     100755 03dde8bcb51856bdeea203111c5a5e21b204189e 0	scripts/restore.sh
     ```

2. **Nginx CSP allows Google Fonts (#2)**:
   - Updated the Nginx `Content-Security-Policy` header in `docs/deployment.md` to allow `https://fonts.googleapis.com` in `style-src` and `https://fonts.gstatic.com` in `font-src`:
     ```text
     default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self'; connect-src 'self'; frame-ancestors 'none';
     ```
   - Audited `frontend/dist/index.html` and `frontend/dist/assets/*.css` to confirm `https://fonts.googleapis.com` and `https://fonts.gstatic.com` are the only external asset origins loaded by the built app.

3. **Platform & system DB pools close in `onApplicationShutdown` (#3)**:
   - Changed both `PlatformDataSourceService` (`backend/src/platform/platform-data-source.service.ts`) and `SystemDataSourceService` (`backend/src/common/database/system-data-source.service.ts`) from `OnModuleDestroy` to `OnApplicationShutdown`, so in-flight platform HTTP requests and background jobs finish before their DB pools close during `SIGTERM` shutdown.
   - Added e2e test in `backend/test/health-and-shutdown.e2e-spec.ts` (`finishes in-flight tenant and platform DB requests with 200 during shutdown before closing pools`).

4. **Never log mail error messages or recipient addresses (#4)**:
   - Wrapped `SmtpEmailProvider.send()` (`backend/src/common/email/smtp-email.provider.ts`) to catch raw Nodemailer/SMTP errors and rethrow a sanitized `EmailDeliveryError` carrying only the safe error code/responseCode (e.g. `EENVELOPE:550`, `ETIMEDOUT`) — never the raw SMTP response text or recipient address.
   - Updated `AuthService` (`backend/src/auth/auth.service.ts`) to log only `extractSafeMailErrorCode(err).code` across verification, token issuance, and password reset paths.
   - Added e2e test in `backend/test/mail-non-blocking.e2e-spec.ts` with a local SMTP server returning `550 5.1.1 <recipient> user unknown`, confirming neither auth emails nor synchronous document sends (`ExceptionsHandler`) log any recipient address or raw SMTP message.

5. **No DB password in process arguments (#5)**:
   - Updated `scripts/backup.sh` and `scripts/restore.sh` to parse the PostgreSQL URL via an environment variable (`_BIZFLOW_DB_URL`) using Node's `URL` + `decodeURIComponent` into `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, `PGPASSWORD`, and optional `PGSSLMODE`, then invoke `pg_dump`, `pg_restore`, and `psql` without any password or connection URL in command-line arguments.
   - Tested with a PostgreSQL role password containing URL-encoded special characters (`p'a$s@s%w/1:2?3`):
     ```text
     === Test #5: backup & restore with URL-encoded password ===
     Database backup created: .../bizflow-20270102T122230Z.dump
     Documents backup created: .../bizflow-documents-20270102T122230Z.tar.gz
     Backup completed successfully.
     Database restore completed.
     Documents restored into: .../docs_restored
     Verifying restored role permissions (expecting 13 rows)...
     (13 rows)
     Restore and permission verification succeeded.
     ```

6. **Share-link tokens masked in Nginx logs (#6 — completed in Rework 2 Item A)**:
   - Added `map` directives (`$bizflow_masked_uri` and `$bizflow_masked_referer`) and `log_format bizflow_masked` in `docs/deployment.md` (extended in Rework 2 to also cover the port 80 redirect block and set `error_log ... crit;` on both share locations so upstream connection failures during API restarts do not write share tokens to the error log).
   - Example resulting access log lines documented in `docs/deployment.md`:
     ```text
     203.0.113.10 - - [02/Jan/2027:12:00:00 +0000] "GET /d/[REDACTED] HTTP/2.0" 200 1680 "-" "Mozilla/5.0 ..."
     203.0.113.10 - - [02/Jan/2027:12:00:00 +0000] "GET /api/v1/public/documents/[REDACTED] HTTP/2.0" 200 842 "-" "Mozilla/5.0 ..."
     203.0.113.10 - - [02/Jan/2027:12:00:01 +0000] "GET /api/v1/public/documents/[REDACTED]/pdf HTTP/2.0" 200 19440 "-" "Mozilla/5.0 ..."
     ```

7. **Deeply nested input rejected with 400 (#7)**:
   - Replaced recursive traversal in `backend/src/common/middleware/reject-unsafe-text.middleware.ts` with an iterative stack-based check (`inspectValueForUnsafeTextOrDepth`, max depth `32`) that rejects any payload nested deeper than 32 levels with `400 Bad Request` (`Request input exceeds maximum nesting depth`) instead of skipping deeper branches or overflowing the call stack.
   - Added e2e test in `backend/test/unsafe-text-rejection.e2e-spec.ts` verifying both 35 nested objects and 5,000 nested arrays return `400` (never `500`).

8. **Guide & backup script smaller points (#8)**:
   - Added prerequisite commands to create the `bizflow` system user (`useradd --system ...`), `/var/lib/bizflow/storage`, and `/etc/bizflow` in `docs/deployment.md`.
   - Moved `STORAGE_LOCAL_DIR` validation in `scripts/backup.sh` before `pg_dump`. Verified:
     ```text
     === Test #8: invalid STORAGE_LOCAL_DIR leaves zero dump files ===
     Exit code: 1 stderr: ERROR: STORAGE_LOCAL_DIR does not exist or is not a directory.
     Leftover files in BACKUP_DIR: []
     ```

### What parts of the guide were actually run vs. not runnable on this machine

- **Actually run on this Windows machine**:
  - Creating empty PostgreSQL databases, running all 29 migrations, `npm run db:set-role-passwords`, and `npm run platform:create-owner`.
  - Building `backend` (`nest build`) and `frontend` (`tsc -b && vite build`, including with `VITE_API_URL=/api/v1`).
  - Starting the compiled `backend/dist/main.js` with `NODE_ENV=production`, non-repo secrets/passwords, a local test SMTP server, and `STORAGE_DRIVER=local`.
  - Exercising `/api/v1/health`, registration, email verification from the local SMTP server, org/customer/catalog/quotation creation, quotation send/issuance, share link creation, and public document JSON + PDF download.
  - Stopping the API with `SIGTERM`.
  - Running `scripts/backup.sh` and `scripts/restore.sh` via Git Bash against PostgreSQL 16 (including non-empty DB refusal, invalid `STORAGE_LOCAL_DIR`, URL-encoded password characters, and verifying the 13 permission rows).
- **Not runnable on this Windows machine (stated plainly)**:
  - **`systemd`** (`bizflow-api.service`, `bizflow-backup.service`, `bizflow-backup.timer`) — Windows host with no Linux VM or running Docker daemon.
  - **`nginx`** (`nginx -t`, live TLS/Nginx access-log generation) — no `nginx` binary or Linux VM on this machine.
  - **Live Chrome DevTools CSP console check** — started a local Node reverse proxy applying the exact CSP header from `docs/deployment.md` in front of `frontend/dist` and compiled backend, and seeded a test user + share link, but Chrome remote debugging (`DevToolsActivePort`) was not active on this machine so automated Chrome inspection could not connect. Static audit of `frontend/dist` confirmed `https://fonts.googleapis.com` and `https://fonts.gstatic.com` are the only external asset origins.

### Rework 1 Verification Results

- Backend `npm run lint`: `Found 0 warnings and 0 errors.`
- Backend `tsc --noEmit`: exit code `0`
- Backend `npm run test`: `Test Files 27 passed (27) | Tests 253 passed (253)`
- Backend `npm run build`: exit code `0`
- Backend `npm run test:e2e -- --no-file-parallelism`:
  ```text
  Test Files  32 passed (32)
       Tests  240 passed (240)
    Duration  356.05s
  ```
- Frontend `VITE_API_URL=/api/v1 npm run build`: `✓ built in 13.52s` (exit code `0`)

---

## Rework 2 (REVIEW-017 — Review of rework 1, items A, B, C)

All three items from **Review of rework 1** in `docs/supervision/reviews/REVIEW-017.md` were fixed:

- **Item A (Share tokens in Nginx access & error logs)**:
  - Added `access_log /var/log/nginx/bizflow.access.log bizflow_masked;` to the port 80 redirect block in `docs/deployment.md` so `http://.../d/<token>` is masked before redirecting.
  - Added `error_log /var/log/nginx/bizflow.error.log crit;` to both `/d/` and `/api/v1/public/documents/` location blocks in `docs/deployment.md` so `connect() failed` errors during API restarts do not write share tokens to the error log.
  - Corrected the explanatory sentences in `docs/deployment.md` and in the Rework 1 section above.

- **Item B (`VITE_API_URL=/api/v1` in the Linux single-server guide)**:
  - Added the explicit same-origin frontend build command (`cd frontend && npm ci && VITE_API_URL=/api/v1 npm run build`) to the Linux single-server example in `docs/deployment.md`, along with a note that omitting `VITE_API_URL` falls back to `http://localhost:3000/api/v1` and that hosting the API on a separate origin requires adding that origin to `connect-src` in `Content-Security-Policy`.

- **Item C (Fail loudly on invalid/incomplete/unsupported DB URLs in `scripts/backup.sh` and `scripts/restore.sh`)**:
  - Replaced `eval "$(... node -e ...)"` with `DB_VARS="$(... node -e ...)" || exit 1` followed by `eval "$DB_VARS"` in both scripts so parse errors are never ignored.
  - Validated `postgres://` / `postgresql://` scheme, rejected unencoded `#` fragments, required non-empty host, database name, and user, mapped supported libpq query parameters (`sslmode`, `sslrootcert`, `sslcert`, `sslkey`, `host`, `port`, `connect_timeout`), and rejected any unsupported query parameter with exit code `1`.
  - Verified directly via Git Bash against PostgreSQL 16:
    ```text
    === Negative URL checks (must fail with exit 1 and 0 files) ===
    [unparseable URL] exit=1 files=0 stderr=ERROR: Database URL could not be parsed. Percent-encode special characters in the password.
    [unencoded # in password] exit=1 files=0 stderr=ERROR: Database URL could not be parsed. Percent-encode special characters in the password.
    [missing database name] exit=1 files=0 stderr=ERROR: Database URL must include non-empty host, database name, and user.
    [missing user] exit=1 files=0 stderr=ERROR: Database URL must include non-empty host, database name, and user.
    [unsupported query param] exit=1 files=0 stderr=ERROR: Unsupported PostgreSQL URL query parameter: application_name

    === Positive check: percent-encoded # (%23) + sslmode=disable ===
    Database backup created: .../bizflow-20270102T130103Z.dump
    Backup completed successfully.
    Database restore completed.
    Verifying restored role permissions (expecting 13 rows)...
    (13 rows)
    Restore and permission verification succeeded.
    ```
  - Verified `git ls-files -s scripts` still shows `100755` for both `scripts/backup.sh` and `scripts/restore.sh`.


