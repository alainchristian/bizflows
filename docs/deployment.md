# BizFlow Production Deployment Notes

This document covers the production settings enforced by the codebase, secret generation, startup order, single-instance constraints, and backup/restore procedures.

## Single-instance note (rate limiting)

API rate limits (`@nestjs/throttler`) are held **in memory** inside the Node.js process (no shared Redis throttler store is configured). **Run one API instance for now** so login, password-reset, email-verification, refresh, and public document share-link rate limits are enforced consistently across all requests.

---

## Production environment settings

When `NODE_ENV=production`, `validateEnv()` (`backend/src/config/env.validation.ts`) validates all settings at startup and refuses to start if any required or safety rule fails. Every failing setting is named in the startup error without printing its value.

### Runtime, URLs, CORS, and reverse proxy

| Variable | Required in prod | Default | Notes |
| --- | --- | --- | --- |
| `NODE_ENV` | Yes | `development` | Must be `production` to enable startup safety checks. |
| `PORT` | No | `3000` | Port the NestJS HTTP server listens on. |
| `APP_BASE_URL` | Yes | `http://localhost:5173` | Browser-reachable frontend URL used to build email verification links, password reset links, and public document share links (`/d/:token`). Must use `https://` and must not point at `localhost` / `127.0.0.1` / `::1`. |
| `CORS_ORIGINS` | Yes | — | Comma-separated list of allowed browser origins (e.g. `https://app.example.com`). Must be non-empty, must not contain `*`, and must not contain any localhost origin. `Content-Disposition` is exposed for CSV downloads. |
| `TRUST_PROXY_HOPS` | No | `0` | Non-negative integer passed to Express `trust proxy`. At `0`, `X-Forwarded-For` is ignored. **Must** be set behind a reverse proxy (e.g. `1` behind Nginx/Caddy) so `req.ip` reflects the real client address; otherwise every customer shares a single rate-limit bucket (including public share links and auth routes). |

### Database and connection pool

No database URL may use any development password written in the repository (`bizflow`, `bizflow_app_dev_password`, `bizflow_system_dev_password`, `bizflow_platform_dev_password`).

| Variable | Required in prod | Default | Notes |
| --- | --- | --- | --- |
| `MIGRATION_DATABASE_URL` | For CLI scripts | — | Owner/superuser PostgreSQL URL used by `migration:run`, `db:set-role-passwords`, and `platform:create-owner`. Not needed by the running API; if present in `NODE_ENV=production`, it is also checked against repository passwords. |
| `DATABASE_URL` | Yes | — | PostgreSQL URL for `bizflow_app` (unprivileged `NOBYPASSRLS` role used for tenant HTTP requests). |
| `SYSTEM_DATABASE_URL` | Yes | — | PostgreSQL URL for `bizflow_system` (`BYPASSRLS` role used only by background/scheduled jobs). |
| `PLATFORM_DATABASE_URL` | Yes | — | PostgreSQL URL for `bizflow_platform` (isolated role with grants only on platform tables). |
| `DB_POOL_MAX` | No | `10` | Maximum connections in the `bizflow_app` pool (`1`–`100`). |
| `DB_POOL_CONNECTION_TIMEOUT_MS` | No | `5000` | Milliseconds to wait for a free pool connection before failing (`>= 500`). |

### Redis and scheduled jobs

| Variable | Required in prod | Default | Notes |
| --- | --- | --- | --- |
| `REDIS_URL` | Yes | — | Redis URI used by BullMQ (overdue-invoice job queue) and report caching. |
| `OVERDUE_CHECK_CRON` | No | `0 * * * *` | 5-field cron expression for the overdue-invoice job. |

### JWT and rate limits

All three JWT secrets must be at least **32 characters**, **distinct from one another**, and **not** equal to any example value from `backend/.env.example`.

