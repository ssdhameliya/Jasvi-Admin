import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ErpButton, StatusBadge } from '../../components/erp/ErpControls';
import { WorkspaceSplitTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';

type BankTab = 'ACCOUNTS' | 'BRS' | 'IMPORTS' | 'RECON_2B';

export function BankingReconPage() {
  const [tab, setTab] = useState<BankTab>('ACCOUNTS');

  const accQ = useQuery({ queryKey: ['bank', 'accounts'], enabled: tab === 'ACCOUNTS', queryFn: async ({ signal }) => (await apiRequest<unknown>('/api/bank-statements/accounts/page', { signal })).data });
  const brsQ = useQuery({ queryKey: ['bank', 'brs'], enabled: tab === 'BRS', queryFn: async ({ signal }) => (await apiRequest<unknown>('/api/bank-statements/accounts/brs', { signal })).data });
  const impQ = useQuery({ queryKey: ['bank', 'imports'], enabled: tab === 'IMPORTS', queryFn: async ({ signal }) => (await apiRequest<Record<string, unknown>[]>('/api/bank-statements/imports', { signal })).data ?? [] });
  const recQ = useQuery({ queryKey: ['purchase-recon', 'metrics'], enabled: tab === 'RECON_2B', queryFn: async ({ signal }) => (await apiRequest<unknown>('/api/purchase-recon/metrics', { signal })).data });

  return (
    <WorkspaceSplitTemplate
      title="Banking, BRS & Purchase Recon (2B)"
      subtitle="Live reconciliation via /api/bank-statements/* and /api/purchase-recon/*"
      icon="bank"
      listPane={
        <div className="flex flex-col gap-1.5">
          {(
            [
              ['ACCOUNTS', 'Bank Accounts & Entries'],
              ['BRS', 'BRS Reconciliation'],
              ['IMPORTS', 'Statement Imports (incl. Kotak)'],
              ['RECON_2B', 'Purchase Recon (GSTR-2B)'],
            ] as const
          ).map(([k, label]) => (
            <ErpButton key={k} roleVariant={tab === k ? 'primary' : 'ghost'} size="sm" className="w-full justify-start" onClick={() => setTab(k)}>
              {label}
            </ErpButton>
          ))}
        </div>
      }
      editorPane={
        tab === 'IMPORTS' ? (
          <div className="space-y-2">
            {(impQ.data ?? []).map((row, idx) => (
              <div key={String(row.id ?? idx)} className="erp-card p-3 flex items-center justify-between text-xs">
                <div>
                  <div className="font-bold">{String(row.fileName ?? row.bankName ?? row.id ?? idx)}</div>
                  <div className="erp-fg-neutral erp-mono">{String(row.importDate ?? row.createdAt ?? '')}</div>
                </div>
                <StatusBadge status={String(row.status ?? 'IMPORTED')} tone="teal" />
              </div>
            ))}
          </div>
        ) : (
          <pre className="erp-mono text-xs whitespace-pre-wrap break-all m-0">
            {JSON.stringify(tab === 'ACCOUNTS' ? accQ.data : tab === 'BRS' ? brsQ.data : recQ.data ?? {}, null, 2)}
          </pre>
        )
      }
    />
  );
}
