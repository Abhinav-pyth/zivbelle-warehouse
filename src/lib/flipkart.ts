import { Prisma } from '@prisma/client';
import { prisma } from './db';
import { ApiError } from './http';
import { auditSafe } from './audit';
import { createOrder } from './orders';
import type { SessionUser } from './auth';
import {
  attachFlipkartCustomers,
  isAllowedFlipkartUrl,
  mergeFlipkartDrafts,
  normalizeFlipkartSearch,
  normalizeShipmentDetails,
  type FlipkartSearchResponse,
  type FlipkartShipmentDetails,
} from './flipkart-mapping';

export const FLIPKART_SYNC_STATE_KEY = 'flipkart_sync_state';
const SEARCH_STATES = ['APPROVED', 'PACKED', 'READY_TO_DISPATCH'];
const PAGE_SIZE = 20;
const MAX_PAGES = 25;
const DEFAULT_FIRST_SYNC_DAYS = 7;
const MAX_LOOKBACK_DAYS = 30;

export function flipkartConfigured(): boolean {
  return Boolean(process.env.FLIPKART_APP_ID?.trim() && process.env.FLIPKART_APP_SECRET?.trim());
}

function apiBase() {
  const base = (process.env.FLIPKART_API_BASE || 'https://api.flipkart.net').replace(/\/+$/, '');
  try {
    const host = new URL(base).hostname;
    if (host !== 'api.flipkart.net' && !host.endsWith('.flipkart.net')) {
      throw new Error('bad host');
    }
  } catch {
    throw new ApiError(502, 'FLIPKART_API_BASE must point to a *.flipkart.net address.', 'FLIPKART_BAD_CONFIG');
  }
  return base;
}

export interface FlipkartSyncSummary {
  fromDate: string;
  fetched: number;
  created: number;
  existing: number;
  failed: number;
  createdOrders: { orderId: string; orderNumber: string; externalOrderId: string }[];
  errors: { externalOrderId: string; message: string }[];
  lastSyncAt: string;
}

interface StoredSyncState {
  [key: string]: unknown;
  lastSyncAt?: string;
  lastSyncSummary?: string;
  fetched?: number;
  created?: number;
  existing?: number;
  failed?: number;
}

export async function getFlipkartSyncState(): Promise<{ lastSyncAt: string | null; lastSyncSummary: string | null }> {
  const row = await prisma.setting.findUnique({ where: { key: FLIPKART_SYNC_STATE_KEY } });
  const value = (row?.value ?? null) as StoredSyncState | null;
  if (!value?.lastSyncAt) return { lastSyncAt: null, lastSyncSummary: null };
  const summary = value.lastSyncSummary ?? `${value.created ?? 0} new, ${value.existing ?? 0} already in system, ${value.failed ?? 0} failed`;
  return { lastSyncAt: value.lastSyncAt, lastSyncSummary: summary } as { lastSyncAt: string; lastSyncSummary: string };
}

let tokenCache: { token: string; expiresAt: number } | null = null;

async function getAccessToken(): Promise<string> {
  if (tokenCache && tokenCache.expiresAt > Date.now()) return tokenCache.token;
  const appId = process.env.FLIPKART_APP_ID?.trim();
  const appSecret = process.env.FLIPKART_APP_SECRET?.trim();
  if (!appId || !appSecret) throw new ApiError(422, 'Set FLIPKART_APP_ID and FLIPKART_APP_SECRET in the server .env before syncing Flipkart orders.', 'NOT_CONFIGURED');
  const url = `${apiBase()}/oauth-service/oauth/token?grant_type=client_credentials&scope=Seller_Api`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Basic ${Buffer.from(`${appId}:${appSecret}`).toString('base64')}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new ApiError(502, 'Could not reach Flipkart. Check the server internet connection and try again.', 'FLIPKART_UNAVAILABLE');
  }
  const text = await res.text();
  if (!res.ok) {
    throw new ApiError(502, `Flipkart rejected the API credentials (HTTP ${res.status}). Check FLIPKART_APP_ID and FLIPKART_APP_SECRET.`, 'FLIPKART_AUTH_FAILED', { response: text.slice(0, 200) });
  }
  let data: { access_token?: string; expires_in?: number };
  try {
    data = JSON.parse(text) as { access_token?: string; expires_in?: number };
  } catch {
    throw new ApiError(502, 'Flipkart returned an unexpected token response.', 'FLIPKART_BAD_RESPONSE');
  }
  if (!data.access_token) throw new ApiError(502, 'Flipkart did not return an access token.', 'FLIPKART_AUTH_FAILED');
  const ttlSeconds = Number.isFinite(Number(data.expires_in)) && Number(data.expires_in) > 0 ? Number(data.expires_in) : 1800;
  tokenCache = { token: data.access_token, expiresAt: Date.now() + Math.max(60, ttlSeconds - 60) * 1000 };
  return data.access_token;
}

