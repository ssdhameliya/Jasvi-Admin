import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  ActionMenu,
  type ActionMenuItem,
} from '../../components/erp/ActionMenu';
import {
  BUTTON_ROLES,
  ErpButton,
  ErpDatePicker,
  ErpIcon,
  ErpInput,
  ErpSelect,
  ErpTextarea,
  FormField,
  StatusBadge,
} from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { ActiveFilterChips, QuickDatePresetsBar } from '../../components/erp/FilterBars';
import { KpiCardRow } from '../../components/erp/KpiCardRow';
import { useToast } from '../../components/erp/ToastProvider';
import {
  AuditTimelineDrawer,
  DocumentInspectionModal,
  LiveOperationModal,
  ModalFrame,
} from '../../components/erp/dialogs/ErpModals';
import {
  Analytics360Template,
  AuthFullScreenTemplate,
  DocumentEntryTemplate,
  MasterCrudTemplate,
  RegisterPageTemplate,
  WorkspaceSplitTemplate,
} from '../../components/templates/PageTemplates';
import {
  formatBusinessDate,
  formatInr,
  type QuickDatePreset,
} from '../../core/clock/businessClock';
import { triggerCsvDownload } from '../../core/export/exportCsv';
import { handleWorkflowEnterKey, SHORTCUT_CATALOG } from '../../core/keyboard/shortcuts';
import { indianRupeesInWords } from '../../core/math/amountInWords';
import { calculateDocumentTotals } from '../../core/math/calculationEngine';
import { useWorkspaceTabs } from '../../core/navigation/workspaceTabs';
import { useTheme } from '../../core/ui/ThemeProvider';

/** Showcase-only sandbox fixtures (isolated inside src/dev/ui-kit — NEVER imported in src/features/) */
interface ShowcaseInvoice {
  id: number;
  invoiceNo: string;
  date: string;
  customer: string;
  status: string;
  taxable: number;
  gst: number;
  total: number;
}

const SHOWCASE_ROWS: readonly ShowcaseInvoice[] = [
  { id: 1, invoiceNo: 'INV/26-27/00142', date: '2026-12-26', customer: 'Patel Engineering Works', status: 'PAID', taxable: 125000, gst: 22500, total: 147500 },
  { id: 2, invoiceNo: 'INV/26-27/00143', date: '2026-12-26', customer: 'Shreeji Automation Pvt Ltd', status: 'PENDING_APPROVAL', taxable: 84000, gst: 15120, total: 99120 },
  { id: 3, invoiceNo: 'INV/26-27/00144', date: '2026-12-25', customer: 'Narmada Precision Tools', status: 'PARTIAL', taxable: 210000, gst: 37800, total: 247800 },
  { id: 4, invoiceNo: 'INV/26-27/00145', date: '2026-12-24', customer: 'Apex Fabrication Co', status: 'OVERDUE', taxable: 64500, gst: 11610, total: 76110 },
];

type TemplatePreview = 'register' | 'entry' | 'master' | 'split' | 'analytics' | 'auth';

