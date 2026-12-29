import type { Metadata } from 'next';
import Link from 'next/link';
import { ScanLine } from 'lucide-react';
import { prisma } from '@/lib/db';
import { requirePageUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { serialize, formatDate } from '@/lib/utils';
import { getSuppliers } from '@/lib/reference-data';
import { PurchaseClient } from './purchase-client';

export const metadata: Metadata = { title: 'Purchase / Stock In' };
export const dynamic = 'force-dynamic';

export default async function StockInPage({ searchParams }: { searchParams: Promise<{ sku?: string }> }) {
  const user = await requirePageUser('inventory.receive');
  const sp = await searchParams;
  const prefillSku = (sp.sku ?? '').trim().toUpperCase();
  const [suppliers, variants, purchases, bankAccounts] = await Promise.all([
    getSuppliers(),
    prisma.productVariant.findMany({
      where: { deletedAt: null, isActive: true, product: { deletedAt: null, isActive: true } },
      orderBy: { sku: 'asc' },
      select: { id: true, sku: true, costPrice: true, product: { select: { id: true, name: true } }, colour: { select: { name: true } }, size: { select: { label: true } } },
    }),
    prisma.purchase.findMany({
      where: { cancelledAt: null },
      orderBy: { createdAt: 'desc' }, take: 30,
      include: { supplier: { select: { name: true } }, createdBy: { select: { name: true } }, items: { include: { variant: { select: { id: true, sku: true, product: { select: { id: true, name: true } } } } } } },
    }),
    prisma.bankAccount.findMany({ orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }], select: { id: true, bankName: true, accountNumber: true } }),
  ]);
  const options = variants.map((v) => ({ id: v.id, productId: v.product.id, sku: v.sku, costPrice: Number(v.costPrice), label: `${v.product.name} · ${v.colour.name} / ${v.size.label}` }));
  const recent = purchases.map((p) => ({
    id: p.id, purchaseNumber: p.purchaseNumber, invoiceNumber: p.invoiceNumber, purchaseDate: p.purchaseDate, notes: p.notes,
    totalAmount: Number(p.totalAmount), supplier: p.supplier.name, createdBy: p.createdBy.name, createdAt: p.createdAt,
    transportCost: Number(p.transportCost), transferCost: Number(p.transferCost), boxCost: Number(p.boxCost), polytheneCost: Number(p.polytheneCost), paperCost: Number(p.paperCost),
    barcodePrinterCost: Number(p.barcodePrinterCost), barcodeReaderCost: Number(p.barcodeReaderCost), barcodePaperCost: Number(p.barcodePaperCost), otherCost: Number(p.otherCost),
    items: p.items.map((i) => ({ id: i.id, variantId: i.variant.id, productId: i.variant.product.id, sku: i.variant.sku, quantity: i.quantity, unitCost: Number(i.unitCost), landedUnitCost: i.landedUnitCost === null ? null : Number(i.landedUnitCost), productName: i.variant.product.name })),
  }));
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div>
      <PurchaseClient suppliers={serialize(suppliers)} variants={options} recent={serialize({ rows: recent, today })} canRecordExpense={can(user.role, 'reports.financial')} canAdjust={can(user.role, 'inventory.adjust')} bankAccounts={bankAccounts.map((b) => ({ id: b.id, label: `${b.bankName} · ${b.accountNumber}` }))} initialSku={prefillSku} />
      <p className="mt-4 text-xs text-neutral-500">Tip: for single-item receiving without a purchase entry, use <Link href="/scanner" className="font-semibold text-ink underline underline-offset-2">Barcode Scanner → Stock In</Link>. Both methods write STOCK_IN ledger movements. <span className="sr-only">{formatDate(new Date())}<ScanLine /></span></p>
    </div>
  );
}
