import { NextResponse } from 'next/server';
import { calculateReorderPlan } from '@/lib/reorder';
import { requireApiUser } from '@/lib/auth';
import { jsonError, parseSearchParams } from '@/lib/http';

function csvCell(value: unknown) {
  const text = value === null || value === undefined ? '' : String(value);
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'reorder.read' });
    const q = parseSearchParams(request.url);
    const period = q.int('period', 30, 30, 90);
    const periodDays = period === 60 || period === 90 ? period : 30;
    const plan = await calculateReorderPlan({
      periodDays,
      supplierId: q.get('supplierId') || undefined,
      manufacturerId: q.get('manufacturerId') || undefined,
      categoryId: q.get('categoryId') || undefined,
      colourId: q.get('colourId') || undefined,
      sizeId: q.get('sizeId') || undefined,
      search: q.get('search') || undefined,
      includeDisabled: q.get('includeDisabled') === '1',
    });

    const header = [
      'SKU', 'Product', 'Colour', 'Size', 'Category', 'Supplier', 'Supplier active',
      'Physical stock', 'Reserved stock', 'Available stock', 'Incoming stock', 'On open POs', 'Inventory position',
      'Period days', 'Gross units sold', 'Returned units', 'Net units sold', 'Average daily demand',
      'Lead time days', 'Safety stock days', 'Target coverage days', 'Minimum stock', 'MOQ', 'Pack size',
      'Reorder point', 'Target stock', 'Reorder date', 'Expected delivery date', 'Recommended quantity', 'Priority', 'Confidence', 'Unit cost', 'Estimated total',
    ];
    const rows = plan.items.map((item) => [
      item.sku, item.productName, item.colour, item.size, item.categoryName, item.supplierName ?? '', item.supplierActive,
      item.physicalStock, item.reservedStock, item.availableStock, item.incomingStock, item.onOrderStock, item.inventoryPosition,
      item.periodDays, item.grossUnitsSold, item.returnedUnits, item.netUnitsSold, item.averageDailyDemand,
      item.leadTimeDays, item.safetyStockDays, item.targetCoverageDays, item.minimumStock, item.moq, item.packSize,
      item.reorderPoint, item.targetStock, item.reorderDate ?? '', item.expectedDeliveryDate ?? '', item.recommendedQuantity, item.priority, item.confidence, item.unitCost, item.estimatedTotal,
    ]);
    const csv = [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\n');
    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="reorder-plan-${periodDays}d.csv"`,
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}
