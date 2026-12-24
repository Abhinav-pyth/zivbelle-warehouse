/** Structured return reasons. This file has no server-only imports. */

export const RETURN_REASON_CODES = [
  { code: 'SIZE_TOO_SMALL', label: 'Size too small' },
  { code: 'SIZE_TOO_LARGE', label: 'Size too large' },
  { code: 'FIT_ISSUE', label: 'Width or fit problem' },
  { code: 'WRONG_ITEM', label: 'Wrong item sent' },
  { code: 'DAMAGED_IN_TRANSIT', label: 'Damaged in transit' },
  { code: 'QUALITY_DEFECT', label: 'Quality defect' },
  { code: 'COLOUR_DIFFERENT', label: 'Colour different' },
  { code: 'CHANGED_MIND', label: 'Changed mind' },
  { code: 'LATE_DELIVERY', label: 'Late delivery' },
  { code: 'OTHER', label: 'Other' },
] as const;

export type ReturnReasonCode = (typeof RETURN_REASON_CODES)[number]['code'];

export const RETURN_REASON_CODE_VALUES = RETURN_REASON_CODES.map((r) => r.code) as [ReturnReasonCode, ...ReturnReasonCode[]];

const LABELS: Record<string, string> = Object.fromEntries(RETURN_REASON_CODES.map((r) => [r.code, r.label]));

export function isReturnReasonCode(value: unknown): value is ReturnReasonCode {
  return typeof value === 'string' && value in LABELS;
}

/** Label for a reason code. Returns null for old returns with no code (not classified). */
export function returnReasonLabel(code?: string | null): string | null {
  if (!code || !isReturnReasonCode(code)) return null;
  return LABELS[code];
}

/** Readable reason text stored on the return, for example "Size too small: Left shoe tight". */
export function buildReturnReason(code: ReturnReasonCode, note?: string | null): string {
  const label = LABELS[code];
  const text = (note ?? '').trim();
  return (text ? `${label}: ${text}` : label).slice(0, 500);
}
