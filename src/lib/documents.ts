import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { OrderDetail } from './orders';
import type { InvoiceDetail } from './invoices';
import { invoiceState, INVOICE_STATE_LABELS } from './invoices';
import { MM_TO_PT } from './barcode';

const A4 = { width: 210 * MM_TO_PT, height: 297 * MM_TO_PT };

/** Standard PDF fonts use WinAnsi; replace unsupported characters so drawText never throws. */
function pdfSafe(value: unknown): string {
  return String(value ?? '').replace(/[^\x20-\x7E]/g, '?');
}

/** A4 packing slip PDF for a picked/packed order. */
export async function generatePackingSlipPdf(order: OrderDetail): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const page = pdf.addPage([A4.width, A4.height]);
  const black = rgb(0, 0, 0);
  const grey = rgb(0.35, 0.35, 0.35);
  const m = 42;
  let y = A4.height - 48;

  const text = (t: string, x: number, yy: number, size = 10, f = font, color = black) =>
    page.drawText(pdfSafe(t), { x, y: yy, size, font: f, color });

  const rule = () => {
    page.drawLine({ start: { x: m, y }, end: { x: A4.width - m, y }, thickness: 0.7, color: rgb(0.8, 0.8, 0.8) });
  };

  text('ZIVBELLE', m, y, 22, bold);
  text('LIFESTYLE PRIVATE LIMITED', m, y - 14, 8.5, font, grey);
  text('PACKING SLIP', A4.width - m - 108, y - 2, 14, bold);
  y -= 38;
  rule();
  y -= 22;

  text(`Order: ${order.orderNumber}`, m, y, 10.5, bold);
  text(`Date: ${new Date(order.orderDate).toLocaleDateString('en-IN')}`, 310, y, 10, font);
  y -= 16;
  text(`Channel: ${order.channel.name}${order.externalOrderId ? ` (${order.externalOrderId})` : ''}`, m, y, 9.5, font);
  text(`Payment: ${order.paymentStatus}${order.paymentMethod ? ` / ${order.paymentMethod}` : ''}`, 310, y, 9.5, font);
  y -= 24;

  const col2 = 310;
  text('SHIP TO', m, y, 9, bold, grey);
  text('ORDER VALUE', col2, y, 9, bold, grey);
  y -= 15;
  const c = order.customer;
  const addr = [c.name, c.addressLine1, c.addressLine2 ?? '', `${c.city}, ${c.state} - ${c.pincode}`, c.country, `Phone: ${c.phone}`].filter(Boolean);
  addr.forEach((line, i) => text(line.slice(0, 52), m, y - i * 13.5, i === 0 ? 10.5 : 9.5, i === 0 ? bold : font));
  text(`Rs. ${Number(order.totalAmount).toFixed(2)}`, col2, y, 12, bold);
  text(`Items: ${order.items.reduce((s, i) => s + i.quantity, 0)}`, col2, y - 16, 9.5, font);
  if (order.packedBy) text(`Packed by: ${order.packedBy.name}`, col2, y - 31, 9, font);
  if (order.packedAt) text(`Packed at: ${new Date(order.packedAt).toLocaleString('en-IN')}`, col2, y - 45, 8.5, font, grey);
  y -= Math.max(addr.length * 13.5 + 18, 90);

  rule();
  y -= 18;
  text('SKU', m, y, 9, bold, grey);
  text('PRODUCT', 150, y, 9, bold, grey);
  text('VARIANT', 360, y, 9, bold, grey);
  text('QTY', 490, y, 9, bold, grey);
  y -= 8;
  rule();
  y -= 17;
  for (const item of order.items) {
    text(item.skuSnapshot, m, y, 9.5, bold);
    text(item.productNameSnapshot.slice(0, 34), 150, y, 9.5, font);
    text(item.variantLabelSnapshot.slice(0, 22), 360, y, 9.5, font);
    text(String(item.quantity), 490, y, 10, bold);
    y -= 17;
    if (y < 110) break;
  }
  rule();
  y -= 22;
  text('Thank you for shopping with Zivbelle.', m, y, 10, bold);
  text('For returns or support, contact us through the Zivbelle website with your order number.', m, y - 15, 8.5, font, grey);
  return pdf.save();
}

export interface GstInvoiceCompanyInfo {
  name?: string;
  address?: string;
  gstin?: string;
  phone?: string;
  email?: string;
}

