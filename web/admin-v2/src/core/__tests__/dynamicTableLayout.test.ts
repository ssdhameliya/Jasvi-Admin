import { describe, expect, it } from 'vitest';
import {
  ACTION_CONTROL_COMPACT_WIDTH,
  ACTION_CONTROL_MIN_WIDTH,
  computeDynamicColumnWidths,
  type DynamicColumnInput,
} from '../ui/dynamicTableLayout';

const SALES_REGISTER_COLS: DynamicColumnInput[] = [
  { id: 'invoiceNo', header: 'Invoice No.', weightHint: 10 },
  { id: 'invoiceDate', header: 'Date', weightHint: 7 },
  { id: 'customerName', header: 'Customer', weightHint: 12 },
  { id: 'warehouseName', header: 'Godown', weightHint: 7 },
  { id: 'mobile', header: 'Mobile', weightHint: 7 },
  { id: 'gstin', header: 'GSTIN', weightHint: 9 },
  { id: 'totalAmount', header: 'Amount', weightHint: 7 },
  { id: 'paidAmount', header: 'Paid', weightHint: 6 },
  { id: 'pending', header: 'Pending', weightHint: 6 },
  { id: 'dueDate', header: 'Payment Due', weightHint: 7 },
  { id: 'docStatus', header: 'Document Status', weightHint: 6 },
  { id: 'payStatus', header: 'Payment Status', weightHint: 5 },
  { id: 'retStatus', header: 'Return Status', weightHint: 4 },
  { id: 'emailSent', header: 'Email', weightHint: 3 },
  { id: 'actions', header: 'Actions', weightHint: 4 }, // intentionally tiny hint like old bug
];

describe('DynamicTableLayoutManager parity (dynamicTableLayout.ts)', () => {
  it.each([1920, 1600, 1440, 1366, 1280, 1180])(
    'fits all 15 Sales Register columns at %ipx with unclipped Actions button',
    (viewport) => {
      const res = computeDynamicColumnWidths(SALES_REGISTER_COLS, viewport);
      expect(res.widths).toHaveLength(SALES_REGISTER_COLS.length);
      expect(res.requiresScroll).toBe(false);
      expect(res.totalWidth).toBe(viewport);
      const actionsWidth = res.widths[res.widths.length - 1] ?? 0;
      expect(actionsWidth).toBeGreaterThanOrEqual(ACTION_CONTROL_COMPACT_WIDTH);
    }
  );

  it('gives Actions its full preferred floor on wide desktop displays', () => {
    const res = computeDynamicColumnWidths(SALES_REGISTER_COLS, 1920);
    const actionsWidth = res.widths[res.widths.length - 1] ?? 0;
    expect(actionsWidth).toBeGreaterThanOrEqual(ACTION_CONTROL_MIN_WIDTH);
  });

  it('falls back gracefully to horizontal scroll + sticky Actions on ultra-narrow viewports', () => {
    const res = computeDynamicColumnWidths(SALES_REGISTER_COLS, 640);
    expect(res.requiresScroll).toBe(true);
    const actionsWidth = res.widths[res.widths.length - 1] ?? 0;
    expect(actionsWidth).toBeGreaterThanOrEqual(ACTION_CONTROL_COMPACT_WIDTH);
  });

  it('keeps Customer wider than Date/Status when surplus space is available', () => {
    const cols: DynamicColumnInput[] = [
      { id: 'invoiceNo', header: 'Invoice No.' },
      { id: 'date', header: 'Date' },
      { id: 'customer', header: 'Customer' },
      { id: 'status', header: 'Status' },
      { id: 'actions', header: 'Actions' },
    ];
    const res = computeDynamicColumnWidths(cols, 1400);
    expect(res.widths[2]).toBeGreaterThan(res.widths[1] ?? 0);
    expect(res.widths[2]).toBeGreaterThan(res.widths[3] ?? 0);
  });
});
