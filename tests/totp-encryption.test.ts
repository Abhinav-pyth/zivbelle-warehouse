import { beforeEach, describe, expect, it, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/db';
import { resetDatabase } from './helpers';
import { POST as setup } from '@/app/api/auth/2fa/setup/route';
import { POST as verifySetup } from '@/app/api/auth/2fa/verify-setup/route';
import { totpCode, decryptTotpSecret } from '@/lib/totp';

vi.mock('@/lib/audit', () => ({ auditSafe: vi.fn(async () => undefined) }));
vi.mock('@/lib/auth', () => ({
  requireApiUser: vi.fn(async () => ({ id: 'test-user', role: 'ADMIN' })),
}));

beforeEach(async () => {
  await resetDatabase();
  const role = await prisma.role.create({ data: { code: 'ADMIN', name: 'Administrator' } });
  await prisma.user.create({
    data: { id: 'test-user', name: 'Test Admin', email: 'admin@test.local', passwordHash: bcrypt.hashSync('Test@12345', 4), roleId: role.id },
  });
});

describe('TOTP secret encryption at rest', () => {
  it('stores an encrypted secret and verifies a generated code', async () => {
    const setupRes = await setup(new Request('http://127.0.0.1/api/auth/2fa/setup', { method: 'POST', headers: { host: '127.0.0.1', origin: 'http://127.0.0.1' } }));
    expect(setupRes.status).toBe(200);
    const setupBody = await setupRes.json();
    const secret = setupBody.secret as string;
    expect(secret).toBeTruthy();

    const dbUser = await prisma.user.findUniqueOrThrow({ where: { email: 'admin@test.local' } });
    expect(dbUser.totpSecret).toBeTruthy();
    expect(dbUser.totpSecret).not.toBe(secret);
    expect(dbUser.totpSecret!.startsWith('enc:v1:')).toBe(true);
    expect(decryptTotpSecret(dbUser.totpSecret!)).toBe(secret);

    const code = totpCode(secret);
    const verifyRes = await verifySetup(new Request('http://127.0.0.1/api/auth/2fa/verify-setup', {
      method: 'POST',
      headers: { 'content-type': 'application/json', host: '127.0.0.1', origin: 'http://127.0.0.1' },
      body: JSON.stringify({ code }),
    }));
    expect(verifyRes.status).toBe(200);
    const verifyBody = await verifyRes.json();
    expect(Array.isArray(verifyBody.recoveryCodes)).toBe(true);
  });
});