export interface PurchaseOrderPdfData {
  poNumber: string;
  status: string;
  orderDate: Date | string;
  expectedDeliveryDate: Date | string | null;
  notes: string | null;
  totalAmount: number | string | { toString(): string };
  supplier: {
    name: string;
    contactPerson: string | null;
    phone: string | null;
    email: string | null;
    gstin: string | null;
    address: string | null;
  };
  createdBy: { name: string } | null;
  approvedBy: { name: string } | null;
  items: {
    quantity: number;
    receivedQty: number;
    unitCost: number | string | { toString(): string };
    variant: { sku: string; product: { name: string }; colour: { name: string }; size: { label: string } };
  }[];
}

/** A4 purchase order PDF that can be sent to a supplier. */
export async function generatePurchaseOrderPdf(po: PurchaseOrderPdfData, company?: GstInvoiceCompanyInfo): Promise<Uint8Array> {
  const seller = {
    name: company?.name || process.env.COMPANY_NAME || 'ZIVBELLE LIFESTYLE PRIVATE LIMITED',
    address: company?.address || process.env.COMPANY_ADDRESS || 'Indore, Madhya Pradesh, India',
    gstin: company?.gstin || process.env.COMPANY_GSTIN || '',
    phone: company?.phone || process.env.COMPANY_PHONE || '',
    email: company?.email || process.env.COMPANY_EMAIL || '',
  };

  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const black = rgb(0, 0, 0);
  const grey = rgb(0.35, 0.35, 0.35);
  const m = 42;
  let page = pdf.addPage([A4.width, A4.height]);
  let y = A4.height - 48;

  const text = (t: string, x: number, yy: number, size = 10, f = font, color = black) =>
    page.drawText(pdfSafe(t), { x, y: yy, size, font: f, color });
  const rule = (yy: number) => page.drawLine({ start: { x: m, y: yy }, end: { x: A4.width - m, y: yy }, thickness: 0.7, color: rgb(0.8, 0.8, 0.8) });

  const cols = { no: m, sku: m + 24, product: m + 120, variant: m + 272, qty: 420, rate: 466, amount: 506 };
  const drawTableHeader = () => {
    text('#', cols.no, y, 8.5, bold, grey);
    text('SKU', cols.sku, y, 8.5, bold, grey);
    text('PRODUCT', cols.product, y, 8.5, bold, grey);
    text('VARIANT', cols.variant, y, 8.5, bold, grey);
    text('QTY', cols.qty, y, 8.5, bold, grey);
    text('RATE', cols.rate, y, 8.5, bold, grey);
    text('AMOUNT', cols.amount, y, 8.5, bold, grey);
    y -= 8;
    rule(y);
    y -= 15;
  };

  text(seller.name, m, y, 15, bold);
  text('PURCHASE ORDER', A4.width - m - 126, y, 14, bold);
  y -= 15;
  text(seller.address, m, y, 9, font, grey);
  y -= 12;
  if (seller.gstin) text(`GSTIN: ${seller.gstin}`, m, y, 9, font, grey);
  if (seller.phone) text(`Phone: ${seller.phone}`, 310, y, 9, font, grey);
  y -= 12;
  if (seller.email) text(`Email: ${seller.email}`, m, y, 9, font, grey);
  y -= 14;
  rule(y);
  y -= 18;

  text(`PO no.: ${po.poNumber}`, m, y, 10, bold);
  text(`Status: ${po.status.replace(/_/g, ' ')}`, 310, y, 9.5, font);
  y -= 14;
  text(`Order date: ${new Date(po.orderDate).toLocaleDateString('en-IN')}`, m, y, 9.5, font);
  text(
    `Expected delivery: ${po.expectedDeliveryDate ? new Date(po.expectedDeliveryDate).toLocaleDateString('en-IN') : 'As agreed'}`,
    310,
    y,
    9.5,
    font,
  );
  y -= 20;

  text('SUPPLIER', m, y, 9, bold, grey);
  y -= 14;
  const supplier = po.supplier;
  const supplierLines = [
    supplier.name,
    supplier.contactPerson ? `Contact: ${supplier.contactPerson}` : '',
    supplier.address ?? '',
    supplier.phone ? `Phone: ${supplier.phone}` : '',
    supplier.email ? `Email: ${supplier.email}` : '',
    supplier.gstin ? `GSTIN: ${supplier.gstin}` : '',
  ].filter(Boolean);
  supplierLines.slice(0, 8).forEach((line, i) => text(String(line).slice(0, 70), m, y - i * 12.5, i === 0 ? 10 : 9, i === 0 ? bold : font));
  y -= Math.max(supplierLines.slice(0, 8).length * 12.5 + 12, 46);
  rule(y);
  y -= 16;

  drawTableHeader();

  let totalUnits = 0;
  let totalValue = 0;
  po.items.forEach((item, index) => {
    if (y < 110) {
      page = pdf.addPage([A4.width, A4.height]);
      y = A4.height - 48;
      text(`PO ${po.poNumber} (continued)`, m, y, 10, bold);
      y -= 22;
      drawTableHeader();
    }
    const unitCost = Number(item.unitCost);
    const lineTotal = unitCost * item.quantity;
    totalUnits += item.quantity;
    totalValue += lineTotal;
    text(String(index + 1), cols.no, y, 8.5, font);
    text(item.variant.sku, cols.sku, y, 8.5, bold);
    text(item.variant.product.name.slice(0, 30), cols.product, y, 8.5, font);
    text(`${item.variant.colour.name} / ${item.variant.size.label}`.slice(0, 22), cols.variant, y, 8.5, font);
    text(String(item.quantity), cols.qty, y, 8.5, font);
    text(unitCost.toFixed(2), cols.rate, y, 8.5, font);
    text(lineTotal.toFixed(2), cols.amount, y, 8.5, font);
    y -= 14;
  });

  y -= 4;
  rule(y);
  y -= 16;
  text(`Total quantity: ${totalUnits} units`, m, y, 9.5, font);
  text(`Total amount: Rs. ${totalValue.toFixed(2)}`, 330, y, 11, bold);
  y -= 6;
  if (Number(po.totalAmount) !== totalValue) {
    y -= 12;
    text(`Order total: Rs. ${Number(po.totalAmount).toFixed(2)}`, 330, y, 9.5, font);
  }
  y -= 16;

  if (po.notes) {
    rule(y);
    y -= 14;
    text('NOTES', m, y, 8.5, bold, grey);
    y -= 12;
    for (const line of po.notes.split('\n').slice(0, 6)) {
      if (y < 70) break;
      text(line.slice(0, 100), m, y, 8.5, font);
      y -= 11;
    }
    y -= 6;
  }

  text(`Prepared by: ${po.createdBy?.name ?? 'Zivbelle Inventory Manager'}`, m, Math.max(y, 62), 8.5, font, grey);
  text('This is a computer-generated purchase order. Please confirm quantity, rate and delivery date.', m, 48, 8, font, grey);

  return pdf.save();
}

