import { prisma } from './db';
import { getFlipkartSyncState, flipkartConfigured } from './flipkart';
import { listMarketplaceAdapters } from './marketplace-adapter';

export interface MarketplaceSyncStatus {
  key: string;
  name: string;
  channelCode: string;
  provider: 'csv' | 'api';
  configured: boolean;
  enabled: boolean;
  lastSyncAt: string | null;
  lastSyncSummary: string | null;
}

export async function getMarketplaceSyncStatus(): Promise<MarketplaceSyncStatus[]> {
  const configs = await prisma.integrationConfig.findMany({
    where: { key: { in: listMarketplaceAdapters().map((a) => a.key) } },
  });
  const configMap = new Map(configs.map((c) => [c.key, c]));
  const flipkartState = await getFlipkartSyncState().catch(() => ({ lastSyncAt: null, lastSyncSummary: null }));

  const out: MarketplaceSyncStatus[] = [];
  for (const adapter of listMarketplaceAdapters()) {
    const cfg = configMap.get(adapter.key);
    let configured = adapter.isConfigured();
    let lastSyncAt: string | null = null;
    let lastSyncSummary: string | null = null;
    if (adapter.key === 'flipkart') {
      configured = flipkartConfigured();
      lastSyncAt = flipkartState.lastSyncAt;
      lastSyncSummary = flipkartState.lastSyncSummary;
    } else {
      lastSyncSummary = 'CSV import and manual entry are available.';
    }
    out.push({
      key: adapter.key,
      name: adapter.name,
      channelCode: adapter.channelCode,
      provider: adapter.provider,
      configured,
      enabled: cfg?.isEnabled ?? false,
      lastSyncAt,
      lastSyncSummary,
    });
  }
  return out;
}

// Aliases
export const getSyncStatus = getMarketplaceSyncStatus;
export const getMarketplacesSyncStatus = getMarketplaceSyncStatus;
export const listMarketplaceSyncStatus = getMarketplaceSyncStatus;