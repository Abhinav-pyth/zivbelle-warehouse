#!/usr/bin/env bash
# Restores a custom-format pg_dump backup into the database in DATABASE_URL.
# Usage: ./scripts/restore-db.sh <backup-file.dump>
# WARNING: this overwrites existing objects in the target database. Stop the app first.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [ $# -lt 1 ]; then
  echo "Usage: $0 <backup-file.dump>" >&2
  exit 1
fi
FILE="$1"
if [ ! -f "$FILE" ]; then
  echo "ERROR: backup file not found: $FILE" >&2
  exit 1
fi

if [ -z "${DATABASE_URL:-}" ] && [ -f "$ROOT/.env" ]; then
  DATABASE_URL="$(grep -E '^DATABASE_URL=' "$ROOT/.env" | head -n 1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//")"
fi
if [ -z "${DATABASE_URL:-}" ]; then
  echo "ERROR: DATABASE_URL is not set and was not found in .env" >&2
  exit 1
fi

# Safety: require explicit confirmation because restore replaces current data.
DB_NAME="$(printf '%s' "$DATABASE_URL" | sed -E 's#^[a-zA-Z0-9+.-]+://[^/]+/([^?]+).*#\1#')"
echo "About to restore: $FILE"
echo "Target database : ${DB_NAME:-unknown}"
if [ "${RESTORE_CONFIRM:-}" != "YES" ]; then
  echo "This overwrites current data in the target database."
  read -r -p "Type RESTORE to continue: " answer
  if [ "$answer" != "RESTORE" ]; then echo "Cancelled."; exit 1; fi
fi

# PostgreSQL client tools do not understand Prisma-only query parameters such as ?schema=public.
PG_URL="$(printf '%s' "$DATABASE_URL" | sed -E 's/([?&])(schema|connection_limit|pool_timeout|pgbouncer|statement_cache_size|sslaccept)=[^&]*&?/\1/g')"
PG_URL="$(printf '%s' "$PG_URL" | sed -E 's/\?&/?/; s/&&/\&/g; s/[?&]$//')"

PG_RESTORE=""
if [ -n "${PG_BIN:-}" ] && [ -x "${PG_BIN%/}/pg_restore" ]; then
  PG_RESTORE="${PG_BIN%/}/pg_restore"
elif command -v pg_restore >/dev/null 2>&1; then
  PG_RESTORE="$(command -v pg_restore)"
else
  for candidate in /usr/lib/postgresql/*/bin/pg_restore /usr/local/pgsql/bin/pg_restore "/c/Program Files/PostgreSQL"/*/bin/pg_restore.exe /d/Software/postgres/bin/pg_restore.exe; do
    if [ -x "$candidate" ]; then PG_RESTORE="$candidate"; break; fi
  done
fi
if [ -z "$PG_RESTORE" ]; then
  echo "ERROR: pg_restore was not found. Install PostgreSQL client tools or set PG_BIN." >&2
  exit 1
fi

echo "Restoring ..."
"$PG_RESTORE" --clean --if-exists --no-owner --single-transaction --dbname="$PG_URL" "$FILE"
echo "Analyzing database ..."
if [ -n "${PG_BIN:-}" ] && [ -x "${PG_BIN%/}/psql" ]; then PSQL="${PG_BIN%/}/psql"; elif command -v psql >/dev/null 2>&1; then PSQL="$(command -v psql)"; else PSQL="$(dirname "$PG_RESTORE")/psql"; fi
"$PSQL" "$PG_URL" -c "ANALYZE;" >/dev/null
echo "Restore complete. Start the application and verify sign-in, dashboard stock and orders."
