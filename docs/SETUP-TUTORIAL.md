# Setup tutorial – easy mode for new users

## 1. Prerequisites
- Install [Node.js] (version 20 or newer).
- Install [Git].
- Have a PostgreSQL database running (local or remote).

## 2. Get the code
Open a terminal and run:
```
git clone https://github.com/your‑org/freebuff.git
cd freebuff
```

## 3. Install packages
```
npm ci
```

## 4. Create the environment file
Copy the example file and edit it:
```
cp .env.example .env
```
Edit `.env` with your own values:
- `DATABASE_URL` – connection string for your PostgreSQL database.
- `APP_URL` – the URL users will visit (e.g. `http://127.0.0.1:3000`).
- `SEED_ADMIN_EMAIL` – email for the first administrator.
- `SEED_ADMIN_PASSWORD` – password for that administrator.
- `WEBSITE_WEBHOOK_SECRET` – a long random text (required for order webhooks).

## 5. Set up the database
Run the Prisma migration and seed the first admin:
```
set -a && . ./.env && set +a && npm run db:deploy && npm run db:seed
```
The command creates tables, roles, permissions and the administrator account.

## 6. Start the development server
```
npm run dev
```
The app runs at the URL shown in the terminal (usually `http://127.0.0.1:3000`).

## 7. Sign in for the first time
Open a browser and go to the URL from step 6.
- Click **Login**.
- Use the email and password you set in `.env`.
- After login, change the password using the **Change password** link in the user menu.

## 8. (Optional) Configure Google Drive backup
- Go to **Users & Settings → Backup & restore**.
- Click **Connect Google Drive** and sign in with a Microsoft account.
- Optionally tick **BACKUP_AUTO_UPLOAD** so future backups upload automatically.

## 9. Basics you can do now
- Open **Products** to add your first item.
- Open **Orders** to create a sales order.
- Open **Reports → GST summary** to view tax numbers.

## 10. Need help?
- Open the **Help** icon (question mark) on any page.
- Contact your system administrator.
