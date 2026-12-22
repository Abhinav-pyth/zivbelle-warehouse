# Restore Drill Log

Record one line for each restore drill. Use the checklist in `docs/BACKUP.md` section 4.

Rules:
- Never restore into the live database for a drill.
- Use a scratch database named `zivbelle_inventory_restore_test`.
- Drop the scratch database after the drill.
- Keep the backup file in a safe place until the next drill.

| Date | Backup file | Who ran it | Result | Problems found | Fixed on |
| --- | --- | --- | --- | --- | --- |
| 2026-12-21 | backups/zivbelle_inventory_20261221_164326.dump | Freebuff agent | Passed | JSON backup missed Invoice, InvoiceItem, InvoicePayment and CustomerFollowUp tables | 2026-12-21 |
| 2026-12-22 | backup-2026-12-22T08-08-10-085Z.json | Freebuff agent | Passed | Development database lacked the scan_idempotency migration, so the backup step failed until the migration was applied | 2026-12-22 |

## First drill steps

1. Make a fresh backup: `./scripts/backup-db.sh` or **Users & Settings → Backup & restore → Create backup now**.
2. Create the scratch database: `createdb -h 127.0.0.1 -U postgres zivbelle_inventory_restore_test`.
3. Restore into it with `DATABASE_URL` pointing at `zivbelle_inventory_restore_test`.
4. Run the app against the scratch database on port 3001.
5. Check products, stock balances, one order, one return, a courier label PDF, one product image and one expense bill.
6. Run `npm run files:check` against the scratch database and confirm 0 corrupt rows.
7. Drop the scratch database and fill the table above.
