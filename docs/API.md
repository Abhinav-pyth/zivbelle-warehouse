# API Reference

All API routes live under `/api` in the Next.js App Router. All JSON responses are `application/json` unless noted (PDF, CSV, XLSX, PNG and SVG downloads set their own content types).

## Authentication and conventions

- **Browser sessions**: sign in with `POST /api/auth/login`. The server sets the HTTP-only cookie `ziv_session` (hashed session token stored in the `Session` table; `Secure` when `APP_URL` starts with `https://`; `SameSite=Lax`). Browser `fetch` calls use this cookie automatically. Send JSON bodies with `Content-Type: application/json`.
- **CSRF**: state-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) that include an `Origin` header are rejected with `403 CSRF` when the origin host differs from the request host. Non-browser/server-to-server calls without `Origin` are allowed (they still need a valid session, except login and the webhook).
- **Authorisation**: every route except `POST /api/auth/login` and `POST /api/webhooks/orders` requires a valid session and the route's permission. `ADMIN`-only routes additionally check the role.
- **Rate limiting**: login attempts are rate limited per IP (in-memory). The webhook is limited to 120 requests per minute per IP.
- **Error format**:
  ```json
  { "error": "Human readable message", "code": "MACHINE_CODE", "details": {} }
  ```
  `details` is optional. Validation failures return `422` with `code: "VALIDATION_ERROR"` and an issues list. Unexpected errors return `500 { "code": "INTERNAL" }`. Common codes: `UNAUTHORISED` (401), `FORBIDDEN` (403), `*_NOT_FOUND` (404), `INSUFFICIENT_STOCK` (409), `DUPLICATE_SKU` / `DUPLICATE_ORDER` / `DUPLICATE_DESIGN` (409), `WRONG_SKU` (400), `INVALID_ORDER_STATUS` / `INVALID_RETURN_STATUS` / `INVALID_COUNT_STATUS` (409).
- **Idempotency**: stock-in, stock-out, adjustment and order creation accept an `idempotencyKey`. A repeated key returns `409 DUPLICATE_REQUEST` for stock endpoints (the stock is not posted twice) or `409 DUPLICATE_ORDER` for orders. The webhook uses `x-idempotency-key` and returns the existing order with `duplicate: true` (HTTP 200).
- **Pagination**: list endpoints that support it accept `page` and `pageSize` (bounded, default 20–50). Responses include `{ items, total, page, pageSize }` where applicable.

### Roles

| Role code | Label | Summary |
| --- | --- | --- |
| `ADMIN` | Administrator | Every permission. Only role that can manage users/settings/integrations, edit SKUs, make manual adjustments with negative-stock exception, and approve stock counts. |
| `WAREHOUSE_MANAGER` | Warehouse Manager | Products/variants write, stock in/out, adjustments, purchases, orders write/dispatch/cancel, returns create/inspect/restock, suppliers write, financial reports. No user/settings/integration access, no product deletion, no SKU editing, no negative-stock exception, cannot approve stock counts. |
| `WAREHOUSE_STAFF` | Warehouse Staff | Read products/inventory/orders/returns/shipping/suppliers/reports; stock in/out; pick/pack; create/submit stock counts; receive returns; upload shipping PDFs; generate barcodes. No write/delete on products, no adjustments, no dispatch/cancel, no return approval, no financial reports, no settings. |

The authoritative matrix is `ROLE_PERMISSIONS` in `src/lib/permissions.ts`. Unknown `permission:` values in the table below refer to this matrix.

## Authentication

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| POST | `/api/auth/login` | public | Body `{ email, password }`. Sets `ziv_session` cookie. Rate limited. |
| POST | `/api/auth/logout` | session | Deletes the session and clears the cookie. |
| GET | `/api/auth/me` | session | Current user, role, permissions. |
| POST | `/api/auth/change-password` | session | Body `{ currentPassword, newPassword }`. Signs out other sessions. |

