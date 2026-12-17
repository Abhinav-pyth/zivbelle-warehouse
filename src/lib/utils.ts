import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatCurrency(value: number | string | null | undefined) {
  const n = Number(value ?? 0);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(Number.isFinite(n) ? n : 0);
}

export function formatDate(value: Date | string | null | undefined, withTime = false) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit', hour12: true } : {}),
  });
}

export function toDateInput(d: Date) {
  return d.toISOString().slice(0, 10);
}

export function startOfDay(value = new Date()) {
  const d = new Date(value);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function endOfDay(value = new Date()) {
  const d = new Date(value);
  d.setHours(23, 59, 59, 999);
  return d;
}

export type Serialized<T> = T extends Date
  ? string
  : T extends { toNumber: () => number }
    ? number
    : T extends (infer U)[]
      ? Serialized<U>[]
      : T extends object
        ? { [K in keyof T]: Serialized<T[K]> }
        : T;

/** Convert Prisma Decimal / Date values to plain JSON-safe values (Decimal to number, Date to ISO string). */
export function serialize<T>(value: T): Serialized<T> {
  return JSON.parse(
    JSON.stringify(value, (_key, v) => {
      if (v && typeof v === 'object' && typeof (v as { toNumber?: unknown }).toNumber === 'function') {
        return (v as { toNumber: () => number }).toNumber();
      }
      return v;
    }),
  ) as Serialized<T>;
}

export function slugSafeFileName(name: string) {
  return name.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/-+/g, '-');
}
