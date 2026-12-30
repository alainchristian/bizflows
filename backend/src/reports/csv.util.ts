import { formatCsvMoney, formatDateInTimezone } from '../common/intl/reference-data.js';

export const UTF8_BOM = '\uFEFF';
export const CSV_CRLF = '\r\n';

const FORMULA_INJECTION_PREFIX = /^[=+\-@\t\r]/;

export type CsvCell =
  | { type: 'text'; value: string | null | undefined }
  | { type: 'number'; value: string | number | null | undefined };

export function csvText(value: string | null | undefined): CsvCell {
  return { type: 'text', value };
}

export function csvNumber(value: string | number | null | undefined): CsvCell {
  return { type: 'number', value };
}

/**
 * Formats integer hundredths (minor units) as a plain ungrouped numeric string
 * using the currency's own decimal places (defaults to 2 when omitted).
 */
export function formatCsvAmount(minorUnits: number, currencyCode?: string): string {
  if (currencyCode) {
    return formatCsvMoney(minorUnits, currencyCode);
  }
  const truncated = Math.trunc(minorUnits);
  const sign = truncated < 0 ? '-' : '';
  const abs = Math.abs(truncated);
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  return `${sign}${whole}.${String(frac).padStart(2, '0')}`;
}

/**
 * Formats an ISO timestamp or YYYY-MM-DD string as YYYY-MM-DD in the given
 * business time zone (defaults to UTC; plain YYYY-MM-DD calendar dates stay unchanged).
 */
export function formatCsvDate(value: string | null | undefined, timezone?: string | null): string {
  if (!value) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return value;
  }
  if (timezone) {
    return formatDateInTimezone(value, timezone);
  }
  return value.slice(0, 10);
}

/**
 * RFC 4180 cell quoting + spreadsheet formula-injection protection for text cells.
 * Numeric cells are never prefixed with a leading apostrophe.
 */
export function formatCsvCell(cell: CsvCell): string {
  if (cell.value === null || cell.value === undefined) {
    return '';
  }

  let str = String(cell.value);
  if (cell.type === 'text' && FORMULA_INJECTION_PREFIX.test(str)) {
    str = `'${str}`;
  }

  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function formatCsvRow(cells: CsvCell[]): string {
  return `${cells.map(formatCsvCell).join(',')}${CSV_CRLF}`;
}

export function formatCsvHeaderRow(headers: string[]): string {
  return formatCsvRow(headers.map((h) => csvText(h)));
}
