import { prisma } from './db';
import { ApiError } from './http';
import { field } from './tabular';
import { buildSku, DEFAULT_SKU_SETTINGS, mergeSkuSettings, type SkuSettings } from './sku';
import { ukToEu } from './size-chart';
import { createProduct, createVariant, getSkuSettings } from './products';
import { createOrder } from './orders';
import type { SessionUser } from './auth';
import { CACHE_TAGS, dropCache } from './server-cache';

const MAX_IMPORT_ROWS = 2000;

function toNumber(value: string, label: string, opts: { required?: boolean; min?: number; integer?: boolean } = {}) {
  if (value === '') {
    if (opts.required) throw new Error(`${label} is required.`);
    return undefined;
  }
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error(`${label} must be a number.`);
  if (opts.integer && !Number.isInteger(n)) throw new Error(`${label} must be a whole number.`);
  if (opts.min !== undefined && n < opts.min) throw new Error(`${label} must be at least ${opts.min}.`);
  return n;
}

// Sizes are stored as EU numbers. UK sizes in the file are converted to EU (EU = UK + 33).
function normaliseSizeLabel(value: string) {
  const v = value.trim().replace(/\s+/g, ' ');
  const uk = v.match(/^UK\s*([0-9]+(?:\.\d+)?)$/i);
  if (uk) return String(ukToEu(Number(uk[1])));
  if (/^\d+(\.\d+)?$/.test(v)) return Number(v) < 30 ? String(ukToEu(Number(v))) : v;
  return v;
}

async function resolveColour(nameRaw: string, settings: SkuSettings) {
  const name = nameRaw.trim().replace(/\s+/g, ' ');
  if (!name) throw new Error('Colour is required.');
  const existing = await prisma.colour.findFirst({ where: { name: { equals: name, mode: 'insensitive' } } });
  if (existing) return existing;
  const mapped = Object.entries(settings.colourCodes).find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1];
  const base = (mapped ?? (name.replace(/[^a-zA-Z]/g, '').slice(0, 3).toUpperCase() || 'CLR')).slice(0, 6);
  let code = base;
  let n = 1;
  while (await prisma.colour.findUnique({ where: { code } })) {
    n += 1;
    code = `${base.slice(0, 4)}${n}`;
  }
  const created = await prisma.colour.create({ data: { name, code } });
  dropCache(CACHE_TAGS.colours);
  return created;
}

async function resolveSize(labelRaw: string) {
  const label = normaliseSizeLabel(labelRaw);
  if (!label) throw new Error('Size is required.');
  const existing = await prisma.size.findFirst({ where: { label: { equals: label, mode: 'insensitive' } } });
  if (existing) return existing;
  const num = Number(label.match(/\d+(?:\.\d+)?/)?.[0] ?? 0);
  const sortOrder = num ? Math.round(num * 10) : Date.now() % 100000;
  const created = await prisma.size.create({ data: { label, sortOrder } });
  dropCache(CACHE_TAGS.sizes);
  return created;
}

export interface ImportResult {
  totalRows: number;
  createdProducts: number;
  createdVariants: number;
  skipped: number;
  errors: { row: number; message: string }[];
}

/**
 * Import products and variants from rows (CSV/XLSX). One row = one variant.
 * Existing products (same category + design code) receive the new variants.
 */
