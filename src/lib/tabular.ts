import ExcelJS from 'exceljs';

/** RFC 4180 style CSV parser (handles quoted fields, commas, CRLF and embedded newlines). */
export function parseCsv(text: string): string[][] {
  const input = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && input[i + 1] === '\n') i += 1;
      row.push(field);
      field = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    if (row.some((c) => c.trim() !== '')) rows.push(row);
  }
  return rows;
}

export function normalizeHeader(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function csvRowsToObjects(cells: string[][]): Record<string, string>[] {
  if (cells.length < 2) return [];
  const headers = cells[0].map(normalizeHeader);
  return cells.slice(1).map((row) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => {
      obj[h] = (row[i] ?? '').trim();
    });
    return obj;
  });
}

export function field(obj: Record<string, string>, ...names: string[]) {
  for (const n of names) {
    const v = obj[normalizeHeader(n)];
    if (v !== undefined && v !== '') return v;
  }
  return '';
}

export function csvEscape(value: unknown) {
  if (value === null || value === undefined) return '';
  const s = value instanceof Date ? value.toISOString() : String(value);
  // Prevent spreadsheet formula injection for untrusted text
  const safe = /^[=+\-@]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
  if (/[",\n\r]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`;
  return safe;
}

export function toCsv(columns: { key: string; label: string }[], rows: Record<string, unknown>[]) {
  const lines = [columns.map((c) => csvEscape(c.label)).join(',')];
  for (const row of rows) {
    lines.push(columns.map((c) => csvEscape(row[c.key])).join(','));
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/** Parse CSV or XLSX upload into an array of objects keyed by normalised headers. */
export async function parseTabularFile(file: File): Promise<{ rows: Record<string, string>[]; rowCount: number }> {
  const name = file.name.toLowerCase();
  const buffer = Buffer.from(await file.arrayBuffer());
  if (name.endsWith('.xlsx')) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
    const ws = wb.worksheets[0];
    if (!ws) return { rows: [], rowCount: 0 };
    const cells: string[][] = [];
    ws.eachRow((row) => {
      const values = Array.isArray(row.values) ? row.values.slice(1) : [];
      cells.push(values.map((v) => {
        if (v === null || v === undefined) return '';
        if (v instanceof Date) return v.toISOString().slice(0, 10);
        if (typeof v === 'object') {
          const o = v as { text?: string; result?: string | number };
          return String(o.text ?? o.result ?? '');
        }
        return String(v);
      }));
    });
    const rows = csvRowsToObjects(cells);
    return { rows, rowCount: rows.length };
  }
  if (name.endsWith('.csv') || file.type === 'text/csv' || file.type === 'text/plain') {
    const rows = csvRowsToObjects(parseCsv(buffer.toString('utf8')));
    return { rows, rowCount: rows.length };
  }
  throw new Error('Unsupported file type. Upload a .csv or .xlsx file.');
}

export async function buildXlsx(columns: { key: string; label: string }[], rows: Record<string, unknown>[], sheetName = 'Report'): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Zivbelle Inventory Manager';
  wb.created = new Date();
  const ws = wb.addWorksheet(sheetName.slice(0, 31), { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = columns.map((c) => ({ header: c.label, key: c.key, width: Math.min(48, Math.max(12, c.label.length + 4)) }));
  ws.getRow(1).font = { bold: true };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEDEDED' } };
  for (const row of rows) ws.addRow(row);
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out as ArrayBuffer);
}
