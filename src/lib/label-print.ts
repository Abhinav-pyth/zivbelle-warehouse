'use client';

import JsBarcode from 'jsbarcode';
import type { LabelData } from '@/components/barcode/product-label';

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] as string));
}

/** Dedicated 50 mm x 25 mm print stylesheet. Each label is exactly one page. */
export const LABEL_PRINT_CSS = `
@page { size: 50mm 25mm; margin: 0; }
html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
body { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
.ziv-label {
  width: 50mm; height: 25mm; box-sizing: border-box; padding: 2mm 2.8mm 1.4mm;
  background: #fff; color: #000; overflow: hidden; display: flex; flex-direction: column;
  font-family: Arial, Helvetica, sans-serif; page-break-after: always; break-after: page;
  page-break-inside: avoid; break-inside: avoid;
}
.ziv-label:last-child { page-break-after: auto; break-after: auto; }
.ziv-brand { font-size: 7pt; font-weight: 800; letter-spacing: 0.08em; line-height: 1; }
.ziv-product { font-size: 6pt; font-weight: 500; margin-top: 0.7mm; line-height: 1.05; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ziv-line { font-size: 5.4pt; margin-top: 0.2mm; line-height: 1.05; white-space: nowrap; }
.ziv-colour { margin-top: 0.6mm; }
.ziv-sku { font-weight: 700; margin-top: 0.5mm; }
.ziv-bars { flex: 1; min-height: 0; margin-top: 0.5mm; display: flex; align-items: center; justify-content: center; }
.ziv-bars svg { width: 100%; height: 100%; display: block; }
`;

/** Creates standalone SVG markup for a Code 128 barcode using JsBarcode. */
export function barcodeSvgMarkup(value: string) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  JsBarcode(svg, value, { format: 'CODE128', width: 1.6, height: 36, displayValue: false, margin: 0, background: '#ffffff', lineColor: '#000000' });
  svg.setAttribute('preserveAspectRatio', 'none');
  return new XMLSerializer().serializeToString(svg);
}

export interface PrinterCalibration {
  /** Shift label content right (mm). Negative moves left. */
  offsetX: number;
  /** Shift label content down (mm). Negative moves up. */
  offsetY: number;
}

export const PRINTER_CALIBRATION_KEY = 'ziv_printer_calibration';

export function clampCalibration(value: Partial<PrinterCalibration> | null | undefined): PrinterCalibration {
  const num = (n: unknown) => Math.max(-3, Math.min(3, Number.isFinite(Number(n)) ? Number(n) : 0));
  return { offsetX: Math.round(num(value?.offsetX) * 10) / 10, offsetY: Math.round(num(value?.offsetY) * 10) / 10 };
}

/** Saved calibration offsets for the thermal printer, kept in this browser. */
export function getPrinterCalibration(): PrinterCalibration {
  if (typeof window === 'undefined') return { offsetX: 0, offsetY: 0 };
  try {
    return clampCalibration(JSON.parse(window.localStorage.getItem(PRINTER_CALIBRATION_KEY) ?? '{}'));
  } catch {
    return { offsetX: 0, offsetY: 0 };
  }
}

/** Padding that moves the label content by the saved offset in millimetres. */
export function calibrationCss(c: PrinterCalibration) {
  const top = Math.max(0, 2 + c.offsetY);
  const right = Math.max(0, 2.8 - c.offsetX);
  const bottom = Math.max(0, 1.4 - c.offsetY);
  const left = Math.max(0, 2.8 + c.offsetX);
  return `\n.ziv-label { padding: ${top}mm ${right}mm ${bottom}mm ${left}mm; }\n`;
}

/** Full HTML document for a print job. One label per 50 x 25 mm page, no app chrome or scaling. */
export function buildProductLabelsPrintHtml(labels: LabelData[], calibration: PrinterCalibration = { offsetX: 0, offsetY: 0 }) {
  const pages = labels.map((l) => `
    <div class="ziv-label">
      <div class="ziv-brand">ZIVBELLE</div>
      <div class="ziv-product">${escapeHtml(l.productName)}</div>
      <div class="ziv-line ziv-colour">Colour: ${escapeHtml(l.colour)}</div>
      <div class="ziv-line">Size: ${escapeHtml(l.size)}</div>
      <div class="ziv-line ziv-sku">SKU: ${escapeHtml(l.sku)}</div>
      <div class="ziv-bars">${barcodeSvgMarkup(l.sku)}</div>
    </div>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Zivbelle product labels 50 x 25 mm</title><style>${LABEL_PRINT_CSS}${calibrationCss(clampCalibration(calibration))}</style></head><body>${pages}</body></html>`;
}

/**
 * Sends the print document to the browser print dialog through a hidden iframe.
 * The iframe stays alive until the dialog closes so the job is not cut short.
 */
export function printProductLabels(labels: LabelData[], calibration?: PrinterCalibration) {
  const html = buildProductLabelsPrintHtml(labels, calibration ?? getPrinterCalibration());
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument;
  if (!doc) { iframe.remove(); throw new Error('Could not prepare the print document.'); }
  doc.open();
  doc.write(html);
  doc.close();
  const cleanup = () => window.setTimeout(() => iframe.remove(), 500);
  window.setTimeout(() => {
    const win = iframe.contentWindow;
    if (!win) { iframe.remove(); return; }
    win.addEventListener('afterprint', cleanup, { once: true });
    win.focus();
    win.print();
    // Fallback cleanup for browsers that do not fire afterprint reliably
    window.setTimeout(() => { if (document.body.contains(iframe)) iframe.remove(); }, 120000);
  }, 150);
}