async function flipkartRequest(url: string, init: { method: 'GET' | 'POST'; body?: string }): Promise<unknown> {
  if (!isAllowedFlipkartUrl(url)) throw new ApiError(502, 'Flipkart returned an unexpected API address.', 'FLIPKART_BAD_RESPONSE');
  const token = await getAccessToken();
  let res: Response;
  try {
    res = await fetch(url, {
      method: init.method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: init.body,
      signal: AbortSignal.timeout(25_000),
    });
  } catch {
    throw new ApiError(502, 'Could not reach Flipkart. Check the server internet connection and try again.', 'FLIPKART_UNAVAILABLE');
  }
  const text = await res.text();
  if (res.status === 401) {
    tokenCache = null;
    throw new ApiError(502, 'Flipkart rejected the API token. Check FLIPKART_APP_ID and FLIPKART_APP_SECRET.', 'FLIPKART_AUTH_FAILED');
  }
  if (!res.ok) {
    throw new ApiError(502, `Flipkart API error (HTTP ${res.status}): ${text.slice(0, 300)}`, 'FLIPKART_API_ERROR');
  }
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    throw new ApiError(502, 'Flipkart returned an unexpected response.', 'FLIPKART_BAD_RESPONSE');
  }
}

async function searchFlipkartOrders(fromDate: string) {
  const searchUrl = `${apiBase()}/sellers/v2/orders/search`;
  const body = JSON.stringify({
    filter: { states: SEARCH_STATES, orderDate: { fromDate } },
    pagination: { pageSize: PAGE_SIZE },
    sort: { field: 'orderDate', order: 'asc' },
  });
  const drafts = [];
  let url: string | null = searchUrl;
  let pages = 0;
  while (url && pages < MAX_PAGES) {
    const payload = (await flipkartRequest(url, { method: 'POST', body })) as FlipkartSearchResponse;
    const page = normalizeFlipkartSearch(payload);
    drafts.push(...page.orders);
    pages += 1;
    url = page.hasMore && page.nextPageUrl && isAllowedFlipkartUrl(page.nextPageUrl) ? page.nextPageUrl : null;
  }
  return mergeFlipkartDrafts(drafts);
}

async function fetchShipmentDetails(shipmentIds: string[]): Promise<FlipkartShipmentDetails[]> {
  const details: FlipkartShipmentDetails[] = [];
  for (let i = 0; i < shipmentIds.length; i += PAGE_SIZE) {
    const batch = shipmentIds.slice(i, i + PAGE_SIZE);
    const ids = batch.map((id) => encodeURIComponent(id)).join(',');
    const url = `${apiBase()}/sellers/v3/shipments/${ids}`;
    const payload = await flipkartRequest(url, { method: 'GET' });
    details.push(...normalizeShipmentDetails(payload));
  }
  return details;
}

