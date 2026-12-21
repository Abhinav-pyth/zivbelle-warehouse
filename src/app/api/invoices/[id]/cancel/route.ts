import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { cancelInvoice } from '@/lib/invoices';
import { serialize } from '@/lib/utils';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'reports.financial' });
    const { id } = await params;
    const invoice = await cancelInvoice(id, user);
    return NextResponse.json(serialize({ invoice }));
  } catch (error) {
    return jsonError(error);
  }
}
