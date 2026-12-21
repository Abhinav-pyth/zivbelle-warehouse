import { revalidateTag, unstable_cache } from 'next/cache';

/** Cache tags used to drop saved data after a change. */
export const CACHE_TAGS = {
  appConfig: 'app-config',
  companyInfo: 'company-info',
  skuRules: 'sku-rules',
  categories: 'categories',
  colours: 'colours',
  sizes: 'sizes',
  locations: 'locations',
  suppliers: 'suppliers',
  manufacturers: 'manufacturers',
  channels: 'channels',
  warehouses: 'warehouses',
  dashboard: 'dashboard',
} as const;

/**
 * Cache a read across requests with the Next.js data cache.
 * Falls back to a direct read when called outside a Next.js request (for example in unit tests).
 */
export function cachedRead<T>(key: string, tags: string[], loader: () => Promise<T>, revalidateSeconds = 300): () => Promise<T> {
  return async () => {
    try {
      return await unstable_cache(loader, [key], { tags, revalidate: revalidateSeconds })();
    } catch {
      return loader();
    }
  };
}

/** Drop cached data by tag. Safe to call outside a Next.js request. */
export function dropCache(...tags: string[]) {
  for (const tag of tags) {
    try {
      revalidateTag(tag);
    } catch {
      // Not inside a Next.js request; cached entries expire on their own.
    }
  }
}
