import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { ApiError, clientIp, jsonError, readJson } from '@/lib/http';
import { rateLimit } from '@/lib/rate-limit';
import { createOrder } from '@/lib/orders';
import { EMAIL_ERROR, INDIAN_MOBILE_ERROR, isValidEmail, isValidIndianMobile } from '@/lib/validation';
import { logger } from '@/lib/logger';
import { auditSafe } from '@/lib/audit';

const schema = z.object({
  externalOrderId: z.string().trim().max(100).nullable().optional(),
  orderDate: z.string().trim().nullable().optional(),
  paymentStatus: z.enum(['PENDING', 'PAID', 'COD', 'FAILED', 'REFUNDED']).optional(),
  paymentMethod: z.string().trim().max(50).nullable().optional(),
  customer: z.object({
    name: z.string().trim().min(2, 'Customer name is required.').max(120),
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
    sku: z.string().trim().min(1).max(80),
    quantity: z.number().int('Quantity must be a whole number.').min(1, 'Quantity must be at least 1.').max(10_000),
    unitPrice: z.number({ invalid_type_error: 'Enter a valid price.' }).finite('Enter a valid price.').min(0, 'Price cannot be negative.').max(10_000_000).optional(),
  })).min(1).max(100),
  shippingCharges: z.number().finite().min(0).max(1_000_000).optional(),
  discount: z.number().finite().min(0).max(1_000_000).optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

function secretMatches(provided: string, expected: string) {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Secure website order intake.
 * Headers: x-webhook-secret (must match WEBSITE_WEBHOOK_SECRET), x-idempotency-key (required, unique per event).
 * The integration must also be enabled in Users & Settings.
 */
export async function POST(request: Request) {
  try {
    const ip = clientIp(request);
    await rateLimit(`webhook:orders:${ip}`, 120, 60_000);
    const expected = process.env.WEBSITE_WEBHOOK_SECRET;
    const config = await prisma.integrationConfig.findUnique({ where: { key: 'website' } });
    if (!expected || !config?.isEnabled) {
      throw new ApiError(503, 'Website order integration is not enabled.', 'INTEGRATION_DISABLED');
    }
    const provided = request.headers.get('x-webhook-secret') ?? '';
    if (!provided || !secretMatches(provided, expected)) {
      logger.warn('webhook rejected: bad secret', { ip });
      throw new ApiError(401, 'Invalid webhook secret.', 'INVALID_WEBHOOK_SECRET');
    }
    const idem = (request.headers.get('x-idempotency-key') ?? '').trim();
    if (idem.length < 4 || idem.length > 128) throw new ApiError(422, 'x-idempotency-key header is required (4 to 128 characters).', 'IDEMPOTENCY_KEY_REQUIRED');
    const key = `webhook:${idem}`;
    const existing = await prisma.order.findUnique({ where: { idempotencyKey: key } });
    if (existing) {
      return NextResponse.json({ duplicate: true, orderId: existing.id, orderNumber: existing.orderNumber, status: existing.status });
    }
    const body = schema.parse(await readJson(request));
    const order = await createOrder({
      channelCode: 'WEBSITE',
      externalOrderId: body.externalOrderId || null,
      orderDate: body.orderDate || undefined,
      paymentStatus: body.paymentStatus ?? 'PENDING',
      paymentMethod: body.paymentMethod || null,
      customer: { ...body.customer, email: body.customer.email || null },
      items: body.items,
      shippingCharges: body.shippingCharges,
      discount: body.discount,
      notes: body.notes,
      idempotencyKey: key,
    });
    await auditSafe({ action: 'ORDER_WEBHOOK_RECEIVED', entityType: 'ORDER', entityId: order.id, details: { orderNumber: order.orderNumber, idempotencyKey: idem }, ipAddress: ip });
    return NextResponse.json({ orderId: order.id, orderNumber: order.orderNumber, status: order.status }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
