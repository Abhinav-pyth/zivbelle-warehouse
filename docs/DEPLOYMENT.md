# Deployment Guide

This guide covers production deployment for the Zivbelle Inventory Manager. Three options are described:

- **Option A — VPS with PostgreSQL (recommended)**: full control, simple backups, lowest latency for warehouse printers and scanners, predictable monthly cost. Works with any Ubuntu 22.04/24.04 VPS or an on-premise Linux server.
- **Option B — Vercel + managed PostgreSQL**: quickest path if you prefer managed hosting. Good for the office/remote dashboard, but warehouse devices need a stable internet connection and printers are local to the browser anyway.
- **Option C — Cloudflare Workers (free plan)**: runs the app on Cloudflare Workers through OpenNext. See the end of section 3.

The app is a standard Next.js 15 server app with a PostgreSQL database. Uploaded courier label PDFs are stored in the database, so there is no local uploads directory to back up separately.

---

## 1. Production checklist

Before going live:

- [ ] `APP_URL` is the final `https://…` URL.
- [ ] `DATABASE_URL` uses a dedicated PostgreSQL user with a strong password and connects over localhost/private network or with TLS (`?sslmode=require` for managed databases).
- [ ] `WEBSITE_WEBHOOK_SECRET` is a long random value (for example `openssl rand -hex 32`), shared only with the website.
- [ ] `SEED_ADMIN_PASSWORD` is strong and changed after first login. Remove it from the environment after seeding, or ensure `.env` is readable only by the service user.
- [ ] `SEED_DEMO_DATA=false` in production.
- [ ] Database migrations applied (`npm run db:deploy`, not `migrate dev`).
- [ ] Backups scheduled and a restore has been tested (see `docs/BACKUP.md`).
- [ ] HTTPS certificate installed; HTTP redirects to HTTPS.
- [ ] Firewall allows only SSH, HTTP and HTTPS; PostgreSQL port 5432 is not open to the internet.
- [ ] Each warehouse workstation uses Chrome/Edge with camera permission allowed for `https://…` (camera scanning requires HTTPS or localhost).
- [ ] Initial users created and demo users removed/disabled. Change every seeded password.

---

## 2. Option A — VPS (Ubuntu + Nginx + systemd)

Assumes Ubuntu 22.04/24.04 LTS and a domain such as `inventory.zivbelle.com` pointing to the VPS IP.

### 2.1 Install Node.js 20 LTS and PostgreSQL

```bash
sudo apt update && sudo apt upgrade -y
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs git nginx postgresql postgresql-contrib certbot python3-certbot-nginx ufw
node -v   # should be v20.x or newer
```

Harden PostgreSQL: by default it listens on localhost only. Create a database and a dedicated user:

```bash
sudo -u postgres psql <<'SQL'
CREATE USER zivbelle WITH PASSWORD 'REPLACE_WITH_A_LONG_RANDOM_PASSWORD';
CREATE DATABASE zivbelle_inventory OWNER zivbelle ENCODING 'UTF8';
GRANT ALL PRIVILEGES ON DATABASE zivbelle_inventory TO zivbelle;
SQL
```

If the app user needs to create the schema on first deploy, connect as the owner (`zivbelle`) — Prisma migrate needs ownership of the database objects. If using the `postgres` superuser for migrations, use a separate runtime user with DML privileges only. The simple reliable setup for a single-tenant warehouse app is to use the `zivbelle` owner user for both migrations and runtime.

### 2.2 Create the service user and deploy the code

```bash
sudo adduser --system --group --home /opt/zivbelle --shell /usr/sbin/nologin zivbelle
sudo mkdir -p /opt/zivbelle/app /opt/zivbelle/backups
sudo chown -R zivbelle:zivbelle /opt/zivbelle
# Clone or copy the repository into /opt/zivbelle/app as zivbelle
sudo -u zivbelle git clone <YOUR_REPO_URL> /opt/zivbelle/app
cd /opt/zivbelle/app
sudo -u zivbelle npm ci
```

Create `/opt/zivbelle/app/.env` (owned by `zivbelle`, mode `600`):

```dotenv
DATABASE_URL="postgresql://zivbelle:REPLACE_WITH_A_LONG_RANDOM_PASSWORD@127.0.0.1:5432/zivbelle_inventory?schema=public"
APP_URL="https://inventory.zivbelle.com"
SEED_ADMIN_NAME="Zivbelle Admin"
SEED_ADMIN_EMAIL="admin@zivbelle.com"
SEED_ADMIN_PASSWORD="REPLACE_WITH_A_STRONG_TEMPORARY_PASSWORD"
SEED_DEMO_DATA="false"
WEBSITE_WEBHOOK_SECRET="REPLACE_WITH_openssl_rand_hex_32"
WEBSITE_INTEGRATION_ENABLED="false"
SESSION_TTL_DAYS="7"
```

