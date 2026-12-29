# ZIVBELLE CRM — Live QA Defect Fix Report (29 December 2026)

Scope: fix defects from the 29 December 2026 live QA audit without rebuilding the app
and without touching production data. All write tests ran on the local staging test
database (`prisma/dev_test.db`). Production D1, R2 and production stock were not changed.

## P0 — Production data protection

### 1. v1.1.0 release history statement

`src/lib/changelog.ts` (v1.1.0, 24 December 2026) contained this line:
"Reset all production stock balances and movements for a fresh start; verified zero balances."

Finding: this reset was a manual production action, not a feature of the release. The
release note is now corrected in the app to say so and to point to this report.

### 2. Are historical inventory transactions still available?

Partial evidence found on this machine:

- `backups/prod-stock-backup-1798129214430.json` was taken at 2026-12-24T16:20:14.429Z,
  before the reset was written up. It contains 112 `InventoryBalance` rows, 1
  `InventoryMovement` row (type `ADJUSTMENT`, onHandDelta +1 for variant
  `cmxrn3cwg003frh2gm1uk37x3`) and 0 `StockCount` rows. One balance was non-zero (onHand 1).
- Older app backups in `storage/backups/` (17 and 20 December 2026) contain 0 movements and
  0 balances. The 21 December PostgreSQL dumps exist (`backups/ziv_prod_pre_migrate_20261221_181931.dump`)
  but were not restored or opened here.
- The pre-reset movement history before the reset is therefore not proven to be
  recoverable from the backups on this computer. It may exist only in the earlier
  PostgreSQL dumps or external backups. This must be confirmed before anyone treats the
  reset as lossless.

No restore, reset or write was done to production.

### 3. Stock balance vs ledger reconciliation

Added `src/lib/stock-integrity.ts` (`reconcileStockLedger`). It compares every
`InventoryBalance.onHand/reserved` with the sum of `InventoryMovement.onHandDelta/reservedDelta`
and flags negative or invalid balances. It is read-only. It runs on the System Health page
and is covered by a test (balanced case and mismatch case). Production was not queried, so
the production result must be read from System Health after deploy.

### 4. Backup configuration and 5. backup status reporting

Added `getBackupStatus()` in `src/lib/backup.ts`. It reports the latest backup file,
its age, whether a durable copy (R2/S3/Google Drive) exists, counts, store status and
clear warnings. The System Health page now shows this card. The existing daily workflow
`.github/workflows/daily-backup.yml` calls `/api/cron/backup` with `CRON_SECRET`.
Backups without R2/S3/Google Drive stay local (or `/tmp` on Workers/Vercel) and are
reported as "Local only" / warning.

### 6. No automatic reset

No reset code was added. Existing migration safety checks stay in place.

### 7. Explicit authorization and verified backup before destructive operations

Backup restore already required `confirm: true`, `confirmText: "RESTORE"`, a verified
pre-restore backup and, in production, `PRODUCTION_RESTORE_AUTHORIZED=true` plus
`PRODUCTION_RESTORE_SECRET`. This release closes a gap: a pre-restore backup name sent by
the caller is now always read and checksum-verified before any delete. Restore is the only
code path that drops the new ledger triggers, and it adds them again in the same
transaction/batch.

## P1 — Order form validation

`src/lib/validation.ts` now has Indian mobile (exactly 10 digits after removing `+91`,
`91`, leading `0`, spaces and dashes; first digit 6–9), 6-digit PIN code, email and GSTIN
rules. Server-side enforcement is in `src/app/api/orders/route.ts`,
`src/app/api/webhooks/orders/route.ts` and `src/lib/orders.ts`:

- customer name required (min 2 characters);
- mobile required and valid (marketplace imports from Flipkart can explicitly allow a
  missing phone because Flipkart sometimes hides it);
- email format when provided;
- shipping address, city and state required; PIN code exactly 6 digits;
- active SKU only; positive whole-number quantity; finite non-negative price;
- discount cannot exceed the eligible subtotal (admin override can discount shipping too,
  but the total cannot be negative).

`src/app/(app)/orders/orders-client.tsx` shows field-level errors from local checks and
from server error details, blocks double submit, and shows Subtotal, Shipping, Discount
and Total with the same 2-decimal rounding as the server.

## P1 — Product variant creation

