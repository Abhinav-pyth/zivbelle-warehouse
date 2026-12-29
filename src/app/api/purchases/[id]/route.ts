import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { jsonError, readJson } from '@/lib/http';
import { updatePurchase } from '@/lib/purchases';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';

const schema = z.object({
  supplierId: z.string().min(1).optional(),
  invoiceNumber: z.string().trim().max(80).nullable().optional(),
  purchaseDate: z.string().trim().nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  items: z.array(z.object({
    variantId: z.string().optional(),
    sku: z.string().trim().optional(),
    quantity: z.number().int().min(1).max(1_000_000),
    unitCost: z.number().finite().min(0).max(10_000_000),
  }).refine((i) => Boolean(i.variantId || i.sku), { message: 'Each item needs a SKU.' })).min(1).max(200).optional(),
  paidBy: z.string().trim().max(120).nullable().optional(),
  bankAccountId: z.string().trim().nullable().optional(),
  transportCost: z.number().finite().min(0).max(10_000_000).optional(),
  transferCost: z.number().finite().min(0).max(10_000_000).optional(),
  boxCost: z.number().finite().min(0).max(10_000_000).optional(),
  polytheneCost: z.number().finite().min(0).max(10_000_000).optional(),
  paperCost: z.number().finite().min(0).max(10_000_000).optional(),
  barcodePrinterCost: z.number().finite().min(0).max(10_000_000).optional(),
  barcodeReaderCost: z.number().finite().min(0).max(10_000_000).optional(),
  barcodePaperCost: z.number().finite().min(0).max(10_000_000).optional(),
  otherCost: z.number().finite().min(0).max(10_000_000).optional(),
});

/** Edit a received purchase. Stock, variant costs and linked expenses stay in sync. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'inventory.adjust' });
    const { id } = await params;
    const body = schema.parse(await readJson(request));
    const purchase = await updatePurchase(id, body, user);
    await auditSafe({
      userId: user.id,
      action: 'PURCHASE_UPDATED',
      entityType: 'PURCHASE',
      entityId: id,
      details: {
        purchaseNumber: purchase.purchaseNumber,
        supplier: purchase.supplier.name,
        items: purchase.items.length,
        totalAmount: Number(purchase.totalAmount),
        extraExpenses: purchase.extraExpenses.map((e) => ({ category: e.category, amount: Number(e.amount) })),
      },
    });
    return NextResponse.json(serialize({ purchase, message: `Purchase ${purchase.purchaseNumber} updated.` }));
  } catch (error) {
    return jsonError(error);
  }
}
