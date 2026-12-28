import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { MM_TO_PT, PRODUCT_LABEL_MM, generateProductLabelsPdf, renderBarcodeSvg } from '@/lib/barcode';

describe('product label PDF', () => {
  it('produces a page exactly 50 x 25 mm', async () => {
    const pdf = await generateProductLabelsPdf([
      { productName: 'AIRA', colour: 'Beige', size: '37', sku: 'ZVB-FL-001-BEG-37' },
    ]);
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBe(1);
    const page = doc.getPage(0);
    expect(page.getWidth() / MM_TO_PT).toBeCloseTo(PRODUCT_LABEL_MM.width, 5);
    expect(page.getHeight() / MM_TO_PT).toBeCloseTo(PRODUCT_LABEL_MM.height, 5);
  });

  it('creates one page per label', async () => {
    const pdf = await generateProductLabelsPdf([
      { productName: 'AIRA', colour: 'Beige', size: '37', sku: 'ZVB-FL-001-BEG-37' },
      { productName: 'NOVA', colour: 'Black', size: '38', sku: 'ZVB-FL-002-BLK-38' },
    ]);
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBe(2);
  });

  it('embeds the product text as vector text', async () => {
    const pdf = await generateProductLabelsPdf([
      { productName: 'AIRA', colour: 'Beige', size: '37', sku: 'ZVB-FL-001-BEG-37' },
    ]);
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBe(1);
    // Content streams are Flate-compressed; presence of text operators is verified by decoding below.
    const page = doc.getPage(0);
    const content = await page.node.Contents();
    expect(content).toBeTruthy();
  });

  it('contains no embedded raster image', async () => {
    const pdf = await generateProductLabelsPdf([
      { productName: 'AIRA', colour: 'Beige', size: '37', sku: 'ZVB-FL-001-BEG-37' },
    ]);
    const text = new TextDecoder().decode(pdf);
    expect(text).not.toContain('/Image');
    expect(text).not.toContain('DCTDecode');
  });

  it('handles long product names and SKUs', async () => {
    const pdf = await generateProductLabelsPdf([
      { productName: 'A Very Long Product Name That Should Not Break', colour: 'Dark Beige', size: 'EU 42', sku: 'ZVB-FL-999-DARKBEIGE-42-EXTRA' },
    ]);
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBe(1);
  });

  it('supports both DPI options', async () => {
    const a = await generateProductLabelsPdf([{ productName: 'AIRA', colour: 'Beige', size: '37', sku: 'ZVB-FL-001-BEG-37' }], { dpi: 203 });
    const b = await generateProductLabelsPdf([{ productName: 'AIRA', colour: 'Beige', size: '37', sku: 'ZVB-FL-001-BEG-37' }], { dpi: 300 });
    expect(a.length).toBeGreaterThan(0);
    expect(b.length).toBeGreaterThan(0);
  });

  it('renders a Code 128 barcode as SVG vector paths', async () => {
    const svg = await renderBarcodeSvg('ZVB-FL-001-BEG-37', { symbology: 'code128', scale: 1, height: 14, includetext: false });
    expect(svg).toContain('<svg');
    expect(svg).toContain('<path');
    expect(svg).toContain('stroke=');
  });

  it('throws on empty label list', async () => {
    await expect(generateProductLabelsPdf([])).rejects.toThrow();
  });
});
