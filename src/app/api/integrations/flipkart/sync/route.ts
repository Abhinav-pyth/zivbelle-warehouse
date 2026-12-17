import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError, readJson } from '@/lib/http';
import { syncFlipkartOrders } from '@/lib/flipkart';

export const maxDuration = 120;

const bodySchema = z.object({ days: z.number().int().min(1).max(30).optional() });

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'orders.write' });
    let days: number | undefined;
    try {
      const raw = await request.json();
      const parsed = bodySchema.safeParse(raw ?? {});
      if (!parsed.success) throw new ApiError(422, 'days must be a whole number between 1 and 30.', 'INVALID_DAYS');
      days = parsed.data.days;
    } catch (e) {
      if (e instanceof ApiError) throw e;
      // Empty body is fine; default sync window is used.
    }
    const result = await syncFlipkartOrders(user, { days });
    return NextResponse.json(result);
  } catch (error) {
    return jsonError(error);
  }
}
