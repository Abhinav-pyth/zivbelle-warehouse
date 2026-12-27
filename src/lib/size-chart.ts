// Shoe size chart: EU size is the size used in this app. UK and US sizes and
// foot length are shown for reference only.

export interface SizeChartRow {
  eu: number;
  uk: number;
  us: number;
  footLengthCm: number;
}

export const SIZE_CHART: SizeChartRow[] = [
  { eu: 36, uk: 3, us: 5, footLengthCm: 22.9 },
  { eu: 37, uk: 4, us: 6, footLengthCm: 23.6 },
  { eu: 38, uk: 5, us: 7, footLengthCm: 24.3 },
  { eu: 39, uk: 6, us: 8, footLengthCm: 24.9 },
  { eu: 40, uk: 7, us: 9, footLengthCm: 25.6 },
  { eu: 41, uk: 8, us: 10, footLengthCm: 26.3 },
  { eu: 42, uk: 9, us: 11, footLengthCm: 27.0 },
  { eu: 43, uk: 10, us: 12, footLengthCm: 28.0 },
];

/** EU shoe size for a UK size (EU = UK + 33). */
export function ukToEu(uk: number) {
  return uk + 33;
}

/** EU shoe sizes used by the master size list. */
export const EU_SIZES = Array.from({ length: 10 }, (_, i) => 36 + i);
