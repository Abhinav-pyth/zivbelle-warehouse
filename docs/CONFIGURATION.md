# App Configuration Guide

The application can be configured from `.env`, a JSON property file, or the Settings page. No code change is needed to change the company name, branding, menu, or common options.

## Order of precedence

Values are merged in this order (later wins):

1. Built-in defaults
2. `.env` values (property file style)
3. `config/app.config.json` (optional JSON property file)
4. Database row `Setting.key = "app_config"` saved from **Users & Settings → App configuration**

To start from the file: copy `config/app.config.example.json` to `config/app.config.json`, edit it, and restart or reload the page. If you saved values in Settings, click **Reset to file/defaults** to remove the database copy so the file is used again.

Set `APP_CONFIG_FILE` to read a JSON file from another path.

## `.env` options

| Variable | What it sets |
| --- | --- |
| `APP_NAME` | Browser tab title and login page name |
| `BRAND_WORD` | Logo word in the sidebar and login page |
| `BRAND_INITIALS` | 1 to 3 letters in the logo box |
| `BRAND_TAGLINE` | Small line under the logo word |
| `FOOTER_NOTE` | Note at the bottom of the sidebar. Empty = registered company name |
| `LOGIN_TITLE`, `LOGIN_SUBTITLE` | Text on the login page left panel |
| `ANNOUNCEMENT` | Notice banner on the dashboard |
| `DEFAULT_LANDING_PAGE` | Page opened after sign in (for example `/orders`) |
| `SHOW_SCAN_BUTTON` | `true` or `false` for the top bar Scan Barcode button |
| `BACKUP_AUTO_UPLOAD` | `true` or `false` for the default Google Drive upload tick box |
| `DOCUMENTS_MAX_MB` | Maximum size of one company document, 1 to 50 MB (default 10) |

Company legal details (`COMPANY_NAME`, `COMPANY_ADDRESS`, `COMPANY_GSTIN`, `COMPANY_PHONE`, `COMPANY_EMAIL`) are defaults for the company details form. Values saved in Settings override them.

## JSON property file

See `config/app.config.example.json`. Common fields:

- `appName`, `brandWord`, `brandInitials`, `brandTagline`, `footerNote`, `loginTitle`, `loginSubtitle`, `announcement`
- `menu`: per menu key, optional `label`, `hidden` and `order` (lower number shows first)
- `groupLabels`: names of the menu groups (`overview`, `inventory`, `sales`, `finance`, `system`)
- `options`: `landingPath`, `showScanButton`, `backupAutoUpload`, `documentsMaxMb`

Menu keys: `dashboard`, `contacts`, `documents`, `products`, `manufacturers`, `variants`, `barcodes`, `scanner`, `inventory`, `stock-in`, `orders`, `picking`, `returns`, `shipping`, `suppliers`, `accounts`, `reports`, `printer`, `audit`, `settings`.

The dashboard can never be hidden. Role permissions still apply to every menu item. The start page cannot be a hidden menu item.

## Settings page

**Users & Settings → App configuration** (administrator only) edits all of the above and company details in one form. The menu table has a Show tick box, custom label and order number for each item.

## Company documents

**Company Documents** in the menu stores files in Cloudflare R2 when it is set up (the `FILES` binding on Workers, or the `R2_*` environment variables elsewhere). Without R2, the bytes stay in the database (`CompanyDocument.data`). The metadata (`title`, `category`, `fileName`, `mimeType`, `sizeBytes`, upload time and uploader) always stays in the `CompanyDocument` table. The size limit is set in App configuration. Documents are included in JSON backups and the audit log records uploads, edits and deletes. Administrators and warehouse managers can upload, edit and delete. All signed-in users can view and download, and the public GST share link reads the same R2 files.
