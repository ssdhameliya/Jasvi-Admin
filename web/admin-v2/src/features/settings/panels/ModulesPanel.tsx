import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ErpButton,
  ErpIcon,
  ErpInput,
  ErpSelect,
  ErpToggleSwitch,
  FormField,
} from '../../../components/erp/ErpControls';
import { useToast } from '../../../components/erp/ToastProvider';
import { apiRequest } from '../../../core/api/httpClient';
import { getVal, isBool, type SettingsPanelProps } from './types';

interface EinvoiceConfigDto {
  pdfQrEnabled: boolean;
  liveApiEnabled: boolean;
  autoGenerateOnPost: boolean;
  gspProvider: string;
  environment: string;
  customBaseUrl: string;
  gspClientId: string;
  hasGspClientSecret?: boolean;
  irpUsername: string;
  hasIrpPassword?: boolean;
  ewayAutomationEnabled: boolean;
  gstr2bEnhancedImport: boolean;
  monthlyPackEnabled: boolean;
  monthlyPackDayOfMonth: number;
  monthlyPackEmails: string;
}

const BRIEFING_CADENCES = [
  { id: 'DAILY', label: 'Daily (8:00 PM)' },
  { id: 'WEEKLY', label: 'Weekly (Sundays)' },
  { id: 'MONTHLY', label: 'Monthly (Month-End)' },
  { id: 'QUARTERLY', label: 'Quarterly (Quarter-End)' },
  { id: 'HALF_YEARLY', label: 'Half-Yearly (H1/H2)' },
  { id: 'YEARLY', label: 'Yearly (Annual)' },
] as const;

const GSP_PROVIDERS = ['SANDBOX_INDIA', 'MASTERGST', 'CLEARTAX', 'IRIS', 'CUSTOM_GATEWAY'];
const PERIOD_MODES = [
  { value: 'INDIAN_FY', label: 'Standard Indian Financial Year (01 April – 31 March)' },
  { value: 'CUSTOM_12M', label: 'Custom 12-Month Period (Start Date + 12 Months)' },
];
const CUSTOM_CYCLE_STARTS = [
  { value: '01-01', label: '01 January (Calendar Year)' },
  { value: '02-01', label: '01 February' },
  { value: '03-01', label: '01 March' },
  { value: '04-01', label: '01 April (Standard Indian FY)' },
  { value: '05-01', label: '01 May' },
  { value: '06-01', label: '01 June' },
  { value: '07-01', label: '01 July' },
  { value: '08-01', label: '01 August' },
  { value: '09-01', label: '01 September' },
  { value: '10-01', label: '01 October' },
  { value: '11-01', label: '01 November (Diwali / Samvat)' },
  { value: '12-01', label: '01 December' },
];
const COOLDOWN_OPTIONS = ['24', '48', '72'];

