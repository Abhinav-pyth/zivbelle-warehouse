# PostgreSQL to Cloudflare D1 (SQLite) Migration Audit

Date: 2026-12-27

## 1. Project Summary

- Application: Zivbelle Inventory Manager (Next.js 15, Prisma 6.19.3).
- Current database: PostgreSQL (Neon), accessed via `@prisma/adapter-pg` and `pg`.
- Current hosting: Cloudflare Workers (OpenNext) with direct Neon connection.
- Uploaded files: Cloudflare R2 (already migrated).

## 2. Database Size and Shape

- Models: 54.
- Enums: 13 (RoleCode, BarcodeFormat, MovementType, OrderStatus, PaymentStatus, StockCountStatus, ReturnStatus, ReturnCondition, and others).
- Migrations: 42.
- Test files: 40.

## 3. PostgreSQL-Specific Schema Features

- `@db.Decimal(12, 2)` on 34 fields and `@db.Decimal(5, 2)` on 3 fields (37 money/quantity fields).
- `Json` on 3 fields: AuditLog.details, IntegrationConfig.config, Setting.value.
- `Bytes` on 4 fields: Shipment.labelPdf (legacy), FileAsset.data (nullable, x2).
- `Boolean` on 21 fields (Prisma maps automatically on SQLite).
- `DateTime` on many fields (Prisma maps to TEXT on SQLite).
- `cuid()` / `uuid` style string IDs (TEXT, fine on SQLite).
- No raw `SERIAL`/`IDENTITY` (IDs are cuid strings), so no sequence migration needed.

## 4. PostgreSQL-Specific Runtime Code

Raw SQL occurrences: 46 across 18 files. Postgres-specific features used:

- `SELECT ... FOR UPDATE` (13 occurrences): row locking in transactions. SQLite/D1 does not support row-level locking. These must be redesigned (single-writer per entity or optimistic concurrency).
- `pg_advisory_xact_lock` / `pg_try_advisory_lock` (numbering.ts, purchases.ts, safe-migrate.ts): advisory locks for serial number generation. SQLite has no advisory locks. Must be replaced with a unique constraint or a transactional counter table.
- `ILIKE` (15 occurrences): case-insensitive search. SQLite has no ILIKE. Replace with `LOWER(column) LIKE LOWER(?)` or `LIKE` with COLLATE NOCASE.
- `TRUNCATE TABLE ... RESTART IDENTITY CASCADE` (backup.ts): replace with `DELETE FROM`.
- `pg_tables` / information_schema queries (backup.ts, health.ts): replace with `sqlite_master` queries.
- `RETURNING` (2 occurrences): supported in SQLite 3.35+; D1 supports it, but verify.

Dependencies to remove: `@prisma/adapter-pg`, `pg`, `@types/pg`.

## 5. Transaction Usage

The application relies heavily on interactive transactions (`prisma.$transaction(async (tx) => {...})`) for inventory movements, order dispatch, invoice posting, stock counts, and purchases. D1 does not support manual `BEGIN`/`COMMIT`/`ROLLBACK` through the binding, and Prisma's interactive transactions on D1 are limited or unsupported. This is the largest risk in the migration and needs a redesign using D1 `batch()` or serialized writes.

## 6. Data Type Mapping Plan

| PostgreSQL | D1 / SQLite | Prisma change |
|---|---|---|
| Decimal(12,2) / Decimal(5,2) | TEXT (store decimal string) or INTEGER minor units | Decide once; recommend INTEGER minor units for money to avoid float. Requires updating all money arithmetic. |
| Json | TEXT (Prisma Json maps automatically on SQLite) | None if using Prisma Json type. |
| Bytes | BLOB (Prisma Bytes maps automatically) | None. |
| Boolean | INTEGER 0/1 (Prisma maps automatically) | None. |
| DateTime | TEXT ISO 8601 (Prisma maps automatically) | None. |
| String IDs | TEXT | None. |

## 7. D1 Configuration Plan

- Add a `DB` binding of type `d1_databases` in `wrangler.jsonc`.
- Create separate D1 databases for local/staging/production.
- Use `@prisma/adapter-d1` and pass `env.DB`.
- Generate types with `wrangler types`.
- Store migrations under `prisma/migrations` (SQLite SQL) or `migrations/`.

## 8. Major Risks

1. Interactive transactions on D1 are limited. Inventory and order flows depend on them.
2. Row locking (`FOR UPDATE`) is not available. Concurrency control must be redesigned.
3. Advisory locks for serial number generation must be replaced.
4. Money precision: using REAL loses precision; must use TEXT or minor-unit integers, touching ~37 fields and all arithmetic.
5. D1 free plan: 100,000 writes/day, 5 GB total storage, 5 million reads/day. The inventory movement ledger and audit log may exceed writes.
6. D1 has a 500 MB per-database limit on the free plan (5 GB total across databases).

## 9. Estimated Effort

This is a large, high-risk migration, not a driver swap. It touches the schema, the data layer, 46 raw SQL queries, transactional business logic, money handling, and 40 tests. Realistic estimate: several weeks of careful work with regression testing.

## 10. Recommendation

Given the free-plan write limits and the heavy transactional workload, consider staying on Neon Postgres and adding Cloudflare Hyperdrive (free) for connection acceleration. Hyperdrive needs no schema or code changes.

If you still want D1, confirm and I will proceed phase by phase: first the schema conversion, then the database layer, then each business module, then data migration and tests.
