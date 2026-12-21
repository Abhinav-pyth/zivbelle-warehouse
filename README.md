# Zivbelle Inventory Manager

Barcode, inventory, order-fulfilment and returns system for **ZIVBELLE LIFESTYLE PRIVATE LIMITED** (footwear warehouse, Indore).

Built with Next.js 15 (App Router), TypeScript, Tailwind CSS, Prisma and PostgreSQL. It is a working application, not a mock-up: stock changes, orders, returns, barcodes and reports all read and write real database records.

## What it does

- **Products and SKUs**: products with colour × size variants. Automatic SKU pattern `ZB-CATEGORY-DESIGN-COLOUR-SIZE` (for example `ZB-FL-101-BLK-05`), configurable in Users & Settings. Excel/CSV product import with a downloadable template.
- **Barcodes**: Code 128, EAN-13 and QR generation from `bwip-js`; per-SKU images/SVG/PDF; bulk select and print. Product labels are **50 × 25 mm** with exact PDF page size (one label per page) and a browser print layout for roll printers.
- **Scanner**: USB keyboard-wedge and camera scanning (`@zxing/browser`) for product lookup, stock in, stock out, picking, packing, stock counting and return receiving.
- **Inventory ledger**: every stock change is an immutable `InventoryMovement` row; balances are updated only by `moveLockedBalance()` under a row lock. Stock-in, stock-out, admin-only manual adjustments, controlled negative stock (administrator + reason), opening stock, damage and stock-count adjustments are all ledgered. Idempotency keys prevent double posting.
- **Stock counts**: draft → scan/enter counted quantities → submit → administrator approval posts adjustment movements for every difference.
- **Orders**: manual entry, CSV/Excel import and signed website webhook. Workflow: `NEW → CONFIRMED (reserve) → PICKING → PICKED → PACKING → PACKED → SHIPPED → DELIVERED`, plus `CANCELLED` with reservation release. Duplicate marketplace order IDs, duplicate idempotency keys and overselling are rejected; wrong-SKU scans stop picking and packing; all-or-nothing reservations.
- **Shipping labels**: courier and real AWB are entered by the user (the app never invents an AWB). Upload the courier PDF (up to 5 MB, stored in the database) or print a generated **100 × 150 mm** label with a Code 128 AWB barcode. Changing courier/AWB clears the old uploaded PDF. Shipping-provider adapters are a real contract with no fake providers registered.
- **Customers and follow-ups**: Customers list with search, order count, total spent (cancelled orders excluded) and last order date. Each customer has a Customer 360 page with order history, returns, total spent, notes and follow-up tasks (title, due date, notes, done/reopen). Open follow-ups due today or overdue show on the dashboard with a one-click Done button.
- **Returns**: `REQUESTED → RECEIVED → INSPECTED → RESTOCKED / DAMAGED / REJECTED`. Stock is restored only during administrator/manager approval and only for `RESALABLE` items. Partial receipts stay `REQUESTED` so inspection cannot start early. Staff can scan receipts but cannot approve restocking.
- **Dashboard and reports**: KPI dashboard with charts and date range; inventory, sales, channel orders, returns, damaged goods, barcode history and user activity reports with CSV, Excel (`.xlsx`) and printable PDF export. Financial reports (stock valuation and sales) require the manager/admin `reports.financial` permission.
- **Roles and audit**: `ADMIN`, `WAREHOUSE_MANAGER`, `WAREHOUSE_STAFF` and `ACCOUNTANT` with a permission matrix. Staff and accountants can read customers; managers and administrators can edit notes and follow-ups; bcrypt password hashes; hashed session tokens in HTTP-only cookies; audit log for important actions; soft delete/archive policy for master data (movements and ledger are append-only).
- **Settings**: users and roles, SKU rules, company details, integration switches, recent activity. Integrations can be enabled only when real credentials/adapters exist. Website webhook requires both an enabled switch and `WEBSITE_WEBHOOK_SECRET`.

## Tech stack

Next.js 15.5 (App Router) · React 19 · TypeScript 5.7 · Tailwind CSS 3.4 · Prisma 6 + PostgreSQL · Zod · bwip-js · @zxing/browser · JsBarcode · pdf-lib · ExcelJS · Recharts · Lucide · bcryptjs · Vitest.

## Quick start (local development)

Prerequisites: Node.js 20 LTS or newer, PostgreSQL 14+ running locally, npm.

