/** Cloudflare Workers KV access for cross-request caching (app config, company info). */

type KvNamespaceLike = {
  get: (key: string, type?: 'text' | 'json') => Promise<unknown>;
  put: (key: string, value: string, options?: { expirationTtl?: number }) => Promise<void>;
  delete: (key: string) => Promise<void>;
};

export async function getKvBinding(): Promise<KvNamespaceLike | null> {
  try {
    const mod = await import('@opennextjs/cloudflare');
    const ctx = (mod as any).getCloudflareContext?.({ async: false });
    const binding = ctx?.env?.KV;
    if (binding && typeof binding.get === 'function' && typeof binding.put === 'function') {
      return binding as KvNamespaceLike;
    }
    return null;
  } catch {
    return null;
  }
}

export async function kvGetJson<T>(key: string): Promise<T | null> {
  const kv = await getKvBinding();
  if (!kv) return null;
  try {
    const value = await kv.get(key, 'json');
    if (value && typeof value === 'object') return value as T;
    if (typeof value === 'string') {
      try { return JSON.parse(value) as T; } catch { return null; }
    }
    return null;
  } catch {
    return null;
  }
}

export async function kvSetJson(key: string, value: unknown, ttlSeconds = 300): Promise<void> {
  const kv = await getKvBinding();
  if (!kv) return;
  try {
    await kv.put(key, JSON.stringify(value), { expirationTtl: Math.max(60, ttlSeconds) });
  } catch {
    // KV is a cache; failures are non-fatal.
  }
}

export async function kvDelete(key: string): Promise<void> {
  const kv = await getKvBinding();
  if (!kv) return;
  try {
    await kv.delete(key);
  } catch {
    // Best effort.
  }
}