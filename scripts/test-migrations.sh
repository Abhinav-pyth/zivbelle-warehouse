#!/usr/bin/env bash
set -euo pipefail

PG="/d/Software/postgres/bin"
export PGPASSWORD=postgres
HOST=127.0.0.1
PORT=5432
USER=postgres
DB=zivbelle_inventory_migration_test
BASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/${DB}?schema=public"

echo "=== Step 1: create isolated test database ==="
"$PG/psql.exe" -h $HOST -p $PORT -U $USER -d postgres -c "DROP DATABASE IF EXISTS ${DB};" >/dev/null
"$PG/psql.exe" -h $HOST -p $PORT -U $USER -d postgres -c "CREATE DATABASE ${DB};" >/dev/null
echo "Created ${DB}"

echo "=== Step 2: apply migrations to empty schema ==="
cd E:/freebuff/ziv-crm
DATABASE_URL="$BASE_URL" npx prisma migrate deploy
echo "Empty-schema migration apply: OK"

echo "=== Step 3: verify all migrations recorded ==="
APPLIED=$(DATABASE_URL="$BASE_URL" "$PG/psql.exe" -h $HOST -p $PORT -U $USER -d $DB -t -c "SELECT COUNT(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL;")
echo "Applied migrations: $(echo $APPLIED | tr -d ' ')"

echo "=== Step 4: populate the schema with a test row ==="
DATABASE_URL="$BASE_URL" "$PG/psql.exe" -h $HOST -p $PORT -U $USER -d $DB -c \
  "INSERT INTO \"Role\" (id, code, name) VALUES ('test-role-id','ADMIN','Administrator') ON CONFLICT (id) DO NOTHING;" >/dev/null
echo "Inserted test row into Role."

echo "=== Step 5: re-run migrations on populated schema (should be no-op) ==="
DATABASE_URL="$BASE_URL" npx prisma migrate deploy
echo "Populated-schema migration apply: OK"

echo "=== Step 6: run safe-migrate (should report no pending) ==="
DATABASE_URL="$BASE_URL" ALLOW_MIGRATION_WITHOUT_BACKUP=1 npm run db:deploy
echo "safe-migrate: OK"

echo "=== Step 7: cleanup ==="
"$PG/psql.exe" -h $HOST -p $PORT -U $USER -d postgres -c "DROP DATABASE ${DB};" >/dev/null
echo "Dropped ${DB}"
echo "=== ALL MIGRATION TESTS PASSED ==="