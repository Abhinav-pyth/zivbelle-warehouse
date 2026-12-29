import { isValidGstin, isValidIndianMobile } from './validation';
import { isValidEan13 } from './sku';
import { ApiError } from './http';

/**
 * Product compliance rules. Each rule can be configured with environment values
 * so stricter checks can be turned on without a code change. Existing records are
 * never changed by these checks; they only validate new writes.
 */
export interface ProductComplianceConfig {
  /** Regex (as text) for HSN code. Default: 4 to 8 digits. */
  hsnPattern: string;
  /** Allowed GST rate percentages. Default: Indian footwear slabs 0, 5, 12, 18 and 28. */
  gstRates: number[];
  /** Enforce MRP >= selling price. Default: on. */
  enforceMrpAtLeastSelling: boolean;
  /** Validate GTIN as EAN-13 with a correct check digit. Default: on. */
  validateGtin: boolean;
  /** Validate supplier/customer GSTIN format. Default: on. */
  validateGstin: boolean;
  /** Validate Indian mobile numbers. Default: on. */
  validateIndianMobile: boolean;
}

export const DEFAULT_PRODUCT_COMPLIANCE: ProductComplianceConfig = {
  hsnPattern: '^\\d{4,8}$',
  gstRates: [0, 5, 12, 18, 28],
  enforceMrpAtLeastSelling: true,
  validateGtin: true,
  validateGstin: true,
  validateIndianMobile: true,
};

function envBool(name: string, fallback: boolean): boolean {
  const raw = process.env[name]?.trim().toLowerCase();
  if (!raw) return fallback;
  if (['1', 'true', 'yes', 'on'].includes(raw)) return true;
  if (['0', 'false', 'no', 'off'].includes(raw)) return false;
  return fallback;
}

/** Read compliance settings from the environment, with safe defaults. */
export function getProductComplianceConfig(env: NodeJS.ProcessEnv = process.env): ProductComplianceConfig {
  const hsnPattern = env.PRODUCT_HSN_PATTERN?.trim() || DEFAULT_PRODUCT_COMPLIANCE.hsnPattern;
  const ratesRaw = env.PRODUCT_GST_RATES?.trim();
  const parsedRates = ratesRaw
    ? ratesRaw.split(',').map((v) => Number(v.trim())).filter((n) => Number.isFinite(n) && n >= 0 && n <= 100)
    : [];
  return {
    hsnPattern,
    gstRates: parsedRates.length ? parsedRates : DEFAULT_PRODUCT_COMPLIANCE.gstRates,
    enforceMrpAtLeastSelling: envBool('PRODUCT_ENFORCE_MRP', DEFAULT_PRODUCT_COMPLIANCE.enforceMrpAtLeastSelling),
    validateGtin: envBool('PRODUCT_VALIDATE_GTIN', DEFAULT_PRODUCT_COMPLIANCE.validateGtin),
    validateGstin: envBool('PRODUCT_VALIDATE_GSTIN', DEFAULT_PRODUCT_COMPLIANCE.validateGstin),
    validateIndianMobile: envBool('PRODUCT_VALIDATE_MOBILE', DEFAULT_PRODUCT_COMPLIANCE.validateIndianMobile),
  };
}

export interface ComplianceIssue {
  field: string;
  message: string;
}

export function checkHsnCode(value: string, config = getProductComplianceConfig()): string | null {
  const text = String(value ?? '').trim();
  if (!text) return 'HSN code is required.';
  let pattern: RegExp;
  try {
    pattern = new RegExp(config.hsnPattern);
  } catch {
    pattern = new RegExp(DEFAULT_PRODUCT_COMPLIANCE.hsnPattern);
  }
  if (!pattern.test(text)) return 'HSN code must be 4 to 8 digits.';
  return null;
}

export function checkGstRate(value: number, config = getProductComplianceConfig()): string | null {
  if (!Number.isFinite(value)) return 'GST rate must be a number.';
  if (value < 0 || value > 28) return 'GST rate must be between 0 and 28 percent.';
  if (!config.gstRates.some((rate) => Math.abs(rate - value) < 0.001)) {
    return `GST rate must be one of ${config.gstRates.join(', ')} percent.`;
  }
  return null;
}

export function checkGtin(value: string | null | undefined, config = getProductComplianceConfig()): string | null {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  if (!config.validateGtin) return null;
  const text = String(value).trim();
  if (!/^\d{13}$/.test(text) || !isValidEan13(text)) {
    return 'GTIN must be a valid 13-digit EAN-13 number with a correct check digit.';
  }
  return null;
}

export function checkGstin(value: string | null | undefined, config = getProductComplianceConfig()): string | null {
  if (!value || !String(value).trim()) return null;
  if (!config.validateGstin) return null;
  if (!isValidGstin(String(value))) return 'Enter a valid 15-character GSTIN, for example 23AABCS1234F1Z5.';
  return null;
}

export function checkMobile(value: string | null | undefined, config = getProductComplianceConfig()): string | null {
  if (!value || !String(value).trim()) return null;
  if (!config.validateIndianMobile) return null;
  if (!isValidIndianMobile(String(value))) return 'Enter a valid 10-digit Indian mobile number.';
  return null;
}

export function checkMrpAndSelling(
  mrp: number,
  sellingPrice: number,
  config = getProductComplianceConfig(),
): string | null {
  if (!Number.isFinite(mrp) || mrp < 0) return 'MRP must be zero or more.';
  if (!Number.isFinite(sellingPrice) || sellingPrice < 0) return 'Selling price must be zero or more.';
  if (config.enforceMrpAtLeastSelling && mrp + 0.005 < sellingPrice) {
    return 'MRP cannot be less than the selling price.';
  }
  return null;
}

export interface ProductComplianceInput {
  hsnCode?: string;
  gstRate?: number;
  mrp?: number;
  sellingPrice?: number;
  gtin?: string | null;
  gstin?: string | null;
}

/** Run all relevant checks and throw one 422 error that lists every bad field. */
export function assertProductCompliance(input: ProductComplianceInput): void {
  const config = getProductComplianceConfig();
  const issues: ComplianceIssue[] = [];
  if (input.hsnCode !== undefined) {
    const message = checkHsnCode(input.hsnCode, config);
    if (message) issues.push({ field: 'hsnCode', message });
  }
  if (input.gstRate !== undefined) {
    const message = checkGstRate(input.gstRate, config);
    if (message) issues.push({ field: 'gstRate', message });
  }
  if (input.mrp !== undefined && input.sellingPrice !== undefined) {
    const message = checkMrpAndSelling(input.mrp, input.sellingPrice, config);
    if (message) issues.push({ field: 'mrp', message });
  }
  if (input.gtin !== undefined) {
    const message = checkGtin(input.gtin, config);
    if (message) issues.push({ field: 'gtin', message });
  }
  if (input.gstin !== undefined) {
    const message = checkGstin(input.gstin, config);
    if (message) issues.push({ field: 'gstin', message });
  }
  if (issues.length) {
    throw new ApiError(422, issues[0].message, 'COMPLIANCE_ERROR', { issues });
  }
}
