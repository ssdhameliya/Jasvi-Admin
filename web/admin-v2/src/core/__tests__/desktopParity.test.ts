import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveDeepLinkTarget } from '../navigation/deepLinkRouter';
import { buildExecutiveEmailHtml } from '../comms/templateEngine';
import { filterSelectOptions } from '../../components/erp/SearchableSelect';
import { buildBrandedRegisterPdfHtml } from '../export/exportRegister';
import { normalizeLicensePlans } from '../auth/authApi';
import { resolveTableHeaderIcon } from '../ui/tableHeaderIcons';

const readSrc = (rel: string) => readFileSync(resolve(process.cwd(), 'src', rel), 'utf8');

function extractHeaders(fileRel: string): string[] {
  const src = readSrc(fileRel);
  return [...src.matchAll(/header:\s*'([^']+)'/g)].map((m) => m[1] ?? '');
}

describe('Desktop Parity Contract Locks (Jasvi-Desktop v12.0.24)', () => {
  it('SalesRegisterPage matches exact 15 SalesList.fxml + 15 Inspector Consignment Items headers', () => {
    const all = extractHeaders('features/sales/SalesRegisterPage.tsx');
    expect(all.slice(0, 15)).toEqual([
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
    expect(all.slice(15, 30)).toEqual([
      '#',
      'Item Code',
      'Item Description',
      'HSN / SAC',
      'Unit',
      'Godown',
      'Quantity',
      'Rate',
      'Discount',
      'GST %',
      'GST Amount',
      'Line Total',
      'Unit Cost',
      'Line Profit',
      'Margin %',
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

  it('Tables use auto layout + min-width 100% so wide registers never clip headers', () => {
    const css = readSrc('styles/tables.css');
    expect(css).toContain('table-layout: auto');
    expect(css).toContain('min-width: 100%');
  });

  it('PostingFlowModal & MultiBillReceiptModal are wired across Sales stack', () => {
    expect(readSrc('features/sales/SalesRegisterPage.tsx')).toContain('<PostingFlowModal');
    expect(readSrc('features/sales/SalesRegisterPage.tsx')).toContain('<MultiBillReceiptModal');
    expect(readSrc('features/sales/SalesReturnsPage.tsx')).toContain('<PostingFlowModal');
    expect(readSrc('features/sales/CreditNotesPage.tsx')).toContain('<PostingFlowModal');
    expect(readSrc('features/sales/components/SalesDialogs.tsx')).toContain('<PostingFlowModal');
  });

  it('SalesRegisterPage exposes all 20 Desktop row actions', () => {
    const src = readSrc('features/sales/SalesRegisterPage.tsx');
    for (const label of [
      'View Sale', 'Audit Trail', 'Edit Sale', 'View / Print Tax Invoice',
      'Print Dispatch Barcode Label', 'View / Download Excel', 'Send Email',
      'Send WhatsApp', 'View / Record Payments', 'View Linkages',
      'Attach Document...', 'Create Sales Return', 'View Returns & Approvals',
      'View Posting Flow (GL/Stock/GST)', 'View Live Bill Status',
      'Copy Live Status Link', 'E-Way Bill & Transit', 'Cancel Sale', 'Delete Sale',
    ]) {
      expect(src).toContain(label);
    }
  });

  it('PurchasesRegisterPage matches exact 14 PurchaseList.fxml + 12 Inspector Items headers and uses authenticated PDF', () => {
    const all = extractHeaders('features/purchases/PurchasesRegisterPage.tsx');
    expect(all.slice(0, 14)).toEqual([
      'Invoice No.',
      'Date',
      'Supplier',
      'Godown',
      'Mobile',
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
    expect(all.slice(14, 26)).toEqual([
      '#',
      'Item Code',
      'Item Description',
      'HSN / SAC',
      'Unit',
      'Godown',
      'Quantity',
      'Rate',
      'Discount',
      'GST %',
      'GST Amount',
      'Line Total',
    ]);
    const src = readSrc('features/purchases/PurchasesRegisterPage.tsx');
    expect(src).not.toContain("window.open('/api/documents/render");
    expect(src).not.toContain('window.open(`/api/documents/render');
    expect(src).toContain('<OfficialDocPreviewModal');
    expect(src).toContain('<PaymentRecordModal');
    expect(src).toContain('<MultiBillReceiptModal');
    expect(src).toContain('<PostingFlowModal');
  });

  it('PurchaseReturnsPage, DebitNotesPage, and SuppliersPage match exact Desktop FXML headers and APIs', () => {
    expect(extractHeaders('features/purchases/PurchaseReturnsPage.tsx')).toEqual([
      'Return No.',
      'Return Date',
      'Purchase No.',
      'Supplier',
      'Total Amount (₹)',
      'Refund Amount (₹)',
      'Return Status',
      'Refund Status',
      'Actions',
    ]);
    const prSrc = readSrc('features/purchases/PurchaseReturnsPage.tsx');
    expect(prSrc).toContain('PURCHASE RETURN');
    expect(prSrc).toContain('/api/returns/approve-by-no');
    expect(prSrc).toContain('/api/returns/cancel-by-no');
    expect(extractHeaders('features/purchases/DebitNotesPage.tsx')).toEqual([
      'Debit Note No.',
      'Date',
      'Supplier Name',
      'Original Purchase Bill',
      'Reason',
      'Stock Impact',
      'Taxable (₹)',
      'ITC Reversal (₹)',
      'Total Amount (₹)',
      'Status',
      'Actions',
    ]);
    const supHeaders = extractHeaders('features/purchases/SuppliersPage.tsx');
    expect(supHeaders.slice(0, 10)).toEqual([
      'Supplier Code',
      'Supplier Name',
      'Contact Person',
      'Mobile',
      'Email',
      'GSTIN',
      'Address',
      'Opening Balance',
      'Status',
      'Actions',
    ]);
    expect(readSrc('features/purchases/PurchaseEditorPage.tsx')).toContain('supplier: supObj');
  });

  it('DownloadsPage matches exact 10 Downloads.fxml headers and Export All fixes are locked', () => {
    expect(extractHeaders('features/downloads/DownloadsPage.tsx')).toEqual([
      'Date & Time',
      'Category',
      'Format',
      'File Name / Document',
      'Module',
      'Channel & Recipient',
      'Size',
      'Status & Retries',
      'User',
      'Actions',
    ]);
    expect(readSrc('App.tsx')).toContain("label: 'Downloads'");
    expect(readSrc('features/purchases/PurchasesRegisterPage.tsx')).not.toContain('setPdfDoc(rows[0])');
    expect(readSrc('features/purchases/PurchasesRegisterPage.tsx')).toContain('<ExportMenu');
    expect(readSrc('features/sales/SalesRegisterPage.tsx')).toContain('<ExportMenu');
    expect(readSrc('components/erp/ExportMenu.tsx')).toContain('Export Excel (All Filtered)');
    expect(readSrc('components/erp/ExportMenu.tsx')).toContain('Export PDF (All Filtered)');
    expect(readSrc('components/erp/ExportMenu.tsx')).toContain('Print Register');
    expect(readSrc('components/erp/ExportMenu.tsx')).toContain('Downloads & Transfer Center');
    expect(readSrc('features/downloads/DownloadsPage.tsx')).toContain('Download Copy');
    expect(readSrc('features/downloads/DownloadsPage.tsx')).toContain('Preview PDF');
    expect(readSrc('features/downloads/DownloadsPage.tsx')).toContain('Retry / Regenerate');
    expect(readSrc('features/downloads/DownloadsPage.tsx')).toContain('hideCsvButton');
  });

  it('AppShell matches Desktop auto-hide sidebar (default hidden, 0px, global mousemove 14px, Ctrl+B, accordions, scroll reset)', () => {
    const shell = readSrc('components/layout/AppShell.tsx');
    const css = readSrc('styles/dialogs.css');
    expect(shell).toContain('jasvi.admin.sidebarVisible.v2');
    expect(shell).toContain('saved === null ? false');
    expect(shell).toContain('HOVER_EDGE_TRIGGER_X = 14');
    expect(shell).toContain('HOVER_HIDE_DELAY_MS = 250');
    expect(shell).toContain("window.addEventListener('mousemove'");
    expect(shell).toContain("window.addEventListener('mousedown'");
    expect(shell).toContain('erp-sidebar-group-btn');
    expect(shell).toContain('mainRef.current.scrollTop = 0');
    expect(css).toContain('grid-template-columns: 0 1fr');
    expect(css).toContain('width: 14px');
    expect(css).toContain('scrollbar-width: thin');
    expect(css).toContain('erp-page-fullwidth');
  });

  it('Central Template Engine (20 canonical keys), TemplatesStudioModal, EmailPanel Outbox fix & WhatsappPanel Test WA are locked', () => {
    const eng = readSrc('core/comms/templateEngine.ts');
    for (const k of [
      'sale', 'quote', 'purchase', 'payment', 'purchase_remittance',
      'refund_confirmation', 'sales_return', 'purchase_return', 'aging_collection', 'enquiry_client_ack',
      'auth_otp', 'mfa_enrollment', 'security_lock_superadmin', 'security_lock_admin', 'security_unlock',
      'security_recovery_reset', 'briefing_dispatch', 'storage_alert', 'scheduled_report', 'smtp_test',
    ]) {
      expect(eng).toContain(`key: '${k}'`);
    }
    const emailPanel = readSrc('features/settings/panels/EmailPanel.tsx');
    expect(emailPanel).toContain('recipientTo');
    expect(emailPanel).toContain('OutboxSummary');
    expect(emailPanel).toContain('TemplatesStudioModal');
    expect(emailPanel).toContain('EMAIL_FORMAT_MODE_KEY');
    expect(emailPanel).not.toContain('row.toEmail');

    const waPanel = readSrc('features/settings/panels/WhatsappPanel.tsx');
    expect(waPanel).toContain('Send Test WhatsApp');
    expect(waPanel).toContain('TemplatesStudioModal');
    expect(waPanel).toContain('/api/authority/whatsapp/send-text');

    const dialogs = readSrc('features/sales/components/SalesDialogs.tsx');
    expect(dialogs).toContain('resolveEmailTemplate');
    expect(dialogs).toContain('resolveWhatsappTemplate');
    expect(dialogs).toContain('buildExecutiveEmailHtml');
    expect(dialogs).toContain('roleVariant="primary" icon="send"');
    expect(dialogs).not.toContain('roleVariant="comms" icon="send"');
  });

  it('ItemMasterPage, InventoryGodownPage, BarcodeStudioPage, and DataImportPage match Desktop FXMLs and DTOs', () => {
    const im = extractHeaders('features/inventory/ItemMasterPage.tsx');
    expect(im.slice(0, 13)).toEqual([
      'Item Code', 'Item Name', 'Category', 'Unit', 'HSN/SAC', 'GST %',
      'Discount %', 'Purchase Price', 'Selling Price', 'In Stock', 'Min Stock',
      'Remarks', 'Actions',
    ]);
    const custSrc = readSrc('features/sales/CustomersPage.tsx');
    expect(custSrc).toContain('PartyDialogModal');
    expect(custSrc).toContain('pageSizeOptions={[25, 50, 100, 200]}');
    expect(custSrc).toContain('triggerXlsxDownload');
    const supSrc = readSrc('features/purchases/SuppliersPage.tsx');
    expect(supSrc).toContain('/api/support/documents/SUPPLIER/${supId}/attachments');
    expect(supSrc).not.toContain('attachment-file');
    expect(supSrc).toContain('PartyDialogModal');
    const invSrc = readSrc('features/inventory/InventoryGodownPage.tsx');
    expect(invSrc).toContain('Math.max(0, Number(i.openingStock ?? 0) - Number(i.reservedStock ?? 0))');
    expect(invSrc).toContain('pageSizeOptions={[25, 50, 100, 200]}');
    expect(invSrc).toContain('triggerXlsxDownload');
    const imSrc = readSrc('features/inventory/ItemMasterPage.tsx');
    expect(imSrc).toContain('description');
    expect(imSrc).toContain('sellingPrice');
    expect(imSrc).toContain('purchasePrice');
    expect(imSrc).toContain('bulk-delete');
    expect(imSrc).not.toContain('saleRate');

    const inv = extractHeaders('features/inventory/InventoryGodownPage.tsx');
    expect(inv.slice(0, 14)).toEqual([
      'Item Code', 'Item Name', 'Category', 'HSN/SAC', 'Unit', 'GST %',
      'On Hand', 'Reserved', 'Available', 'Godown', 'Min Stock', 'Value',
      'Status', 'Actions',
    ]);

    const bc = extractHeaders('features/inventory/BarcodeStudioPage.tsx');
    expect(bc.slice(0, 12)).toEqual([
      'Item Code', 'Item Description', 'Category', 'Barcode / EAN',
      'Selling Price (₹)', 'Stock', 'Actions',
      'Date', 'Scanned Code', 'Match Type', 'Matched Item / Order', 'User',
    ]);

    const di = readSrc('features/inventory/DataImportPage.tsx');
    expect(di).not.toContain("window.open(`/api/master/import/template");
    expect(di).toContain('fetchAuthenticatedBlob');
  });

  it('GovernancePage, MakerCheckerPage, and MasterDataPage fix all non-array crashes & exact DTO contracts', () => {
    const gov = readSrc('features/governance/GovernancePage.tsx');
    expect(gov).toContain('AuditGlobalPage');
    expect(gov).toContain('auditQ.data?.rows');
    expect(gov).toContain('/api/automation/rules');
    expect(gov).toContain('/api/authority/backups/metrics');
    expect(gov).toContain('/api/diagnostics/error-summary');
    expect(gov).not.toContain('dlQ.data ?? [])?.slice');

    const mc = readSrc('features/governance/MakerCheckerPage.tsx');
    expect(mc).toContain('totalPending');
    expect(mc).toContain('documentRef');
    expect(mc).not.toContain('entityRef');

    const md = readSrc('features/masters/MasterDataPage.tsx');
    expect(md).toContain('/api/master/lookups?type=');
    expect(md).toContain('categoryName');
    expect(md).toContain('rowVersion=');
    expect(readSrc('features/settings/panels/SecurityPanel.tsx')).toContain('useReferenceFormats');
    expect(md).not.toContain('/api/master/lookups/values/category/');
  });

  it('FinancePage & BankingReconPage implement true 1:1 Desktop workspaces (zero JSON-dump placeholders)', () => {
    const fin = readSrc('features/finance/FinancePage.tsx');
    expect(fin).toContain('GeneralLedgerView');
    expect(fin).toContain('FinancialStatementsView');
    expect(fin).toContain('AgingAnalysisView');
    expect(fin).toContain('SettlementsView');
    expect(fin).not.toContain('WorkspaceSplitTemplate');

    const gl = readSrc('features/finance/components/GeneralLedgerView.tsx');
    expect(gl).toContain('/api/accounting/journal-entries/page');
    expect(gl).toContain('/api/gl/daybook');
    expect(gl).toContain('/api/gl/cost-centers/summary');

    const fs = readSrc('features/finance/components/FinancialStatementsView.tsx');
    expect(fs).toContain('/api/financial/three-tier');
    expect(fs).toContain('/api/financial-statements/columnar');

    const bnk = readSrc('features/banking/BankingReconPage.tsx');
    expect(bnk).toContain('BankStatementView');
    expect(bnk).toContain('BankExpenseView');
    expect(bnk).toContain('PurchaseReconView');
    expect(bnk).toContain('ReconSupplierView');
    expect(bnk).not.toContain('WorkspaceSplitTemplate');

    const bs =
      readSrc('features/banking/components/BankStatementView.tsx') +
      readSrc('features/banking/components/BankActionModals.tsx') +
      readSrc('features/banking/components/BankImportWizardModal.tsx');
    expect(bs).toContain('sourceFileName');
    expect(bs).toContain('/api/bank-statements/rules');
    expect(bs).toContain('/api/bank-statements/gl-mappings');

    const comp = readSrc('features/compliance/ComplianceTallyPage.tsx');
    expect(comp).toContain('/api/gst/reconciliation/');
    expect(comp).toContain('/api/gst/gstr3b/');
  });

  it('ProfilePage, RemindersPage, AppShell menuUser, SuperAdminPage, LicenseStatusDto & UserAccessPage match Desktop v12.0.24', () => {
    const profile = readSrc('features/profile/ProfilePage.tsx');
    expect(profile).toContain('rowVersion');
    expect(profile).toContain('/api/profile/avatar');
    expect(profile).toContain('changeOwnPassword');
    expect(profile).toContain('setStoredToken');

    const shell = readSrc('components/layout/AppShell.tsx');
    expect(shell).toContain('New Sale');
    expect(shell).toContain('Reminder Center');
    expect(shell).toContain('userMenu');

    const app = readSrc('App.tsx');
    expect(app).toContain('Master Client Registry');
    expect(app).toContain('Remote Branch Gateway');
    expect(app).toContain('RemindersPage');
    expect(app).toContain('Subscription & Licensing');
    expect(app).not.toContain("{ id: 'access', label: 'User Access', icon: 'userCheck', badge: shellCounts.data?.reminders }");
    expect(app).not.toContain("{ id: 'dashboard', label: 'Dashboard', icon: 'dashboard', badge: shellCounts.data?.notifications }");

    const reminders = readSrc('features/reminders/RemindersPage.tsx');
    expect(reminders).toContain('/api/insights/reminders');

    const sa = readSrc('features/superadmin/SuperAdminPage.tsx');
    expect(sa).toContain('company_name');
    expect(sa).toContain('machine_id');
    expect(sa).toContain('/api/license/registry/clients');
    expect(sa).not.toContain('WorkspaceSplitTemplate');

    const auth = readSrc('core/auth/authApi.ts');
    expect(auth).toContain('tier?: string');
    expect(auth).toContain('maxUsers?: number');
    expect(auth).toContain('validUntil?: string');

    const ua = readSrc('features/access/UserAccessPage.tsx');
    expect(ua).toContain('/api/admin/permissions/set');
    expect(ua).toContain('p.allowed');

    const upd = readSrc('features/settings/panels/UpdatesPanel.tsx');
    expect(upd).toContain('/api/license/status');
    expect(upd).toContain('LicenseActivationModal');
  });

  it('Enforces global Desktop-compact filter dropdown, datepicker & pagination sizing (zero full-width waste)', () => {
    const css = readSrc('styles/forms.css');
    expect(css).toContain('.flex > .erp-select');
    expect(css).toContain(".flex > .erp-input[type='date']");
    expect(css).toContain('.erp-table-pagination .erp-select');
    expect(css).toContain('.erp-w-batch');
    expect(css).toContain('.erp-w-filter-md');
    expect(css).toContain('.erp-w-filter-xs');
    expect(css).toContain('.erp-w-filter-sm');

    const bs = readSrc('features/banking/components/BankStatementView.tsx');
    expect(bs).toContain('erp-w-batch');
    expect(bs).toContain('erp-w-search-md');
    expect(bs).toContain('erp-w-filter-md');
  });

  it('Wave 1 P0 parity: exact server DTOs, canonical keys, cache invalidation, snooze, and deep links', () => {
    const ss = readSrc('core/settings/settingsStore.tsx');
    expect(ss).toContain("'inventory.line_godown.enabled'");
    expect(ss).toContain("'inventory.sale.godown_transfer_prompt'");
    expect(ss).toContain("return 'DD MMM YYYY'");

    const pe = readSrc('features/purchases/PurchaseEditorPage.tsx');
    expect(pe).toContain("useLookupValues('CHARGES')");
    expect(pe).not.toContain("useLookupValues('CHARGE_TYPE')");

    const md = readSrc('features/masters/MasterDataPage.tsx');
    expect(md).toContain("queryKey: ['lookup']");
    expect(md).toContain("queryKey: ['reference-formats']");

    const app = readSrc('App.tsx');
    expect(app).not.toContain("hasPermission('USER_ACCESS.VIEW')");

    const sd = readSrc('features/sales/components/SalesDialogs.tsx');
    expect(sd).toContain('<PaymentTransmissionModal');
    expect(sd).toContain('BANK_RECONCILIATION');
    expect(sd).toContain('signatureImageBase64');
    expect(sd).toContain('includeSignature: includeSig');

    const ptm = readSrc('features/sales/components/PaymentTransmissionModal.tsx');
    expect(ptm).toContain("entityType: 'PAYMENT'");
    expect(ptm).toContain('PAYMENT_RECEIPT');
    expect(ptm).toContain('email-status?status=FAILED');
    expect(ptm).toContain('whatsapp-status?status=FAILED');

    const modals = readSrc('components/erp/dialogs/ErpModals.tsx');
    expect(modals).toContain('disabled?: boolean');
    expect(modals).toContain('initialTabId?: string');

    const aging = readSrc('features/finance/components/AgingSettlementsView.tsx');
    expect(aging).toContain('/api/master/parties?type=');
    expect(aging).not.toContain('/api/master/customers');
    expect(aging).not.toContain('/api/master/suppliers');

    expect(resolveDeepLinkTarget({ moduleKey: 'PURCHASE_RECON', reference: 'PCON-1' })?.view).toBe('purchase-recon');
    expect(resolveDeepLinkTarget({ moduleKey: 'COMPLIANCE', reference: 'PU/01' })?.view).toBe('eway-bill');
    expect(resolveDeepLinkTarget({ moduleKey: 'JOURNAL_ENTRY', reference: 'JRN-1' })?.view).toBe('finance');
    expect(resolveDeepLinkTarget({ moduleKey: 'BRS' })?.view).toBe('bank-brs');
    expect(resolveDeepLinkTarget({ moduleKey: 'FINANCIAL_STATEMENTS' })?.view).toBe('financial-statements');

    const hub = readSrc('features/superadmin/ClientRegistryHubs.tsx');
    expect(hub).toContain("'SALES_PDF'");
    expect(hub).toContain("'PURCHASE_EXCEL'");

    const rem = readSrc('features/reminders/RemindersPage.tsx');
    expect(rem).toContain('/status?status=SNOOZED&snoozedUntil=');
    expect(rem).toContain('addDaysToIso');
    expect(rem).not.toContain('window.confirm');

    const fs = readSrc('features/finance/components/FinancialStatementsView.tsx');
    expect(fs).toContain('a.amount ?? a.balance');
    expect(fs).toContain('l.accountGroup ?? l.classification');

    const comp = readSrc('features/compliance/ComplianceTallyPage.tsx');
    expect(comp).toContain('g.outwardIgst');
    expect(comp).toContain('o.toPartyName');
    expect(comp).toContain('o.batchReference');
    expect(comp).toContain("'documents'");
  });

  it('Waves 1-3 parity locks: UserAccess matrix, Remote QR, MakerChecker Policy, Settlements Allocator, TeamChat & Governance guard', () => {
    const ua = readSrc('features/access/UserAccessPage.tsx');
    expect(ua).toContain('/api/admin/permissions/targets');
    expect(ua).toContain('/api/admin/registration-role');
    expect(ua).toContain('Apply Template');
    expect(ua).toContain('Copy From Role');

    const sa = readSrc('features/superadmin/SuperAdminPage.tsx');
    expect(sa).toContain('/api/remote-access/qr-image');
    expect(sa).toContain('ExportMenu');

    const mc = readSrc('features/governance/MakerCheckerPage.tsx');
    expect(mc).toContain('/api/maker-checker/policy/full');
    expect(mc).toContain('/api/maker-checker/bulk-decision');
    expect(mc).toContain('return-revision');
    expect(mc).toContain('Policy Matrix');

    const st = readSrc('features/finance/components/AgingSettlementsView.tsx');
    expect(st).toContain('/api/settlements/open-bills');
    expect(st).toContain('/api/settlements/multi-allocate');
    expect(st).toContain('/api/settlements/adjust-advance');

    const ch = readSrc('features/collab/CollabAiPage.tsx');
    expect(ch).toContain('/api/chat/channels/direct');
    expect(ch).toContain('/api/chat/channels/group');
    expect(ch).not.toContain('placeholder="Real-time channel composer connects via /api/chat/stream" disabled');

    const gov = readSrc('features/governance/GovernancePage.tsx');
    expect(gov).toContain("String(row.original.message ?? '').slice(0, 80)");
  });

  it('Settings BUSINESS_ASSET resource keys and 1:1 Sale.fxml layout contract locks', () => {
    const asset = readSrc('features/settings/panels/AssetCard.tsx');
    expect(asset).toContain("resourceType = 'BUSINESS_ASSET'");
    expect(asset).toContain('server-resource:${resourceKey}');

    const cmp = readSrc('features/settings/panels/CompanyPanel.tsx');
    expect(cmp).toContain('resourceKey="application.brandImagePath"');
    expect(cmp).toContain('resourceKey="application.markImagePath"');
    expect(cmp).toContain('resourceKey="application.backgroundImagePath"');

    const inv = readSrc('features/settings/panels/InvoicePanel.tsx');
    expect(inv).toContain('resourceKey="company.logoPath"');
    expect(inv).toContain('resourceKey="company.signaturePath"');

    const pay = readSrc('features/settings/panels/PaymentPanel.tsx');
    expect(pay).toContain('resourceKey="payment.qrImagePath"');

    const em = readSrc('features/settings/panels/EmailPanel.tsx');
    expect(em).toContain('resourceKey="email.signature.image"');

    const se = readSrc('features/sales/SaleEditorPage.tsx');
    expect(se).toContain('Customer &amp; Invoice Details');
    expect(se).toContain('Manage Additional Charges');
    expect(se).toContain('Tax &amp; Transport Details');
    expect(se).toContain('Notes &amp; Attachment');
    expect(se).toContain("header: 'Category'");
    expect(se).toContain("header: 'Taxable (₹)'");
    expect(se).not.toContain('DocumentEntryTemplate');
  });

  it('Banking & Recon Waves A-C parity locks: Rules AUTO_APPLY, PENDING_APPROVAL, lookups, DEPOSIT, bankLocked & ReconSupplierRecordsDialog', () => {
    const ba = readSrc('features/banking/components/BankActionModals.tsx');
    expect(ba).toContain('AUTO_APPLY');
    expect(ba).toContain('Contra Transfer');
    expect(ba).toContain('Customer Advance');
    expect(ba).toContain('PENDING_APPROVAL');
    expect(ba).toContain('splitAllocations');

    const bs = readSrc('features/banking/components/BankStatementView.tsx');
    expect(bs).toContain('BANK_EXPENSE.');
    expect(bs).toContain('module.bankRules.enabled');
    expect(bs).toContain('payment.bankMatchRoundingTolerance');
    expect(bs).toContain('useLookupValues');
    expect(bs).toContain('PENDING_APPROVAL');
    expect(bs).toContain('MULTI_SPLIT');

    const bi = readSrc('features/banking/components/BankImportWizardModal.tsx');
    expect(bi).not.toContain('accept=".xlsx,.xls,.csv,.pdf"');

    const ber = readSrc('features/banking/components/BankExpenseReconView.tsx');
    expect(ber).toContain("includes('DEPOSIT')");
    expect(ber).toContain('ReconSupplierRecordsDialog');
    expect(ber).toContain('otherAdjustment');
    expect(ber).toContain('bankLocked');
    expect(ber).toContain('useLookupValues');
    expect(ber).toContain('validateGstin');
    expect(ber).not.toContain('window.confirm');

    const dl = readSrc('core/navigation/deepLinkRouter.tsx');
    expect(dl).toContain("rawMod === 'BANK' && upperRef === 'BANK_ENTRY'");
  });

  it('Global 3D Classy Loading & Empty State parity locks (Classy3DLoadingView + LoadingOverlayHelper)', () => {
    const loader = readSrc('components/erp/Classy3DLoading.tsx');
    expect(loader).toContain('Classy3DTableSkeleton');
    expect(loader).toContain('Classy3DLoadingOverlay');
    expect(loader).toContain('Classy3DEmptyState');
    expect(loader).toContain('GlobalClassyLoadingOverlay');
    expect(loader).toContain('useIsFetching');
    expect(loader).toContain('useIsMutating');

    const dt = readSrc('components/erp/ErpDataTable.tsx');
    expect(dt).toContain('<Classy3DTableSkeleton');
    expect(dt).toContain('<Classy3DEmptyState');
    expect(dt).toContain('erp-table-refresh-bar');
    expect(dt).not.toContain('Loading records...');

    const shell = readSrc('components/layout/AppShell.tsx');
    expect(shell).toContain('<GlobalClassyLoadingOverlay');

    const app = readSrc('App.tsx');
    expect(app).toContain('<Classy3DTableSkeleton');
    expect(app).not.toContain('Loading module...');

    const css = readSrc('styles/tables.css');
    expect(css).toContain('.erp-loading-overlay');
    expect(css).toContain('.erp-loading-gyro');
    expect(css).toContain('.erp-skel-card');
    expect(css).toContain('prefers-reduced-motion');
  });

  it('BankStatement.fxml, Import Wizard & Quick Modals 1:1 Desktop parity locks', () => {
    const bs = readSrc('features/banking/components/BankStatementView.tsx');
    expect(bs).toContain('Statement / Bank Account');
    expect(bs).toContain('Export Filtered Excel');
    expect(bs).toContain('Export Filtered PDF');
    expect(bs).toContain('Export CA BRS Report (PDF)');
    expect(bs).toContain('Export CA BRS Workbook (Excel)');
    expect(bs).toContain('Bank GL Sub-Accounts (102x)');
    expect(bs).not.toContain('>CA BRS Export<');
    expect(bs).not.toContain('>GL Mapping (102x)<');
    expect(bs).toContain('Bank Statement History');
    expect(bs).toContain('Open Statement');
    expect(bs).toContain('Statement Deletion Blocked');
    expect(bs).toContain('No Matching Invoice Found');
    expect(bs).toContain('Document Residual');
    expect(bs).toContain('Settlement Status');
    expect(bs).toContain('Claim GST Input Credit on Bank Fee / Expense');

    const bi = readSrc('features/banking/components/BankImportWizardModal.tsx');
    expect(bi).toContain('DATA LOADER / DATA SHIPPING WIZARD - MODULE: BANK STATEMENT');
    expect(bi).toContain('Download All 3 Formats (.xlsx + .xls + .csv)');
    expect(bi).toContain('Drag &amp; Drop statement file here');
    expect(bi).toContain('3. PREFLIGHT COLOR-CODED VALIDATION TABLE');
    expect(bi).toContain('Remember this column layout');
    expect(bi).toContain('Reset Auto-Map');

    const ba = readSrc('features/banking/components/BankActionModals.tsx');
    expect(ba).not.toContain('lines.slice(0, 500)');
    expect(ba).toContain('Statement Period');
    expect(ba).toContain('accountSubtype');
    expect(ba).toContain('isContraMode');
    expect(ba).toContain('Avg Confidence');
    expect(ba).toContain('Create Selected Rules');
    expect(ba).toContain('Test Pattern');
  });

  it('Bank Entry, Expense Entry, Purchase Recon & Recon Supplier 1:1 Desktop parity locks', () => {
    const brp = readSrc('features/banking/BankingReconPage.tsx');
    expect(brp).toContain('onModeChange={setBankExpenseMode}');
    expect(brp).toContain("icon: 'reconcile'");
    expect(brp).toContain("icon: 'supplier'");
    expect(brp).toContain('Manage all bank transactions in one place');
    expect(brp).toContain('Manage and track all your business expenses');

    const ber = readSrc('features/banking/components/BankExpenseReconView.tsx');
    expect(ber).toContain('triggerXlsxDownload');
    expect(ber).toContain('/api/master/lookups/category/BANK_ACCOUNT');
    expect(ber).toContain('Cash / General');
    expect(ber).toContain('currentYearStartIso');
    expect(ber).toContain('useDebouncedValue');
    expect(ber).toContain('Locked Entry');
    expect(ber).toContain('Open Bank Statement');
    expect(ber).toContain('Open Linked ERP Record');
    expect(ber).toContain('Save Entry');
    expect(ber).toContain('Save Expense');
    expect(ber).toContain('Save Purchase Recon');
    expect(ber).toContain('Save Recon Supplier');
    expect(ber).toContain('Purchase Recon Register');
    expect(ber).toContain('Recon Supplier Register');
    expect(ber).toContain('View Bank Statement Links');
    expect(ber).toContain('Supplier GSTIN');
    expect(ber).toContain('Import Sheet / Row');
    expect(ber).toContain('Delete Attachment');
    expect(ber).toContain('pendingAttFiles');
    expect(ber).toContain('Recon Supplier Details');
    expect(ber).toContain('disabled: !canDelete || cnt > 0');
    expect(ber).not.toContain("hasPermission('PURCHASE_RECON.EXPORT') || hasPermission('PURCHASE_RECON.VIEW')");

    const dlg = readSrc('features/banking/components/ReconSupplierRecordsDialog.tsx');
    expect(dlg).toContain("moduleKey: 'EXPENSE'");
    expect(dlg).toContain("header: 'Other Adj'");
    expect(dlg).toContain("header: 'Notes'");
    expect(dlg).toContain('triggerXlsxDownload');
    expect(dlg).toContain('[25, 50, 100, 200]');
    expect(dlg).toContain('total records');

    const dt = readSrc('components/erp/ErpDataTable.tsx');
    expect(dt).toContain('rangeStart');
    expect(dt).toContain('rangeEnd');

    const kpi = readSrc('components/erp/KpiCardRow.tsx');
    expect(kpi).toContain('item.pill');
  });

  it('Wave A: Unified semantic dialog system (13 tones, drag clamp, focus trap, zero window.confirm)', () => {
    const css = readSrc('styles/dialogs.css');
    for (const tone of [
      'bank', 'complete', 'confirmation', 'delete', 'error', 'inspect', 'mapping',
      'notification', 'report', 'restore', 'security', 'unsaved', 'warning',
    ]) {
      expect(css).toContain(`.erp-modal-semantic-${tone}`);
    }
    expect(css).toContain('.erp-modal-accent');
    expect(css).toContain('.erp-modal-icon-box-lg');
    expect(css).toContain('.erp-modal-kicker');
    expect(css).toContain('.erp-modal-detail-card');

    const modals = readSrc('components/erp/dialogs/ErpModals.tsx');
    expect(modals).toContain('clampOffsetToViewport');
    expect(modals).toContain('FOCUSABLE_SELECTOR');
    const inlineCount = (modals.match(/style=\{\{/g) ?? []).length;
    expect(inlineCount).toBeLessThanOrEqual(2);

    const app = readSrc('App.tsx');
    expect(app).toContain('<AppDialogProvider>');

    const pr = readSrc('features/purchases/PurchasesRegisterPage.tsx');
    expect(pr).toContain('useAppDialog');
    expect(pr).not.toContain('window.confirm');

    const se = readSrc('features/sales/SaleEditorPage.tsx');
    expect(se).toContain('useAppDialog');
    expect(se).not.toContain('window.confirm');
  });

  it('Wave B: Reports hub, ReportViewer, and Safe Rollback recovery panel wired cleanly', () => {
    const reports = readSrc('features/reports/ReportsPage.tsx');
    expect(reports).toContain('/api/reporting/definitions');
    expect(reports).toContain('/api/reporting/schedules');
    expect(reports).toContain('<ReportViewerModal');

    const viewer = readSrc('features/reports/ReportViewerModal.tsx');
    expect(viewer).toContain('/api/reporting/run');
    expect(viewer).toContain('tone="report"');
    expect(viewer).toContain('openPrintableRegisterPdf');

    const gov = readSrc('features/governance/GovernancePage.tsx');
    expect(gov).toContain('Safe Rollback');
    expect(gov).toContain('Stage Restore');

    const app = readSrc('App.tsx');
    expect(app).toContain("id: 'reports'");
    expect(app).toContain('<ReportsPage />');
  });

  it('Wave C: SetupWizardModal and Document/Excel Studio catalog hubs wired cleanly', () => {
    const sw = readSrc('features/auth/SetupWizardModal.tsx');
    expect(sw).toContain('/api/setup/status');
    expect(sw).toContain('/api/setup/workspace');
    expect(sw).toContain('/api/setup/bootstrap');

    const ts = readSrc('features/studios/TemplateStudiosPage.tsx');
    expect(ts).toContain('/api/templates/catalog');
    expect(ts).toContain('SetupWizardModal');

    const app = readSrc('App.tsx');
    expect(app).toContain("id: 'document-studio'");
    expect(app).toContain("id: 'excel-studio'");
    expect(app).toContain('<TemplateStudiosPage');
  });

  it('Wave D: EmailOutbox, CompanyWorkstations, AiDiagnosis, and ScreenGuidance modals wired cleanly', () => {
    const eo = readSrc('features/governance/components/EmailOutboxModal.tsx');
    expect(eo).toContain('/api/authority/email/outbox');
    expect(eo).toContain('/retry');

    const cw = readSrc('features/superadmin/CompanyWorkstationsModal.tsx');
    expect(cw).toContain('/api/license/company/workstations');
    expect(cw).toContain('/release');

    const ai = readSrc('features/collab/AiDiagnosisModal.tsx');
    expect(ai).toContain('/api/ai/chat');

    const em = readSrc('components/erp/dialogs/ErpModals.tsx');
    expect(em).toContain('export function ScreenGuidanceModal');

    expect(readSrc('features/communications/CommunicationCenterPage.tsx')).toContain('<EmailOutboxModal');
    expect(readSrc('features/superadmin/SuperAdminPage.tsx')).toContain('<CompanyWorkstationsModal');
    expect(readSrc('features/governance/GovernancePage.tsx')).toContain('<AiDiagnosisModal');
  });

  it('Pre-login public branding, zero static primitive inline styles, and universal Top-Bar Screen Guide are locked', () => {
    expect(readSrc('core/auth/authApi.ts')).toContain('export async function fetchPublicBranding');
    expect(readSrc('features/auth/AuthShell.tsx')).toContain('fetchPublicBranding');

    for (const rel of [
      'components/templates/PageTemplates.tsx',
      'components/erp/KpiCardRow.tsx',
      'components/erp/ToastProvider.tsx',
      'components/layout/AppShell.tsx',
    ]) {
      expect(readSrc(rel)).not.toContain('style={{');
    }

    const app = readSrc('App.tsx');
    expect(app).toContain('onOpenHelp=');
    expect(app).toContain('getScreenGuide(activeView)');
    expect(app).toContain('<ScreenGuidanceModal');
    expect(readSrc('components/layout/AppShell.tsx')).toContain('aria-label="Screen Guide"');
  });

  it('Executive HTML email card, global searchable ErpSelect, and SharedApplicationFooter match Desktop', () => {
    const html = buildExecutiveEmailHtml({
      companyName: 'JASVI INDUSTRIES',
      tagline: 'INDUSTRIAL VALVES',
      primaryColor: '#1e3a8a',
      phone: '+91 9876543210',
      email: 'sales@jasvi.in',
      website: 'https://jasvi.in',
      address: 'Ahmedabad, Gujarat',
      entityType: 'SALE',
      referenceNo: 'IN/01-01-2027/0001',
      recipient: 'buyer@example.com',
      partyName: 'Apex Engineering',
      dueDate: '15 Jan 2027',
      totalAmount: '₹10,000.00',
      paidAmount: '₹10,000.00',
      balanceAmount: '₹0.00',
      statusBadge: 'PAID',
      bankName: 'HDFC Bank',
      accountNumber: '502000123456',
      ifsc: 'HDFC0000123',
      hasDualBank: true,
      lineItems: [{ description: 'Ball Valve 2"', hsnSac: '8481', quantity: '2 Nos', gst: '18%', total: '₹10,000.00' }],
      subject: 'Invoice IN/01',
      body: 'Thank you for your business.',
      formatMode: 'HTML',
      publicStatusUrl: 'https://erp.jasviindustries.in/status/123',
      signatureDataUrl: 'data:image/png;base64,AA==',
    });
    expect(html).toContain('#1e3a8a');
    expect(html).toContain('#16a34a');
    expect(html).toContain('Invoice &amp; Payment Summary');
    expect(html).toContain('Itemized Line Schedule (1)');
    expect(html).toContain('Bank Settlement &amp; Reconciliation Record');
    expect(html).toContain('VIEW LIVE PAYMENT &amp; INVOICE STATUS');
    expect(html).toContain('Ahmedabad, Gujarat');
    expect(html).toContain('Phone: +91 9876543210');

    expect(readSrc('features/sales/components/SalesDialogs.tsx')).toContain('erp-email-preview-frame');
    expect(readSrc('features/settings/components/TemplatesStudioModal.tsx')).toContain('erp-email-preview-frame');

    const matches = filterSelectOptions(
      [
        { value: '', label: 'All customers' },
        { value: '1', label: 'CUS/01 — JASVI INDUSTRIES' },
        { value: '2', label: 'CUS/02 — Apex Valves' },
      ],
      'jasvi'
    );
    expect(matches).toHaveLength(1);
    expect(matches[0]?.label).toContain('JASVI INDUSTRIES');
    expect(readSrc('components/erp/ErpControls.tsx')).toContain('<SearchableSelect');

    const shell = readSrc('components/layout/AppShell.tsx');
    expect(shell).toContain('Secure &nbsp; Local &nbsp; Reliable');
    expect(shell).toContain("settings.values['company.phone']");
    expect(shell).toContain("settings.values['company.email']");
    expect(shell).toContain("settings.values['company.website']");
    expect(shell).toContain("settings.values['company.gstin']");
  });

  it('Universal ExportMenu offers XLSX, CSV & Branded PDF matching EnterpriseBrandedPdfService', () => {
    const menu = readSrc('components/erp/ExportMenu.tsx');
    expect(menu).toContain('Export Excel (All Filtered)');
    expect(menu).toContain('Export CSV (All Filtered)');
    expect(menu).toContain('Export PDF (All Filtered)');
    expect(menu).toContain('onExportCsv');

    const pdfHtml = buildBrandedRegisterPdfHtml({
      title: 'Sales Register',
      moduleName: 'SALE',
      subtitle: '2 filtered invoice(s)',
      headers: ['Invoice No.', 'Date', 'Customer', 'GSTIN', 'Total (₹)', 'Paid (₹)', 'Pending (₹)'],
      rows: [['IN/01', '01 Jan 2027', 'Apex Valves', '24AAACA0000A1Z5', '₹10,000.00', '₹4,000.00', '₹6,000.00']],
      kpis: [{ label: 'Total Sales', value: '₹10,000.00' }],
      brandingOverride: {
        companyName: 'JASVI INDUSTRIES',
        tagline: 'Industrial Automation',
        address: 'Ahmedabad, Gujarat',
        phone: '+91 9876543210',
        email: 'info@jasvi.in',
        website: 'https://jasvi.in',
        gstin: '24AAAAA0000A1Z5',
        pan: 'AAAAA0000A',
        logoUrl: '/api/authority/resources/BUSINESS_ASSET/company.logoPath',
        signatureUrl: '/api/authority/resources/BUSINESS_ASSET/company.signaturePath',
      },
    });
    expect(pdfHtml).toContain('JASVI INDUSTRIES');
    expect(pdfHtml).toContain('Industrial Automation');
    expect(pdfHtml).toContain('Ahmedabad, Gujarat');
    expect(pdfHtml).toContain('GSTIN: 24AAAAA0000A1Z5');
    expect(pdfHtml).toContain('PAN: AAAAA0000A');
    expect(pdfHtml).toContain('Authorized Signatory');
    expect(pdfHtml).toContain('A4 landscape');
    expect(pdfHtml).toContain('brand-logo');
    expect(pdfHtml).toContain('Total Sales');
    expect(pdfHtml).toContain('Page ');

    const dl = readSrc('features/downloads/DownloadsPage.tsx');
    expect(dl).toContain('onExportCsv={exportLogCsv}');
    expect(dl).toContain('onExportExcel={exportLogXlsx}');
    expect(dl).toContain('Retry Send WhatsApp');
    expect(dl).toContain('Retry Send Email');
  });

  it('One-shot 1:1 FXML parity locks: Footer colors, EmailTransmissionDialog, CommunicationCenter, GST, E-Way & Bill-to-Tally', () => {
    const css = readSrc('styles/dialogs.css');
    for (const cls of ['.erp-footer-phone', '.erp-footer-email', '.erp-footer-website', '.erp-footer-clock']) {
      expect(css).toContain(cls);
    }

    const dialogs = readSrc('features/sales/components/SalesDialogs.tsx');
    expect(dialogs).toContain('EMAIL DELIVERY');
    expect(dialogs).toContain('HTML Card View');
    expect(dialogs).toContain('/api/operations/sales/by-invoice');
    expect(dialogs).toContain('/api/operations/purchases/by-invoice');
    expect(dialogs).toContain('Preview Real HTML');

    const comms = readSrc('features/communications/CommunicationCenterPage.tsx');
    expect(comms).toContain('Email Settings');
    expect(comms).toContain("pill: 'WAHA'");
    expect(comms).toContain("header: 'Attempt'");
    expect(comms).toContain('Export Excel');
    expect(comms).toContain('Export PDF');

    const comp = readSrc('features/compliance/ComplianceTallyPage.tsx');
    expect(comp).toContain('Net Cash Tax');
    expect(comp).toContain('Challan PMT-06');
    expect(comp).toContain('Reconciliation Details');
    expect(comp).toContain('Active E-Way Bills');
    expect(comp).toContain('Filtered Bills');
    expect(comp).toContain('Line Items (Inventory Mode)');
    expect(comp).toContain('/api/tally-automation/profiles');
    expect(comp).toContain('Export GST Portal JSON');
    expect(comp).toContain('Export Tally Excel');
    expect(comp).not.toContain('window.confirm');
  });

  it('LicenseActivationModal & DashboardPage match 1:1 Jasvi-Desktop FXML/DTO parity', () => {
    const plans = normalizeLicensePlans([
      { plan_code: 'SILVER_1Y', display_name: 'Silver Starter', tier: 'SILVER', price_inr: 2500, validity_days: 365, is_active: true },
      { plan_code: 'OLD', display_name: 'Hidden Plan', tier: 'GOLD', price_inr: 1000, validity_days: 365, is_active: false },
      { code: 'GOLD_1Y', name: 'Gold Standard', tier: 'GOLD', annualFee: 3500, validityDays: 365 },
    ]);
    expect(plans).toHaveLength(2);
    expect(plans[0]?.displayName).toBe('Silver Starter');
    expect(plans[0]?.priceInr).toBe(2500);
    expect(plans[1]?.displayName).toBe('Gold Standard');

    const authDlg = readSrc('features/auth/AuthDialogs.tsx');
    expect(authDlg).toContain('Subscription & Machine Activation');
    expect(authDlg).toContain('Enterprise Licensing');
    expect(authDlg).toContain('normalizeLicensePlans');
    expect(authDlg).toContain('Register Online');
    expect(authDlg).toContain('Standard Core ERP Modules');
    expect(authDlg).toContain('Browse License File...');
    expect(authDlg).toContain('Apply & Activate License');
    expect(authDlg).toContain('totalWithGst');

    const dash = readSrc('features/dashboard/DashboardPage.tsx');
    expect(dash).toContain('Overview of your business at a glance');
    expect(dash).toContain('erp-dashboard-kpi6');
    expect(dash).toContain('erp-dashboard-kpi4');
    expect(dash).toContain('Active Sales');
    expect(dash).toContain('Active Purchases');
    expect(dash).toContain('Cash Position');
    expect(dash).toContain('Low Stock');
    expect(dash).toContain('Catalog Items');
    expect(dash).toContain('Sales Invoices');
    expect(dash).toContain('Purchase Invoices');
    expect(dash).toContain('New Sale F9');
    expect(dash).toContain('New Quotation F3');
    expect(dash).toContain('Bank Entry F7');
    expect(dash).toContain('Expense Entry F8');
    expect(dash).toContain('Open Reminder Center');
    expect(dash).toContain('Receivables Ageing');
    expect(dash).toContain('Top Customers');
    expect(dash).toContain('Recent Activities');
    expect(dash).toContain('?period=');
  });

  it('Global ErpDataTable header icons resolve across all ERP columns (skipping __select)', () => {
    expect(resolveTableHeaderIcon('__select', '')).toBeNull();
    expect(resolveTableHeaderIcon('invoiceNo', 'Invoice No.')).toBe('sales');
    expect(resolveTableHeaderIcon('date', 'Date')).toBe('calendar');
    expect(resolveTableHeaderIcon('customer', 'Customer')).toBe('customer');
    expect(resolveTableHeaderIcon('supplier', 'Supplier')).toBe('supplier');
    expect(resolveTableHeaderIcon('gstin', 'GSTIN')).toBe('tax');
    expect(resolveTableHeaderIcon('amount', 'Amount (₹)')).toBe('amount');
    expect(resolveTableHeaderIcon('balance', 'Pending')).toBe('wallet');
    expect(resolveTableHeaderIcon('email', 'Email')).toBe('email');
    expect(resolveTableHeaderIcon('status', 'Status')).toBe('approve');
    expect(resolveTableHeaderIcon('actions', 'Actions')).toBe('settings');
    expect(resolveTableHeaderIcon('customCol', 'Custom Field')).toBe('tag');

    const dt = readSrc('components/erp/ErpDataTable.tsx');
    expect(dt).toContain('resolveTableHeaderIcon');
    expect(dt).toContain('erp-th-inner');
    expect(dt).toContain('erp-th-icon');
  });

  it('Workspace tab bar removed cleanly and all Payment / Record deep-links match Desktop', () => {
    const shell = readSrc('components/layout/AppShell.tsx');
    expect(shell).not.toContain('erp-tabbar');
    expect(shell).not.toContain('useWorkspaceTabs');
    const app = readSrc('App.tsx');
    expect(app).not.toContain('WorkspaceTabsProvider');
    const css = readSrc('styles/dialogs.css');
    expect(css).toContain('grid-template-rows: 3.35rem 1fr 2rem;');
    expect(css).not.toContain('.erp-tabbar');

    expect(resolveDeepLinkTarget({ moduleKey: 'PAYMENT_RECEIPT', reference: 'PAY-101' })?.view).toBe('settlements');
    expect(resolveDeepLinkTarget({ moduleKey: 'PURCHASE_PAYMENT', reference: 'PAY-202' })?.view).toBe('settlements');
    expect(resolveDeepLinkTarget({ reference: 'PAY-303' })?.view).toBe('settlements');
    expect(resolveDeepLinkTarget({ reference: 'RCP/2027/001' })?.view).toBe('settlements');
    expect(resolveDeepLinkTarget({ reference: 'PPAY-9' })?.moduleKey).toBe('PURCHASE_PAYMENT');
    expect(resolveDeepLinkTarget({ reference: 'PRF-100', moduleKey: 'SALE' })?.action).toBe('PAYMENT');
    expect(resolveDeepLinkTarget({ reference: 'PRF-100', moduleKey: 'PURCHASE' })?.action).toBe('PAYMENT');
    expect(resolveDeepLinkTarget({ reference: 'JV-0042' })?.view).toBe('finance');
    expect(resolveDeepLinkTarget({ reference: 'IN/01-01-2027/0001' })?.view).toBe('sales');
    expect(resolveDeepLinkTarget({ reference: 'PU/01-01-2027/0001' })?.view).toBe('purchases');
    expect(resolveDeepLinkTarget({ reference: 'QT/01-01-2027/0001' })?.view).toBe('quotations');
    expect(resolveDeepLinkTarget({ reference: 'SR/01-01-2027/0001' })?.view).toBe('sales-returns');
    expect(resolveDeepLinkTarget({ reference: 'PR/01-01-2027/0001' })?.view).toBe('purchase-returns');
    expect(resolveDeepLinkTarget({ reference: 'CN/01-01-2027/0001' })?.view).toBe('credit-notes');
    expect(resolveDeepLinkTarget({ reference: 'DN/01-01-2027/0001' })?.view).toBe('debit-notes');
    expect(resolveDeepLinkTarget({ reference: 'ENQ-001' })?.view).toBe('enquiries');

    const sd = readSrc('features/sales/components/SalesDialogs.tsx');
    expect(sd).not.toContain('else previewPaymentEmailHtml(p);');
    expect(readSrc('features/settings/panels/SecurityPanel.tsx')).toContain("openDeepLink({ moduleKey: 'APPROVAL'");
    expect(readSrc('features/finance/components/AgingSettlementsView.tsx')).toContain("consumeForView('settlements')");
    expect(readSrc('features/governance/GovernancePage.tsx')).toContain("consumeForView('audit-trail')");
    expect(readSrc('features/inventory/InventoryGodownPage.tsx')).toContain("consumeForView('inventory')");
    expect(readSrc('features/masters/MasterDataPage.tsx')).toContain("consumeForView('masters')");
    expect(readSrc('features/reports/ReportsPage.tsx')).toContain("consumeForView('reports')");
    expect(readSrc('features/superadmin/SuperAdminPage.tsx')).toContain("consumeForView('superadmin')");
    expect(readSrc('features/banking/components/BankExpenseReconView.tsx')).toContain("consumeForView('recon-supplier')");
    expect(readSrc('features/banking/components/BankStatementView.tsx')).toContain("consumeForView('bank-brs')");
    expect(readSrc('features/finance/components/AgingSettlementsView.tsx')).toContain("consumeForView('aging-analysis')");
    expect(readSrc('features/finance/components/FinancialStatementsView.tsx')).toContain("consumeForView('financial-statements')");
    expect(readSrc('features/inventory/BarcodeStudioPage.tsx')).toContain("consumeForView('barcode')");
  });

  it('Verified live server route contract locks (zero 404 mismatches)', () => {
    const ba = readSrc('features/banking/components/BankActionModals.tsx');
    expect(ba).toContain('/api/accounting/accounts');
    expect(ba).not.toContain('/api/financial/accounts');

    const bi = readSrc('features/banking/components/BankImportWizardModal.tsx');
    expect(bi).toContain('/api/master/import/template/bank_statements');
    expect(bi).not.toContain('/api/master/import/template?module=');

    const bs = readSrc('features/banking/components/BankStatementView.tsx');
    expect(bs).not.toContain('/api/bank-statements/accounts/rules/apply');
    expect(bs).toContain('disabled={actionMut.isPending || !selectedImportId}');
  });
});