| Variable | Required in prod | Default | Notes |
| --- | --- | --- | --- |
| `JWT_ACCESS_SECRET` | Yes | — | Signing secret for tenant access tokens. |
| `JWT_REFRESH_SECRET` | Yes | — | Signing secret for tenant refresh tokens. |
| `PLATFORM_JWT_SECRET` | Yes | — | Signing secret for platform-admin tokens. |
| `JWT_ACCESS_EXPIRES_IN_SECONDS` | No | `900` | Tenant access token TTL (15 minutes). |
| `JWT_REFRESH_EXPIRES_IN_SECONDS` | No | `604800` | Tenant refresh token TTL (7 days). |
| `AUTH_THROTTLE_TTL_MS` | No | `60000` | Rate-limit window (ms) for auth routes (login, register, forgot/reset password, verify/resend email, platform login). |
| `AUTH_THROTTLE_LIMIT` | No | `10` | Max requests per IP per window for auth routes. |
| `AUTH_REFRESH_THROTTLE_TTL_MS` | No | `60000` | Rate-limit window (ms) for `POST /api/v1/auth/refresh`. |
| `AUTH_REFRESH_THROTTLE_LIMIT` | No | `60` | Max requests per IP per window for `POST /api/v1/auth/refresh`. |
| `PUBLIC_SHARE_THROTTLE_TTL_MS` | No | `60000` | Rate-limit window (ms) for public document share endpoints (`GET /api/v1/public/documents/:token` and `/pdf`). |
| `PUBLIC_SHARE_THROTTLE_LIMIT` | No | `30` | Max requests per client IP per window for public document share endpoints (independent of auth limits). |

### Email (SMTP)

| Variable | Required in prod | Default | Notes |
| --- | --- | --- | --- |
| `EMAIL_DRIVER` | Yes | `memory` | Must be `smtp` in production. |
| `SMTP_HOST` | Yes | — | SMTP server hostname. |
| `SMTP_PORT` | No | `587` | SMTP server port. |
| `SMTP_SECURE` | No | `false` | `true` for implicit TLS (port 465), `false` for STARTTLS (port 587). |
| `SMTP_USER` | Optional | — | SMTP authentication username (omit if not required by your relay). |
| `SMTP_PASSWORD` | Optional | — | SMTP authentication password. |
| `SMTP_FROM_ADDRESS` | Yes | `no-reply@bizflow.example` | Sender address. Must not use the `bizflow.example` domain in production. |
| `SMTP_TIMEOUT_MS` | No | `10000` | Timeout (ms) applied to SMTP `connectionTimeout`, `greetingTimeout`, and `socketTimeout`. |

### Document storage

`STORAGE_DRIVER=memory` is refused in production. Choose either `s3` or `local`:

| Variable | Required in prod | Default | Notes |
| --- | --- | --- | --- |
| `STORAGE_DRIVER` | Yes | `memory` | Must be `s3` or `local`. |
| `S3_ENDPOINT` | If `s3` | — | S3-compatible endpoint URL used by the API. |
| `S3_PUBLIC_ENDPOINT` | No | `S3_ENDPOINT` | Browser-facing endpoint URL used for presigned download URLs when it differs from `S3_ENDPOINT`. |
| `S3_REGION` | If `s3` | `us-east-1` | S3 region. |
| `S3_BUCKET` | If `s3` | — | Bucket storing generated quotation and invoice PDFs. |
| `S3_ACCESS_KEY_ID` | If `s3` | — | S3 access key ID. |
| `S3_SECRET_ACCESS_KEY` | If `s3` | — | S3 secret access key. |
| `S3_FORCE_PATH_STYLE` | No | `true` | Path-style vs virtual-hosted-style S3 URLs. |
| `STORAGE_LOCAL_DIR` | If `local` | `.local-storage` | Directory on disk where PDFs are stored. |
| `STORAGE_LOCAL_SIGNING_SECRET` | If `local` | — | HMAC-SHA256 secret (min 16 chars, recommended >= 32 random bytes) used to sign download URLs served by `GET /api/v1/files/local`. |
| `API_PUBLIC_URL` | If `local` | — | Browser-reachable API base URL (e.g. `https://api.example.com/api/v1`) used to build signed local download links. |

### Frontend build setting

| Variable | Required in prod | Default | Notes |
| --- | --- | --- | --- |
| `VITE_API_URL` | Yes (at build time) | `http://localhost:3000/api/v1` | Baked into the Vite bundle during `npm run build` in `frontend/` (e.g. `https://api.example.com/api/v1`). |

---

## Generating secrets

Generate a separate random value for each secret and database role password:

