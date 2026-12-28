# Backup and Restore Guide

All application data lives in PostgreSQL: products, variants, balances, the inventory movement ledger, orders, returns, stock counts, uploaded courier label PDFs (stored as `bytea` in `Shipment.labelPdf`), product images and expense bills (stored compressed with gzip in `FileAsset`), users, settings and audit logs. Backing up the database therefore backs up everything. There are no local upload folders to copy.

Old `FileAsset` rows may use `encoding = "raw"`. New rows use `encoding = "gzip"`. Run `npm run files:check` to see the counts and find corrupt rows.

Scripts in `scripts/`:

| Script | Platform | Purpose |
| --- | --- | --- |
| `scripts/backup-db.sh` | Linux/macOS/Git Bash | `pg_dump` custom-format backup with timestamped file and optional retention cleanup |
| `scripts/restore-db.sh` | Linux/macOS/Git Bash | Restore a backup file into the database in `DATABASE_URL` |
| `scripts/backup-db.ps1` | Windows PowerShell | Same backup for Windows servers / Task Scheduler |
| `scripts/restore-db.ps1` | Windows PowerShell | Restore on Windows |

Requirements: PostgreSQL client tools (`pg_dump`, `pg_restore`, `psql`) on the machine running the script. If they are not on `PATH`, set `PG_BIN` to the PostgreSQL `bin` folder (Windows example: `C:\Program Files\PostgreSQL\16\bin`). The scripts read `DATABASE_URL` from the environment, or from `.env` next to the project root if not set. Backups are written to `./backups/` by default (ignored by git); override with `BACKUP_DIR`.

## 1. Taking a backup

Linux/macOS (from the project root):

```bash
chmod +x scripts/backup-db.sh scripts/restore-db.sh
./scripts/backup-db.sh
# → backups/zivbelle_inventory_YYYYMMDD_HHMMSS.dump
```

With explicit settings:

```bash
DATABASE_URL="postgresql://zivbelle:pass@127.0.0.1:5432/zivbelle_inventory" \
BACKUP_DIR="/var/backups/zivbelle" BACKUP_RETENTION_DAYS=30 \
./scripts/backup-db.sh
```

Windows PowerShell:

```powershell
$env:PG_BIN = "C:\Program Files\PostgreSQL\18\bin"
$env:DATABASE_URL = "postgresql://zivbelle:pass@127.0.0.1:5432/zivbelle_inventory"
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\backup-db.ps1
```

The custom format (`-Fc`) is compressed, supports selective restore with `pg_restore`, and includes large objects. `BACKUP_RETENTION_DAYS` (default 14) deletes `.dump` files older than that in the backup directory; set it to `0` to keep backups forever.

## 2. Scheduling backups

### Linux (cron)

Run as the service user (`zivbelle`) with a dedicated backup directory:

```bash
sudo mkdir -p /var/backups/zivbelle
sudo chown zivbelle:zivbelle /var/backups/zivbelle
sudo crontab -u zivbelle -e
```

Add (daily at 02:15, log to a file):

```cron
15 2 * * * cd /opt/zivbelle/app && BACKUP_DIR=/var/backups/zivbelle BACKUP_RETENTION_DAYS=30 /opt/zivbelle/app/scripts/backup-db.sh >> /var/backups/zivbelle/backup.log 2>&1
```

`pg_dump` uses `DATABASE_URL` from `.env` when the job environment does not define it. If `.env` is not readable by cron for any reason, pass `DATABASE_URL` explicitly in a root/app crontab or an EnvironmentFile wrapper. Verify the first scheduled run and log file.

### Windows (Task Scheduler)

```powershell
$action = New-ScheduledTaskAction -Execute "powershell.exe" `
  -Argument "-NoProfile -ExecutionPolicy Bypass -File C:\apps\zivbelle\scripts\backup-db.ps1" `
  -WorkingDirectory "C:\apps\zivbelle"
$trigger = New-ScheduledTaskTrigger -Daily -At 2:15AM
Register-ScheduledTask -TaskName "Zivbelle DB Backup" -Action $action -Trigger $trigger -RunLevel Highest
```

Set `PG_BIN`, `DATABASE_URL` and `BACKUP_DIR` as system environment variables (or configure them inside the script call) so the scheduled task can see them. Run the task once manually (**Task Scheduler → Run**) and check the output files.