```bash
# 1. Install dependencies
npm install

# 2. Create the database (example with local PostgreSQL; use any client you prefer)
createdb -h 127.0.0.1 -U postgres zivbelle_inventory
createdb -h 127.0.0.1 -U postgres zivbelle_inventory_test   # only needed for npm test

# 3. Configure environment
cp .env.example .env
# edit .env: DATABASE_URL, APP_URL, SEED_ADMIN_* and WEBSITE_WEBHOOK_SECRET

# 4. Apply the database migration
npm run db:deploy

# 5. Seed master data, the initial administrator and (optionally) demo data
npm run db:seed

# 6. Start the app on http://127.0.0.1:3000
npm run dev
```

Sign in with the administrator email/password from `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` in `.env`. Change that password after the first sign-in (user menu → Change password).

Demo seed data (`SEED_DEMO_DATA=true`, the default in `.env.example`) adds 4 demo products with 41 variants, 6 orders in different statuses, 2 returns, suppliers and master data. It also creates a demo manager and staff account; if `SEED_MANAGER_PASSWORD` / `SEED_STAFF_PASSWORD` are not set, random passwords are printed/generated only on first creation and are not stored in plain text anywhere. For production set `SEED_DEMO_DATA=false` before seeding.

### Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection string, e.g. `postgresql://user:pass@host:5432/zivbelle_inventory?schema=public` |
| `APP_URL` | Yes | Public URL. Must start with `https://` in production so the session cookie gets the `Secure` flag. |
| `SEED_ADMIN_NAME`, `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` | Seed only | Initial administrator. The account is upserted by email on every seed; pick a strong password and remove/rotate it after first login. |
| `SEED_DEMO_DATA` | No | `false` in production to skip demo products, orders, returns and demo users. |
| `WEBSITE_WEBHOOK_SECRET` | Webhook only | Shared secret checked against the `x-webhook-secret` header. Use a long random value. |
| `WEBSITE_INTEGRATION_ENABLED` | No | `true` enables the website integration row during seeding (the admin can also toggle it in Settings). |
| `SESSION_TTL_DAYS` | No | Session lifetime in days (default 7, max 30). |
| `MIGRATION_BACKUP_MAX_AGE_HOURS` | No | `db:deploy` stops when migrations are pending and no backup is newer than this many hours (default 24). |
| `TEST_DATABASE_URL` | Tests only | Database used by `npm test`. Its name **must** end with `_test`. Defaults to `DATABASE_URL` with `_test` appended. |

External credentials used by optional features:

| Variable | Feature | Purpose |
| --- | --- | --- |
| `CRON_SECRET` | Cron jobs | Bearer secret checked by `/api/cron/backup` and `/api/cron/flipkart-sync`. Required when Vercel Cron or another scheduler calls those routes. |
| `FLIPKART_APP_ID`, `FLIPKART_APP_SECRET` | Marketplace sync | Flipkart Seller API credentials. CSV import and manual entry work without them. |
| `WEBSITE_WEBHOOK_SECRET` | Marketplace sync | Shared secret for the signed website order webhook. |
| `ONEDRIVE_CLIENT_ID`, `ONEDRIVE_CLIENT_SECRET` | Backups | Microsoft Entra app registration for OneDrive backup upload. A connected account refresh token is stored in the database. |
| `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` | Backups | S3-compatible storage for backup upload. |
| `PRODUCTION_RESTORE_SECRET` | Restore safety | Extra secret required only when restoring into a production database. |

See `.env.example` for a complete template. Never commit `.env`.

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Development server on `127.0.0.1:3000` |
| `npm run build` | `prisma generate` + production build |
| `npm run start` | Start the production server on `127.0.0.1:3000` |
| `npm run typecheck` | TypeScript check without emitting files |
| `npm test` | Runs the Vitest suite against the separate test database (migrates it first) |
| `npm run db:deploy` | Apply committed Prisma migrations. Stops if migrations are pending and no recent backup is found. |
| `npm run files:check` | Report file-asset row counts, encodings and corrupt data |
| `npm run db:migrate` | Create/apply a migration in development |
| `npm run db:seed` | Seed roles, master data, initial admin and optional demo data |
| `npm run db:studio` | Prisma Studio (local inspection) |

## Tests

`npm test` uses a **separate database** whose name must end with `_test`. The test config reads `.env`, resolves `TEST_DATABASE_URL` (or appends `_test` to the database name in `DATABASE_URL`), refuses any database without the `_test` suffix, applies migrations with `prisma migrate deploy`, then truncates application tables between tests. It never touches the development database.

The suite (78 tests) covers the requested scenarios:

