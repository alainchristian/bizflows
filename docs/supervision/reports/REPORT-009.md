# Report 009 — Invoice Numbers, Password Reset, and Email Verification

- **Instruction:** `docs/supervision/instructions/INSTRUCTION-009.md`
- **Branch:** `supervision/009`
- **Base commit (`main`):** `ad06f7d`
- **Dependencies added:** None.
- **Existing migrations modified:** None (one new migration `1788600000013-CreateAuthActionTokensAndUserVerification.ts` with working `down`).

---

## Summary of Changes (One Commit per Part)

### Part A — Invoice Numbers Above 9999 (`d93e29a`)
- Replaced all 6 occurrences of `i.number_prefix || LPAD(i.number::text, 4, '0')` in `backend/src/reports/repositories/reports.repository.ts` with a single constant `INVOICE_NUMBER_SQL`:
  `i.number_prefix || CASE WHEN i.number < 10000 THEN LPAD(i.number::text, 4, '0') ELSE i.number::text END`.
- Added E2E test in `backend/test/reports-export.e2e-spec.ts` verifying invoices numbered `7`, `9999`, `10000`, and `12345` display in full (`INV-0007`, `INV-9999`, `INV-10000`, `INV-12345`) across `overview`, `revenue`, `collections`, `receivables`, `taxes`, and all matching CSV exports.

### Part B — Shared Single-Use Tokens & Password Reset (`f9fba9e`)
- **Migration:** `backend/src/database/migrations/1788600000013-CreateAuthActionTokensAndUserVerification.ts`:
  - Adds `users.token_version` (`integer NOT NULL DEFAULT 0`) and `users.email_verified_at` (`timestamptz NULL`), marking **all existing accounts as verified**.
  - Creates `auth_action_tokens` (`id`, `user_id`, `purpose`, `token_hash` unique SHA-256, `expires_at`, `used_at`, `created_at` all `timestamptz`), grants CRUD to `bizflow_app`, and revokes all privileges from `PUBLIC` and `bizflow_platform`.
  - `down()` cleanly drops the index, table, and added user columns.
- **Token service:** `backend/src/auth/auth-action-tokens.service.ts` generates 32 random bytes, stores only SHA-256 hashes, cancels previously unused tokens for the same `(user_id, purpose)`, enforces 1-hour lifetime for `password_reset` and 24-hour lifetime for `email_verification`, and consumes tokens via a single atomic `UPDATE ... RETURNING` (safe under concurrent requests).
- **Config:** Added `APP_BASE_URL` (default `http://localhost:5173`) to `backend/src/config/env.validation.ts`. Links place tokens after `#` (`/reset-password#<token>`, `/verify-email#<token>`), never from request headers, and tokens/links/passwords are never logged or audited.
- **Endpoints:**
  - `POST /auth/forgot-password` (rate-limited like login): always returns HTTP 200 with the same body (`"If an account with that email exists, a password reset link has been sent."`), performs lookup and email send asynchronously via `setImmediate` after the response so timing cannot reveal account existence, and logs send failures without the link.
  - `POST /auth/reset-password` (rate-limited like login): minimum 8-character password; invalid, expired, used, and superseded tokens all return the same 400 error; atomically updates password, increments `token_version`, and marks `email_verified_at`.
  - **Session behavior note:** Refresh tokens carry `tv` (`token_version`). Pre-deployment refresh tokens without `tv` count as version `0` so nobody is signed out by the deployment; after a password reset, all earlier refresh tokens are rejected with `401`. Existing short-lived **access tokens may live on until they expire (15 minutes)**.
- **Frontend screens:** Added `"Forgot password?"` link on `LoginPage.tsx`, plus lazy-loaded `ForgotPasswordPage.tsx` (`/forgot-password`) and `ResetPasswordPage.tsx` (`/reset-password`), with tests in `PasswordResetPages.test.tsx`.
- **Backend E2E tests:** `backend/test/password-reset.e2e-spec.ts` covering unknown vs known email parity, SHA-256 storage, superseding tokens, expired/used/parallel reset, refresh-token invalidation + pre-deployment token compatibility, `email_verified_at` update, `bizflow_platform` permission denied, and 429 rate limiting.

### Part C — Email Verification (Part C commit)
- **Registration & endpoints:**
  - `POST /auth/register` issues an `email_verification` token and sends the verification email; mail failures are caught and logged without the link so registration never fails or rolls back.
  - `POST /auth/verify-email` (public, rate-limited like login) atomically consumes the token and marks `users.email_verified_at`.
  - `POST /auth/resend-verification` (signed in, rate-limited like login) supersedes unused verification tokens and sends a fresh email.
  - `GET /auth/me` (and auth responses) include `emailVerified` and `emailVerifiedAt`.
- **Enforcement (`EmailVerifiedGuard`):**
  - Added `backend/src/common/guards/email-verified.guard.ts` (exported from `CommonGuardsModule`) returning HTTP `403` with `code: 'EMAIL_NOT_VERIFIED'` before any service logic runs on:
    1. `POST /invitations/:id/accept`
    2. `POST /invoicing/invoices/:id/send`
    3. `POST /sales/quotations/:id/send`
  - Updated existing E2E test helpers (`tenant-fixtures.ts`, `subscriptions.e2e-spec.ts`, `platform-organizations.e2e-spec.ts`) to verify newly registered test users through the real `POST /api/v1/auth/verify-email` endpoint using tokens read from `MemoryEmailProvider`.
