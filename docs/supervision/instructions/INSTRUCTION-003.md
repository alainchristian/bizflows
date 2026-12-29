# INSTRUCTION-003 — Platform identity and the `/platform` shell

Branch: `supervision/003`, created from the current `main`. No pull request. No merge.
Report: `docs/supervision/reports/REPORT-003.md`. Then commit, push, stop.

## Decisions by the Product Owner (2026-12-29)

1. Platform staff have **separate accounts** (`platform_users`). No flag or role on `users`.
2. A suspended tenant can view and export, but not change anything. (Applies in instruction 004. Do not build it now.)
3. Platform work comes before the reporting screens. Do not start 11C, 11D or 11E.

## Scope

A platform owner can be created, sign in at `/platform/login`, see an empty overview and the platform audit log.
**Not in this instruction:** tenant list, organization access of any kind, suspension, plans, subscriptions, billing, analytics, support access, managing platform users in the UI, MFA.

## T0. Small carry-over

`POST /payments` with `paidAt` `2027-W10-1` returns 500. Any value that does not parse to a valid date returns 400.
**Accept:** e2e.

## T1. Database

One **new** migration.

- Role `bizflow_platform`: `LOGIN`, no `BYPASSRLS`, not a superuser. Its password comes from `PLATFORM_DATABASE_URL` in the environment. **No password written in the code.** The migration fails with a clear message if the variable is missing.
- `platform_users`: id, email (unique, stored lower case), password_hash, full_name, role (`owner` only for now), is_active, token_version, last_login_at, created_at.
- `platform_audit_logs`: id, actor_platform_user_id (nullable), action, entity_type, entity_id, metadata (jsonb), ip, created_at. Append-only, enforced by trigger like `audit_logs`.
- All time columns are `timestamptz`.
- Existing default privileges give `bizflow_app` and `bizflow_system` full access to every new table. **Revoke everything** from both on both platform tables.
- Grant `bizflow_platform` only: schema usage; `SELECT` on `platform_users`; `UPDATE` of `last_login_at` only; `SELECT, INSERT` on `platform_audit_logs`. Nothing on any other table.
- The migration's `down` works.

**Accept:** e2e that reads the database privileges and asserts the exact list for `bizflow_platform`, and no privilege for `bizflow_app` or `bizflow_system` on the two tables. A real `SELECT` on `invoices`, `customers`, `organizations` and `users` as `bizflow_platform` fails with permission denied.

## T2. Backend, `backend/src/platform/`

- Own data source using `PLATFORM_DATABASE_URL`. No platform code uses the tenant or system connection. No import of tenant business modules.
- Exclude all `api/v1/platform/*` routes from `TenantContextMiddleware`, and confirm the tenant interceptor and exception filter leave them alone.
- New required variables: `PLATFORM_DATABASE_URL`, `PLATFORM_JWT_SECRET` (at least 32 characters, and different from both tenant secrets; refuse to start otherwise).
- Token: HS256 pinned, audience `bizflow-platform`, 30 minutes, **no refresh token**.
- `PlatformAuthGuard`: verifies the token, then loads the user on every request; refused if inactive or `token_version` differs.
- Static platform permission map, checked by a platform permission guard. Only `owner` exists.
- Endpoints: `POST /platform/auth/login`, `GET /platform/auth/me`, `GET /platform/audit-logs` (paginated, newest first).
- Login: rate limited like tenant login; same message and similar timing for unknown email, wrong password and inactive account.
- Audit `platform.login_succeeded` and `platform.login_failed`. A failed login must still be written although the request returns 401. Never log a password or token.
- No registration endpoint and no endpoint that creates a platform user.

**Accept:** e2e for: sign-in; tenant access and refresh tokens get 401 on every platform route; a platform token gets 401 on tenant routes (at least organizations, invoices, reports); deactivated user and changed `token_version` get 401; rate limit; both audit entries; audit rows cannot be updated or deleted.

## T3. First owner script

`npm run platform:create-owner -- --email <email> --name <name>`, run by the operator using `MIGRATION_DATABASE_URL`.
Password from a hidden prompt, or `PLATFORM_OWNER_PASSWORD` for tests. At least 12 characters. Refuses an existing email. Writes an audit entry. Never prints the password.
**Do not create the real owner account. The Product Owner does that.**

## T4. Frontend, `frontend/src/platform/`

- Lazy route tree: `/platform/login`, `/platform` (overview), `/platform/audit-logs`.
- Own layout (dark sidebar, "BizFlow Platform"), API client and auth store. The token is kept in `sessionStorage`.
- Platform and tenant sessions are independent: signing in or out of one changes nothing in the other.
- A 401 returns to `/platform/login`. Loading and error states use Retry, as in T3 of instruction 002.
- Overview: the signed-in name and a plain sentence that tenant management comes next. **No invented numbers or charts.**
- The tenant app has no link to `/platform`.

**Accept:** tests for redirect when signed out, sign-in, audit log list, its error state, and that the two sessions stay independent.

## T5. Setup and CI

Update `backend/.env.example`, `scripts/setup-db.ps1` if needed, `.github/workflows/ci.yml` (new variables only), and `docs/architecture/` with a short page on the platform boundary.
In the report, give the Product Owner the exact PowerShell steps: which lines to add to `backend/.env`, the migration command and the create-owner command.

## Rules

As in `docs/supervision/README.md`: nothing outside scope, no weakened tests, no disabled RLS, no unnamed dependency, no edit to an existing migration, real command output in the report.

## Before finishing

Backend: lint, `tsc --noEmit`, unit, e2e three times, build. Run the new migration up, down and up.
Frontend: lint, test, build.