`npm run db:deploy` uses `scripts/safe-migrate.ts`. When migrations are pending, it checks `backups/` and `storage/backups/` for a backup newer than 24 hours. Take a backup first. Set `ALLOW_MIGRATION_WITHOUT_BACKUP=1` only when you are sure.

Apply schema, seed the first administrator and build:

```bash
sudo -u zivbelle bash -c 'cd /opt/zivbelle/app && set -a && . ./.env && set +a && npm run db:deploy && npm run db:seed && npm run build'
```

`npm run db:seed` with `SEED_DEMO_DATA=false` creates roles, permissions, master data (categories, colours, sizes, warehouse, channels, settings, integration rows) and the administrator from `SEED_ADMIN_*`. It is safe to re-run: master rows are upserted and the admin account is updated by email, but the admin password is **not** reset on later runs.

After confirming you can sign in, edit `.env` to remove `SEED_ADMIN_PASSWORD` or replace it with a placeholder, and `chmod 600 .env`.

### 2.3 Run the app with systemd

Create `/etc/systemd/system/zivbelle.service`:

```ini
[Unit]
Description=Zivbelle Inventory Manager
After=network.target postgresql.service
Wants=postgresql.service

[Service]
Type=simple
User=zivbelle
Group=zivbelle
WorkingDirectory=/opt/zivbelle/app
EnvironmentFile=/opt/zivbelle/app/.env
Environment=NODE_ENV=production
Environment=PORT=3000
Environment=HOSTNAME=127.0.0.1
ExecStart=/usr/bin/npm run start
Restart=always
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ProtectHome=true

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now zivbelle
sudo systemctl status zivbelle --no-pager
curl -I http://127.0.0.1:3000/login   # expect 200
```

The `start` script binds to `127.0.0.1` only; Nginx terminates TLS and proxies to it.

### 2.4 Nginx reverse proxy, domain and SSL

Create `/etc/nginx/sites-available/zivbelle`:

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name inventory.zivbelle.com;

    client_max_body_size 12m;   # courier PDFs are limited to 5 MB in the app; imports can be larger

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_read_timeout 60s;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/zivbelle /etc/nginx/sites-enabled/zivbelle
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
```

DNS: create an `A` record for `inventory.zivbelle.com` pointing to the VPS IPv4 (and `AAAA` if you use IPv6). Wait for propagation (`dig +short inventory.zivbelle.com`).

Obtain a free Let's Encrypt certificate and enable renewal:

```bash
sudo certbot --nginx -d inventory.zivbelle.com --redirect --agree-tos -m admin@zivbelle.com --no-eff-email
sudo certbot renew --dry-run
```

Certbot rewrites the Nginx config to listen on 443 and redirect 80 → 443, and installs a systemd timer for renewal. Confirm `https://inventory.zivbelle.com/login` loads with a padlock. Because `APP_URL` starts with `https://`, the session cookie is set with `Secure`, `HttpOnly`, `SameSite=Lax`.

If you use a firewall:

```bash
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw enable
sudo ufw status
```

### 2.5 Updating the application

```bash
cd /opt/zivbelle/app
sudo -u zivbelle git pull --ff-only
sudo -u zivbelle npm ci
sudo -u zivbelle bash -c 'set -a && . ./.env && set +a && npm run db:deploy && npm run build'
sudo systemctl restart zivbelle
sudo systemctl status zivbelle --no-pager
```

Take a backup before deploying (`docs/BACKUP.md`). Run `npm run db:seed` after an update only if a release notes that new master data or permissions are needed; migrations are applied by `db:deploy`.

### 2.6 Logs and troubleshooting

```bash
sudo journalctl -u zivbelle -f          # app logs (structured JSON logs from src/lib/logger.ts)
sudo tail -f /var/log/nginx/error.log   # proxy/TLS errors
sudo -u postgres psql -d zivbelle_inventory -c '\dt'   # verify tables
```

- **502 Bad Gateway**: app not running or wrong port; check `systemctl status zivbelle` and `curl 127.0.0.1:3000`.
- **Cookie not set / login loops**: `APP_URL` must match the https URL, and Nginx must send `X-Forwarded-Proto` (the config above does). Check that the server clock is correct.
- **413 Request Entity Too Large**: raise `client_max_body_size` in Nginx or use a smaller import file (courier PDFs above 5 MB are rejected by the app).
- **Camera scanner does not open**: browsers require a secure context; use HTTPS. Allow camera permission for the site.
- **CSRF errors**: access the app through the same hostname users type (with/without `www`, or direct IP) because origin and host must match.

