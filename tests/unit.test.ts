import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import {
  buildSku,
  DEFAULT_SKU_SETTINGS,
  isValidEan13,
  mergeSkuSettings,
  validateBarcodeValue,
  validateSkuFormat,
} from '@/lib/sku';
import {
  generateProductLabelsPdf,
  generateShippingLabelPdf,
  MM_TO_PT,
  PRODUCT_LABEL_MM,
  renderBarcodePng,
  renderBarcodeSvg,
  SHIPPING_LABEL_MM,
} from '@/lib/barcode';
import { can, PERMISSIONS, ROLE_PERMISSIONS } from '@/lib/permissions';

const baseParts = { categoryName: 'Flats', categoryCode: 'FL', designCode: '101', colourName: 'Black', colourCode: 'BLK', sizeLabel: 'UK 5', sizeSortOrder: 5 };

describe('SKU rules', () => {
  it('builds the default ZB-CATEGORY-DESIGN-COLOUR-SIZE pattern', () => {
    expect(buildSku(baseParts)).toBe('ZB-FL-101-BLK-05');
    expect(buildSku({ ...baseParts, sizeLabel: 'UK 10', sizeSortOrder: 10 })).toBe('ZB-FL-101-BLK-10');
    expect(buildSku({ ...baseParts, categoryName: 'Sneakers', colourName: 'White', designCode: '410', sizeLabel: 'UK 8' })).toBe('ZB-SN-410-WHT-08');
  });

  it('honours custom separator, size padding and prefix from settings', () => {
    const custom = mergeSkuSettings({ ...DEFAULT_SKU_SETTINGS, prefix: 'zvb', separator: '_', sizePad: 3 });
    expect(buildSku({ ...baseParts, designCode: '7' }, custom)).toBe('ZVB_FL_7_BLK_005');
  });

  it('uses category and colour codes even when the name is not in the default map', () => {
    const sku = buildSku({ ...baseParts, categoryName: 'Mules', categoryCode: 'ML', colourName: 'Olive Green', colourCode: 'OLV', designCode: '22x' });
    expect(sku).toBe('ZB-ML-22X-OLV-05');
  });

  it('validates and normalises SKU and barcode values', () => {
    expect(validateSkuFormat(' zb-fl-101-blk-05 ')).toBe('ZB-FL-101-BLK-05');
    expect(() => validateSkuFormat('ab')).toThrow();
    expect(() => validateSkuFormat('ZB FL 101')).toThrow();
    expect(() => validateSkuFormat('ZB/FL/101')).toThrow();
    expect(validateBarcodeValue('ZB-FL-101-BLK-05')).toBe('ZB-FL-101-BLK-05');
    expect(() => validateBarcodeValue('short')).not.toThrow();
    expect(() => validateBarcodeValue('ab')).toThrow();
    expect(() => validateBarcodeValue('has space')).toThrow();
  });

  it('checks EAN-13 check digits correctly', () => {
    expect(isValidEan13('4006381333931')).toBe(true);
    expect(isValidEan13('4006381333932')).toBe(false);
    expect(isValidEan13('12345')).toBe(false);
    expect(isValidEan13('890123456789')).toBe(true); // 12 digits = base for check digit calculation
  });
});

