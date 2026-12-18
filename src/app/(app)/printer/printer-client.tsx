'use client';

import * as React from 'react';
import { Printer, RotateCcw, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/form';
import { Alert, PageHeader } from '@/components/ui/feedback';
import { useToast } from '@/components/ui/toast';
import {
  PRINTER_CALIBRATION_KEY, clampCalibration, getPrinterCalibration, type PrinterCalibration,
} from '@/lib/printer-calibration';

interface PrintLogEntry { time: string; label: string }

const LOG_KEY = 'ziv_printer_test_log';
const TEST_LABEL = { productName: "Women's Casual Flats - Printer Test", colour: 'Black', size: 'UK 6', sku: 'ZB-TEST-0001' };

function readLog(): PrintLogEntry[] {
  try {
    const raw = window.localStorage.getItem(LOG_KEY);
    const list = raw ? (JSON.parse(raw) as PrintLogEntry[]) : [];
    return Array.isArray(list) ? list.slice(0, 10) : [];
  } catch {
    return [];
  }
}

export function PrinterClient() {
  const { toast } = useToast();
  const [cal, setCal] = React.useState<PrinterCalibration>({ offsetX: 0, offsetY: 0 });
  const [log, setLog] = React.useState<PrintLogEntry[]>([]);

  React.useEffect(() => {
    setCal(getPrinterCalibration());
    setLog(readLog());
  }, []);

  function persist(next: PrinterCalibration, message: string) {
    const clean = clampCalibration(next);
    try { window.localStorage.setItem(PRINTER_CALIBRATION_KEY, JSON.stringify(clean)); } catch { /* storage may be blocked */ }
    setCal(clean);
    toast(message, 'success');
  }

  async function testPrint(label: string) {
    const { printProductLabels } = await import('@/lib/label-print');
    printProductLabels([{ ...TEST_LABEL, productName: `${TEST_LABEL.productName} - ${label}` }], cal);
    const entry = { time: new Date().toISOString(), label };
    const next = [entry, ...log].slice(0, 10);
    try { window.localStorage.setItem(LOG_KEY, JSON.stringify(next)); } catch { /* storage may be blocked */ }
    setLog(next);
    toast('Test label sent to the print dialog. Choose the Helett H30CPro printer.', 'info');
  }

  return (
    <div>
      <PageHeader
        title="Printer Test & Calibration"
        description="Print a 50 x 25 mm test label and adjust the offset for the Helett H30CPro thermal printer. Settings are saved in this browser."
      />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card>
          <CardContent className="space-y-4 p-5">
            <Alert variant="info" title="How to calibrate">
              In the print dialog set paper size to 50 x 25 mm, margins to none, and scale to 100%. Print a test label.
              If the text sits too far left or up, increase the offset to move it right or down. Use small steps (0.5 mm).
            </Alert>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Horizontal offset (mm)" htmlFor="cal-x" hint="Positive moves the content right.">
                <Input id="cal-x" type="number" step="0.5" min={-3} max={3} value={cal.offsetX} onChange={(e) => setCal({ ...cal, offsetX: Number(e.target.value) || 0 })} />
              </Field>
              <Field label="Vertical offset (mm)" htmlFor="cal-y" hint="Positive moves the content down.">
                <Input id="cal-y" type="number" step="0.5" min={-3} max={3} value={cal.offsetY} onChange={(e) => setCal({ ...cal, offsetY: Number(e.target.value) || 0 })} />
              </Field>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => testPrint('test')}><Printer /> Print test label</Button>
              <Button variant="secondary" onClick={() => persist(cal, 'Calibration saved for this browser.')}><Save /> Save calibration</Button>
              <Button variant="ghost" onClick={() => { setCal({ offsetX: 0, offsetY: 0 }); persist({ offsetX: 0, offsetY: 0 }, 'Calibration reset to zero.'); }}><RotateCcw /> Reset to zero</Button>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <h2 className="mb-2 text-sm font-semibold text-ink">Label preview (50 x 25 mm)</h2>
            <div className="mx-auto flex h-[25mm] w-[50mm] flex-col overflow-hidden border border-dashed border-neutral-400 bg-white p-2 text-black" style={{ paddingLeft: `${2.8 + cal.offsetX}mm`, paddingTop: `${2 + cal.offsetY}mm` }}>
              <p className="text-[7pt] font-extrabold leading-none tracking-wider">ZIVBELLE</p>
              <p className="mt-0.5 truncate text-[6pt] leading-tight">{TEST_LABEL.productName}</p>
              <p className="text-[5.4pt] leading-tight">Colour: {TEST_LABEL.colour}</p>
              <p className="text-[5.4pt] leading-tight">Size: {TEST_LABEL.size}</p>
              <p className="text-[5.4pt] font-bold leading-tight">SKU: {TEST_LABEL.sku}</p>
              <div className="mt-0.5 flex flex-1 items-end gap-[1px] pb-0.5" aria-hidden="true">
                {Array.from({ length: 38 }, (_, i) => <span key={i} className="h-full bg-black" style={{ width: i % 3 === 0 ? 2 : 1 }} />)}
              </div>
            </div>
            <p className="mt-2 text-center text-xs text-neutral-500">Saved offsets: X {cal.offsetX} mm, Y {cal.offsetY} mm</p>
            <h3 className="mt-4 text-sm font-semibold text-ink">Recent test prints</h3>
            {log.length === 0 ? <p className="mt-1 text-xs text-neutral-500">No test prints in this browser yet.</p> : (
              <ul className="mt-1 space-y-1 text-xs text-neutral-600">
                {log.map((e, i) => <li key={i}>{new Date(e.time).toLocaleString('en-IN')} · {e.label}</li>)}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
