#!/usr/bin/env bash
# BizFlow restore script for PostgreSQL and optional local document storage.
#
# Usage:
#   scripts/restore.sh <db-dump-file> [documents-tar-gz]
#
# Required environment variables:
#   TARGET_DATABASE_URL (or MIGRATION_DATABASE_URL)
#     PostgreSQL connection URL for the BRAND-NEW, EMPTY target database
#     (never printed).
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

# Refuse to restore into a non-empty database.
EXISTING_TABLES="$(psql -X -A -t --dbname="$DB_URL" -v ON_ERROR_STOP=1 -c \
  "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public';")"
EXISTING_TABLES="${EXISTING_TABLES//[[:space:]]/}"

if [[ -z "$EXISTING_TABLES" || "$EXISTING_TABLES" != "0" ]]; then
  echo "ERROR: Refusing to restore into non-empty database (found ${EXISTING_TABLES:-unknown} table(s) in schema public)." >&2
  echo "Create a brand-new, empty database without running migrations and retry." >&2
  exit 1
fi

pg_restore \
  --dbname="$DB_URL" \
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
GRANT_COUNT="$(psql -X -A -t --dbname="$DB_URL" -v ON_ERROR_STOP=1 -c "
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

psql -X --dbname="$DB_URL" -v ON_ERROR_STOP=1 -c "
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
