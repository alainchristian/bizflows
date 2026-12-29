import { describe, expect, it } from 'vitest';
import {
  CSV_CRLF,
  csvNumber,
  csvText,
  formatCsvAmount,
  formatCsvCell,
  formatCsvDate,
  formatCsvHeaderRow,
  formatCsvRow,
  UTF8_BOM,
} from './csv.util.js';

describe('csv.util', () => {
  it('formats amounts as plain 2-decimal strings with no thousands separators', () => {
    expect(formatCsvAmount(0)).toBe('0.00');
    expect(formatCsvAmount(500000)).toBe('5000.00');
    expect(formatCsvAmount(123456789)).toBe('1234567.89');
    expect(formatCsvAmount(-250)).toBe('-2.50');
    expect(formatCsvAmount(-5)).toBe('-0.05');
  });

  it('prefixes text cells starting with formula triggers (=, +, -, @, tab, CR) with apostrophe', () => {
    expect(formatCsvCell(csvText('=SUM(A1:A2)'))).toBe("'=SUM(A1:A2)");
    expect(formatCsvCell(csvText('+1234'))).toBe("'+1234");
    expect(formatCsvCell(csvText('-cmd'))).toBe("'-cmd");
    expect(formatCsvCell(csvText('@mention'))).toBe("'@mention");
    expect(formatCsvCell(csvText('\tindented'))).toBe("'\tindented");
    expect(formatCsvCell(csvText('\rcarriage'))).toBe('"\'\rcarriage"');
  });

  it('does NOT prefix numeric cells even when negative', () => {
    expect(formatCsvCell(csvNumber('-12.50'))).toBe('-12.50');
    expect(formatCsvCell(csvNumber(-17))).toBe('-17');
    expect(formatCsvCell(csvNumber(formatCsvAmount(-250)))).toBe('-2.50');
  });

  it('applies RFC 4180 quoting for commas, quotes, newlines, and preserves UTF-8 accents', () => {
    expect(formatCsvCell(csvText('Café, "Kigali"\nLtd'))).toBe('"Café, ""Kigali""\nLtd"');
    expect(formatCsvDate('2026-12-15T14:30:00.000Z')).toBe('2026-12-15');
    expect(formatCsvDate(null)).toBe('');
  });

  it('formats header and data rows with CRLF and supports UTF-8 BOM prefix', () => {
    const output =
      UTF8_BOM +
      formatCsvHeaderRow(['Name', 'Amount']) +
      formatCsvRow([csvText('Élodie'), csvNumber(formatCsvAmount(1050))]);
    expect(output).toBe(`\uFEFFName,Amount${CSV_CRLF}Élodie,10.50${CSV_CRLF}`);
  });
});
