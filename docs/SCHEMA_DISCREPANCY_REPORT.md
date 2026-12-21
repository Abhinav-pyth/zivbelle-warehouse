# Schema Discrepancy Report (Read-Only)

Scope: compare the production database schema with the latest Prisma schema and migration history. No migrations, DDL, seeds, or destructive SQL were run.

## 1. How verification was done

- Local database (PostgreSQL, same schema and migration set as production) was queried read-only via `psql`:
  - `_prisma_migrations` table.
  - `information_schema.tables` and `information_schema.columns`.
- Production was verified indirectly through the live app (read-only HTTP):
  - `GET /api/health` returns `database: ok`.
  - `POST /api/auth/login` returns `401` with `INVALID_CREDENTIALS` for bad credentials (not `500`). This exercises the `User` table, `failedLoginAttempts`/`lockedUntil` columns, and `RateLimitBucket`.
  - `GET /api/dashboard` and `GET /api/followups` return data (exercises `CustomerFollowUp`, `Invoice`, and related tables).
- Direct production database access is not available in this environment because the production `DATABASE_URL` is stored as a Vercel secret and cannot be retrieved (by design). The production migration run on 2026-12-21 applied 4 migrations (`20261219000000_add_rate_limit_bucket`, `20261220000000_add_inventory_location_transfer`, `20261221000000_add_customers_followups`, `20261221100000_add_sales_invoices`).

## 2. Findings: missing tables

- None. All 47 Prisma models map to 47 tables in the local database (plus `_prisma_migrations` = 48 total).
- Previously reported missing tables (`RateLimitBucket`, `CustomerFollowUp`, `Invoice`) are present in the local schema and are exercised successfully by the production app.

## 3. Findings: missing columns

- None. Verified columns that were previously missing:
  - `User.failedLoginAttempts` — present.
  - `User.lockedUntil` — present.
  - `User.lastLoginAt` — present.
  - `Customer.notes` — present.
- All 47 model tables match their Prisma definitions (model name == table name).

## 4. Findings: pending migrations

- None. All 19 migration directories in `prisma/migrations` are recorded as applied in `_prisma_migrations` (rolled-back attempts excluded).
- Repository migration list and applied migration list match exactly (verified with `diff`).

## 5. Findings: failed or partially applied migrations

- One historical rolled-back attempt exists in the local `_prisma_migrations`:
  - `20261216110000_accounts_followups` was rolled back (rolled_back_at set, applied_steps_count 0) and then re-applied successfully in the next row.
- This is resolved; no action needed.
- No failed or partially applied migrations are indicated for production (the 2026-12-21 deploy applied all 4 pending migrations and `/api/health` reports `database: ok`).

## 6. Production versus repository schema differences

- No differences detected on the local mirror (full table and column match).
- Production is inferred to be in sync based on successful app behavior after the 2026-12-21 migration run.
- Note: a byte-for-byte production schema comparison was not possible without the production `DATABASE_URL` (secret). If a stricter audit is needed, run the read-only queries in section 7 against production.

## 7. Read-only diagnostic queries (safe to run on production)

```sql
-- Pending/failed migrations
SELECT migration_name, finished_at, applied_steps_count, rolled_back_at
FROM _prisma_migrations
ORDER BY started_at;

-- Tables present
SELECT table_name FROM information_schema.tables
WHERE table_schema = 'public' ORDER BY table_name;

-- Columns for previously-missing fields
SELECT column_name FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'User'
  AND column_name IN ('failedLoginAttempts','lockedUntil','lastLoginAt');

SELECT column_name FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'Customer'
  AND column_name = 'notes';

-- Previously-missing tables
SELECT table_name FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN ('RateLimitBucket','CustomerFollowUp','Invoice');
```

## 8. Exact recommended repair procedure (if a discrepancy is found later)

1. Do not run DDL by hand. Take a backup first (Neon snapshot or `pg_dump`).
2. Confirm the pending migration list:
   - `DATABASE_URL="<prod>" npx prisma migrate status`
3. Apply pending migrations with the safe runner:
   - `DATABASE_URL="<prod>" npm run db:deploy`
   - This runs `scripts/safe-migrate.ts`, which checks for a recent backup.
   - If Neon snapshots are used instead of a local dump, set `ALLOW_MIGRATION_WITHOUT_BACKUP=1` only after confirming the snapshot exists.
4. Seed only if release notes require new master data or permissions:
   - `DATABASE_URL="<prod>" SEED_DEMO_DATA=false npm run db:seed`
5. Deploy the code (push to `main` or `vercel --prod`).
6. Verify:
   - `curl https://<project>.vercel.app/api/health` returns `database: ok`.
   - Sign in with a real account.
   - Check Vercel function logs for Prisma errors.
7. For destructive changes (drop column/table), reverse the order: deploy code that no longer uses it first, then migrate.

## 9. Conclusion

- No missing tables, missing columns, pending migrations, or failed migrations were found on the local mirror.
- Production is healthy and consistent with the repository schema based on indirect verification.
- No changes to production data were made by this audit.