export function UiKitPage({
  activeView,
  onSelectView,
}: {
  activeView: string;
  onSelectView: (id: string) => void;
}) {
  const { theme, toggleTheme } = useTheme();
  const { pushToast } = useToast();
  const { setTabDirty } = useWorkspaceTabs();

  const [preset, setPreset] = useState<QuickDatePreset>('30D');
  const [chips, setChips] = useState([
    { id: 'status', label: 'Status', value: 'All Active' },
    { id: 'fy', label: 'FY', value: '2026-27' },
  ]);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [liveOpOpen, setLiveOpOpen] = useState(false);
  const [liveStage, setLiveStage] = useState<1 | 2 | 3>(1);
  const [auditOpen, setAuditOpen] = useState(false);
  const [shortcutOpen, setShortcutOpen] = useState(false);
  const [entryDate, setEntryDate] = useState('2026-12-27');
  const [qty, setQty] = useState('2');
  const [rate, setRate] = useState('42500.50');
  const [disc, setDisc] = useState('5');
  const [gstPct, setGstPct] = useState('18');
  const [taxMode, setTaxMode] = useState('GST');
  const templatePreview: TemplatePreview = (
    ['register', 'entry', 'master', 'split', 'analytics', 'auth'].includes(activeView)
      ? activeView
      : 'register'
  ) as TemplatePreview;

  const calc = useMemo(
    () =>
      calculateDocumentTotals(
        [{ quantity: qty, rate, discountPercent: disc, taxPercent: gstPct }],
        [{ amount: 1500, taxable: true, taxPercent: 18 }],
        taxMode
      ),
    [qty, rate, disc, gstPct, taxMode]
  );

  const buildSalesActions = (row: ShowcaseInvoice): readonly ActionMenuItem[] => [
    { id: 'view', label: 'Inspect (5-Tab Modal)', icon: 'view', onSelect: () => setInspectorOpen(true) },
    { id: 'edit', label: 'Edit Invoice', icon: 'edit', onSelect: () => pushToast({ tone: 'info', title: 'Edit Invoice', body: row.invoiceNo }) },
    { id: 'payment', label: 'Record Payment', icon: 'payment', onSelect: () => pushToast({ tone: 'success', title: 'Record Payment', body: row.invoiceNo }) },
    { id: 'approve', label: 'Approve (Checker)', icon: 'approve', dividerBefore: true, onSelect: () => pushToast({ tone: 'success', title: 'Approved', body: row.invoiceNo }) },
    { id: 'reject', label: 'Reject (Checker)', icon: 'reject', onSelect: () => pushToast({ tone: 'danger', title: 'Rejected', body: row.invoiceNo }) },
    { id: 'pdf', label: 'Official PDF Preview', icon: 'pdf', dividerBefore: true, onSelect: () => pushToast({ tone: 'danger', title: 'PDF Preview', body: row.invoiceNo }) },
    { id: 'excel', label: 'Download Excel', icon: 'excel', onSelect: () => pushToast({ tone: 'success', title: 'Excel Export', body: row.invoiceNo }) },
    { id: 'print', label: 'Print Invoice', icon: 'print', onSelect: () => pushToast({ tone: 'neutral', title: 'Print', body: row.invoiceNo }) },
    { id: 'email', label: 'Send Email', icon: 'email', dividerBefore: true, onSelect: () => { setLiveStage(2); setLiveOpOpen(true); } },
    { id: 'whatsapp', label: 'Send WhatsApp', icon: 'whatsapp', onSelect: () => { setLiveStage(1); setLiveOpOpen(true); } },
    { id: 'barcode', label: 'Dispatch Barcode', icon: 'barcode', onSelect: () => pushToast({ tone: 'indigo', title: 'Barcode Studio', body: row.invoiceNo }) },
    { id: 'return', label: 'Create Sales Return', icon: 'return', dividerBefore: true, onSelect: () => pushToast({ tone: 'warning', title: 'Sales Return', body: row.invoiceNo }) },
    { id: 'audit', label: 'Audit Trail', icon: 'audit', onSelect: () => setAuditOpen(true) },
    { id: 'delete', label: 'Cancel / Delete', icon: 'delete', dividerBefore: true, onSelect: () => pushToast({ tone: 'danger', title: 'Delete Guard', body: `Confirmation required for ${row.invoiceNo}` }) },
  ];

  const columns = useMemo<ColumnDef<ShowcaseInvoice>[]>(
    () => [
      {
        accessorKey: 'invoiceNo',
        header: 'Invoice #',
        cell: ({ row }) => <span className="erp-mono erp-fg-primary" style={{ fontWeight: 700 }}>{row.original.invoiceNo}</span>,
        meta: { widthPercent: 18 },
      },
      {
        accessorKey: 'date',
        header: 'Date',
        cell: ({ row }) => formatBusinessDate(row.original.date),
        meta: { widthPercent: 12 },
      },
      {
        accessorKey: 'customer',
        header: 'Customer',
        meta: { widthPercent: 25 },
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => <StatusBadge status={row.original.status} />,
        meta: { widthPercent: 15, align: 'center' },
      },
      {
        accessorKey: 'gst',
        header: 'GST',
        cell: ({ row }) => <span className="erp-mono erp-fg-warning">{formatInr(row.original.gst)}</span>,
        meta: { widthPercent: 10, align: 'right' },
      },
      {
        accessorKey: 'total',
        header: 'Grand Total',
        cell: ({ row }) => <span className="erp-mono erp-fg-success" style={{ fontWeight: 700 }}>{formatInr(row.original.total)}</span>,
        meta: { widthPercent: 11, align: 'right' },
      },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => <ActionMenu label="Actions" items={buildSalesActions(row.original)} />,
        meta: { widthPercent: 9, align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const totalGst = SHOWCASE_ROWS.reduce((s, r) => s + r.gst, 0);
  const totalGrand = SHOWCASE_ROWS.reduce((s, r) => s + r.total, 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {/* Sandbox control strip */}
      <div className="erp-card" style={{ padding: '0.85rem 1rem', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.65rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
          <StatusBadge status="PHASE 1 SANDBOX" tone="primary" icon="layers" />
          <span style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
            Interactive preview of all 15 Engines & 6 Templates (UI-Kit fixtures only — zero mock data in production).
          </span>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
          <ErpButton roleVariant="view" size="sm" icon="view" onClick={() => setInspectorOpen(true)}>5-Tab Inspector</ErpButton>
          <ErpButton roleVariant="comms" size="sm" icon="activity" onClick={() => { setLiveStage(1); setLiveOpOpen(true); }}>3-Stage Modal</ErpButton>
          <ErpButton roleVariant="secondary" size="sm" icon="audit" onClick={() => setAuditOpen(true)}>Audit Drawer</ErpButton>
          <ErpButton roleVariant="secondary" size="sm" icon="key" onClick={() => setShortcutOpen(true)}>Shortcuts (F1)</ErpButton>
          <ErpButton roleVariant="warning" size="sm" icon="warning" onClick={() => setTabDirty('ui-kit', true)}>Mark Tab Dirty</ErpButton>
          <ErpButton roleVariant="primary" size="sm" onClick={toggleTheme}>Switch to {theme === 'light' ? 'Dark' : 'Light'}</ErpButton>
        </div>
      </div>

      {/* Template switcher */}
      <div className="erp-tabs" role="tablist" aria-label="Page Template Previews">
        {(
          [
            ['register', '1. Register'],
            ['entry', '2. Document Entry'],
            ['master', '3. Master CRUD'],
            ['split', '4. Workspace Split'],
            ['analytics', '5. Analytics 360'],
            ['auth', '6. Auth Full-Screen'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            data-active={templatePreview === key}
            className="erp-tab-btn"
            onClick={() => {
              onSelectView(key);
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {templatePreview === 'register' ? (
        <RegisterPageTemplate
          title="Sales Register (Sandbox Preview)"
          subtitle="Proportional ErpDataTable + 14-item floating Actions menu + semantic KPIs"
          icon="sales"
          actions={
            <>
              <ErpButton roleVariant="create" icon="create" onClick={() => onSelectView('entry')}>New Invoice (F2)</ErpButton>
              <ErpButton roleVariant="export" icon="pdf" onClick={() => pushToast({ tone: 'info', title: 'PDF Render', body: 'Streams immutable /api/documents/render bytes' })}>Official PDF</ErpButton>
            </>
          }
          kpis={
            <KpiCardRow
              items={[
                { id: 'rev', label: 'Gross Revenue', value: formatInr(totalGrand), icon: 'amount', tone: 'success', sublabel: '4 sample invoices' },
                { id: 'tax', label: 'Total GST', value: formatInr(totalGst), icon: 'tax', tone: 'warning', sublabel: 'CGST + SGST split' },
                { id: 'pend', label: 'Pending Approval', value: '1', icon: 'makerChecker', tone: 'indigo', sublabel: 'HTTP 202 Maker/Checker' },
                { id: 'over', label: 'Overdue Bills', value: formatInr(76110), icon: 'warning', tone: 'danger', sublabel: 'Action required' },
              ]}
            />
          }
          filters={
            <>
              <QuickDatePresetsBar value={preset} onChange={setPreset} />
              <ActiveFilterChips
                chips={chips}
                onRemove={(id) => setChips((prev) => prev.filter((c) => c.id !== id))}
                onClearAll={() => setChips([])}
              />
            </>
          }
          table={
            <ErpDataTable
              data={SHOWCASE_ROWS}
              columns={columns}
              selectable
              onExportCsv={() => triggerCsvDownload('ui-kit-sales-sample.csv', ['Invoice', 'Date', 'Customer', 'Status', 'Total'], SHOWCASE_ROWS.map((r) => [r.invoiceNo, r.date, r.customer, r.status, r.total]))}
              footerTotals={{
                invoiceNo: 'Totals',
                gst: <span className="erp-mono erp-fg-warning">{formatInr(totalGst)}</span>,
                total: <span className="erp-mono erp-fg-success">{formatInr(totalGrand)}</span>,
              }}
            />
          }
        />
      ) : null}

      {templatePreview === 'entry' ? (
        <DocumentEntryTemplate
          title="Create Tax Invoice (Live Integer-Paise Engine)"
          subtitle="Press Enter to advance fields (useWorkflowFocus); calculations match Java BigDecimal HALF_UP"
          icon="sales"
          actions={
            <>
              <ErpButton roleVariant="save" icon="save" onClick={() => pushToast({ tone: 'success', title: 'Calculation Verified', body: formatInr(calc.grandTotal) })}>Save Invoice</ErpButton>
              <ErpButton roleVariant="secondary" icon="cancel" onClick={() => onSelectView('register')}>Back</ErpButton>
            </>
          }
          primaryColumn={
            <form data-workflow-form onKeyDown={handleWorkflowEnterKey} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.85rem' }}>
              <FormField label="Invoice Date" icon="calendar" required htmlFor="kit-date">
                <ErpDatePicker id="kit-date" value={entryDate} onChange={setEntryDate} />
              </FormField>
              <FormField label="Tax Mode" icon="tax" required htmlFor="kit-mode">
                <ErpSelect id="kit-mode" value={taxMode} onChange={(e) => setTaxMode(e.target.value)}>
                  <option value="GST">GST (Intra-State 50/50)</option>
                  <option value="IGST">IGST (Inter-State)</option>
                </ErpSelect>
              </FormField>
              <FormField label="Quantity" icon="item" required htmlFor="kit-qty">
                <ErpInput id="kit-qty" value={qty} onChange={(e) => setQty(e.target.value)} />
              </FormField>
              <FormField label="Unit Rate (₹)" icon="amount" required htmlFor="kit-rate">
                <ErpInput id="kit-rate" value={rate} onChange={(e) => setRate(e.target.value)} />
              </FormField>
              <FormField label="Discount %" icon="tag" htmlFor="kit-disc">
                <ErpInput id="kit-disc" value={disc} onChange={(e) => setDisc(e.target.value)} />
              </FormField>
              <FormField label="GST Rate %" icon="tax" htmlFor="kit-gst">
                <ErpInput id="kit-gst" value={gstPct} onChange={(e) => setGstPct(e.target.value)} />
              </FormField>
              <div style={{ gridColumn: '1 / -1' }}>
                <FormField label="Transport & Notes" icon="challan" hint="Enter creates a new line inside textarea (does not skip field)." htmlFor="kit-notes">
                  <ErpTextarea id="kit-notes" placeholder="Optional dispatch remarks..." />
                </FormField>
              </div>
            </form>
          }
          summaryColumn={
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.84rem' }}>
              <div style={{ fontWeight: 800, marginBottom: '0.25rem' }}>Summary (Integer-Paise HALF_UP)</div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Gross Items</span><strong className="erp-mono">{formatInr(calc.grossItems)}</strong></div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Discount</span><strong className="erp-mono erp-fg-danger">-{formatInr(calc.discountAmount)}</strong></div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Freight Charge (18%)</span><strong className="erp-mono">{formatInr(calc.chargeAmount)}</strong></div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Taxable Amount</span><strong className="erp-mono">{formatInr(calc.taxableAmount)}</strong></div>
              {calc.taxMode === 'GST' ? (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>CGST</span><strong className="erp-mono erp-fg-warning">{formatInr(calc.cgstAmount)}</strong></div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>SGST</span><strong className="erp-mono erp-fg-warning">{formatInr(calc.sgstAmount)}</strong></div>
                </>
              ) : (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>IGST</span><strong className="erp-mono erp-fg-warning">{formatInr(calc.igstAmount)}</strong></div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Round-Off</span><strong className="erp-mono">{formatInr(calc.roundOff)}</strong></div>
              <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: '0.5rem', borderTop: '2px solid var(--border-strong)', fontSize: '1.05rem' }}>
                <strong>Grand Total</strong>
                <strong className="erp-mono erp-fg-success">{formatInr(calc.grandTotal)}</strong>
              </div>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>{indianRupeesInWords(calc.grandTotal)}</div>
            </div>
          }
        />
      ) : null}

      {templatePreview === 'master' ? (
        <MasterCrudTemplate
          title="13 Semantic Button Roles & Status Badges"
          subtitle="Unified design tokens — zero raw color leaks permitted in src/features/"
          icon="settings"
          actions={<ErpButton roleVariant="create" icon="create">Add Master Record</ErpButton>}
          toolbar={
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              {BUTTON_ROLES.map((role) => (
                <ErpButton key={role} roleVariant={role} size="sm">
                  {role}
                </ErpButton>
              ))}
            </div>
          }
          content={
            <div className="erp-card" style={{ padding: '1rem', display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              {['PAID', 'APPROVED', 'ACTIVE', 'PENDING_APPROVAL', 'PARTIAL', 'DRAFT', 'REJECTED', 'OVERDUE', 'DISPATCHED', 'UAT', 'PROD'].map((st) => (
                <StatusBadge key={st} status={st} />
              ))}
            </div>
          }
        />
      ) : null}

      {templatePreview === 'split' ? (
        <WorkspaceSplitTemplate
          title="Workspace Split Template (Settings / Recon / Master Data)"
          subtitle="Left list + right editor pane with theme parity"
          icon="settings"
          listPane={
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
              {['Company Profile', 'Invoice & Numbering', 'Modules & Flags', 'Maker/Checker Policy', 'Email & WAHA', 'Security & MFA', 'Workspace', 'Shortcuts', 'Updates'].map((panel, i) => (
                <ErpButton key={panel} roleVariant={i === 3 ? 'primary' : 'ghost'} size="sm" style={{ justifyContent: 'flex-start' }}>
                  {panel}
                </ErpButton>
              ))}
            </div>
          }
          editorPane={
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <ErpIcon name="makerChecker" size={18} />
                <strong>Universal Maker/Checker Policy (v12.0.24)</strong>
              </div>
              <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                Controls all 52 <code>maker_checker.*</code> toggles, SLA hours, Old-vs-New JSON diffing, and HTTP 202 Data Loader batch staging.
              </p>
            </div>
          }
        />
      ) : null}

      {templatePreview === 'analytics' ? (
        <Analytics360Template
          title="Analytics 360 Template (Dashboard / Customer 360 / Financials)"
          subtitle="Responsive auto-fit executive KPI row + multi-card insight grid"
          icon="statement"
          kpis={
            <KpiCardRow
              items={[
                { id: 'sales', label: 'Receivables', value: formatInr(423000), icon: 'wallet', tone: 'primary' },
                { id: 'pay', label: 'Payables', value: formatInr(198400), icon: 'purchase', tone: 'orange' },
                { id: 'bank', label: 'Bank Balance', value: formatInr(1245600), icon: 'bank', tone: 'purple' },
                { id: 'net', label: 'Net Margin', value: '24.6%', icon: 'statement', tone: 'success' },
              ]}
            />
          }
          sections={
            <>
              <div className="erp-card" style={{ padding: '1rem' }}>
                <strong>Aging Summary (30 / 60 / 90+ Days)</strong>
                <p style={{ margin: '0.4rem 0 0', fontSize: '0.82rem', color: 'var(--text-muted)' }}>Wired to live `/api/aging` in Phase 4.</p>
              </div>
              <div className="erp-card" style={{ padding: '1rem' }}>
                <strong>Maker/Checker SLA Queue</strong>
                <p style={{ margin: '0.4rem 0 0', fontSize: '0.82rem', color: 'var(--text-muted)' }}>Wired to live `/api/maker-checker` in Phase 4.</p>
              </div>
            </>
          }
        />
      ) : null}

      {templatePreview === 'auth' ? (
        <AuthFullScreenTemplate
          brandPanel={
            <>
              <div>
                <StatusBadge status="JASVI ERP v12.0.24" tone="primary" />
                <h2 style={{ margin: '1rem 0 0.5rem', fontSize: '1.5rem' }}>Enterprise Web Admin Portal</h2>
                <p style={{ margin: 0, fontSize: '0.86rem', opacity: 0.8 }}>Full-viewport split auth template supporting Login+MFA, QR Enrollment, OTP Registration, Password Reset, and Setup Wizard.</p>
              </div>
              <span style={{ fontSize: '0.74rem', opacity: 0.7 }}>Zero dead white space • Light & Dark parity</span>
            </>
          }
          formPanel={
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.8rem', maxWidth: '360px', width: '100%', margin: '0 auto' }}>
              <FormField label="Username / Email / Phone" icon="customer" required htmlFor="kit-login-user">
                <ErpInput id="kit-login-user" placeholder="admin@jasviindustries.in" />
              </FormField>
              <FormField label="Password" icon="lock" required htmlFor="kit-login-pass">
                <ErpInput id="kit-login-pass" type="password" placeholder="••••••••" />
              </FormField>
              <ErpButton roleVariant="primary" size="lg" icon="key">Sign In & Verify MFA</ErpButton>
            </div>
          }
        />
      ) : null}

      {/* Centered 5-Tab Document Inspector */}
      <DocumentInspectionModal
        open={inspectorOpen}
        docNumber="INV/26-27/00143"
        partyName="Shreeji Automation Pvt Ltd • GSTIN 24AABCS1429B1ZB"
        status="PENDING_APPROVAL"
        badges={['GST 18%', 'MAKER/CHECKER']}
        overviewCards={[
          { label: 'Grand Total', value: formatInr(99120), tone: 'success', icon: 'amount' },
          { label: 'Taxable Value', value: formatInr(84000), tone: 'primary', icon: 'sales' },
          { label: 'GST Amount', value: formatInr(15120), tone: 'warning', icon: 'tax' },
          { label: 'Balance Due', value: formatInr(99120), tone: 'danger', icon: 'wallet' },
        ]}
        tabs={[
          { id: 'items', label: 'Consignment Items', icon: 'item', badge: 2, content: <p style={{ fontSize: '0.84rem' }}>Line-level item table renders here (HSN, Qty, Godown, Batch/Serial, Rate, GST).</p> },
          { id: 'payments', label: 'Payments & Allocations', icon: 'payment', badge: 0, content: <p style={{ fontSize: '0.84rem' }}>Bill-by-bill payment allocations & PRF links render here.</p> },
          { id: 'links', label: 'Linked Records', icon: 'link', badge: 3, content: <p style={{ fontSize: '0.84rem' }}>Quotation ↔ Sales Order ↔ Delivery Challan ↔ Bank Recon links render here.</p> },
          { id: 'attachments', label: 'Attachments', icon: 'attachment', badge: 1, content: <p style={{ fontSize: '0.84rem' }}>Order attachments and payment proofs (25 MB raw binary upload guard).</p> },
          { id: 'transport', label: 'Transport & Notes', icon: 'challan', content: <p style={{ fontSize: '0.84rem' }}>Vehicle no, E-Way Bill IRN, transporter GSTIN, and dispatch remarks.</p> },
        ]}
        dockActions={[
          { id: 'approve', label: 'Approve', icon: 'approve', roleVariant: 'approve', onClick: () => pushToast({ tone: 'success', title: 'Approved' }) },
          { id: 'reject', label: 'Reject', icon: 'reject', roleVariant: 'reject', onClick: () => pushToast({ tone: 'danger', title: 'Rejected' }) },
          { id: 'edit', label: 'Edit', icon: 'edit', roleVariant: 'edit', onClick: () => pushToast({ tone: 'info', title: 'Edit opened' }) },
          { id: 'pay', label: 'Payment', icon: 'payment', roleVariant: 'save', onClick: () => pushToast({ tone: 'success', title: 'Record payment' }) },
          { id: 'pdf', label: 'PDF', icon: 'pdf', roleVariant: 'export', onClick: () => pushToast({ tone: 'danger', title: 'PDF preview' }) },
          { id: 'excel', label: 'Excel', icon: 'excel', roleVariant: 'export', onClick: () => pushToast({ tone: 'success', title: 'Excel export' }) },
          { id: 'email', label: 'Email', icon: 'email', roleVariant: 'comms', onClick: () => { setInspectorOpen(false); setLiveStage(2); setLiveOpOpen(true); } },
          { id: 'wa', label: 'WhatsApp', icon: 'whatsapp', roleVariant: 'comms', onClick: () => { setInspectorOpen(false); setLiveStage(1); setLiveOpOpen(true); } },
          { id: 'barcode', label: 'Barcode', icon: 'barcode', roleVariant: 'secondary', onClick: () => pushToast({ tone: 'indigo', title: 'Barcode preview' }) },
          { id: 'return', label: 'Return', icon: 'return', roleVariant: 'warning', onClick: () => pushToast({ tone: 'warning', title: 'Sales return' }) },
          { id: 'audit', label: 'Audit', icon: 'audit', roleVariant: 'view', onClick: () => setAuditOpen(true) },
          { id: 'close', label: 'Close', icon: 'cancel', roleVariant: 'ghost', onClick: () => setInspectorOpen(false) },
        ]}
        onCopyNumber={() => pushToast({ tone: 'info', title: 'Copied INV/26-27/00143' })}
        onClose={() => setInspectorOpen(false)}
      />

      {/* 3-Stage Live Operation Modal */}
      <LiveOperationModal
        open={liveOpOpen}
        title="Live Transmission Preview"
        stage={liveStage}
        statusMessage={
          liveStage === 1
            ? 'Preparing recipients, templates, and official immutable PDF attachment...'
            : liveStage === 2
              ? 'Transmitting through server-side channel (outside DB transaction)...'
              : 'All dispatches completed cleanly and recorded in audit trail.'
        }
        progressPercent={liveStage === 1 ? 25 : liveStage === 2 ? 68 : 100}
        onClose={() => setLiveOpOpen(false)}
      >
        <div style={{ display: 'flex', gap: '0.45rem' }}>
          <ErpButton roleVariant="secondary" size="sm" onClick={() => setLiveStage(1)}>Stage 1</ErpButton>
          <ErpButton roleVariant="primary" size="sm" onClick={() => setLiveStage(2)}>Stage 2</ErpButton>
          <ErpButton roleVariant="save" size="sm" onClick={() => setLiveStage(3)}>Stage 3</ErpButton>
        </div>
      </LiveOperationModal>

      {/* Audit Timeline Drawer */}
      <AuditTimelineDrawer
        open={auditOpen}
        title="Old-vs-New Audit Trail (Sandbox)"
        entries={[
          {
            id: 'a1',
            timestamp: formatBusinessDate('2026-12-26'),
            actor: 'sales.maker',
            action: 'PENDING_APPROVAL',
            correlationId: 'mc-8412',
            changes: [
              { field: 'discountPct', before: '2.0%', after: '5.0%' },
              { field: 'grandTotal', before: '₹1,02,240.00', after: '₹99,120.00' },
            ],
          },
        ]}
        onClose={() => setAuditOpen(false)}
      />

      {/* Shortcuts Help Modal */}
      <ModalFrame open={shortcutOpen} title="Keyboard Shortcuts" icon="key" onClose={() => setShortcutOpen(false)}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
          {SHORTCUT_CATALOG.map((s) => (
            <div key={s.combo} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.4rem 0', borderBottom: '1px solid var(--border-subtle)', fontSize: '0.83rem' }}>
              <span>{s.description}</span>
              <span className="erp-badge erp-tone-indigo erp-mono">{s.combo}</span>
            </div>
          ))}
        </div>
      </ModalFrame>
    </div>
  );
}
