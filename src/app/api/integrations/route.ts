import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireApiUser } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { serialize } from '@/lib/utils';
import { getShippingAdapter, providerConfigured, SHIPPING_ADAPTERS } from '@/lib/shipping-adapter';
import { flipkartConfigured, getFlipkartSyncState } from '@/lib/flipkart';
import { getMarketplaceSyncStatus } from '@/lib/marketplace-sync';
import { getMarketplaceAdapter } from '@/lib/marketplace-adapter';

export async function GET(request: Request) {
  try {
    await requireApiUser(request, { permission: 'integrations.manage', roles: ['ADMIN'] });
    const configs = await prisma.integrationConfig.findMany({ orderBy: { key: 'asc' } });
    const syncState = await getFlipkartSyncState();
    const syncStatus = await getMarketplaceSyncStatus();
    const items = configs.map((c) => {
      const adapter = getShippingAdapter(c.key);
      let canEnable = true;
      let statusNote = 'Ready';
      if (c.key === 'website') {
        canEnable = Boolean(process.env.WEBSITE_WEBHOOK_SECRET);
        statusNote = canEnable ? 'Webhook secret is configured in the environment.' : 'Set WEBSITE_WEBHOOK_SECRET in the environment before enabling.';
      } else if (c.provider === 'shiprocket') {
        canEnable = Boolean(adapter && providerConfigured(adapter));
        statusNote = adapter
          ? (providerConfigured(adapter) ? 'Provider credentials are configured.' : 'Provider credentials are missing.')
          : 'No provider adapter is installed. Upload courier label PDFs or implement the adapter contract in src/lib/shipping-adapter.ts.';
      } else if (c.key === 'flipkart') {
        canEnable = true;
        statusNote = flipkartConfigured()
          ? 'Live order sync is configured. Use Sync Flipkart orders to pull orders.'
          : 'Set FLIPKART_APP_ID and FLIPKART_APP_SECRET in the server .env to enable live sync. CSV import and manual entry also work.';
      } else if (getMarketplaceAdapter(c.key)) {
        const ma = getMarketplaceAdapter(c.key)!;
        statusNote = ma.provider === 'api'
          ? (flipkartConfigured() ? 'Live order sync is configured. Use Sync to pull orders.' : 'Set the marketplace API credentials in the server .env to enable live sync. CSV import and manual entry also work.')
          : 'CSV/Excel import and manual entry are available.';
      } else if (c.provider === 'csv') {
        statusNote = 'CSV/Excel import and manual entry are available.';
      }
      return {
        ...c,
        canEnable,
        statusNote,
        adapterRegistered: Boolean(adapter),
        availableAdapters: Object.keys(SHIPPING_ADAPTERS),
        liveSyncConfigured: getMarketplaceAdapter(c.key)?.provider === 'api' ? flipkartConfigured() : false,
        lastSyncAt: getMarketplaceAdapter(c.key)?.provider === 'api' ? syncState.lastSyncAt : null,
        lastSyncSummary: getMarketplaceAdapter(c.key)?.provider === 'api' ? syncState.lastSyncSummary : null,
      };
    });
    return NextResponse.json(serialize({
      items,
      website: { webhookPath: '/api/webhooks/orders', secretConfigured: Boolean(process.env.WEBSITE_WEBHOOK_SECRET) },
      syncStatus,
    }));
  } catch (error) {
    return jsonError(error);
  }
}
