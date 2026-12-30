import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ErpButton, StatusBadge } from '../../components/erp/ErpControls';
import { WorkspaceSplitTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import { formatInr } from '../../core/clock/businessClock';

type FinTab = 'COA' | 'TB' | 'PNL' | 'BS' | 'AGING' | 'SETTLEMENTS';

export function FinancePage() {
  const [tab, setTab] = useState<FinTab>('COA');
  const [settleType, setSettleType] = useState<'SALE' | 'PURCHASE'>('SALE');

  const coaQ = useQuery({ queryKey: ['acc', 'accounts'], enabled: tab === 'COA', queryFn: async ({ signal }) => (await apiRequest<Record<string, unknown>[]>('/api/accounting/accounts', { signal })).data ?? [] });
  const tbQ = useQuery({ queryKey: ['acc', 'tb'], enabled: tab === 'TB', queryFn: async ({ signal }) => (await apiRequest<unknown>('/api/accounting/trial-balance', { signal })).data });
  const pnlQ = useQuery({ queryKey: ['fin', 'pnl'], enabled: tab === 'PNL', queryFn: async ({ signal }) => (await apiRequest<unknown>('/api/financial-statements/pnl', { signal })).data });
  const bsQ = useQuery({ queryKey: ['fin', 'bs'], enabled: tab === 'BS', queryFn: async ({ signal }) => (await apiRequest<unknown>('/api/financial-statements/balance-sheet', { signal })).data });
  const agingQ = useQuery({ queryKey: ['aging'], enabled: tab === 'AGING', queryFn: async ({ signal }) => (await apiRequest<unknown>('/api/aging', { signal })).data });
  const setQ = useQuery({ queryKey: ['settlements', 'history', settleType], enabled: tab === 'SETTLEMENTS', queryFn: async ({ signal }) => (await apiRequest<Record<string, unknown>[]>(`/api/settlements/history?type=${settleType}`, { signal })).data ?? [] });

  return (
    <WorkspaceSplitTemplate
      title="Finance, GL, Statements & Settlements"
      subtitle="Live accounting wired to /api/accounting, /api/financial-statements, /api/aging, and /api/settlements"
      icon="ledger"
      listPane={
        <div className="flex flex-col gap-1.5">
          {(
            [
              ['COA', 'Chart of Accounts'],
              ['TB', 'Trial Balance'],
              ['PNL', 'Profit & Loss'],
              ['BS', 'Balance Sheet'],
              ['AGING', 'AR / AP Aging'],
              ['SETTLEMENTS', 'Bill-by-Bill Settlements'],
            ] as const
          ).map(([k, label]) => (
            <ErpButton key={k} roleVariant={tab === k ? 'primary' : 'ghost'} size="sm" className="w-full justify-start" onClick={() => setTab(k)}>
              {label}
            </ErpButton>
          ))}
        </div>
      }
      editorPane={
        tab === 'COA' ? (
          <div className="space-y-2">
            {(coaQ.data ?? []).map((a, i) => (
              <div key={String(a.id ?? a.code ?? i)} className="erp-card p-3 flex items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-bold">{String(a.name ?? a.accountName ?? a.code)}</div>
                  <div className="erp-mono erp-fg-neutral">{String(a.code ?? a.accountCode ?? '')} • {String(a.accountType ?? a.groupName ?? '')}</div>
                </div>
                <strong className="erp-mono erp-fg-primary">{formatInr(Number(a.balance ?? a.currentBalance ?? 0))}</strong>
              </div>
            ))}
          </div>
        ) : tab === 'SETTLEMENTS' ? (
          <div className="space-y-2">
            <div className="flex gap-2">
              <ErpButton roleVariant={settleType === 'SALE' ? 'primary' : 'ghost'} size="sm" onClick={() => setSettleType('SALE')}>Sales</ErpButton>
              <ErpButton roleVariant={settleType === 'PURCHASE' ? 'primary' : 'ghost'} size="sm" onClick={() => setSettleType('PURCHASE')}>Purchases</ErpButton>
            </div>
            {(setQ.data ?? []).slice(0, 40).map((s, i) => (
              <div key={String(s.paymentId ?? s.id ?? i)} className="erp-card p-3 flex items-center justify-between text-xs gap-2">
                <div>
                  <div className="font-bold erp-mono">{String(s.paymentReference ?? s.referenceNo ?? s.invoiceNo ?? s.paymentId ?? i)}</div>
                  <div className="erp-fg-neutral">{String(s.paymentDate ?? '')} • {String(s.paymentMode ?? '')}</div>
                </div>
                <div className="flex items-center gap-2">
                  <strong className="erp-mono erp-fg-success">{formatInr(Number(s.totalAmount ?? s.allocatedAmount ?? 0))}</strong>
                  <StatusBadge status={String(s.settlementScope ?? s.status ?? 'ALLOCATED')} tone="success" />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <pre className="erp-mono text-xs whitespace-pre-wrap break-all m-0">
            {JSON.stringify(tab === 'TB' ? tbQ.data : tab === 'PNL' ? pnlQ.data : tab === 'BS' ? bsQ.data : agingQ.data ?? {}, null, 2)}
          </pre>
        )
      }
    />
  );
}