```bash
# 48 random bytes (~64 base64 characters) for each JWT secret and local signing secret
openssl rand -base64 48

# Alternative using Node.js (URL-safe base64, no percent-encoding needed in DB URLs)
node -e "console.log(require('crypto').randomBytes(36).toString('base64url'))"
```

Generate distinct values for:
- `JWT_ACCESS_SECRET`
- `JWT_REFRESH_SECRET`
- `PLATFORM_JWT_SECRET`
- `STORAGE_LOCAL_SIGNING_SECRET` (when `STORAGE_DRIVER=local`)
- Passwords for the `bizflow_app`, `bizflow_system`, and `bizflow_platform` PostgreSQL roles (and the migration superuser/owner).

If a database password contains URL-reserved characters (`'`, `"`, `$`, `#`, `%`, `@`, `/`, `:`, `?`), percent-encode it in the connection URL (e.g. `node -e "console.log(encodeURIComponent(process.argv[1]))" '<password>'`).

---

## Deployment steps (in order)

1. **Build the backend and frontend**:
   ```bash
   cd backend && npm ci && npm run build
   cd ../frontend && npm ci && VITE_API_URL=https://api.example.com/api/v1 npm run build
   ```

2. **Run database migrations** (uses `MIGRATION_DATABASE_URL` and reads `PLATFORM_DATABASE_URL` when creating `bizflow_platform`):
   ```bash
   cd backend && npm run migration:run
   ```
   > **Rollback note (`PerCurrencyPlanPricesAndBigintBilling1788600000014`)**: Reverting migration `014` restores the legacy `RWF`/`USD`-only 32-bit `plans` and `subscription_payments` schema without the `'card'` payment method. Its `down()` migration refuses to run if any `card` payments, non-`RWF`/`USD` payments or plan prices, or amounts exceeding 32-bit integer range (`2,147,483,647`) exist, so non-RWF/USD data is never silently dropped.

3. **Set database role passwords** (connects with `MIGRATION_DATABASE_URL` and sets `bizflow_app`, `bizflow_system`, and `bizflow_platform` to the passwords in `DATABASE_URL`, `SYSTEM_DATABASE_URL`, and `PLATFORM_DATABASE_URL`):
   ```bash
   cd backend && npm run db:set-role-passwords
   ```
   This step is required after initial migrations because historical migrations (`CreateAppRole` and `CreateSystemRole`) create `bizflow_app` and `bizflow_system` with development passwords. It is safe to re-run at any time (for example, when rotating passwords).

4. **Create the initial platform owner** (one-time, uses `MIGRATION_DATABASE_URL`; prompts interactively for a password of at least 12 characters, or reads `PLATFORM_OWNER_PASSWORD` when non-interactive):
   ```bash
   cd backend && npm run platform:create-owner -- --email owner@example.com --name "Platform Owner"
   ```

5. **Start the API** (one instance):
   ```bash
   cd backend && NODE_ENV=production npm run start:prod
   ```
   Verify liveness at `GET /api/v1/health`. Serve `frontend/dist` from your HTTPS web server with SPA fallback to `index.html`, and reverse-proxy `/api/v1` to the API with `X-Forwarded-For` configured to match `TRUST_PROXY_HOPS`.

---

## Backups and restore

### What to back up

1. **PostgreSQL database** — holds all business data (users, organizations, memberships, CRM, catalog, tax rules, quotations, invoices, credit notes, payments, audit logs, subscriptions, and platform tables).
2. **Stored documents** — generated quotation and invoice PDFs stored under `org/{organizationId}/...`:
   - For `STORAGE_DRIVER=s3`: enable bucket versioning / automated backup or replication on `S3_BUCKET`.
   - For `STORAGE_DRIVER=local`: back up the `STORAGE_LOCAL_DIR` directory, e.g.:
     ```bash
     tar -czf "bizflow-documents-$(date -u +%Y%m%dT%H%M%SZ).tar.gz" -C "$STORAGE_LOCAL_DIR" .
     ```

Redis only stores BullMQ repeatable-job metadata and short-lived report caches; it does not hold source-of-truth records.

### PostgreSQL backup (`pg_dump`)

