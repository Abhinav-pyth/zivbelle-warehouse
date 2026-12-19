import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/db';
import { POST as loginRoute } from '@/app/api/auth/login/route';
import { POST as logoutRoute } from '@/app/api/auth/logout/route';
import { POST as adjustmentRoute } from '@/app/api/inventory/adjustment/route';
import { POST as locationTransferRoute } from '@/app/api/inventory/location-transfer/route';
import { GET as movementsRoute } from '@/app/api/inventory/movements/route';
import { GET as inventoryRoute } from '@/app/api/inventory/route';
import { resetRateLimits } from '@/lib/rate-limit';
import { createTestProduct, resetDatabase, seedBase, type Fixture } from './helpers';

const cookieJar = vi.hoisted(() => new Map<string, string>());

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (cookieJar.has(name) ? { name, value: cookieJar.get(name)! } : undefined),
  }),
}));

const BASE = 'http://127.0.0.1';
const HEADERS = {
  'content-type': 'application/json',
  host: '127.0.0.1',
  origin: BASE,
  'x-forwarded-for': '203.0.113.9',
};

let fx: Fixture;

beforeEach(async () => {
  await resetDatabase();
  await resetRateLimits();
  fx = await seedBase();
  cookieJar.clear();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function post(path: string, body: unknown) {
  return new Request(`${BASE}${path}`, { method: 'POST', headers: HEADERS, body: JSON.stringify(body) });
}

function get(path: string) {
  return new Request(`${BASE}${path}`, { headers: HEADERS });
}

/** Signs in through the real login route and stores the session cookie in the test jar. */
async function signIn(email: string, password = 'Test@12345') {
  const response = await loginRoute(post('/api/auth/login', { email, password }));
  expect(response.status).toBe(200);
  const header = response.headers.get('set-cookie') ?? '';
  const token = /ziv_session=([^;]+)/.exec(header)?.[1];
  expect(token).toBeTruthy();
  cookieJar.set('ziv_session', token!);
}

/** Creates one stocked variant and a second warehouse location for transfers. */
async function seedStockedVariant(openingStock: number) {
  const { variants } = await createTestProduct(fx, { variants: [{ colour: 'Black', size: 'UK 5', openingStock }] });
  const destination = await prisma.warehouseLocation.create({
    data: { warehouseId: fx.warehouseId, code: 'B2', description: 'Rack B2' },
  });
  return { variant: variants[0], destination };
}

describe('critical flow: sign in, adjust stock, transfer location, read movements', () => {
  it('runs the full admin inventory flow through the API routes', async () => {
    const { variant, destination } = await seedStockedVariant(10);

    // 1. Sign in as admin.
    await signIn('admin@test.local');

    // 2. Adjust stock up by 5.
    const adjustment = await adjustmentRoute(post('/api/inventory/adjustment', {
      variantId: variant.id,
      quantityDelta: 5,
      reason: 'E2E stock correction',
      idempotencyKey: 'e2e-adjust-1',
    }));
    expect(adjustment.status).toBe(201);
    const adjusted = (await adjustment.json()) as { movement: { type: string; onHandDelta: number } };
    expect(adjusted.movement.type).toBe('ADJUSTMENT');
    expect(adjusted.movement.onHandDelta).toBe(5);

    // 3. Move the stock to a new location.
    const transfer = await locationTransferRoute(post('/api/inventory/location-transfer', {
      variantId: variant.id,
      toLocationId: destination.id,
      reason: 'E2E move to rack B2',
      idempotencyKey: 'e2e-transfer-1',
    }));
    expect(transfer.status).toBe(201);
    const moved = (await transfer.json()) as { movement: { type: string; toLocationId: string; quantity: number } };
    expect(moved.movement.type).toBe('TRANSFER');
    expect(moved.movement.toLocationId).toBe(destination.id);
    expect(moved.movement.quantity).toBe(15);

    // 4. Both stock changes are visible in the movement ledger.
    const ledger = await movementsRoute(get(`/api/inventory/movements?variantId=${variant.id}&type=ADJUSTMENT,TRANSFER`));
    expect(ledger.status).toBe(200);
    const ledgerBody = (await ledger.json()) as { total: number; items: { type: string }[] };
    expect(ledgerBody.total).toBe(2);
    expect(ledgerBody.items.map((item) => item.type).sort()).toEqual(['ADJUSTMENT', 'TRANSFER']);

    // 5. The inventory list shows the new quantity and location.
    const inventory = await inventoryRoute(get(`/api/inventory?search=${encodeURIComponent(variant.sku)}`));
    expect(inventory.status).toBe(200);
    const inventoryBody = (await inventory.json()) as { items: { sku: string; onHand: number; location: string | null }[] };
    const row = inventoryBody.items.find((item) => item.sku === variant.sku);
    expect(row).toMatchObject({ sku: variant.sku, onHand: 15, location: 'WH1 / B2' });
  });
});

describe('critical flow: access control and session boundaries', () => {
  it('blocks unauthenticated requests, non-admin adjustments, and requests after sign-out', async () => {
    const { variant, destination } = await seedStockedVariant(5);

    // No session cookie: read and write are rejected.
    const anonymous = await inventoryRoute(get('/api/inventory'));
    expect(anonymous.status).toBe(401);
    expect(await anonymous.json()).toMatchObject({ code: 'UNAUTHENTICATED' });

    // Warehouse staff cannot adjust stock or transfer locations.
    await signIn('staff@test.local');
    const staffAdjust = await adjustmentRoute(post('/api/inventory/adjustment', {
      variantId: variant.id,
      quantityDelta: 1,
      reason: 'Should be blocked',
    }));
    expect(staffAdjust.status).toBe(403);
    expect(await staffAdjust.json()).toMatchObject({ code: 'FORBIDDEN' });

    const staffTransfer = await locationTransferRoute(post('/api/inventory/location-transfer', {
      variantId: variant.id,
      toLocationId: destination.id,
      reason: 'Should be blocked',
    }));
    expect(staffTransfer.status).toBe(403);

    // A stocked quantity is unchanged after the rejected calls.
    const balance = await prisma.inventoryBalance.findUniqueOrThrow({ where: { variantId: variant.id } });
    expect(balance.onHand).toBe(5);

    // Admin signs in, then signs out. The old session must stop working.
    await signIn('admin@test.local');
    const logout = await logoutRoute(post('/api/auth/logout', {}));
    expect(logout.status).toBe(200);
    const afterLogout = await inventoryRoute(get('/api/inventory'));
    expect(afterLogout.status).toBe(401);
    expect(await afterLogout.json()).toMatchObject({ code: 'UNAUTHENTICATED' });
  });
});
