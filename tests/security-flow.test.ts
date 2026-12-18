import { beforeEach, describe, expect, it, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/db';
import { POST as login } from '@/app/api/auth/login/route';
import { resetRateLimits } from '@/lib/rate-limit';
import { resetDatabase } from './helpers';

vi.mock('@/lib/audit', () => ({ auditSafe: vi.fn(async () => undefined) }));

function loginRequest(email: string, password: string) {
  return new Request('http://127.0.0.1/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', host: '127.0.0.1', origin: 'http://127.0.0.1', 'x-forwarded-for': '203.0.113.5' },
    body: JSON.stringify({ email, password }),
  });
}

beforeEach(async () => {
  await resetDatabase();
  await     await resetRateLimits();
  const role = await prisma.role.create({ data: { code: 'ADMIN', name: 'Administrator' } });
  await prisma.user.create({
    data: { name: 'Test Admin', email: 'lock@test.local', passwordHash: bcrypt.hashSync('Correct@12345', 4), roleId: role.id },
  });
});

describe('login protection', () => {
  it('locks an account after 5 failed attempts and unlocks after the lock time', async () => {
    for (let i = 0; i < 5; i += 1) {
      const res = await login(loginRequest('lock@test.local', 'wrong-password'));
      expect(res.status).toBe(401);
    }
    const locked = await login(loginRequest('lock@test.local', 'Correct@12345'));
    expect(locked.status).toBe(429);
    expect(await locked.json()).toMatchObject({ code: 'ACCOUNT_LOCKED' });

    await prisma.user.update({ where: { email: 'lock@test.local' }, data: { lockedUntil: new Date(Date.now() - 1000) } });
    await     await resetRateLimits();
    const ok = await login(loginRequest('lock@test.local', 'Correct@12345'));
    expect(ok.status).toBe(200);
    const user = await prisma.user.findUniqueOrThrow({ where: { email: 'lock@test.local' } });
    expect(user.failedLoginAttempts).toBe(0);
    expect(user.lockedUntil).toBeNull();
  });

  it('resets the failure count after a good sign-in', async () => {
    for (let i = 0; i < 3; i += 1) await login(loginRequest('lock@test.local', 'wrong-password'));
    const ok = await login(loginRequest('lock@test.local', 'Correct@12345'));
    expect(ok.status).toBe(200);
    const user = await prisma.user.findUniqueOrThrow({ where: { email: 'lock@test.local' } });
    expect(user.failedLoginAttempts).toBe(0);
  });
});
