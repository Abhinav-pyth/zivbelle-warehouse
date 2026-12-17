import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { prisma } from './db';
import { variantInclude } from './products';
import { variantPublic } from './variant-lookup';
import { orderInclude } from './orders';
import { returnInclude } from './commerce';
import { MM_TO_PT } from './barcode';
import { partnerLedger, salesMoneySummary } from './account-math';

export interface ReportColumn { key: string; label: string }
export type ReportRow = Record<string, string | number | null>;
export interface ReportResult {
  type: string;
  title: string;
  description: string;
  financial: boolean;
  needsDates: boolean;
  columns: ReportColumn[];
  rows: ReportRow[];
  from: string | null;
  to: string | null;
  generatedAt: string;
  search: string;
}

export interface ReportInput { from: Date; to: Date; fromParam: string; toParam: string; search?: string }

export const REPORT_TYPES = [
  { type: 'inventory-current', label: 'Current inventory', group: 'Inventory', financial: false, needsDates: false, description: 'Live stock position for every SKU, including physical, reserved and available units.' },
  { type: 'stock-valuation', label: 'Stock valuation', group: 'Inventory', financial: true, needsDates: false, description: 'Cost and retail value of on-hand stock by SKU.' },
  { type: 'sku-stock', label: 'SKU-wise stock', group: 'Inventory', financial: false, needsDates: false, description: 'Opening, received, sold, returned, damaged, on-hand and available quantities per SKU.' },
  { type: 'colour-stock', label: 'Colour-wise stock', group: 'Inventory', financial: false, needsDates: false, description: 'Stock totals grouped by colour.' },
  { type: 'size-stock', label: 'Size-wise stock', group: 'Inventory', financial: false, needsDates: false, description: 'Stock totals grouped by shoe size.' },
  { type: 'low-stock', label: 'Low stock / reorder', group: 'Inventory', financial: false, needsDates: false, description: 'SKUs at or below their reorder level, with suggested reorder quantity.' },
  { type: 'stock-movements', label: 'Stock movement history', group: 'Inventory', financial: false, needsDates: true, description: 'Immutable stock ledger entries in the selected date range.' },
  { type: 'stock-in', label: 'Stock-in report', group: 'Inventory', financial: false, needsDates: true, description: 'Goods received into stock during the selected date range.' },
  { type: 'stock-out', label: 'Stock-out report', group: 'Inventory', financial: false, needsDates: true, description: 'Stock removed by stock-out, sales, damage, adjustment or negative count correction.' },
  { type: 'sales', label: 'Sales report', group: 'Orders', financial: true, needsDates: true, description: 'Order line sales for all non-cancelled orders in the selected date range.' },
  { type: 'channel-orders', label: 'Channel-wise orders', group: 'Orders', financial: false, needsDates: true, description: 'Order count, units and value by sales channel.' },
  { type: 'returns', label: 'Returns report', group: 'Returns', financial: false, needsDates: true, description: 'Return requests with receipt, inspection, condition and restocking status.' },
  { type: 'damaged-goods', label: 'Damaged goods report', group: 'Returns', financial: false, needsDates: true, description: 'Returned items inspected as damaged; these units were not added back to sellable stock.' },
  { type: 'barcode-history', label: 'Barcode generation history', group: 'Barcodes', financial: false, needsDates: true, description: 'Registered barcodes, print counts and last printed time.' },
  { type: 'profit-loss', label: 'Profit and loss (monthly)', group: 'Accounts', financial: true, needsDates: true, description: 'Month by month: order income, courier fees, refunds, bills and net profit.' },
  { type: 'gst-summary', label: 'GST summary', group: 'Accounts', financial: true, needsDates: true, description: 'Month by month output GST on sales and input GST on purchases, with net GST payable.' },
  { type: 'expenses', label: 'Expense report', group: 'Accounts', financial: true, needsDates: true, description: 'All business expenses in the selected date range, with bank and purchase link.' },
  { type: 'sales-money', label: 'Sales money report', group: 'Accounts', financial: true, needsDates: true, description: 'Order income, courier fees and refunds recorded against orders.' },
  { type: 'partner-ledger', label: 'Partner ledger report', group: 'Accounts', financial: true, needsDates: false, description: 'For every partner: invested, capital returned, profit share paid and net capital held.' },
  { type: 'supplier-payables', label: 'Supplier payables report', group: 'Accounts', financial: true, needsDates: false, description: 'Purchase bills, amount paid and balance still owed to each supplier.' },
  { type: 'dead-stock', label: 'Dead stock (no sale in 90 days)', group: 'Inventory', financial: true, needsDates: false, description: 'Stock on hand with no sale in the last 90 days, with money tied up at cost.' },
  { type: 'user-activity', label: 'User activity report', group: 'Administration', financial: false, needsDates: true, description: 'Audit trail of important actions by system users.' },
] as const;

export type ReportType = (typeof REPORT_TYPES)[number]['type'];

const reportMeta = (type: string) => REPORT_TYPES.find((r) => r.type === type);

function stamp(d: Date | null | undefined) {
  if (!d) return '';
  const x = new Date(d);
  if (Number.isNaN(x.getTime())) return '';
  return x.toISOString().replace('T', ' ').slice(0, 16);
}

