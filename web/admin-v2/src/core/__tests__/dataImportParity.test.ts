import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  detectHeaderRowIndex,
  parseDocumentCharges,
  toIsoDate,
  validateImportFile,
} from '../../features/inventory/import/importFileParser';
import { IMPORT_MODULES, autoMapColumns, getImportModule, getMappedValue } from '../../features/inventory/import/importRegistry';
import { validateImportRows } from '../../features/inventory/import/importValidator';

function readSrc(relPath: string): string {
  return readFileSync(resolve(process.cwd(), 'src', relPath), 'utf8');
}

describe('Data Import Desktop Parity & All-8-Loaders Regression Checks', () => {
  it('registers all 8 Desktop import modules with exact target routes', () => {
    expect(IMPORT_MODULES).toHaveLength(8);
    expect(IMPORT_MODULES.map((m) => m.key)).toEqual([
      'items',
      'customers',
      'suppliers',
      'masters',
      'sales',
      'purchases',
      'purchase_recon',
      'bank_statement',
    ]);
    expect(getImportModule('purchase_recon').targetView).toBe('purchase-recon');
    expect(getImportModule('bank_statement').targetView).toBe('bank-statement');
  });

  it('auto-maps exact names, Desktop aliases, AND server TemplateExportService items headers without shadowing', () => {
    const serverItemHeaders = [
      'item_code',
      'name',
      'description',
      'category',
      'unit',
      'hsn_code',
      'purchase_rate',
      'sale_rate',
      'gst_percent',
      'min_stock',
      'opening_stock',
      'is_active',
    ];
    const itemMap = autoMapColumns(getImportModule('items').fields, serverItemHeaders);
    expect(itemMap.item_code).toBe('item_code');
    // Pass 1 exact match must claim `description` -> `description` (not shadowed by `name`!)
    expect(itemMap.description).toBe('description');
    expect(itemMap.hsn).toBe('hsn_code');
    expect(itemMap.purchase_price).toBe('purchase_rate');
    expect(itemMap.selling_price).toBe('sale_rate');
    expect(itemMap.gst).toBe('gst_percent');
    expect(itemMap.minimum_stock).toBe('min_stock');
    expect(itemMap.opening_stock).toBe('opening_stock');
    expect(itemMap.is_active).toBe('is_active');

    const bankMap = autoMapColumns(getImportModule('bank_statement').fields, [
      'Txn Date',
      'Narration',
      'Chq/Ref No',
      'Withdrawal',
      'Deposit',
      'Closing Balance',
    ]);
    expect(bankMap.transaction_date).toBe('Txn Date');
    expect(bankMap.description).toBe('Narration');
    expect(bankMap.reference).toBe('Chq/Ref No');
    expect(bankMap.debit).toBe('Withdrawal');
    expect(bankMap.credit).toBe('Deposit');
    expect(bankMap.balance).toBe('Closing Balance');
  });

  it('detects real header rows below title/banner lines across modules', () => {
    const rawRows = [
      ['Jasvi Industries — Exported Item List'],
      ['Generated: 31-12-2026'],
      ['item_code', 'description', 'unit', 'hsn_code', 'remarks'],
      ['ITM-1', 'Pipe', 'Nos', '7306', 'Sample'],
    ];
    expect(detectHeaderRowIndex(rawRows, getImportModule('items').fields)).toBe(2);
  });

  it('validates required fields, GST bounds, duplicates, and Skip vs Update modes', () => {
    const mapping = {
      item_code: 'code',
      description: 'desc',
      unit: 'unit',
      hsn: 'hsn',
      remarks: 'remarks',
      gst: 'gst',
    };
    const rows = [
      { code: 'ITM-1', desc: 'Pipe', unit: 'Nos', hsn: '7306', remarks: 'ok', gst: '18' },
      { code: 'ITM-2', desc: 'Rod', unit: 'Nos', hsn: '7306', remarks: 'bad gst', gst: '150' },
      { code: 'ITM-1', desc: 'Pipe Dup', unit: 'Nos', hsn: '7306', remarks: 'dup', gst: '18' },
    ];
    const resSkip = validateImportRows({
      moduleKey: 'items',
      rows,
      mapping,
      mode: 'SKIP_EXISTING',
      existingKeys: new Set(['ITM-1']),
    });
    expect(resSkip.summary).toEqual({ checked: 3, passed: 0, failed: 1, skipped: 2 });

    const resUpdate = validateImportRows({
      moduleKey: 'items',
      rows,
      mapping,
      mode: 'UPDATE_NON_BLANK',
      existingKeys: new Set(['ITM-1']),
    });
    expect(resUpdate.summary).toEqual({ checked: 3, passed: 2, failed: 1, skipped: 0 });
    expect(resUpdate.rows[0]?.action).toBe('UPDATE');
  });

  it('blocks entire Sales/Purchase invoice when any single line fails validation (zero partial invoices)', () => {
    const salesRes = validateImportRows({
      moduleKey: 'sales',
      rows: [
        { inv: 'INV-100', dt: '2026-07-28', party: 'CUS-1', item: 'ITM-1', qty: '2', rate: '100' },
        { inv: 'INV-100', dt: '2026-07-28', party: 'CUS-1', item: 'MISSING', qty: '1', rate: '50' },
        { inv: 'INV-200', dt: '2026-07-28', party: 'CUS-1', item: 'ITM-1', qty: '1', rate: '200' },
      ],
      mapping: {
        invoice_no: 'inv',
        invoice_date: 'dt',
        party_code: 'party',
        item_code: 'item',
        quantity: 'qty',
        rate: 'rate',
      },
      mode: 'UPDATE_NON_BLANK',
      validPartyCodes: new Set(['CUS-1']),
      validItemCodes: new Set(['ITM-1']),
    });
    expect(salesRes.blockedInvoices).toEqual(['INV-100']);
    expect(salesRes.rows[0]?.status).toBe('FAILED');
    expect(salesRes.rows[1]?.status).toBe('FAILED');
    expect(salesRes.rows[2]?.status).toBe('PASSED');
  });

  it('enforces Bank Statement Debit/Credit exclusivity and parses dates & additional charges', () => {
    const bankRes = validateImportRows({
      moduleKey: 'bank_statement',
      rows: [
        { date: '28/07/2026', desc: 'NEFT', debit: '100', credit: '50' },
        { date: '28/07/2026', desc: 'IMPS', debit: '0', credit: '2500' },
      ],
      mapping: { transaction_date: 'date', description: 'desc', debit: 'debit', credit: 'credit' },
      mode: 'UPDATE_NON_BLANK',
    });
    expect(bankRes.rows[0]?.status).toBe('FAILED');
    expect(bankRes.rows[1]?.status).toBe('PASSED');

    expect(toIsoDate('28/07/2026')).toBe('2026-07-28');
    const charges = parseDocumentCharges(
      [
        {
          c1t: 'Freight',
          c1a: '250',
          c1tax: 'true',
          c1gst: '18',
          extra: 'Insurance|100|true|18;Handling|50|false|0',
        },
      ],
      (r, f) =>
        getMappedValue(
          r,
          {
            charge_1_type: 'c1t',
            charge_1_amount: 'c1a',
            charge_1_taxable: 'c1tax',
            charge_1_gst_percent: 'c1gst',
            additional_charges: 'extra',
          },
          f
        )
    );
    expect(charges).toHaveLength(3);
    expect(charges[0]?.gstAmount).toBe(45);
    expect(charges[2]?.gstAmount).toBe(0);
  });

  it('rejects PDF and unsupported files cleanly with honest Desktop guidance', () => {
    const pdf = new File(['%PDF-1.4'], 'statement.pdf', { type: 'application/pdf' });
    expect(validateImportFile(pdf)).toContain('PdfTableExtractor');

    const exe = new File(['x'], 'bad.exe');
    expect(validateImportFile(exe)).toContain('Unsupported file format');
  });

  it('enforces critical executor fixes (ItemDto.active, HTTP 202 STAGED, Bank accountNumber/bankName, UI locks)', () => {
    const page = readSrc('features/inventory/DataImportPage.tsx');
    expect(page).toContain('fetchAuthenticatedBlob');
    expect(page).toContain('Importing Data into Financial Ledger');
    expect(page).toContain('Download Result Report');
    expect(page).toContain("useState<ImportMode>('UPDATE_NON_BLANK')");
    expect(page).toContain('Execution Results');
    expect(page).not.toMatch(/<[ ]?(button|input|select|textarea|table)\b/);
    expect(page).not.toMatch(/#[0-9a-fA-F]{6}\b/);
    expect(page).not.toContain('style={{');

    const executor = readSrc('features/inventory/import/importExecutor.ts');
    expect(executor).toContain("active: parseImportBoolean(g(row, 'is_active'), existing?.active ?? true)");
    expect(executor).toContain('saved.status === 202 || saved.staged');
    expect(executor).toContain("status: 'STAGED'");
    expect(executor).toContain("docStatus === 'PENDING APPROVAL'");
    expect(executor).toContain('detectAllMatchingSheets');
    expect(executor).toContain('bankAccount?.bankName');
    expect(executor).toContain('bankAccount?.accountNumber');
    expect(executor).not.toContain('BS-${isoDate}-${debit.toFixed(2)}-${credit.toFixed(2)}-${reference}-${idx + 1}');
  });
});
