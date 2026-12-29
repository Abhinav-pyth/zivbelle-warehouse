import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { jsonError, readJson } from '@/lib/http';
import { createPurchase } from '@/lib/purchases';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';
import { can } from '@/lib/permissions';
import { ApiError } from '@/lib/http';

const schema = z.object({
  supplierId: z.string().min(1),
  invoiceNumber: z.string().trim().max(80).nullable().optional(),
  purchaseDate: z.string().trim().nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  items: z.array(z.object({
    variantId: z.string().optional(),
    sku: z.string().trim().optional(),
    quantity: z.number().int().min(1).max(1_000_000),
    unitCost: z.number().finite().min(0).max(10_000_000),
  }).refine((i) => Boolean(i.variantId || i.sku), { message: 'Each item needs a SKU.' })).min(1).max(200),
  recordExpense: z.boolean().optional(),
  paidBy: z.string().trim().max(120).nullable().optional(),
  bankAccountId: z.string().trim().nullable().optional(),
  expenseTransactionId: z.string().trim().max(120).nullable().optional(),
  purchaseOrderId: z.string().trim().nullable().optional(),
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

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'inventory.read' });
    const { searchParams } = new URL(request.url);
    const page = Math.max(1, Number(searchParams.get('page')) || 1);
    const requestedSize = Number(searchParams.get('pageSize')) || 25;
    const pageSize = [25, 50, 100].includes(requestedSize) ? requestedSize : Math.min(100, Math.max(1, requestedSize));
    const [total, purchases] = await Promise.all([
      prisma.purchase.count({ where: { cancelledAt: null } }),
      prisma.purchase.findMany({
        where: { cancelledAt: null },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          supplier: { select: { id: true, name: true } },
          createdBy: { select: { name: true } },
          items: { include: { variant: { select: { sku: true, product: { select: { name: true } } } } } },
        },
      }),
    ]);
    const totalPages = pageSize > 0 ? Math.ceil(total / pageSize) : 0;
    return NextResponse.json(serialize({ items: purchases, total, page, pageSize, totalPages }));
  } catch (error) {
    return jsonError(error);
  }
}

/** Create a purchase entry and receive all its lines into stock (ledgered STOCK_IN movements). */
export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'inventory.receive' });
    const body = schema.parse(await readJson(request));
    if (body.recordExpense && !can(user.role, 'reports.financial')) {
      throw new ApiError(403, 'You do not have permission to record expenses.', 'FORBIDDEN');
    }
    const purchase = await createPurchase(body, user);
    await auditSafe({
      userId: user.id, action: 'PURCHASE_RECEIVED', entityType: 'PURCHASE', entityId: purchase.id,
      details: { purchaseNumber: purchase.purchaseNumber, supplier: purchase.supplier.name, items: purchase.items.length, totalAmount: Number(purchase.totalAmount) },
    });
    return NextResponse.json(serialize({ purchase, message: `Purchase ${purchase.purchaseNumber} received into stock.` }), { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
