# Project Audit Checklist

Zivbelle Inventory Manager (Next.js 15 / React 19 / TypeScript / Prisma 6 / PostgreSQL).

## 1. Repository and release state

- [ ] Current branch recorded: `audit/project-audit`
- [ ] Current commit recorded: `260a12592bc59778040633990ee221f8337c1ab5`
- [ ] Uncommitted changes preserved (not lost during audit)
- [ ] Feature work done on a separate branch, not directly on `main`
- [ ] No secrets committed (`.env` and `.env*.local` git-ignored)
- [ ] Production database not modified by this audit

## 2. Architecture

- App framework: Next.js 15 App Router, React 19, TypeScript (strict).
- Database: PostgreSQL via Prisma 6 (19 migrations).
- Auth: session cookie (`ziv_session`), `getCurrentUser` / `requirePageUser` / `requireApiUser`.
- Middleware: `src/middleware.ts` (session gate, origin handling; API/static/share routes pass through).
- Data layer: `src/lib/*` (one module per domain).
- UI: Tailwind, dark "haulix-inspired" theme on overview; shadcn-style `components/ui`.
- Caching: `src/lib/server-cache.ts` (`cachedRead`, `dropCache` with Next.js `unstable_cache`).
- Backups: `scripts/backup.ts`, `scripts/safe-migrate.ts`; Vercel cron backups to `/tmp` (ephemeral).

### Application modules (pages)
- Dashboard, Overview, Orders, Picking, Inventory (+ counts), Stock-in, Products, Variants, Barcodes, Scanner.
- Customers (+ detail), Returns, Shipping, GST Invoices, Invoices, Accounts, Manufacturers, Suppliers.
- Contacts, Documents, Audit, Settings, Reports, Tutorial, Printer.
- Auth: login. Public share: `/share/gst-invoices`.

### API routes (129 total)
- Auth, health, dashboard, alerts, follow-ups.
- CRUD for products, variants, inventory, orders, customers, returns, shipping, invoices, accounts, etc.
- Flipkart sync, webhooks, cron (backup, flipkart-sync), onedrive, documents, file assets, reports, settings.

## 3. Database and migrations

- [ ] Schema and migrations reviewed for additive-only changes.
- [ ] Migration count: 19 (init through `20261221100000_add_sales_invoices`).
- [ ] Production migrations applied (4 applied on 2026-12-21).
- [ ] Indexes present on hot columns (orderDate, status, variantId, etc.).
- [ ] No destructive migrations without code-first rollout.
- [ ] Backup strategy confirmed (Neon snapshots + logical `pg_dump`).

## 4. Security

- [ ] Session cookie is HttpOnly.
- [ ] Middleware protects pages; API routes call `requireApiUser`.
- [ ] Login lockout after failed attempts (tested).
- [ ] Rate limiting via `RateLimitBucket` table.
- [ ] No secrets in repo; `.env` git-ignored.
- [ ] Origin/host checks in middleware.
- [ ] Permission checks via `permissionsFor(role)`.
- [ ] Audit log for sensitive actions.
- [ ] File asset access controlled.

## 5. Performance

- [ ] Login page profiled (local + production).
- [ ] Overview page profiled (local + production).
- [ ] Bottleneck identified: `getDashboardData` runs ~15 serialized DB round trips (~230 ms each on production) = 5-9 s.
- [ ] Fix proposed: SQL aggregation + merge variant queries + 30-60 s cache.
- [ ] Fix applied on branch `audit/project-audit` (dashboard.ts, server-cache.ts).
- [ ] Connection region alignment considered (Vercel iad1 vs Neon).

## 6. UI

- [ ] Overview compact small-card layout reviewed.
- [ ] Redundant cards removed ("Total SKUs", "Reorder required").
- [ ] Dark theme preserved.
- [ ] Responsive grids (2/3/4/6 columns).
- [ ] Lint and typecheck pass.

## 7. Testing

- [ ] Test framework: Vitest (20 test files).
- [ ] Current baseline: 104 tests, all passing.
- [ ] Critical flows covered: orders, returns, security, health, dashboard alerts, barcode, file assets, GST share, location transfer, invoices, follow-ups, customers, accounts.
- [ ] Global setup seeds test database.

## 8. Existing problems

1. Production login was returning 500 due to missing tables; fixed by applying 4 migrations.
2. Overview/dashboard slow on production (5-9 s) due to serialized DB round trips.
3. Login POST slow (2.4 s) from bcrypt (cost 12) plus DB round trip.
4. Vercel function region (iad1) far from user (India, bom1 edge), adding latency.
5. App backups on Vercel go to `/tmp` (ephemeral); rely on Neon snapshots.
6. `npm run build` fails on Windows with EPERM on Prisma query engine DLL (environment issue, not code).

## 9. Recommended implementation order

1. Keep uncommitted changes; do not lose them (preserved on this branch).
2. Apply the dashboard aggregation fix (already on this branch) and verify against production data.
3. Add short-lived caching (60 s) for dashboard data (done).
4. Align Vercel region with Neon or use Neon serverless driver.
5. Consider lowering bcrypt cost from 12 to 10 if login latency remains a problem (security trade-off; decide separately).
6. Add a backup verification step to the release workflow.
7. Run typecheck, lint, tests, and build on Linux/CI (not Windows) for clean build verification.
8. Merge to `main` only after review and CI green.
