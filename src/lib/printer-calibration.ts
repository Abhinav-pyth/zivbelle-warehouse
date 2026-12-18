'use client';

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
