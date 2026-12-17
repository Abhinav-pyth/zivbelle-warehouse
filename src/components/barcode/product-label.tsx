'use client';

import * as React from 'react';
import JsBarcode from 'jsbarcode';

export interface LabelData {
  sku: string;
  productName: string;
  colour: string;
  size: string;
}

/** Visual 50 mm x 25 mm product label. JsBarcode renders the Code 128 SVG in the browser. */
export function ProductLabel({ label }: { label: LabelData }) {
  const svgRef = React.useRef<SVGSVGElement>(null);
  React.useEffect(() => {
    if (!svgRef.current) return;
    try {
      JsBarcode(svgRef.current, label.sku, {
        format: 'CODE128',
        width: 1.6,
        height: 36,
        displayValue: false,
        margin: 0,
        background: '#ffffff',
        lineColor: '#000000',
      });
      svgRef.current.setAttribute('preserveAspectRatio', 'none');
    } catch {
      // Invalid characters are prevented by server-side SKU validation; leave the barcode area empty.
    }
  }, [label.sku]);

  return (
    <div
      className="product-label"
      style={{
        width: '50mm', height: '25mm', boxSizing: 'border-box', padding: '2mm 2.8mm 1.4mm', background: '#fff', color: '#000',
        fontFamily: 'Arial, Helvetica, sans-serif', overflow: 'hidden', display: 'flex', flexDirection: 'column',
      }}
    >
      <div style={{ fontSize: '7pt', fontWeight: 800, letterSpacing: '0.08em', lineHeight: 1 }}>ZIVBELLE</div>
      <div style={{ fontSize: '6pt', fontWeight: 500, marginTop: '0.7mm', lineHeight: 1.05, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{label.productName}</div>
      <div style={{ fontSize: '5.4pt', marginTop: '0.6mm', lineHeight: 1.05, whiteSpace: 'nowrap' }}>Colour: {label.colour}</div>
      <div style={{ fontSize: '5.4pt', marginTop: '0.2mm', lineHeight: 1.05, whiteSpace: 'nowrap' }}>Size: {label.size}</div>
      <div style={{ fontSize: '5.4pt', fontWeight: 700, marginTop: '0.5mm', lineHeight: 1.05, whiteSpace: 'nowrap' }}>SKU: {label.sku}</div>
      <div style={{ flex: 1, minHeight: 0, marginTop: '0.5mm', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <svg ref={svgRef} style={{ width: '100%', height: '100%', display: 'block' }} aria-label={`Code 128 barcode for ${label.sku}`} />
      </div>
    </div>
  );
}
