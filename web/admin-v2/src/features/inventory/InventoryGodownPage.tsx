import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ErpButton, StatusBadge } from '../../components/erp/ErpControls';
import { useToast } from '../../components/erp/ToastProvider';
import { WorkspaceSplitTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';

type InvTab = 'WAREHOUSES' | 'STOCK' | 'BATCHES' | 'BOMS' | 'MFG';

export function InventoryGodownPage() {
  const [tab, setTab] = useState<InvTab>('WAREHOUSES');
  const { pushToast } = useToast();
  const qc = useQueryClient();

  const whQuery = useQuery({
    queryKey: ['inventory', 'warehouses'],
    queryFn: async ({ signal }) => (await apiRequest<Record<string, unknown>[]>('/api/inventory/warehouses', { signal })).data ?? [],
  });
  const stockQuery = useQuery({
    queryKey: ['inventory', 'godown-stock'],
    enabled: tab === 'STOCK',
    queryFn: async ({ signal }) => (await apiRequest<Record<string, unknown>[]>('/api/inventory/godown-stock', { signal })).data ?? [],
  });
  const batchQuery = useQuery({
    queryKey: ['inventory', 'batches'],
    enabled: tab === 'BATCHES',
    queryFn: async ({ signal }) => (await apiRequest<Record<string, unknown>[]>('/api/inventory/batches', { signal })).data ?? [],
  });
  const bomQuery = useQuery({
    queryKey: ['inventory', 'boms'],
    enabled: tab === 'BOMS',
    queryFn: async ({ signal }) => (await apiRequest<Record<string, unknown>[]>('/api/inventory/boms', { signal })).data ?? [],
  });
  const mfgQuery = useQuery({
    queryKey: ['inventory', 'mfg'],
    enabled: tab === 'MFG',
    queryFn: async ({ signal }) => (await apiRequest<Record<string, unknown>[]>('/api/inventory/manufacturing-journals', { signal })).data ?? [],
  });

  const quarantineMut = useMutation({
    mutationFn: async (id: string | number) => apiRequest(`/api/inventory/batches/${id}/toggle-quarantine`, { method: 'POST' }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Quarantine Status Toggled' });
      void qc.invalidateQueries({ queryKey: ['inventory', 'batches'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Toggle Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const syncStockMut = useMutation({
    mutationFn: async () => apiRequest('/api/inventory/godown-stock/sync-unassigned', { method: 'POST' }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Unassigned Godown Stock Synced' });
      void qc.invalidateQueries({ queryKey: ['inventory'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Sync Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const list =
    tab === 'WAREHOUSES' ? whQuery.data : tab === 'STOCK' ? stockQuery.data : tab === 'BATCHES' ? batchQuery.data : tab === 'BOMS' ? bomQuery.data : mfgQuery.data;

  return (
    <WorkspaceSplitTemplate
      title="Inventory, Godowns, Batches & BOM"
      subtitle="Live multi-godown & manufacturing views from /api/inventory/*"
      icon="warehouse"
      actions={
        <div className="flex gap-2">
          <ErpButton roleVariant="save" size="sm" icon="refresh" disabled={syncStockMut.isPending} onClick={() => syncStockMut.mutate()}>Sync Unassigned</ErpButton>
          <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void qc.invalidateQueries({ queryKey: ['inventory'] })}>Refresh</ErpButton>
        </div>
      }
      listPane={
        <div className="flex flex-col gap-1.5">
          {(
            [
              ['WAREHOUSES', 'Warehouses / Godowns'],
              ['STOCK', 'Godown Stock'],
              ['BATCHES', 'Batches & Quarantine'],
              ['BOMS', 'Bill of Materials'],
              ['MFG', 'Manufacturing Journals'],
            ] as const
          ).map(([k, label]) => (
            <ErpButton key={k} roleVariant={tab === k ? 'primary' : 'ghost'} size="sm" className="w-full justify-start" onClick={() => setTab(k)}>
              {label}
            </ErpButton>
          ))}
        </div>
      }
      editorPane={
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <strong className="text-sm">{tab}</strong>
            <StatusBadge status={`${list?.length ?? 0} RECORDS`} tone="teal" />
          </div>
          {(list ?? []).length === 0 ? (
            <p className="text-xs erp-fg-neutral m-0">No records returned for {tab}.</p>
          ) : (
            <div className="space-y-2">
              {(list ?? []).slice(0, 50).map((row, idx) => {
                const title = String(row.name ?? row.warehouseName ?? row.batchNo ?? row.bomCode ?? row.itemName ?? row.id ?? idx);
                const sub = String(row.code ?? row.itemCode ?? row.rackBin ?? row.status ?? '');
                return (
                  <div key={String(row.id ?? idx)} className="erp-card p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-bold">{title}</div>
                      {sub ? <div className="erp-fg-neutral erp-mono">{sub}</div> : null}
                    </div>
                    <div className="flex items-center gap-2">
                      {row.qty !== undefined || row.quantity !== undefined ? (
                        <StatusBadge status={`QTY ${String(row.qty ?? row.quantity)}`} tone="indigo" />
                      ) : null}
                      {tab === 'BATCHES' && row.id !== undefined ? (
                        <ErpButton roleVariant={row.quarantined ? 'approve' : 'warning'} size="sm" onClick={() => quarantineMut.mutate(row.id as string | number)}>
                          {row.quarantined ? 'Release' : 'Quarantine'}
                        </ErpButton>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      }
    />
  );
}
