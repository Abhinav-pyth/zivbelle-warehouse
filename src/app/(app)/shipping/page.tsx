import type { Metadata } from 'next';
import { prisma } from '@/lib/db';
import { requirePageUser } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { serialize } from '@/lib/utils';
import { getShippingAdapter, providerConfigured } from '@/lib/shipping-adapter';
import { ShippingClient } from './shipping-client';

export const metadata: Metadata = { title: 'Shipping Labels' };
export const dynamic = 'force-dynamic';

export default async function ShippingPage() {
  const user = await requirePageUser('shipping.read');
  const [shipments, orders, configs] = await Promise.all([
    prisma.shipment.findMany({
      orderBy: { createdAt: 'desc' }, take: 200,
      select: {
        id: true, orderId: true, courier: true, awbNumber: true, trackingStatus: true, labelFileName: true, labelMimeType: true, labelSizeBytes: true,
        labelUploadedAt: true, labelUploadedBy: { select: { name: true } }, createdAt: true, updatedAt: true,
        order: { select: { id: true, orderNumber: true, externalOrderId: true, status: true, paymentStatus: true, totalAmount: true, channel: { select: { name: true } }, customer: { select: { name: true, city: true, state: true, pincode: true } } } },
      },
    }),
    prisma.order.findMany({
      where: { status: { notIn: ['CANCELLED'] } }, orderBy: { orderDate: 'desc' }, take: 200,
      select: { id: true, orderNumber: true, externalOrderId: true, status: true, courier: true, awbNumber: true, channel: { select: { name: true } }, customer: { select: { name: true, city: true } } },
    }),
    prisma.integrationConfig.findMany({ where: { provider: { in: ['shiprocket', 'csv', 'zivbelle-website'] } }, orderBy: { name: 'asc' } }),
  ]);
  const providers = configs.filter((c) => c.provider === 'shiprocket').map((c) => {
    const adapter = getShippingAdapter(c.key);
    return { key: c.key, name: c.name, isEnabled: c.isEnabled, adapterRegistered: Boolean(adapter), configured: Boolean(adapter && providerConfigured(adapter)) };
  });
  return (
    <ShippingClient
      initial={serialize({ items: shipments.map((s) => ({ ...s, hasUploadedLabel: Boolean(s.labelFileName) })), orders })}
      providers={providers}
      canUpload={can(user.role, 'shipping.upload')}
    />
  );
}
