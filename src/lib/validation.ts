import { z } from 'zod';

export const PHONE_ERROR = 'Enter a valid phone number with 6 to 15 digits.';
export const INDIAN_MOBILE_ERROR = 'Enter a valid 10-digit Indian mobile number, for example 9876543210.';
export const EMAIL_ERROR = 'Enter a valid email address, for example name@example.com.';
export const PINCODE_ERROR = 'Enter a valid 6-digit PIN code.';
export const GSTIN_ERROR = 'Enter a valid 15-character GSTIN, for example 23AABCS1234F1Z5.';

const PHONE_CHARS = /^[0-9+\-\s()]+$/;
const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const INDIAN_MOBILE_PATTERN = /^[6-9]\d{9}$/;
const PINCODE_PATTERN = /^\d{6}$/;

/** Phone number: digits, spaces, +, - or brackets, with 6 to 15 digits. */
export function isValidPhone(value: string): boolean {
  const text = value.trim();
  if (text.length === 0 || text.length > 25) return false;
  if (!PHONE_CHARS.test(text)) return false;
  const digits = text.replace(/\D/g, '');
  return digits.length >= 6 && digits.length <= 15;
}

/**
 * Normalise an Indian number to its 10-digit form.
 * Removes spaces, dashes, brackets and the +91 / 91 / 0 prefix.
 */
export function normalizeIndianPhone(value: string | null | undefined): string {
  let digits = String(value ?? '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return digits;
}

/** Indian mobile number: exactly 10 digits after normalisation, starting with 6 to 9. */
export function isValidIndianMobile(value: string): boolean {
  const text = String(value ?? '').trim();
  if (text.length === 0 || text.length > 25) return false;
  if (!PHONE_CHARS.test(text)) return false;
  return INDIAN_MOBILE_PATTERN.test(normalizeIndianPhone(text));
}

/** Email format check. Empty strings are handled by the callers that allow empty values. */
export function isValidEmail(value: string): boolean {
  const text = String(value ?? '').trim();
  if (text.length === 0 || text.length > 200) return false;
  return EMAIL_PATTERN.test(text);
}

/** Indian PIN code: exactly 6 digits. */
export function isValidPinCode(value: string): boolean {
  return PINCODE_PATTERN.test(String(value ?? '').trim());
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

/** Optional Indian mobile field. Saved as 10 digits. Empty, null and undefined stay allowed. */
export const indianMobileField = z
  .string()
  .trim()
  .max(25, 'Phone number is too long.')
  .refine((v) => v === '' || isValidIndianMobile(v), { message: INDIAN_MOBILE_ERROR })
  .transform((v) => (v === '' ? '' : normalizeIndianPhone(v)))
  .nullable()
  .optional();

/** Optional email field with a clear message. Empty, null and undefined stay allowed. */
export const emailField = z
  .string()
  .trim()
  .max(200, 'Email address is too long.')
  .refine((v) => v === '' || isValidEmail(v), { message: EMAIL_ERROR })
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

/** Required Indian mobile field. Saved as 10 digits. */
export const requiredIndianMobileField = z
  .string()
  .trim()
  .min(1, 'Mobile number is required.')
  .max(25, 'Phone number is too long.')
  .refine(isValidIndianMobile, { message: INDIAN_MOBILE_ERROR })
  .transform(normalizeIndianPhone);

/** Required pincode field: exactly 6 digits. */
export const pincodeField = z
  .string()
  .trim()
  .refine(isValidPinCode, { message: PINCODE_ERROR });

/** Required email field. */
export const requiredEmailField = z
  .string()
  .trim()
  .min(1, 'Email address is required.')
  .max(200, 'Email address is too long.')
  .refine(isValidEmail, { message: EMAIL_ERROR });

/** Validate a list of API error details and return a map of field -> first message. */
export function fieldErrorMap(details: unknown): Record<string, string> {
  const map: Record<string, string> = {};
  if (!Array.isArray(details)) return map;
  for (const item of details) {
    if (!item || typeof item !== 'object') continue;
    const { path, message } = item as { path?: unknown; message?: unknown };
    if (typeof path !== 'string' || typeof message !== 'string' || !path) continue;
    if (!map[path]) map[path] = message;
  }
  return map;
}
