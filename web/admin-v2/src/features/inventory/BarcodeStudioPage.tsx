import { useState, type FormEvent } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ErpButton, ErpInput, FormField, StatusBadge } from '../../components/erp/ErpControls';
import { useToast } from '../../components/erp/ToastProvider';
import { WorkspaceSplitTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import { formatBusinessDateTime } from '../../core/clock/businessClock';

interface BarcodeScanLog {
  id?: number;
  code?: string;
  scannedCode?: string;
  sourceScreen?: string;
  resolvedType?: string;
  resolvedLabel?: string;
  status?: string;
  scannedAt?: string;
  createdAt?: string;
}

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
    queryFn: async ({ signal }) => (await apiRequest<BarcodeScanLog[]>('/api/barcode/scans?limit=50', { signal })).data ?? [],
  });

  const scanMut = useMutation({
    mutationFn: async () =>
      apiRequest<unknown>('/api/barcode/scan', {
        method: 'POST',
        body: { code: scanCode.trim(), sourceScreen: 'BARCODE_STUDIO' },
      }),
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
        <div className="space-y-4">
          <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); if (scanCode.trim()) scanMut.mutate(); }}>
            <FormField label="Scan / Enter Barcode" icon="barcode" htmlFor="bc-in">
              <ErpInput id="bc-in" value={scanCode} onChange={(e) => setScanCode(e.target.value)} placeholder="Scan EAN / SKU..." />
            </FormField>
            <ErpButton type="submit" roleVariant="primary" className="w-full" icon="search" disabled={scanMut.isPending}>Lookup Barcode</ErpButton>
            {scanResult ? <div className="erp-card p-2 text-xs erp-mono break-all">{scanResult}</div> : null}
          </form>
          <div className="space-y-2 pt-2 border-t">
            <div className="flex items-center justify-between">
              <strong className="text-xs">Recent Scan Audit Log</strong>
              <StatusBadge status={`${scansQuery.data?.length ?? 0} SCANS`} tone="info" />
            </div>
            {(scansQuery.data ?? []).length === 0 ? (
              <p className="text-xs erp-fg-neutral m-0">No recent scans recorded.</p>
            ) : (
              <div className="space-y-1.5 max-h-72 overflow-y-auto">
                {(scansQuery.data ?? []).slice(0, 25).map((s, i) => (
                  <div key={String(s.id ?? i)} className="erp-card p-2 text-xs space-y-0.5">
                    <div className="flex justify-between gap-2">
                      <span className="erp-mono font-bold erp-fg-primary">{s.code ?? s.scannedCode ?? '—'}</span>
                      <StatusBadge status={s.status ?? s.resolvedType ?? 'LOGGED'} tone="neutral" />
                    </div>
                    <div className="erp-fg-neutral">
                      {s.resolvedLabel ? `${s.resolvedLabel} • ` : ''}
                      {s.sourceScreen ?? 'STUDIO'} • {formatBusinessDateTime(s.scannedAt ?? s.createdAt)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      }
      editorPane={
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <strong className="text-sm">Barcoded Items</strong>
            <StatusBadge status={`${itemsQuery.data?.length ?? 0} ITEMS`} tone="indigo" />
          </div>
          <div className="space-y-1.5">
            {(itemsQuery.data ?? []).slice(0, 50).map((it, i) => (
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
