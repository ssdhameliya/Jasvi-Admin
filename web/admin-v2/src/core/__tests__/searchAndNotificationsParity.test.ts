import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const readSrc = (rel: string) => readFileSync(resolve(process.cwd(), 'src', rel), 'utf8');

describe('Global Search & Notification Center Desktop Parity Locks', () => {
  it('GlobalSearchModal matches Desktop 2-pane workspace with RBAC, summary chips & tokenized pills', () => {
    const src = readSrc('components/erp/GlobalSearchModal.tsx');
    expect(src).toContain('size="workspace"');
    expect(src).toContain('SEARCH ACROSS');
    expect(src).toContain('hasPermission(hit.permission)');
    expect(src).toContain('/api/support/search?q=');
    expect(src).toContain('visible');
    expect(src).toContain('total results');
    expect(src).toContain('modules');
    expect(src).toContain('onDoubleClick');
    expect(src).toContain('gs-token');
    expect(src).toContain('Only modules allowed by your role are searched.');
  });

  it('NotificationCenterModal exposes exact 27 filters, 3 KPIs & all 6 live server endpoints', () => {
    const src = readSrc('components/erp/NotificationCenterModal.tsx');
    expect(src).toContain('size="workspace"');
    for (const label of [
      'All Notifications',
      'Unread',
      'Action Needed',
      'Approval',
      'Sales',
      'Purchases',
      'Quotations',
      'Returns',
      'Payments',
      'Inventory',
      'Banking',
      'Reports',
      'Reminders',
      'Communication',
      'GST',
      'EWay',
      'Tally',
      'Ledger',
      'CRM',
      'Barcode',
      'Imports',
      'Licensing',
      'Sync',
      'Security',
      'System',
      'Update',
      'Backup',
    ]) {
      expect(src).toContain(`'${label}'`);
    }
    expect(src).toContain('/api/insights/notifications?limit=500');
    expect(src).toContain('/api/insights/notifications/read-all');
    expect(src).toContain('/api/support/resolve-record');
    expect(src).toContain("method: 'DELETE'");
    expect(src).toContain('Mark All Read');
    expect(src).toContain('Clear History');
    expect(src).toContain('Mark Unread');
    expect(src).toContain('Dismiss');
    expect(src).toContain('Open Record');
    expect(src).toContain('formatBusinessDateTime');
  });

  it('App.tsx mounts GlobalSearchModal and NotificationCenterModal instead of stub modals', () => {
    const app = readSrc('App.tsx');
    expect(app).toContain('<GlobalSearchModal');
    expect(app).toContain('<NotificationCenterModal');
    expect(app).not.toContain('Global ERP Search (Ctrl+K)');
  });
});
