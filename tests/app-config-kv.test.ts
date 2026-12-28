import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/db';
import { getAppConfig, saveAppConfig, resetAppConfig } from '@/lib/app-config-server';
import { getCompanyInfo } from '@/lib/app-config-server';
import { resetDatabase, seedBase, type Fixture } from './helpers';

const kvState = vi.hoisted(() => {
  const store = new Map<string, unknown>();
  const counters = { get: 0, set: 0, del: 0 };
  const api = {
    getKvBinding: async () => ({ get: async () => null, put: async () => {}, delete: async () => {} }),
    kvGetJson: async (key: string) => {
      counters.get += 1;
      return store.has(key) ? store.get(key) : null;
    },
    kvSetJson: async (key: string, value: unknown, _ttl?: number) => {
      counters.set += 1;
      store.set(key, value);
    },
    kvDelete: async (key: string) => {
      counters.del += 1;
      store.delete(key);
    },
  };
  return {
    store,
    counters,
    api,
    reset: () => {
      store.clear();
      counters.get = 0;
      counters.set = 0;
      counters.del = 0;
    },
  };
});

vi.mock('@/lib/kv', () => kvState.api);

let fx: Fixture;

beforeEach(async () => {
  kvState.reset();
  await resetDatabase();
  fx = await seedBase();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('app config KV cache', () => {
  it('cache miss: loads from D1 and stores an entry in KV', async () => {
    const cfg = await getAppConfig();
    expect(cfg.appName).toBe('Zivbelle Inventory Manager');
    expect(kvState.store.has('app_config')).toBe(true);
    const entry = kvState.store.get('app_config') as { marker: number | null; data: { appName: string } };
    expect(entry.data.appName).toBe('Zivbelle Inventory Manager');
    expect(kvState.counters.set).toBe(1);
  });

  it('cache hit: returns cached data without rebuilding', async () => {
    const first = await getAppConfig();
    const setsBefore = kvState.counters.set;
    const second = await getAppConfig();
    expect(second.appName).toBe(first.appName);
    // No new KV write on a hit.
    expect(kvState.counters.set).toBe(setsBefore);
  });

  it('save invalidation: saveAppConfig updates D1 and clears KV; next read reloads', async () => {
    const base = await getAppConfig();
    const saved = await saveAppConfig({ ...base, appName: 'Saved App' } as any, fx.admin.id);
    expect(saved.appName).toBe('Saved App');
    expect(kvState.store.has('app_config')).toBe(false);
    const reloaded = await getAppConfig();
    expect(reloaded.appName).toBe('Saved App');
    expect(kvState.store.has('app_config')).toBe(true);
  });

  it('reset invalidation: resetAppConfig clears KV and reloads from file/env', async () => {
    const base = await getAppConfig();
    await saveAppConfig({ ...base, appName: 'Saved App' } as any, fx.admin.id);
    await resetAppConfig();
    const reloaded = await getAppConfig();
    expect(reloaded.appName).toBe('Zivbelle Inventory Manager');
    const entry = kvState.store.get('app_config') as { marker: number | null; data: { appName: string } };
    expect(entry.marker).toBeNull();
  });

  it('direct database change: a stale KV entry is invalidated by the updatedAt marker', async () => {
    const first = await getAppConfig();
    expect(first.appName).toBe('Zivbelle Inventory Manager');
    // Simulate a direct database change bypassing saveAppConfig.
    await prisma.setting.upsert({
      where: { key: 'app_config' },
      create: { key: 'app_config', value: { appName: 'Direct DB App' } as any, updatedById: fx.admin.id },
      update: { value: { appName: 'Direct DB App' } as any, updatedById: fx.admin.id },
    });
    const second = await getAppConfig();
    expect(second.appName).toBe('Direct DB App');
    const entry = kvState.store.get('app_config') as { marker: number | null; data: { appName: string } };
    expect(entry.data.appName).toBe('Direct DB App');
  });
});

describe('company info KV cache', () => {
  it('cache miss: loads from D1 and stores an entry in KV', async () => {
    const info = await getCompanyInfo();
    expect(info.name).toBe('ZIVBELLE LIFESTYLE PRIVATE LIMITED');
    expect(kvState.store.has('company_info')).toBe(true);
    const entry = kvState.store.get('company_info') as { marker: number | null; data: { name: string } };
    expect(entry.data.name).toBe('ZIVBELLE LIFESTYLE PRIVATE LIMITED');
  });

  it('cache hit: returns cached data without rebuilding', async () => {
    const first = await getCompanyInfo();
    const setsBefore = kvState.counters.set;
    const second = await getCompanyInfo();
    expect(second.name).toBe(first.name);
    expect(kvState.counters.set).toBe(setsBefore);
  });

  it('direct database change: a stale KV entry is invalidated by the updatedAt marker', async () => {
    const first = await getCompanyInfo();
    expect(first.name).toBe('ZIVBELLE LIFESTYLE PRIVATE LIMITED');
    await prisma.setting.upsert({
      where: { key: 'company_info' },
      create: { key: 'company_info', value: { name: 'Direct DB Company' } as any, updatedById: fx.admin.id },
      update: { value: { name: 'Direct DB Company' } as any, updatedById: fx.admin.id },
    });
    const second = await getCompanyInfo();
    expect(second.name).toBe('Direct DB Company');
    const entry = kvState.store.get('company_info') as { marker: number | null; data: { name: string } };
    expect(entry.data.name).toBe('Direct DB Company');
  });
});
