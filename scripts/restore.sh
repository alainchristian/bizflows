#!/usr/bin/env bash
# BizFlow restore script for PostgreSQL and optional local document storage.
#
# Usage:
#   scripts/restore.sh <db-dump-file> [documents-tar-gz]
#
# Required environment variables:
#   TARGET_DATABASE_URL (or MIGRATION_DATABASE_URL)
#     PostgreSQL connection URL for the BRAND-NEW, EMPTY target database
#     (never printed and never passed on the command line).
#
# Optional environment variables:
#   STORAGE_LOCAL_DIR
#     Required when a documents-tar-gz archive is supplied. Must be empty
#     or not yet exist.
#
# Safety checks:
#   - Refuses to restore into a non-empty database (any existing table in
#     schema public). Never run migrations on the target database before
#     restoring; doing so leaks default privileges to bizflow_app/bizflow_system.
#   - Refuses to extract documents into a non-empty STORAGE_LOCAL_DIR.
#   - Verifies the exact 13 expected role_table_grants rows after restore.

set -euo pipefail

if [[ $# -lt 1 || $# -gt 2 ]]; then
  echo "Usage: $0 <db-dump-file> [documents-tar-gz]" >&2
  exit 1
fi

DUMP_FILE="$1"
DOCS_ARCHIVE="${2:-}"

if [[ ! -f "$DUMP_FILE" ]]; then
  echo "ERROR: Database dump file not found: ${DUMP_FILE}" >&2
  exit 1
fi

DB_URL="${TARGET_DATABASE_URL:-${MIGRATION_DATABASE_URL:-}}"
if [[ -z "$DB_URL" ]]; then
  echo "ERROR: TARGET_DATABASE_URL (or MIGRATION_DATABASE_URL) must be set." >&2
  exit 1
fi

if [[ -n "$DOCS_ARCHIVE" ]]; then
  if [[ ! -f "$DOCS_ARCHIVE" ]]; then
    echo "ERROR: Documents archive not found: ${DOCS_ARCHIVE}" >&2
    exit 1
  fi
  if [[ -z "${STORAGE_LOCAL_DIR:-}" ]]; then
    echo "ERROR: STORAGE_LOCAL_DIR must be set when restoring a documents archive." >&2
    exit 1
  fi
  if [[ -d "$STORAGE_LOCAL_DIR" ]] && [[ -n "$(ls -A "$STORAGE_LOCAL_DIR")" ]]; then
    echo "ERROR: Refusing to restore documents into non-empty directory: ${STORAGE_LOCAL_DIR}" >&2
    exit 1
  fi
fi

# Parse PostgreSQL connection URL into libpq environment variables via env var
# (never argv) so the password never appears in `ps` and URL-encoded characters
# in the password are decoded accurately. Fails loudly on unparseable URLs,
# unencoded `#` fragments, missing host/database/user, or unsupported query
# parameters.
DB_VARS="$(_BIZFLOW_DB_URL="$DB_URL" node -e '
  let u;
  try {
    u = new URL(process.env._BIZFLOW_DB_URL);
  } catch {
    console.error("ERROR: Database URL could not be parsed. Percent-encode special characters in the password.");
    process.exit(1);
  }
  if (u.protocol !== "postgres:" && u.protocol !== "postgresql:") {
    console.error("ERROR: Database URL must use postgres:// or postgresql:// scheme.");
    process.exit(1);
  }
  if (u.hash) {
    console.error("ERROR: Database URL contains an unexpected # fragment (percent-encode # as %23 in passwords).");
    process.exit(1);
  }
  const paramMap = {
    sslmode: "PGSSLMODE",
    sslrootcert: "PGSSLROOTCERT",
    sslcert: "PGSSLCERT",
    sslkey: "PGSSLKEY",
    host: "PGHOST",
    port: "PGPORT",
    connect_timeout: "PGCONNECT_TIMEOUT",
  };
  const vars = {
    PGHOST: u.hostname ? decodeURIComponent(u.hostname) : "",
    PGPORT: u.port || "5432",
    PGDATABASE: decodeURIComponent((u.pathname || "").replace(/^\//, "")),
    PGUSER: decodeURIComponent(u.username || ""),
    PGPASSWORD: decodeURIComponent(u.password || ""),
  };
  for (const [k, v] of u.searchParams.entries()) {
    const envName = paramMap[k];
    if (!envName) {
      console.error(`ERROR: Unsupported PostgreSQL URL query parameter: ${k}`);
      process.exit(1);
    }
    vars[envName] = v;
  }
  if (!vars.PGHOST || !vars.PGDATABASE || !vars.PGUSER) {
    console.error("ERROR: Database URL must include non-empty host, database name, and user.");
    process.exit(1);
  }
  const q = (v) => "\x27" + String(v).replace(/\x27/g, "\x27\\\x27\x27") + "\x27";
  for (const [k, v] of Object.entries(vars)) {
    if (v !== "") process.stdout.write(`export ${k}=${q(v)}\n`);
  }
')" || exit 1
eval "$DB_VARS"

# Refuse to restore into a non-empty database.
EXISTING_TABLES="$(psql -X -A -t -v ON_ERROR_STOP=1 -c \
  "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public';")"
EXISTING_TABLES="${EXISTING_TABLES//[[:space:]]/}"

if [[ -z "$EXISTING_TABLES" || "$EXISTING_TABLES" != "0" ]]; then
  echo "ERROR: Refusing to restore into non-empty database (found ${EXISTING_TABLES:-unknown} table(s) in schema public)." >&2
  echo "Create a brand-new, empty database without running migrations and retry." >&2
  exit 1
fi

pg_restore \
  --dbname="$PGDATABASE" \
  --no-owner \
  --single-transaction \
  "$DUMP_FILE"

echo "Database restore completed."

if [[ -n "$DOCS_ARCHIVE" ]]; then
  mkdir -p "$STORAGE_LOCAL_DIR"
  tar -xzf "$DOCS_ARCHIVE" -C "$STORAGE_LOCAL_DIR"
  echo "Documents restored into: ${STORAGE_LOCAL_DIR}"
fi

echo "Verifying restored role permissions (expecting 13 rows)..."
GRANT_COUNT="$(psql -X -A -t -v ON_ERROR_STOP=1 -c "
  SELECT count(*) FROM (
    SELECT table_name, grantee
    FROM information_schema.role_table_grants
    WHERE table_schema = 'public'
      AND grantee IN ('bizflow_app', 'bizflow_system', 'bizflow_platform')
      AND table_name IN (
        'platform_users', 'platform_audit_logs', 'plans', 'plan_prices',
        'subscriptions', 'subscription_payments',
        'organization_status', 'user_owner_history'
      )
    GROUP BY table_name, grantee
  ) g;
")"
GRANT_COUNT="${GRANT_COUNT//[[:space:]]/}"

psql -X -v ON_ERROR_STOP=1 -c "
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

if [[ "$GRANT_COUNT" != "13" ]]; then
  echo "ERROR: Expected 13 permission rows on restored database, found ${GRANT_COUNT}." >&2
  exit 1
fi

echo "Restore and permission verification succeeded. Next: run 'npm run db:set-role-passwords' in backend/."
