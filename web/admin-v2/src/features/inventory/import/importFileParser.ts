import * as XLSX from 'xlsx';
import { areKnownAliases, normalizeHeader } from './importRegistry';

export const MAX_IMPORT_BYTES = 20 * 1024 * 1024; // 20 MB Desktop parity
export const SUPPORTED_IMPORT_EXTENSIONS = ['.xlsx', '.xls', '.csv'] as const;
const MAX_HEADER_SCAN_ROWS = 75;

export interface ParsedWorkbook {
  fileName: string;
  extension: string;
  fileSizeBytes: number;
  sha256: string;
  sheetNames: string[];
  workbook: XLSX.WorkBook;
}

export interface ParsedSheetData {
  sheetName: string;
  headerRowIndex: number; // 0-based within rawRows
  rawRows: string[][];
  headers: string[];
  rows: Record<string, string>[];
}

export interface DetectedLayout {
  sheetName: string;
  headerRowIndex: number;
  matches: number;
  score: number;
}

export function getFileExtension(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  return idx >= 0 ? fileName.slice(idx).toLowerCase() : '';
}

export function validateImportFile(file: File): string | null {
  const ext = getFileExtension(file.name);
  if (ext === '.pdf') {
    return 'PDF bank statement table extraction runs on the Jasvi Desktop app (PdfTableExtractor). Please export or upload .xlsx, .xls, or .csv here.';
  }
  if (!SUPPORTED_IMPORT_EXTENSIONS.includes(ext as (typeof SUPPORTED_IMPORT_EXTENSIONS)[number])) {
    return `Unsupported file format "${ext || 'unknown'}". Supported formats: .xlsx, .xls, .csv.`;
  }
  if (file.size <= 0) {
    return 'The selected file is empty.';
  }
  if (file.size > MAX_IMPORT_BYTES) {
    return `File size (${(file.size / (1024 * 1024)).toFixed(1)} MB) exceeds the 20 MB limit.`;
  }
  return null;
}

export async function computeSha256Hex(buffer: ArrayBuffer): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const digest = await crypto.subtle.digest('SHA-256', buffer);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback deterministic size/sample hash only if subtle crypto is unavailable in an insecure context
  }
  const view = new Uint8Array(buffer);
  let h = 2166136261;
  for (let i = 0; i < view.length; i++) {
    h ^= view[i] ?? 0;
    h = Math.imul(h, 16777619);
  }
  return `fnv-${view.length}-${(h >>> 0).toString(16)}`;
}

function cellToString(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, '0');
    const d = String(val.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return String(val).trim();
}

export async function readImportWorkbook(file: File): Promise<ParsedWorkbook> {
  const ext = getFileExtension(file.name);
  const buffer = await file.arrayBuffer();
  const sha256 = await computeSha256Hex(buffer);
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
  const sheetNames = workbook.SheetNames.filter((s, idx) => {
    if (!workbook.Sheets[s]) return false;
    const meta = workbook.Workbook?.Sheets?.[idx];
    return !meta?.Hidden;
  });
  if (sheetNames.length === 0) {
    throw new Error('No readable visible worksheets were found in this file.');
  }
  return {
    fileName: file.name,
    extension: ext,
    fileSizeBytes: file.size,
    sha256,
    sheetNames,
    workbook,
  };
}

export function getRawSheetRows(workbook: XLSX.WorkBook, sheetName: string): string[][] {
  const ws = workbook.Sheets[sheetName];
  if (!ws) return [];
  const raw = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '', raw: false });
  return raw
    .map((row) => (Array.isArray(row) ? row.map(cellToString) : []))
    .filter((row) => row.some((c) => c.length > 0));
}

function countFieldMatches(rowCells: readonly string[], expectedFields: readonly string[]): number {
  const normExpected = expectedFields.map(normalizeHeader).filter(Boolean);
  let matches = 0;
  for (const rawCell of rowCells) {
    const nh = normalizeHeader(rawCell);
    if (!nh) continue;
    if (normExpected.some((nf) => nf === nh || areKnownAliases(nf, nh))) {
      matches++;
    }
  }
  return matches;
}