### Off-site copies

A backup on the same disk does not protect against disk failure, ransomware or accidental deletion. After each backup, copy the newest `.dump` file to a second location, for example:

- another server or NAS on the LAN (`rsync -a /var/backups/zivbelle/ backup@nas:/backups/zivbelle/`),
- encrypted cloud storage (S3-compatible bucket, Backblaze B2, Google Drive) using `rclone`, `aws s3 cp` or similar,
- a monthly encrypted archive kept offline.

Restrict access to backup files: they contain customer names, phone numbers and addresses. Use `chmod 700` on the backup directory and encrypt off-site copies at rest.

## 2b. OneDrive upload (Backup & restore page)

The app can create a JSON backup of the database and bill files and upload it to OneDrive. Use **Users & Settings → Backup & restore** as an administrator.

1. In the Azure portal (`portal.azure.com`), open **Microsoft Entra ID → App registrations → New registration**.
2. Add a **Web** redirect URI that matches `ONEDRIVE_REDIRECT_URI`. The default is `http://localhost:3000/api/onedrive/callback`. Use `http://localhost:3000` (not `127.0.0.1`) if Microsoft rejects the address.
3. Open **Certificates & secrets → New client secret** and copy the secret value.
4. Open **API permissions → Microsoft Graph → Delegated permissions** and add `Files.ReadWrite`, `User.Read` and `offline_access`. Grant admin consent if your tenant requires it.
5. Add these lines to `.env` and restart the server:

   ```env
   ONEDRIVE_CLIENT_ID="your-application-client-id"
   ONEDRIVE_CLIENT_SECRET="your-client-secret-value"
   ONEDRIVE_TENANT_ID="common"
   ONEDRIVE_REDIRECT_URI="http://localhost:3000/api/onedrive/callback"
   ONEDRIVE_FOLDER="Zivbelle Backups"
   ```

6. Open **Users & Settings → Backup & restore** and click **Connect OneDrive**. Sign in with the Microsoft account that owns the OneDrive. The refresh token is stored in the `Setting` table (`onedrive_auth`) and is not shown in the browser.
7. Click **Create backup now**. The backup is saved in `storage/backups` and uploaded to the chosen OneDrive folder. Use **Upload to OneDrive** on an older backup to send it again.

The command-line backup (`npm run db:backup`) also uploads to OneDrive when an account is connected (or when `ONEDRIVE_REFRESH_TOKEN` is set in the environment). Keep the refresh token private: it gives access to the connected OneDrive files. Click **Disconnect** to remove the saved connection.

## 2c. S3-compatible upload (Backup & restore page)

The app can also upload each backup to any S3-compatible object store (AWS S3, Cloudflare R2, Backblaze B2, MinIO). Set these variables in `.env` and restart the server:

```env
S3_ENDPOINT="https://s3.eu-central-1.amazonaws.com"   # or your provider endpoint
S3_BUCKET="zivbelle-backups"
S3_REGION="eu-central-1"
S3_ACCESS_KEY="..."
S3_SECRET_KEY="..."
S3_PREFIX="zivbelle-backups"   # optional folder prefix
```

When these are set, **Create backup now** uploads to S3 after writing the local copy and reports success or failure separately. The backup list shows `Durable` when a copy exists in R2, S3 or OneDrive, and `Local only` when only the local (or ephemeral) copy exists. On Cloudflare Workers, backup files are stored in the R2 bucket under `files/backups/` when R2 is available, so the list, download and restore work across requests. On Vercel the local copy is ephemeral, so configure R2, S3 or Google Drive before relying on backups.

S3 listing and download are used automatically when a local file is missing, so a backup created on one serverless instance can still be listed and downloaded later.

## 3. Restoring a backup

> **Warning**: restoring overwrites current data in the target database. Stop the application first and take a fresh backup of the current state if it may still be needed.

```bash
sudo systemctl stop zivbelle
# Optional safety copy of the current state
./scripts/backup-db.sh

# Restore (target database comes from DATABASE_URL)
DATABASE_URL="postgresql://zivbelle:pass@127.0.0.1:5432/zivbelle_inventory" \
./scripts/restore-db.sh backups/zivbelle_inventory_20261215_021500.dump

sudo systemctl start zivbelle
```