## Master data and metadata

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/api/meta` | session | Categories, colours, sizes, channels, locations, suppliers, permissions for forms. |
| GET | `/api/products` | `products.read` | Query: `search`, `page`, `pageSize`, filters. |
| POST | `/api/products` | `products.write` | Create product with variants. Body includes name, designCode, categoryId, prices, hsnCode, gstRate, `variants[{ colourId, sizeId, sku?, openingStock?, ... }]`. |
| GET | `/api/products/[id]` | `products.read` | Product with variants, balances, barcodes. |
| PUT | `/api/products/[id]` | `products.write` | Update product fields. |
| DELETE | `/api/products/[id]` | `products.delete` | Soft delete (archive). |
| GET | `/api/products/import/template` | `products.read` | Download Excel template. |
| POST | `/api/products/import` | `products.write` | Multipart `file` (XLSX/CSV). Validates all rows, creates products/variants and opening stock ledger rows. |
| GET | `/api/variants` | `products.read` | Variant list/search with balances. |
| POST | `/api/variants` | `variants.write` | Add variant to a product. Body `{ productId, colourId, sizeId, sku?, openingStock?, ... }`. |
| GET / PUT / DELETE | `/api/variants/[id]` | `products.read` / `variants.write` / `products.delete` | Get, update (SKU edit is ADMIN-only, blocked after labels printed), soft delete. |
| GET | `/api/variants/by-sku/[sku]` | `products.read` | Lookup a variant by SKU, barcode value or GTIN. |
| POST | `/api/variants/sku-preview` | `products.read` | Preview auto-generated SKU for product + colour + size. |
| GET / POST | `/api/suppliers` | `suppliers.read` / `suppliers.write` | List/search; create supplier. |
| GET / PUT / DELETE | `/api/suppliers/[id]` | `suppliers.read` / `suppliers.write` | Get; update; archive (soft). |

## Barcodes

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| POST | `/api/barcodes/generate` | `barcodes.generate` | Body `{ variantId or sku, format?, quantity? }`. Creates/reuses the barcode record for the variant and returns the barcode plus printable URLs. |
| POST | `/api/barcodes/bulk-generate` | `barcodes.generate` | Body `{ items[{ variantId? | sku?, quantity? }], format? }`. Generates/reuses barcode records for selected variants; returns items with print URLs. |
| GET | `/api/barcodes/[sku]` | `barcodes.generate` | Query `symbology` (or `format`): `CODE128` (default), `EAN13`, `QRCODE`; `output=png|svg|pdf` (default `png`). PDF is a 50 × 25 mm product label for CODE128 only. `download=1` forces attachment. `meta=1` returns JSON metadata and URLs instead of an image. |
| POST | `/api/barcodes/pdf` | `barcodes.generate` | Body `{ items[{ variantId or sku, quantity (copies) }] }`. Returns a multi-page 50 × 25 mm PDF, one label per page, and increments print counts. |

## Inventory

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/api/inventory` | `inventory.read` | Stock list: search, filters, pagination; each row has onHand, reserved, available, damaged, reorder level, location. |
| GET | `/api/inventory/movements` | `inventory.read` | Ledger query: `variantId`, `type`, `from`, `to`, `search`, pagination. |
| POST | `/api/inventory/stock-in` | `inventory.receive` | Body `{ sku or variantId, quantity, supplierId?, purchaseReference?, date?, notes?, idempotencyKey? }`. Writes `STOCK_IN` movement. |
| POST | `/api/inventory/stock-out` | `inventory.stockout` | Body `{ sku or variantId, quantity, reason, reference?, idempotencyKey? }`. Rejects if on-hand would go negative. |
| POST | `/api/inventory/adjustment` | `inventory.adjust` + **ADMIN** | Body `{ sku or variantId, quantityDelta (non-zero), reason, notes?, allowNegative?, idempotencyKey? }`. Negative results allowed only when `allowNegative: true` and role is ADMIN; reason always required. |
| POST | `/api/inventory/location-transfer` | `inventory.adjust` | Body `{ variantId? or sku?, toLocationId? (nullable), quantity?, reason, notes?, idempotencyKey? }`. Moves a variant's stock to another location in the same warehouse and writes one immutable `TRANSFER` movement (`onHandDelta: 0`); `quantity` defaults to on-hand. `toLocationId` null clears the location. Rejects same location, invalid/inactive/cross-warehouse destination, quantity outside 0..on-hand. Returns `201 { message, movement, variant }`; a repeated `idempotencyKey` returns `409 DUPLICATE_REQUEST`. |
| GET / POST | `/api/inventory/stock-count` | `inventory.read` / `inventory.count` | List counts; create draft count with snapshot of all active variants. |
| GET / PATCH / DELETE | `/api/inventory/stock-count/[id]` | `inventory.read` / `inventory.count` | Get count with items; update counted quantities (only while DRAFT/SUBMITTED as allowed by server); delete a DRAFT count. Submitted and approved counts cannot be deleted. |
| POST | `/api/inventory/stock-count/[id]/scan` | `inventory.count` | Body `{ sku, quantity? }`. Increments counted quantity for the scanned SKU. |
| POST | `/api/inventory/stock-count/[id]/submit` | `inventory.count` | Submits when every SKU has a counted value; `COUNT_INCOMPLETE` otherwise. |
| POST | `/api/inventory/stock-count/[id]/approve` | `inventory.count.approve` + **ADMIN** | Posts `STOCK_COUNT_ADJUSTMENT` movements for differences, marks APPROVED. |
| GET / POST | `/api/purchases` | `inventory.read` / `inventory.receive` | Purchase receipts list and create (multi-line receipt with supplier/invoice reference). |