- **Frontend screens:**
  - Added lazy-loaded `VerifyEmailPage.tsx` (`/verify-email`) + `VerifyEmailPage.test.tsx`.
  - Added unverified-email banner with `"Resend"` button in `AppLayout.tsx` + test in `AppLayout.test.tsx`.
  - Mapped `EMAIL_NOT_VERIFIED` in `frontend/src/lib/api.ts` so refused actions show a clear message.
- **Backend E2E tests:** `backend/test/email-verification.e2e-spec.ts` covering unverified work allowed, `403 EMAIL_NOT_VERIFIED` on all 3 refused actions (with zero status/PDF changes), resend/supersede/expired/parallel verification, all 3 actions succeeding after verification, and registration succeeding even when the email provider throws.

---

## Verification Results

### Migration Revert & Re-Run (`bizflow_test`)
```text
Migration CreateAuthActionTokensAndUserVerification1788600000013 has been reverted successfully.
Migration CreateAuthActionTokensAndUserVerification1788600000013 has been executed successfully.
```

### Backend (`d:\projects\bizflows\backend`)

#### 1. `npm run lint`
```text
> backend@0.0.1 lint
> oxlint src/ test/

Found 0 warnings and 0 errors.
Finished in 26ms on 274 files with 96 rules using 8 threads.
```

#### 2. `npx tsc --noEmit`
Exited with code `0` (0 errors).

#### 3. `npm run test`
```text
 Test Files  24 passed (24)
      Tests  197 passed (197)
   Duration  6.77s
```

#### 4. `npm run test:e2e -- --maxWorkers=2` (3 consecutive runs)
- **Run 1:** `Test Files 19 passed (19) | Tests 188 passed (188) | Duration 62.58s`
- **Run 2:** `Test Files 19 passed (19) | Tests 188 passed (188) | Duration 60.10s`
- **Run 3:** `Test Files 19 passed (19) | Tests 188 passed (188) | Duration 65.09s`

#### 5. `npm run build`
```text
> backend@0.0.1 build
> nest build
```
Exited with code `0`.

---

### Frontend (`d:\projects\bizflows\frontend`)

#### 1. `npm run lint`
```text
> frontend@0.0.0 lint
> oxlint

Found 5 warnings and 0 errors.
Finished in 63ms on 127 files with 116 rules using 8 threads.
```
*(All 5 warnings are pre-existing in untouched files; 0 warnings/errors in new or modified files.)*

#### 2. `npx vitest run --pool=threads --maxWorkers=2`
```text
 Test Files  33 passed (33)
      Tests  116 passed (116)
   Duration  53.93s
```

#### 3. `npm run build`
```text
> frontend@0.0.0 build
> tsc -b && vite build

dist/assets/VerifyEmailPage-BfHiw7RQ.js                   1.82 kB │ gzip:   0.94 kB
dist/assets/ForgotPasswordPage-BVt4kB8i.js                2.16 kB │ gzip:   1.03 kB
dist/assets/ResetPasswordPage-BjCnbHnX.js                 3.17 kB │ gzip:   1.22 kB
dist/assets/index-D6ilOU57.js                           436.99 kB │ gzip: 132.86 kB
dist/assets/ReportCharts-BR5kTeFa.js                    438.32 kB │ gzip: 124.20 kB

✓ built in 800ms
```

---

## Trying Both Flows Locally with `EMAIL_DRIVER=file` (Windows PowerShell)

```powershell
# 1. Run the new migration on your local database
Set-Location d:\projects\bizflows\backend
npm run migration:run

# 2. Start the backend with file-based email capture
#    Emails are written as .eml files to d:\projects\bizflows\backend\.local-mail\
#    (or whatever path you set in EMAIL_FILE_DIR)
$env:EMAIL_DRIVER = "file"
$env:APP_BASE_URL = "http://localhost:5173"
npm run start:dev
```

In a second PowerShell window:
```powershell
# 3. Start the frontend
Set-Location d:\projects\bizflows\frontend
npm run dev
```

To inspect the `.eml` files generated during registration (email verification) and forgot-password (password reset):
```powershell
# List and read the newest .eml file
Get-ChildItem d:\projects\bizflows\backend\.local-mail\*.eml | Sort-Object LastWriteTime -Descending | Select-Object -First 3 Name, LastWriteTime
Get-Content (Get-ChildItem d:\projects\bizflows\backend\.local-mail\*.eml | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName
```
Copy the `http://localhost:5173/verify-email#...` or `http://localhost:5173/reset-password#...` link from the `.eml` file into your browser to complete verification or password reset.

---

## Rework 1 (`REVIEW-009.md` — F1 to F4)

