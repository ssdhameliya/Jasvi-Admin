import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ErpButton, StatusBadge } from '../../components/erp/ErpControls';
import { useToast } from '../../components/erp/ToastProvider';
import { WorkspaceSplitTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';

type GovTab = 'AUDIT' | 'AUTOMATION' | 'BACKUPS' | 'DIAGNOSTICS' | 'DOWNLOADS';

export function GovernancePage() {
  const [tab, setTab] = useState<GovTab>('AUDIT');
  const { pushToast } = useToast();
  const qc = useQueryClient();

  const auditQ = useQuery({ queryKey: ['audit', 'global'], enabled: tab === 'AUDIT', queryFn: async ({ signal }) => (await apiRequest<Record<string, unknown>[]>('/api/audit/global', { signal })).data ?? [] });
  const autoQ = useQuery({ queryKey: ['automation', 'logs'], enabled: tab === 'AUTOMATION', queryFn: async ({ signal }) => (await apiRequest<Record<string, unknown>[]>('/api/automation/match-logs', { signal })).data ?? [] });
  const backupsQ = useQuery({ queryKey: ['backups'], enabled: tab === 'BACKUPS', queryFn: async ({ signal }) => (await apiRequest<Record<string, unknown>[]>('/api/authority/backups', { signal })).data ?? [] });
  const diagQ = useQuery({ queryKey: ['diagnostics', 'logs'], enabled: tab === 'DIAGNOSTICS', queryFn: async ({ signal }) => (await apiRequest<unknown>('/api/admin/diagnostics/server-logs', { signal })).data });
  const dlQ = useQuery({ queryKey: ['downloads'], enabled: tab === 'DOWNLOADS', queryFn: async ({ signal }) => (await apiRequest<Record<string, unknown>[]>('/api/downloads', { signal })).data ?? [] });

  const createBackupMut = useMutation({
    mutationFn: async () => apiRequest('/api/authority/backups', { method: 'POST' }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Backup Created' });
      void qc.invalidateQueries({ queryKey: ['backups'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Backup Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const scanReorderMut = useMutation({
    mutationFn: async () => apiRequest('/api/automation/reorder-suggestions/scan', { method: 'POST' }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Reorder Scan Triggered' });
      void qc.invalidateQueries({ queryKey: ['automation'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Scan Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  return (
    <WorkspaceSplitTemplate
      title="Governance, Audit, Backups & Diagnostics"
      subtitle="Live operations via /api/audit, /api/automation, /api/authority/backups, /api/admin/diagnostics, /api/downloads"
      icon="audit"
      actions={
        <div className="flex gap-2">
          {tab === 'BACKUPS' ? <ErpButton roleVariant="create" size="sm" icon="database" disabled={createBackupMut.isPending} onClick={() => createBackupMut.mutate()}>Create Backup</ErpButton> : null}
          {tab === 'AUTOMATION' ? <ErpButton roleVariant="primary" size="sm" icon="activity" disabled={scanReorderMut.isPending} onClick={() => scanReorderMut.mutate()}>Run Reorder Scan</ErpButton> : null}
          <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void qc.invalidateQueries()}>Refresh</ErpButton>
        </div>
      }
      listPane={
        <div className="flex flex-col gap-1.5">
          {(
            [
              ['AUDIT', 'Global Audit Trail'],
              ['AUTOMATION', 'Automation Center'],
              ['BACKUPS', 'Backup & Staged Restore'],
              ['DIAGNOSTICS', 'Server Diagnostics'],
              ['DOWNLOADS', 'Downloads & Transfers'],
            ] as const
          ).map(([k, label]) => (
            <ErpButton key={k} roleVariant={tab === k ? 'primary' : 'ghost'} size="sm" className="w-full justify-start" onClick={() => setTab(k)}>
              {label}
            </ErpButton>
          ))}
        </div>
      }
      editorPane={
        tab === 'DIAGNOSTICS' ? (
          <pre className="erp-mono text-xs whitespace-pre-wrap break-all m-0">{typeof diagQ.data === 'string' ? diagQ.data : JSON.stringify(diagQ.data ?? {}, null, 2)}</pre>
        ) : (
          <div className="space-y-2">
            {(tab === 'AUDIT' ? auditQ.data : tab === 'AUTOMATION' ? autoQ.data : tab === 'BACKUPS' ? backupsQ.data : dlQ.data ?? [])?.slice(0, 40).map((row, idx) => (
              <div key={String(row.id ?? row.name ?? idx)} className="erp-card p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-bold">{String(row.action ?? row.name ?? row.fileName ?? row.eventType ?? row.id ?? idx)}</div>
                  <div className="erp-fg-neutral erp-mono">{String(row.actor ?? row.username ?? row.module ?? row.createdAt ?? '')}</div>
                </div>
                <StatusBadge status={String(row.status ?? row.entityType ?? 'LOG')} />
              </div>
            ))}
          </div>
        )
      }
    />
  );
}
