/**
 * CSV serialisation with RFC 4180 escaping.
 *
 * A field is quoted when it contains a comma, a double quote, a newline, or
 * leading/trailing whitespace; embedded quotes are doubled. null and undefined
 * become an empty field (not the string "null", and never 0).
 *
 * Exports made from the sample service carry a "source: sample data" header
 * line so that a downloaded file can never be mistaken for real results.
 */

export type CsvValue = string | number | boolean | null | undefined;
export type CsvRow = Record<string, CsvValue>;

export interface CsvOptions {
  /** Column order. Defaults to the keys of the first row. */
  columns?: string[];
  /** Comment lines written above the header, each prefixed with "# ". */
  headerLines?: string[];
  /** Line terminator. CRLF by default, which Excel prefers. */
  newline?: string;
}

export function escapeCsvField(value: CsvValue): string {
  if (value === null || value === undefined) return '';
  const raw = typeof value === 'number' && !Number.isFinite(value) ? '' : String(value);
  const needsQuotes = /[",\r\n]/.test(raw) || raw !== raw.trim();
  return needsQuotes ? `"${raw.replace(/"/g, '""')}"` : raw;
}

export function toCSV(rows: CsvRow[], options: CsvOptions = {}): string {
  const newline = options.newline ?? '\r\n';
  const columns =
    options.columns ??
    (rows.length > 0 ? Object.keys(rows[0]) : []);

  const lines: string[] = [];

  for (const line of options.headerLines ?? []) {
    lines.push(`# ${line}`);
  }

  lines.push(columns.map(escapeCsvField).join(','));

  for (const row of rows) {
    lines.push(columns.map((column) => escapeCsvField(row[column])).join(','));
  }

  return lines.join(newline) + newline;
}

/** Trigger a browser download of a CSV string. */
export function downloadCSV(filename: string, csv: string): void {
  // Explicit UTF-8 BOM keeps Excel from mangling non-ASCII characters.
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
