export interface SkuSettings {
  prefix: string;
  separator: string;
  categoryCodes: Record<string, string>;
  colourCodes: Record<string, string>;
  sizePad: number;
}

export const DEFAULT_SKU_SETTINGS: SkuSettings = {
  prefix: 'ZB',
  separator: '-',
  categoryCodes: {
    Flats: 'FL',
    Sandals: 'SA',
    Heels: 'HE',
    Sneakers: 'SN',
    Other: 'OT',
  },
  colourCodes: {
    Black: 'BLK',
    Beige: 'BEG',
    Tan: 'TAN',
    White: 'WHT',
    Pink: 'PNK',
    Olive: 'OLV',
    Grey: 'GRY',
    Brown: 'BRN',
    Blue: 'BLU',
    Red: 'RED',
    Maroon: 'MAR',
    Gold: 'GLD',
    Silver: 'SLV',
    Multi: 'MLT',
    Cream: 'CRM',
    Navy: 'NVY',
  },
  sizePad: 2,
};

export class SkuError extends Error {
  code: string;
  constructor(message: string, code = 'SKU_ERROR') {
    super(message);
    this.code = code;
  }
}

export function mergeSkuSettings(value: unknown): SkuSettings {
  const raw = (value && typeof value === 'object' ? value : {}) as Partial<SkuSettings>;
  return {
    prefix: sanitizeToken(raw.prefix ?? DEFAULT_SKU_SETTINGS.prefix, 'prefix') || 'ZB',
    separator: typeof raw.separator === 'string' && [1, 2, 3].includes(raw.separator.length) ? raw.separator : '-',
    categoryCodes: { ...DEFAULT_SKU_SETTINGS.categoryCodes, ...(raw.categoryCodes ?? {}) },
    colourCodes: { ...DEFAULT_SKU_SETTINGS.colourCodes, ...(raw.colourCodes ?? {}) },
    sizePad: Math.min(4, Math.max(1, Math.trunc(Number(raw.sizePad ?? 2)) || 2)),
  };
}

function sanitizeToken(value: string, label: string) {
  const token = String(value ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (!token) throw new SkuError(`Missing SKU ${label} code.`);
  return token;
}

export function categoryToken(categoryName: string, categoryCode: string | undefined, settings: SkuSettings) {
  const name = categoryName.trim().toLowerCase();
  for (const [key, val] of Object.entries(settings.categoryCodes)) {
    if (key.toLowerCase() === name && val) return sanitizeToken(val, 'category');
  }
  return sanitizeToken(categoryCode || categoryName.slice(0, 2), 'category');
}

export function colourToken(colourName: string, colourCode: string | undefined, settings: SkuSettings) {
  const name = colourName.trim().toLowerCase();
  for (const [key, val] of Object.entries(settings.colourCodes)) {
    if (key.toLowerCase() === name && val) return sanitizeToken(val, 'colour');
  }
  return sanitizeToken(colourCode || colourName.replace(/[^a-zA-Z0-9]/g, '').slice(0, 3), 'colour');
}

export function sizeToken(sizeLabel: string, sizeSortOrder: number | undefined, settings: SkuSettings) {
  // "EU 38" -> 38, "EU 40" -> 40, "Free Size" -> numeric fallback or sort order
  const digits = String(sizeLabel).match(/\d+(?:\.\d+)?/)?.[0];
  if (digits) {
    const [whole, decimal] = digits.split('.');
    if (decimal) return `${whole}${decimal}`.padStart(settings.sizePad, '0').slice(0, 8);
    return whole.padStart(settings.sizePad, '0');
  }
  return String(sizeSortOrder ?? 0).padStart(settings.sizePad, '0');
}

export interface SkuParts {
  categoryName: string;
  categoryCode?: string | null;
  designCode: string;
  colourName: string;
  colourCode?: string | null;
  sizeLabel: string;
  sizeSortOrder?: number;
}

/** Pure SKU builder: ZB-CATEGORY-DESIGN-COLOUR-SIZE */
export function buildSku(parts: SkuParts, settings: SkuSettings = DEFAULT_SKU_SETTINGS) {
  const tokens = [
    sanitizeToken(settings.prefix, 'prefix'),
    categoryToken(parts.categoryName, parts.categoryCode ?? undefined, settings),
    sanitizeToken(parts.designCode, 'design'),
    colourToken(parts.colourName, parts.colourCode ?? undefined, settings),
    sizeToken(parts.sizeLabel, parts.sizeSortOrder, settings),
  ];
  return tokens.join(settings.separator);
}

export function validateSkuFormat(sku: string) {
  const value = sku.trim().toUpperCase();
  if (value.length < 3) throw new SkuError('SKU must have at least 3 characters.');
  if (value.length > 50) throw new SkuError('SKU must not be longer than 50 characters.');
  if (!/^[A-Z0-9][A-Z0-9._-]*$/.test(value)) {
    throw new SkuError('SKU can contain only A-Z, 0-9, dot, dash and underscore.');
  }
  return value;
}

export function normaliseSku(sku: string) {
  return sku.trim().toUpperCase();
}

export function validateBarcodeValue(value: string) {
  const v = value.trim();
  if (v.length < 3 || v.length > 80) throw new SkuError('Barcode value must be 3 to 80 characters.');
  if (!/^[A-Za-z0-9._-]+$/.test(v)) throw new SkuError('Barcode value contains unsupported characters.');
  return v;
}

/** EAN-13: 12 or 13 digits, checked with the standard modulo-10 algorithm. */
export function isValidEan13(value: string) {
  if (!/^\d{12,13}$/.test(value)) return false;
  const digits = value.slice(0, 12).split('').map(Number);
  const check = digits.reduce((sum, d, i) => sum + d * (i % 2 === 0 ? 1 : 3), 0);
  const expected = (10 - (check % 10)) % 10;
  return value.length === 12 ? true : Number(value[12]) === expected;
}

export function normaliseColourName(value: string) {
  return value.trim().replace(/\s+/g, ' ');
}
