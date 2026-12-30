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
import { useToast } from '../../../components/erp/ToastProvider';
import { apiRequest } from '../../../core/api/httpClient';
import { formatBytes, getVal, isBool, type SettingsPanelProps } from './types';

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

const MFA_POLICIES = [
  { value: 'REQUIRED', label: 'Required — Admin & all users must use MFA' },
  { value: 'ADMIN_CONTROLLED', label: 'Admin Controlled — Admins exempt, per-user control' },
  { value: 'DISABLED', label: 'Disabled — No MFA enforced' },
];

export function SecurityPanel({ values, draft, setField, saveImmediate }: SettingsPanelProps) {
  const { pushToast } = useToast();
  const qc = useQueryClient();

  const telemetryQuery = useQuery({
    queryKey: ['system', 'telemetry'],
    queryFn: async ({ signal }) => (await apiRequest<TelemetryDto>('/api/system/telemetry', { signal })).data ?? {},
  });

  const syncRefsMut = useMutation({
    mutationFn: async () => apiRequest('/api/master/reference-formats/sync-all', { method: 'POST' }),
    onSuccess: () => pushToast({ tone: 'success', title: 'Reference Formats Synchronized' }),
    onError: (err) => pushToast({ tone: 'danger', title: 'Sync Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const t = telemetryQuery.data ?? {};
  const diskPct = Number(t.diskUsagePercent ?? 0);
  const ramPct = Number(t.ramUsagePercent ?? 0);
  const usedDiskBytes =
    t.totalDiskBytes !== undefined && t.freeDiskBytes !== undefined ? Math.max(0, t.totalDiskBytes - t.freeDiskBytes) : undefined;
  const usedRamBytes =
    t.totalRamBytes !== undefined && t.availableRamBytes !== undefined ? Math.max(0, t.totalRamBytes - t.availableRamBytes) : undefined;
  const toneForPct = (pct: number) => (pct >= 85 ? 'danger' : pct >= 70 ? 'warning' : 'success');

  const flagOn = (key: string, def = true) => isBool(getVal(values, draft, key, def ? 'true' : 'false'), def);
  const timeoutVal = getVal(values, draft, 'session.timeoutMinutes', '10');
  const warnVal = getVal(values, draft, 'session.warningMinutes', '2');

  return (
    <div className="space-y-4">
      <div className="erp-settings-section space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2 font-bold text-sm">
              <ErpIcon name="activity" size={16} tone="teal" />
              <span>Cloud Server Health &amp; Telemetry</span>
              {t.serverIp ? <StatusBadge status={t.serverIp} tone="info" /> : null}
              {t.environment ? <StatusBadge status={t.environment} tone="indigo" /> : null}
              <StatusBadge status={t.status || 'LIVE'} tone={toneForPct(Math.max(diskPct, ramPct))} />
            </div>
            <p className="erp-field-hint m-0">Live RAM, disk headroom, and JVM heap from /api/system/telemetry.</p>
          </div>
          <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void qc.invalidateQueries({ queryKey: ['system', 'telemetry'] })}>
            Refresh Live Telemetry
          </ErpButton>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="erp-settings-subcard space-y-2">
            <div className="flex justify-between text-xs font-bold">
              <span>Root Disk Storage</span>
              <span>{diskPct.toFixed(1)}% Used</span>
            </div>
            <ErpProgressBar value={diskPct} max={100} tone={toneForPct(diskPct)} label="Disk Usage" />
            <div className="flex flex-wrap justify-between gap-2 erp-field-hint">
              <span>Allocated: {formatBytes(t.totalDiskBytes)}</span>
              <span>Free: {formatBytes(t.freeDiskBytes)}</span>
              <span>Used: {formatBytes(usedDiskBytes)}</span>
            </div>
          </div>
          <div className="erp-settings-subcard space-y-2">
            <div className="flex justify-between text-xs font-bold">
              <span>RAM Memory Utilization</span>
              <span>{ramPct.toFixed(1)}% Used</span>
            </div>
            <ErpProgressBar value={ramPct} max={100} tone={toneForPct(ramPct)} label="RAM Usage" />
            <div className="flex flex-wrap justify-between gap-2 erp-field-hint">
              <span>Total: {formatBytes(t.totalRamBytes)}</span>
              <span>Available: {formatBytes(t.availableRamBytes)}</span>
              <span>Used: {formatBytes(usedRamBytes)}</span>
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
          <FormField label="Session Timeout (minutes)" icon="clock" htmlFor="sec-timeout" hint="Allowed: 5–120 minutes">
            <ErpInput id="sec-timeout" type="number" min={5} max={120} value={timeoutVal} onChange={(e) => setField('session.timeoutMinutes', e.target.value)} />
          </FormField>
          <FormField label="Warning Before Logout (minutes)" icon="warning" htmlFor="sec-warn" hint="Must be at least 1 minute and less than the timeout.">
            <ErpInput id="sec-warn" type="number" min={1} max={60} value={warnVal} onChange={(e) => setField('session.warningMinutes', e.target.value)} />
          </FormField>
        </div>
      </div>

      <div className="erp-settings-section space-y-3">
        <div className="font-bold text-sm">Authentication &amp; MFA Policy</div>
        <div className="max-w-lg">
          <FormField label="Company Authentication / MFA Policy" icon="security" htmlFor="sec-mfa">
            <ErpSelect id="sec-mfa" value={getVal(values, draft, 'auth.mfa.policy', 'ADMIN_CONTROLLED')} onChange={(e) => setField('auth.mfa.policy', e.target.value)}>
              {MFA_POLICIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
            </ErpSelect>
          </FormField>
        </div>
        <ErpToggleSwitch
          checked={flagOn('auth.mfa.superAdminRequired', false)}
          onChange={(v) => saveImmediate('auth.mfa.superAdminRequired', String(v))}
          label="Super Admin MFA Required"
          description="Independent switch for Super Admin accounts; never affected by the company MFA policy above."
          tone="danger"
        />
      </div>

      <div className="erp-settings-section space-y-3">
        <div>
          <div className="font-bold text-sm">Self-Registration &amp; User Approval Notifications</div>
          <div className="erp-field-hint">Control approval-link alerts to Admins and decision confirmations back to applicants.</div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <ErpToggleSwitch checked={flagOn('registration.approval.notifyAdminEmail', true)} onChange={(v) => saveImmediate('registration.approval.notifyAdminEmail', String(v))} label="Notify Admin by Email (Approval Link)" tone="purple" />
          <ErpToggleSwitch checked={flagOn('registration.approval.notifyAdminWhatsapp', true)} onChange={(v) => saveImmediate('registration.approval.notifyAdminWhatsapp', String(v))} label="Notify Admin by WhatsApp (Approval Link)" tone="success" />
          <ErpToggleSwitch checked={flagOn('registration.decision.notifyUserEmail', true)} onChange={(v) => saveImmediate('registration.decision.notifyUserEmail', String(v))} label="Notify Applicant by Email (Approved / Denied)" tone="info" />
          <ErpToggleSwitch checked={flagOn('registration.decision.notifyUserWhatsapp', true)} onChange={(v) => saveImmediate('registration.decision.notifyUserWhatsapp', String(v))} label="Notify Applicant by WhatsApp (Approved / Denied)" tone="teal" />
        </div>
      </div>

      <div className="erp-settings-section space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-bold text-sm">Document Numbering &amp; Reference Formats</div>
            <div className="erp-field-hint erp-mono">Active Pattern: PREFIX / DD-MM-YYYY / XXXX (e.g. IN/01-11-2026/0001)</div>
          </div>
          <ErpButton roleVariant="secondary" size="sm" icon="refresh" disabled={syncRefsMut.isPending} onClick={() => syncRefsMut.mutate()}>
            Synchronize Reference Formats
          </ErpButton>
        </div>
      </div>

      <div className="erp-settings-section">
        <ErpToggleSwitch
          checked={flagOn('ui.diagnostics.enabled', false)}
          onChange={(v) => saveImmediate('ui.diagnostics.enabled', String(v))}
          label="Enable UI Diagnostics"
          description="Show diagnostic telemetry overlays and advanced troubleshooting controls."
          tone="warning"
        />
      </div>
    </div>
  );
}
