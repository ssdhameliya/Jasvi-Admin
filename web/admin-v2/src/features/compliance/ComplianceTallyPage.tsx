import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ErpButton, ErpInput, StatusBadge } from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { KpiCardRow } from '../../components/erp/KpiCardRow';
import { useToast } from '../../components/erp/ToastProvider';
import { apiRequest, downloadAuthenticatedFile } from '../../core/api/httpClient';
import type { Gstr2bMetricsDto, Gstr2bRecordDto, Gstr3bSummaryDto } from '../../core/api/bankingTypes';
import { formatBusinessDate, formatInr } from '../../core/clock/businessClock';

type CompTab = 'GSTR2B' | 'GSTR3B' | 'GSTR1' | 'EWAY' | 'TALLY';

function defaultPeriod(): string {
  const now = new Date();
  return `${String(now.getMonth() + 1).padStart(2, '0')}${now.getFullYear()}`;
}

export function ComplianceTallyPage({ initialTab = 'GSTR2B' }: { initialTab?: CompTab }) {
  const [tab, setTab] = useState<CompTab>(initialTab);
  const [period, setPeriod] = useState(defaultPeriod);
  const { pushToast } = useToast();

  const gstr2bQ = useQuery({
    queryKey: ['gst', '2b', period],
    enabled: tab === 'GSTR2B' && Boolean(period),
    queryFn: async ({ signal }) => {
      const res = await apiRequest<Gstr2bRecordDto[]>(`/api/gst/reconciliation/${encodeURIComponent(period)}`, { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const gstr2bMetricsQ = useQuery({
    queryKey: ['gst', '2b-metrics', period],
    enabled: tab === 'GSTR2B' && Boolean(period),
    queryFn: async ({ signal }) => (await apiRequest<Gstr2bMetricsDto>(`/api/gst/metrics/${encodeURIComponent(period)}`, { signal })).data,
  });

  const gstr3bQ = useQuery({
    queryKey: ['gst', 'gstr3b', period],
    enabled: tab === 'GSTR3B' && Boolean(period),
    queryFn: async ({ signal }) => (await apiRequest<Gstr3bSummaryDto>(`/api/gst/gstr3b/${encodeURIComponent(period)}`, { signal })).data,
  });

  const gstr1Q = useQuery({
    queryKey: ['gst', 'gstr1', period],
    enabled: tab === 'GSTR1' && Boolean(period),
    queryFn: async ({ signal }) => (await apiRequest<unknown>(`/api/gst/gstr1/${encodeURIComponent(period)}`, { signal })).data,
  });

  const ewayQ = useQuery({
    queryKey: ['eway-bill'],
    enabled: tab === 'EWAY',
    queryFn: async ({ signal }) => {
      const res = await apiRequest<Record<string, unknown>[]>('/api/eway-bill', { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const tallyQ = useQuery({
    queryKey: ['tally', 'batches'],
    enabled: tab === 'TALLY',
    queryFn: async ({ signal }) => {
      const res = await apiRequest<Record<string, unknown>[]>('/api/tally-automation/batches', { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const postOffsetMut = useMutation({
    mutationFn: async () => apiRequest(`/api/gst/gstr3b/${encodeURIComponent(period)}/post-utilization`, { method: 'POST' }),
    onSuccess: () => pushToast({ tone: 'success', title: 'Monthly ITC Offset Posted to GL', body: period }),
    onError: (err) => pushToast({ tone: 'danger', title: 'Post Offset Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const m2b = gstr2bMetricsQ.data;

  return (
    <div className="erp-page-fullwidth">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="font-extrabold text-lg">
            {tab === 'GSTR2B' ? 'GSTR-2B ITC Reconciliation' : tab === 'GSTR3B' ? 'GSTR-3B Tax Set-Off' : tab === 'GSTR1' ? 'GSTR-1 Return' : tab === 'EWAY' ? 'E-Way Bill & E-Invoice' : 'Bill to Tally Batches'}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {(tab === 'GSTR2B' || tab === 'GSTR1' || tab === 'GSTR3B') ? (
            <div className="w-40">
              <ErpInput id="gst-per" aria-label="GST Period (MMYYYY)" value={period} placeholder="MMYYYY" onChange={(e) => setPeriod(e.target.value)} />
            </div>
          ) : null}
          {tab === 'GSTR1' ? (
            <ErpButton size="sm" roleVariant="export" icon="export" onClick={() => { void downloadAuthenticatedFile(`/api/gst/gstr1/${encodeURIComponent(period)}/json`, `gstr1-${period}.json`); }}>
              Export GSTR-1 JSON
            </ErpButton>
          ) : null}
          {tab === 'GSTR3B' ? (
            <ErpButton size="sm" roleVariant="save" icon="save" disabled={postOffsetMut.isPending} onClick={() => postOffsetMut.mutate()}>
              Post Monthly ITC Offset to GL
            </ErpButton>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {([
          ['GSTR2B', 'GSTR-2B ITC Recon'],
          ['GSTR3B', 'GSTR-3B Set-Off'],
          ['GSTR1', 'GSTR-1 Return'],
          ['EWAY', 'E-Way Bills'],
          ['TALLY', 'Bill to Tally Batches'],
        ] as const).map(([k, label]) => (
          <ErpButton key={k} roleVariant={tab === k ? 'primary' : 'ghost'} size="sm" onClick={() => setTab(k)}>
            {label}
          </ErpButton>
        ))}
      </div>

      <section className="erp-card p-4">
        {tab === 'GSTR2B' ? (
          <div className="space-y-3">
            <KpiCardRow items={[
              { id: 'el', label: 'Eligible ITC', value: formatInr(m2b?.eligibleItcAmount ?? 0), icon: 'approve', tone: 'success' },
              { id: 'rk', label: 'ITC at Risk', value: formatInr(m2b?.itcAtRiskAmount ?? 0), icon: 'warning', tone: 'danger' },
              { id: 'df', label: 'Discrepancies', value: String(m2b?.valueDiffCount ?? 0), icon: 'reconcile', tone: 'orange' },
              { id: 'mb', label: 'Missing in Books', value: String(m2b?.missingInBooksCount ?? 0), icon: 'purchase', tone: 'purple' },
              { id: 'mt', label: 'Matched', value: String(m2b?.matchedCount ?? 0), icon: 'tax', tone: 'primary' },
            ]} />
            <ErpDataTable
              data={gstr2bQ.data ?? []}
              columns={[
                { accessorKey: 'supplierGstin', header: 'Supplier GSTIN', cell: ({ row }) => <span className="erp-mono font-bold">{row.original.supplierGstin}</span> },
                { accessorKey: 'supplierTradeName', header: 'Supplier Name' },
                { accessorKey: 'invoiceNumber', header: 'Invoice No.' },
                { accessorKey: 'invoiceDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.invoiceDate) },
                { accessorKey: 'taxableValue', header: 'Taxable (₹)', cell: ({ row }) => formatInr(row.original.taxableValue ?? 0), meta: { align: 'right' } },
                { accessorKey: 'igstAmount', header: 'IGST (₹)', cell: ({ row }) => formatInr(row.original.igstAmount ?? 0), meta: { align: 'right' } },
                { accessorKey: 'cgstAmount', header: 'CGST (₹)', cell: ({ row }) => formatInr(row.original.cgstAmount ?? 0), meta: { align: 'right' } },
                { accessorKey: 'sgstAmount', header: 'SGST (₹)', cell: ({ row }) => formatInr(row.original.sgstAmount ?? 0), meta: { align: 'right' } },
                { accessorKey: 'matchStatus', header: 'Recon Status', cell: ({ row }) => <StatusBadge status={row.original.matchStatus ?? 'PENDING'} />, meta: { align: 'center' } },
              ]}
              emptyMessage={gstr2bQ.isLoading ? 'Loading GSTR-2B records...' : 'No GSTR-2B records for this period.'}
            />
          </div>
        ) : tab === 'GSTR3B' ? (
          <ErpDataTable
            data={(gstr3bQ.data?.taxHeads ?? []).map((t, i) => ({ ...t, id: i }))}
            columns={[
              { accessorKey: 'taxHead', header: 'Tax Head' },
              { accessorKey: 'outwardTaxLiability', header: 'Outward Tax Liability (₹)', cell: ({ row }) => formatInr(row.original.outwardTaxLiability ?? 0), meta: { align: 'right' } },
              { accessorKey: 'eligibleItcAvailable', header: 'Eligible ITC Available (₹)', cell: ({ row }) => formatInr(row.original.eligibleItcAvailable ?? 0), meta: { align: 'right' } },
              { accessorKey: 'itcConsumed', header: 'ITC Consumed (₹)', cell: ({ row }) => formatInr(row.original.itcConsumed ?? 0), meta: { align: 'right' } },
              { accessorKey: 'netCashPayable', header: 'Net Cash Payable (₹)', cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(row.original.netCashPayable ?? 0)}</span>, meta: { align: 'right' } },
            ]}
          />
        ) : tab === 'EWAY' ? (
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
            {JSON.stringify(gstr1Q.data ?? {}, null, 2)}
          </pre>
        )}
      </section>
    </div>
  );
}
