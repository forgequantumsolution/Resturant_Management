'use client';

/** A CSV column: `value` turns a row into the cell text; without it the row's own `key` field is used. */
export interface CsvColumn<T> { key: string; header: string; value?: (row: T) => unknown }

/** Plain text for a field: dates as dd-mm-yyyy, references by name / number, arrays joined. */
function plain(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) return v.map(plain).join('; ');
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return plain(o.name ?? o.number ?? o.label ?? o.title ?? (o.firstName ? `${o.firstName} ${o.lastName ?? ''}`.trim() : ''));
  }
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) { const d = new Date(v); return `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`; }
  return String(v);
}
const cell = (s: string) => (/[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

export function toCsv<T>(rows: T[], columns: CsvColumn<T>[]) {
  const head = columns.map((c) => cell(c.header)).join(',');
  const body = rows.map((r) => columns.map((c) => cell(plain(c.value ? c.value(r) : (r as Record<string, unknown>)[c.key]))).join(','));
  return [head, ...body].join('\r\n');
}

export function downloadCsv<T>(filename: string, rows: T[], columns: CsvColumn<T>[]) {
  // BOM so Excel opens ₹ and other non-ASCII text correctly.
  const blob = new Blob(['\ufeff' + toCsv(rows, columns)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: `${filename}-${new Date().toISOString().slice(0, 10)}.csv` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** CSV columns from table columns: every column with a text header; `csv` on a column overrides its value. */
export function csvColumns<T>(columns: { key: string; header: unknown; csv?: (row: T) => unknown }[]): CsvColumn<T>[] {
  return columns.filter((c) => typeof c.header === 'string' && c.header).map((c) => ({ key: c.key, header: c.header as string, value: c.csv }));
}