---

## 3. Option B — Vercel + managed PostgreSQL

Vercel is suitable if you want zero server administration. Managed PostgreSQL options include Neon, Supabase, Amazon RDS/Aurora, Railway or your existing cloud database. Pick the region closest to Indore (for example Mumbai `ap-south-1`).

1. Create a PostgreSQL database on your chosen provider. Copy its connection string. For serverless use a pooled connection URL for the app if the provider offers one (Neon pooler / Supabase transaction pooler), and a direct URL for migrations.
2. Push the repository to GitHub/GitLab and import it in Vercel. Framework preset: Next.js. Build command: `prisma generate && next build` (already in `package.json`). Install command: `npm ci`.
3. In **Project → Settings → Environment Variables** add for Production:
   - `DATABASE_URL` (pooled URL if available; include `?sslmode=require` when the provider requires it)
   - `DIRECT_URL` if the migration step needs a non-pooled connection (optional; use whichever URL Prisma migrate accepts for your provider)
   - `APP_URL = https://<your-project>.vercel.app` or your custom domain URL
   - `WEBSITE_WEBHOOK_SECRET`, `WEBSITE_INTEGRATION_ENABLED=false`, `SESSION_TTL_DAYS=7`
   - Seed-only variables `SEED_ADMIN_NAME`, `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_DEMO_DATA=false` (used only when you run the seed command; remove `SEED_ADMIN_PASSWORD` after seeding)
4. Apply migrations **before** the first deployment (or as a release step). Locally with production `DATABASE_URL` in the environment, or from a CI job / Vercel build step:
   ```bash
   DATABASE_URL="postgresql://…" npm run db:deploy
   DATABASE_URL="postgresql://…" SEED_DEMO_DATA=false SEED_ADMIN_EMAIL="admin@zivbelle.com" SEED_ADMIN_PASSWORD="…" npm run db:seed
   ```
   Do not put `prisma migrate deploy` inside the normal build command unless your database credentials are available at build time and you accept migrations running on every deploy; a separate release step is safer.
5. Deploy. Vercel provides HTTPS automatically.
6. **Domain**: Project → Settings → Domains → add `inventory.zivbelle.com`. At your DNS provider, add the `CNAME` record Vercel shows (for `www`, or an `A`/`ALIAS` for the apex as instructed by Vercel). Update `APP_URL` to `https://inventory.zivbelle.com` and redeploy so cookies are `Secure` and origin checks match.
7. **Notes for Vercel**:
   - Serverless functions have request body limits (about 4.5 MB on many plans). The app allows courier PDF uploads up to 5 MB; if your plan rejects a 5 MB upload, upload a smaller PDF or deploy on a VPS. Product and order imports should be kept small (a few MB).
   - No background jobs or local disk are used, so serverless is compatible. The in-memory rate limiter is per-instance; it is a basic protection only.
   - Use a pooled database connection or a serverless-friendly provider driver configuration to avoid connection exhaustion.
   - Backups are handled by your managed database provider's automated backups, plus periodic logical backups with `scripts/backup-db.sh` if desired.

### Safe release step (Vercel)

Run this before each deploy that includes schema changes. Use the production `DATABASE_URL`:

1. Back up the database.
   - On Neon: confirm a recent automated snapshot exists, or take a manual snapshot in the Neon console.
   - Also run a local logical backup if you have `pg_dump`:
     `pg_dump "$DATABASE_URL" --format=custom --file=backups/prod-pre-release.dump`
2. Apply migrations:
   `DATABASE_URL="<prod>" npm run db:deploy`
   - This uses `scripts/safe-migrate.ts`. It checks for a recent backup file first. If you used Neon snapshots instead of a local file, set `ALLOW_MIGRATION_WITHOUT_BACKUP=1` only after you confirm the snapshot exists.
3. Seed only if the release notes say new master data or permissions are needed:
   `DATABASE_URL="<prod>" SEED_DEMO_DATA=false SEED_ADMIN_EMAIL="..." SEED_ADMIN_PASSWORD="..." npm run db:seed`
4. Deploy the code (push to `main`, or `vercel --prod`).
5. Verify:
   - `curl https://<your-project>.vercel.app/api/health` returns `database: ok`.
   - Sign in with a real account.
   - Check the Vercel function logs for Prisma errors.

Order and safety notes:

