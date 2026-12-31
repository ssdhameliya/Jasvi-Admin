import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CORE_MODULE_FLAGS, MAKER_CHECKER_FLAGS } from '../settings/settingsStore';

const readSrc = (rel: string) => readFileSync(resolve(process.cwd(), 'src', rel), 'utf8');

describe('Settings Desktop Parity Locks (Jasvi-Desktop v12.0.24)', () => {
  it('SettingsPage matches exact 12-tab Desktop sequence with no All Keys or top-level Maker/Checker tab', () => {
    const src = readSrc('features/settings/SettingsPage.tsx');
    const tabLabels = [...src.matchAll(/key:\s*'[A-Z_]+',\s*label:\s*'([^']+)'/g)].map((m) => m[1]);
    expect(tabLabels).toEqual([
      'Company & Profile',
      'Payment & Bank',
      'Invoice & Delivery',
      'Email Configuration',
      'WhatsApp & WAHA',
      'Notifications',
      'Security & Session',
      'Workspace & Storage',
      'Shortcuts',
      'Application Updates',
      'Module Activation',
      'Website Catalog',
    ]);
    expect(src).not.toContain('All Keys');
    expect(src).not.toContain('ALL_KEYS');
    expect(src).not.toContain("key: 'MAKER_CHECKER'");
    expect(src).toContain('settings-category-strip');
  });

  it('SecurityPanel embeds inline 4-Core Maker/Checker card and full 16-module modal', () => {
    const sec = readSrc('features/settings/panels/SecurityPanel.tsx');
    expect(sec).toContain('All 16 Modules &amp; Loader');
    expect(sec).toContain('Approval Inbox');
    expect(sec).toContain('<MakerCheckerPanel');
    expect(sec).toContain('security.session.timeout.minutes');
    expect(sec).toContain('security.session.warning.minutes');
    expect(sec).toContain('security.auth.mfa.policy');
    expect(sec).toContain('security.superadmin.mfa.enabled');
    expect(sec).not.toContain("'session.timeoutMinutes'");
    expect(sec).not.toContain("'session.warningMinutes'");
    expect(sec).not.toContain("'auth.mfa.policy'");
    expect(sec).not.toContain("'auth.mfa.superAdminRequired'");
  });

  it('CompanyPanel, EmailPanel, WhatsappPanel & ModulesPanel use exact canonical Desktop keys', () => {
    const cmp = readSrc('features/settings/panels/CompanyPanel.tsx');
    expect(cmp).toContain('application.brandImagePath');
    expect(cmp).toContain('application.markImagePath');
    expect(cmp).toContain('application.backgroundImagePath');
    expect(cmp).toContain('application.backgroundEnabled');
    expect(cmp).toContain('application.backgroundScope');
    expect(cmp).toContain('application.backgroundOpacity');
    expect(cmp).not.toContain('application.bannerPath');
    expect(cmp).not.toContain('application.markPath');
    expect(cmp).not.toContain('ui.panelBackground.');

    const em = readSrc('features/settings/panels/EmailPanel.tsx');
    expect(em).toContain('.name`');
    expect(em).not.toContain('.senderName`');

    const wa = readSrc('features/settings/panels/WhatsappPanel.tsx');
    expect(wa).toContain('whatsapp.paymentConfirmation.enabled');
    expect(wa).not.toContain('bank.paymentConfirmationWhatsapp.enabled');

    const mod = readSrc('features/settings/panels/ModulesPanel.tsx');
    expect(mod).toContain('gst.lookup.api.url');
    expect(mod).toContain('company.publicPortalUrl');
    expect(mod).toContain('inventory.line_godown.enabled');
    expect(mod).toContain('inventory.sale.godown_transfer_prompt');
    expect(mod).not.toContain('gst.lookup.apiUrl');
    expect(mod).not.toContain('module.briefing.portalUrl');
    expect(mod).not.toContain('module.godown.perLineAllocation');
    expect(mod).not.toContain('module.sale.autoGodownSwitchPrompt');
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

  it('NotificationsPanel exposes all 24 activity notification categories without extra badges', () => {
    const src = readSrc('features/settings/panels/NotificationsPanel.tsx');
    const keys = [...src.matchAll(/key:\s*'([a-z0-9_]+)'/g)].map((m) => m[1]);
    expect(keys.length).toBe(24);
    expect(src).not.toContain('StatusBadge');
    expect(src).not.toContain('LOCKED');
  });

  it('EmailPanel, WhatsappPanel, UpdatesPanel & SecurityPanel match Desktop modal & zero-extra parity', () => {
    const em = readSrc('features/settings/panels/EmailPanel.tsx');
    expect(em).toContain('<ModalFrame');
    expect(em).toContain('Test Connection');
    expect(em).not.toContain('PASSWORD SET');
    expect(em).not.toContain('Send Test Email To');

    const wa = readSrc('features/settings/panels/WhatsappPanel.tsx');
    expect(wa).toContain('<ModalFrame');
    expect(wa).toContain('Manage Channels &amp; Scan QR');

    const upd = readSrc('features/settings/panels/UpdatesPanel.tsx');
    expect(upd).toContain('<ModalFrame');
    expect(upd).toContain('Subscription &amp; Licensing');
    expect(upd).not.toContain('PUBLISHED');

    const sec = readSrc('features/settings/panels/SecurityPanel.tsx');
    expect(sec).toContain('Quick: 4 Core');

    const mod = readSrc('features/settings/panels/ModulesPanel.tsx');
    expect(mod).toContain('SCHEDULE');
    expect(mod).toContain('AUDIT TRACE');
    expect(mod).not.toContain('LIVE GSP ON');
  });

  it('WebsiteCatalogPanel includes exact 5 Desktop studio tabs with no Raw JSON tab', () => {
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
    expect(src).not.toContain('Raw JSON');
    expect(src).not.toContain('RAW_JSON');
    expect(src).not.toContain('UNSAVED');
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

  it('Dropdown option values match Jasvi-Desktop SettingsController.java 1-to-1', () => {
    const cmp = readSrc('features/settings/panels/CompanyPanel.tsx');
    expect(cmp).toContain('BUSINESS_TYPE');
    expect(cmp).toContain('INDUSTRY');
    expect(cmp).toContain("'0.15'");
    expect(cmp).not.toContain("'0.12'");
    expect(cmp).not.toContain('WORKSPACE_ONLY');

    const inv = readSrc('features/settings/panels/InvoicePanel.tsx');
    expect(inv).toContain('INR - Indian Rupee');
    expect(inv).toContain('dd-MM-yyyy');
    expect(inv).toContain('MASKED_LOGISTICS_ONLY');
    expect(inv).toContain('OPEN_MANIFEST');
    expect(inv).toContain('America/Los_Angeles');
    expect(inv).not.toContain('SUMMARY_ONLY');
    expect(inv).not.toContain('OPEN_PUBLIC');
    expect(inv).not.toContain('DD-MM-YYYY');

    const sec = readSrc('features/settings/panels/SecurityPanel.tsx');
    expect(sec).not.toContain('EXPENSE_ONLY');

    const upd = readSrc('features/settings/panels/UpdatesPanel.tsx');
    expect(upd).toContain('BETA');
    expect(upd).not.toContain('value="UAT"');

    const mod = readSrc('features/settings/panels/ModulesPanel.tsx');
    expect(mod).toContain('SANDBOX_INDIA');
    expect(mod).toContain('MASTERGST');
    expect(mod).toContain('CUSTOM_GATEWAY');
    expect(mod).toContain('CUSTOM_12M');
    expect(mod).toContain("'11-01'");
    expect(mod).not.toContain('CLEAR_TAX');
    expect(mod).not.toContain('ADAEQURE');
    expect(mod).not.toContain('CALENDAR');
  });

  it('Waves 1–3 critical API, security, key & Master Data parity locks', () => {
    const np = readSrc('features/settings/panels/NotificationsPanel.tsx');
    expect(np).toContain('categories: Record<string, boolean>');
    expect(np).toContain('toasts: next.toasts');
    expect(np).not.toContain('toastsEnabled');

    const wa = readSrc('features/settings/panels/WhatsappPanel.tsx');
    expect(wa).toContain('qrImageBase64');
    expect(wa).toContain('serverVersion');
    expect(wa).toContain("useLookupValues('WHATSAPP_SENDER')");
    expect(wa).not.toContain("useLookupValues('WHATSAPP_SENDERS')");

    const em = readSrc('features/settings/panels/EmailPanel.tsx');
    expect(em).toContain("key: 'sale'");
    expect(em).toContain("key: 'quote'");
    expect(em).toContain("key: 'return'");
    expect(em).not.toContain("key: 'SALES'");
    expect(em).toContain("size: '100'");

    const te = readSrc('core/comms/templateEngine.ts');
    expect(te).toContain('email.signature.attachToEmail');
    expect(te).toContain('email.signature.attachToWhatsapp');
    expect(te).toContain("getSetting('email.signature'");
    expect(te).not.toContain('email.signature.enabled');
    expect(te).not.toContain('whatsapp.signature.enabled');

    const sp = readSrc('features/settings/SettingsPage.tsx');
    expect(sp).toContain("panel === 'EMAIL'");
    expect(sp).toContain("panel === 'WHATSAPP'");
    expect(sp).toContain("panel !== 'SHORTCUTS'");
    expect(sp).toContain('STABLE and BETA channels');

    const sec = readSrc('features/settings/panels/SecurityPanel.tsx');
    expect(sec).toContain('isSuperAdmin ?');
    expect(sec).toContain('Swap: Not configured');
    expect(sec).toContain('SERVER UNREACHABLE');
    expect(sec).toContain('useReferenceFormats');
    expect(sec).toContain('REF_SCHEMES');
    expect(sec).toContain('XXXXXX');

    const ws = readSrc('features/settings/panels/WorkspacePanel.tsx');
    expect(ws).toContain('Confirm Storage Cleanup');
    expect(ws).toContain('cleanConfirmOpen');

    const mod = readSrc('features/settings/panels/ModulesPanel.tsx');
    expect(mod).toContain('summaryMessage');
    expect(mod).toContain("flagOn('module.gst.auto2bMatch', true)");
    expect(mod).toContain("flagOn('module.tds.enabled', true)");

    const hubs = readSrc('features/superadmin/ClientRegistryHubs.tsx');
    expect(hubs).toContain('CompanyTemplateMappingRow');
    expect(hubs).toContain('row.operationType');
    expect(hubs).toContain('Reset to Jasvi Defaults');

    const md = readSrc('features/masters/MasterDataPage.tsx');
    expect(md).toContain('MASTERS.CREATE_LOOKUP');
    expect(md).toContain('MASTERS.EXPORT');
    expect(md).toContain("pill: 'Groups'");
    expect(md).toContain('Master Records');
    expect(md).toContain('triggerXlsxDownload');
    expect(md).not.toContain('Sync All Schemes');

    const app = readSrc('App.tsx');
    expect(app).toContain("hasPermission('MASTERS.VIEW')");
    expect(app).toContain("hasPermission('INVENTORY.VIEW')");
  });
});
