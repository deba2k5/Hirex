// CSV for spreadsheets. Cells that start with = + - @ (or a tab / carriage return) are prefixed with an
// apostrophe, so a candidate's name can never run as a formula when the export is opened.

const FORMULA_START = /^[=+\-@\t\r]/;

export function csvCell(value) {
  if (value == null) return '';
  let s = value instanceof Date ? value.toISOString() : String(value);
  if (typeof value === 'string' && FORMULA_START.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Rows (arrays) to CSV text with CRLF line ends and a UTF-8 BOM, which Excel needs to read accents. */
export const toCsv = (rows) => `\uFEFF${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
