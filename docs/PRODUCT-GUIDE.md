# Product Guide

## What is this app?

Zivbelle Inventory Manager helps ZIVBELLE LIFESTYLE PRIVATE LIMITED track products, orders, returns, and stock. It runs in a browser at `http://127.0.0.1:3000` (or your own domain).

## Who can use it?

Three roles exist:

- **Administrator** – full access, can manage users, settings, integrations, edit SKUs, approve stock counts.
- **Warehouse Manager** – can write products, variants, stock in/out, adjustments, purchases, orders, returns; cannot manage users or settings.
- **Warehouse Staff** – can read products, inventory, orders, returns, shipping, reports; can do stock in/out, pick/pack, create stock counts, receive returns, upload shipping PDFs, generate barcodes.

Sign in with the administrator account created during setup:
- Email: `admin@zivbelle.local`
- Password: `ChangeMe@12345` (change it after first login).

## Main menus

The top navigation has these groups:

**Overview**
- Dashboard – key numbers and charts.

**Inventory**
- Products – list and create products with variants.
- Manufacturers – list and create manufacturers.
- Product Variants – SKU, colour, size, opening stock.
- Barcode Generator – print 50 × 25 mm product labels.
- Barcode Scanner – scan a code to look up a variant.

**Sales**
- Orders – create, view, pick, pack, dispatch, cancel orders.
- Purchase / Stock In – receive stock from a supplier.
- Returns – create, receive, inspect, restock or mark damaged/rejected.

**Finance**
- Reports – run inventory, orders, returns, barcodes, profit-and-loss, GST summary, expense reports.
- Accounts – view chart of accounts, bank transactions.
- Suppliers – list and create suppliers.

**System**
- Audit Log – who changed what and when; export CSV.
- Users & Settings – manage users, app configuration, company details, OneDrive backup.

## Search (Ctrl+K)

- Press **Ctrl+K** or click the Search button in the top right.
- Type at least 2 characters. Results appear grouped by category (products, SKUs, orders, contacts, documents).
- Use the date filter on the dashboard to narrow the inventory range.

## Date filters (dashboard and reports)

- The dashboard has **From** and **To** date pickers.
- Click **Apply** to refresh the numbers.
- Buttons: **Today**, **7 days**, **30 days**.

## GST summary report

- Go to **Reports → GST summary**.
- Select **From** and **To** dates (must be at least 2 characters).
- Click **Run report**.
- The report shows month-by-month output GST, input GST, and net payable.
- Use **Export → CSV** or **Export → Excel** to download.
- Financial reports need Warehouse Manager or Administrator role.

## Audit log and CSV export

- Go to **Audit Log** in the menu.
- Use **From** and **To** date filters to narrow the list.
- Type in the **Search by action, entity, record ID or user** box to filter.
- Click **Export CSV** to download a CSV file with all visible rows.
- The CSV has columns: Time, User, Email, Action, Entity, Entity ID, Details.

## Archive action (audit logs)

- Only Administrators can archive old audit logs.
- In the **Users & Settings → App configuration** page, or via the API, set **olderThanDays** (30 to 3650).
- Click **Archive**. The app deletes audit entries older than the specified days and records the action in the audit log.

## GST invoices

- In the menu, open **GST Invoices** (under Finance).
- Upload GST invoice files (PDF, image, Word, Excel, CSV or text) up to the configured size limit.
- Files are stored in the database and included in every backup, so you can download and share them with your CA later.
- Click **Export CSV** to download a CSV list of the invoices (title, file name, size, upload date, uploader).
- Administrators and Warehouse Managers can click **Create share link** to make a read-only link. Anyone with the link can view and download the invoices without signing in. Click **Copy** to copy the link, or **Revoke** to disable it.
- All signed-in users can view and download; Administrators and Warehouse Managers can upload, edit and delete.

## Appearance and motion

- Open **Users & Settings → Appearance** (Administrators only).
- Pick a color theme: Classic, Ocean, Forest, Sunset, Rose, Violet or Midnight (dark).
- The app saves your choice in this browser only. Other devices keep their own choice.
- Click **Press to preview** to see a small card animation.
- If your device asks for less motion, the app turns animations off.

## Invoices

- In the menu, open **Invoices** (under Finance). Administrators, Warehouse Managers and Accountants can use this page.
- Click **New invoice**. Pick an existing customer or type a new name. Add line items with quantity, price and GST %. The page calculates subtotal, GST and total for you.
- Click **Save as draft** to keep the invoice editable. A draft has no effect on money reports.
- Open a draft and click **Mark sent** when you give it to the customer. Sent invoices can no longer be edited.
- Click **Record payment** on a sent invoice to add a full or part payment (date, method, UTR or cheque number). The page shows Paid and Balance due. You cannot record more than the balance.
- Each invoice shows one state: **Draft**, **Unpaid**, **Part paid**, **Paid**, **Overdue** (due date passed and money still due) or **Cancelled**.
- The cards at the top show **Outstanding**, **Overdue**, **Paid this month** and **Drafts**.
- Click **PDF** on an invoice to open a printable tax invoice.
- Click **Export CSV** to download the invoice list with subtotal, GST, total, paid and balance for your CA or bank reconciliation. The export follows the current search and state filter.
- A sent invoice with no payments can be cancelled. Delete a wrong payment from the invoice to correct the balance. Only drafts can be deleted.

## Company documents

- In the menu, open **Company Documents**.
- All signed-in users can **view** and **download** documents.
- **Administrators** and **Warehouse Managers** can **upload**, **edit**, and **delete**.
- Allowed file types: PDF, JPG, PNG, WebP, DOC, DOCX, XLS, XLSX, CSV, TXT.
- Maximum size is set in App configuration (default 10 MB, range 1–50 MB).
- Documents are included in database backups.

## OneDrive backup (administrator)

- In **Users & Settings → Backup & restore**, click **Connect OneDrive**.
- Sign in with a Microsoft account. The refresh token is stored securely.
- Click **Create backup now** to upload a JSON backup to your OneDrive folder.
- Set **BACKUP_AUTO_UPLOAD** in the environment to tick the box automatically on future backups.
- To disconnect, click **Disconnect**.

## Reports

- Go to **Reports** in the menu.
- Select a report type (for example, **GST summary**, **Sales report**, **Low stock / reorder**).
- Set **From** and **To** dates if the report needs them.
- Click **Run report**.
- Use the **Export** buttons to download CSV, Excel (.xlsx), or PDF.
- Financial reports need the proper role.

## Printer labels (H30CPro)

- Product labels: 50 × 25 mm. Use the **Barcode Generator** page, select variants, click **Print labels**.
- Courier labels: 100 × 150 mm. Use **Shipping Labels**, select an order, click **Print PDF**.
- In the printer dialog: choose the Helett H30CPro printer, set **Scale 100% / Actual size**, **Margins: None**.
- Print one label first and measure with a ruler. Adjust if bars are clipped.

## Need help?

- Open the **Help** icon (question mark) on any page.
- Contact your system administrator.
- Backup the database before making major changes (see `docs/BACKUP.md`).