/** A4 GST tax invoice PDF for an order. */
export async function generateGstInvoicePdf(order: OrderDetail, company?: GstInvoiceCompanyInfo): Promise<Uint8Array> {
  const seller = {
    name: company?.name || process.env.COMPANY_NAME || 'ZIVBELLE LIFESTYLE PRIVATE LIMITED',
    address: company?.address || process.env.COMPANY_ADDRESS || 'Indore, Madhya Pradesh, India',
    gstin: company?.gstin || process.env.COMPANY_GSTIN || '23AADCZ1104E1ZZ',
    phone: company?.phone || process.env.COMPANY_PHONE || '',
    email: company?.email || process.env.COMPANY_EMAIL || '',
  };

  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const page = pdf.addPage([A4.width, A4.height]);
  const black = rgb(0, 0, 0);
  const grey = rgb(0.35, 0.35, 0.35);
  const m = 42;
  let y = A4.height - 48;

  const text = (t: string, x: number, yy: number, size = 10, f = font, color = black) =>
    page.drawText(pdfSafe(t), { x, y: yy, size, font: f, color });
  const rule = (yy: number) => page.drawLine({ start: { x: m, y: yy }, end: { x: A4.width - m, y: yy }, thickness: 0.7, color: rgb(0.8, 0.8, 0.8) });

  text(seller.name, m, y, 15, bold);
  text('TAX INVOICE', A4.width - m - 92, y, 14, bold);
  y -= 15;
  text(seller.address, m, y, 9, font, grey);
  y -= 12;
  if (seller.gstin) text(`GSTIN: ${seller.gstin}`, m, y, 9, font, grey);
  if (seller.phone) text(`Phone: ${seller.phone}`, 310, y, 9, font, grey);
  y -= 12;
  if (seller.email) text(`Email: ${seller.email}`, m, y, 9, font, grey);
  y -= 14;
  rule(y);
  y -= 18;

  text(`Invoice no.: ${order.orderNumber}`, m, y, 10, bold);
  text(`Invoice date: ${new Date(order.orderDate).toLocaleDateString('en-IN')}`, 310, y, 9.5, font);
  y -= 14;
  text(`Channel: ${order.channel.name}${order.externalOrderId ? ` (${order.externalOrderId})` : ''}`, m, y, 9, font);
  text(`Payment: ${order.paymentStatus}${order.paymentMethod ? ` / ${order.paymentMethod}` : ''}`, 310, y, 9, font);
  y -= 20;

  const intraState = (order.customer.state || '').trim().toLowerCase() === 'madhya pradesh';
  text('BILL TO', m, y, 9, bold, grey);
  text('SHIP TO', 310, y, 9, bold, grey);
  y -= 14;
  const c = order.customer;
  const billLines = [c.name, c.addressLine1, c.addressLine2 ?? '', `${c.city}, ${c.state} - ${c.pincode}`, c.country, c.phone ? `Phone: ${c.phone}` : '', c.email ? `Email: ${c.email}` : ''].filter(Boolean);
  const shipLines = billLines;
  billLines.forEach((line, i) => text(String(line).slice(0, 48), m, y - i * 12.5, i === 0 ? 10 : 9, i === 0 ? bold : font));
  shipLines.forEach((line, i) => text(String(line).slice(0, 48), 310, y - i * 12.5, i === 0 ? 10 : 9, i === 0 ? bold : font));
  y -= Math.max(billLines.length * 12.5 + 12, 70);
  rule(y);
  y -= 16;

  const cols = { hsn: m, desc: m + 58, qty: 285, unit: 320, taxable: 370, rate: 420, tax: 455, total: 495 };
  text('HSN', cols.hsn, y, 8.5, bold, grey);
  text('DESCRIPTION', cols.desc, y, 8.5, bold, grey);
  text('QTY', cols.qty, y, 8.5, bold, grey);
  text('UNIT', cols.unit, y, 8.5, bold, grey);
  text('TAXABLE', cols.taxable, y, 8.5, bold, grey);
  text('GST%', cols.rate, y, 8.5, bold, grey);
  text('GST', cols.tax, y, 8.5, bold, grey);
  text('TOTAL', cols.total, y, 8.5, bold, grey);
  y -= 8;
  rule(y);
  y -= 15;

  const taxByRate = new Map<number, { taxable: number; tax: number }>();
  let taxableTotal = 0;
  let taxTotal = 0;
  for (const item of order.items) {
    const rate = Number(item.variant.product.gstRate ?? 0);
    const lineTotal = Number(item.lineTotal);
    const taxable = rate > 0 ? lineTotal / (1 + rate / 100) : lineTotal;
    const tax = lineTotal - taxable;
    taxableTotal += taxable;
    taxTotal += tax;
    const bucket = taxByRate.get(rate) ?? { taxable: 0, tax: 0 };
    bucket.taxable += taxable;
    bucket.tax += tax;
    taxByRate.set(rate, bucket);

    text(String(item.variant.product.hsnCode ?? ''), cols.hsn, y, 8.5, font);
    text(item.productNameSnapshot.slice(0, 26), cols.desc, y, 8.5, font);
    text(String(item.quantity), cols.qty, y, 8.5, font);
    text(Number(item.unitPrice).toFixed(2), cols.unit, y, 8.5, font);
    text(taxable.toFixed(2), cols.taxable, y, 8.5, font);
    text(rate.toFixed(2), cols.rate, y, 8.5, font);
    text(tax.toFixed(2), cols.tax, y, 8.5, font);
    text(lineTotal.toFixed(2), cols.total, y, 8.5, font);
    y -= 14;
    if (y < 130) break;
  }

  y -= 4;
  rule(y);
  y -= 16;
  text(`Taxable value: Rs. ${taxableTotal.toFixed(2)}`, m, y, 9.5, font);
  text(`GST: Rs. ${taxTotal.toFixed(2)}`, 260, y, 9.5, font);
  text(`Shipping: Rs. ${Number(order.shippingCharges).toFixed(2)}`, 400, y, 9.5, font);
  y -= 14;
  text(`Discount: Rs. ${Number(order.discount).toFixed(2)}`, m, y, 9.5, font);
  text(`Total invoice value: Rs. ${Number(order.totalAmount).toFixed(2)}`, 310, y, 11, bold);
  y -= 20;
  rule(y);
  y -= 16;

  text('GST SUMMARY', m, y, 9.5, bold);
  y -= 14;
  text('Rate', m, y, 8.5, bold, grey);
  text('Taxable value', 120, y, 8.5, bold, grey);
  if (intraState) {
    text('CGST', 250, y, 8.5, bold, grey);
    text('SGST', 330, y, 8.5, bold, grey);
  } else {
    text('IGST', 250, y, 8.5, bold, grey);
  }
  text('Total tax', 420, y, 8.5, bold, grey);
  y -= 8;
  rule(y);
  y -= 14;

  for (const [rate, bucket] of [...taxByRate.entries()].sort((a, b) => a[0] - b[0])) {
    const half = intraState ? bucket.tax / 2 : 0;
    text(`${rate.toFixed(2)}%`, m, y, 8.5, font);
    text(bucket.taxable.toFixed(2), 120, y, 8.5, font);
    if (intraState) {
      text(half.toFixed(2), 250, y, 8.5, font);
      text(half.toFixed(2), 330, y, 8.5, font);
    } else {
      text(bucket.tax.toFixed(2), 250, y, 8.5, font);
    }
    text(bucket.tax.toFixed(2), 420, y, 8.5, font);
    y -= 13;
  }

  y -= 10;
  text('This is a computer-generated invoice.', m, y, 8, font, grey);
  text('Prices include applicable GST. Tax is calculated on the taxable value of each line.', m, y - 12, 8, font, grey);

  return pdf.save();
}

