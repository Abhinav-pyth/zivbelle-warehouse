import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/db';
import { GET } from '@/app/api/files/[id]/route';
import { createFileAsset } from '@/lib/file-assets';
import { resetDatabase } from './helpers';

vi.mock('@/lib/auth', () => ({
  requireApiUser: vi.fn(async () => ({ id: 'test-user', role: 'ADMIN' })),
}));

function context(id: string) {
  return { params: Promise.resolve({ id }) };
}

const rawBytes = Uint8Array.from({ length: 100 }, () => 7);

beforeEach(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('file asset route', () => {
  it('stores compressed bytes and returns the file with cache headers', async () => {
    const asset = await createFileAsset({
      fileName: 'photo-route-1.webp',
      mimeType: 'image/webp',
      data: rawBytes,
    });
    const stored = await prisma.fileAsset.findUniqueOrThrow({ where: { id: asset.id } });

    expect(stored.encoding).toBe('gzip');
    expect(stored.sizeBytes).toBe(rawBytes.byteLength);
    expect(stored.data!.byteLength).toBeLessThan(rawBytes.byteLength);

    const response = await GET(new Request(`http://127.0.0.1/api/files/${asset.id}`), context(asset.id));

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/webp');
    expect(response.headers.get('content-length')).toBe(String(rawBytes.byteLength));
    expect(response.headers.get('etag')).toBe(`"${asset.id}"`);
    expect(response.headers.get('cache-control')).toBe('private, max-age=31536000, immutable');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('content-disposition')).toContain('photo-route-1.webp');
    expect(Array.from(new Uint8Array(await response.arrayBuffer()))).toEqual(Array.from(rawBytes));
  });

  it('returns old uncompressed rows as-is', async () => {
    const asset = await prisma.fileAsset.create({
      data: { fileName: 'legacy.webp', mimeType: 'image/webp', sizeBytes: 4, data: Uint8Array.from([1, 2, 3, 4]) },
    });

    const response = await GET(new Request(`http://127.0.0.1/api/files/${asset.id}`), context(asset.id));

    expect(response.status).toBe(200);
    expect(Array.from(new Uint8Array(await response.arrayBuffer()))).toEqual([1, 2, 3, 4]);
  });

  it('returns 304 when If-None-Match matches the file id', async () => {
    const asset = await createFileAsset({
      fileName: 'photo-route-2.webp',
      mimeType: 'image/webp',
      data: Uint8Array.from([1, 2, 3, 4]),
    });

    const response = await GET(
      new Request(`http://127.0.0.1/api/files/${asset.id}`, {
        headers: { 'if-none-match': `"${asset.id}"` },
      }),
      context(asset.id),
    );

    expect(response.status).toBe(304);
    expect(response.headers.get('etag')).toBe(`"${asset.id}"`);
    expect(response.headers.get('cache-control')).toBe('private, max-age=31536000, immutable');
    expect((await response.arrayBuffer()).byteLength).toBe(0);
  });

  it('returns 404 when the file does not exist', async () => {
    const response = await GET(new Request('http://127.0.0.1/api/files/missing'), context('missing'));

    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control')).toBeNull();
    expect(await response.json()).toMatchObject({ code: 'NOT_FOUND' });
  });
});
