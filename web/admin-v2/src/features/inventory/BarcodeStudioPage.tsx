import { useState, type FormEvent } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ErpButton, ErpInput, FormField, StatusBadge } from '../../components/erp/ErpControls';
import { useToast } from '../../components/erp/ToastProvider';
import { WorkspaceSplitTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';

export function BarcodeStudioPage() {
  const [scanCode, setScanCode] = useState('');
  const [scanResult, setScanResult] = useState<string | null>(null);
  const { pushToast } = useToast();

  const itemsQuery = useQuery({
    queryKey: ['barcode', 'items'],
    queryFn: async ({ signal }) => (await apiRequest<Record<string, unknown>[]>('/api/barcode/items', { signal })).data ?? [],
  });

  const scansQuery = useQuery({
    queryKey: ['barcode', 'scans'],
    queryFn: async ({ signal }) => (await apiRequest<Record<string, unknown>[]>('/api/barcode/scans', { signal })).data ?? [],
  });

  const scanMut = useMutation({
    mutationFn: async () => apiRequest<unknown>('/api/barcode/scan', { method: 'POST', body: { barcode: scanCode.trim() } }),
    onSuccess: (res) => {
      setScanResult(JSON.stringify(res.data ?? {}, null, 2));
      pushToast({ tone: 'success', title: 'Barcode Scanned' });
      void scansQuery.refetch();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Scan Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  return (
    <WorkspaceSplitTemplate
      title="Barcode Studio & Scan Log"
      subtitle="Live barcode lookup and audit history via /api/barcode/*"
      icon="barcode"
      actions={<ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => { void itemsQuery.refetch(); void scansQuery.refetch(); }}>Refresh</ErpButton>}
      listPane={
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); if (scanCode.trim()) scanMut.mutate(); }}>
          <FormField label="Scan / Enter Barcode" icon="barcode" htmlFor="bc-in">
            <ErpInput id="bc-in" value={scanCode} onChange={(e) => setScanCode(e.target.value)} placeholder="Scan EAN / SKU..." />
          </FormField>
          <ErpButton type="submit" roleVariant="primary" className="w-full" icon="search" disabled={scanMut.isPending}>Lookup Barcode</ErpButton>
          {scanResult ? <div className="erp-card p-2 text-xs erp-mono break-all">{scanResult}</div> : null}
        </form>
      }
      editorPane={
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <strong className="text-sm">Barcoded Items</strong>
            <StatusBadge status={`${itemsQuery.data?.length ?? 0} ITEMS`} tone="indigo" />
          </div>
          <div className="space-y-1.5">
            {(itemsQuery.data ?? []).slice(0, 30).map((it, i) => (
              <div key={String(it.id ?? i)} className="erp-card p-2.5 flex items-center justify-between text-xs">
                <span className="font-bold">{String(it.itemName ?? it.name ?? it.itemCode ?? i)}</span>
                <span className="erp-mono erp-fg-primary">{String(it.barcode ?? '—')}</span>
              </div>
            ))}
          </div>
        </div>
      }
    />
  );
}