## Orders

Order status flow: `NEW → CONFIRMED → PICKING → PICKED → PACKING → PACKED → SHIPPED → DELIVERED`; `CANCELLED` from NEW or CONFIRMED. Reserve/CONFIRMED and dispatch/SHIPPED create movements.

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/api/orders` | `orders.read` | Query: search, status, channel, payment, date range, pagination. |
| POST | `/api/orders` | `orders.write` | Body `{ channelCode or channelId, externalOrderId?, orderDate?, paymentStatus?, paymentMethod?, customer{...}, items[{ sku or variantId, quantity, unitPrice? }], shippingCharges?, discount?, notes?, idempotencyKey? }`. |
| GET | `/api/orders/[id]` | `orders.read` | Order detail with items, customer, channel, shipments, returns, audit info. |
| POST | `/api/orders/[id]/reserve` | `orders.pick` | NEW → CONFIRMED. Reserves all items atomically (`RESERVATION` movements) or fails without changes. |
| POST | `/api/orders/[id]/pick` | `orders.pick` | Body `{ sku, quantity? }`. Validates scanned SKU belongs to the order; wrong SKU → `400 WRONG_SKU`. CONFIRMED/PICKING → PICKING or PICKED. |
| POST | `/api/orders/[id]/pack` | `orders.pack` | Body `{ sku, quantity? }`. PICKED/PACKING → PACKING or PACKED. |
| POST | `/api/orders/[id]/dispatch` | `orders.dispatch` | Body `{ courier, awbNumber, trackingStatus? }`. Requires PACKED, real courier and AWB. Posts `SALE` movements (on-hand and reserved reduced), creates shipment, marks SHIPPED. |
| POST | `/api/orders/[id]/cancel` | `orders.cancel` | Body `{ reason? }`. NEW/CONFIRMED → CANCELLED; releases reservations (`RELEASE` movements). |
| POST | `/api/orders/[id]/deliver` | `orders.dispatch` | SHIPPED → DELIVERED; updates shipment tracking status. |
| GET | `/api/orders/[id]/packing-slip` | `orders.read` | A4 packing slip PDF. |
| GET | `/api/orders/import/template` | `orders.read` | Excel order-import template. |
| POST | `/api/orders/import` | `orders.write` | Multipart `file` (XLSX/CSV); validates SKUs, creates orders, reports per-row errors. |

## Returns

Return status flow: `REQUESTED → RECEIVED → INSPECTED → RESTOCKED / DAMAGED / REJECTED`. Stock is restored only in `restock` (`processReturn`) for `RESALABLE` items.

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/api/returns` | `returns.read` | Query: search, status, pagination. |
| POST | `/api/returns` | `returns.create` | Body `{ orderId, reason, reasonCode?, reasonNote?, items[{ orderItemId, quantity }] }`. Send `reason` (free text) or `reasonCode` (one of the fixed return reasons, see `src/lib/returns.ts`); the server builds `reason` from the code and note when a code is sent. Returns without a code are shown as not classified. Only SHIPPED/DELIVERED orders; quantity cannot exceed sold quantity less active returns. |
| GET | `/api/returns/[id]` | `returns.read` | Return detail with items, order/customer, inspection info. |
| POST | `/api/returns/[id]/receive` | `returns.receive` | Body `{ sku, quantity? }`. Records receipt; wrong SKU → `WRONG_SKU`. Return stays `REQUESTED` until every item is fully received, then becomes `RECEIVED`. |
| POST | `/api/returns/[id]/inspect` | `returns.inspect` | Body `{ inspectionNotes?, items[{ itemId, condition: RESALABLE|DAMAGED|REJECTED, inspectedQty? }] }`. Every item must be received and inspected; status becomes `INSPECTED`. |
| POST | `/api/returns/[id]/restock` | `returns.restock` | Manager/admin. Posts `RETURN` movements only for `RESALABLE` received quantities; `DAMAGED`/`REJECTED` never restore stock. Final status: `RESTOCKED` if anything restocked, else `DAMAGED` if any damaged, else `REJECTED`. |

