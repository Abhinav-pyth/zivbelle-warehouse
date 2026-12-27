import { createHash, randomBytes } from 'node:crypto';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import bcrypt from 'bcryptjs';
import { argon2id, argon2Verify } from 'hash-wasm';
import type { RoleCode } from '@prisma/client';
import { prisma } from './db';
import { ApiError, assertSameOrigin } from './http';
import { recordFailedAuth } from './monitoring';
import { can, type PermissionCode } from './permissions';

export const SESSION_COOKIE = 'ziv_session';
const SESSION_TTL_DAYS = Math.min(30, Math.max(1, Number(process.env.SESSION_TTL_DAYS ?? 7) || 7));

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: RoleCode;
  roleName: string;
}

function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

export async function verifyPassword(password: string, hash: string) {
  if (!hash) return false;
  if (hash.startsWith('$argon2')) {
    try {
      return await argon2Verify({ password, hash });
    } catch {
      return false;
    }
  }
  // Legacy bcrypt hashes are still accepted and upgraded on next password change.
  try {
    return await bcrypt.compare(password, hash);
  } catch {
    return false;
  }
}

export async function hashPassword(password: string) {
  // Same argon2id parameters as the earlier @node-rs/argon2 defaults, so existing
  // hashes still verify. hash-wasm is WebAssembly and runs on Node and Workers.
  return argon2id({
    password,
    salt: randomBytes(16),
    parallelism: 1,
    iterations: 2,
    memorySize: 19456,
    hashLength: 32,
    outputType: 'encoded',
  });
}

export function sessionCookieOptions(expiresAt: Date) {
  const secure = process.env.NODE_ENV === 'production' || (process.env.APP_URL ?? '').startsWith('https://');
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure,
    path: '/',
    expires: expiresAt,
  };
}

export async function createSession(userId: string, meta: { ip?: string; userAgent?: string } = {}) {
  const token = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
  await prisma.session.create({
    data: {
      id: hashToken(token),
      userId,
      expiresAt,
      ipAddress: meta.ip?.slice(0, 100),
      userAgent: meta.userAgent?.slice(0, 300),
    },
  });
  return { token, expiresAt };
}

export async function deleteSessionByToken(token: string | undefined | null) {
  if (!token) return;
  await prisma.session.deleteMany({ where: { id: hashToken(token) } });
}

export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = await prisma.session.findUnique({
    where: { id: hashToken(token) },
    include: { user: { include: { role: true } } },
  });
  if (!session || session.expiresAt <= new Date()) {
    if (session) await prisma.session.delete({ where: { id: session.id } }).catch(() => undefined);
    return null;
  }
  const user = session.user;
  if (!user.isActive || user.deletedAt) return null;
  return { id: user.id, name: user.name, email: user.email, role: user.role.code, roleName: user.role.name };
});

export async function requirePageUser(permission?: PermissionCode): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  if (permission && !can(user.role, permission)) redirect('/dashboard?denied=1');
  return user;
}

export async function requirePageAdmin(): Promise<SessionUser> {
  const user = await requirePageUser();
  if (user.role !== 'ADMIN') redirect('/dashboard?denied=1');
  return user;
}

export interface ApiAuthOptions {
  permission?: PermissionCode;
  roles?: RoleCode[];
}

/** Authenticate an API request. Mutating requests receive a same-origin (CSRF) check. */
export async function requireApiUser(request: Request, opts: ApiAuthOptions = {}): Promise<SessionUser> {
  assertSameOrigin(request);
  const user = await getCurrentUser();
  if (!user) { recordFailedAuth('unauthenticated'); throw new ApiError(401, 'You must sign in to continue.', 'UNAUTHENTICATED'); }
  if (opts.roles && !opts.roles.includes(user.role)) { recordFailedAuth('forbidden_role'); throw new ApiError(403, 'You do not have permission to perform this action.', 'FORBIDDEN'); }
  if (opts.permission && !can(user.role, opts.permission)) { recordFailedAuth('forbidden_permission'); throw new ApiError(403, 'You do not have permission to perform this action.', 'FORBIDDEN'); }
  return user;
}

/** For server components that query data directly. */
export function assertPermission(user: SessionUser, permission: PermissionCode) {
  if (!can(user.role, permission)) throw new ApiError(403, 'You do not have permission to perform this action.', 'FORBIDDEN');
}
