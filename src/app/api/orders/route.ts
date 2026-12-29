import { NextResponse } from 'next/server';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { jsonError, readJson, parseSearchParams } from '@/lib/http';
import { createOrder, orderInclude } from '@/lib/orders';
import { serialize } from '@/lib/utils';
import { EMAIL_ERROR, INDIAN_MOBILE_ERROR, isValidEmail, isValidIndianMobile } from '@/lib/validation';
import { auditSafe } from '@/lib/audit';

const orderSchema = z.object({
  channelCode: z.string().trim().max(30).optional(),
  channelId: z.string().optional(),
  externalOrderId: z.string().trim().max(100).nullable().optional(),
  orderDate: z.string().trim().nullable().optional(),
  paymentStatus: z.enum(['PENDING', 'PAID', 'COD', 'FAILED', 'REFUNDED']).optional(),
  paymentMethod: z.string().trim().max(50).nullable().optional(),
  customer: z.object({
    name: z.string().trim().min(2, 'Customer name is required.').max(120, 'Customer name is too long.'),
    phone: z.string().trim().min(1, 'Mobile number is required.').max(25, 'Phone number is too long.').refine(isValidIndianMobile, { message: INDIAN_MOBILE_ERROR }),
    email: z.string().trim().max(200, 'Email address is too long.').nullable().optional()
      .refine((v) => !v || isValidEmail(v), { message: EMAIL_ERROR }),
    addressLine1: z.string().trim().min(3, 'Shipping address is required.').max(200),
    addressLine2: z.string().trim().max(200).nullable().optional(),
    city: z.string().trim().min(2, 'Shipping city is required.').max(80),
    state: z.string().trim().min(2, 'Shipping state is required.').max(80),
    pincode: z.string().trim().regex(/^\d{6}$/, 'PIN code must be exactly 6 digits.'),
  }),
  items: z.array(z.object({
    variantId: z.string().optional(),
    sku: z.string().trim().optional(),
    quantity: z.number().int('Quantity must be a whole number.').min(1, 'Quantity must be at least 1.').max(10_000),
    unitPrice: z.number({ invalid_type_error: 'Enter a valid price.' }).finite('Enter a valid price.').min(0, 'Price cannot be negative.').max(10_000_000).optional(),
  }).refine((i) => Boolean(i.variantId || i.sku), { message: 'Each item needs a SKU.' })).min(1).max(100),
  shippingCharges: z.number().finite().min(0).max(1_000_000).optional(),
  discount: z.number().finite().min(0).max(1_000_000).optional(),
  discountOverride: z.boolean().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'orders.read' });
    const q = parseSearchParams(request.url);
    const search = q.get('search').trim();
    const status = q.get('status').trim();
    const channelId = q.get('channelId').trim();
    const from = q.get('from');
    const to = q.get('to');
    const page = q.int('page', 1, 1, 100000);
    const pageSize = q.int('pageSize', 25, 1, 100);
    const where: Prisma.OrderWhereInput = {
      ...(status ? { status: { in: status.split(',').map((s) => s.trim().toUpperCase()) as never } } : {}),
      ...(channelId ? { channelId } : {}),
      ...(from || to
        ? {
            orderDate: {
              ...(from ? { gte: new Date(`${from}T00:00:00.000Z`) } : {}),
              ...(to ? { lte: new Date(`${to}T23:59:59.999Z`) } : {}),
            },
          }
        : {}),
      ...(search
        ? {
            OR: [
              { orderNumber: { contains: search } },
              { externalOrderId: { contains: search } },
              { awbNumber: { contains: search } },
              { customer: { name: { contains: search } } },
              { customer: { phone: { contains: search } } },
            ],
          }
        : {}),
    };
    const [total, orders] = await Promise.all([
      prisma.order.count({ where }),
      prisma.order.findMany({ where, orderBy: { orderDate: 'desc' }, skip: (page - 1) * pageSize, take: pageSize, include: orderInclude }),
    ]);
    return NextResponse.json(serialize({ items: orders, total, page, pageSize }));
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'orders.write' });
    const raw = orderSchema.parse(await readJson(request));
    const order = await createOrder({
      ...raw,
      customer: { ...raw.customer, email: raw.customer.email || null },
      allowDiscountOverride: Boolean(raw.discountOverride) && user.role === 'ADMIN',
      createdById: user.id,
    });
    await auditSafe({
      userId: user.id, action: 'ORDER_CREATED', entityType: 'ORDER', entityId: order.id,
      details: { orderNumber: order.orderNumber, channel: order.channel.code, total: Number(order.totalAmount), items: order.items.length },
    });
    return NextResponse.json(serialize({ order }), { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
