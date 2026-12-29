# Platform vs. Tenant Boundary

BizFlow separates **platform administration** (`/api/v1/platform/*`, `/platform/*`) from **tenant business operations** (`/api/v1/*`, tenant app routes) at the database, authentication, NestJS module, and frontend state layers.

## 1. Database Roles & Privilege Separation

PostgreSQL enforces the boundary independently of application code:

| Role | Env Var | Purpose | Tenant Tables | Platform Tables |
| --- | --- | --- | --- | --- |
| `bizflow` | `MIGRATION_DATABASE_URL` | Schema migrations and operator CLI (`platform:create-owner`) | Owner (DDL) | Owner (DDL) |
| `bizflow_app` | `DATABASE_URL` | Tenant request traffic (RLS enforced, `NOBYPASSRLS`) | RLS-scoped CRUD | **No access** (`REVOKE ALL`) |
| `bizflow_system` | `SYSTEM_DATABASE_URL` | Scheduled/background jobs (`BYPASSRLS`) | Cross-tenant job queries | **No access** (`REVOKE ALL`) |
| `bizflow_platform` | `PLATFORM_DATABASE_URL` | Platform admin API (`PlatformDataSourceService`) | **No access** | Least-privilege only |

Exact grants held by `bizflow_platform`:
- `USAGE ON SCHEMA public`
- `SELECT, UPDATE (last_login_at) ON TABLE platform_users`
- `SELECT, INSERT ON TABLE platform_audit_logs`

`bizflow_platform` cannot `INSERT` or `DELETE` `platform_users`, cannot modify `password_hash`, `role`, `is_active`, or `token_version`, and cannot `SELECT` from any tenant table (`users`, `organizations`, `customers`, `invoices`, etc.).

Additionally, `platform_audit_logs` has a `BEFORE UPDATE OR DELETE` trigger (`reject_platform_audit_log_mutation`) that enforces append-only immutability even for higher-privileged roles.

The `CreatePlatformIdentity` migration creates/updates `bizflow_platform` using the password parsed from `PLATFORM_DATABASE_URL` (never hard-coded in source or migrations).

## 2. Authentication & Token Isolation

- **Separate secret:** `PLATFORM_JWT_SECRET` (minimum 32 characters) is validated at startup by Joi to be distinct from both `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET`.
- **Token format:** HS256 JWT with audience `bizflow-platform` and 30-minute expiry. There is no refresh token; when a platform session expires, the operator signs in again.
- **No cross-acceptance:**
  - Tenant access and refresh tokens are rejected with `401` on all `/api/v1/platform/*` endpoints (wrong secret and wrong `aud`).
  - Platform tokens are rejected with `401` on all tenant endpoints (wrong secret).
- **Per-request revocation check:** `PlatformAuthGuard` loads the `platform_users` row on every request and verifies `is_active === true` and `token_version === payload.tokenVersion`.
- **No public registration:** There is no HTTP endpoint to register or create platform users. The initial owner is provisioned out-of-band via `npm run platform:create-owner -- --email <email> --name <name>` using `MIGRATION_DATABASE_URL`.
- **Audit trail:** Every login attempt (`platform.login_succeeded` and `platform.login_failed`, including 401 responses) and CLI owner creation (`platform.owner_created`) is recorded in `platform_audit_logs`.

## 3. NestJS Request Pipeline Isolation

- All platform code lives in `backend/src/platform/`.
- `PlatformDataSourceService` owns a dedicated TypeORM `DataSource` connected via `PLATFORM_DATABASE_URL` with only `PlatformUser` and `PlatformAuditLog` entities.
- `TenantContextMiddleware` explicitly excludes `api/v1/platform` and `api/v1/platform/{*path}`, so no tenant `QueryRunner` or RLS session variables are ever opened for platform requests.

## 4. Frontend Isolation

- All platform UI lives under `frontend/src/platform/` and is lazy-loaded under `/platform/*`.
- Platform auth state is stored in `sessionStorage` (`bizflow-platform-auth`), completely separate from tenant auth (`localStorage`, `bizflow-auth`) and organization selection (`bizflow-org`).
- `platformApiRequest` never reads tenant stores, never sends `X-Organization-Id`, and clears only the platform auth store on `401`.
- The tenant application contains no links to `/platform`.
