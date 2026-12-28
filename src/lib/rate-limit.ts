import { ApiError } from './http';
import { prisma } from './db';

/** Database-backed fixed-window rate limiter. Works across serverless instances. */
export async function rateLimit(key: string, limit: number, windowMs: number) {
  const resetAt = new Date(Date.now() + windowMs);
  const rows = await prisma.$queryRaw<Array<{ count: number; resetAt: Date }>>`
    INSERT INTO "RateLimitBucket" ("key", "count", "resetAt", "updatedAt")
    VALUES (${key}, 1, ${resetAt}, CURRENT_TIMESTAMP)
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN "RateLimitBucket"."resetAt" <= CURRENT_TIMESTAMP THEN 1 ELSE "RateLimitBucket"."count" + 1 END,
      "resetAt" = CASE WHEN "RateLimitBucket"."resetAt" <= CURRENT_TIMESTAMP THEN ${resetAt} ELSE "RateLimitBucket"."resetAt" END,
      "updatedAt" = CURRENT_TIMESTAMP
    RETURNING "count", "resetAt"
  `;
  const bucket = rows[0];
  if (bucket && bucket.count > limit) {
    throw new ApiError(429, 'Too many requests. Please wait and try again.', 'RATE_LIMITED');
  }
}

export async function resetRateLimits() {
  await prisma.$executeRaw`DELETE FROM "RateLimitBucket"`;
}

export const MAX_FAILED_LOGINS = 5;
export const LOCKOUT_MINUTES = 15;

export function isLocked(lockedUntil: Date | null | undefined, now = new Date()) {
  return !!lockedUntil && lockedUntil.getTime() > now.getTime();
}

export function nextLockState(currentFailed: number, now = new Date()) {
  const attempts = currentFailed + 1;
  if (attempts >= MAX_FAILED_LOGINS) {
    return {
      failedLoginAttempts: 0,
      lockedUntil: new Date(now.getTime() + LOCKOUT_MINUTES * 60 * 1000),
    };
  }
  return { failedLoginAttempts: attempts, lockedUntil: null };
}

export function lockMessage(lockedUntil: Date) {
  const minutes = Math.max(1, Math.ceil((lockedUntil.getTime() - Date.now()) / 60000));
  return `Too many failed sign-in attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`;
}