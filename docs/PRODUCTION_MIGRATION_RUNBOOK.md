# Production Migration Runbook

This runbook describes how database migrations are applied to production for the Zivbelle Inventory Manager. Migrations are never run during the normal Next.js build.

## 1. Principles

- Migrations are applied by a separate, manually triggered GitHub Actions workflow (`.github/workflows/release-migrations.yml`).
- The Vercel build command stays `npm run build` (`prisma generate && next build`). It does not run migrations.
- Never run `prisma migrate reset` against production.
- Never apply destructive schema changes (DROP/TRUNCATE/DELETE) automatically. They require `ALLOW_DESTRUCTIVE_MIGRATIONS=1` after manual review.
- Every migration run requires a verified, recent, non-empty backup.

## 2. Concurrency

- The workflow uses `concurrency: { group: production-migrations, cancel-in-progress: false }`.
- This serializes migration runs so two jobs cannot run at the same time.
- `scripts/safe-migrate.ts` also takes a PostgreSQL advisory lock (`pg_try_advisory_lock`) as a second guard.

## 3. Pre-flight checks (automated)

1. Guard: scan the repository for `migrate reset`; fail if found.
2. Verify the target database is reachable (`SELECT 1`).
3. Check migration state before changes (`npx prisma migrate status`).
4. Back up the database with `pg_dump` and verify the file is non-empty.
5. Scan pending migration SQL for destructive statements.
6. Apply migrations with `npm run db:deploy` (`scripts/safe-migrate.ts`).
7. Check migration state after changes.
8. Verify production health (`/api/health` returns `database: ok`).

## 4. Manual trigger

1. Open GitHub -> Actions -> "Release database migrations".
2. Click "Run workflow".
3. Choose `allow_destructive` and `allow_without_backup` only when justified.
4. Approve the job in the `production` environment (required reviewers).
5. Wait for all steps to pass before deploying code.

## 5. Backup requirement

- A backup file newer than `MIGRATION_BACKUP_MAX_AGE_HOURS` (default 24) and non-empty must exist in `backups/` or `storage/backups/`.
- In the workflow, `pg_dump` creates `backups/prod-pre-release.dump` and the step verifies it is non-empty.
- To skip (only after a confirmed Neon snapshot), set `ALLOW_MIGRATION_WITHOUT_BACKUP=1`.

## 6. Destructive changes

- `scripts/safe-migrate.ts` scans each pending `migration.sql` for `DROP TABLE`, `DROP COLUMN`, `TRUNCATE`, `DELETE FROM`, and `ALTER ... DROP`.
- If found, it stops unless `ALLOW_DESTRUCTIVE_MIGRATIONS=1`.
- For destructive changes, follow the reverse order: deploy code that no longer uses the column/table first, then migrate.

## 7. Test evidence

- `tests/migration-safety.test.ts`: 4 unit tests pass (destructive detection, reset detection, pending names, backup freshness).
- `scripts/test-migrations.sh`: verified against an isolated PostgreSQL database:
  - Empty schema: all 19 migrations applied successfully.
  - Populated schema (test row inserted): re-run reported "No pending migrations to apply."
  - `safe-migrate` reported "No pending migrations" and "All migrations applied successfully."
  - Test database dropped after the run.
- `npm run typecheck`, `npx eslint src tests --max-warnings 0`, and `vitest` all pass.

## 8. Stop conditions

- If any step fails, the workflow exits non-zero and no later step runs.
- Do not deploy application code until the migration workflow is green.
- If migrations fail, leave the database as-is and investigate; do not reset.
