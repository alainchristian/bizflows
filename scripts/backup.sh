#!/usr/bin/env bash
# BizFlow backup script for PostgreSQL and local document storage.
#
# Required environment variables:
#   MIGRATION_DATABASE_URL  PostgreSQL connection URL for pg_dump (never printed
#                           and never passed on the command line).
#
# Optional environment variables:
#   BACKUP_DIR              Destination directory (default: ./backups).
#   STORAGE_DRIVER          Set to "local" to require backing up STORAGE_LOCAL_DIR.
#   STORAGE_LOCAL_DIR       Path to local document storage directory to archive.
#
# Exits non-zero on any failure and removes partial backup files.

set -euo pipefail
umask 077

if [[ -z "${MIGRATION_DATABASE_URL:-}" ]]; then
  echo "ERROR: MIGRATION_DATABASE_URL must be set." >&2
  exit 1
fi

BACKUP_DOCS=false
if [[ "${STORAGE_DRIVER:-}" == "local" || -n "${STORAGE_LOCAL_DIR:-}" ]]; then
  if [[ -z "${STORAGE_LOCAL_DIR:-}" || ! -d "${STORAGE_LOCAL_DIR}" ]]; then
    echo "ERROR: STORAGE_LOCAL_DIR does not exist or is not a directory." >&2
    exit 1
  fi
  BACKUP_DOCS=true
fi

# Parse PostgreSQL connection URL into libpq environment variables (PGHOST,
# PGPORT, PGDATABASE, PGUSER, PGPASSWORD, and supported PGSSL* options) using
# Node's URL parser via environment variable (never argv) so the password never
# appears in `ps` and URL-encoded characters in the password are decoded
# accurately. Fails loudly on unparseable URLs, unencoded `#` fragments,
# missing host/database/user, or unsupported query parameters.
DB_VARS="$(_BIZFLOW_DB_URL="$MIGRATION_DATABASE_URL" node -e '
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

BACKUP_DIR="${BACKUP_DIR:-./backups}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$BACKUP_DIR"

DB_DUMP_FILE="${BACKUP_DIR}/bizflow-${TIMESTAMP}.dump"
DOCS_ARCHIVE_FILE=""

cleanup_on_error() {
  local exit_code=$?
  rm -f "$DB_DUMP_FILE"
  if [[ -n "$DOCS_ARCHIVE_FILE" ]]; then
    rm -f "$DOCS_ARCHIVE_FILE"
  fi
  echo "ERROR: Backup failed (exit code ${exit_code}); partial files removed." >&2
  exit "$exit_code"
}
trap cleanup_on_error ERR

pg_dump \
  --format=custom \
  --no-owner \
  --file="$DB_DUMP_FILE"

echo "Database backup created: ${DB_DUMP_FILE}"

if [[ "$BACKUP_DOCS" == "true" ]]; then
  DOCS_ARCHIVE_FILE="${BACKUP_DIR}/bizflow-documents-${TIMESTAMP}.tar.gz"
  tar -czf "$DOCS_ARCHIVE_FILE" -C "$STORAGE_LOCAL_DIR" .
  echo "Documents backup created: ${DOCS_ARCHIVE_FILE}"
fi

trap - ERR
echo "Backup completed successfully."
