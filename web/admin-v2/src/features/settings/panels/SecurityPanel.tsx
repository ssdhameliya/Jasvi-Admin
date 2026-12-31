import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ErpButton,
  ErpIcon,
  ErpInput,
  ErpProgressBar,
  ErpSelect,
  ErpToggleSwitch,
  FormField,
  StatusBadge,
} from '../../../components/erp/ErpControls';
import { ModalFrame } from '../../../components/erp/dialogs/ErpModals';
import { useToast } from '../../../components/erp/ToastProvider';
import { apiRequest } from '../../../core/api/httpClient';
import { useAuth } from '../../../core/auth/permissions';
import { useReferenceFormats } from '../../../core/lookups/useLookups';
import { useWorkspaceTabs } from '../../../core/navigation/workspaceTabs';
import { MakerCheckerPanel } from './MakerCheckerPanel';
import { formatBytes, getVal, isBool, type SettingsPanelProps } from './types';

/** Exact 13 date/year schemes from Jasvi-Desktop SettingsController.java:1446-1463 */
const REF_SCHEMES = [
  'DD-MM-YYYY',
  'DD-YYYY-MM',
  'MM-DD-YYYY',
  'MM-YYYY-DD',
  'YYYY-DD-MM',
  'YYYY-MM-DD',
  'YY-YYYY',
  'YYYY-YY',
  'DD-YYYY',
  'YYYY-DD',
  'MM-YYYY',
  'YYYY-MM',
  'NONE',
] as const;

const REF_DELIMITERS = [
  { value: '/', label: '/ (Slash)' },
  { value: '-', label: '- (Hyphen)' },
  { value: ' ', label: 'Space' },
] as const;

const REF_SEQ_WIDTHS = [
  { value: 'XXXX', label: 'XXXX (4 Digits)' },
  { value: 'XXXXX', label: 'XXXXX (5 Digits)' },
  { value: 'XXXXXX', label: 'XXXXXX (6 Digits)' },
] as const;

function buildSampleRef(scheme: string, delim: string, seqWidth: string): string {
  const parts = ['IN'];
  if (scheme !== 'NONE') {
    const sampleDate = scheme
      .replace('YYYY', '2026')
      .replace('YY', '26')
      .replace('MM', '11')
      .replace('DD', '05');
    parts.push(sampleDate);
  }
  parts.push('1'.padStart(seqWidth.length, '0'));
  return parts.join(delim);
}

interface TelemetryDto {
  environment?: string;
  serverIp?: string;
  status?: string;
  timestamp?: string;
  diskUsagePercent?: number;
  totalDiskBytes?: number;
  freeDiskBytes?: number;
  ramUsagePercent?: number;
  totalRamBytes?: number;
  availableRamBytes?: number;
  jvmHeapUsedBytes?: number;
  jvmHeapMaxBytes?: number;
  swapTotalBytes?: number;
  swapFreeBytes?: number;
  processMemorySummary?: string;
}

interface McModuleRule {
  moduleKey: string;
  label: string;
  group: string;
  enabled: boolean;
  minAmount: number;
  scope: string;
  infoText: string;
  requiredPermission: string;
}

interface McFullPolicy {
  masterEnabled: boolean;
  applyToAdmin: boolean;
  applyToSuperAdmin: boolean;
  blockSelfApproval: boolean;
  modules: McModuleRule[];
  loaderSubModules: { subKey: string; label: string; enabled: boolean; infoText: string }[];
  notifications: { inAppEnabled: boolean; emailEnabled: boolean; whatsappEnabled: boolean; slaHours: number };
}

interface McPolicyResponse {
  policy: McFullPolicy;
  warnings?: string[];
}

const MFA_POLICIES = [
  { value: 'REQUIRED', label: 'Required — Admin & all users must use MFA' },
  { value: 'ADMIN_CONTROLLED', label: 'Admin Controlled — Admins exempt, per-user control' },
  { value: 'DISABLED', label: 'Disabled — No MFA enforced' },
];

const CORE_MC_KEYS = [
  { key: 'SALE', title: 'Sales Invoices (Sale Maker/Checker)', hint: 'Defers stock deduction & GL posting until Checker approves (SALES.APPROVE).' },
  { key: 'PURCHASE', title: 'Purchase Bills (Buy Maker/Checker)', hint: 'Defers inward inventory & GL posting until Checker approves (PURCHASE.APPROVE).' },
  { key: 'PAYMENT', title: 'Customer Receipts & Supplier Payments', hint: 'Holds payments in staging queue before updating Paid/Balance or GL cash/bank ledger.' },
  { key: 'BANK_MATCH', title: 'Bank Statement Match & Reconciliation', hint: 'Requires Checker (BANK_EXPENSE.APPROVE) before bank match, expense, or bank entries hit GL.' },
] as const;

