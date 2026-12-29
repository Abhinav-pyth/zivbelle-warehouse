import bwipjs from 'bwip-js/node';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
type BarcodeFormat = string;
import { validateBarcodeValue, isValidEan13 } from './sku';
import { getQrLogoBuffer } from './qr';

export type Symbology = 'code128' | 'ean13' | 'qrcode';

export const MM_TO_PT = 72 / 25.4;
export const PRODUCT_LABEL_MM = { width: 50, height: 25 };
export const PRODUCT_LABEL_PORTRAIT_MM = { width: 25, height: 50 };
export const SHIPPING_LABEL_MM = { width: 100, height: 150 };

export type LabelOrientation = 'landscape' | 'portrait';

export function isLabelOrientation(value: unknown): value is LabelOrientation {
  return value === 'landscape' || value === 'portrait';
}

/** Physical label size in millimetres for the selected orientation. */
export function productLabelSizeMm(orientation: LabelOrientation = 'landscape') {
  return orientation === 'portrait' ? PRODUCT_LABEL_PORTRAIT_MM : PRODUCT_LABEL_MM;
}

export function formatToSymbology(format: BarcodeFormat | string): Symbology {
  const f = format.toUpperCase();
  if (f === 'EAN13') return 'ean13';
  if (f === 'QRCODE' || f === 'QR') return 'qrcode';
  if (f === 'CODE128') return 'code128';
  throw new Error('Unsupported barcode format. Use CODE128, EAN13 or QRCODE.');
}

export function formatToBcid(symbology: Symbology) {
  if (symbology === 'code128') return 'code128';
  if (symbology === 'ean13') return 'ean13';
  return 'qrcode';
}

/** Validate the value for the selected symbology. EAN-13 must be a valid GTIN. */
export function validateBarcodeInput(symbology: Symbology, value: string) {
  const v = value.trim();
  if (symbology === 'ean13') {
    if (!/^\d{13}$/.test(v) || !isValidEan13(v)) {
      throw new Error('EAN-13 needs a valid 13-digit GTIN with a correct check digit.');
    }
    return v;
  }
  return validateBarcodeValue(v);
}

export interface RenderOptions {
  symbology?: Symbology;
  scale?: number;
  height?: number;
  includetext?: boolean;
  padding?: number;
}

export async function renderBarcodePng(value: string, opts: RenderOptions = {}): Promise<Buffer> {
  const symbology = opts.symbology ?? 'code128';
  const text = validateBarcodeInput(symbology, value);
  const options: Record<string, unknown> = {
    bcid: formatToBcid(symbology),
    text,
    scale: opts.scale ?? 3,
    barcolor: '000000',
    backgroundcolor: 'FFFFFF',
  };
  if (symbology === 'qrcode') {
    options.scale = opts.scale ?? 3;
    options.eclevel = 'M';
  } else {
    options.height = opts.height ?? 12;
    options.includetext = opts.includetext ?? false;
    options.textxalign = 'center';
    if (opts.padding !== undefined) options.paddingwidth = opts.padding;
  }
  return (await bwipjs.toBuffer(options as never)) as Buffer;
}

export async function renderBarcodeSvg(value: string, opts: RenderOptions = {}): Promise<string> {
  const symbology = opts.symbology ?? 'code128';
  const text = validateBarcodeInput(symbology, value);
  const options: Record<string, unknown> = {
    bcid: formatToBcid(symbology),
    text,
    scale: opts.scale ?? 3,
    barcolor: '000000',
    backgroundcolor: 'FFFFFF',
  };
  if (symbology === 'qrcode') {
    options.eclevel = 'M';
  } else {
    options.height = opts.height ?? 12;
    options.includetext = opts.includetext ?? false;
    if (opts.padding !== undefined) options.paddingwidth = opts.padding;
  }
  const svg = bwipjs.toSVG(options as never);
  // Return a standalone SVG document with fixed physical sizing support.
  return svg.replace('<svg ', `<svg xmlns="http://www.w3.org/2000/svg" `);
}

