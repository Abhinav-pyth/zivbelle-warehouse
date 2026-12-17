#!/usr/bin/env bash
# Backs up the Zivbelle Inventory Manager PostgreSQL database in custom format.
# Usage: ./scripts/backup-db.sh
# Env: DATABASE_URL (or read from .env), BACKUP_DIR (default ./backups),
#      BACKUP_RETENTION_DAYS (default 14; 0 keeps all backups), PG_BIN (optional PostgreSQL bin dir).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

# Load DATABASE_URL from .env only if it is not already set in the environment.
if [ -z "${DATABASE_URL:-}" ] && [ -f "$ROOT/.env" ]; then
  DATABASE_URL="$(grep -E '^DATABASE_URL=' "$ROOT/.env" | head -n 1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//")"
fi
if [ -z "${DATABASE_URL:-}" ]; then
  echo "ERROR: DATABASE_URL is not set and was not found in .env" >&2
  exit 1
fi

# Resolve pg_dump: PG_BIN first, then PATH, then a few common locations.
PG_DUMP=""
if [ -n "${PG_BIN:-}" ] && [ -x "${PG_BIN%/}/pg_dump" ]; then
  PG_DUMP="${PG_BIN%/}/pg_dump"
elif command -v pg_dump >/dev/null 2>&1; then
  PG_DUMP="$(command -v pg_dump)"
else
  for candidate in /usr/lib/postgresql/*/bin/pg_dump /usr/local/pgsql/bin/pg_dump "/c/Program Files/PostgreSQL"/*/bin/pg_dump.exe /d/Software/postgres/bin/pg_dump.exe; do
    if [ -x "$candidate" ]; then PG_DUMP="$candidate"; break; fi
  done
fi
if [ -z "$PG_DUMP" ]; then
  echo "ERROR: pg_dump was not found. Install PostgreSQL client tools or set PG_BIN." >&2
  exit 1
fi

# PostgreSQL client tools do not understand Prisma-only query parameters such as ?schema=public.
PG_URL="$(printf '%s' "$DATABASE_URL" | sed -E 's/([?&])(schema|connection_limit|pool_timeout|pgbouncer|statement_cache_size|sslaccept)=[^&]*&?/\1/g')"
PG_URL="$(printf '%s' "$PG_URL" | sed -E 's/\?&/?/; s/&&/\&/g; s/[?&]$//')"

BACKUP_DIR="${BACKUP_DIR:-$ROOT/backups}"
RETENTION="${BACKUP_RETENTION_DAYS:-14}"
mkdir -p "$BACKUP_DIR"

# Build a filename-safe database name for the backup file.
DB_NAME="$(printf '%s' "$DATABASE_URL" | sed -E 's#^[a-zA-Z0-9+.-]+://[^/]+/([^?]+).*#\1#')"
DB_NAME="${DB_NAME:-zivbelle_inventory}"
STAMP="$(date +%Y%m%d_%H%M%S)"
FILE="$BACKUP_DIR/${DB_NAME}_${STAMP}.dump"

echo "Backing up database '${DB_NAME}' to ${FILE} ..."
umask 077
: > "$FILE"
if ! "$PG_DUMP" "$PG_URL" --format=custom --compress=6 --no-owner --no-privileges --file="$FILE"; then
  rm -f "$FILE"
  echo "ERROR: pg_dump failed. No backup file was kept." >&2
  exit 1
fi
chmod 600 "$FILE" 2>/dev/null || true

# Verify the dump is readable before reporting success.
if [ -n "${PG_BIN:-}" ] && [ -x "${PG_BIN%/}/pg_restore" ]; then PG_RESTORE="${PG_BIN%/}/pg_restore"; elif command -v pg_restore >/dev/null 2>&1; then PG_RESTORE="$(command -v pg_restore)"; else PG_RESTORE="$(dirname "$PG_DUMP")/pg_restore"; fi
if [ -x "$PG_RESTORE" ]; then
  if ! "$PG_RESTORE" --list "$FILE" >/dev/null; then
    rm -f "$FILE"
    echo "ERROR: backup file failed verification and was removed." >&2
    exit 1
  fi
fi

SIZE="$(wc -c < "$FILE" | tr -d ' ')"
echo "Backup complete: ${FILE} ($((SIZE / 1024)) KB)"

# Retention cleanup (only files created by this script pattern in BACKUP_DIR).
if [ "$RETENTION" != "0" ] && [ "$RETENTION" -gt 0 ] 2>/dev/null; then
  find "$BACKUP_DIR" -maxdepth 1 -type f -name "${DB_NAME}_*.dump" -mtime +"$RETENTION" -print -delete || true
fi
