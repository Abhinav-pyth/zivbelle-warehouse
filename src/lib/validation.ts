import { z } from 'zod';

export const PHONE_ERROR = 'Enter a valid phone number with 6 to 15 digits.';
export const GSTIN_ERROR = 'Enter a valid 15-character GSTIN, for example 23AABCS1234F1Z5.';

const PHONE_CHARS = /^[0-9+\-\s()]+$/;
const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** Phone number: digits, spaces, +, - or brackets, with 6 to 15 digits. */
export function isValidPhone(value: string): boolean {
  const text = value.trim();
  if (text.length === 0 || text.length > 25) return false;
  if (!PHONE_CHARS.test(text)) return false;
  const digits = text.replace(/\D/g, '');
  return digits.length >= 6 && digits.length <= 15;
}

/** Indian GSTIN: 2-digit state code, PAN, entity code, Z and checksum. */
export function isValidGstin(value: string): boolean {
  return GSTIN_PATTERN.test(value.trim().toUpperCase());
}

/** Optional phone field. Empty string and null stay allowed for old records. */
export const phoneField = z
  .string()
  .trim()
  .max(25, 'Phone number is too long.')
  .refine((v) => v === '' || isValidPhone(v), { message: PHONE_ERROR })
  .nullable()
  .optional();

/** Optional GSTIN field. Saved in upper case. Empty string and null stay allowed. */
export const gstinField = z
  .string()
  .trim()
  .max(20, 'GSTIN is too long.')
  .transform((v) => v.toUpperCase())
  .refine((v) => v === '' || isValidGstin(v), { message: GSTIN_ERROR })
  .nullable()
  .optional();