export async function importProducts(rows: Record<string, string>[], user: SessionUser): Promise<ImportResult> {
  if (rows.length === 0) throw new ApiError(422, 'The file has no data rows.', 'EMPTY_FILE');
  if (rows.length > MAX_IMPORT_ROWS) throw new ApiError(422, `Import is limited to ${MAX_IMPORT_ROWS} rows per file.`, 'TOO_MANY_ROWS');
  const settings = await getSkuSettings();
  const categories = await prisma.category.findMany();
  const result: ImportResult = { totalRows: rows.length, createdProducts: 0, createdVariants: 0, skipped: 0, errors: [] };

  type GroupRow = { rowNo: number; row: Record<string, string> };
  const groups = new Map<string, GroupRow[]>();
  rows.forEach((row, i) => {
    const rowNo = i + 2; // header is row 1
    const design = field(row, 'designCode', 'design');
    const cat = field(row, 'category');
    const name = field(row, 'productName', 'name');
    if (!design && !cat && !name) return; // blank line
    const key = `${cat.toLowerCase()}|${design.toUpperCase()}`;
    const list = groups.get(key) ?? [];
    list.push({ rowNo, row });
    groups.set(key, list);
  });

  for (const [key, list] of groups) {
    const first = list[0].row;
    try {
      const designCode = field(first, 'designCode', 'design').toUpperCase();
      const categoryName = field(first, 'category');
      const productName = field(first, 'productName', 'name');
      if (!designCode) throw new Error('designCode is required.');
      if (!productName) throw new Error('productName is required.');
      const category = categories.find((c) => c.name.toLowerCase() === categoryName.toLowerCase() || c.code.toLowerCase() === categoryName.toLowerCase());
      if (!category) throw new Error(`Unknown category "${categoryName}". Valid categories: ${categories.map((c) => c.name).join(', ')}.`);
      const hsnCode = field(first, 'hsnCode', 'hsn');
      const gstRate = toNumber(field(first, 'gstRate', 'gst'), 'gstRate', { required: true, min: 0 });

      // Validate every variant row before creating anything for a new product.
      const prepared: { rowNo: number; colourId: string; sizeId: string; sku?: string; costPrice?: number; sellingPrice?: number; mrp?: number; stockQty?: number; reorderLevel?: number; weightGrams?: number; row: Record<string, string> }[] = [];
      const seenKeys = new Set<string>();
      const seenSkus = new Set<string>();
      for (const { rowNo, row } of list) {
        try {
          const colourName = field(row, 'colour', 'color');
          const sizeLabel = field(row, 'size', 'shoeSize');
          if (!colourName) throw new Error('colour is required.');
          if (!sizeLabel) throw new Error('size is required.');
          const colour = await resolveColour(colourName, settings);
          const size = await resolveSize(sizeLabel);
          const combo = `${colour.id}:${size.id}`;
          if (seenKeys.has(combo)) throw new Error(`Duplicate colour and size in the same product: ${colour.name} / ${size.label}.`);
          seenKeys.add(combo);
          const skuRaw = field(row, 'sku').toUpperCase();
          if (skuRaw && seenSkus.has(skuRaw)) throw new Error(`Duplicate SKU in file: ${skuRaw}.`);
          if (skuRaw) seenSkus.add(skuRaw);
          prepared.push({
            rowNo,
            colourId: colour.id,
            sizeId: size.id,
            sku: skuRaw || undefined,
            costPrice: toNumber(field(row, 'costPrice'), 'costPrice', { min: 0 }),
            sellingPrice: toNumber(field(row, 'sellingPrice'), 'sellingPrice', { min: 0 }),
            mrp: toNumber(field(row, 'mrp'), 'mrp', { min: 0 }),
            stockQty: toNumber(field(row, 'stockQty', 'openingStock', 'quantity'), 'stockQty', { min: 0, integer: true }),
            reorderLevel: toNumber(field(row, 'reorderLevel'), 'reorderLevel', { min: 0, integer: true }),
            weightGrams: toNumber(field(row, 'weightGrams', 'weight'), 'weightGrams', { min: 0, integer: true }),
            row,
          });
        } catch (e) {
          result.errors.push({ row: rowNo, message: e instanceof Error ? e.message : String(e) });
        }
      }
      if (result.errors.some((e) => list.some((l) => l.rowNo === e.row))) {
        result.skipped += list.length;
        continue;
      }
      const existing = await prisma.product.findUnique({ where: { designCode_categoryId: { designCode, categoryId: category.id } } });
      if (!existing) {
        const costPrice = toNumber(field(first, 'costPrice'), 'costPrice', { required: true, min: 0 })!;
        const sellingPrice = toNumber(field(first, 'sellingPrice'), 'sellingPrice', { required: true, min: 0 })!;
        const mrp = toNumber(field(first, 'mrp'), 'mrp', { required: true, min: 0 })!;
        if (!hsnCode) throw new Error('hsnCode is required.');
        const product = await createProduct({
          name: productName,
          designCode,
          categoryId: category.id,
          brand: field(first, 'brand') || 'ZIVBELLE',
          description: field(first, 'description') || null,
          imageUrl: field(first, 'imageUrl', 'image') || null,
          costPrice,
          sellingPrice,
          mrp,
          hsnCode,
          gstRate: gstRate!,
          isActive: true,
          variants: prepared.map((p) => ({
            colourId: p.colourId,
            sizeId: p.sizeId,
            sku: p.sku,
            costPrice: p.costPrice ?? costPrice,
            sellingPrice: p.sellingPrice ?? sellingPrice,
            mrp: p.mrp ?? mrp,
            weightGrams: p.weightGrams,
            reorderLevel: p.reorderLevel,
            openingStock: p.stockQty ?? 0,
          })),
        }, user);
        result.createdProducts += 1;
        result.createdVariants += prepared.length;
        void product;
        void key;
      } else {
        for (const p of prepared) {
          try {
            await createVariant({
              productId: existing.id,
              colourId: p.colourId,
              sizeId: p.sizeId,
              sku: p.sku,
              costPrice: p.costPrice,
              sellingPrice: p.sellingPrice,
              mrp: p.mrp,
              weightGrams: p.weightGrams,
              reorderLevel: p.reorderLevel,
              openingStock: p.stockQty ?? 0,
            }, user);
            result.createdVariants += 1;
          } catch (e) {
            result.errors.push({ row: p.rowNo, message: e instanceof ApiError ? e.message : e instanceof Error ? e.message : String(e) });
            result.skipped += 1;
          }
        }
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      for (const l of list) result.errors.push({ row: l.rowNo, message });
      result.skipped += list.length;
    }
  }
  return result;
}

export function productsTemplateCsv() {
  const headers = ['productName', 'designCode', 'category', 'brand', 'description', 'colour', 'size', 'sku', 'costPrice', 'sellingPrice', 'mrp', 'hsnCode', 'gstRate', 'stockQty', 'reorderLevel', 'weightGrams'];
  return `\uFEFF${headers.join(',')}\r\n"Women's Casual Flats",101,Flats,ZIVBELLE,"Everyday flat",Black,38,,350,699,999,6402,5,10,5,400\r\n"Women's Casual Flats",101,Flats,ZIVBELLE,"Everyday flat",Black,39,,350,699,999,6402,5,10,5,400\r\n`;
}

export interface OrderImportResult {
  totalRows: number;
  ordersCreated: number;
  duplicates: number;
  failed: number;
  errors: { row: number; message: string }[];
  createdOrderIds: string[];
}

/** Import ecommerce orders from rows. Rows with the same channel + externalOrderId form one order. */
export async function importOrders(rows: Record<string, string>[], user: SessionUser): Promise<OrderImportResult> {
  if (rows.length === 0) throw new ApiError(422, 'The file has no data rows.', 'EMPTY_FILE');
  if (rows.length > MAX_IMPORT_ROWS) throw new ApiError(422, `Import is limited to ${MAX_IMPORT_ROWS} rows per file.`, 'TOO_MANY_ROWS');
  const result: OrderImportResult = { totalRows: rows.length, ordersCreated: 0, duplicates: 0, failed: 0, errors: [], createdOrderIds: [] };
  type Group = { rows: { rowNo: number; row: Record<string, string> }[] };
  const groups = new Map<string, Group>();
  rows.forEach((row, i) => {
    const rowNo = i + 2;
    const channel = (field(row, 'channel', 'salesChannel') || 'WEBSITE').toUpperCase();
    const ext = field(row, 'externalOrderId', 'externalOrderID', 'orderId', 'marketplaceOrderId');
    const key = `${channel}|${ext}`;
    const group = groups.get(key) ?? { rows: [] };
    group.rows.push({ rowNo, row });
    groups.set(key, group);
  });

  for (const [key, group] of groups) {
    const first = group.rows[0].row;
    const firstRowNo = group.rows[0].rowNo;
    try {
      const channelCode = (field(first, 'channel', 'salesChannel') || 'WEBSITE').toUpperCase();
      const externalOrderId = field(first, 'externalOrderId', 'externalOrderID', 'orderId', 'marketplaceOrderId');
      if (!externalOrderId) {
        throw new Error('externalOrderId is required in CSV import (used for duplicate detection).');
      }
      const channel = await prisma.salesChannel.findUnique({ where: { code: channelCode } });
      if (!channel) throw new Error(`Unknown sales channel "${channelCode}". Use WEBSITE, MEESHO, AMAZON, MYNTRA, FLIPKART or OTHER.`);
      const existing = await prisma.order.findUnique({ where: { channelId_externalOrderId: { channelId: channel.id, externalOrderId } } });
      if (existing) {
        result.duplicates += 1;
        continue;
      }
      const paymentRaw = field(first, 'paymentStatus', 'payment').toUpperCase();
      const paymentStatus = ['PENDING', 'PAID', 'COD', 'FAILED', 'REFUNDED'].includes(paymentRaw) ? (paymentRaw as 'PENDING' | 'PAID' | 'COD' | 'FAILED' | 'REFUNDED') : 'PENDING';
      const pincode = field(first, 'pincode', 'zip', 'postalCode');
      const items = group.rows.map(({ rowNo, row }) => {
        const sku = field(row, 'sku', 'productSku');
        if (!sku) throw new Error(`Row ${rowNo}: sku is required.`);
        const quantity = toNumber(field(row, 'quantity', 'qty'), `Row ${rowNo}: quantity`, { required: true, min: 1, integer: true })!;
        const unitPrice = toNumber(field(row, 'unitPrice', 'price', 'sellingPrice'), `Row ${rowNo}: unitPrice`, { min: 0 });
        return { sku, quantity, ...(unitPrice !== undefined ? { unitPrice } : {}) };
      });
      const order = await createOrder({
        channelId: channel.id,
        externalOrderId,
        orderDate: field(first, 'orderDate', 'date') || undefined,
        paymentStatus,
        paymentMethod: field(first, 'paymentMethod') || null,
        customer: {
          name: field(first, 'customerName', 'customer', 'name'),
          phone: field(first, 'phone', 'mobile', 'customerPhone'),
          email: field(first, 'email', 'customerEmail') || null,
          addressLine1: field(first, 'addressLine1', 'address', 'shippingAddress'),
          addressLine2: field(first, 'addressLine2') || null,
          city: field(first, 'city'),
          state: field(first, 'state'),
          pincode,
        },
        items,
        shippingCharges: toNumber(field(first, 'shippingCharges', 'shipping'), 'shippingCharges', { min: 0 }) ?? 0,
        discount: toNumber(field(first, 'discount'), 'discount', { min: 0 }) ?? 0,
        notes: field(first, 'notes') || null,
        createdById: user.id,
      });
      result.ordersCreated += 1;
      result.createdOrderIds.push(order.id);
      void key;
    } catch (e) {
      result.failed += 1;
      result.errors.push({ row: firstRowNo, message: e instanceof ApiError ? e.message : e instanceof Error ? e.message : String(e) });
    }
  }
  return result;
}

export function ordersTemplateCsv() {
  const headers = ['channel', 'externalOrderId', 'orderDate', 'customerName', 'phone', 'email', 'addressLine1', 'addressLine2', 'city', 'state', 'pincode', 'sku', 'quantity', 'unitPrice', 'paymentStatus', 'shippingCharges', 'discount', 'notes'];
  return `\uFEFF${headers.join(',')}\r\nMEESHO,MS-10001,2026-12-15,Priya Sharma,9876543210,priya@example.com,12 MG Road,,Indore,Madhya Pradesh,452001,ZB-FL-101-BLK-05,1,699,COD,0,0,\r\n`;
}

export { DEFAULT_SKU_SETTINGS, buildSku, mergeSkuSettings };
