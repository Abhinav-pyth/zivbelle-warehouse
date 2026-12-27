/**
 * Image resizing helper.
 *
 * Node servers use the native `sharp` package. Cloudflare Workers cannot load
 * native modules, so the dynamic loader returns null there and the callers
 * store the original bytes instead of a resized copy.
 */
export interface SharpPipeline {
  rotate: () => SharpPipeline;
  resize: (options: {
    width?: number;
    height?: number;
    fit?: 'inside' | 'cover' | 'contain' | 'fill' | 'outside';
    withoutEnlargement?: boolean;
  }) => SharpPipeline;
  webp: (options?: { quality?: number }) => SharpPipeline;
  png: () => SharpPipeline;
  composite: (items: Array<{ input: Buffer | Uint8Array; gravity?: string }>) => SharpPipeline;
  toBuffer: () => Promise<Buffer>;
}

export type SharpFactory = (input: Buffer | Uint8Array) => SharpPipeline;

let sharpPromise: Promise<SharpFactory | null> | null = null;

/** Load sharp when it is available at runtime; returns null on Cloudflare Workers. */
export function loadSharp(): Promise<SharpFactory | null> {
  if (!sharpPromise) {
    sharpPromise = import(/* webpackIgnore: true */ 'sharp')
      .then((mod) => ((mod.default ?? mod) as unknown as SharpFactory))
      .catch(() => null);
  }
  return sharpPromise;
}

const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'application/pdf': 'pdf',
};

export function extensionForMime(mimeType: string, fallback = 'bin') {
  return EXT_BY_MIME[mimeType] ?? fallback;
}