Windows:

```powershell
Stop-Service -Name "Zivbelle" -ErrorAction SilentlyContinue   # if running as a service
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\restore-db.ps1 -BackupFile "backups\zivbelle_inventory_20261215_021500.dump"
```

The restore script uses `pg_restore --clean --if-exists --no-owner --single-transaction` (one transaction, so a failed restore rolls back) and then runs `ANALYZE`. Objects not present in the backup remain; for a completely clean restore, drop and recreate the database first and let the script recreate the objects:

```bash
sudo -u postgres psql -c "DROP DATABASE zivbelle_inventory WITH (FORCE);"
sudo -u postgres psql -c "CREATE DATABASE zivbelle_inventory OWNER zivbelle ENCODING 'UTF8';"
DATABASE_URL="postgresql://zivbelle:pass@127.0.0.1:5432/zivbelle_inventory" ./scripts/restore-db.sh backups/<file>.dump
```

Alternatively, use `pg_restore` directly with `--dbname` and `--clean --if-exists --no-owner --single-transaction`.

After restoring, check:

1. `sudo systemctl status zivbelle` and open the login page.
2. Sign in as an administrator and confirm Dashboard stock values, a recent order and the inventory ledger movements look correct.
3. Open Shipping Labels and confirm uploaded PDFs are still downloadable.
4. Run a simple report and reconcile a few SKU balances against the ledger (`inventory` page opening stock + movements should equal on-hand; the ledger is append-only).

## 4. Restore drill (do this regularly)

At least quarterly, or before any major update. Use this checklist:

- [ ] Choose the newest off-site backup and note its file name and date.
- [ ] Create a scratch database named `zivbelle_inventory_restore_test` (never use the live database).
- [ ] Restore the backup into the scratch database (`scripts/restore-db.sh` with `DATABASE_URL` pointing to the scratch DB, or the JSON restore screen on a copy of the app).
- [ ] Start a temporary app copy against the scratch DB (`PORT=3001 DATABASE_URL=… npm run start` after building).
- [ ] Sign in, then check products, stock balances, one recent order, returns, users and a courier label PDF.
- [ ] Check one product image and one expense bill still open (`npm run files:check` should report 0 corrupt).
- [ ] Drop the scratch database.
- [ ] Record the date, backup file, result and problems in `docs/RESTORE-DRILL-LOG.md`.

A backup that has never been restored is only a hope. Keep the log up to date.

## 5. Migration and pre-upgrade backups

- Always run `scripts/backup-db.sh` (or `npm run db:backup`) before `npm run db:deploy`, before seeding a changed seed file, and before restoring anything.
- `npm run db:deploy` stops when migrations are pending and no backup newer than 24 hours is found in `backups/` or `storage/backups/`. Set `MIGRATION_BACKUP_MAX_AGE_HOURS` to change the age limit. Set `ALLOW_MIGRATION_WITHOUT_BACKUP=1` only when you are sure the database can be changed without a backup.
- The JSON restore screen checks the backup layout, required tables, user rows and file-asset bytes before it deletes any data. A bad file fails with a clear error.
- JSON backups now include QR codes and QR scan records. A JSON backup made before this change does not have the QR tables, so it fails validation on restore. Take a fresh backup before you restore.
- Prisma migrations are forward-only. If a deployment fails, restore the pre-upgrade dump and redeploy the previous code version.
- Keep at least one backup from before the upgrade until the new version has run correctly for a week.

## 6. What backups do and do not cover

Covered: every database table, including uploaded courier PDFs and the compressed product images and expense bills in `FileAsset`, QR codes and QR scan records, sessions, audit logs and settings. JSON backups keep the `FileAsset` rows with their `encoding` field, so old raw rows and new gzip rows both restore.

Older JSON backups do not have the QR tables (`qrCode` and `qrCodeScan`). The restore screen rejects them because they fail validation with an error that says a required table is missing. Take a fresh backup before you restore, and do not rely on an old backup.

Not covered: `.env` secrets and configuration, the codebase (keep these in a password manager and git), TLS certificates (Certbot can reissue; keep a backup of `/etc/letsencrypt` and Nginx config if desired), and printer driver settings on warehouse PCs. Store a copy of `.env` in a secure password manager.
