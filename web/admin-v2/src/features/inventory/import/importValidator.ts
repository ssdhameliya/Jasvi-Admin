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
  blockedInvoices: string[];
}

export interface ValidationReferenceSets {
  existingKeys?: ReadonlySet<string>;
  validPartyCodes?: ReadonlySet<string>;
  validItemCodes?: ReadonlySet<string>;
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
  validPartyCodes?: ReadonlySet<string>;
  validItemCodes?: ReadonlySet<string>;
}): ValidationResult {
  const { moduleKey, rows, mapping, mode, existingKeys, validPartyCodes, validItemCodes } = params;
  const mod = getImportModule(moduleKey);
  const results: ValidationRow[] = [];
  const seenFileKeys = new Set<string>();
  const isDocumentModule = moduleKey === 'sales' || moduleKey === 'purchases';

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
        } else if (field === 'invoice_value' && num <= 0) {
          errors.push('Invoice Value must be greater than zero');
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

    if (isDocumentModule) {
      const partyCode = getMappedValue(row, mapping, 'party_code').toUpperCase();
      if (partyCode && validPartyCodes && validPartyCodes.size > 0 && !validPartyCodes.has(partyCode)) {
        errors.push(`${moduleKey === 'sales' ? 'Customer' : 'Supplier'} "${partyCode}" not found in Master`);
      }
      const itemCode = getMappedValue(row, mapping, 'item_code').toUpperCase();
      if (itemCode && validItemCodes && validItemCodes.size > 0 && !validItemCodes.has(itemCode)) {
        errors.push(`Item "${itemCode}" not found in Item Master`);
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
      results.push({ id: rowNumber, rowNumber, reference, status: 'FAILED', action: 'NONE', message: errors.join(' • ') });
      continue;
    }

    const keyUpper = reference.toUpperCase();
    const isDuplicateInFile = !isDocumentModule && moduleKey !== 'bank_statement' && seenFileKeys.has(keyUpper);
    seenFileKeys.add(keyUpper);

    if (isDuplicateInFile) {
      if (mode === 'SKIP_EXISTING') {
        results.push({ id: rowNumber, rowNumber, reference, status: 'SKIPPED', action: 'SKIP', message: 'Duplicate key inside upload file' });
      } else {
        results.push({ id: rowNumber, rowNumber, reference, status: 'PASSED', action: 'UPDATE', message: 'Duplicate key in file (will apply sequentially)' });
      }
      continue;
    }

    const exists = existingKeys?.has(keyUpper) ?? false;
    if (exists) {
      if (isDocumentModule) {
        results.push({ id: rowNumber, rowNumber, reference, status: 'SKIPPED', action: 'SKIP', message: 'Existing posted document protected' });
      } else if (mode === 'SKIP_EXISTING') {
        results.push({ id: rowNumber, rowNumber, reference, status: 'SKIPPED', action: 'SKIP', message: 'Existing record preserved (Skip mode)' });
      } else {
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
      results.push({ id: rowNumber, rowNumber, reference, status: 'PASSED', action: 'CREATE', message: 'Ready to create' });
    }
  }

  // Whole-invoice atomicity for Sales & Purchases: if ANY line fails, block ALL lines of that invoice!
  const blockedInvoiceSet = new Set<string>();
  if (isDocumentModule) {
    for (const r of results) {
      if (r.status === 'FAILED' && !r.reference.startsWith('ROW-')) {
        blockedInvoiceSet.add(r.reference.toUpperCase());
      }
    }
    if (blockedInvoiceSet.size > 0) {
      for (let idx = 0; idx < results.length; idx++) {
        const r = results[idx];
        if (!r || r.status === 'FAILED') continue;
        if (blockedInvoiceSet.has(r.reference.toUpperCase())) {
          results[idx] = {
            ...r,
            status: 'FAILED',
            action: 'NONE',
            message: `Blocked because another line on invoice ${r.reference} failed validation (prevents partial invoice).`,
          };
        }
      }
    }
  }

  let passed = 0;
  let failed = 0;
  let skipped = 0;
  for (const r of results) {
    if (r.status === 'PASSED') passed++;
    else if (r.status === 'FAILED') failed++;
    else skipped++;
  }

  return {
    rows: results,
    summary: { checked: results.length, passed, failed, skipped },
    blockedInvoices: Array.from(blockedInvoiceSet),
  };
}
