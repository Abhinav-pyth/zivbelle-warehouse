import { NextResponse } from 'next/server';
import { calculateReorderPlan } from '@/lib/reorder';
import { requireApiUser } from '@/lib/auth';
import { jsonError, parseSearchParams } from '@/lib/http';
import { serialize } from '@/lib/utils';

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
    return NextResponse.json(serialize(plan));
  } catch (error) {
    return jsonError(error);
  }
}