export function ModulesPanel({ values, draft, setField, saveImmediate }: SettingsPanelProps) {
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const [einvoice, setEinvoice] = useState<EinvoiceConfigDto>({
    pdfQrEnabled: false,
    liveApiEnabled: false,
    autoGenerateOnPost: false,
    gspProvider: 'SANDBOX_INDIA',
    environment: 'SANDBOX',
    customBaseUrl: '',
    gspClientId: '',
    irpUsername: '',
    ewayAutomationEnabled: false,
    gstr2bEnhancedImport: false,
    monthlyPackEnabled: false,
    monthlyPackDayOfMonth: 10,
    monthlyPackEmails: '',
  });
  const [gspSecret, setGspSecret] = useState('');
  const [irpPassword, setIrpPassword] = useState('');

  const einvoiceQuery = useQuery({
    queryKey: ['gst', 'einvoice', 'config'],
    queryFn: async ({ signal }) => (await apiRequest<EinvoiceConfigDto>('/api/gst/einvoice/config', { signal })).data,
  });

  useEffect(() => {
    if (einvoiceQuery.data) {
      setEinvoice(einvoiceQuery.data);
    }
  }, [einvoiceQuery.data]);

  const saveEinvoiceMut = useMutation({
    mutationFn: async () =>
      apiRequest<EinvoiceConfigDto>('/api/gst/einvoice/config', {
        method: 'PUT',
        body: {
          pdfQrEnabled: einvoice.pdfQrEnabled,
          liveApiEnabled: einvoice.liveApiEnabled,
          autoGenerateOnPost: einvoice.autoGenerateOnPost,
          gspProvider: einvoice.gspProvider,
          environment: einvoice.environment,
          customBaseUrl: einvoice.customBaseUrl,
          gspClientId: einvoice.gspClientId,
          gspClientSecret: gspSecret,
          irpUsername: einvoice.irpUsername,
          irpPassword,
          ewayAutomationEnabled: einvoice.ewayAutomationEnabled,
          gstr2bEnhancedImport: einvoice.gstr2bEnhancedImport,
          monthlyPackEnabled: einvoice.monthlyPackEnabled,
          monthlyPackDayOfMonth: einvoice.monthlyPackDayOfMonth,
          monthlyPackEmails: einvoice.monthlyPackEmails,
        },
      }),
    onSuccess: (res) => {
      if (res.data) setEinvoice(res.data);
      setGspSecret('');
      setIrpPassword('');
      void qc.invalidateQueries({ queryKey: ['gst', 'einvoice', 'config'] });
      void qc.invalidateQueries({ queryKey: ['support', 'settings'] });
      pushToast({ tone: 'success', title: 'e-Invoice & GST Portal Config Saved' });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const testGspMut = useMutation({
    mutationFn: async () => {
      await saveEinvoiceMut.mutateAsync();
      return apiRequest<{ success?: boolean; message?: string }>('/api/gst/einvoice/config/test', { method: 'POST' });
    },
    onSuccess: (res) =>
      pushToast({
        tone: res.data?.success ? 'success' : 'warning',
        title: res.data?.success ? 'GSP Connection OK' : 'GSP Test Result',
        body: res.data?.message ?? 'Check server logs for details.',
      }),
    onError: (err) => pushToast({ tone: 'danger', title: 'GSP Test Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const runPackMut = useMutation({
    mutationFn: async () => {
      await saveEinvoiceMut.mutateAsync();
      return apiRequest<{ summaryMessage?: string; archiveDirectory?: string; filesGenerated?: number; emailsDispatched?: number; message?: string }>('/api/gst/monthly-pack/run', { method: 'POST' });
    },
    onSuccess: (res) =>
      pushToast({
        tone: 'success',
        title: 'Monthly GST Pack Triggered',
        body: res.data?.summaryMessage ?? res.data?.message ?? res.data?.archiveDirectory ?? 'Dispatched',
      }),
    onError: (err) => pushToast({ tone: 'danger', title: 'Monthly Pack Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const testBriefingMut = useMutation({
    mutationFn: async () => {
      const order = ['DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'YEARLY'];
      const picked = order.find((c) => activeCadences.has(c)) ?? 'DAILY';
      return apiRequest<{ success?: boolean; message?: string }>(`/api/support/executive-briefing/trigger?test=true&cadence=${picked}`, {
        method: 'POST',
      });
    },
    onSuccess: (res) =>
      pushToast({
        tone: res.data?.success ? 'success' : 'warning',
        title: res.data?.success ? 'Test Briefing Sent' : 'Briefing Notice',
        body: res.data?.message ?? 'Check Communication Center',
      }),
    onError: (err) => pushToast({ tone: 'danger', title: 'Briefing Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const flagOn = (key: string, def = false) => isBool(getVal(values, draft, key, def ? 'true' : 'false'), def);
  const toggleFlag = (key: string, next: boolean) => saveImmediate(key, String(next));

  const cadencesRaw = getVal(values, draft, 'module.briefing.cadences', 'DAILY');
  const activeCadences = new Set(
    cadencesRaw
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean)
  );
  const toggleCadence = (id: string, checked: boolean) => {
    const next = new Set(activeCadences);
    if (checked) next.add(id);
    else next.delete(id);
    setField('module.briefing.cadences', Array.from(next).join(','));
  };

  return (
    <div className="space-y-4">
      <div className="erp-settings-section space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 font-bold text-sm">
              <ErpIcon name="ledger" size={16} tone="primary" />
              <span>1. General Ledger &amp; Double-Entry Accounting</span>
            </div>
            <p className="erp-field-hint m-0">Master Chart of Accounts, journal vouchers, real-time Trial Balance, and Profit &amp; Loss.</p>
          </div>
          <ErpToggleSwitch checked={flagOn('module.gl.enabled', true)} onChange={(v) => toggleFlag('module.gl.enabled', v)} label="Enable GL Module" tone="primary" />
        </div>
        <div className="flex flex-wrap gap-6">
          <ErpToggleSwitch checked={flagOn('module.gl.autoPost', true)} onChange={(v) => toggleFlag('module.gl.autoPost', v)} label="Auto-post Journal Vouchers from Sales & Purchases" tone="success" />
          <ErpToggleSwitch checked={flagOn('module.gl.trialBalance', true)} onChange={(v) => toggleFlag('module.gl.trialBalance', v)} label="Maintain Live Trial Balance" tone="info" />
        </div>
      </div>

      <div className="erp-settings-section space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 font-bold text-sm">
              <ErpIcon name="tax" size={16} tone="warning" />
              <span>2. GST Statutory Compliance &amp; GSTR-2B Auto-Reconciliation</span>
            </div>
            <p className="erp-field-hint m-0">Automated Place of Supply tax split, GSTR-1 JSON exports, GSTR-2B ITC fuzzy matching, and TDS/TCS.</p>
          </div>
          <ErpToggleSwitch checked={flagOn('module.gst.enabled', true)} onChange={(v) => toggleFlag('module.gst.enabled', v)} label="Enable GST Engine" tone="warning" />
        </div>
        <div className="flex flex-wrap gap-6">
          <ErpToggleSwitch checked={flagOn('module.gst.auto2bMatch', true)} onChange={(v) => toggleFlag('module.gst.auto2bMatch', v)} label="Auto-Reconcile GSTR-2B Purchases" tone="success" />
          <ErpToggleSwitch checked={flagOn('module.gst.posGating', true)} onChange={(v) => toggleFlag('module.gst.posGating', v)} label="Strict Place of Supply Gating" tone="info" />
          <ErpToggleSwitch checked={flagOn('module.tds.enabled', true)} onChange={(v) => toggleFlag('module.tds.enabled', v)} label="TDS / TCS Withholding (Sec 194Q & 206C)" tone="purple" />
        </div>
      </div>

      <div className="erp-settings-section space-y-3">
        <div className="flex items-center gap-2 font-bold text-sm">
          <ErpIcon name="activity" size={16} tone="teal" />
          <span>3. Smart Operational Automations Suite</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <ErpToggleSwitch checked={flagOn('module.automation.threeWayMatch', true)} onChange={(v) => toggleFlag('module.automation.threeWayMatch', v)} label="Smart 3-Way Purchase Matching (PO vs GRN vs Bill)" tone="teal" />
          <ErpToggleSwitch checked={flagOn('module.automation.stockAutoReorder', true)} onChange={(v) => toggleFlag('module.automation.stockAutoReorder', v)} label="Dynamic Safety Stock & Auto-Reorder Alerts" tone="info" />
          <ErpToggleSwitch checked={flagOn('module.automation.autoDraftDebitNote', true)} onChange={(v) => toggleFlag('module.automation.autoDraftDebitNote', v)} label="Auto-generate draft debit notes for short shipments" tone="warning" />
          <ErpToggleSwitch checked={flagOn('module.automation.creditHardStop', false)} onChange={(v) => toggleFlag('module.automation.creditHardStop', v)} label="Customer Overdue Credit Hard Stop (Block Invoicing)" tone="danger" />
        </div>
      </div>

      <div className="erp-settings-section space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 font-bold text-sm">
              <ErpIcon name="statement" size={16} tone="teal" />
              <span>4. Executive Multi-Cadence Performance Briefing</span>
            </div>
            <p className="erp-field-hint m-0">Automated financial summaries of sales, purchases, collections, liquid balances, and overdues at 8:00 PM IST.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ErpButton roleVariant="export" size="sm" icon="send" disabled={testBriefingMut.isPending} onClick={() => testBriefingMut.mutate()}>
              Send Test Briefing Now
            </ErpButton>
            <ErpToggleSwitch checked={flagOn('module.briefing.daily', false)} onChange={(v) => toggleFlag('module.briefing.daily', v)} label="Enable Briefing Suite" tone="success" />
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="erp-settings-subcard space-y-2">
            <ErpToggleSwitch checked={flagOn('module.briefing.whatsapp', true)} onChange={(v) => toggleFlag('module.briefing.whatsapp', v)} label="WhatsApp Channel (WAHA)" tone="success" />
            <FormField label="Executive Mobile Numbers" icon="phone" htmlFor="br-phones">
              <ErpInput id="br-phones" value={getVal(values, draft, 'module.briefing.phone')} placeholder="+91 9009839193, +91 9876543210" onChange={(e) => setField('module.briefing.phone', e.target.value)} />
            </FormField>
          </div>
          <div className="erp-settings-subcard space-y-2">
            <ErpToggleSwitch checked={flagOn('module.briefing.email', true)} onChange={(v) => toggleFlag('module.briefing.email', v)} label="Email Channel (SMTP)" tone="purple" />
            <FormField label="Executive Email Addresses" icon="email" htmlFor="br-emails">
              <ErpInput id="br-emails" value={getVal(values, draft, 'module.briefing.emails')} placeholder="director@company.in, accounts@company.in" onChange={(e) => setField('module.briefing.emails', e.target.value)} />
            </FormField>
          </div>
        </div>
        <div className="erp-settings-subcard space-y-2">
          <div className="text-xs font-semibold">Automated Schedule Cadences (8:00 PM IST):</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {BRIEFING_CADENCES.map((c) => (
              <ErpToggleSwitch key={c.id} checked={activeCadences.has(c.id)} onChange={(v) => toggleCadence(c.id, v)} label={c.label} tone="info" />
            ))}
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <FormField label="Annual Reporting Cycle" icon="calendar" htmlFor="br-mode">
            <ErpSelect id="br-mode" value={getVal(values, draft, 'module.briefing.period.mode', 'INDIAN_FY')} onChange={(e) => setField('module.briefing.period.mode', e.target.value)}>
              {PERIOD_MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
            </ErpSelect>
          </FormField>
          {getVal(values, draft, 'module.briefing.period.mode', 'INDIAN_FY') === 'CUSTOM_12M' ? (
            <FormField label="Custom Cycle Start Month & Day" icon="calendar" htmlFor="br-custom">
              <ErpSelect id="br-custom" value={getVal(values, draft, 'module.briefing.period.custom_start', '11-01')} onChange={(e) => setField('module.briefing.period.custom_start', e.target.value)}>
                {CUSTOM_CYCLE_STARTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </ErpSelect>
            </FormField>
          ) : null}
          <FormField label="Web Portal URL (Optional)" icon="link" htmlFor="br-portal">
            <ErpInput id="br-portal" value={getVal(values, draft, 'company.publicPortalUrl')} placeholder="https://erp.jasviindustries.in" onChange={(e) => setField('company.publicPortalUrl', e.target.value)} />
          </FormField>
        </div>
        <div className="settings-impact-box">
          <div className="settings-impact-row"><span className="settings-impact-tag-on">SCHEDULE</span><span>Runs automatically at 8:00 PM IST on designated days (Daily, Sundays, Month-End, Quarter-End, Half-Year End, and Fiscal Year-End).</span></div>
          <div className="settings-impact-row"><span className="settings-impact-tag-scope">AUDIT TRACE</span><span>All dispatched briefings log directly to Communication Center with delivery status (SENT / FAILED).</span></div>
        </div>
      </div>

      <div className="erp-settings-section flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2 font-bold text-sm">
            <ErpIcon name="warehouse" size={16} tone="orange" />
            <span>5. Multi-Warehouse, Batch/Expiry (FEFO) &amp; Serial Registry</span>
          </div>
          <p className="erp-field-hint m-0">Track stock across storage depots, First-Expired First-Out dispatches, and equipment serial warranties.</p>
        </div>
        <ErpToggleSwitch checked={flagOn('module.inventory.batchSerialTracking', true)} onChange={(v) => toggleFlag('module.inventory.batchSerialTracking', v)} label="Enable Batch/Serial Tracking" tone="teal" />
      </div>

      <div className="erp-settings-section space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 font-bold text-sm">
              <ErpIcon name="wallet" size={16} tone="warning" />
              <span>6. Smart Overdue Collections &amp; Statement Dispatch</span>
            </div>
            <p className="erp-field-hint m-0">Send WhatsApp &amp; Email payment reminders with Branded Party Aging Statement PDFs from Aging Analysis.</p>
          </div>
          <ErpToggleSwitch checked={flagOn('module.collections.enabled', true)} onChange={(v) => toggleFlag('module.collections.enabled', v)} label="Enable Collections Dispatch" tone="success" />
        </div>
        <div className="flex flex-wrap items-end gap-5">
          <ErpToggleSwitch checked={flagOn('module.collections.whatsapp', true)} disabled={!flagOn('module.collections.enabled', true)} onChange={(v) => toggleFlag('module.collections.whatsapp', v)} label="WhatsApp Dispatch (WAHA)" tone="success" />
          <ErpToggleSwitch checked={flagOn('module.collections.email', true)} disabled={!flagOn('module.collections.enabled', true)} onChange={(v) => toggleFlag('module.collections.email', v)} label="Email Dispatch (SMTP)" tone="purple" />
          <ErpToggleSwitch checked={flagOn('module.collections.attachStatementPdf', true)} disabled={!flagOn('module.collections.enabled', true)} onChange={(v) => toggleFlag('module.collections.attachStatementPdf', v)} label="Auto-Attach Statement PDF" tone="info" />
          <div className="w-36">
            <FormField label="Cooldown Guard (hrs)" icon="clock" htmlFor="col-cd">
              <ErpSelect id="col-cd" disabled={!flagOn('module.collections.enabled', true)} value={getVal(values, draft, 'module.collections.cooldownHours', '48')} onChange={(e) => setField('module.collections.cooldownHours', e.target.value)}>
                {COOLDOWN_OPTIONS.map((h) => <option key={h} value={h}>{h} Hours</option>)}
              </ErpSelect>
            </FormField>
          </div>
        </div>
        <div className="settings-impact-box">
          <div className="settings-impact-row"><span className="settings-impact-tag-on">WHEN ON</span><span>Aging Analysis enables 1-click &amp; bulk WhatsApp/Email dispatch with auto-generated Party Statement PDF, severity templates, and cooldown spam guard.</span></div>
          <div className="settings-impact-row"><span className="settings-impact-tag-off">WHEN OFF</span><span>External collection dispatch is bypassed immediately; reminders fall back strictly to internal Reminder Center notes.</span></div>
          <div className="settings-impact-row"><span className="settings-impact-tag-scope">IMPACTED</span><span>AR / AP Aging Analysis • Customer 360 • Communication Center • Reminder Center</span></div>
        </div>
      </div>

      <div className="erp-settings-section space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 font-bold text-sm">
              <ErpIcon name="reconcile" size={16} tone="teal" />
              <span>7. Bank Statement Smart Narration Auto-Rules Engine</span>
            </div>
            <p className="erp-field-hint m-0">Learn recurring narrations to auto-suggest or auto-route future statement imports.</p>
          </div>
          <ErpToggleSwitch checked={flagOn('module.bankRules.enabled', true)} onChange={(v) => toggleFlag('module.bankRules.enabled', v)} label="Enable Smart Bank Rules" tone="teal" />
        </div>
        <div className="flex flex-wrap gap-6">
          <ErpToggleSwitch checked={flagOn('module.bankRules.suggestOnImport', true)} disabled={!flagOn('module.bankRules.enabled', true)} onChange={(v) => toggleFlag('module.bankRules.suggestOnImport', v)} label="Auto-Suggest Matches on Import" tone="info" />
          <ErpToggleSwitch checked={flagOn('module.bankRules.autoApplyOnImport', false)} disabled={!flagOn('module.bankRules.enabled', true)} onChange={(v) => toggleFlag('module.bankRules.autoApplyOnImport', v)} label="Allow Auto-Apply Rules on Import" tone="warning" />
          <ErpToggleSwitch checked={flagOn('module.bankRules.promptSaveOnAction', true)} disabled={!flagOn('module.bankRules.enabled', true)} onChange={(v) => toggleFlag('module.bankRules.promptSaveOnAction', v)} label="Show Remember Rule in Action Dialogs" tone="primary" />
        </div>
        <div className="settings-impact-box">
          <div className="settings-impact-row"><span className="settings-impact-tag-on">WHEN ON</span><span>Bank Statement shows Reconciliation Rules manager, Run Rules action, and &ldquo;Remember Rule&rdquo; inside action modals.</span></div>
          <div className="settings-impact-row"><span className="settings-impact-tag-off">WHEN OFF</span><span>Hides Rules UI in Bank Statement and skips rule evaluation during CSV/PDF import; existing rules stay safely preserved.</span></div>
          <div className="settings-impact-row"><span className="settings-impact-tag-scope">IMPACTED</span><span>Bank Statement • Move to Expense / Bank Entry / Ignore Dialogs • Server Import Pipeline</span></div>
        </div>
      </div>

      <div className="erp-settings-section space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 font-bold text-sm">
              <ErpIcon name="qr" size={16} tone="indigo" />
              <span>8. e-Invoice, E-Way Bill &amp; GST Portal Automation</span>
            </div>
            <p className="erp-field-hint m-0">Wired live to GET/PUT /api/gst/einvoice/config, GSP test, and monthly compliance pack scheduler.</p>
          </div>
          <ErpButton roleVariant="save" size="sm" icon="save" disabled={saveEinvoiceMut.isPending} onClick={() => saveEinvoiceMut.mutate()}>
            Save e-Invoice Config
          </ErpButton>
        </div>
        <div className="flex flex-wrap gap-5">
          <ErpToggleSwitch checked={einvoice.pdfQrEnabled} onChange={(v) => setEinvoice((p) => ({ ...p, pdfQrEnabled: v }))} label="Print IRN & QR on Sales PDF" tone="primary" />
          <ErpToggleSwitch checked={einvoice.liveApiEnabled} onChange={(v) => setEinvoice((p) => ({ ...p, liveApiEnabled: v }))} label="Enable Live GSP/IRP API" tone="success" />
          <ErpToggleSwitch checked={einvoice.autoGenerateOnPost} disabled={!einvoice.liveApiEnabled} onChange={(v) => setEinvoice((p) => ({ ...p, autoGenerateOnPost: v }))} label="Auto-Generate Live IRN on Invoice Post" tone="warning" />
          <ErpToggleSwitch checked={einvoice.ewayAutomationEnabled} onChange={(v) => setEinvoice((p) => ({ ...p, ewayAutomationEnabled: v }))} label="Enable E-Way Bill Automation" tone="teal" />
          <ErpToggleSwitch checked={einvoice.gstr2bEnhancedImport} onChange={(v) => setEinvoice((p) => ({ ...p, gstr2bEnhancedImport: v }))} label="Allow GSTR-2B Excel (.xlsx) Import" tone="info" />
          <ErpToggleSwitch checked={einvoice.monthlyPackEnabled} onChange={(v) => setEinvoice((p) => ({ ...p, monthlyPackEnabled: v }))} label="Schedule Monthly GST & TDS Pack" tone="purple" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <FormField label="GSP API Provider" icon="settings" htmlFor="gsp-prov">
            <ErpSelect id="gsp-prov" value={einvoice.gspProvider || 'SANDBOX_INDIA'} onChange={(e) => setEinvoice((p) => ({ ...p, gspProvider: e.target.value }))}>
              {GSP_PROVIDERS.map((g) => <option key={g} value={g}>{g}</option>)}
            </ErpSelect>
          </FormField>
          <FormField label="API Environment" icon="activity" htmlFor="gsp-env">
            <ErpSelect id="gsp-env" value={einvoice.environment || 'SANDBOX'} onChange={(e) => setEinvoice((p) => ({ ...p, environment: e.target.value }))}>
              <option value="SANDBOX">SANDBOX</option>
              <option value="PRODUCTION">PRODUCTION</option>
            </ErpSelect>
          </FormField>
          <FormField label="Custom Gateway URL" icon="link" htmlFor="gsp-url">
            <ErpInput id="gsp-url" value={einvoice.customBaseUrl ?? ''} placeholder="https://..." onChange={(e) => setEinvoice((p) => ({ ...p, customBaseUrl: e.target.value }))} />
          </FormField>
          <FormField label="GSP Client ID" icon="key" htmlFor="gsp-cid">
            <ErpInput id="gsp-cid" value={einvoice.gspClientId ?? ''} onChange={(e) => setEinvoice((p) => ({ ...p, gspClientId: e.target.value }))} />
          </FormField>
          <FormField label={einvoice.hasGspClientSecret ? 'GSP Client Secret (Configured)' : 'GSP Client Secret'} icon="lock" htmlFor="gsp-sec">
            <ErpInput id="gsp-sec" type="password" value={gspSecret} placeholder="Leave blank to keep existing" onChange={(e) => setGspSecret(e.target.value)} />
          </FormField>
          <FormField label="IRP Username" icon="customer" htmlFor="irp-user">
            <ErpInput id="irp-user" value={einvoice.irpUsername ?? ''} onChange={(e) => setEinvoice((p) => ({ ...p, irpUsername: e.target.value }))} />
          </FormField>
          <FormField label={einvoice.hasIrpPassword ? 'IRP Password (Configured)' : 'IRP Password'} icon="lock" htmlFor="irp-pass">
            <ErpInput id="irp-pass" type="password" value={irpPassword} placeholder="Leave blank to keep existing" onChange={(e) => setIrpPassword(e.target.value)} />
          </FormField>
          <div className="md:col-span-2">
            <FormField label="GSTIN Live Lookup API URL (Key stays server-only)" icon="link" htmlFor="gst-lookup">
              <ErpInput id="gst-lookup" value={getVal(values, draft, 'gst.lookup.api.url')} placeholder="https://api.example.com/gstin/{gstin}" onChange={(e) => setField('gst.lookup.api.url', e.target.value)} />
            </FormField>
          </div>
          <FormField label="Monthly Pack Day (1–28)" icon="calendar" htmlFor="mp-day">
            <ErpInput id="mp-day" disabled={!einvoice.monthlyPackEnabled} type="number" min={1} max={28} value={String(einvoice.monthlyPackDayOfMonth ?? 10)} onChange={(e) => setEinvoice((p) => ({ ...p, monthlyPackDayOfMonth: Math.max(1, Math.min(28, Number(e.target.value) || 10)) }))} />
          </FormField>
          <FormField label="Monthly Pack Recipients (Emails)" icon="email" htmlFor="mp-emails">
            <ErpInput id="mp-emails" disabled={!einvoice.monthlyPackEnabled} value={einvoice.monthlyPackEmails ?? ''} placeholder="ca@company.com, accounts@company.com" onChange={(e) => setEinvoice((p) => ({ ...p, monthlyPackEmails: e.target.value }))} />
          </FormField>
          <div className="flex flex-wrap items-end gap-2">
            <ErpButton roleVariant="secondary" size="sm" icon="activity" disabled={!einvoice.liveApiEnabled || testGspMut.isPending} onClick={() => testGspMut.mutate()}>Test GSP Connection</ErpButton>
            <ErpButton roleVariant="primary" size="sm" icon="send" disabled={runPackMut.isPending} onClick={() => runPackMut.mutate()}>Run Monthly Pack Now</ErpButton>
          </div>
        </div>
        <div className="settings-impact-box">
          <div className="settings-impact-row"><span className="settings-impact-tag-on">WHEN ON</span><span>Print IRN &amp; QR renders NIC IRN, Ack No., and QR code on Sales Tax Invoice PDFs. Live GSP API activates direct 1-click IRN/QR and E-Way Bill generation.</span></div>
          <div className="settings-impact-row"><span className="settings-impact-tag-off">WHEN OFF</span><span>Zero API fees and zero PDF changes: e-Invoice runs 100% free via Bulk NIC JSON export and portal JSON/Excel import.</span></div>
          <div className="settings-impact-row"><span className="settings-impact-tag-scope">IMPACTED</span><span>Sales Tax Invoice PDF • GST Compliance • E-Way Bill Center • Monthly Pack Scheduler</span></div>
        </div>
      </div>

      <div className="erp-settings-section space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 font-bold text-sm">
              <ErpIcon name="warehouse" size={16} tone="orange" />
              <span>9. Multi-Godown Line Allocation &amp; Sale Transfer Assistant</span>
            </div>
            <p className="erp-field-hint m-0">Split purchases/sales across godowns line-by-line and prompt quick transfer on godown shortfall.</p>
          </div>
          <ErpToggleSwitch checked={flagOn('inventory.line_godown.enabled', false)} onChange={(v) => toggleFlag('inventory.line_godown.enabled', v)} label="Enable Item-Wise Godown on Purchase & Sale" tone="orange" />
        </div>
        <ErpToggleSwitch checked={flagOn('inventory.sale.godown_transfer_prompt', true)} onChange={(v) => toggleFlag('inventory.sale.godown_transfer_prompt', v)} label="Prompt Quick Transfer / 1-Click Switch on Sale Godown Shortfall" tone="info" />
        <div className="settings-impact-box">
          <div className="settings-impact-row"><span className="settings-impact-tag-on">WHEN ON</span><span>Purchase Bill and Sale Invoice show a per-line Godown selector &amp; column so one bill can split quantities across godowns while keeping Sum(Godowns) = Total Stock.</span></div>
          <div className="settings-impact-row"><span className="settings-impact-tag-off">WHEN OFF</span><span>Standard single-godown mode: entire document posts against the header Godown (minimal UI columns).</span></div>
          <div className="settings-impact-row"><span className="settings-impact-tag-scope">IMPACTED</span><span>New / Edit Purchase Bill • New / Edit Sale Invoice • Inter-Godown Stock Balances • Returns</span></div>
        </div>
      </div>
    </div>
  );
}
