import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError, readJson } from '@/lib/http';
import { serialize } from '@/lib/utils';
import { auditSafe } from '@/lib/audit';
import { getShippingAdapter, providerConfigured } from '@/lib/shipping-adapter';

const schema = z.object({ isEnabled: z.boolean() });

/** Enable an integration only when its real authentication is configured. */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser(request, { permission: 'integrations.manage', roles: ['ADMIN'] });
    const { id } = await params;
    const body = schema.parse(await readJson(request));
    const config = await prisma.integrationConfig.findUnique({ where: { id } });
    if (!config) throw new ApiError(404, 'Integration not found.', 'INTEGRATION_NOT_FOUND');
    if (body.isEnabled) {
      if (config.key === 'website') {
        if (!process.env.WEBSITE_WEBHOOK_SECRET) {
          throw new ApiError(422, 'Set WEBSITE_WEBHOOK_SECRET in the server environment before enabling the website webhook.', 'NOT_CONFIGURED');
        }
      } else if (config.provider === 'shiprocket') {
        const adapter = getShippingAdapter(config.key);
        if (!adapter || !providerConfigured(adapter)) {
          throw new ApiError(422, 'This shipping provider has no configured adapter or credentials. Upload courier label PDFs instead.', 'NOT_CONFIGURED');
        }
      }
    }
    const updated = await prisma.integrationConfig.update({ where: { id }, data: { isEnabled: body.isEnabled, updatedById: user.id } });
    await auditSafe({ userId: user.id, action: 'INTEGRATION_UPDATED', entityType: 'INTEGRATION', entityId: id, details: { key: config.key, isEnabled: body.isEnabled } });
    return NextResponse.json(serialize({ integration: updated, message: `${config.name} ${body.isEnabled ? 'enabled' : 'disabled'}.` }));
  } catch (error) {
    return jsonError(error);
  }
}