function money(n: number) {
  return Math.round(n * 100) / 100;
}

function hit(search: string, ...values: (string | number | null | undefined)[]) {
  if (!search) return true;
  const s = search.toLowerCase();
  return values.some((v) => String(v ?? '').toLowerCase().includes(s));
}

async function loadInventoryVariants() {
  const variants = await prisma.productVariant.findMany({
    where: { deletedAt: null, product: { deletedAt: null } },
    include: variantInclude,
    orderBy: { sku: 'asc' },
  });
  return variants.map((v) => variantPublic(v)!).filter(Boolean);
}

export async function runReport(type: string, input: ReportInput): Promise<ReportResult> {
  const meta = reportMeta(type);
  if (!meta) throw new Error(`Unknown report type: ${type}`);
  const search = (input.search ?? '').trim();
  const { from, to } = input;
  const created = { gte: from, lte: to };
  let columns: ReportColumn[] = [];
  let rows: ReportRow[] = [];

  switch (type) {
    case 'inventory-current': {
      columns = [
        { key: 'sku', label: 'SKU' }, { key: 'product', label: 'Product' }, { key: 'designCode', label: 'Design' }, { key: 'category', label: 'Category' },
        { key: 'colour', label: 'Colour' }, { key: 'size', label: 'Size' }, { key: 'location', label: 'Location' },
        { key: 'onHand', label: 'On hand' }, { key: 'reserved', label: 'Reserved' }, { key: 'available', label: 'Available' },
        { key: 'damaged', label: 'Damaged' }, { key: 'reorderLevel', label: 'Reorder level' }, { key: 'status', label: 'Status' },
      ];
      rows = (await loadInventoryVariants()).filter((v) => hit(search, v.sku, v.productName, v.designCode, v.category, v.colour, v.size)).map((v) => ({
        sku: v.sku, product: v.productName, designCode: v.designCode, category: v.category, colour: v.colour, size: v.size,
        location: v.location ?? '', onHand: v.onHand, reserved: v.reserved, available: v.available, damaged: v.damaged,
        reorderLevel: v.reorderLevel, status: v.available <= 0 ? 'OUT OF STOCK' : v.available <= v.reorderLevel ? 'LOW STOCK' : 'OK',
      }));
      break;
    }
    case 'stock-valuation': {
      columns = [
        { key: 'sku', label: 'SKU' }, { key: 'product', label: 'Product' }, { key: 'category', label: 'Category' }, { key: 'colour', label: 'Colour' }, { key: 'size', label: 'Size' },
        { key: 'onHand', label: 'On hand' }, { key: 'costPrice', label: 'Cost price' }, { key: 'sellingPrice', label: 'Selling price' },
        { key: 'costValue', label: 'Cost value' }, { key: 'retailValue', label: 'Retail value' },
      ];
      rows = (await loadInventoryVariants()).filter((v) => v.onHand > 0 && hit(search, v.sku, v.productName, v.category, v.colour)).map((v) => ({
        sku: v.sku, product: v.productName, category: v.category, colour: v.colour, size: v.size, onHand: v.onHand,
        costPrice: v.costPrice, sellingPrice: v.sellingPrice, costValue: money(v.onHand * v.costPrice), retailValue: money(v.onHand * v.sellingPrice),
      }));
      break;
    }
    case 'sku-stock': {
      columns = [
        { key: 'sku', label: 'SKU' }, { key: 'product', label: 'Product' }, { key: 'colour', label: 'Colour' }, { key: 'size', label: 'Size' },
        { key: 'openingStock', label: 'Opening' }, { key: 'totalReceived', label: 'Received' }, { key: 'totalSold', label: 'Sold' }, { key: 'totalReturned', label: 'Returned' },
        { key: 'damaged', label: 'Damaged' }, { key: 'onHand', label: 'On hand' }, { key: 'reserved', label: 'Reserved' }, { key: 'available', label: 'Available' },
      ];
      rows = (await loadInventoryVariants()).filter((v) => hit(search, v.sku, v.productName, v.colour, v.size)).map((v) => ({
        sku: v.sku, product: v.productName, colour: v.colour, size: v.size, openingStock: v.openingStock, totalReceived: v.totalReceived,
        totalSold: v.totalSold, totalReturned: v.totalReturned, damaged: v.damaged, onHand: v.onHand, reserved: v.reserved, available: v.available,
      }));
      break;
    }
    case 'colour-stock': {
      columns = [{ key: 'colour', label: 'Colour' }, { key: 'skuCount', label: 'SKUs' }, { key: 'onHand', label: 'On hand' }, { key: 'reserved', label: 'Reserved' }, { key: 'available', label: 'Available' }];
      const map = new Map<string, { colour: string; skuCount: number; onHand: number; reserved: number; available: number }>();
      for (const v of await loadInventoryVariants()) {
        if (!hit(search, v.colour)) continue;
        const r = map.get(v.colour) ?? { colour: v.colour, skuCount: 0, onHand: 0, reserved: 0, available: 0 };
        r.skuCount += 1; r.onHand += v.onHand; r.reserved += v.reserved; r.available += v.available;
        map.set(v.colour, r);
      }
      rows = [...map.values()].sort((a, b) => b.onHand - a.onHand || a.colour.localeCompare(b.colour));
      break;
    }
    case 'size-stock': {
      columns = [{ key: 'size', label: 'Size' }, { key: 'skuCount', label: 'SKUs' }, { key: 'onHand', label: 'On hand' }, { key: 'reserved', label: 'Reserved' }, { key: 'available', label: 'Available' }];
      const map = new Map<string, { size: string; sort: number; skuCount: number; onHand: number; reserved: number; available: number }>();
      const variants = await loadInventoryVariants();
      const sizes = new Map((await prisma.size.findMany()).map((s) => [s.label, s.sortOrder]));
      for (const v of variants) {
        if (!hit(search, v.size)) continue;
        const r = map.get(v.size) ?? { size: v.size, sort: sizes.get(v.size) ?? 0, skuCount: 0, onHand: 0, reserved: 0, available: 0 };
        r.skuCount += 1; r.onHand += v.onHand; r.reserved += v.reserved; r.available += v.available;
        map.set(v.size, r);
      }
      rows = [...map.values()].sort((a, b) => a.sort - b.sort || a.size.localeCompare(b.size)).map(({ sort: _s, ...r }) => r);
      break;
    }
    case 'low-stock': {
      columns = [
        { key: 'sku', label: 'SKU' }, { key: 'product', label: 'Product' }, { key: 'colour', label: 'Colour' }, { key: 'size', label: 'Size' },
        { key: 'onHand', label: 'On hand' }, { key: 'reserved', label: 'Reserved' }, { key: 'available', label: 'Available' }, { key: 'reorderLevel', label: 'Reorder level' },
        { key: 'suggestedReorder', label: 'Suggested reorder' }, { key: 'location', label: 'Location' },
      ];
      rows = (await loadInventoryVariants()).filter((v) => v.available <= v.reorderLevel && hit(search, v.sku, v.productName, v.colour, v.size)).map((v) => ({
        sku: v.sku, product: v.productName, colour: v.colour, size: v.size, onHand: v.onHand, reserved: v.reserved, available: v.available,
        reorderLevel: v.reorderLevel, suggestedReorder: Math.max(0, v.reorderLevel * 2 - v.available), location: v.location ?? '',
      }));
      break;
    }
    case 'stock-movements': {
      columns = [
        { key: 'date', label: 'Date' }, { key: 'sku', label: 'SKU' }, { key: 'product', label: 'Product' }, { key: 'type', label: 'Type' },
        { key: 'quantity', label: 'Quantity' }, { key: 'onHandDelta', label: 'On-hand change' }, { key: 'reservedDelta', label: 'Reserved change' },
        { key: 'balanceOnHand', label: 'Balance on hand' }, { key: 'balanceReserved', label: 'Balance reserved' }, { key: 'reason', label: 'Reason' },
        { key: 'reference', label: 'Reference' }, { key: 'user', label: 'User' },
      ];
      const moves = await prisma.inventoryMovement.findMany({
        where: { createdAt: created, ...(search ? { OR: [{ variant: { sku: { contains: search, mode: 'insensitive' } } }, { variant: { product: { name: { contains: search, mode: 'insensitive' } } } }, { reason: { contains: search, mode: 'insensitive' } }] } : {}) },
        orderBy: { createdAt: 'desc' }, take: 5000,
        include: { variant: { select: { sku: true, product: { select: { name: true } } } }, createdBy: { select: { name: true } } },
      });
      rows = moves.map((m) => ({
        date: stamp(m.createdAt), sku: m.variant.sku, product: m.variant.product.name, type: m.type, quantity: m.quantity,
        onHandDelta: m.onHandDelta, reservedDelta: m.reservedDelta, balanceOnHand: m.balanceOnHand, balanceReserved: m.balanceReserved,
        reason: m.reason ?? '', reference: [m.referenceType, m.referenceId].filter(Boolean).join(': '), user: m.createdBy?.name ?? 'System',
      }));
      break;
    }
    case 'stock-in': {
      columns = [
        { key: 'date', label: 'Date' }, { key: 'sku', label: 'SKU' }, { key: 'product', label: 'Product' }, { key: 'colour', label: 'Colour' }, { key: 'size', label: 'Size' },
        { key: 'quantity', label: 'Quantity received' }, { key: 'balanceOnHand', label: 'Balance on hand' }, { key: 'reason', label: 'Reference' }, { key: 'notes', label: 'Supplier / notes' }, { key: 'user', label: 'Received by' },
      ];
      const moves = await prisma.inventoryMovement.findMany({
        where: { type: 'STOCK_IN', createdAt: created, ...(search ? { OR: [{ variant: { sku: { contains: search, mode: 'insensitive' } } }, { variant: { product: { name: { contains: search, mode: 'insensitive' } } } }, { reason: { contains: search, mode: 'insensitive' } }] } : {}) },
        orderBy: { createdAt: 'desc' }, take: 5000,
        include: { variant: { select: { sku: true, colour: { select: { name: true } }, size: { select: { label: true } }, product: { select: { name: true } } } }, createdBy: { select: { name: true } } },
      });
      rows = moves.map((m) => ({
        date: stamp(m.createdAt), sku: m.variant.sku, product: m.variant.product.name, colour: m.variant.colour.name, size: m.variant.size.label,
        quantity: m.quantity, balanceOnHand: m.balanceOnHand, reason: m.reason ?? '', notes: m.notes ?? '', user: m.createdBy?.name ?? 'System',
      }));
      break;
    }
    case 'stock-out': {
      columns = [
        { key: 'date', label: 'Date' }, { key: 'sku', label: 'SKU' }, { key: 'product', label: 'Product' }, { key: 'type', label: 'Type' },
        { key: 'quantity', label: 'Quantity out' }, { key: 'balanceOnHand', label: 'Balance on hand' }, { key: 'reason', label: 'Reason' }, { key: 'reference', label: 'Reference' }, { key: 'user', label: 'User' },
      ];
      const moves = await prisma.inventoryMovement.findMany({
        where: {
          createdAt: created, onHandDelta: { lt: 0 },
          type: { in: ['STOCK_OUT', 'SALE', 'DAMAGE', 'ADJUSTMENT', 'STOCK_COUNT_ADJUSTMENT'] },
          ...(search ? { OR: [{ variant: { sku: { contains: search, mode: 'insensitive' } } }, { variant: { product: { name: { contains: search, mode: 'insensitive' } } } }, { reason: { contains: search, mode: 'insensitive' } }] } : {}),
        },
        orderBy: { createdAt: 'desc' }, take: 5000,
        include: { variant: { select: { sku: true, product: { select: { name: true } } } }, createdBy: { select: { name: true } } },
      });
      rows = moves.map((m) => ({
        date: stamp(m.createdAt), sku: m.variant.sku, product: m.variant.product.name, type: m.type, quantity: -m.onHandDelta,
        balanceOnHand: m.balanceOnHand, reason: m.reason ?? '', reference: [m.referenceType, m.referenceId].filter(Boolean).join(': '), user: m.createdBy?.name ?? 'System',
      }));
      break;
    }
    case 'sales': {
      columns = [
        { key: 'date', label: 'Order date' }, { key: 'orderNumber', label: 'Order' }, { key: 'externalOrderId', label: 'Channel order ID' }, { key: 'channel', label: 'Channel' },
        { key: 'status', label: 'Status' }, { key: 'sku', label: 'SKU' }, { key: 'product', label: 'Product' }, { key: 'variant', label: 'Variant' },
        { key: 'quantity', label: 'Quantity' }, { key: 'unitPrice', label: 'Unit price' }, { key: 'lineTotal', label: 'Line total' }, { key: 'customer', label: 'Customer' },
      ];
      const items = await prisma.orderItem.findMany({
        where: {
          order: { orderDate: created, status: { not: 'CANCELLED' } },
          ...(search ? { OR: [{ skuSnapshot: { contains: search, mode: 'insensitive' } }, { productNameSnapshot: { contains: search, mode: 'insensitive' } }, { order: { orderNumber: { contains: search, mode: 'insensitive' } } }, { order: { externalOrderId: { contains: search, mode: 'insensitive' } } }] } : {}),
        },
        orderBy: { order: { orderDate: 'desc' } }, take: 5000,
        include: { order: { include: { channel: true, customer: true } } },
      });
      rows = items.map((i) => ({
        date: stamp(i.order.orderDate), orderNumber: i.order.orderNumber, externalOrderId: i.order.externalOrderId ?? '', channel: i.order.channel.name,
        status: i.order.status, sku: i.skuSnapshot, product: i.productNameSnapshot, variant: i.variantLabelSnapshot, quantity: i.quantity,
        unitPrice: Number(i.unitPrice), lineTotal: Number(i.lineTotal), customer: i.order.customer.name,
      }));
      break;
    }
    case 'channel-orders': {
      columns = [{ key: 'channel', label: 'Channel' }, { key: 'orders', label: 'Orders' }, { key: 'units', label: 'Units' }, { key: 'orderValue', label: 'Order value' }, { key: 'shipped', label: 'Shipped / delivered' }, { key: 'cancelled', label: 'Cancelled' }];
      const orders = await prisma.order.findMany({
        where: { orderDate: created, ...(search ? { channel: { name: { contains: search, mode: 'insensitive' } } } : {}) },
        select: { channelId: true, status: true, totalAmount: true, channel: { select: { name: true } }, items: { select: { quantity: true } } },
      });
      const map = new Map<string, { channel: string; orders: number; units: number; orderValue: number; shipped: number; cancelled: number }>();
      for (const o of orders) {
        const r = map.get(o.channelId) ?? { channel: o.channel.name, orders: 0, units: 0, orderValue: 0, shipped: 0, cancelled: 0 };
        r.orders += 1;
        r.units += o.items.reduce((s, i) => s + i.quantity, 0);
        r.orderValue += o.status === 'CANCELLED' ? 0 : Number(o.totalAmount);
        if (['SHIPPED', 'DELIVERED'].includes(o.status)) r.shipped += 1;
        if (o.status === 'CANCELLED') r.cancelled += 1;
        map.set(o.channelId, r);
      }
      rows = [...map.values()].map((r) => ({ ...r, orderValue: money(r.orderValue) })).sort((a, b) => b.orderValue - a.orderValue);
      break;
    }
    case 'returns': {
      columns = [
        { key: 'date', label: 'Request date' }, { key: 'returnNumber', label: 'Return' }, { key: 'orderNumber', label: 'Order' }, { key: 'channel', label: 'Channel' },
        { key: 'status', label: 'Status' }, { key: 'sku', label: 'SKU' }, { key: 'product', label: 'Product' }, { key: 'variant', label: 'Variant' },
        { key: 'quantity', label: 'Return qty' }, { key: 'receivedQty', label: 'Received' }, { key: 'inspectedQty', label: 'Inspected' }, { key: 'restockedQty', label: 'Restocked' },
        { key: 'condition', label: 'Condition' }, { key: 'reason', label: 'Reason' }, { key: 'createdBy', label: 'Created by' },
      ];
      const returns = await prisma.return.findMany({
        where: { createdAt: created, ...(search ? { OR: [{ returnNumber: { contains: search, mode: 'insensitive' } }, { order: { orderNumber: { contains: search, mode: 'insensitive' } } }, { order: { externalOrderId: { contains: search, mode: 'insensitive' } } }] } : {}) },
        include: returnInclude, orderBy: { createdAt: 'desc' }, take: 2000,
      });
      rows = returns.flatMap((r) => r.items.map((i) => ({
        date: stamp(r.createdAt), returnNumber: r.returnNumber, orderNumber: r.order.orderNumber, channel: r.order.channel.name, status: r.status,
        sku: i.variant.sku, product: i.variant.product.name, variant: `${i.variant.colour.name} / ${i.variant.size.label}`, quantity: i.quantity,
        receivedQty: i.receivedQty, inspectedQty: i.inspectedQty, restockedQty: i.restockedQty, condition: i.condition ?? '', reason: r.reason, createdBy: r.createdBy.name,
      })));
      break;
    }
    case 'damaged-goods': {
      columns = [
        { key: 'date', label: 'Closed date' }, { key: 'returnNumber', label: 'Return' }, { key: 'orderNumber', label: 'Order' }, { key: 'sku', label: 'SKU' }, { key: 'product', label: 'Product' },
        { key: 'variant', label: 'Variant' }, { key: 'damagedQty', label: 'Damaged qty' }, { key: 'reason', label: 'Return reason' }, { key: 'inspectionNotes', label: 'Inspection notes' },
      ];
      const returns = await prisma.return.findMany({
        where: { status: { in: ['RESTOCKED', 'DAMAGED'] }, restockedAt: created, ...(search ? { OR: [{ returnNumber: { contains: search, mode: 'insensitive' } }, { order: { orderNumber: { contains: search, mode: 'insensitive' } } }] } : {}) },
        include: returnInclude, orderBy: { restockedAt: 'desc' }, take: 2000,
      });
      rows = returns.flatMap((r) => r.items.filter((i) => i.condition === 'DAMAGED').map((i) => ({
        date: stamp(r.restockedAt), returnNumber: r.returnNumber, orderNumber: r.order.orderNumber, sku: i.variant.sku, product: i.variant.product.name,
        variant: `${i.variant.colour.name} / ${i.variant.size.label}`, damagedQty: i.inspectedQty, reason: r.reason, inspectionNotes: r.inspectionNotes ?? '',
      })));
      break;
    }
    case 'barcode-history': {
      columns = [
        { key: 'generatedAt', label: 'Generated at' }, { key: 'sku', label: 'SKU' }, { key: 'product', label: 'Product' }, { key: 'colour', label: 'Colour' }, { key: 'size', label: 'Size' },
        { key: 'format', label: 'Format' }, { key: 'value', label: 'Barcode value' }, { key: 'printCount', label: 'Labels printed' }, { key: 'lastPrintedAt', label: 'Last printed' }, { key: 'generatedBy', label: 'Generated by' },
      ];
      const barcodes = await prisma.barcode.findMany({
        where: { generatedAt: created, ...(search ? { OR: [{ variant: { sku: { contains: search, mode: 'insensitive' } } }, { value: { contains: search, mode: 'insensitive' } }] } : {}) },
        include: { variant: { select: { sku: true, product: { select: { name: true } }, colour: { select: { name: true } }, size: { select: { label: true } } } }, generatedBy: { select: { name: true } } },
        orderBy: { generatedAt: 'desc' }, take: 5000,
      });
      rows = barcodes.map((b) => ({
        generatedAt: stamp(b.generatedAt), sku: b.variant.sku, product: b.variant.product.name, colour: b.variant.colour.name, size: b.variant.size.label,
        format: b.format, value: b.value, printCount: b.printCount, lastPrintedAt: stamp(b.lastPrintedAt), generatedBy: b.generatedBy?.name ?? 'System',
      }));
      break;
    }
    case 'gst-summary': {
      columns = [
        { key: 'month', label: 'Month' }, { key: 'taxableSales', label: 'Taxable sales' }, { key: 'outputGst', label: 'Output GST' },
        { key: 'taxablePurchases', label: 'Taxable purchases' }, { key: 'inputGst', label: 'Input GST' }, { key: 'netPayable', label: 'Net GST payable' },
      ];
      const [orderItems, purchaseItems] = await Promise.all([
        prisma.orderItem.findMany({ where: { order: { orderDate: created, status: { not: 'CANCELLED' } } }, include: { order: { select: { orderDate: true } }, variant: { include: { product: true } } } }),
        prisma.purchaseItem.findMany({ where: { purchase: { purchaseDate: created } }, include: { purchase: { select: { purchaseDate: true } }, variant: { include: { product: true } } } }),
      ]);
      const months = new Map<string, { month: string; taxableSales: number; outputGst: number; taxablePurchases: number; inputGst: number }>();
      const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      for (const i of orderItems) {
        if (!i.order) continue;
        const mk = monthKey(i.order.orderDate);
        const m = months.get(mk) ?? { month: mk, taxableSales: 0, outputGst: 0, taxablePurchases: 0, inputGst: 0 };
        const line = Number(i.lineTotal);
        const rate = Number(i.variant.product.gstRate);
        m.taxableSales += line;
        m.outputGst += line * rate / 100;
        months.set(mk, m);
      }
      for (const i of purchaseItems) {
        if (!i.purchase) continue;
        const mk = monthKey(i.purchase.purchaseDate);
        const m = months.get(mk) ?? { month: mk, taxableSales: 0, outputGst: 0, taxablePurchases: 0, inputGst: 0 };
        const line = Number(i.unitCost) * i.quantity;
        const rate = Number(i.variant.product.gstRate);
        m.taxablePurchases += line;
        m.inputGst += line * rate / 100;
        months.set(mk, m);
      }
      rows = [...months.values()].sort((a, b) => b.month.localeCompare(a.month)).map((m) => ({
        month: m.month, taxableSales: money(m.taxableSales), outputGst: money(m.outputGst), taxablePurchases: money(m.taxablePurchases),
        inputGst: money(m.inputGst), netPayable: money(m.outputGst - m.inputGst),
      }));
      break;
    }
    case 'profit-loss': {
      columns = [
        { key: 'month', label: 'Month' }, { key: 'income', label: 'Order income' }, { key: 'courierFees', label: 'Courier fees' },
        { key: 'refunds', label: 'Refunds' }, { key: 'expenses', label: 'Bills' }, { key: 'netProfit', label: 'Net profit' },
      ];
      const [sales, bills] = await Promise.all([
        prisma.orderMoney.findMany({ where: { occurredOn: created } }),
        prisma.expense.findMany({ where: { spentOn: created } }),
      ]);
      const months = new Map<string, { month: string; income: number; courierFees: number; refunds: number; expenses: number }>();
      const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      for (const s of sales) {
        if (!hit(search, monthKey(s.occurredOn))) continue;
        const m = months.get(monthKey(s.occurredOn)) ?? { month: monthKey(s.occurredOn), income: 0, courierFees: 0, refunds: 0, expenses: 0 };
        if (s.kind === 'INCOME') m.income += Number(s.amount);
        else if (s.kind === 'COURIER_FEE') m.courierFees += Number(s.amount);
        else if (s.kind === 'REFUND') m.refunds += Number(s.amount);
        months.set(m.month, m);
      }
      for (const b of bills) {
        if (!hit(search, monthKey(b.spentOn))) continue;
        const m = months.get(monthKey(b.spentOn)) ?? { month: monthKey(b.spentOn), income: 0, courierFees: 0, refunds: 0, expenses: 0 };
        m.expenses += Number(b.amount);
        months.set(m.month, m);
      }
      rows = [...months.values()].sort((a, b) => b.month.localeCompare(a.month)).map((m) => ({
        month: m.month, income: money(m.income), courierFees: money(m.courierFees), refunds: money(m.refunds), expenses: money(m.expenses),
        netProfit: money(m.income - m.courierFees - m.refunds - m.expenses),
      }));
      break;
    }
    case 'expenses': {
      columns = [
        { key: 'date', label: 'Date' }, { key: 'category', label: 'Category' }, { key: 'description', label: 'Description' },
        { key: 'amount', label: 'Amount' }, { key: 'paidBy', label: 'Paid by' }, { key: 'bank', label: 'Bank' },
        { key: 'transactionId', label: 'Txn ID' }, { key: 'purchase', label: 'Purchase' }, { key: 'notes', label: 'Notes' },
      ];
      const expenses = await prisma.expense.findMany({
        where: {
          spentOn: created,
          ...(search ? { OR: [{ description: { contains: search, mode: 'insensitive' } }, { paidBy: { contains: search, mode: 'insensitive' } }, { transactionId: { contains: search, mode: 'insensitive' } }, { category: { contains: search, mode: 'insensitive' } }] } : {}),
        },
        orderBy: { spentOn: 'desc' }, take: 5000,
        include: { bankAccount: { select: { bankName: true } }, purchase: { select: { purchaseNumber: true } } },
      });
      rows = expenses.map((e) => ({
        date: stamp(e.spentOn), category: e.category, description: e.description, amount: Number(e.amount), paidBy: e.paidBy ?? '',
        bank: e.bankAccount?.bankName ?? '', transactionId: e.transactionId ?? '', purchase: e.purchase?.purchaseNumber ?? '', notes: e.notes ?? '',
      }));
      break;
    }
    case 'sales-money': {
      columns = [
        { key: 'date', label: 'Date' }, { key: 'orderNumber', label: 'Order' }, { key: 'customer', label: 'Customer' }, { key: 'type', label: 'Type' },
        { key: 'amount', label: 'Amount' }, { key: 'bank', label: 'Bank' }, { key: 'transactionId', label: 'Txn ID' }, { key: 'notes', label: 'Notes' },
      ];
      const entries = await prisma.orderMoney.findMany({
        where: {
          occurredOn: created,
          ...(search ? { OR: [{ order: { orderNumber: { contains: search, mode: 'insensitive' } } }, { order: { customer: { name: { contains: search, mode: 'insensitive' } } } }, { transactionId: { contains: search, mode: 'insensitive' } }, { kind: { contains: search, mode: 'insensitive' } }] } : {}),
        },
        orderBy: { occurredOn: 'desc' }, take: 5000,
        include: { order: { select: { orderNumber: true, customer: { select: { name: true } } } }, bankAccount: { select: { bankName: true } } },
      });
      rows = entries.map((m) => ({
        date: stamp(m.occurredOn), orderNumber: m.order.orderNumber, customer: m.order.customer.name, type: m.kind,
        amount: m.kind === 'INCOME' ? Number(m.amount) : -Number(m.amount), bank: m.bankAccount?.bankName ?? '', transactionId: m.transactionId ?? '', notes: m.notes ?? '',
      }));
      break;
    }
    case 'partner-ledger': {
      columns = [
        { key: 'partner', label: 'Partner' }, { key: 'invested', label: 'Invested' }, { key: 'returned', label: 'Capital returned' },
        { key: 'profitShare', label: 'Profit share paid' }, { key: 'netCapital', label: 'Net capital held' },
      ];
      const investments = await prisma.investment.findMany({ orderBy: { investedOn: 'desc' } });
      rows = partnerLedger(investments.map((i) => ({ partnerName: i.partnerName, kind: i.kind, amount: Number(i.amount) })))
        .filter((r) => hit(search, r.partnerName))
        .map((r) => ({ partner: r.partnerName, invested: money(r.invested), returned: money(r.returned), profitShare: money(r.profitShare), netCapital: money(r.netCapital) }));
      break;
    }
    case 'supplier-payables': {
      columns = [
        { key: 'supplier', label: 'Supplier' }, { key: 'purchaseNumber', label: 'Purchase' }, { key: 'date', label: 'Date' },
        { key: 'total', label: 'Bill total' }, { key: 'paid', label: 'Paid' }, { key: 'outstanding', label: 'Outstanding' }, { key: 'status', label: 'Status' },
      ];
      const purchases = await prisma.purchase.findMany({
        where: search ? { OR: [{ supplier: { name: { contains: search, mode: 'insensitive' } } }, { purchaseNumber: { contains: search, mode: 'insensitive' } }] } : undefined,
        orderBy: { purchaseDate: 'desc' }, take: 5000,
        include: { supplier: { select: { name: true } }, expense: { select: { amount: true } } },
      });
      rows = purchases.map((p) => {
        const total = money(Number(p.totalAmount));
        const paid = money(Number(p.expense?.amount ?? 0));
        const outstanding = money(Math.max(0, total - paid));
        return {
          supplier: p.supplier.name, purchaseNumber: p.purchaseNumber, date: stamp(p.purchaseDate), total, paid, outstanding,
          status: outstanding <= 0 ? 'PAID' : paid > 0 ? 'PARTLY PAID' : 'UNPAID',
        };
      });
      break;
    }
    case 'dead-stock': {
      columns = [
        { key: 'sku', label: 'SKU' }, { key: 'product', label: 'Product' }, { key: 'category', label: 'Category' }, { key: 'colour', label: 'Colour' }, { key: 'size', label: 'Size' },
        { key: 'onHand', label: 'On hand' }, { key: 'costPrice', label: 'Cost price' }, { key: 'costValue', label: 'Money at cost' }, { key: 'lastSoldAt', label: 'Last sale' },
      ];
      const since = new Date(Date.now() - 90 * 86400000);
      const [variants, lastSales] = await Promise.all([
        loadInventoryVariants(),
        prisma.inventoryMovement.groupBy({ by: ['variantId'], where: { type: 'SALE' }, _max: { createdAt: true } }),
      ]);
      const lastSaleMap = new Map(lastSales.map((l) => [l.variantId, l._max.createdAt]));
      rows = variants.filter((v) => {
        if (v.onHand <= 0) return false;
        const last = lastSaleMap.get(v.id);
        if (last && last >= since) return false;
        return hit(search, v.sku, v.productName, v.category, v.colour);
      }).map((v) => {
        const last = lastSaleMap.get(v.id);
        return {
          sku: v.sku, product: v.productName, category: v.category, colour: v.colour, size: v.size, onHand: v.onHand,
          costPrice: v.costPrice, costValue: money(v.onHand * v.costPrice), lastSoldAt: last ? stamp(last) : 'Never sold',
        };
      }).sort((a, b) => Number(b.costValue) - Number(a.costValue));
      break;
    }
    case 'user-activity': {
      columns = [
        { key: 'date', label: 'Date' }, { key: 'user', label: 'User' }, { key: 'email', label: 'Email' }, { key: 'role', label: 'Role' },
        { key: 'action', label: 'Action' }, { key: 'entityType', label: 'Entity' }, { key: 'entityId', label: 'Entity ID' }, { key: 'details', label: 'Details' }, { key: 'ip', label: 'IP address' },
      ];
      const logs = await prisma.auditLog.findMany({
        where: {
          createdAt: created,
          ...(search ? { OR: [{ action: { contains: search, mode: 'insensitive' } }, { user: { name: { contains: search, mode: 'insensitive' } } }, { user: { email: { contains: search, mode: 'insensitive' } } }, { entityType: { contains: search, mode: 'insensitive' } }] } : {}),
        },
        include: { user: { select: { name: true, email: true, role: { select: { code: true } } } } },
        orderBy: { createdAt: 'desc' }, take: 5000,
      });
      rows = logs.map((l) => ({
        date: stamp(l.createdAt), user: l.user?.name ?? 'System / Public', email: l.user?.email ?? '', role: l.user?.role.code ?? '',
        action: l.action, entityType: l.entityType, entityId: l.entityId ?? '', details: l.details ? JSON.stringify(l.details) : '', ip: l.ipAddress ?? '',
      }));
      break;
    }
    default:
      throw new Error(`Unknown report type: ${type}`);
  }

  return {
    type, title: meta.label, description: meta.description, financial: meta.financial, needsDates: meta.needsDates,
    columns, rows, from: meta.needsDates ? input.fromParam : null, to: meta.needsDates ? input.toParam : null,
    generatedAt: new Date().toISOString(), search,
  };
}