- Apply additive migrations before the code deploy. This avoids downtime. The migrations here only add tables and columns, so old code keeps working.
- Never put `prisma migrate deploy` in the Vercel build command. Build-time credentials are risky, and a failed migration would block the whole deploy.
- For destructive changes (drop column or table), reverse the order: deploy code that no longer uses it, then migrate.
- On Vercel, app backups are written to `/tmp` and are not persistent. Rely on Neon snapshots or Google Drive uploads for real backups.

### Automated release with GitHub Actions

The repository includes `.github/workflows/release-migrations.yml`. It runs on pushes to `main` that change `prisma/schema.prisma` or `prisma/migrations/**`, and on manual dispatch. It backs up the database with `pg_dump`, then runs `npm run db:deploy`, then checks `/api/health`.

Setup:

1. In GitHub, open the repository → **Settings → Environments → New environment**, name it `production`.
2. Add required reviewers to the `production` environment. This is the manual approval gate: the migration job waits for approval before it runs.
3. Add a secret named `DATABASE_URL` to the `production` environment (or to the repository), using the production connection string.
4. Make sure the Vercel `APP_URL` and the health check URL in the workflow match your deployment.

The workflow only runs when schema or migrations change, so ordinary code pushes do not trigger a migration run.

---

### Option C — Cloudflare Workers (free plan)

The app runs on Cloudflare Workers through `@opennextjs/cloudflare`. This uses the Workers Free plan only. Do not upgrade the plan or add paid features.

1. Install the packages: `npm ci`.
2. Sign in to Cloudflare: `npx wrangler login`. This opens the Cloudflare dashboard in your browser. Use a free account.
3. Set the Worker secrets. Run each command and paste the value when asked. Never commit these values.
   ```bash
   npx wrangler secret put DATABASE_URL
   npx wrangler secret put CRON_SECRET
   npx wrangler secret put WEBSITE_WEBHOOK_SECRET
   ```
   Use the production connection string for `DATABASE_URL` (add `?sslmode=require` when your database provider needs it).
4. Generate the Prisma client, then deploy:
   ```bash
   npx prisma generate
   npm run cf:deploy
   ```
   The first deploy prints the Worker URL, for example `https://ziv-crm.<your-subdomain>.workers.dev`.
5. Set `APP_URL` to that real URL, then deploy again so cookies and origin checks match:
   ```bash
   npx wrangler secret put APP_URL
   npm run cf:deploy
   ```
6. Check the health endpoint:
   ```bash
   curl https://ziv-crm.<your-subdomain>.workers.dev/api/health
   ```
   A ready deployment returns `database: ok` and `schema: ok`. If the database check fails, confirm `DATABASE_URL` is a direct connection string that accepts connections from Cloudflare.

### R2 file storage (optional, free tier)

Company documents, new product images, expense receipts and courier PDFs can be stored in Cloudflare R2 instead of the database. R2 free tier: 10 GB-month storage, 1 million Class A operations per month, 10 million Class B operations per month, free egress. Stay inside these limits to avoid charges.

1. Create a bucket:
   ```bash
   npx wrangler r2 bucket create zivbelle-files
   ```
2. In the Cloudflare dashboard, create an R2 API token with Object Read & Write on that bucket. Copy the Account ID, Access Key ID and Secret Access Key.
3. Set the Worker secrets:
   ```bash
   npx wrangler secret put R2_ACCOUNT_ID
   npx wrangler secret put R2_BUCKET          # zivbelle-files
   npx wrangler secret put R2_ACCESS_KEY_ID
   npx wrangler secret put R2_SECRET_ACCESS_KEY
   ```
   Set `R2_PREFIX` too if you want a folder prefix (default `files`).
4. Apply the database migration that adds the R2 columns:
   ```bash
   DATABASE_URL="<prod>" npm run db:deploy
   ```
5. Deploy the code: `npm run cf:deploy`.
6. Move existing database-stored files (dry run first):
   ```bash
   DATABASE_URL="<prod>" R2_ACCOUNT_ID=... R2_BUCKET=... R2_ACCESS_KEY_ID=... R2_SECRET_ACCESS_KEY=... npx tsx scripts/migrate-files-to-r2.ts
   DATABASE_URL="<prod>" R2_ACCOUNT_ID=... R2_BUCKET=... R2_ACCESS_KEY_ID=... R2_SECRET_ACCESS_KEY=... npx tsx scripts/migrate-files-to-r2.ts --apply
   DATABASE_URL="<prod>" R2_ACCOUNT_ID=... R2_BUCKET=... R2_ACCESS_KEY_ID=... R2_SECRET_ACCESS_KEY=... npx tsx scripts/migrate-company-documents-to-r2.ts
   DATABASE_URL="<prod>" R2_ACCOUNT_ID=... R2_BUCKET=... R2_ACCESS_KEY_ID=... R2_SECRET_ACCESS_KEY=... npx tsx scripts/migrate-company-documents-to-r2.ts --apply
   ```
   Files already in R2 are skipped. The database rows keep their metadata; only the bytes move. On Cloudflare D1, apply the D1 migrations first (`npx wrangler d1 migrations apply zivbelle-crm --remote`) and run the company document move with the protected endpoint: `curl -X POST -H "Authorization: Bearer $CRON_SECRET" "https://<worker-url>/api/cron/migrate-company-documents?apply=1"` (without `apply=1` it is a dry run).

