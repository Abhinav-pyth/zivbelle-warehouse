import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { jsonError, readJson } from '@/lib/http';
import { recordInvoicePayment } from '@/lib/invoices';
import { serialize } from '@/lib/utils';

const paymentSchema = z.object({
  amount: z.coerce.number().positive(),
  paidOn: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  method: z.string().trim().max(40).nullable().optional(),
  reference: z.string().trim().max(120).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'reports.financial' });
    const { id } = await params;
    const body = paymentSchema.parse(await readJson(request));
    const invoice = await recordInvoicePayment(id, body, user);
    return NextResponse.json(serialize({ invoice }), { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
