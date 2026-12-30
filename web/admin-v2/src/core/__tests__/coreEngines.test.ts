import { describe, expect, it } from 'vitest';
import { calculateDocumentTotals, calculateLine } from '../math/calculationEngine';
import { indianRupeesInWords } from '../math/amountInWords';
import { mapApiOutcome } from '../api/errorMapper';
import { sanitizeCsvCell } from '../export/exportCsv';
import { sniffMagicBytes } from '../api/httpClient';
import { parseEffectivePermissionsPayload } from '../auth/authApi';

describe('DocumentCalculationEngine (Integer-Paise HALF_UP)', () => {
  it('computes line math with zero float drift', () => {
    const res = calculateLine({ quantity: 2, rate: 42500.5, discountPercent: 5, taxPercent: 18 });
    expect(res.grossAmount).toBe(85001);
    expect(res.discountAmount).toBe(4250.05);
    expect(res.taxableAmount).toBe(80750.95);
    expect(res.taxAmount).toBe(14535.17);
    expect(res.totalAmount).toBe(95286.12);
  });

  it('splits intra-state GST 50/50 with exact remainder on odd paise', () => {
    const totals = calculateDocumentTotals([{ quantity: 1, rate: 100.01, taxPercent: 5 }], [], 'GST');
    expect(totals.cgstAmount + totals.sgstAmount).toBeCloseTo(totals.totalTax, 2);
    expect(totals.igstAmount).toBe(0);
  });

  it('routes inter-state tax strictly to IGST', () => {
    const totals = calculateDocumentTotals([{ quantity: 1, rate: 1000, taxPercent: 18 }], [], 'IGST');
    expect(totals.igstAmount).toBe(180);
    expect(totals.cgstAmount).toBe(0);
    expect(totals.sgstAmount).toBe(0);
  });
});

describe('AmountInWordsConverter', () => {
  it('formats Indian rupees and paise cleanly', () => {
    expect(indianRupeesInWords(0)).toBe('ZERO RUPEES ONLY');
    expect(indianRupeesInWords(1250.5)).toBe('ONE THOUSAND TWO HUNDRED FIFTY RUPEES AND FIFTY PAISE ONLY');
    expect(indianRupeesInWords(10000000)).toBe('ONE CRORE RUPEES ONLY');
  });
});

describe('ErrorMapper & Security Helpers (v12.0.24)', () => {
  it('maps HTTP 202 MC_PENDING_APPROVAL to MAKER_CHECKER_STAGED', () => {
    const mapped = mapApiOutcome({ status: 202, code: 'MC_PENDING_APPROVAL', requestId: 42, module: 'SALES' }, 202);
    expect(mapped.action).toBe('MAKER_CHECKER_STAGED');
    expect(mapped.requestId).toBe(42);
    expect(mapped.module).toBe('SALES');
  });

  it('maps 401 -> REAUTH_MODAL, 403 -> PERMISSION_BANNER, 409 -> CONFLICT_RELOAD', () => {
    expect(mapApiOutcome({ status: 401, code: 'TOKEN_EXPIRED' }).action).toBe('REAUTH_MODAL');
    expect(mapApiOutcome({ status: 403, code: 'AUTH_PERMISSION_DENIED' }).action).toBe('PERMISSION_BANNER');
    expect(mapApiOutcome({ status: 409, code: 'CONCURRENT_EDIT' }).action).toBe('CONFLICT_RELOAD');
  });

  it('neutralizes CSV formula injection payloads', () => {
    expect(sanitizeCsvCell('=SUM(A1:A2)')).toBe(`"'=SUM(A1:A2)"`);
    expect(sanitizeCsvCell('@cmd')).toBe(`"'@cmd"`);
  });

  it('sniffs PDF, PNG, JPG, and XLSX magic bytes', () => {
    expect(sniffMagicBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46]))).toBe('application/pdf');
    expect(sniffMagicBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe('image/png');
    expect(sniffMagicBytes(new Uint8Array([0xff, 0xd8, 0xff]))).toBe('image/jpeg');
    expect(sniffMagicBytes(new Uint8Array([0x50, 0x4b, 0x03, 0x04]))).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
  });

  it('parses v12.0.24 EffectivePermission[] into MODULE.ACTION set', () => {
    const set = parseEffectivePermissionsPayload([
      { module: 'SALES', action: 'VIEW', description: 'View sales' },
      { module: 'settings', action: 'edit' },
    ]);
    expect(set.has('SALES.VIEW')).toBe(true);
    expect(set.has('SETTINGS.EDIT')).toBe(true);
    expect(set.size).toBe(2);
  });
});
