import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ErpButton, StatusBadge } from '../../components/erp/ErpControls';
import { WorkspaceSplitTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';

type SaTab = 'CLIENTS' | 'REMOTE' | 'TELEMETRY';

export function SuperAdminPage() {
  const [tab, setTab] = useState<SaTab>('CLIENTS');

  const clientsQ = useQuery({
    queryKey: ['license', 'clients'],
    enabled: tab === 'CLIENTS',
    queryFn: async ({ signal }) => (await apiRequest<Record<string, unknown>[]>('/api/license/registry/clients', { signal })).data ?? [],
  });

  const remoteQ = useQuery({
    queryKey: ['remote-access', 'status'],
    enabled: tab === 'REMOTE',
    queryFn: async ({ signal }) => (await apiRequest<unknown>('/api/remote-access/status', { signal })).data,
  });

  const telQ = useQuery({
    queryKey: ['system', 'telemetry'],
    enabled: tab === 'TELEMETRY',
    queryFn: async ({ signal }) => (await apiRequest<unknown>('/api/system/telemetry', { signal })).data,
  });

  return (
    <WorkspaceSplitTemplate
      title="Super Admin Control Plane"
      subtitle="Client Registry, Licensing, Remote Access & OCI Telemetry (ROLE_SUPER_ADMIN)"
      icon="security"
      listPane={
        <div className="flex flex-col gap-1.5">
          <ErpButton roleVariant={tab === 'CLIENTS' ? 'primary' : 'ghost'} size="sm" className="w-full justify-start" onClick={() => setTab('CLIENTS')}>Client Registry</ErpButton>
          <ErpButton roleVariant={tab === 'REMOTE' ? 'primary' : 'ghost'} size="sm" className="w-full justify-start" onClick={() => setTab('REMOTE')}>Remote Access</ErpButton>
          <ErpButton roleVariant={tab === 'TELEMETRY' ? 'primary' : 'ghost'} size="sm" className="w-full justify-start" onClick={() => setTab('TELEMETRY')}>Server Telemetry</ErpButton>
        </div>
      }
      editorPane={
        tab === 'CLIENTS' ? (
          clientsQ.isError ? (
            <div className="erp-card p-3 erp-tone-warning text-xs font-semibold">Requires ROLE_SUPER_ADMIN authority to view Client Registry.</div>
          ) : (
            <div className="space-y-2">
              {(clientsQ.data ?? []).map((c, i) => (
                <div key={String(c.id ?? i)} className="erp-card p-3 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-bold">{String(c.companyName ?? c.name ?? `Client #${c.id ?? i}`)}</div>
                    <div className="erp-fg-neutral erp-mono">{String(c.machineId ?? c.licenseKey ?? '')}</div>
                  </div>
                  <StatusBadge status={String(c.status ?? 'ACTIVE')} />
                </div>
              ))}
            </div>
          )
        ) : (
          <pre className="erp-mono text-xs whitespace-pre-wrap break-all m-0">
            {JSON.stringify(tab === 'REMOTE' ? remoteQ.data : telQ.data ?? {}, null, 2)}
          </pre>
        )
      }
    />
  );
}
