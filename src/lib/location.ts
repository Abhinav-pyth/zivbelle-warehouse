/** Helpers for rack, shelf and bin picking locations. This file has no server-only imports. */

export interface LocationLike {
  code: string;
  rack?: string | null;
  shelf?: string | null;
  bin?: string | null;
  warehouse?: { code?: string | null; name?: string | null } | null;
}

function cleanPart(value: string | null | undefined): string {
  return (value ?? '').trim();
}

/** Short label: warehouse code and location code, for example "MAIN / R1-S2-B3". */
function locationCode(loc: LocationLike): string {
  const warehouseCode = cleanPart(loc.warehouse?.code);
  return warehouseCode ? `${warehouseCode} / ${loc.code}` : loc.code;
}

/** Exact picking location: warehouse code, location code, then rack, shelf and bin. */
export function formatLocation(loc?: LocationLike | null): string | null {
  if (!loc) return null;
  const parts: string[] = [];
  const rack = cleanPart(loc.rack);
  const shelf = cleanPart(loc.shelf);
  const bin = cleanPart(loc.bin);
  if (rack) parts.push(`Rack ${rack}`);
  if (shelf) parts.push(`Shelf ${shelf}`);
  if (bin) parts.push(`Bin ${bin}`);
  const base = locationCode(loc);
  return parts.length ? `${base} · ${parts.join(' · ')}` : base;
}

/** Build a short unique code from the rack, shelf and bin parts. */
export function buildLocationCode(rack: string, shelf: string, bin: string): string {
  return [rack, shelf, bin]
    .map((part) => part.trim().toUpperCase().replace(/\s+/g, '-'))
    .filter(Boolean)
    .join('-')
    .slice(0, 60);
}
