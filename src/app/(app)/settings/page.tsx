import type { Metadata } from 'next';
import { prisma } from '@/lib/db';
import { requirePageAdmin } from '@/lib/auth';
import { getSkuSettings } from '@/lib/products';
import { serialize } from '@/lib/utils';
import { getShippingAdapter, providerConfigured, SHIPPING_ADAPTERS } from '@/lib/shipping-adapter';
import { getMarketplaceSyncStatus } from '@/lib/marketplace-sync';
import { flipkartConfigured, getFlipkartSyncState } from '@/lib/flipkart';
import { getMarketplaceAdapter } from '@/lib/marketplace-adapter';
import { listBackupRecords } from '@/lib/backup';
import { getGoogleDriveStatus } from '@/lib/google-drive';
import { getAppConfig } from '@/lib/app-config-server';
import { getCategories, getColours } from '@/lib/reference-data';
import { SettingsClient } from './settings-client';

const TABS = ['users', 'appearance', 'config', 'sku', 'integrations', 'activity', 'backups'] as const;
type SettingsTab = (typeof TABS)[number];

export const metadata: Metadata = { title: 'Users & Settings' };
export const dynamic = 'force-dynamic';
export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string; googleDrive?: string; message?: string }> }) {
  const admin = await requirePageAdmin();
  const sp = await searchParams;
  const initialTab: SettingsTab = (TABS as readonly string[]).includes(sp.tab ?? '') ? (sp.tab as SettingsTab) : 'users';
  const needsCatalogue = initialTab === 'sku';
  const needsIntegrations = initialTab === 'integrations';
  const needsBackups = initialTab === 'backups';

  // Load only the data for the open tab. Other tabs load when you open them.
  const [users, skuRules, companyRow, categories, colours, configs, logs, syncState, backupRecords, flipkartRecent, googleDrive, lastUploadRow, appConfig] = await Promise.all([
    initialTab === 'users'
      ? prisma.user.findMany({
          where: { deletedAt: null },
          select: { id: true, name: true, email: true, isActive: true, lastLoginAt: true, createdAt: true, role: { select: { code: true, name: true } } },
          orderBy: { createdAt: 'asc' },
        })
      : Promise.resolve([]),
    getSkuSettings(),
    initialTab === 'config' || needsCatalogue
      ? prisma.setting.findUnique({ where: { key: 'company_info' } })
      : Promise.resolve(null),
    needsCatalogue ? getCategories().then((rows) => rows.map((r) => ({ id: r.id, name: r.name, code: r.code }))) : Promise.resolve([]),
    needsCatalogue ? getColours().then((rows) => rows.map((r) => ({ id: r.id, name: r.name, code: r.code }))) : Promise.resolve([]),
    needsIntegrations ? prisma.integrationConfig.findMany({ orderBy: { key: 'asc' } }) : Promise.resolve([]),
    initialTab === 'activity'
      ? prisma.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 40, include: { user: { select: { name: true, email: true } } } })
      : Promise.resolve([]),
    needsIntegrations ? getFlipkartSyncState() : Promise.resolve(null),
    needsBackups ? listBackupRecords() : Promise.resolve([]),
    needsIntegrations
      ? prisma.auditLog.findMany({
          where: { OR: [{ action: { contains: 'FLIPKART' } }, { entityType: 'FLIPKART' }] },
          orderBy: { createdAt: 'desc' }, take: 8,
          select: { id: true, action: true, details: true, createdAt: true },
        })
      : Promise.resolve([]),
    getGoogleDriveStatus(),
    needsBackups
      ? prisma.auditLog.findFirst({
          where: { action: 'BACKUP_GOOGLE_DRIVE_UPLOADED' },
          orderBy: { createdAt: 'desc' },
          select: { entityId: true, details: true, createdAt: true },
        })
      : Promise.resolve(null),
    getAppConfig(),
  ]);

  const notice = needsBackups && sp.googleDrive === 'connected'
    ? { kind: 'success' as const, text: `Google Drive connected${googleDrive.accountEmail ? ` as ${googleDrive.accountEmail}` : ''}. New backups upload to the folder "${googleDrive.folder}".` }
    : needsBackups && sp.googleDrive === 'error'
      ? { kind: 'error' as const, text: (sp.message || 'Could not connect Google Drive. Try again.').slice(0, 240) }
      : null;
  const lastUpload = lastUploadRow
    ? { fileName: lastUploadRow.entityId ?? 'Backup', webUrl: ((lastUploadRow.details ?? {}) as { webUrl?: string | null }).webUrl ?? null, at: lastUploadRow.createdAt }
    : null;
  const rawCompany = (companyRow?.value ?? {}) as Record<string, string>;
  const companyInfo = {
    name: rawCompany.name ?? 'ZIVBELLE LIFESTYLE PRIVATE LIMITED',
    address: rawCompany.address ?? 'Indore, Madhya Pradesh, India',
    gstin: rawCompany.gstin ?? '',
    phone: rawCompany.phone ?? '',
    email: rawCompany.email ?? '',
  };
  const integrations = configs.map((c) => {
    const adapter = getShippingAdapter(c.key);
    let canEnable = true;
    let statusNote = 'Ready';
    if (c.key === 'website') {
      canEnable = Boolean(process.env.WEBSITE_WEBHOOK_SECRET);
      statusNote = canEnable ? 'Webhook secret is configured in the server environment.' : 'Set WEBSITE_WEBHOOK_SECRET in the server environment before enabling.';
    } else if (c.provider === 'shiprocket') {
      canEnable = Boolean(adapter && providerConfigured(adapter));
      statusNote = adapter ? (providerConfigured(adapter) ? 'Provider credentials are configured.' : 'Provider credentials are missing.') : 'No provider adapter is installed. Upload courier PDFs or implement the adapter contract.';
    } else if (getMarketplaceAdapter(c.key)?.provider === 'api') {
      canEnable = true;
      statusNote = flipkartConfigured()
        ? 'Live order sync is configured. Use Sync orders to pull orders.'
        : 'Set the marketplace API credentials in the server .env to enable live sync. CSV import and manual entry also work.';
    } else if (c.key === 'flipkart') {
      canEnable = true;
      statusNote = flipkartConfigured()
        ? 'Live order sync is configured. Use Sync Flipkart orders to pull orders.'
        : 'Set FLIPKART_APP_ID and FLIPKART_APP_SECRET in the server .env to enable live sync. CSV import and manual entry also work.';
    } else if (getMarketplaceAdapter(c.key)) {
      statusNote = 'CSV/Excel import and manual entry are available.';
    } else if (c.provider === 'csv') {
      statusNote = 'CSV/Excel import and manual entry are available.';
    }
    return {
      id: c.id, key: c.key, name: c.name, provider: c.provider, isEnabled: c.isEnabled, canEnable, statusNote,
      adapterRegistered: Boolean(adapter),
      liveSyncConfigured: getMarketplaceAdapter(c.key)?.provider === 'api' ? flipkartConfigured() : false,
      lastSyncAt: getMarketplaceAdapter(c.key)?.provider === 'api' ? syncState?.lastSyncAt ?? null : null,
      lastSyncSummary: getMarketplaceAdapter(c.key)?.provider === 'api' ? syncState?.lastSyncSummary ?? null : null,
    };
  });

  return (
    <SettingsClient
      currentUserId={admin.id}
      initialTab={initialTab}
      notice={notice}
      googleDrive={googleDrive}
      lastUpload={serialize(lastUpload)}
      appConfig={appConfig}
      initial={serialize({
        users, skuRules, companyInfo, categories, colours, integrations,
        website: { webhookPath: '/api/webhooks/orders', secretConfigured: Boolean(process.env.WEBSITE_WEBHOOK_SECRET) },
        logs: logs.map((l) => ({ id: l.id, createdAt: l.createdAt, user: l.user ? { name: l.user.name, email: l.user.email } : null, action: l.action, entityType: l.entityType, entityId: l.entityId, details: l.details })),
        availableAdapters: Object.keys(SHIPPING_ADAPTERS),
        backups: backupRecords.map((record) => record.name),
        backupLocations: Object.fromEntries(backupRecords.map((record) => [record.name, record.locations])),
        flipkartRecent,
        syncStatus: needsIntegrations ? await getMarketplaceSyncStatus() : [],
      })}
    />
  );
}