`src/app/(app)/variants/variants-client.tsx` no longer selects the first product, colour
or size. Every dropdown starts with an explicit placeholder ("Select a product/colour/
size"). Product, colour and size are required. Price fields start empty for new variants
and fill from the chosen product. The form shows field-level errors, blocks double submit
and checks SKU/GTIN/price rules on the client.

Server (`src/lib/products.ts`, `createVariant`): requires an existing active product,
valid colour and size, checks duplicate product + colour + size, SKU/barcode uniqueness and
GTIN uniqueness with clear 409 messages, and validates compliance. Existing SKUs are never
regenerated by these checks.

## P1 — Supplier validation

Supplier create/update routes now use an Indian mobile rule (optional field, 10 digits when
given), email format and GSTIN format. The supplier form shows field-level errors for
name, phone, email, GSTIN, lead time and safety stock, and blocks double submit. Existing
supplier rows are not rewritten.

## P1 — Important Contacts validation

`src/lib/contacts.ts`: primary phone is required and must be a valid phone; alternate
phone is checked when given; email is checked when given; phones are normalised to digits
before saving (country/trunk prefix removed). The contact form shows field-level errors
and blocks double submit.

## P1 — Inventory integrity

- All stock quantity changes go through `moveLockedBalance` / `applyMovement` in
  `src/lib/inventory.ts`, which writes a movement in the same transaction.
- New migration `d1/migrations/0006_inventory_integrity.sql` (and Prisma migration
  `20261229200000_inventory_integrity`) adds SQLite triggers that abort any UPDATE or
  DELETE on `InventoryMovement`. The verified restore path and the test cleanup drop and
  re-add these triggers in the same transaction.
- Stock-in, stock-out and adjustment routes already use idempotency keys; a duplicate key
  returns an error and does not deduct twice (tested).
- Negative stock is blocked unless an administrator sends `allowNegative` with a reason
  (tested: manager is rejected).
- SKU, barcode value, GTIN and `(product, colour, size)` uniqueness are enforced by
  database unique constraints and tested at database level.

## P2 — Order financial validation

Server computes each line total rounded to 2 decimals, subtotal, shipping, discount and
total. Discount is capped at the eligible subtotal by default; an admin with
`discountOverride: true` can go up to subtotal + shipping, and a negative total is always
rejected. The order form shows the same numbers and the same rounding.

## P2 — Product compliance validation

Added `src/lib/product-compliance.ts`. Configurable by environment:
`PRODUCT_HSN_PATTERN` (default 4–8 digits), `PRODUCT_GST_RATES` (default 0,5,12,18,28),
`PRODUCT_ENFORCE_MRP` (default on), `PRODUCT_VALIDATE_GTIN` (default on, EAN-13 check
digit), `PRODUCT_VALIDATE_GSTIN`, `PRODUCT_VALIDATE_MOBILE`. Product create/update and
variant create/update check only the fields in that request; existing product data is not
silently changed.

## P2 — Barcode printing

`src/lib/barcode.ts` now supports 50 × 25 mm landscape (default) and 25 × 50 mm portrait
product labels, 203 and 300 DPI, vector PDF (no raster images) and SVG, with unchanged
Code 128 compatibility. The PDF route, single barcode route, barcode page preview and
print dialog accept an orientation selector. `ProductLabel`, print CSS and print HTML use
physical mm sizes for the chosen orientation.

## P2 — Purchase Orders UX

The empty Purchase Orders page now has a helpful message, a "Create draft purchase order"
button and a link to the Smart Reorder Planner.

## QA results (staging test database only)

Automated test file: `tests/qa-live-defects.test.ts` (20 tests). Result: all pass.

Covered:
- valid, empty and invalid order/customer fields; boundary PIN code, mobile, discount
  equal to subtotal and above it; duplicate order checks in `orders-flow.test.ts`;
- valid/invalid contact phone, alternate phone, email; normalisation;
- invalid variant product/colour/size; duplicate product + colour + size; duplicate SKU;
  duplicate GTIN; database unique constraint checks; existing SKU unchanged;
- ledger update/delete blocked; duplicate idempotency key does not deduct twice;
  negative stock blocked; manager cannot force negative; reversal keeps original row;
  reconciliation detects a mismatch;
- HSN, GST slab, GTIN check digit, MRP/selling rules; bad product rejected, existing
  product count unchanged;
- landscape and portrait PDF page sizes at 203 and 300 DPI, no raster image;
- backup status shape and warnings.

Existing focused tests re-run: `qa-live-defects`, `orders-flow`, `contacts`, `unit`,
`barcode-label`, `purchase-edit-cancel`, `restore-safety`, `backup` — pass.
Typecheck passes.

Not verified in this pass:
- Real-browser desktop/mobile UI checks (order form, Add Variant, supplier, contact,
  barcode orientation preview, Purchase Orders empty state) were not run in a browser.
  They are on the manual QA checklist below.
- Production stock reconciliation result and production backup status were not read, to
  avoid touching production.

## Manual QA checklist before calling this production-ready

1. Apply `0006_inventory_integrity.sql` to production D1 after a verified backup.
2. Open System Health: confirm Backup status and Stock ledger reconciliation.
3. Confirm with the business whether pre-reset movement history must be restored from the
   PostgreSQL dumps or external backups. Do not reset production stock again.
4. Test at 390 px and 1280 px: New order (empty, invalid mobile/PIN, discount too high,
   valid), Add variant (placeholders, duplicate combo, duplicate SKU, double click),
   Supplier form (bad mobile/GSTIN/email), Contact form, Barcode page orientation
   selector and both PDFs, Printer preview, Purchase Orders empty state.
5. Confirm no regression on existing products, variants, SKUs, barcodes and balances
   (use System Health reconciliation and compare with a fresh backup).
