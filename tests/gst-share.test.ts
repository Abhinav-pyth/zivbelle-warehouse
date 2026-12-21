import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { GET as listShared } from '@/app/api/share/gst-invoices/route';
import { GET as getSharedFile } from '@/app/api/share/gst-invoices/files/[id]/route';
import { uploadCompanyDocument } from '@/lib/company-documents';
import { createGstShareLink, revokeGstShareLink } from '@/lib/gst-share';
import { resetDatabase, seedBase, type Fixture } from './helpers';

let fx: Fixture;

beforeEach(async () => {
  await resetDatabase();
  fx = await seedBase();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function listRequest(token?: string) {
  const query = token === undefined ? '' : `?token=${encodeURIComponent(token)}`;
  return new Request(`http://127.0.0.1/api/share/gst-invoices${query}`);
}

function fileRequest(id: string, token?: string) {
  const query = token === undefined ? '' : `?token=${encodeURIComponent(token)}`;
  return new Request(`http://127.0.0.1/api/share/gst-invoices/files/${id}${query}`);
}

function context(id: string) {
  return { params: Promise.resolve({ id }) };
}

async function seedDocuments() {
  const gst = await uploadCompanyDocument({
    bytes: Buffer.from('%PDF-1.4 gst invoice test'),
    fileName: 'gst-invoice.pdf',
    title: 'GST Invoice',
    category: 'GST',
  }, fx.admin);
  const legal = await uploadCompanyDocument({
    bytes: Buffer.from('%PDF-1.4 legal test'),
    fileName: 'legal-paper.pdf',
    title: 'Legal Paper',
    category: 'LEGAL',
  }, fx.admin);
  return { gst, legal };
}

describe('GST invoice share links', () => {
  it('lists and serves GST invoices with a valid token and blocks other categories', async () => {
    const { gst, legal } = await seedDocuments();
    const link = await createGstShareLink(fx.admin.id);

    const list = await listShared(listRequest(link.token));
    expect(list.status).toBe(200);
    const body = (await list.json()) as { items: { id: string; title: string }[] };
    expect(body.items.map((item) => item.id)).toEqual([gst.id]);
    expect(body.items.map((item) => item.title)).not.toContain('Legal Paper');

    const file = await getSharedFile(fileRequest(gst.id, link.token), context(gst.id));
    expect(file.status).toBe(200);
    expect(file.headers.get('content-type')).toBe('application/pdf');
    expect(file.headers.get('x-content-type-options')).toBe('nosniff');
    expect(Buffer.from(await file.arrayBuffer()).toString()).toBe('%PDF-1.4 gst invoice test');

    const wrongCategory = await getSharedFile(fileRequest(legal.id, link.token), context(legal.id));
    expect(wrongCategory.status).toBe(404);
    expect(await wrongCategory.json()).toMatchObject({ code: 'DOCUMENT_NOT_FOUND' });
  });

  it('rejects a missing token on the list and file routes', async () => {
    const { gst } = await seedDocuments();
    await createGstShareLink(fx.admin.id);

    const list = await listShared(listRequest());
    expect(list.status).toBe(401);
    expect(await list.json()).toMatchObject({ code: 'INVALID_SHARE_TOKEN' });

    const file = await getSharedFile(fileRequest(gst.id), context(gst.id));
    expect(file.status).toBe(401);
    expect(await file.json()).toMatchObject({ code: 'INVALID_SHARE_TOKEN' });
  });

  it('rejects an unknown token', async () => {
    const { gst } = await seedDocuments();
    await createGstShareLink(fx.admin.id);

    const list = await listShared(listRequest('not-the-right-token'));
    expect(list.status).toBe(401);
    expect(await list.json()).toMatchObject({ code: 'INVALID_SHARE_TOKEN' });

    const file = await getSharedFile(fileRequest(gst.id, 'not-the-right-token'), context(gst.id));
    expect(file.status).toBe(401);
    expect(await file.json()).toMatchObject({ code: 'INVALID_SHARE_TOKEN' });
  });

  it('rejects a revoked token on the list and file routes', async () => {
    const { gst } = await seedDocuments();
    const link = await createGstShareLink(fx.admin.id);
    await revokeGstShareLink(fx.admin.id);

    const list = await listShared(listRequest(link.token));
    expect(list.status).toBe(401);
    expect(await list.json()).toMatchObject({ code: 'INVALID_SHARE_TOKEN' });

    const file = await getSharedFile(fileRequest(gst.id, link.token), context(gst.id));
    expect(file.status).toBe(401);
    expect(await file.json()).toMatchObject({ code: 'INVALID_SHARE_TOKEN' });
  });
});