- **TEST 1** product creation: generated unique SKUs, Code 128 barcode rows, balances and opening ledger rows; duplicate design/variant/SKU rejection; failed creation leaves no partial product.
- **TEST 2** duplicate orders: marketplace order ID duplication, idempotency keys, missing external IDs, same external ID on another channel.
- **TEST 3** stock in/out: movements written, idempotent retry does not double-post, overselling rejected without changing stock.
- **TEST 4** reservation/oversell/concurrency: reserved stock and availability, all-or-nothing multi-line rollback, two concurrent reservations for the last unit (exactly one wins), cancel releases stock.
- **TEST 5** pick/pack verification: wrong SKU scan rejected, step order enforced, dispatch requires real courier/AWB, dispatch reduces on-hand and reserved, shipment saved.
- **TEST 6** return workflow: receive → inspect → approve; only `RESALABLE` items restored; `DAMAGED` and `REJECTED` never restored; staff cannot approve; partial receipt cannot be inspected.
- **TEST 7** permissions/negative stock: negative stock only for an administrator with `allowNegative` and a reason; stock-count approval only by an administrator; role permission matrix.
- **TEST 8** rollback/atomicity: multi-item reserve rollback, failed product creation rollback, failed movement leaves balance unchanged.
- **Unit tests** also check SKU rules, barcode rendering, label PDF page dimensions (50 × 25 mm and 100 × 150 mm) and permission rules.
- **File and backup tests** check upload, compression, file serving, cleanup, file-asset checks, backup restore and backup validation.
- **Security tests** check login lockout after failed attempts and failure-count reset after a good sign-in.

## Labels and printing

- **Product labels**: 50 × 25 mm, Code 128 of the SKU, product name, colour, size and SKU. The PDF has one label per page with exact page size. From Barcode Generator, "Print labels" opens a print sheet with `@page { size: 50mm 25mm; margin: 0 }`. Use the Helett H30CPro (4-inch, 203 DPI, 152 mm/s direct thermal printer with an inbuilt paper holder) with 50 × 25 mm media and 100% / actual size scaling. Load the roll into the printer's inbuilt paper holder before printing.
- **Courier labels**: 100 × 150 mm (4 × 6 in). Either upload the PDF from the courier portal or print the generated label from saved courier + real AWB. Print at actual size, margins none.
- **Brand mark**: the app uses a typographic “ZB / ZIVBELLE” mark because no official logo/brand files were supplied. Replace it in `src/components/brand.tsx` when official assets are available.

## Project structure

```
prisma/               schema.prisma, migrations, seed.ts
src/app/(app)/        authenticated pages (dashboard, products, variants, barcodes, scanner,
                      inventory, orders, picking, packing, returns, shipping, suppliers,
                      reports, settings)
src/app/api/          REST route handlers (see docs/API.md)
src/app/login/        sign-in page
src/lib/              domain logic: sku, barcode, inventory, products, orders, commerce,
                      reports, documents, auth, permissions, shipping-adapter, imports, ...
src/components/       app shell, UI primitives, camera scanner dialog
tests/                Vitest unit + integration tests and test database helpers
docs/                 API.md, DEPLOYMENT.md, BACKUP.md
scripts/              backup/restore scripts for PostgreSQL
```

Key invariants live in code: `src/lib/inventory.ts` is the only place that changes stock and always writes a movement; order, return and count transitions guard valid states; `requireApiUser` enforces session, role and permission checks on every API route.

## API and deployment docs

- [docs/API.md](docs/API.md) — authentication, error format, endpoint reference, order/return workflows and website webhook.
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — production deployment on a VPS (recommended) or Vercel, PostgreSQL, environment, domain, SSL, initial administrator, upgrades and troubleshooting.
- [docs/BACKUP.md](docs/BACKUP.md) — backup and restore scripts, cron/Task Scheduler examples, retention and restore drills.

## Notes and limitations

- No fake integrations: Shiprocket is listed as not configured and cannot be enabled until a real adapter is implemented in `src/lib/shipping-adapter.ts` and its credentials work. Marketplace orders without API access use Orders → Import CSV/Excel.
- The website webhook returns `503` until both `WEBSITE_WEBHOOK_SECRET` is set and the integration switch is enabled in Settings, and rejects missing/bad secrets with `401`.
- Uploaded courier label PDFs are stored in PostgreSQL (`Shipment.labelPdf`), so backups include them. Maximum upload size is 5 MB.
- Uploaded product images and expense bills are stored in `FileAsset` in PostgreSQL. New rows are gzip-compressed. Old raw rows still open. JSON backups validate rows and file bytes before restore. Run `npm run files:check` to check the stored rows.
- Login has per-IP and per-email rate limits, and an account locks for 15 minutes after 5 failed attempts. The rate limit is kept in memory per server process.
- Before a run of restore drills, read `docs/BACKUP.md` and record each drill in `docs/RESTORE-DRILL-LOG.md`.
- All monetary values are stored as `Decimal(12,2)` and serialized as numbers for client components. PDFs use built-in Helvetica fonts; non-ASCII characters are replaced with `?` to avoid PDF encoding errors.