```bash
pg_dump \
  --dbname="$MIGRATION_DATABASE_URL" \
  --format=custom \
  --no-owner \
  --file="bizflow-$(date -u +%Y%m%dT%H%M%SZ).dump"
```

### PostgreSQL restore (`pg_restore`)

> **Warning — never restore into an existing or already-migrated database.**
> Migrations configure `ALTER DEFAULT PRIVILEGES` granting `SELECT, INSERT, UPDATE, DELETE` on new tables to `bizflow_app` and `bizflow_system`. If you run `npm run migration:run` first or use `pg_restore --clean` over an existing database, tables recreated during restore inherit those default grants and the dump does not revoke them — leaving `bizflow_app` and `bizflow_system` able to read `platform_users` (platform admin emails and password hashes) and write to `plans`, `plan_prices`, `subscriptions`, `subscription_payments`, `organization_status`, `platform_audit_logs`, and `user_owner_history`. Always restore into a **brand-new, empty database** with no migrations run on it.

1. **Stop the running API process** so no writes occur during restore.
2. **On a new PostgreSQL server only** (skip if the cluster already has these roles), connect as the PostgreSQL superuser to the built-in `postgres` database and create:
   - The **administrator / migration role with the exact same name** as on the source server (e.g. `bizflow` — `pg_restore` replays `ALTER DEFAULT PRIVILEGES FOR ROLE <source_admin_role>`, which fails if that role name does not exist on the target server).
   - The three application roles with the exact attributes set by the migrations (their passwords are set in step 5):
   ```sql
   -- Must match the source server's migration/owner role name (e.g. bizflow):
   CREATE ROLE bizflow LOGIN SUPERUSER PASSWORD '<strong_migration_password>';

   CREATE ROLE bizflow_app LOGIN
     NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;

   CREATE ROLE bizflow_system LOGIN
     NOSUPERUSER NOCREATEDB NOCREATEROLE BYPASSRLS;

   CREATE ROLE bizflow_platform LOGIN
     NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
   ```
3. **Create a new, empty target database** while connected to the built-in `postgres` database (not `bizflow`, which may not exist yet on a new server). Do **not** run `npm run migration:run` on it:
   ```bash
   psql -d "postgres://<migration_user>:<migration_password>@<host>:5432/postgres" \
     -c "CREATE DATABASE bizflow_restored;"
   ```
4. **Restore the dump into the empty database** (no `--clean`):
   ```bash
   pg_restore \
     --dbname="postgres://<migration_user>:<migration_password>@<host>:5432/bizflow_restored" \
     --no-owner \
     --single-transaction \
     bizflow-YYYYMMDDTHHMMSSZ.dump
   ```
5. **Sync role passwords** with your environment URLs (`DATABASE_URL`, `SYSTEM_DATABASE_URL`, `PLATFORM_DATABASE_URL`):
   ```bash
   cd backend && npm run db:set-role-passwords
   ```
6. **Verify permissions on the restored database** before starting the API:
   ```bash
   psql -d "postgres://<migration_user>:<migration_password>@<host>:5432/bizflow_restored" -c "
     SELECT table_name, grantee,
            string_agg(privilege_type, ', ' ORDER BY privilege_type) AS privileges
     FROM information_schema.role_table_grants
     WHERE table_schema = 'public'
       AND grantee IN ('bizflow_app', 'bizflow_system', 'bizflow_platform')
       AND table_name IN (
         'platform_users', 'platform_audit_logs', 'plans', 'plan_prices',
         'subscriptions', 'subscription_payments',
         'organization_status', 'user_owner_history'
       )
     GROUP BY table_name, grantee
     ORDER BY table_name, grantee;
   "
   ```
   Expected output (exactly these 13 rows — `bizflow_app` and `bizflow_system` must have only `SELECT` on `plans`, `plan_prices`, and `subscriptions`, and no table-level grants on any of the other five tables):
   ```text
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
   ```
7. **Restore the documents** (`S3_BUCKET` or `STORAGE_LOCAL_DIR`) to match the backup point in time.
8. **Point the API at the restored database** (update `DATABASE_URL`, `SYSTEM_DATABASE_URL`, `PLATFORM_DATABASE_URL`, and `MIGRATION_DATABASE_URL` to target `bizflow_restored`, or rename the databases while the API is stopped) and **start the API**.