describe('barcodes and label PDFs', () => {
  it('renders Code 128, EAN-13 and QR images', async () => {
    const png = await renderBarcodePng('ZB-FL-101-BLK-05', { symbology: 'code128' });
    expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const ean = await renderBarcodePng('4006381333931', { symbology: 'ean13' });
    expect(ean.length).toBeGreaterThan(100);
    const qr = await renderBarcodePng('ZB-FL-101-BLK-05', { symbology: 'qrcode' });
    expect(qr.subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const svg = await renderBarcodeSvg('ZB-FL-101-BLK-05', { symbology: 'code128' });
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
  });

  it('produces 50 mm x 25 mm product label pages, one per label', async () => {
    const label = { productName: 'Everyday Flats', colour: 'Black', size: 'UK 5', sku: 'ZB-FL-101-BLK-05' };
    const pdfBytes = await generateProductLabelsPdf([label, { ...label, colour: 'Beige', size: 'UK 6', sku: 'ZB-FL-101-BEG-06' }]);
    const pdf = await PDFDocument.load(pdfBytes);
    expect(pdf.getPageCount()).toBe(2);
    const { width, height } = pdf.getPage(0).getSize();
    expect(width).toBeCloseTo(PRODUCT_LABEL_MM.width * MM_TO_PT, 1);
    expect(height).toBeCloseTo(PRODUCT_LABEL_MM.height * MM_TO_PT, 1);
  });

  it('rejects an empty product label request', async () => {
    await expect(generateProductLabelsPdf([])).rejects.toThrow(/Select at least one label/);
  });

  it('produces a 100 mm x 150 mm courier label using the supplied AWB, and handles non-ASCII text', async () => {
    const bytes = await generateShippingLabelPdf({
      orderNumber: 'ORD-2026-000001',
      externalOrderId: 'WEB-1001',
      courier: 'Delhivery',
      awbNumber: 'AWB-REAL-123456',
      createdAt: new Date(),
      customerName: 'Rahul’s Shoes – Patna 😀',
      addressLine1: '12, MG Road',
      addressLine2: 'Near Clock Tower',
      city: 'Indore',
      state: 'Madhya Pradesh',
      pincode: '452001',
      phone: '9876543210',
      paymentStatus: 'COD',
      totalAmount: 1598,
      items: [{ name: 'Everyday Flats – Black', sku: 'ZB-FL-101-BLK-05', quantity: 1 }],
    });
    expect(Buffer.from(bytes.subarray(0, 5)).toString()).toBe('%PDF-');
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(1);
    const { width, height } = pdf.getPage(0).getSize();
    expect(width).toBeCloseTo(SHIPPING_LABEL_MM.width * MM_TO_PT, 1);
    expect(height).toBeCloseTo(SHIPPING_LABEL_MM.height * MM_TO_PT, 1);
  });

  it('refuses to generate a courier label without a real AWB', async () => {
    await expect(
      generateShippingLabelPdf({
        orderNumber: 'ORD-1', courier: 'Delhivery', awbNumber: '  ', createdAt: new Date(), customerName: 'A', addressLine1: 'B',
        city: 'Indore', state: 'MP', pincode: '452001', phone: '9999999999', paymentStatus: 'COD', totalAmount: 100, items: [],
      }),
    ).rejects.toThrow(/AWB number is required/);
  });
});

describe('role permission rules', () => {
  it('gives warehouse staff operational access but no destructive or approval rights', () => {
    for (const permission of ['products.read', 'inventory.receive', 'inventory.stockout', 'orders.pick', 'orders.pack', 'returns.receive', 'shipping.upload', 'reports.read'] as const) {
      expect(can('WAREHOUSE_STAFF', permission), permission).toBe(true);
    }
    for (const permission of ['products.write', 'products.delete', 'variants.write', 'inventory.adjust', 'inventory.count.approve', 'orders.write', 'orders.dispatch', 'orders.cancel', 'returns.restock', 'returns.inspect', 'reports.financial', 'suppliers.write', 'users.manage', 'settings.manage', 'integrations.manage', 'audit.read'] as const) {
      expect(can('WAREHOUSE_STAFF', permission), permission).toBe(false);
    }
  });

  it('gives warehouse managers approval and reporting access, but not user or settings management', () => {
    expect(can('WAREHOUSE_MANAGER', 'products.write')).toBe(true);
    expect(can('WAREHOUSE_MANAGER', 'inventory.adjust')).toBe(true);
    expect(can('WAREHOUSE_MANAGER', 'inventory.count.approve')).toBe(true);
    expect(can('WAREHOUSE_MANAGER', 'returns.restock')).toBe(true);
    expect(can('WAREHOUSE_MANAGER', 'orders.dispatch')).toBe(true);
    expect(can('WAREHOUSE_MANAGER', 'reports.financial')).toBe(true);
    expect(can('WAREHOUSE_MANAGER', 'products.delete')).toBe(false);
    expect(can('WAREHOUSE_MANAGER', 'users.manage')).toBe(false);
    expect(can('WAREHOUSE_MANAGER', 'settings.manage')).toBe(false);
    expect(can('WAREHOUSE_MANAGER', 'integrations.manage')).toBe(false);
  });

  it('gives administrators every permission and denies unknown roles', () => {
    for (const permission of PERMISSIONS) {
      expect(can('ADMIN', permission), permission).toBe(true);
    }
    expect(ROLE_PERMISSIONS.ADMIN.length).toBe(PERMISSIONS.length);
    expect(can(null, 'products.read')).toBe(false);
    expect(can(undefined, 'products.read')).toBe(false);
  });
});
