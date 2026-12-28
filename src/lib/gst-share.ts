import { randomBytes, timingSafeEqual } from 'node:crypto';
import { prisma } from './db';
import { auditSafe } from './audit';

export const GST_SHARE_SETTING_KEY = 'gst_share_link';

export interface GstShareLink {
  token: string;
  createdAt: Date;
  createdById: string | null;
}

interface StoredShare {
  token: string;
  createdAt: string;
  createdById: string | null;
}

function appBase(): string {
  return (process.env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
}

export function buildShareUrl(token: string): string {
  return `${appBase()}/share/gst-invoices?token=${encodeURIComponent(token)}`;
}

export async function getGstShareLink(): Promise<GstShareLink | null> {
  const row = await prisma.setting.findUnique({ where: { key: GST_SHARE_SETTING_KEY } });
  if (!row) return null;
  const value = row.value as StoredShare | null;
  if (!value || typeof value.token !== 'string' || !value.token) return null;
  return {
    token: value.token,
    createdAt: new Date(value.createdAt || row.updatedAt),
    createdById: value.createdById ?? null,
  };
}

export async function createGstShareLink(userId: string): Promise<GstShareLink> {
  const token = randomBytes(32).toString('hex');
  const createdAt = new Date();
  const value: StoredShare = { token, createdAt: createdAt.toISOString(), createdById: userId };
  await prisma.setting.upsert({
    where: { key: GST_SHARE_SETTING_KEY },
    create: { key: GST_SHARE_SETTING_KEY, value: value as unknown as object, updatedById: userId },
    update: { value: value as unknown as object, updatedById: userId },
  });
  // On D1 the Prisma adapter writes Date values as text, but seeded Setting rows
  // store updatedAt as epoch milliseconds. Mixed types break Setting reads.
  await prisma.$executeRaw`UPDATE "Setting" SET "updatedAt" = ${Date.now()} WHERE "key" = ${GST_SHARE_SETTING_KEY}`;
  await auditSafe({ userId, action: 'GST_SHARE_LINK_CREATED', entityType: 'GST_SHARE_LINK', entityId: token.slice(0, 8), details: { createdAt: createdAt.toISOString() } });
  return { token, createdAt, createdById: userId };
}

export async function revokeGstShareLink(userId: string | null): Promise<void> {
  await prisma.setting.deleteMany({ where: { key: GST_SHARE_SETTING_KEY } });
  await auditSafe({ userId, action: 'GST_SHARE_LINK_REVOKED', entityType: 'GST_SHARE_LINK' });
}

export async function verifyGstShareToken(token: string | null | undefined): Promise<boolean> {
  if (!token || typeof token !== 'string') return false;
  const link = await getGstShareLink();
  if (!link) return false;
  const a = Buffer.from(link.token);
  const b = Buffer.from(token);
  if (a.length !== b.length) return false;
  try {
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}
