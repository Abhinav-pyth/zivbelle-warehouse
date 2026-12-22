import bwipjs from 'bwip-js/node';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { BarcodeFormat } from '@prisma/client';
import { validateBarcodeValue, isValidEan13 } from './sku';
import { getQrLogoBuffer } from './qr';

export type Symbology = 'code128' | 'ean13' | 'qrcode';

export const MM_TO_PT = 72 / 25.4;
export const PRODUCT_LABEL_MM = { width: 50, height: 25 };
export const SHIPPING_LABEL_MM = { width: 100, height: 150 };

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
  labelSize?: '50x25';
}

function fitText(text: string, font: { widthOfTextAtSize: (t: string, s: number) => number }, size: number, maxWidth: number) {
  // Standard PDF fonts cannot encode every Unicode character; replace unsupported ones safely.
  let t = String(text ?? '').replace(/[^\x20-\x7E\u2026]/g, '?');
  if (font.widthOfTextAtSize(t, size) <= maxWidth) return t;
  while (t.length > 1 && font.widthOfTextAtSize(`${t}…`, size) > maxWidth) t = t.slice(0, -1);
  return `${t}…`;
}

/** Printable 50 mm x 25 mm product barcode labels, one label per PDF page. */
export async function generateProductLabelsPdf(labels: ProductLabelData[]): Promise<Uint8Array> {
  if (labels.length === 0) throw new Error('Select at least one label to generate a PDF.');
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const w = PRODUCT_LABEL_MM.width * MM_TO_PT;
  const h = PRODUCT_LABEL_MM.height * MM_TO_PT;
  const margin = 3 * MM_TO_PT;
  const maxWidth = w - margin * 2;

  const logoBuffer = await getQrLogoBuffer();
  const logoImage = logoBuffer ? await pdf.embedPng(logoBuffer).catch(() => null) : null;
  const images = new Map<string, Awaited<ReturnType<typeof pdf.embedPng>>>();
  for (const label of labels) {
    const page = pdf.addPage([w, h]);
    const png = await renderBarcodePng(label.sku, { symbology: 'code128', scale: 4, height: 14, includetext: true });
    let image = images.get(label.sku);
    if (!image) {
      image = await pdf.embedPng(png);
      images.set(label.sku, image);
    }

    if (logoImage) {
      const ratio = Math.min(maxWidth / logoImage.width, 10 / logoImage.height);
      page.drawImage(logoImage, { x: margin, y: h - margin - 4.6 - 10, width: logoImage.width * ratio, height: logoImage.height * ratio });
    } else {
      page.drawText(fitText('ZIVBELLE', bold, 5.6, maxWidth), {
        x: margin, y: h - margin - 4.6, size: 5.6, font: bold, color: rgb(0, 0, 0),
      });
    }
    page.drawText(fitText(label.productName, font, 5, maxWidth), {
      x: margin, y: h - margin - 10.6, size: 5, font, color: rgb(0.1, 0.1, 0.1),
    });
    page.drawText(fitText(`Colour: ${label.colour}`, font, 4.3, maxWidth), {
      x: margin, y: h - margin - 15.5, size: 4.3, font, color: rgb(0.2, 0.2, 0.2),
    });
    page.drawText(fitText(`Size: ${label.size}`, font, 4.3, maxWidth), {
      x: margin, y: h - margin - 20.2, size: 4.3, font, color: rgb(0.2, 0.2, 0.2),
    });
    page.drawText(fitText(`SKU: ${label.sku}`, bold, 4.3, maxWidth), {
      x: margin, y: h - margin - 24.9, size: 4.3, font: bold, color: rgb(0, 0, 0),
    });

    const imgHeight = 29;
    const maxImgWidth = maxWidth;
    const ratio = Math.min(maxImgWidth / image.width, imgHeight / image.height);
    const imgW = image.width * ratio;
    const imgH = image.height * ratio;
    page.drawImage(image, {
      x: (w - imgW) / 2,
      y: 4.2 + (imgHeight - imgH) / 2,
      width: imgW,
      height: imgH,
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
