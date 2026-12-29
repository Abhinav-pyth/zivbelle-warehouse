'use client';

import * as React from 'react';
import JsBarcode from 'jsbarcode';

export interface LabelData {
  sku: string;
  productName: string;
  colour: string;
  size: string;
  mrp?: number | string | null;
  orientation?: 'landscape' | 'portrait';
}

export const LABEL_ORIENTATION_MM = {
  landscape: { width: 50, height: 25, padding: '2mm 2.8mm 1.4mm' },
  portrait: { width: 25, height: 50, padding: '2mm 2mm 1.4mm' },
} as const;

function formatMrp(value: number | string | null | undefined) {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return '';
  return `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

/** Visual 50 mm x 25 mm product label. JsBarcode renders the Code 128 SVG in the browser. */
export function ProductLabel({ label, orientation = 'landscape' }: { label: LabelData; orientation?: 'landscape' | 'portrait' }) {
  const dims = LABEL_ORIENTATION_MM[orientation] ?? LABEL_ORIENTATION_MM.landscape;
  const svgRef = React.useRef<SVGSVGElement>(null);
  React.useEffect(() => {
    if (!svgRef.current) return;
    try {
      JsBarcode(svgRef.current, label.sku, {
        format: 'CODE128',
        width: 1.6,
        height: 36,
        displayValue: false,
        margin: 10,
        background: '#ffffff',
        lineColor: '#000000',
      });
      svgRef.current.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    } catch {
      // Invalid characters are prevented by server-side SKU validation; leave the barcode area empty.
    }
  }, [label.sku]);

  return (
    <div
      className="product-label"
      style={{
        width: `${dims.width}mm`, height: `${dims.height}mm`, boxSizing: 'border-box', padding: dims.padding, background: '#fff', color: '#000',
        fontFamily: 'Arial, Helvetica, sans-serif', overflow: 'hidden', display: 'flex', flexDirection: 'column',
      }}
    >
      <div style={{ fontSize: '7pt', fontWeight: 800, letterSpacing: '0.08em', lineHeight: 1, color: '#000' }}>ZIVBELLE</div>
      <div style={{ fontSize: '6pt', fontWeight: 600, marginTop: '0.7mm', lineHeight: 1.05, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: '#000' }}>Model: {label.productName}</div>
      <div style={{ fontSize: '5.4pt', marginTop: '0.6mm', lineHeight: 1.05, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: '#000' }}>Colour: {label.colour} | Size: {label.size}</div>
      {label.mrp != null ? <div style={{ fontSize: '5.4pt', marginTop: '0.2mm', lineHeight: 1.05, whiteSpace: 'nowrap', fontWeight: 700, color: '#000' }}>MRP: {formatMrp(label.mrp)} (Incl. of all taxes)</div> : null}
      <div style={{ fontSize: '5.4pt', fontWeight: 700, marginTop: '0.5mm', lineHeight: 1.05, whiteSpace: 'nowrap', color: '#000' }}>SKU: {label.sku}</div>
      <div style={{ flex: 1, minHeight: 0, marginTop: '0.5mm', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <svg ref={svgRef} style={{ width: 'auto', height: '100%', maxWidth: '100%', display: 'block' }} aria-label={`Code 128 barcode for ${label.sku}`} />
      </div>
    </div>
  );
}
