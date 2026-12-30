import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveDeepLinkTarget } from '../navigation/deepLinkRouter';

const readSrc = (rel: string) => readFileSync(resolve(process.cwd(), 'src', rel), 'utf8');

function extractHeaders(fileRel: string): string[] {
  const src = readSrc(fileRel);
  return [...src.matchAll(/header:\s*'([^']+)'/g)].map((m) => m[1] ?? '');
}

describe('Desktop Parity Contract Locks (Jasvi-Desktop v12.0.24)', () => {
  it('SalesRegisterPage matches exact 15 SalesList.fxml headers and order', () => {
    expect(extractHeaders('features/sales/SalesRegisterPage.tsx')).toEqual([
      'Invoice No.',
      'Date',
      'Customer',
      'Godown',
      'Mobile',
      'GSTIN',
      'Amount',
      'Paid',
      'Pending',
      'Payment Due',
      'Document Status',
      'Payment Status',
      'Return Status',
      'Email',
      'Actions',
    ]);
  });

  it('QuotationsPage matches exact 12 Quotations.fxml headers and order', () => {
    expect(extractHeaders('features/sales/QuotationsPage.tsx')).toEqual([
      'Quotation No.',
      'Date',
      'Customer',
      'Amount',
      'Valid Upto',
      'Status',
      'Follow Up',
      'Enquiry Ref',
      'Converted To',
      'Sales Person',
      'Created By',
      'Actions',
    ]);
  });

  it('SalesReturnsPage matches exact 9 SalesReturns.fxml headers and order', () => {
    expect(extractHeaders('features/sales/SalesReturnsPage.tsx')).toEqual([
      'Return No.',
      'Return Date',
      'Original Invoice',
      'Customer',
      'Amount (₹)',
      'Reason',
      'Return Status',
      'Refund Status',
      'Actions',
    ]);
  });

  it('EnquiriesPage matches exact EnquiriesList.fxml Tab 1 & Tab 2 headers (including Source)', () => {
    const all = extractHeaders('features/sales/EnquiriesPage.tsx');
    expect(all.slice(0, 10)).toEqual([
      '# Reference No',
      'Date',
      'Type',
      'Client / Company',
      'Contact & Phone',
      'Details',
      'Source',
      'Status',
      'Quotation No.',
      'Actions',
    ]);
    expect(all.slice(10, 21)).toEqual([
      '# Reference No',
      'Date',
      'End User',
      'Company',
      'Mobile / Phone',
      'Email',
      'Rating',
      'Remarks',
      'Source',
      'Status',
      'Actions',
    ]);
  });

  it('ModalFrame enforces 90%-95% viewport workspace sizing, drag physics & resize', () => {
    const css = readSrc('styles/dialogs.css');
    expect(css).toContain('90vw');
    expect(css).toContain('95vw');
    expect(css).toContain('resize: both');
    expect(css).toContain('cursor: grab');
  });

  it('LiveOperationModal is wired into EmailDispatchModal & WhatsappDispatchModal', () => {
    const src = readSrc('features/sales/components/SalesDialogs.tsx');
    const matches = src.match(/<LiveOperationModal/g) ?? [];
    expect(matches.length).toBeGreaterThanOrEqual(2);
  });

  it('DeepLinkRouter resolves all Sales & cross-module prefixes', () => {
    expect(resolveDeepLinkTarget({ reference: 'IN/30-12-2026/0001' })?.view).toBe('sales');
    expect(resolveDeepLinkTarget({ reference: 'QT/30-12-2026/0001' })?.view).toBe('quotations');
    expect(resolveDeepLinkTarget({ reference: 'SR/30-12-2026/0001' })?.view).toBe('sales-returns');
    expect(resolveDeepLinkTarget({ reference: 'CN/30-12-2026/0001' })?.view).toBe('credit-notes');
    expect(resolveDeepLinkTarget({ reference: 'ENQ-001' })?.view).toBe('enquiries');
    expect(resolveDeepLinkTarget({ reference: 'PRF-100', moduleKey: 'SALE' })?.view).toBe('sales');
    expect(resolveDeepLinkTarget({ reference: 'JV-0042' })?.view).toBe('finance');
  });
});
