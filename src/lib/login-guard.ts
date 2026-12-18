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