Notes:

- Local secrets belong in `.dev.vars` (already in `.gitignore`) for `npm run cf:preview`. Never put secrets in `wrangler.jsonc`.
- `npm run cf:preview` runs the Worker locally on `http://127.0.0.1:8787`.
- The Workers Free plan allows 10 ms of CPU time per request and 100,000 requests per day. Sign-in (password hashing) and heavy pages can exceed the CPU limit. Check the logs with `npx wrangler tail`.
- Backups written on Workers are stored in `/tmp` and are not persistent. Use database provider backups or Google Drive.

---

## 4. Initial administrator and user setup

1. Ensure `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` are set in `.env` and run `npm run db:seed` (or the one-off command in the Vercel section). The seed prints `Admin ready: <email>`.
2. Sign in at `/login` with that email and password.
3. Open the user menu (top right) → **Change password** and set a strong private password. All other sessions are signed out.
4. Go to **Users & Settings → Users** and create real accounts:
   - Warehouse Manager: products, inventory, orders, dispatch, returns approval, reports.
   - Warehouse Staff: receiving, scanning, picking, packing, counts, return receipt.
   Use the temporary password field and ask each person to change it after first login.
5. Review **Users & Settings → SKU rules & company** and set the GSTIN, registered address, phone and email used on reports and courier labels. Adjust category/colour codes if required before creating products.
6. Review **Users & Settings → Integrations**. Enable the website webhook only after `WEBSITE_WEBHOOK_SECRET` is set in the server environment and the website team is ready to send orders. Shiprocket stays disabled until an adapter is implemented in `src/lib/shipping-adapter.ts`.
7. If demo data was seeded in a test environment, delete or deactivate demo users and archive demo products/orders before real use. In production always start with `SEED_DEMO_DATA=false`.

---

## 5. Printer setup (warehouse desktop)

- Install the thermal printer driver for the Helett H30CPro (4-inch, 203 DPI, 152 mm/s direct thermal printer with an inbuilt paper holder) and create the media size **50 × 25 mm** for product labels and **100 × 150 mm (4 × 6 in)** for courier labels. The printer connects over USB or Bluetooth; use the USB cable for the warehouse desktop for the most stable print jobs.
- In the browser print dialog choose that printer, the matching paper size, **Scale 100% / Actual size** and **Margins: None**. Disable browser headers/footers. Open the printer's inbuilt paper holder, load the roll with the print side up, close the holder, and let the printer auto-feed/calibrate before the first job. Print one label first and measure it with a ruler.
- Product labels: Barcode Generator → select variants → **Print labels**. The print sheet uses `@page { size: 50mm 25mm; margin: 0 }`.
- Courier labels: Shipping Labels → **Print PDF** (uploaded courier PDF) or **100×150 label** (generated from saved real courier/AWB). PDFs open in a new tab; print from the PDF viewer with actual size.
- Test with one label first and measure it with a ruler; adjust the printer driver's media calibration if bars are clipped. Code 128 requires sharp, high-contrast print; clean the print head if barcodes fail to scan.

---

## 6. Security notes

- Keep `.env` out of version control (`.gitignore` already excludes it); file mode `600`, owner = service user.
- Database: listen on localhost or private network only; use TLS for remote connections; restrict the `zivbelle` user to the app database.
- Rotate `WEBSITE_WEBHOOK_SECRET` and the database password if they are ever exposed; update the website configuration when rotating the webhook secret.
- Sessions expire after `SESSION_TTL_DAYS` (max 30); deactivating a user or changing their password revokes their sessions. Session tokens are stored hashed.
- Login has per-IP and per-email rate limits. After 5 failed attempts, the account locks for 15 minutes. A good sign-in clears the failure count.
- Application audit logs are available in Users & Settings → Recent activity and Reports → User activity (administrators / permitted users).