## Shipping

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET / POST | `/api/shipments` | `shipping.read` / `shipping.upload` | List shipments; create or update shipment details for an order: `{ orderId, courier, awbNumber }`. Changing courier/AWB clears any uploaded PDF. Never generates an AWB. |
| POST | `/api/shipments/[id]/label` | `shipping.upload` | `multipart/form-data` with field `file` (PDF, ≤ 5 MB). Stores the courier label PDF in the database. |
| GET | `/api/shipments/[id]/label` | `shipping.read` | Returns the uploaded PDF inline; `?download=1` forces download. `404` if none is uploaded. |
| GET | `/api/shipments/[id]/generated-label` | `shipping.read` | Generated 100 × 150 mm courier label PDF using the saved real AWB/courier and order details. `?download=1` forces download. |

## Dashboard, reports and admin

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| GET | `/api/dashboard` | session | Query `from`, `to` (see `parseDateRange`: `7d`, `30d`, `month`, or `YYYY-MM-DD`). KPIs: sales value, orders, units, stock value (financial users only), low stock, recent orders, charts. |
| GET | `/api/reports` | `reports.read` (+ `reports.financial` for financial reports) | Query `type` (see below), `from`, `to`, `search`, `format=json|csv|xlsx|pdf`. JSON returns `{ type, title, description, financial, columns, rows, from, to, generatedAt, search }`. Exports set `Content-Disposition` with the filename. |
| GET | `/api/audit-logs` | `audit.read` + **ADMIN** | Query filters (user, action, entity, date range), pagination. |
| GET | `/api/integrations` | `integrations.manage` + **ADMIN** | Integration rows with `canEnable`, `statusNote` and whether a shipping adapter is installed. |
| PUT | `/api/integrations/[id]` | `integrations.manage` + **ADMIN** | Body `{ isEnabled }`. Website requires `WEBSITE_WEBHOOK_SECRET`; Shiprocket requires an installed adapter with credentials; CSV marketplace integrations can toggle freely. |
| POST | `/api/integrations/flipkart/sync` | `orders.write` | Pulls Flipkart orders (pre-dispatch states) into this system. Optional body `{ days }` (1 to 30). Requires `FLIPKART_APP_ID` and `FLIPKART_APP_SECRET` in the server .env and the Flipkart integration enabled. Returns `{ fetched, created, existing, failed, createdOrders, errors, fromDate, lastSyncAt }`. Duplicate orders are skipped by Flipkart order ID. |
| GET / PUT | `/api/settings` | `settings.manage` + **ADMIN** | Read/update `skuRules` and `companyInfo` (also returns categories/colours for the editor). |
| GET / POST | `/api/users` | `users.manage` + **ADMIN** | List users; create user `{ name, email, password, roleCode, isActive? }`. |
| PUT / DELETE | `/api/users/[id]` | `users.manage` + **ADMIN** | Update user (name, email, roleCode, isActive, optional new password; deactivating or changing password revokes sessions). DELETE deactivates the user. Guards prevent removing your own admin access. |

### Report types

