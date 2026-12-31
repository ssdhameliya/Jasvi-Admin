import * as XLSX from 'xlsx';

/**
 * Formula-injection-safe CSV & Excel serializers (Rule 15 Security Gate).
 * Prefixes cells starting with =, +, -, @, \t, \r with a leading single quote.
 */
const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function sanitizeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = FORMULA_PREFIX.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildSafeCsv(headers: readonly string[], rows: readonly (readonly unknown[])[]): string {
  const lines = [headers.map(sanitizeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(sanitizeCsvCell).join(','));
  }
  return lines.join('\r\n');
}

export function triggerCsvDownload(filename: string, headers: readonly string[], rows: readonly (readonly unknown[])[]): void {
  const csv = buildSafeCsv(headers, rows);
  const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  anchor.click();
  URL.revokeObjectURL(url);
}

/**
 * Formula-injection-safe Excel (.xlsx) download using bundled SheetJS (`xlsx`).
 */
export function triggerXlsxDownload(
  filename: string,
  sheetName: string,
  headers: readonly string[],
  rows: readonly (readonly unknown[])[]
): void {
  const safeRows = rows.map((row) =>
    row.map((val) => {
      if (typeof val === 'number' || typeof val === 'boolean') return val;
      const raw = val === null || val === undefined ? '' : String(val);
      return FORMULA_PREFIX.test(raw) ? `'${raw}` : raw;
    })
  );
  const ws = XLSX.utils.aoa_to_sheet([[...headers], ...safeRows]);
  ws['!cols'] = headers.map((h, colIdx) => {
    let maxLen = h.length;
    for (const r of safeRows) {
      const len = String(r[colIdx] ?? '').length;
      if (len > maxLen) maxLen = len;
    }
    return { wch: Math.min(48, Math.max(10, maxLen + 2)) };
  });
  const wb = XLSX.utils.book_new();
  const safeSheet = sheetName.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Register';
  XLSX.utils.book_append_sheet(wb, ws, safeSheet);
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

/**
 * Multi-sheet formula-injection-safe Excel (.xlsx) workbook download.
 */
export function triggerMultiSheetXlsxDownload(
  filename: string,
  sheets: readonly { sheetName: string; headers: readonly string[]; rows: readonly (readonly unknown[])[] }[]
): void {
  const wb = XLSX.utils.book_new();
  for (const s of sheets) {
    const safeRows = s.rows.map((row) =>
      row.map((val) => {
        if (typeof val === 'number' || typeof val === 'boolean') return val;
        const raw = val === null || val === undefined ? '' : String(val);
        return FORMULA_PREFIX.test(raw) ? `'${raw}` : raw;
      })
    );
    const ws = XLSX.utils.aoa_to_sheet([[...s.headers], ...safeRows]);
    ws['!cols'] = s.headers.map((h, colIdx) => {
      let maxLen = h.length;
      for (const r of safeRows) {
        const len = String(r[colIdx] ?? '').length;
        if (len > maxLen) maxLen = len;
      }
      return { wch: Math.min(48, Math.max(10, maxLen + 2)) };
    });
    const safeName = s.sheetName.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Sheet';
    XLSX.utils.book_append_sheet(wb, ws, safeName);
  }
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}
