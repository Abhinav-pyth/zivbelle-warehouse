import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError, readJson } from '@/lib/http';
import { getCustomer360, updateCustomerNotes } from '@/lib/customers';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';

const updateSchema = z.object({
  notes: z.string().trim().max(5000).nullable().optional(),
});

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireApiUser(request, { permission: 'customers.read' });
    const { id } = await params;
    const data = await getCustomer360(id);
    if (!data) throw new ApiError(404, 'Customer not found.', 'CUSTOMER_NOT_FOUND');
    return NextResponse.json(serialize(data));
  } catch (error) {
    return jsonError(error);
  }
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'customers.write' });
    const { id } = await params;
    const body = updateSchema.parse(await readJson(request));
    if (body.notes === undefined) throw new ApiError(422, 'Nothing to update. Send the notes field.', 'VALIDATION_ERROR');
    const customer = await updateCustomerNotes(id, body.notes ?? null);
    await auditSafe({ userId: user.id, action: 'CUSTOMER_NOTES_UPDATED', entityType: 'CUSTOMER', entityId: id });
    return NextResponse.json(serialize({ customer }));
  } catch (error) {
    return jsonError(error);
  }
}
