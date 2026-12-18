# Codebase Concerns

**Analysis Date:** 2026-12-18

## Tech Debt

**Large client components:**
- Issue: Several client components are large and hold much UI logic.
- Files: `src/app/(app)/accounts/accounts-client.tsx`, `src/app/(app)/settings/settings-client.tsx`, `src/app/(app)/orders/orders-client.tsx`
- Impact: Larger JavaScript bundles and slower first load.
- Fix approach: Split by route sections and lazy load heavy parts.
- Status: Dashboard charts, accounts extras and the orders import dialog now load on demand. Settings and the remaining accounts/orders dialogs can be split next.

**Backup serialization:**
- Issue: Backup payload was serialized twice to compute size.
- Files: `src/lib/backup.ts`
- Impact: Extra CPU and memory use on large backups.
- Fix approach: Serialize once and reuse the string. Done.

## Performance Bottlenecks

**File assets in database:**
- Issue: Product images and receipts are stored as database rows. New rows are gzip-compressed; old rows stay raw (`encoding = "raw"`).
- Files: `src/lib/file-assets.ts`, `src/app/api/files/[id]/route.ts`, `src/app/api/products/image/route.ts`, `src/app/api/expenses/receipt/route.ts`
- Cause: Large binary data is read from the database for each request.
- Improvement path: Keep the strong cache headers (`private, max-age=31536000, immutable`, ETag and 304). Move very large files to object storage only if database size becomes a problem. Run `npm run files:check` to monitor rows and corrupt data.

**Audit writes on request path:**
- Problem: Mutating requests wait for audit log inserts when outside request scope.
- Files: `src/lib/audit.ts`, many API routes
- Cause: `auditSafe` uses `after()` inside requests, and awaits the insert as a fallback.
- Improvement path: Queue audit writes or make them fire and forget where safe.

## Fragile Areas

**Large form validation:**
- Files: `src/lib/products.ts`, `src/lib/accounts.ts`
- Why fragile: Many rules in one place.
- Safe modification: Keep validation in shared helpers and add focused tests.

**Login protection:**
- Files: `src/app/api/auth/login/route.ts`, `src/lib/login-guard.ts`, `src/lib/rate-limit.ts`
- Note: Login has per-IP and per-email rate limits, plus account lockout for 15 minutes after 5 failed attempts. The rate limiter is in memory per server process. Use a shared store if the app runs on several servers.

**Migration safety:**
- Files: `scripts/safe-migrate.ts`
- Note: `npm run db:deploy` stops when migrations are pending and no recent backup exists. The check reads the local `backups/` and `storage/backups/` folders.

## Test Coverage Gaps

**Upload and backup paths:**
- What is not tested: Browser-level upload and restore screens.
- Files: `tests/file-assets-flow.test.ts`, `tests/security-flow.test.ts`
- Risk: API paths are tested, but UI behaviour needs a manual check.
- Priority: Low to Medium.

**Restore drill:**
- What is not tested: A real restore into a scratch database with the production backup.
- Files: `docs/BACKUP.md`, `docs/RESTORE-DRILL-LOG.md`
- Risk: Backup files may be unreadable if never restored.
- Priority: High. Run the first drill and record it in the log.
