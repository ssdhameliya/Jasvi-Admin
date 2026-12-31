import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseDocumentCharges, toIsoDate, validateImportFile } from '../../features/inventory/import/importFileParser';
import { IMPORT_MODULES, autoMapColumns, getImportModule, getMappedValue } from '../../features/inventory/import/importRegistry';
import { validateImportRows } from '../../features/inventory/import/importValidator';

function readSrc(relPath: string): string {
  return readFileSync(resolve(process.cwd(), 'src', relPath), 'utf8');
}

describe('Data Import Desktop Parity & Contract Checks', () => {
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

  it('auto-maps exact names and known Desktop aliases', () => {
    const itemMap = autoMapColumns(getImportModule('items').fields, [
      'item_code',
      'Item Name',
      'GST Rate',
      'HSN',
      'Unit',
      'Remarks',
    ]);
    expect(itemMap.item_code).toBe('item_code');
    expect(itemMap.description).toBe('Item Name');
    expect(itemMap.gst).toBe('GST Rate');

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

  it('enforces Bank Statement Debit/Credit exclusivity and parses dates & additional charges', () => {
    const bankRes = validateImportRows({
      moduleKey: 'bank_statement',
      rows: [
        { date: '28/07/2026', desc: 'NEFT', debit: '100', credit: '50' },
        { date: '28/07/2026', desc: 'IMPS', debit: '0', credit: '2500' },
      ],
      mapping: { transaction_date: 'date', description: 'desc', debit: 'debit', credit: 'credit' },
      mode: 'SKIP_EXISTING',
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

  it('enforces UI Contract Locks in DataImportPage.tsx (no raw HTML controls, no hex colors, live endpoints)', () => {
    const page = readSrc('features/inventory/DataImportPage.tsx');
    expect(page).toContain('fetchAuthenticatedBlob');
    expect(page).toContain('Importing Data into Financial Ledger');
    expect(page).toContain('Download Result Report');
    expect(page).not.toMatch(/<[ ]?(button|input|select|textarea|table)\b/);
    expect(page).not.toMatch(/#[0-9a-fA-F]{6}\b/);
    expect(page).not.toContain('style={{');

    const executor = readSrc('features/inventory/import/importExecutor.ts');
    expect(executor).toContain('/api/master/items');
    expect(executor).toContain('/api/master/parties');
    expect(executor).toContain('/api/operations/sales');
    expect(executor).toContain('/api/operations/purchases');
    expect(executor).toContain('/api/purchase-recon/imports');
    expect(executor).toContain('/api/bank-statements/imports');
  });
});
