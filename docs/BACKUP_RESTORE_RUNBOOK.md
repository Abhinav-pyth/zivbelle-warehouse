# Backup and Restore Runbook

## Overview

Backups are JSON files created by `createBackup()`. Each backup contains every database model, receipt files, a SHA-256 checksum, and a manifest with record counts.

## Storage

- On Cloudflare Workers, backups are stored in the R2 bucket under `files/backups/` when the R2 binding is available. They stay available across requests for listing, download and restore.
- On Vercel, backups are written to `/tmp` (ephemeral) unless R2 is configured. Upload to Google Drive, S3 or R2 for persistence.
- Local backups are stored in `storage/backups`. When R2 is configured, a copy is also stored in R2.

## Restore Safeguards

Restoration requires all of the following:

1. Administrator authorization (role `ADMIN` with `users.manage`).
2. Explicit confirmation: `confirm: true` and `confirmText: "RESTORE"`.
3. A recent verified pre-restore backup (created automatically unless `preRestoreBackupName` is supplied).
4. Backup integrity verification (schema validation + checksum).
5. In production, a separate authorization: set `PRODUCTION_RESTORE_AUTHORIZED=true` and `PRODUCTION_RESTORE_SECRET`, and pass `productionAuthorization` matching the secret.

## Restore Preview

Call `POST /api/backups/restore/preview` with `{ content }` to see the backup date, application version, record counts, and integrity status without changing data.

## Recovery Procedure

1. Download or locate the backup file.
2. Verify integrity: `verifyBackupChecksum(raw)` must return true.
3. Preview the backup to confirm date, version, and counts.
4. Call restore with all required safeguards.
5. Confirm the pre-restore backup name returned in the response for rollback.

## Rollback Procedure

If a restore causes problems:

1. Locate the pre-restore backup name from the restore response or audit log (`BACKUP_RESTORED` / `BACKUP_RESTORE_STARTED`).
2. Download it via `GET /api/backups/{name}`.
3. Run restore again with that backup's content and all safeguards.
4. Verify application data and run health checks.

## Retention

Use `pruneBackups(keepCount)` to remove old backups beyond the retention count.

## Audit Trail

Every restore attempt is audited: `BACKUP_RESTORE_STARTED`, `BACKUP_RESTORED`, and `BACKUP_RESTORE_FAILED`, including the user, backup date, checksum, row counts, and pre-restore backup name.