export async function syncFlipkartOrders(user: SessionUser, opts: { days?: number } = {}): Promise<FlipkartSyncSummary> {
  if (!flipkartConfigured()) {
    throw new ApiError(422, 'Set FLIPKART_APP_ID and FLIPKART_APP_SECRET in the server .env before syncing Flipkart orders.', 'NOT_CONFIGURED');
  }
  const config = await prisma.integrationConfig.findUnique({ where: { key: 'flipkart' } });
  if (!config?.isEnabled) {
    throw new ApiError(503, 'Enable the Flipkart integration in Users & Settings before syncing.', 'INTEGRATION_DISABLED');
  }
  const channel = await prisma.salesChannel.findUnique({ where: { code: 'FLIPKART' } });
  if (!channel || !channel.isActive) {
    throw new ApiError(422, 'The FLIPKART sales channel is missing or inactive.', 'INVALID_CHANNEL');
  }

  const now = new Date();
  const earliest = new Date(now.getTime() - MAX_LOOKBACK_DAYS * 24 * 60 * 60 * 1000);
  let from: Date;
  if (opts.days !== undefined) {
    from = new Date(now.getTime() - opts.days * 24 * 60 * 60 * 1000);
  } else {
    const stateRow = await prisma.setting.findUnique({ where: { key: FLIPKART_SYNC_STATE_KEY } });
    const lastSyncAt = (stateRow?.value as StoredSyncState | null)?.lastSyncAt;
    const parsed = lastSyncAt ? new Date(lastSyncAt) : null;
    if (parsed && !Number.isNaN(parsed.getTime())) {
      // One day overlap catches late orders; duplicates are skipped by externalOrderId.
      from = new Date(parsed.getTime() - 24 * 60 * 60 * 1000);
    } else {
      from = new Date(now.getTime() - DEFAULT_FIRST_SYNC_DAYS * 24 * 60 * 60 * 1000);
    }
  }
  if (from < earliest) from = earliest;
  const fromDate = from.toISOString();

  const drafts = await searchFlipkartOrders(fromDate);
  const existingRows = drafts.length
    ? await prisma.order.findMany({
        where: { channelId: channel.id, externalOrderId: { in: drafts.map((d) => d.externalOrderId) } },
        select: { externalOrderId: true },
      })
    : [];
  const existingSet = new Set(existingRows.map((r) => r.externalOrderId));
  const newDrafts = drafts.filter((d) => !existingSet.has(d.externalOrderId));
  let existing = drafts.length - newDrafts.length;

  const shipmentIds = [...new Set(newDrafts.flatMap((d) => d.shipmentIds))];
  const details = shipmentIds.length ? await fetchShipmentDetails(shipmentIds) : [];
  const attached = attachFlipkartCustomers(newDrafts, details);

  const createdOrders: FlipkartSyncSummary['createdOrders'] = [];
  const errors: FlipkartSyncSummary['errors'] = [];
  for (const { order, customer, error } of attached) {
    if (!customer || error) {
      errors.push({ externalOrderId: order.externalOrderId, message: error ?? 'Delivery address is missing.' });
      continue;
    }
    try {
      const created = await createOrder({
        channelCode: 'FLIPKART',
        externalOrderId: order.externalOrderId,
        orderDate: order.orderDate ?? undefined,
        paymentStatus: order.paymentStatus,
        paymentMethod: order.paymentMethod,
        customer,
        items: order.items,
        shippingCharges: order.shippingCharges ?? 0,
        discount: 0,
        notes: `Flipkart order ${order.externalOrderId}${customer.phone ? '' : ' (phone not shared by Flipkart)'}`,
        idempotencyKey: `flipkart:${order.externalOrderId}`,
        allowMissingPhone: true,
        createdById: user.id,
      });
      createdOrders.push({ orderId: created.id, orderNumber: created.orderNumber, externalOrderId: order.externalOrderId });
    } catch (e) {
      const isDuplicate = (e instanceof ApiError && e.code === 'DUPLICATE_ORDER')
        || (typeof e === 'object' && e !== null && 'code' in e && (e as { code: string }).code === 'P2002');
      if (isDuplicate) {
        existing += 1;
      } else {
        errors.push({ externalOrderId: order.externalOrderId, message: e instanceof Error ? e.message : String(e) });
      }
    }
  }

  const lastSyncAt = new Date().toISOString();
  const failed = errors.length;
  const summary: FlipkartSyncSummary = {
    fromDate,
    fetched: drafts.length,
    created: createdOrders.length,
    existing,
    failed,
    createdOrders,
    errors,
    lastSyncAt,
  };
  const stateValue: StoredSyncState = {
    lastSyncAt,
    lastSyncSummary: `${summary.created} new, ${summary.existing} already in system, ${summary.failed} failed`,
    fetched: summary.fetched,
    created: summary.created,
    existing: summary.existing,
    failed: summary.failed,
  };
  const stateJson = JSON.parse(JSON.stringify(stateValue)) as Prisma.InputJsonValue;
  await prisma.setting.upsert({
    where: { key: FLIPKART_SYNC_STATE_KEY },
    update: { value: stateJson, updatedById: user.id },
    create: { key: FLIPKART_SYNC_STATE_KEY, value: stateJson, updatedById: user.id },
  });
  await auditSafe({
    userId: user.id,
    action: 'FLIPKART_ORDERS_SYNCED',
    entityType: 'INTEGRATION',
    entityId: config.id,
    details: { fromDate, fetched: summary.fetched, created: summary.created, existing: summary.existing, failed: summary.failed },
  });
  return summary;
}
