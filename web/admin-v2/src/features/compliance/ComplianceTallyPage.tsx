import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ErpButton, ErpInput, FormField, StatusBadge } from '../../components/erp/ErpControls';
import { WorkspaceSplitTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';

type CompTab = 'GSTR1' | 'GSTR3B' | 'EWAY' | 'TALLY';

function defaultPeriod(): string {
  const now = new Date();
  return `${String(now.getMonth() + 1).padStart(2, '0')}${now.getFullYear()}`;
}

export function ComplianceTallyPage() {
  const [tab, setTab] = useState<CompTab>('GSTR1');
  const [period, setPeriod] = useState(defaultPeriod);

  const gstr1Q = useQuery({ queryKey: ['gst', 'gstr1', period], enabled: tab === 'GSTR1' && Boolean(period), queryFn: async ({ signal }) => (await apiRequest<unknown>(`/api/gst/gstr1/${encodeURIComponent(period)}`, { signal })).data });
  const gstr3bQ = useQuery({ queryKey: ['gst', 'gstr3b', period], enabled: tab === 'GSTR3B' && Boolean(period), queryFn: async ({ signal }) => (await apiRequest<unknown>(`/api/gst/gstr3b/${encodeURIComponent(period)}`, { signal })).data });
  const ewayQ = useQuery({ queryKey: ['eway-bill'], enabled: tab === 'EWAY', queryFn: async ({ signal }) => (await apiRequest<Record<string, unknown>[]>('/api/eway-bill', { signal })).data ?? [] });
  const tallyQ = useQuery({ queryKey: ['tally', 'batches'], enabled: tab === 'TALLY', queryFn: async ({ signal }) => (await apiRequest<Record<string, unknown>[]>('/api/tally-automation/batches', { signal })).data ?? [] });

  return (
    <WorkspaceSplitTemplate
      title="GST, E-Way Bill & Bill to Tally"
      subtitle="Live statutory compliance via /api/gst/*, /api/eway-bill/*, and /api/tally-automation/*"
      icon="tax"
      listPane={
        <div className="flex flex-col gap-1.5">
          {(
            [
              ['GSTR1', 'GSTR-1 Return'],
              ['GSTR3B', 'GSTR-3B Summary'],
              ['EWAY', 'E-Way Bills'],
              ['TALLY', 'Bill to Tally Batches'],
            ] as const
          ).map(([k, label]) => (
            <ErpButton key={k} roleVariant={tab === k ? 'primary' : 'ghost'} size="sm" className="w-full justify-start" onClick={() => setTab(k)}>
              {label}
            </ErpButton>
          ))}
          {(tab === 'GSTR1' || tab === 'GSTR3B') ? (
            <div className="pt-2">
              <FormField label="GST Period (MMYYYY)" icon="calendar" htmlFor="gst-per">
                <ErpInput id="gst-per" value={period} onChange={(e) => setPeriod(e.target.value)} />
              </FormField>
            </div>
          ) : null}
        </div>
      }
      editorPane={
        tab === 'EWAY' ? (
          <div className="space-y-2">
            {(ewayQ.data ?? []).map((row, i) => (
              <div key={String(row.id ?? i)} className="erp-card p-3 flex items-center justify-between text-xs">
                <span className="erp-mono font-bold">{String(row.ewayBillNo ?? row.docNo ?? row.id ?? i)}</span>
                <StatusBadge status={String(row.status ?? 'ACTIVE')} />
              </div>
            ))}
          </div>
        ) : tab === 'TALLY' ? (
          <div className="space-y-2">
            {(tallyQ.data ?? []).map((row, i) => (
              <div key={String(row.id ?? i)} className="erp-card p-3 flex items-center justify-between text-xs">
                <div>
                  <div className="font-bold">{String(row.batchName ?? row.name ?? `Batch #${row.id ?? i}`)}</div>
                  <div className="erp-fg-neutral erp-mono">{String(row.clientName ?? row.status ?? '')}</div>
                </div>
                <StatusBadge status={String(row.status ?? 'OPEN')} tone="indigo" />
              </div>
            ))}
          </div>
        ) : (
          <pre className="erp-mono text-xs whitespace-pre-wrap break-all m-0">
            {JSON.stringify(tab === 'GSTR1' ? gstr1Q.data : gstr3bQ.data ?? {}, null, 2)}
          </pre>
        )
      }
    />
  );
}