### Fixes Applied (No new dependencies, no migration edits, Part A untouched)
- **F1 (Unknown paths / wrong methods leaking connections):**
  - Changed `TenantContextMiddleware` and `TenantContextStore` (`backend/src/common/tenant-context/`) to establish the AsyncLocalStorage context **lazily** without eagerly acquiring a database connection. A single `QueryRunner` transaction is opened on first use (`setUserId`, `setOrganizationId`, or `ensureTransaction`), so unmatched paths (404), wrong HTTP methods, rate-limited requests (429), and unauthenticated 401s acquire zero DB connections.
  - Added a `res.once('finish', ...)` safety-net rollback/release in `TenantContextMiddleware` (only fires after the HTTP response has finished, never while a handler is still executing).
  - Excluded public auth routes (`POST /api/v1/auth/forgot-password`, `POST /api/v1/auth/reset-password`, `POST /api/v1/auth/verify-email`) from `TenantContextMiddleware` in `backend/src/app.module.ts`.
- **F2 (Single DB connection per request + pool config):**
  - Added `TenantContextStore.getActiveManager()` and updated `UsersService`, `EmailVerifiedGuard`, and `AuthActionTokensService` to reuse the active request transaction whenever present instead of taking a second pooled connection.
  - Added `DB_POOL_MAX` (default `10`) and `DB_POOL_CONNECTION_TIMEOUT_MS` (default `5000`) to `backend/src/config/env.validation.ts` and wired them into TypeORM's `extra` pool options in `backend/src/app.module.ts` so pool exhaustion fails fast instead of hanging forever.
- **F3 (Invited newcomer dead end):**
  - Updated `frontend/src/pages/invitations/InvitationAcceptPage.tsx` so when `acceptInvitation` returns `EMAIL_NOT_VERIFIED`, it displays a clear message instructing the user to verify their email and reopen the invitation link, along with a working `"Resend verification email"` button directly on the invitation page.
  - Added test coverage in `frontend/src/pages/invitations/InvitationAcceptPage.test.tsx`.
- **F4 (Transactional password reset):**
  - Updated `AuthService.resetPassword` (and `verifyEmail`) in `backend/src/auth/auth.service.ts` to run `consumeToken` and `applyPasswordReset` (or `markEmailVerified`) inside **one** `dataSource.transaction(async (manager) => ...)`, so a failure updating the user rolls back and never burns the token.

### Tests Added
- `backend/test/connection-pool.e2e-spec.ts` (3 tests):
  - **F1:** Sends 12 requests to unknown paths and 12 requests with wrong method (`DELETE /api/v1/auth/me`), then verifies `GET /api/v1/health` and signed-in `GET /api/v1/auth/me` both return `200`, and `pg_stat_activity` shows `0` `bizflow_app` connections `"idle in transaction"`.
  - **F2:** Sends 20 simultaneous requests to each of `POST /auth/reset-password`, `POST /auth/verify-email`, `GET /auth/me`, `POST /invoicing/invoices/:id/send`, and `POST /sales/quotations/:id/send`, asserting all complete without deadlock and `0` connections remain `"idle in transaction"`.
  - **F4:** Simulates a DB error inside `applyPasswordReset` during `POST /auth/reset-password` and verifies the token was rolled back (not burned) and succeeds on retry.
- `frontend/src/pages/invitations/InvitationAcceptPage.test.tsx` (+1 test, 2 total): verifies `EMAIL_NOT_VERIFIED` renders the reopen-invitation guidance and `"Resend verification email"` button.

### Verification Output

#### 1. Entire Backend E2E Suite with `DB_POOL_MAX=1`
```text
$env:DB_POOL_MAX="1"; npm run test:e2e -- --maxWorkers=2

 Test Files  20 passed (20)
      Tests  191 passed (191)
   Duration  64.52s
```
*(Every single E2E test file — 20/20 files, 191/191 tests — passed with `DB_POOL_MAX=1`; no test required a second connection.)*

#### 2. Backend (`d:\projects\bizflows\backend`)
- `npm run lint`: `Found 0 warnings and 0 errors. Finished in 21ms on 275 files with 96 rules using 8 threads.`
- `npx tsc --noEmit`: Exited with code `0`.
- `npm run test`: `Test Files 24 passed (24) | Tests 197 passed (197) | Duration 4.36s`
- `npm run test:e2e -- --maxWorkers=2` (2 additional runs at default pool size, 3 total clean runs):
  - **Run 1 (`DB_POOL_MAX=1`):** `Test Files 20 passed (20) | Tests 191 passed (191) | Duration 64.52s`
  - **Run 2 (default pool):** `Test Files 20 passed (20) | Tests 191 passed (191) | Duration 69.46s`
  - **Run 3 (default pool):** `Test Files 20 passed (20) | Tests 191 passed (191) | Duration 69.92s`
- `npm run build`: `nest build` exited with code `0`.

#### 3. Frontend (`d:\projects\bizflows\frontend`)
- `npm run lint`: `Found 5 warnings and 0 errors.` (pre-existing warnings in untouched files)
- `npx vitest run --pool=threads --maxWorkers=2`: `Test Files 33 passed (33) | Tests 117 passed (117) | Duration 53.28s`
- `npm run build`: `tsc -b && vite build` passed in `963ms`.