function pdfSafe(value: unknown) {
  return String(value ?? '')
    .replace(/₹/g, 'Rs.')
    .replace(/[–—]/g, '-')
    .replace(/[^\x20-\x7E]/g, '?');
}

/** Printable landscape A4 PDF for stock and operational reports. */
export async function generateReportPdf(report: ReportResult, companyName = 'ZIVBELLE LIFESTYLE PRIVATE LIMITED'): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const pageW = 297 * MM_TO_PT;
  const pageH = 210 * MM_TO_PT;
  const m = 24;
  const black = rgb(0, 0, 0);
  const grey = rgb(0.4, 0.4, 0.4);
  const cols = report.columns;
  const usable = pageW - m * 2;
  const colW = usable / Math.max(1, cols.length);
  const fontSize = cols.length > 10 ? 6 : cols.length > 7 ? 7 : 8;
  const rowH = fontSize + 5;
  const rowsPerPage = Math.floor((pageH - m * 2 - 84) / rowH);

  const pages: ReportRow[][] = [];
  for (let i = 0; i < Math.max(1, report.rows.length); i += rowsPerPage) pages.push(report.rows.slice(i, i + rowsPerPage));

  pages.forEach((rows, pageIdx) => {
    const page = pdf.addPage([pageW, pageH]);
    let y = pageH - m;
    page.drawText(pdfSafe(companyName), { x: m, y: y - 8, size: 8, font: bold, color: grey });
    page.drawText(pdfSafe(report.title), { x: m, y: y - 26, size: 15, font: bold, color: black });
    const meta = [
      report.from && report.to ? `Period: ${report.from} to ${report.to}` : 'Live data',
      `Rows: ${report.rows.length}`,
      `Generated: ${stamp(new Date(report.generatedAt))} UTC`,
      report.search ? `Search: ${report.search}` : '',
    ].filter(Boolean).join('   |   ');
    page.drawText(pdfSafe(meta), { x: m, y: y - 40, size: 7.5, font, color: grey });
    y -= 54;

    page.drawRectangle({ x: m, y: y - 4, width: usable, height: 16, color: rgb(0.93, 0.93, 0.93) });
    cols.forEach((c, i) => {
      page.drawText(pdfSafe(c.label).slice(0, Math.max(6, Math.floor(colW / (fontSize * 0.52)))), {
        x: m + i * colW + 2, y: y + 1, size: fontSize - 0.3, font: bold, color: black,
      });
    });
    y -= 14;
    rows.forEach((row, ri) => {
      if (ri % 2 === 1) page.drawRectangle({ x: m, y: y - 3, width: usable, height: rowH, color: rgb(0.975, 0.975, 0.975) });
      cols.forEach((c, i) => {
        let text = pdfSafe(row[c.key] ?? '');
        const maxChars = Math.max(5, Math.floor((colW - 4) / (fontSize * 0.52)));
        if (text.length > maxChars) text = `${text.slice(0, maxChars - 1)}…`.replace('…', '~');
        page.drawText(text, { x: m + i * colW + 2, y, size: fontSize, font, color: black });
      });
      y -= rowH;
    });
    if (rows.length === 0) page.drawText('No records for the selected filters.', { x: m, y: y - 4, size: 9, font, color: grey });
    page.drawText(`Page ${pageIdx + 1} of ${pages.length}  |  Zivbelle Inventory Manager`, { x: m, y: 18, size: 7, font, color: grey });
  });
  return pdf.save();
}