/** A4 tax invoice PDF for a sales invoice created in the Invoices page. */
export async function generateSalesInvoicePdf(invoice: InvoiceDetail, company?: GstInvoiceCompanyInfo, now = new Date()): Promise<Uint8Array> {
  const seller = {
    name: company?.name || process.env.COMPANY_NAME || 'ZIVBELLE LIFESTYLE PRIVATE LIMITED',
    address: company?.address || process.env.COMPANY_ADDRESS || 'Indore, Madhya Pradesh, India',
    gstin: company?.gstin || process.env.COMPANY_GSTIN || '',
    phone: company?.phone || process.env.COMPANY_PHONE || '',
    email: company?.email || process.env.COMPANY_EMAIL || '',
  };
  const { state, paidAmount, balance } = invoiceState(invoice, now);

  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const page = pdf.addPage([A4.width, A4.height]);
  const black = rgb(0, 0, 0);
  const grey = rgb(0.35, 0.35, 0.35);
  const m = 42;
  let y = A4.height - 48;

  const text = (t: string, x: number, yy: number, size = 10, f = font, color = black) =>
    page.drawText(pdfSafe(t), { x, y: yy, size, font: f, color });
  const rule = (yy: number) => page.drawLine({ start: { x: m, y: yy }, end: { x: A4.width - m, y: yy }, thickness: 0.7, color: rgb(0.8, 0.8, 0.8) });

  text(seller.name, m, y, 15, bold);
  text(invoice.status === 'CANCELLED' ? 'CANCELLED INVOICE' : 'TAX INVOICE', A4.width - m - 140, y, 13, bold);
  y -= 15;
  text(seller.address, m, y, 9, font, grey);
  y -= 12;
  if (seller.gstin) text(`GSTIN: ${seller.gstin}`, m, y, 9, font, grey);
  if (seller.phone) text(`Phone: ${seller.phone}`, 310, y, 9, font, grey);
  y -= 12;
  if (seller.email) text(`Email: ${seller.email}`, m, y, 9, font, grey);
  y -= 14;
  rule(y);
  y -= 18;

  text(`Invoice no.: ${invoice.invoiceNumber}`, m, y, 10, bold);
  text(`Status: ${INVOICE_STATE_LABELS[state]}`, 310, y, 9.5, font);
  y -= 14;
  text(`Invoice date: ${new Date(invoice.invoiceDate).toLocaleDateString('en-IN')}`, m, y, 9.5, font);
  text(`Due date: ${new Date(invoice.dueDate).toLocaleDateString('en-IN')}`, 310, y, 9.5, font);
  y -= 20;

  text('BILL TO', m, y, 9, bold, grey);
  y -= 14;
  const billLines = [
    invoice.customerName,
    ...(invoice.billingAddress ?? '').split('\n'),
    invoice.customerPhone ? `Phone: ${invoice.customerPhone}` : '',
    invoice.customerEmail ? `Email: ${invoice.customerEmail}` : '',
    invoice.customerGstin ? `GSTIN: ${invoice.customerGstin}` : '',
  ].filter(Boolean);
  billLines.slice(0, 7).forEach((line, i) => text(String(line).slice(0, 62), m, y - i * 12.5, i === 0 ? 10 : 9, i === 0 ? bold : font));
  y -= Math.max(billLines.slice(0, 7).length * 12.5 + 12, 50);
  rule(y);
  y -= 16;

  const cols = { hsn: m, desc: m + 58, qty: 285, unit: 320, taxable: 370, rate: 420, tax: 455, total: 495 };
  text('HSN', cols.hsn, y, 8.5, bold, grey);
  text('DESCRIPTION', cols.desc, y, 8.5, bold, grey);
  text('QTY', cols.qty, y, 8.5, bold, grey);
  text('UNIT', cols.unit, y, 8.5, bold, grey);
  text('TAXABLE', cols.taxable, y, 8.5, bold, grey);
  text('GST%', cols.rate, y, 8.5, bold, grey);
  text('GST', cols.tax, y, 8.5, bold, grey);
  text('TOTAL', cols.total, y, 8.5, bold, grey);
  y -= 8;
  rule(y);
  y -= 15;

  for (const item of invoice.items) {
    text(item.hsnCode ?? '', cols.hsn, y, 8.5, font);
    text(item.description.slice(0, 32), cols.desc, y, 8.5, font);
    text(String(Number(item.quantity)), cols.qty, y, 8.5, font);
    text(Number(item.unitPrice).toFixed(2), cols.unit, y, 8.5, font);
    text(Number(item.taxableAmount).toFixed(2), cols.taxable, y, 8.5, font);
    text(Number(item.gstRate).toFixed(2), cols.rate, y, 8.5, font);
    text(Number(item.gstAmount).toFixed(2), cols.tax, y, 8.5, font);
    text(Number(item.lineTotal).toFixed(2), cols.total, y, 8.5, font);
    y -= 14;
    if (y < 140) break;
  }

  y -= 4;
  rule(y);
  y -= 16;
  text(`Taxable value: Rs. ${Number(invoice.subtotal).toFixed(2)}`, m, y, 9.5, font);
  text(`GST: Rs. ${Number(invoice.gstAmount).toFixed(2)}`, 220, y, 9.5, font);
  text(`Total: Rs. ${Number(invoice.totalAmount).toFixed(2)}`, 380, y, 10.5, bold);
  y -= 14;
  text(`Paid: Rs. ${paidAmount.toFixed(2)}`, m, y, 9.5, font);
  text(`Balance due: Rs. ${balance.toFixed(2)}`, 310, y, 9.5, bold);
  y -= 18;

  if (invoice.payments.length > 0) {
    rule(y);
    y -= 16;
    text('PAYMENTS', m, y, 9, bold);
    y -= 13;
    for (const payment of invoice.payments.slice(0, 6)) {
      const parts = [
        new Date(payment.paidOn).toLocaleDateString('en-IN'),
        `Rs. ${Number(payment.amount).toFixed(2)}`,
        payment.method ?? '',
        payment.reference ?? '',
      ].filter(Boolean);
      text(parts.join('  |  '), m, y, 8.5, font);
      y -= 12;
    }
  }

  if (invoice.notes) {
    y -= 6;
    rule(y);
    y -= 14;
    text('NOTES', m, y, 8.5, bold, grey);
    y -= 12;
    for (const line of invoice.notes.split('\n').slice(0, 4)) {
      text(line.slice(0, 100), m, y, 8.5, font);
      y -= 11;
    }
  }

  text('This is a computer-generated invoice.', m, 50, 8, font, grey);
  return pdf.save();
}