const BANK_SCOPES = [
  { value: 'ALL', label: 'All Actions (Match, Expense, Bank Entry, Ignore)' },
  { value: 'MATCH_ONLY', label: 'Statement Invoice Match Only' },
];

function isYes(raw: string | undefined, defaultYes = false): boolean {
  if (raw === undefined || raw.trim() === '') return defaultYes;
  const v = raw.trim().toLowerCase();
  return v === 'yes' || v === 'true' || v === '1' || v === 'on';
}

export function SecurityPanel({ values, draft, setField, saveImmediate }: SettingsPanelProps) {
  const { pushToast } = useToast();
  const { isAdmin, isSuperAdmin } = useAuth();
  const qc = useQueryClient();
  const { openTab } = useWorkspaceTabs();
  const refFormatsQ = useReferenceFormats();
  const [fullMatrixOpen, setFullMatrixOpen] = useState(false);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [syncGuideOpen, setSyncGuideOpen] = useState(false);
  const [syncPattern, setSyncPattern] = useState('DD-MM-YYYY');
  const [syncDelimiter, setSyncDelimiter] = useState('/');
  const [syncSeqWidth, setSyncSeqWidth] = useState('XXXX');
  const [mcForm, setMcForm] = useState<McFullPolicy | null>(null);

  const telemetryQuery = useQuery({
    queryKey: ['system', 'telemetry'],
    enabled: isAdmin || isSuperAdmin,
    queryFn: async ({ signal }) => (await apiRequest<TelemetryDto>('/api/system/telemetry', { signal })).data ?? {},
  });

  const mcQuery = useQuery({
    queryKey: ['maker-checker', 'policy', 'full'],
    queryFn: async ({ signal }) => (await apiRequest<McPolicyResponse>('/api/maker-checker/policy/full', { signal })).data,
  });

  useEffect(() => {
    if (mcQuery.data?.policy) {
      setMcForm(mcQuery.data.policy);
    }
  }, [mcQuery.data]);

  const saveMcMut = useMutation({
    mutationFn: async (payload: McFullPolicy) =>
      apiRequest<McPolicyResponse>('/api/maker-checker/policy/full', { method: 'PUT', body: payload }),
    onSuccess: (res) => {
      if (res.data?.policy) setMcForm(res.data.policy);
      void qc.invalidateQueries({ queryKey: ['maker-checker', 'policy', 'full'] });
      void qc.invalidateQueries({ queryKey: ['support', 'settings'] });
      pushToast({ tone: 'success', title: 'Maker / Checker Core Policy Saved' });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Policy Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const syncRefsMut = useMutation({
    mutationFn: async () =>
      apiRequest('/api/master/reference-formats/sync-all', {
        method: 'POST',
        body: { pattern: syncPattern, delimiter: syncDelimiter, seqWidth: syncSeqWidth },
      }),
    onSuccess: () => {
      setSyncModalOpen(false);
      void qc.invalidateQueries({ queryKey: ['reference-formats'] });
      void qc.invalidateQueries({ queryKey: ['master', 'reference-formats'] });
      pushToast({
        tone: 'success',
        title: 'Reference Formats Synchronized',
        body: `All schemes aligned to ${buildSampleRef(syncPattern, syncDelimiter, syncSeqWidth)}`,
      });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Sync Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const t = telemetryQuery.data ?? {};
  const diskPct = Number(t.diskUsagePercent ?? 0);
  const ramPct = Number(t.ramUsagePercent ?? 0);
  const usedDiskBytes =
    t.totalDiskBytes !== undefined && t.freeDiskBytes !== undefined ? Math.max(0, t.totalDiskBytes - t.freeDiskBytes) : undefined;
  const usedRamBytes =
    t.totalRamBytes !== undefined && t.availableRamBytes !== undefined ? Math.max(0, t.totalRamBytes - t.availableRamBytes) : undefined;
  const swapTotal = Number(t.swapTotalBytes ?? 0);
  const swapUsed = swapTotal > 0 ? Math.max(0, swapTotal - Number(t.swapFreeBytes ?? 0)) : 0;
  // Exact Desktop thresholds: Disk 75/85, RAM 85/92
  const diskTone = diskPct >= 85 ? 'danger' : diskPct >= 75 ? 'warning' : 'success';
  const ramTone = ramPct >= 92 ? 'danger' : ramPct >= 85 ? 'warning' : 'success';
  const telemetryStatusLabel = telemetryQuery.isError
    ? 'SERVER UNREACHABLE'
    : diskTone === 'danger' || ramTone === 'danger'
      ? 'CRITICAL HEADROOM'
      : diskTone === 'warning' || ramTone === 'warning'
        ? 'WARNING ELEVATED'
        : (t.status || 'NORMAL & HEALTHY');
  const activeSalesFormat =
    refFormatsQ.data && typeof refFormatsQ.data.REF_SALES === 'string' && refFormatsQ.data.REF_SALES.trim()
      ? refFormatsQ.data.REF_SALES.trim()
      : 'IN/DD-MM-YYYY/XXXX';
  const canEditAdmin = isAdmin || isSuperAdmin;

  const flagOn = (key: string, def = true) => isBool(getVal(values, draft, key, def ? 'true' : 'false'), def);
  const timeoutVal = getVal(values, draft, 'security.session.timeout.minutes', '10');
  const warnVal = getVal(values, draft, 'security.session.warning.minutes', '2');
  const superAdminMfaOn = isYes(getVal(values, draft, 'security.superadmin.mfa.enabled', 'NO'), false);

  const findRule = (key: string) => mcForm?.modules.find((m) => m.moduleKey.toUpperCase() === key);
  const patchRule = (key: string, patch: Partial<McModuleRule>) => {
    setMcForm((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        modules: prev.modules.map((m) => (m.moduleKey.toUpperCase() === key ? { ...m, ...patch } : m)),
      };
    });
  };

  return (
    <div className="space-y-4">
      <div className="erp-settings-section space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2 font-bold text-sm">
              <ErpIcon name="activity" size={16} tone="teal" />
              <span>Cloud Server Health &amp; Telemetry (Oracle Cloud OCI)</span>
              {t.serverIp || t.environment ? <StatusBadge status={[t.serverIp, t.environment].filter(Boolean).join(' • ')} tone="info" /> : null}
              <StatusBadge status={telemetryStatusLabel} tone={telemetryQuery.isError || diskTone === 'danger' || ramTone === 'danger' ? 'danger' : diskTone === 'warning' || ramTone === 'warning' ? 'warning' : 'success'} />
            </div>
            <p className="erp-field-hint m-0">Live RAM, disk headroom, and JVM heap from /api/system/telemetry.</p>
          </div>
          <ErpButton roleVariant="secondary" size="sm" icon="refresh" disabled={!canEditAdmin} onClick={() => void qc.invalidateQueries({ queryKey: ['system', 'telemetry'] })}>
            Refresh Live Telemetry
          </ErpButton>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="erp-settings-subcard space-y-2">
            <div className="flex justify-between text-xs font-bold">
              <span>Root Disk Storage</span>
              <span>{diskPct.toFixed(0)}% Used</span>
            </div>
            <ErpProgressBar value={diskPct} max={100} tone={diskTone} label="Disk Usage" />
            <div className="flex flex-wrap justify-between gap-2 erp-field-hint">
              <span>Allocated: {formatBytes(t.totalDiskBytes)}</span>
              <span>Free: {formatBytes(t.freeDiskBytes)}</span>
              <span>Used: {formatBytes(usedDiskBytes)}</span>
            </div>
          </div>
          <div className="erp-settings-subcard space-y-2">
            <div className="flex justify-between text-xs font-bold">
              <span>RAM Memory Utilization</span>
              <span>{ramPct.toFixed(0)}% Used</span>
            </div>
            <ErpProgressBar value={ramPct} max={100} tone={ramTone} label="RAM Usage" />
            <div className="flex flex-wrap justify-between gap-2 erp-field-hint">
              <span>Total: {formatBytes(t.totalRamBytes)}</span>
              <span>Available: {formatBytes(t.availableRamBytes)}</span>
              <span>Used: {formatBytes(usedRamBytes)}</span>
            </div>
            <div className="erp-field-hint erp-mono">
              {swapTotal > 0 ? `Swap: ${formatBytes(swapUsed)} / ${formatBytes(swapTotal)}` : 'Swap: Not configured'}
            </div>
            <div className="erp-field-hint erp-mono">
              JVM Heap: {formatBytes(t.jvmHeapUsedBytes)} / {formatBytes(t.jvmHeapMaxBytes)}
            </div>
            {t.processMemorySummary ? (
              <div className="erp-field-hint erp-mono">{t.processMemorySummary}</div>
            ) : null}
          </div>
        </div>
      </div>

      <div className="erp-settings-section space-y-3">
        <div className="font-bold text-sm">Session &amp; Inactivity Policy</div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <FormField
            label="Session Timeout (minutes)"
            icon="clock"
            htmlFor="sec-timeout"
            hint="Allowed: 5–120 minutes"
            error={Number(timeoutVal) < 5 || Number(timeoutVal) > 120 ? 'Must be between 5 and 120 minutes.' : undefined}
          >
            <ErpInput id="sec-timeout" disabled={!canEditAdmin} type="number" min={5} max={120} value={timeoutVal} onChange={(e) => setField('security.session.timeout.minutes', e.target.value)} />
          </FormField>
          <FormField
            label="Warning Before Logout (minutes)"
            icon="warning"
            htmlFor="sec-warn"
            hint="Must be at least 1 minute and less than the timeout."
            error={Number(warnVal) < 1 || Number(warnVal) >= Number(timeoutVal || 10) ? 'Must be >= 1 and less than timeout.' : undefined}
          >
            <ErpInput id="sec-warn" disabled={!canEditAdmin} type="number" min={1} max={60} value={warnVal} onChange={(e) => setField('security.session.warning.minutes', e.target.value)} />
          </FormField>
        </div>
      </div>

      <div className="erp-settings-section space-y-3">
        <div className="font-bold text-sm">Authentication &amp; MFA Policy</div>
        <div className="max-w-lg">
          <FormField label="Company Authentication / MFA Policy" icon="security" htmlFor="sec-mfa">
            <ErpSelect id="sec-mfa" disabled={!canEditAdmin} value={getVal(values, draft, 'security.auth.mfa.policy', 'REQUIRED')} onChange={(e) => setField('security.auth.mfa.policy', e.target.value)}>
              {MFA_POLICIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
            </ErpSelect>
          </FormField>
        </div>
        {isSuperAdmin ? (
          <ErpToggleSwitch
            checked={superAdminMfaOn}
            onChange={(v) => saveImmediate('security.superadmin.mfa.enabled', v ? 'YES' : 'NO')}
            label="Super Admin MFA Required"
            description="Independent YES/NO switch for Super Admin accounts; never affected by the company MFA policy above."
            tone="danger"
          />
        ) : null}
      </div>

      <div className="erp-settings-section space-y-3">
        <div>
          <div className="font-bold text-sm">Self-Registration &amp; User Approval Notifications</div>
          <div className="erp-field-hint">Control approval-link alerts to Admins and decision confirmations back to applicants.</div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <ErpToggleSwitch checked={flagOn('registration.approval.notifyAdminEmail', true)} disabled={!canEditAdmin} onChange={(v) => saveImmediate('registration.approval.notifyAdminEmail', String(v))} label="Notify Admin by Email (Approval Link)" tone="purple" />
          <ErpToggleSwitch checked={flagOn('registration.approval.notifyAdminWhatsapp', true)} disabled={!canEditAdmin} onChange={(v) => saveImmediate('registration.approval.notifyAdminWhatsapp', String(v))} label="Notify Admin by WhatsApp (Approval Link)" tone="success" />
          <ErpToggleSwitch checked={flagOn('registration.decision.notifyUserEmail', true)} disabled={!canEditAdmin} onChange={(v) => saveImmediate('registration.decision.notifyUserEmail', String(v))} label="Notify Applicant by Email (Approved / Denied)" tone="info" />
          <ErpToggleSwitch checked={flagOn('registration.decision.notifyUserWhatsapp', true)} disabled={!canEditAdmin} onChange={(v) => saveImmediate('registration.decision.notifyUserWhatsapp', String(v))} label="Notify Applicant by WhatsApp (Approved / Denied)" tone="teal" />
        </div>
      </div>

      {/* Desktop SecuritySettingsPanel.fxml:129-196 — Inline 4-Core Maker/Checker Card */}
      <div className="erp-settings-section space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 font-bold text-sm">
              <ErpIcon name="makerChecker" size={16} tone="warning" />
              <span>Maker / Checker Workflow Controls (User-Defined)</span>
            </div>
            <p className="erp-field-hint m-0">
              Turn Maker/Checker ON/OFF across Sale, Buy (Purchase), Payment, and Bank Statement Match, configure ₹ thresholds, and open the full 16-module matrix.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {mcForm ? (
              <ErpToggleSwitch
                checked={mcForm.masterEnabled && CORE_MC_KEYS.every((m) => findRule(m.key)?.enabled)}
                disabled={!canEditAdmin}
                onChange={(v) =>
                  setMcForm((prev) =>
                    prev
                      ? {
                          ...prev,
                          masterEnabled: v,
                          modules: prev.modules.map((mod) =>
                            CORE_MC_KEYS.some((c) => c.key === mod.moduleKey.toUpperCase())
                              ? { ...mod, enabled: v }
                              : mod
                          ),
                        }
                      : prev
                  )
                }
                label="Quick: 4 Core"
                tone="primary"
              />
            ) : null}
            <ErpButton roleVariant="secondary" size="sm" icon="layers" onClick={() => setFullMatrixOpen(true)}>
              All 16 Modules &amp; Loader
            </ErpButton>
            <ErpButton
              roleVariant="primary"
              size="sm"
              icon="makerChecker"
              onClick={() => openTab({ id: 'maker-checker', title: 'Maker / Checker Inbox', icon: 'makerChecker', route: 'maker-checker' })}
            >
              Approval Inbox
            </ErpButton>
          </div>
        </div>

        {mcForm ? (
          <div className="space-y-3">
            {(mcQuery.data?.warnings ?? []).map((w, i) => (
              <div key={String(i)} className="erp-settings-impact erp-tone-warning">{w}</div>
            ))}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="erp-settings-subcard space-y-2">
                <ErpToggleSwitch
                  checked={mcForm.masterEnabled}
                  onChange={(v) => setMcForm((p) => (p ? { ...p, masterEnabled: v } : p))}
                  label={`Master Maker/Checker: ${mcForm.masterEnabled ? 'ON' : 'OFF'}`}
                  description="Global master switch across all modules."
                  tone="warning"
                />
              </div>
              <div className="erp-settings-subcard space-y-2">
                <ErpToggleSwitch checked={mcForm.blockSelfApproval} onChange={(v) => setMcForm((p) => (p ? { ...p, blockSelfApproval: v } : p))} label="Four-Eyes Lock (Block Maker from self-approving)" tone="danger" />
                <ErpToggleSwitch checked={mcForm.applyToAdmin} onChange={(v) => setMcForm((p) => (p ? { ...p, applyToAdmin: v } : p))} label="Require Maker/Checker for Admin entries" tone="info" />
                <ErpToggleSwitch checked={mcForm.applyToSuperAdmin} onChange={(v) => setMcForm((p) => (p ? { ...p, applyToSuperAdmin: v } : p))} label="Require Maker/Checker for Super Admin entries" tone="purple" />
              </div>
              {CORE_MC_KEYS.map((meta) => {
                const rule = findRule(meta.key);
                if (!rule) return null;
                return (
                  <div key={meta.key} className="erp-settings-subcard space-y-2">
                    <div className="font-semibold text-xs">{meta.title}</div>
                    <div className="flex flex-wrap items-center gap-3">
                      <ErpToggleSwitch
                        checked={rule.enabled}
                        onChange={(v) => patchRule(meta.key, { enabled: v })}
                        label={rule.enabled ? 'ON' : 'OFF'}
                        tone="success"
                      />
                      <div className="w-36">
                        <ErpInput
                          type="number"
                          min={0}
                          placeholder="Min ₹ (0 = all)"
                          value={String(rule.minAmount ?? 0)}
                          onChange={(e) => patchRule(meta.key, { minAmount: Number(e.target.value) || 0 })}
                        />
                      </div>
                    </div>
                    {meta.key === 'BANK_MATCH' ? (
                      <ErpSelect value={rule.scope || 'ALL'} onChange={(e) => patchRule(meta.key, { scope: e.target.value })}>
                        {BANK_SCOPES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                      </ErpSelect>
                    ) : null}
                    <div className="erp-field-hint">{meta.hint}</div>
                  </div>
                );
              })}
            </div>
            <div className="flex justify-end">
              <ErpButton roleVariant="save" size="sm" icon="save" disabled={!canEditAdmin || saveMcMut.isPending} onClick={() => saveMcMut.mutate(mcForm)}>
                Save Core Maker/Checker Policy
              </ErpButton>
            </div>
          </div>
        ) : (
          <div className="erp-field-hint">
            {mcQuery.isLoading ? 'Loading Maker/Checker policy...' : 'Maker/Checker policy unavailable from server.'}
          </div>
        )}
      </div>

      <div className="erp-settings-section space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-bold text-sm">Document Numbering &amp; Reference Formats</div>
            <div className="erp-field-hint erp-mono">Active Pattern: {activeSalesFormat}</div>
          </div>
          <div className="flex flex-wrap gap-2">
            <ErpButton roleVariant="secondary" size="sm" icon="view" onClick={() => setSyncGuideOpen(true)}>
              How Sync Works
            </ErpButton>
            <ErpButton roleVariant="secondary" size="sm" icon="refresh" disabled={!canEditAdmin || syncRefsMut.isPending} onClick={() => setSyncModalOpen(true)}>
              Synchronize Reference Formats
            </ErpButton>
          </div>
        </div>
      </div>

      <div className="erp-settings-section">
        <ErpToggleSwitch
          checked={flagOn('ui.diagnostics.enabled', false)}
          disabled={!canEditAdmin}
          onChange={(v) => saveImmediate('ui.diagnostics.enabled', String(v))}
          label="Enable UI Diagnostics"
          description="Show diagnostic telemetry overlays and advanced troubleshooting controls."
          tone="warning"
        />
      </div>

      <ModalFrame
        open={syncModalOpen}
        title="Synchronize Document Reference Formats"
        subtitle="Standardize All 27 Document & Master Reference Formats"
        icon="refresh"
        size="sm"
        onClose={() => setSyncModalOpen(false)}
        footer={
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" size="sm" onClick={() => setSyncModalOpen(false)}>Cancel</ErpButton>
            <ErpButton roleVariant="save" size="sm" icon="refresh" disabled={syncRefsMut.isPending} onClick={() => syncRefsMut.mutate()}>
              {syncRefsMut.isPending ? 'Synchronizing...' : 'Synchronize All Formats'}
            </ErpButton>
          </div>
        }
      >
        <div className="space-y-3 text-xs">
          <FormField label="Date / Year Scheme" htmlFor="sec-rf-pat">
            <ErpSelect id="sec-rf-pat" value={syncPattern} onChange={(e) => setSyncPattern(e.target.value)}>
              {REF_SCHEMES.map((s) => <option key={s} value={s}>{s}</option>)}
            </ErpSelect>
          </FormField>
          <FormField label="Delimiter" htmlFor="sec-rf-del">
            <ErpSelect id="sec-rf-del" value={syncDelimiter} onChange={(e) => setSyncDelimiter(e.target.value)}>
              {REF_DELIMITERS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
            </ErpSelect>
          </FormField>
          <FormField label="Sequence Width" htmlFor="sec-rf-seq">
            <ErpSelect id="sec-rf-seq" value={syncSeqWidth} onChange={(e) => setSyncSeqWidth(e.target.value)}>
              {REF_SEQ_WIDTHS.map((w) => <option key={w.value} value={w.value}>{w.label}</option>)}
            </ErpSelect>
          </FormField>
          <div className="erp-settings-subcard space-y-1">
            <div className="erp-field-hint">Live Pattern Preview</div>
            <div className="erp-mono font-bold erp-fg-primary">
              Pattern: IN{syncPattern === 'NONE' ? '' : `${syncDelimiter}${syncPattern}`}{syncDelimiter}{syncSeqWidth}
            </div>
            <div className="erp-mono">
              Sample: {buildSampleRef(syncPattern, syncDelimiter, syncSeqWidth)}
            </div>
          </div>
        </div>
      </ModalFrame>

      <ModalFrame open={syncGuideOpen} title="How Reference Synchronization Works" icon="view" size="sm" onClose={() => setSyncGuideOpen(false)}>
        <p className="text-xs m-0 leading-relaxed">
          Synchronizing updates every active document and master numbering scheme atomically on the server while keeping each module prefix (IN, PU, QTN, RSP, PRC, etc.) and historical document numbers intact.
        </p>
      </ModalFrame>

      <ModalFrame
        open={fullMatrixOpen}
        title="Maker / Checker Full Policy Matrix"
        subtitle="All 16 ERP modules, 9 Data Loader sub-switches, SLA hours & notification channels"
        icon="makerChecker"
        size="workspace"
        onClose={() => setFullMatrixOpen(false)}
      >
        <MakerCheckerPanel />
      </ModalFrame>
    </div>
  );
}
