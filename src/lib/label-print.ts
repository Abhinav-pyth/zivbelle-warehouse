'use client';

import JsBarcode from 'jsbarcode';
import type { LabelData } from '@/components/barcode/product-label';
import { calibrationCss, clampCalibration, getPrinterCalibration, type PrinterCalibration } from './printer-calibration';

export { PRINTER_CALIBRATION_KEY, calibrationCss, clampCalibration, getPrinterCalibration } from './printer-calibration';
export type { PrinterCalibration } from './printer-calibration';

function formatMrp(value: number | string | null | undefined) {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return '';
  return `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] as string));
}

export type LabelOrientation = 'landscape' | 'portrait';

/** Dedicated product label print stylesheet. Each label is exactly one page. */
export function labelPrintCss(orientation: LabelOrientation = 'landscape') {
  const width = orientation === 'portrait' ? 25 : 50;
  const height = orientation === 'portrait' ? 50 : 25;
  const padding = orientation === 'portrait' ? '2mm 2mm 1.4mm' : '2mm 2.8mm 1.4mm';
  return `
@page { size: ${width}mm ${height}mm; margin: 0; }
html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
body { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
.ziv-label {
  width: ${width}mm; height: ${height}mm; box-sizing: border-box; padding: ${padding};
  background: #fff; color: #000; overflow: hidden; display: flex; flex-direction: column;
  font-family: Arial, Helvetica, sans-serif; page-break-after: always; break-after: page;
  page-break-inside: avoid; break-inside: avoid;
}
.ziv-label:last-child { page-break-after: auto; break-after: auto; }
.ziv-brand { font-size: 7pt; font-weight: 800; letter-spacing: 0.08em; line-height: 1; }
.ziv-product { font-size: 6pt; font-weight: 500; margin-top: 0.7mm; line-height: 1.05; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ziv-line { font-size: 5.4pt; margin-top: 0.2mm; line-height: 1.05; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ziv-colour { margin-top: 0.6mm; }
.ziv-sku { font-weight: 700; margin-top: 0.5mm; }
.ziv-mrp { font-weight: 700; margin-top: 0.2mm; }
.ziv-bars { flex: 1; min-height: 0; margin-top: 0.5mm; display: flex; align-items: center; justify-content: center; }
.ziv-bars svg { width: auto; height: 100%; max-width: 100%; display: block; }
`;
}

export const LABEL_PRINT_CSS = labelPrintCss('landscape');

/** Creates standalone SVG markup for a Code 128 barcode using JsBarcode. */
export function barcodeSvgMarkup(value: string) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  JsBarcode(svg, value, { format: 'CODE128', width: 1.6, height: 36, displayValue: false, margin: 10, background: '#ffffff', lineColor: '#000000' });
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  return new XMLSerializer().serializeToString(svg);
}

/** Full HTML document for a print job. One label per 50 x 25 mm page, no app chrome or scaling. */
export function buildProductLabelsPrintHtml(labels: LabelData[], calibration: PrinterCalibration = { offsetX: 0, offsetY: 0 }, orientation: LabelOrientation = 'landscape') {
  const pages = labels.map((l) => `
    <div class="ziv-label">
      <div class="ziv-brand">ZIVBELLE</div>
      <div class="ziv-product">Model: ${escapeHtml(l.productName)}</div>
      <div class="ziv-line ziv-colour">Colour: ${escapeHtml(l.colour)} | Size: ${escapeHtml(l.size)}</div>
      ${l.mrp != null ? `<div class="ziv-line ziv-mrp">MRP: ${escapeHtml(formatMrp(l.mrp))} (Incl. of all taxes)</div>` : ''}
      <div class="ziv-line ziv-sku">SKU: ${escapeHtml(l.sku)}</div>
      <div class="ziv-bars">${barcodeSvgMarkup(l.sku)}</div>
    </div>`).join('');
  const sizeTitle = orientation === 'portrait' ? '25 x 50 mm' : '50 x 25 mm';
  return `<!doctype html><html><head><meta charset="utf-8"><title>Zivbelle product labels ${sizeTitle}</title><style>${labelPrintCss(orientation)}${calibrationCss(clampCalibration(calibration))}</style></head><body>${pages}</body></html>`;
}

/**
 * Sends the print document to the browser print dialog through a hidden iframe.
 * The iframe stays alive until the dialog closes so the job is not cut short.
 */
export function printProductLabels(labels: LabelData[], calibration?: PrinterCalibration, orientation: LabelOrientation = 'landscape') {
  const html = buildProductLabelsPrintHtml(labels, calibration ?? getPrinterCalibration(), orientation);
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