| Group | `type` values |
| --- | --- |
| Inventory | `inventory-current`, `stock-valuation` (financial), `sku-stock`, `colour-stock`, `size-stock`, `low-stock`, `stock-movements`, `stock-in`, `stock-out` |
| Orders | `sales` (financial), `channel-orders` |
| Returns | `returns`, `damaged-goods` |
| Barcodes | `barcode-history` |
| Administration | `user-activity` |

Date-based reports use `from`/`to` (see `parseDateRange`); live stock reports ignore dates. The authoritative list with titles and descriptions is `REPORT_TYPES` in `src/lib/reports.ts` and is shown in the Reports UI. Financial report types return `403 FORBIDDEN` without `reports.financial`.

## Scanner helper

| Method | Path | Permission | Notes |
| --- | --- | --- | --- |
| POST | `/api/scanner/lookup` | `products.read` | Body `{ code }`. Resolves SKU, barcode value, GTIN or barcode record to a variant with live balance and display fields. |

## Website order webhook

`POST /api/webhooks/orders` — public endpoint authenticated by a shared secret. It is disabled (`503 INTEGRATION_DISABLED`) unless **both** conditions are true:

1. `WEBSITE_WEBHOOK_SECRET` is set in the server environment, and
2. The “Zivbelle Website Order Webhook” integration row is enabled in Users & Settings.

Required headers:

| Header | Purpose |
| --- | --- |
| `x-webhook-secret` | Must equal `WEBSITE_WEBHOOK_SECRET` (timing-safe comparison). Wrong/missing → `401 INVALID_WEBHOOK_SECRET`. |
| `x-idempotency-key` | 4–128 characters. Reusing the key returns the existing order with `{ duplicate: true, orderId, orderNumber, status }` (HTTP 200) and does not create another order. Missing/short → `422 IDEMPOTENCY_KEY_REQUIRED`. |

Request body (validated with Zod):

```json
{
  "externalOrderId": "WEB-2026-0001",
  "orderDate": "2026-12-15T09:30:00.000Z",
  "paymentStatus": "PAID",
  "paymentMethod": "UPI",
  "customer": {
    "name": "Priya Sharma",
    "phone": "9876543210",
    "email": "priya@example.com",
    "addressLine1": "12 MG Road",
    "addressLine2": "Near Tower Square",
    "city": "Indore",
    "state": "Madhya Pradesh",
    "pincode": "452001"
  },
  "items": [
    { "sku": "ZB-FL-101-BLK-05", "quantity": 1, "unitPrice": 699 }
  ],
  "shippingCharges": 0,
  "discount": 0,
  "notes": "Gift wrap"
}
```

- `externalOrderId` is optional but recommended; if supplied it must be unique on the WEBSITE channel.
- `items[].sku` must be an active variant SKU/barcode value. Prices fall back to the variant selling price when `unitPrice` is omitted.
- `paymentStatus`: `PENDING | PAID | COD | FAILED | REFUNDED` (default `PENDING`).
- The order is created in `NEW` status on the `WEBSITE` channel; it does not reserve stock. A warehouse user reserves it from Orders/Picking.

Example:

```bash
curl -X POST "https://inventory.example.com/api/webhooks/orders" \
  -H "Content-Type: application/json" \
  -H "x-webhook-secret: $WEBSITE_WEBHOOK_SECRET" \
  -H "x-idempotency-key: web-2026-0001-created" \
  -d '{
    "externalOrderId": "WEB-2026-0001",
    "paymentStatus": "COD",
    "customer": { "name": "Priya Sharma", "phone": "9876543210", "addressLine1": "12 MG Road", "city": "Indore", "state": "Madhya Pradesh", "pincode": "452001" },
    "items": [{ "sku": "ZB-FL-101-BLK-05", "quantity": 1 }]
  }'
```

Responses: `201` with `{ order, message }` for a new order; `200` with `duplicate: true` for a retried key; `422 VALIDATION_ERROR` for bad payloads; `401` for a bad secret; `503` when disabled; `409 DUPLICATE_ORDER` for a duplicate `externalOrderId`. Delivery is not retried automatically; the website should retry with the same `x-idempotency-key` until it receives a 2xx.