export interface ProductLabelData {
  productName: string;
  colour: string;
  size: string;
  sku: string;
  mrp?: number | string | null;
  labelSize?: '50x25' | '25x50';
}

function formatMrpPdf(value: number) {
  if (!Number.isFinite(value)) return '';
  return `Rs. ${value.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function fitText(text: string, font: { widthOfTextAtSize: (t: string, s: number) => number }, size: number, maxWidth: number) {
  // Standard PDF fonts cannot encode every Unicode character; replace unsupported ones safely.
  let t = String(text ?? '').replace(/[^\x20-\x7E\u2026]/g, '?');
  if (font.widthOfTextAtSize(t, size) <= maxWidth) return t;
  while (t.length > 1 && font.widthOfTextAtSize(`${t}…`, size) > maxWidth) t = t.slice(0, -1);
  return `${t}…`;
}

interface BarcodeSvgPath { d: string; strokeWidth: number }
interface BarcodeSvgParts { width: number; height: number; paths: BarcodeSvgPath[] }

/** Parse the bwip-js SVG output into vector paths (with stroke widths) and viewBox size. */
function parseBarcodeSvg(svg: string): BarcodeSvgParts {
  const vb = svg.match(/viewBox="([^"]+)"/);
  const parts = (vb?.[1] ?? '0 0 100 50').trim().split(/\s+/).map(Number);
  const width = parts[2] || 100;
  const height = parts[3] || 50;
  const paths: BarcodeSvgPath[] = [];
  const re = /<path\s+([^>]*?)\bd="([^"]+)"([^>]*)>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(svg)) !== null) {
    const attrs = `${m[1]} ${m[3]}`;
    if (!attrs.includes('stroke=')) continue;
    const sw = attrs.match(/stroke-width="([^"]+)"/);
    paths.push({ d: m[2], strokeWidth: sw ? Number(sw[1]) : 1 });
  }
  if (paths.length === 0) {
    const re2 = /<path\s+([^>]*?)\bd="([^"]+)"([^>]*)>/g;
    let m2: RegExpExecArray | null;
    while ((m2 = re2.exec(svg)) !== null) {
      const attrs = `${m2[1]} ${m2[3]}`;
      const sw = attrs.match(/stroke-width="([^"]+)"/);
      paths.push({ d: m2[2], strokeWidth: sw ? Number(sw[1]) : 1 });
    }
  }
  return { width, height, paths };
}

export interface ProductLabelPdfOptions {
  dpi?: 203 | 300;
  orientation?: LabelOrientation;
}

/** Printable product barcode labels (50 x 25 mm landscape or 25 x 50 mm portrait), one label per PDF page.
 *  Barcode and text are drawn as vector content (no raster images). */
export async function generateProductLabelsPdf(
  labels: ProductLabelData[],
  options: ProductLabelPdfOptions = {},
): Promise<Uint8Array> {
  if (labels.length === 0) throw new Error('Select at least one label to generate a PDF.');
  const dpi = options.dpi === 300 ? 300 : 203;
  const orientation: LabelOrientation = options.orientation === 'portrait' ? 'portrait' : 'landscape';
  const sizeMm = productLabelSizeMm(orientation);
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const w = sizeMm.width * MM_TO_PT;
  const h = sizeMm.height * MM_TO_PT;
  const marginX = (orientation === 'portrait' ? 2 : 2.5) * MM_TO_PT;
  const maxWidth = w - marginX * 2;
  // 203 dpi: a 16-char Code 128 needs ~200 modules plus quiet zone, which cannot fit
  // at 0.25 mm/module on a 50 mm label. 0.18 mm is the largest module size that
  // fits with standard 10-module quiet zones and 2.5 mm page margins; scanners
  // typically read down to 0.125-0.15 mm, so 0.18 mm stays safe.
  const minModuleMm = dpi === 203 ? 0.18 : 0.17;
  const minModulePt = minModuleMm * MM_TO_PT;
  const mm = MM_TO_PT;

  for (const label of labels) {
    const page = pdf.addPage([w, h]);
    const sku = validateBarcodeInput('code128', label.sku);

    const svg = await renderBarcodeSvg(sku, { symbology: 'code128', scale: 1, height: 14, includetext: false, padding: 10 });
    const parsed = parseBarcodeSvg(svg);
    const desiredWidth = parsed.width * minModulePt;
    const scaleFactor = desiredWidth > maxWidth ? maxWidth / parsed.width : minModulePt;
    const barcodeW = parsed.width * scaleFactor;
    const barcodeH = parsed.height * scaleFactor;

    // Text block at the top (mm from top).
    const brandSize = 5.2;
    const productSize = 4.6;
    const lineSize = 4.0;
    const skuSize = 4.0;
    let topDown = 1.2; // mm
    page.drawText(fitText('ZIVBELLE', bold, brandSize, maxWidth), {
      x: marginX, y: h - topDown * mm - brandSize, size: brandSize, font: bold, color: rgb(0, 0, 0),
    });
    topDown += 2.4;
    page.drawText(fitText(`Model: ${label.productName}`, font, productSize, maxWidth), {
      x: marginX, y: h - topDown * mm - productSize, size: productSize, font, color: rgb(0, 0, 0),
    });
    topDown += 2.2;
    page.drawText(fitText(`Colour: ${label.colour} | Size: ${label.size}`, font, lineSize, maxWidth), {
      x: marginX, y: h - topDown * mm - lineSize, size: lineSize, font, color: rgb(0, 0, 0),
    });
    topDown += 2.0;
    if (label.mrp != null) {
      const mrpText = `MRP: ${formatMrpPdf(Number(label.mrp))} (Incl. of all taxes)`;
      page.drawText(fitText(mrpText, bold, lineSize, maxWidth), {
        x: marginX, y: h - topDown * mm - lineSize, size: lineSize, font: bold, color: rgb(0, 0, 0),
      });
      topDown += 2.0;
    }
    page.drawText(fitText(`SKU: ${label.sku}`, bold, skuSize, maxWidth), {
      x: marginX, y: h - topDown * mm - skuSize, size: skuSize, font: bold, color: rgb(0, 0, 0),
    });

    // Barcode vector paths, centered horizontally, placed below the text block.
    const barcodeTopMm = orientation === 'portrait' ? 16.2 : 14.5;
    const barcodeX = (w - barcodeW) / 2;
    const barcodeYTop = h - barcodeTopMm * mm;
    for (const p of parsed.paths) {
      page.drawSvgPath(p.d, {
        x: barcodeX,
        y: barcodeYTop,
        scale: scaleFactor,
        borderColor: rgb(0, 0, 0),
        borderWidth: p.strokeWidth,
      });
    }

    // Human-readable SKU below the barcode.
    const hrSize = 3.0;
    const hrTopMm = barcodeTopMm + barcodeH / mm + 0.8;
    page.drawText(fitText(sku, font, hrSize, maxWidth), {
      x: marginX, y: h - hrTopMm * mm - hrSize, size: hrSize, font, color: rgb(0, 0, 0),
    });
  }
  return pdf.save();
}

export interface ShippingLabelPdfData {
  orderNumber: string;
  externalOrderId?: string | null;
  courier: string;
  awbNumber: string;
  createdAt: Date | string;
  customerName: string;
  addressLine1: string;
  addressLine2?: string | null;
  city: string;
  state: string;
  pincode: string;
  phone: string;
  paymentStatus: string;
  totalAmount: string | number;
  items: { name: string; sku: string; quantity: number }[];
}

/** Courier label on 100 mm x 150 mm (4 x 6 inch). Uses only the AWB entered by the user. */
export async function generateShippingLabelPdf(data: ShippingLabelPdfData): Promise<Uint8Array> {
  if (!data.awbNumber || data.awbNumber.trim().length < 4) throw new Error('AWB number is required for a shipping label.');
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const w = SHIPPING_LABEL_MM.width * MM_TO_PT;
  const h = SHIPPING_LABEL_MM.height * MM_TO_PT;
  const page = pdf.addPage([w, h]);
  const logoBuffer = await getQrLogoBuffer();
  const logoImage = logoBuffer ? await pdf.embedPng(logoBuffer).catch(() => null) : null;
  const m = 7 * MM_TO_PT;
  const line = (y: number, thickness = 0.8) =>
    page.drawLine({ start: { x: m, y }, end: { x: w - m, y }, thickness, color: rgb(0, 0, 0) });
  const black = rgb(0, 0, 0);
  const text = (t: string, x: number, y: number, size: number, f = font) =>
    page.drawText(String(t ?? '').replace(/[^\x20-\x7E]/g, '?'), { x, y, size, font: f, color: black });

  let y = h - m;
  if (logoImage) {
    const ratio = Math.min(40 / logoImage.width, 12 / logoImage.height);
    page.drawImage(logoImage, { x: m, y: y - 12, width: logoImage.width * ratio, height: logoImage.height * ratio });
  } else {
    text('ZIVBELLE LIFESTYLE PRIVATE LIMITED', m, y - 8, 7.5, bold);
  }
  y -= 16;
  text(`${data.courier.toUpperCase()}  |  AWB: ${data.awbNumber}`, m, y - 9, 9, bold);
  y -= 16;
  line(y);
  y -= 14;
  text(`Order: ${data.orderNumber}${data.externalOrderId ? `  |  Channel order: ${data.externalOrderId}` : ''}`, m, y, 7.5, bold);
  y -= 14;
  text(`Date: ${new Date(data.createdAt).toLocaleDateString('en-IN')}  |  Payment: ${data.paymentStatus}  |  Value: Rs. ${Number(data.totalAmount).toFixed(2)}`, m, y, 7, font);
  y -= 12;
  line(y);
  y -= 16;

  text('SHIP TO', m, y, 8, bold);
  y -= 12;
  const addressLines = [
    data.customerName,
    data.addressLine1,
    data.addressLine2 ?? '',
    `${data.city}, ${data.state} - ${data.pincode}`,
    data.phone ? `Phone: ${data.phone}` : '',
  ].filter(Boolean);
  for (const l of addressLines) {
    if (y < h * 0.43) break;
    text(l.slice(0, 58), m, y, 8.5, l === data.customerName ? bold : font);
    y -= 11.5;
  }
  y -= 4;
  line(y);
  y -= 16;

  text('SHIP FROM', m, y, 8, bold);
  y -= 12;
  text('Zivbelle Lifestyle Pvt. Ltd.', m, y, 8, font);
  y -= 11;
  text('Indore, Madhya Pradesh, India', m, y, 8, font);
  y -= 16;
  line(y);

  // Barcode area near the bottom
  const barcodeValue = validateBarcodeInput('code128', data.awbNumber.trim());
  const png = await renderBarcodePng(barcodeValue, { symbology: 'code128', scale: 4, height: 16, includetext: true });
  const image = await pdf.embedPng(png);
  const boxH = 58;
  const maxW = w - m * 2;
  const ratio = Math.min(maxW / image.width, boxH / image.height);
  page.drawImage(image, {
    x: m + (maxW - image.width * ratio) / 2,
    y: Math.max(m - 2, m + 10 - (image.height * ratio > boxH ? 0 : (boxH - image.height * ratio) / 2)),
    width: image.width * ratio,
    height: image.height * ratio,
  });
  text(`AWB: ${barcodeValue}`, m, m - 3, 8, bold);
  text(`Items: ${data.items.reduce((s, i) => s + i.quantity, 0)}`, w - m - 60, m - 3, 8, bold);

  return pdf.save();
}
