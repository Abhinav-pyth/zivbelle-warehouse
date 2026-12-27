import type { Prisma } from '@prisma/client';
type BarcodeFormat = string;
import { prisma } from './db';
import { ApiError } from './http';
import { isValidEan13, validateBarcodeValue } from './sku';

type Tx = Prisma.TransactionClient;

export function parseBarcodeFormat(value: string | null | undefined): BarcodeFormat {
  const v = (value ?? 'CODE128').trim().toUpperCase().replace(/[-_\s]/g, '');
  if (v === 'CODE128' || v === '128') return 'CODE128';
  if (v === 'EAN13' || v === 'EAN') return 'EAN13';
  if (v === 'QRCODE' || v === 'QR') return 'QRCODE';
  throw new ApiError(422, 'Unsupported barcode format. Use CODE128, EAN13 or QRCODE.', 'INVALID_BARCODE_FORMAT');
}

export interface BarcodeVariant {
  id: string;
  sku: string;
  barcodeValue: string;
  gtin: string | null;
}

/** Resolve and validate the value encoded for a format. Code 128 and QR encode the variant's internal barcode value. */
export function barcodeValueFor(variant: BarcodeVariant, format: BarcodeFormat) {
  if (format === 'EAN13') {
    if (!variant.gtin) {
      throw new ApiError(422, `SKU ${variant.sku} has no GTIN. Add a legitimately allocated 13-digit GTIN before generating an EAN-13 barcode.`, 'GTIN_REQUIRED');
    }
    if (!/^\d{13}$/.test(variant.gtin) || !isValidEan13(variant.gtin)) {
      throw new ApiError(422, `GTIN for ${variant.sku} is not a valid EAN-13 number with a correct check digit.`, 'INVALID_GTIN');
    }
    return variant.gtin;
  }
  if (format === 'QRCODE') return validateBarcodeValue(variant.barcodeValue);
  return validateBarcodeValue(variant.barcodeValue);
}

/** Register (or fetch) a barcode row for a variant. Printing is tracked separately. */
export async function registerBarcode(
  db: Tx | typeof prisma,
  variant: BarcodeVariant,
  format: BarcodeFormat,
  userId: string | null,
) {
  const value = barcodeValueFor(variant, format);
  const existing = await db.barcode.findUnique({ where: { variantId_format: { variantId: variant.id, format } } });
  if (existing) {
    if (existing.value !== value) {
      const clash = await db.barcode.findFirst({ where: { value, format, NOT: { id: existing.id } } });
      if (clash) throw new ApiError(409, `Barcode value ${value} is already assigned to another variant.`, 'DUPLICATE_BARCODE');
      return db.barcode.update({
        where: { id: existing.id },
        data: { value },
      });
    }
    return existing;
  }
  const clash = await db.barcode.findFirst({ where: { value, format } });
  if (clash) throw new ApiError(409, `Barcode value ${value} is already assigned to another variant.`, 'DUPLICATE_BARCODE');
  return db.barcode.create({
    data: {
      variantId: variant.id,
      format,
      value,
      generatedById: userId,
      printCount: 0,
      lastPrintedAt: null,
    },
  });
}

/** Track a print job separately from barcode registration. */
export async function recordBarcodePrint(
  db: Tx | typeof prisma,
  barcodeId: string,
  copies: number,
) {
  if (copies <= 0) return null;
  return db.barcode.update({
    where: { id: barcodeId },
    data: { printCount: { increment: copies }, lastPrintedAt: new Date() },
  });
}
