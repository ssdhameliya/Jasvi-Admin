import { parseImportNumber, toIsoDate } from './importFileParser';
import {
  fieldDataType,
  getImportModule,
  getMappedValue,
  humanizeField,
  type ImportMode,
  type ImportModuleKey,
} from './importRegistry';

export type ValidationStatus = 'PASSED' | 'FAILED' | 'SKIPPED';

export interface ValidationRow {
  id: number;
  rowNumber: number;
  reference: string;
  status: ValidationStatus;
  action: 'CREATE' | 'UPDATE' | 'SKIP' | 'NONE';
  message: string;
}

export interface ValidationSummary {
  checked: number;
  passed: number;
  failed: number;
  skipped: number;
}

export interface ValidationResult {
  rows: ValidationRow[];
  summary: ValidationSummary;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^[+\d][\d\s-]{5,18}$/;

function resolveReference(moduleKey: ImportModuleKey, row: Record<string, string>, mapping: Record<string, string>, rowNum: number): string {
  const g = (f: string) => getMappedValue(row, mapping, f);
  switch (moduleKey) {
    case 'items':
      return g('item_code') || `ROW-${rowNum}`;
    case 'customers':
    case 'suppliers':
      return g('party_code') || `ROW-${rowNum}`;
    case 'masters':
      return g('category_code') && g('value_code') ? `${g('category_code')}/${g('value_code')}` : `ROW-${rowNum}`;
    case 'sales':
    case 'purchases':
      return g('invoice_no') || `ROW-${rowNum}`;
    case 'purchase_recon':
      return g('supplier_invoice_no') || `ROW-${rowNum}`;
    case 'bank_statement':
      return g('reference') || g('transaction_date') || `ROW-${rowNum}`;
  }
}

export function validateImportRows(params: {
  moduleKey: ImportModuleKey;
  rows: readonly Record<string, string>[];
  mapping: Record<string, string>;
  mode: ImportMode;
  existingKeys?: ReadonlySet<string>;
}): ValidationResult {
  const { moduleKey, rows, mapping, mode, existingKeys } = params;
  const mod = getImportModule(moduleKey);
  const results: ValidationRow[] = [];
  const seenFileKeys = new Set<string>();
  let passed = 0;
  let failed = 0;
  let skipped = 0;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;
    const rowNumber = i + 1;
    const reference = resolveReference(moduleKey, row, mapping, rowNumber);
    const errors: string[] = [];

    for (const req of mod.requiredFields) {
      if (!mapping[req]) {
        errors.push(`Missing column mapping for ${humanizeField(req)}`);
      } else if (!getMappedValue(row, mapping, req)) {
        errors.push(`${humanizeField(req)} is required`);
      }
    }

    for (const field of mod.fields) {
      if (!mapping[field]) continue;
      const val = getMappedValue(row, mapping, field);
      if (!val) continue;
      const dtype = fieldDataType(field);
      if (dtype === 'Date' && !toIsoDate(val)) {
        errors.push(`Invalid date in ${humanizeField(field)}: "${val}"`);
      } else if (dtype === 'Number') {
        const num = parseImportNumber(val);
        if (num === null) {
          errors.push(`Invalid number in ${humanizeField(field)}: "${val}"`);
        } else if ((field === 'gst' || field === 'gst_percent' || field === 'discount_percent') && (num < 0 || num > 100)) {
          errors.push(`${humanizeField(field)} must be between 0 and 100`);
        } else if (field === 'quantity' && num <= 0) {
          errors.push('Quantity must be greater than zero');
        } else if (
          ['purchase_price', 'selling_price', 'opening_stock', 'minimum_stock', 'rate', 'debit', 'credit'].includes(field) &&
          num < 0
        ) {
          errors.push(`${humanizeField(field)} cannot be negative`);
        }
      } else if (dtype === 'Email' && !EMAIL_RE.test(val)) {
        errors.push(`Invalid email address: "${val}"`);
      } else if (dtype === 'Phone' && !PHONE_RE.test(val)) {
        errors.push(`Invalid phone number: "${val}"`);
      }
    }

    if (moduleKey === 'bank_statement') {
      const debit = parseImportNumber(getMappedValue(row, mapping, 'debit')) ?? 0;
      const credit = parseImportNumber(getMappedValue(row, mapping, 'credit')) ?? 0;
      const amount = parseImportNumber(getMappedValue(row, mapping, 'amount')) ?? 0;
      const dir = getMappedValue(row, mapping, 'direction').toUpperCase();
      if (debit <= 0 && credit <= 0 && amount === 0) {
        errors.push('Bank row requires Debit/Credit or non-zero Amount');
      }
      if (debit > 0 && credit > 0) {
        errors.push('Both Debit and Credit cannot be positive on the same row');
      }
      if (debit <= 0 && credit <= 0 && amount > 0 && !['DR', 'CR', 'DEBIT', 'CREDIT'].includes(dir)) {
        errors.push('Direction must be DR or CR when using a single Amount column');
      }
    }

    if (errors.length > 0) {
      failed++;
      results.push({ id: rowNumber, rowNumber, reference, status: 'FAILED', action: 'NONE', message: errors.join(' • ') });
      continue;
    }

    const keyUpper = reference.toUpperCase();
    const isDocumentModule = moduleKey === 'sales' || moduleKey === 'purchases';
    const isDuplicateInFile = !isDocumentModule && moduleKey !== 'bank_statement' && seenFileKeys.has(keyUpper);
    seenFileKeys.add(keyUpper);

    if (isDuplicateInFile) {
      if (mode === 'SKIP_EXISTING') {
        skipped++;
        results.push({ id: rowNumber, rowNumber, reference, status: 'SKIPPED', action: 'SKIP', message: 'Duplicate key inside upload file' });
      } else {
        passed++;
        results.push({ id: rowNumber, rowNumber, reference, status: 'PASSED', action: 'UPDATE', message: 'Duplicate key in file (will apply sequentially)' });
      }
      continue;
    }

    const exists = existingKeys?.has(keyUpper) ?? false;
    if (exists) {
      if (isDocumentModule) {
        skipped++;
        results.push({ id: rowNumber, rowNumber, reference, status: 'SKIPPED', action: 'SKIP', message: 'Existing posted document protected' });
      } else if (mode === 'SKIP_EXISTING') {
        skipped++;
        results.push({ id: rowNumber, rowNumber, reference, status: 'SKIPPED', action: 'SKIP', message: 'Existing record preserved (Skip mode)' });
      } else {
        passed++;
        results.push({
          id: rowNumber,
          rowNumber,
          reference,
          status: 'PASSED',
          action: 'UPDATE',
          message: mode === 'UPDATE_NON_BLANK' ? 'Ready to update non-blank fields' : 'Ready to update existing record',
        });
      }
    } else {
      passed++;
      results.push({ id: rowNumber, rowNumber, reference, status: 'PASSED', action: 'CREATE', message: 'Ready to create' });
    }
  }

  return {
    rows: results,
    summary: { checked: rows.length, passed, failed, skipped },
  };
}
