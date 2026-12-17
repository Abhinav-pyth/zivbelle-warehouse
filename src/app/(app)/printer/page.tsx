import type { Metadata } from 'next';
import { requirePageUser } from '@/lib/auth';
import { PrinterClient } from './printer-client';

export const metadata: Metadata = { title: 'Printer Test & Calibration' };

export default async function PrinterPage() {
  await requirePageUser('barcodes.generate');
  return <PrinterClient />;
}