function scoreHeaderCandidate(rawRows: readonly string[][], rowIndex: number, expectedFields: readonly string[]): { matches: number; score: number } {
  const row = rawRows[rowIndex] ?? [];
  const matches = countFieldMatches(row, expectedFields);
  const distinct = new Set(row.map(normalizeHeader).filter(Boolean)).size;
  const followingRows = Math.min(Math.max(0, rawRows.length - rowIndex - 1), 20);
  let score = matches * 100 + distinct * 4 + followingRows - rowIndex;
  if (matches === 0 && expectedFields.length > 0) score -= 80;
  return { matches, score };
}

/** Mirror of Desktop SpreadsheetLayoutDetector.detect(): scans all visible sheets & first 75 rows. */
export function detectBestSheetAndHeader(
  workbook: XLSX.WorkBook,
  sheetNames: readonly string[],
  expectedFields: readonly string[]
): DetectedLayout {
  let best: DetectedLayout = { sheetName: sheetNames[0] ?? '', headerRowIndex: 0, matches: 0, score: Number.NEGATIVE_INFINITY };
  for (const sheetName of sheetNames) {
    const rawRows = getRawSheetRows(workbook, sheetName);
    const maxScan = Math.min(rawRows.length, MAX_HEADER_SCAN_ROWS);
    for (let i = 0; i < maxScan; i++) {
      const { matches, score } = scoreHeaderCandidate(rawRows, i, expectedFields);
      if (score > best.score) {
        best = { sheetName, headerRowIndex: i, matches, score };
      }
    }
  }
  return best;
}

/** Mirror of Desktop SpreadsheetLayoutDetector.detectAll(): finds every sheet matching Purchase Recon headers. */
export function detectAllMatchingSheets(
  workbook: XLSX.WorkBook,
  sheetNames: readonly string[],
  expectedFields: readonly string[]
): DetectedLayout[] {
  const minMatches = expectedFields.length === 0 ? 1 : expectedFields.length >= 4 ? 4 : expectedFields.length;
  const layouts: DetectedLayout[] = [];
  for (const sheetName of sheetNames) {
    const rawRows = getRawSheetRows(workbook, sheetName);
    const maxScan = Math.min(rawRows.length, MAX_HEADER_SCAN_ROWS);
    let best: DetectedLayout | null = null;
    for (let i = 0; i < maxScan; i++) {
      const { matches, score } = scoreHeaderCandidate(rawRows, i, expectedFields);
      if (!best || score > best.score) {
        best = { sheetName, headerRowIndex: i, matches, score };
      }
    }
    if (best && (expectedFields.length === 0 || best.matches >= minMatches)) {
      layouts.push(best);
    }
  }
  return layouts;
}

/** Backwards-compatible single-sheet header row detection. */
export function detectHeaderRowIndex(rawRows: readonly string[][], expectedFields: readonly string[] | boolean): number {
  const fields = Array.isArray(expectedFields)
    ? expectedFields
    : expectedFields
      ? ['transaction_date', 'value_date', 'description', 'reference', 'debit', 'credit', 'amount', 'direction', 'balance']
      : [];
  const maxScan = Math.min(rawRows.length, MAX_HEADER_SCAN_ROWS);
  let bestIdx = 0;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < maxScan; i++) {
    const { score } = scoreHeaderCandidate(rawRows, i, fields);
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function extractSheetData(
  workbook: XLSX.WorkBook,
  sheetName: string,
  headerRowIndex = 0
): ParsedSheetData {
  const rawRows = getRawSheetRows(workbook, sheetName);
  const safeIdx = Math.max(0, Math.min(headerRowIndex, Math.max(0, rawRows.length - 1)));
  const headerSource = rawRows[safeIdx] ?? [];
  const seen = new Map<string, number>();
  const headers: string[] = [];

  for (let c = 0; c < headerSource.length; c++) {
    const base = (headerSource[c] ?? '').trim() || `Column_${c + 1}`;
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    headers.push(count === 0 ? base : `${base}_${count + 1}`);
  }

  const rows: Record<string, string>[] = [];
  for (let r = safeIdx + 1; r < rawRows.length; r++) {
    const rawRow = rawRows[r] ?? [];
    if (!rawRow.some((cell) => cell.trim().length > 0)) continue;
    const obj: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      const key = headers[c];
      if (!key) continue;
      obj[key] = (rawRow[c] ?? '').trim();
    }
    rows.push(obj);
  }

  return { sheetName, headerRowIndex: safeIdx, rawRows, headers, rows };
}

