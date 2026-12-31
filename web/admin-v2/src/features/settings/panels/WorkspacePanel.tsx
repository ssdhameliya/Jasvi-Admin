import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ErpButton,
  ErpIcon,
  ErpInput,
  ErpToggleSwitch,
  FormField,
  StatusBadge,
} from '../../../components/erp/ErpControls';
import { ModalFrame } from '../../../components/erp/dialogs/ErpModals';
import { useToast } from '../../../components/erp/ToastProvider';
import { apiRequest } from '../../../core/api/httpClient';
import { useAuth } from '../../../core/auth/permissions';
import { formatBytes, getVal, isBool, type SettingsPanelProps } from './types';

interface StorageStatusDto {
  workspace?: string;
  documentsBytes?: number;
  attachmentsBytes?: number;
  reportsBytes?: number;
  exportsBytes?: number;
  logsBytes?: number;
  backupsBytes?: number;
  tempBytes?: number;
  totalManagedBytes?: number;
  lastCleanupAt?: string;
  lastCleanupSummary?: string;
}

interface CleanupResultDto {
  dryRun?: boolean;
  filesDeleted?: number;
  filesCompressed?: number;
  bytesReclaimed?: number;
  completedAt?: string;
  summary?: string;
}

export function WorkspacePanel({ values, draft, setField }: SettingsPanelProps) {
  const { pushToast } = useToast();
  const { isAdmin, isSuperAdmin } = useAuth();
  const canManage = isAdmin || isSuperAdmin;
  const qc = useQueryClient();
  const [cleanupSummary, setCleanupSummary] = useState<string | null>(null);
  const [cleanConfirmOpen, setCleanConfirmOpen] = useState(false);

  const healthQuery = useQuery({
    queryKey: ['runtime', 'health'],
    queryFn: async ({ signal }) =>
      (await apiRequest<{ environment?: string; version?: string; status?: string }>('/api/runtime/health', { signal })).data ?? {},
  });

  const storageQuery = useQuery({
    queryKey: ['storage', 'status'],
    queryFn: async ({ signal }) => (await apiRequest<StorageStatusDto>('/api/storage/status', { signal })).data ?? {},
  });

  const cleanupMut = useMutation({
    mutationFn: async (dryRun: boolean) =>
      apiRequest<CleanupResultDto>(`/api/storage/cleanup?dryRun=${dryRun}`, { method: 'POST' }),
    onSuccess: (res, dryRun) => {
      const d = res.data ?? {};
      const msg =
        d.summary ??
        `${dryRun ? 'Preview' : 'Cleaned'}: ${d.filesDeleted ?? 0} deleted, ${d.filesCompressed ?? 0} compressed (${formatBytes(d.bytesReclaimed)})`;
      setCleanupSummary(msg);
      if (!dryRun) setCleanConfirmOpen(false);
      pushToast({ tone: dryRun ? 'info' : 'success', title: dryRun ? 'Cleanup Preview' : 'Storage Cleaned', body: msg });
      if (!dryRun) void qc.invalidateQueries({ queryKey: ['storage', 'status'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Cleanup Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const s = storageQuery.data ?? {};
  const h = healthQuery.data ?? {};

  return (
    <div className="space-y-4">
      <div className="erp-settings-section space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 font-bold text-sm">
              <ErpIcon name="folder" size={16} tone="teal" />
              <span>Workspace &amp; Server Deployment</span>
            </div>
            <p className="erp-field-hint m-0">Business evidence stays protected while operational logs, reports, exports, and temp files follow retention rules.</p>
          </div>
          <div className="flex items-center gap-2">
            <StatusBadge status={h.environment ?? 'CONNECTED'} tone="info" />
            <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void qc.invalidateQueries({ queryKey: ['runtime', 'health'] })}>
              Test Connection
            </ErpButton>
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="erp-settings-subcard">
            <div className="erp-field-hint">Server Workspace Path</div>
            <div className="font-bold erp-mono break-all">{s.workspace || 'Managed by server'}</div>
          </div>
          <div className="erp-settings-subcard">
            <div className="erp-field-hint">API Origin</div>
            <div className="font-bold erp-mono">{window.location.origin}/api</div>
          </div>
          <div className="erp-settings-subcard">
            <div className="erp-field-hint">Backend Version</div>
            <div className="font-bold erp-mono">{h.version || 'Live'} ({h.status || 'UP'})</div>
          </div>
        </div>
      </div>

      <div className="erp-settings-section space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-bold text-sm">Storage Usage</div>
            <div className="erp-field-hint">Live sizes from /api/storage/status on the active server workspace.</div>
          </div>
          <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void qc.invalidateQueries({ queryKey: ['storage', 'status'] })}>
            Refresh Usage
          </ErpButton>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <div className="erp-settings-subcard"><div className="erp-field-hint">Documents</div><div className="text-base font-bold">{formatBytes(s.documentsBytes)}</div></div>
          <div className="erp-settings-subcard"><div className="erp-field-hint">Attachments</div><div className="text-base font-bold">{formatBytes(s.attachmentsBytes)}</div></div>
          <div className="erp-settings-subcard"><div className="erp-field-hint">Reports / Exports</div><div className="text-base font-bold">{formatBytes((s.reportsBytes ?? 0) + (s.exportsBytes ?? 0))}</div></div>
          <div className="erp-settings-subcard"><div className="erp-field-hint">Logs / Temp</div><div className="text-base font-bold">{formatBytes((s.logsBytes ?? 0) + (s.tempBytes ?? 0))}</div></div>
          <div className="erp-settings-subcard"><div className="erp-field-hint">Backups (Protected)</div><div className="text-base font-bold">{formatBytes(s.backupsBytes)}</div></div>
          <div className="erp-settings-subcard"><div className="erp-field-hint">Total Managed Storage</div><div className="text-base font-bold">{formatBytes(s.totalManagedBytes)}</div></div>
        </div>
        <div className="erp-field-hint">
          Last cleanup: {s.lastCleanupAt || 'Never run'}
          {s.lastCleanupSummary ? ` — ${s.lastCleanupSummary}` : ''}
        </div>
      </div>

      <div className="erp-settings-section space-y-3">
        <div>
          <div className="font-bold text-sm">Storage Retention</div>
          <div className="erp-field-hint">Only operational files are eligible. Business documents, attachments, backups, and database records remain protected.</div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          <FormField label="Logs retention (days)" icon="clock" htmlFor="st-logs">
            <ErpInput id="st-logs" disabled={!canManage} type="number" min={1} max={3650} value={getVal(values, draft, 'storage.logs.retentionDays', '30')} onChange={(e) => setField('storage.logs.retentionDays', e.target.value)} />
          </FormField>
          <FormField label="Reports retention (days)" icon="statement" htmlFor="st-rep">
            <ErpInput id="st-rep" disabled={!canManage} type="number" min={1} max={3650} value={getVal(values, draft, 'storage.reports.retentionDays', '365')} onChange={(e) => setField('storage.reports.retentionDays', e.target.value)} />
          </FormField>
          <FormField label="Exports retention (days)" icon="export" htmlFor="st-exp">
            <ErpInput id="st-exp" disabled={!canManage} type="number" min={1} max={3650} value={getVal(values, draft, 'storage.exports.retentionDays', '90')} onChange={(e) => setField('storage.exports.retentionDays', e.target.value)} />
          </FormField>
          <FormField label="Diagnostic ZIP retention (days)" icon="diagnostic" htmlFor="st-diag">
            <ErpInput id="st-diag" disabled={!canManage} type="number" min={1} max={3650} value={getVal(values, draft, 'storage.diagnostics.retentionDays', '30')} onChange={(e) => setField('storage.diagnostics.retentionDays', e.target.value)} />
          </FormField>
          <FormField label="Import result retention (days)" icon="import" htmlFor="st-imp">
            <ErpInput id="st-imp" disabled={!canManage} type="number" min={1} max={3650} value={getVal(values, draft, 'storage.importResults.retentionDays', '90')} onChange={(e) => setField('storage.importResults.retentionDays', e.target.value)} />
          </FormField>
          <FormField label="Temporary files retention (days)" icon="clock" htmlFor="st-tmp">
            <ErpInput id="st-tmp" disabled={!canManage} type="number" min={1} max={365} value={getVal(values, draft, 'storage.temp.retentionDays', '7')} onChange={(e) => setField('storage.temp.retentionDays', e.target.value)} />
          </FormField>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <ErpToggleSwitch
            checked={isBool(getVal(values, draft, 'storage.logs.compress', 'true'), true)}
            disabled={!canManage}
            onChange={(v) => setField('storage.logs.compress', String(v))}
            label="Compress eligible old logs"
            tone="teal"
          />
          <div className="flex gap-2">
            <ErpButton roleVariant="secondary" size="sm" icon="view" disabled={!canManage || cleanupMut.isPending} onClick={() => cleanupMut.mutate(true)}>
              Preview Cleanup
            </ErpButton>
            <ErpButton roleVariant="delete" size="sm" icon="delete" disabled={!canManage || cleanupMut.isPending} onClick={() => setCleanConfirmOpen(true)}>
              Clean Now
            </ErpButton>
          </div>
        </div>
        {cleanupSummary ? <div className="erp-settings-impact">{cleanupSummary}</div> : null}
        <div className="erp-settings-impact">
          <strong>Web Browser Note:</strong> Local workstation actions (Open Folder, Select Existing Workspace, Move Workspace) apply only to the desktop application.
        </div>
      </div>

      <ModalFrame
        open={cleanConfirmOpen}
        title="Confirm Storage Cleanup"
        subtitle="Only expired logs, reports, exports, diagnostics, and temp files are removed."
        icon="warning"
        size="sm"
        onClose={() => setCleanConfirmOpen(false)}
        footer={
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" size="sm" onClick={() => setCleanConfirmOpen(false)}>Cancel</ErpButton>
            <ErpButton roleVariant="delete" size="sm" icon="delete" disabled={cleanupMut.isPending} onClick={() => cleanupMut.mutate(false)}>
              {cleanupMut.isPending ? 'Cleaning...' : 'Run Cleanup'}
            </ErpButton>
          </div>
        }
      >
        <p className="text-xs m-0">
          Business documents, attachments, backups, and database records remain strictly protected. Proceed with cleanup now?
        </p>
      </ModalFrame>
    </div>
  );
}
