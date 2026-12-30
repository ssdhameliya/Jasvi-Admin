import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CORE_MODULE_FLAGS, MAKER_CHECKER_FLAGS } from '../settings/settingsStore';

const readSrc = (rel: string) => readFileSync(resolve(process.cwd(), 'src', rel), 'utf8');

describe('Settings Desktop Parity Locks (Jasvi-Desktop v12.0.24)', () => {
  it('SettingsPage wires all 12 Desktop panels + Maker/Checker + All Keys', () => {
    const src = readSrc('features/settings/SettingsPage.tsx');
    for (const label of [
      'Company & Profile',
      'Payment & Bank',
      'Invoice & Delivery',
      'Email Configuration',
      'WhatsApp & WAHA',
      'Notifications',
      'Security & Session',
      'Maker / Checker',
      'Workspace & Storage',
      'Shortcuts',
      'Application Updates',
      'Module Activation',
      'Website Catalog',
      'All Keys',
    ]) {
      expect(src).toContain(label);
    }
    expect(src).toContain('<WebsiteCatalogPanel');
    expect(src).toContain('<MakerCheckerPanel');
    expect(src).toContain('<NotificationsPanel');
  });

  it('InvoicePanel writes company.* and business.dispatch.qr.* keys matching Desktop', () => {
    const src = readSrc('features/settings/panels/InvoicePanel.tsx');
    for (const key of [
      'company.address',
      'company.state',
      'company.currency',
      'company.timeZone',
      'company.dateFormat',
      'company.timeFormat',
      'business.dispatch.qr.',
    ]) {
      expect(src).toContain(key);
    }
  });

  it('NotificationsPanel exposes all 24 activity notification categories', () => {
    const src = readSrc('features/settings/panels/NotificationsPanel.tsx');
    const keys = [...src.matchAll(/key:\s*'([a-z0-9_]+)'/g)].map((m) => m[1]);
    expect(keys.length).toBe(24);
  });

  it('WebsiteCatalogPanel includes all 5 Desktop studio tabs + live showcase API', () => {
    const src = readSrc('features/settings/panels/WebsiteCatalogPanel.tsx');
    for (const tabLabel of [
      '1. Products & Categories',
      '2. Hero 3D Slider',
      '3. Company & Contacts',
      '4. Logo, Identity & Social Links',
      '5. Engineering Lab',
      'ASME B16.5 Flanges',
      'Fasteners & RTJ Hardness',
      'API 598 Test Reference',
      '/api/admin/showcase',
      '/api/admin/showcase/media',
    ]) {
      expect(src).toContain(tabLabel);
    }
  });

  it('WorkspacePanel & SecurityPanel match real Server DTO field names', () => {
    const ws = readSrc('features/settings/panels/WorkspacePanel.tsx');
    expect(ws).toContain('totalManagedBytes');
    expect(ws).toContain('reportsBytes');
    expect(ws).toContain('filesCompressed');
    expect(ws).toContain('bytesReclaimed');

    const sec = readSrc('features/settings/panels/SecurityPanel.tsx');
    expect(sec).toContain('diskUsagePercent');
    expect(sec).toContain('ramUsagePercent');
    expect(sec).toContain('totalDiskBytes');
    expect(sec).toContain('totalRamBytes');
    expect(sec).toContain('serverIp');
  });

  it('Settings store registers expanded module & maker/checker flag catalogs', () => {
    expect(CORE_MODULE_FLAGS.length).toBeGreaterThanOrEqual(27);
    expect(MAKER_CHECKER_FLAGS.length).toBeGreaterThanOrEqual(20);
  });
});