export function parseImportNumber(raw: string): number | null {
  const cleaned = raw.replace(/[,₹$€£\s]/g, '').trim();
  if (!cleaned) return null;
  const negative = cleaned.startsWith('(') && cleaned.endsWith(')');
  const normalized = negative ? `-${cleaned.slice(1, -1)}` : cleaned;
  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}

export function parseImportBoolean(raw: string, fallback = true): boolean {
  const norm = raw.trim().toLowerCase();
  if (!norm) return fallback;
  if (['true', '1', 'yes', 'y', 'active', 'on'].includes(norm)) return true;
  if (['false', '0', 'no', 'n', 'inactive', 'off'].includes(norm)) return false;
  return fallback;
}

export function toIsoDate(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const candidate = s.slice(0, 10);
    return Number.isNaN(Date.parse(candidate)) ? null : candidate;
  }
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = Number(dmy[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  const parsed = Date.parse(s);
  if (!Number.isNaN(parsed)) {
    const d = new Date(parsed);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  return null;
}

export function toIsoTimestamp(raw: string, fallbackIsoDate: string): string {
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return s;
  return `${fallbackIsoDate}T00:00:00`;
}

export function computeDueDate(invoiceIsoDate: string, paymentTerms: string): string {
  const match = /(\d+)/.exec(paymentTerms);
  const days = match ? Number(match[1]) : 0;
  const base = new Date(`${invoiceIsoDate}T00:00:00Z`);
  if (Number.isNaN(base.getTime())) return invoiceIsoDate;
  base.setUTCDate(base.getUTCDate() + Math.max(0, days));
  return base.toISOString().slice(0, 10);
}

export interface ImportedCharge {
  chargeType: string;
  amount: number;
  taxable: boolean;
  gstPercent: number;
  gstAmount: number;
}

export function parseDocumentCharges(
  rows: readonly Record<string, string>[],
  readVal: (row: Record<string, string>, field: string) => string
): ImportedCharge[] {
  const charges: ImportedCharge[] = [];
  const seen = new Set<string>();
  const addCharge = (type: string, amount: number, taxable: boolean, gstPercent: number) => {
    const cleanType = type.trim();
    if (!cleanType || !Number.isFinite(amount) || amount <= 0) return;
    const key = `${cleanType.toLowerCase()}|${amount.toFixed(2)}`;
    if (seen.has(key)) return;
    seen.add(key);
    const rate = taxable ? Math.max(0, Math.min(100, gstPercent)) : 0;
    charges.push({
      chargeType: cleanType,
      amount,
      taxable,
      gstPercent: rate,
      gstAmount: Math.round(amount * (rate / 100) * 100) / 100,
    });
  };

  for (const row of rows) {
    for (const slot of ['1', '2'] as const) {
      const cType = readVal(row, `charge_${slot}_type`);
      const cAmt = parseImportNumber(readVal(row, `charge_${slot}_amount`)) ?? 0;
      const cTax = parseImportBoolean(readVal(row, `charge_${slot}_taxable`), false);
      const cGst = parseImportNumber(readVal(row, `charge_${slot}_gst_percent`)) ?? 0;
      addCharge(cType, cAmt, cTax, cGst);
    }
    const extra = readVal(row, 'additional_charges');
    if (extra) {
      for (const token of extra.split(';')) {
        const parts = token.split('|').map((p) => p.trim());
        if (parts.length >= 2 && parts[0]) {
          const amt = parseImportNumber(parts[1] ?? '') ?? 0;
          const tax = parseImportBoolean(parts[2] ?? '', false);
          const gst = parseImportNumber(parts[3] ?? '') ?? 0;
          addCharge(parts[0], amt, tax, gst);
        }
      }
    }
  }
  return charges;
}
