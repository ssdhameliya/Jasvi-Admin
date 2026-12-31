import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ErpButton, ErpInput, StatusBadge } from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { ExportMenu } from '../../components/erp/ExportMenu';
import { KpiCardRow } from '../../components/erp/KpiCardRow';
import { useToast } from '../../components/erp/ToastProvider';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { PostingFlowModal } from '../sales/components/PostingFlowModal';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import { apiRequest, downloadAuthenticatedFile } from '../../core/api/httpClient';
import type { Gstr2bMetricsDto, Gstr2bRecordDto, Gstr3bSummaryDto } from '../../core/api/bankingTypes';
import { formatBusinessDate, formatBusinessDateTime, formatInr, todayBusinessIso } from '../../core/clock/businessClock';
import { triggerCsvDownload } from '../../core/export/exportCsv';

type CompTab = 'GSTR2B' | 'GSTR3B' | 'GSTR1' | 'EWAY' | 'TALLY';
type Gstr1Sub = 'B2B' | 'B2CS' | 'CDNR' | 'HSN' | 'DOCS';

function defaultPeriod(): string {
  const iso = todayBusinessIso();
  const [y, m] = iso.split('-');
  return `${m ?? '01'}${y ?? '2026'}`;
}

export function ComplianceTallyPage({ initialTab = 'GSTR2B' }: { initialTab?: CompTab }) {
  const [tab, setTab] = useState<CompTab>(initialTab);
  const [gstr1Sub, setGstr1Sub] = useState<Gstr1Sub>('B2B');
  const [period, setPeriod] = useState(defaultPeriod);
  const [inspected2b, setInspected2b] = useState<Gstr2bRecordDto | null>(null);
  const [postingDoc, setPostingDoc] = useState<{ type: string; no: string } | null>(null);
  const { pushToast } = useToast();
  const { pending, consumeForView, openDeepLink } = useDeepLink();

  useEffect(() => {
    const dl = consumeForView('eway-bill') ?? consumeForView('gst-compliance') ?? consumeForView('compliance') ?? consumeForView('tally-batches');
    if (!dl) return;
    if (dl.view === 'eway-bill') setTab('EWAY');
    else if (dl.view === 'tally-batches') setTab('TALLY');
    else if (dl.view === 'gst-compliance' || dl.view === 'compliance') setTab('GSTR2B');
    if (dl.reference && (dl.reference.startsWith('IN/') || dl.reference.startsWith('PU/'))) {
      setPostingDoc({ type: dl.reference.startsWith('PU/') ? 'PURCHASE' : 'SALE', no: dl.reference });
    }
  }, [pending, consumeForView]);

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
          <ErpButton size="sm" roleVariant="secondary" icon="sales" onClick={() => openDeepLink({ moduleKey: 'CREDIT_NOTE', reference: '', source: 'GST Compliance' })}>
            Credit Notes
          </ErpButton>
          <ErpButton size="sm" roleVariant="secondary" icon="purchase" onClick={() => openDeepLink({ moduleKey: 'DEBIT_NOTE', reference: '', source: 'GST Compliance' })}>
            Debit Notes
          </ErpButton>
          <ExportMenu
            onExportExcel={() => {
              if (tab === 'GSTR2B') {
                triggerCsvDownload(`gstr2b-${period}.csv`, ['GSTIN', 'Supplier', 'Invoice', 'Date', 'Taxable', 'Status'], (gstr2bQ.data ?? []).map((r) => [r.supplierGstin, r.supplierTradeName ?? '', r.invoiceNumber, r.invoiceDate ?? '', r.taxableValue ?? 0, r.matchStatus ?? '']));
              } else if (tab === 'EWAY') {
                triggerCsvDownload('eway-bills.csv', ['ID', 'E-Way No', 'Party', 'Status'], (ewayQ.data ?? []).map((r) => [String(r.id ?? ''), String(r.ewayBillNo ?? ''), String(r.toPartyName ?? ''), String(r.status ?? '')]));
              } else if (tab === 'TALLY') {
                triggerCsvDownload('tally-batches.csv', ['Batch Ref', 'Status', 'Count'], (tallyQ.data ?? []).map((r) => [String(r.batchReference ?? ''), String(r.status ?? ''), String(r.recordCount ?? '')]));
              } else {
                void downloadAuthenticatedFile(`/api/gst/gstr1/${encodeURIComponent(period)}/json`, `gstr1-${period}.json`);
              }
            }}
          />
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
              isLoading={gstr2bQ.isLoading}
              onRowClick={(r) => setInspected2b(r)}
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
              emptyMessage="No GSTR-2B records for this period."
            />
            <ModalFrame open={Boolean(inspected2b)} title={`GSTR-2B — ${inspected2b?.invoiceNumber ?? ''}`} subtitle={inspected2b?.supplierTradeName} icon="tax" size="md" onClose={() => setInspected2b(null)}>
              {inspected2b ? (
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="erp-card p-2"><div className="erp-fg-neutral">Supplier GSTIN</div><div className="erp-mono font-bold">{inspected2b.supplierGstin}</div></div>
                  <div className="erp-card p-2"><div className="erp-fg-neutral">Status</div><div><StatusBadge status={inspected2b.matchStatus ?? 'PENDING'} /></div></div>
                  <div className="erp-card p-2"><div className="erp-fg-neutral">Taxable</div><div className="erp-mono font-bold">{formatInr(inspected2b.taxableValue ?? 0)}</div></div>
                  <div className="erp-card p-2"><div className="erp-fg-neutral">Total GST</div><div className="erp-mono font-bold">{formatInr((inspected2b.igstAmount ?? 0) + (inspected2b.cgstAmount ?? 0) + (inspected2b.sgstAmount ?? 0))}</div></div>
                </div>
              ) : null}
            </ModalFrame>
          </div>
        ) : tab === 'GSTR3B' ? (() => {
          const g = gstr3bQ.data;
          const taxRows = g
            ? [
                {
                  id: 'igst',
                  taxHead: 'IGST',
                  outwardTaxLiability: Number(g.outwardIgst ?? 0),
                  eligibleItcAvailable: Number(g.itcAvailableIgst ?? 0),
                  itcConsumed: Number(g.itcSetOffIgst ?? 0),
                  itcReversed: Number(g.itcReversedIgst ?? 0),
                  netCashPayable: Number(g.netPayableIgst ?? 0),
                },
                {
                  id: 'cgst',
                  taxHead: 'CGST',
                  outwardTaxLiability: Number(g.outwardCgst ?? 0),
                  eligibleItcAvailable: Number(g.itcAvailableCgst ?? 0),
                  itcConsumed: Number(g.itcSetOffCgst ?? 0),
                  itcReversed: Number(g.itcReversedCgst ?? 0),
                  netCashPayable: Number(g.netPayableCgst ?? 0),
                },
                {
                  id: 'sgst',
                  taxHead: 'SGST',
                  outwardTaxLiability: Number(g.outwardSgst ?? 0),
                  eligibleItcAvailable: Number(g.itcAvailableSgst ?? 0),
                  itcConsumed: Number(g.itcSetOffSgst ?? 0),
                  itcReversed: Number(g.itcReversedSgst ?? 0),
                  netCashPayable: Number(g.netPayableSgst ?? 0),
                },
              ]
            : [];
          return (
            <div className="space-y-3">
              <KpiCardRow items={[
                { id: '3b-out', label: 'Outward Taxable', value: formatInr(g?.outwardTaxable ?? 0), icon: 'sales', tone: 'primary' },
                { id: '3b-rcm', label: 'RCM Tax', value: formatInr(g?.rcmTax ?? 0), icon: 'tax', tone: 'warning' },
                { id: '3b-net', label: 'Net Cash Payable', value: formatInr(g?.totalNetCashPayable ?? 0), icon: 'wallet', tone: 'danger' },
              ]} />
              <ErpDataTable
                data={taxRows}
                isLoading={gstr3bQ.isLoading}
                columns={[
                  { accessorKey: 'taxHead', header: 'Tax Head', cell: ({ row }) => <span className="font-bold">{row.original.taxHead}</span> },
                  { accessorKey: 'outwardTaxLiability', header: 'Outward Tax Liability (₹)', cell: ({ row }) => formatInr(row.original.outwardTaxLiability), meta: { align: 'right' } },
                  { accessorKey: 'eligibleItcAvailable', header: 'Eligible ITC Available (₹)', cell: ({ row }) => formatInr(row.original.eligibleItcAvailable), meta: { align: 'right' } },
                  { accessorKey: 'itcReversed', header: 'ITC Reversed (₹)', cell: ({ row }) => formatInr(row.original.itcReversed), meta: { align: 'right' } },
                  { accessorKey: 'itcConsumed', header: 'ITC Set-Off (₹)', cell: ({ row }) => formatInr(row.original.itcConsumed), meta: { align: 'right' } },
                  { accessorKey: 'netCashPayable', header: 'Net Cash Payable (₹)', cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(row.original.netCashPayable)}</span>, meta: { align: 'right' } },
                ]}
                emptyMessage="No GSTR-3B summary for this period."
              />
            </div>
          );
        })() : tab === 'EWAY' ? (
          <div className="space-y-3">
            <KpiCardRow items={[
              { id: 'ew-t', label: 'Total E-Way Bills', value: String((ewayQ.data ?? []).length), icon: 'challan', tone: 'primary' },
              { id: 'ew-a', label: 'Active In-Transit', value: String((ewayQ.data ?? []).filter((r) => String(r.status ?? '').toUpperCase().includes('ACTIVE')).length), icon: 'approve', tone: 'success' },
              { id: 'ew-p', label: 'Pending Generation', value: String((ewayQ.data ?? []).filter((r) => String(r.status ?? '').toUpperCase().includes('PENDING')).length), icon: 'clock', tone: 'warning' },
              { id: 'ew-v', label: 'Consignment Value', value: formatInr((ewayQ.data ?? []).reduce((s, r) => s + Number(r.totalValue ?? 0), 0)), icon: 'amount', tone: 'purple' },
            ]} />
            <ErpDataTable
              data={(ewayQ.data ?? []).map((r, i) => ({ ...(r as Record<string, unknown>), id: String(r.id ?? r.ewayBillNo ?? i) }))}
              isLoading={ewayQ.isLoading}
              columns={[
                { accessorKey: 'ewayBillNo', header: 'E-Way Bill No.', cell: ({ row }) => { const o = row.original as Record<string, unknown>; return <span className="erp-mono font-bold erp-fg-primary">{String(o.ewayBillNo ?? o.docNo ?? '—')}</span>; } },
                { accessorKey: 'ewayBillDate', header: 'EWB Date', cell: ({ row }) => { const o = row.original as Record<string, unknown>; return formatBusinessDate(String(o.ewayBillDate ?? '')); } },
                { accessorKey: 'docNo', header: 'Invoice / Doc No.', cell: ({ row }) => { const o = row.original as Record<string, unknown>; return <span className="erp-mono">{String(o.docNo ?? o.invoiceNo ?? '—')}</span>; } },
                { accessorKey: 'toPartyName', header: 'Party Name', cell: ({ row }) => { const o = row.original as Record<string, unknown>; return String(o.toPartyName ?? o.partyName ?? o.customerName ?? '—'); } },
                { accessorKey: 'vehicleNo', header: 'Vehicle No.', cell: ({ row }) => { const o = row.original as Record<string, unknown>; return <span className="erp-mono">{String(o.vehicleNo ?? '—')}</span>; } },
                { accessorKey: 'actualDistKm', header: 'Distance (km)', meta: { align: 'right' }, cell: ({ row }) => { const o = row.original as Record<string, unknown>; return String(o.actualDistKm ?? '—'); } },
                { accessorKey: 'totalValue', header: 'Value (₹)', meta: { align: 'right' }, cell: ({ row }) => { const o = row.original as Record<string, unknown>; return <span className="erp-mono">{formatInr(Number(o.totalValue ?? 0))}</span>; } },
                { accessorKey: 'validUntil', header: 'Valid Upto', cell: ({ row }) => { const o = row.original as Record<string, unknown>; const v = o.validUntil ?? o.validUpto; return v ? formatBusinessDate(String(v)) : '—'; } },
                { accessorKey: 'status', header: 'Status', cell: ({ row }) => { const o = row.original as Record<string, unknown>; return <StatusBadge status={String(o.status ?? 'ACTIVE')} />; }, meta: { align: 'center' } },
              ]}
              emptyMessage="No E-Way Bills found."
            />
          </div>
        ) : tab === 'TALLY' ? (
          <ErpDataTable
            data={(tallyQ.data ?? []).map((r, i) => ({ ...(r as Record<string, unknown>), id: String(r.id ?? i) }))}
            isLoading={tallyQ.isLoading}
            columns={[
              { accessorKey: 'batchReference', header: 'Batch / Reference', cell: ({ row }) => { const o = row.original as Record<string, unknown>; return <span className="font-bold erp-fg-primary">{String(o.batchReference ?? o.batchName ?? o.name ?? `Batch #${o.id}`)}</span>; } },
              { accessorKey: 'clientName', header: 'Client Profile', cell: ({ row }) => { const o = row.original as Record<string, unknown>; return String(o.clientName ?? '—'); } },
              { accessorKey: 'totalFiles', header: 'Files', meta: { align: 'right' }, cell: ({ row }) => { const o = row.original as Record<string, unknown>; return String(o.totalFiles ?? o.voucherCount ?? '—'); } },
              { accessorKey: 'processedCount', header: 'Processed', meta: { align: 'right' }, cell: ({ row }) => { const o = row.original as Record<string, unknown>; return String(o.processedCount ?? '—'); } },
              { accessorKey: 'createdAt', header: 'Created', cell: ({ row }) => { const o = row.original as Record<string, unknown>; return o.createdAt ? formatBusinessDateTime(new Date(String(o.createdAt))) : '—'; } },
              { accessorKey: 'status', header: 'Status', cell: ({ row }) => { const o = row.original as Record<string, unknown>; return <StatusBadge status={String(o.status ?? 'OPEN')} />; }, meta: { align: 'center' } },
            ]}
            emptyMessage="No Tally batches found."
          />
        ) : (() => {
          const payload = (gstr1Q.data ?? {}) as Record<string, unknown>;
          const listFor = (keys: string[]): Record<string, unknown>[] => {
            for (const k of keys) {
              if (Array.isArray(payload[k])) return payload[k] as Record<string, unknown>[];
            }
            return [];
          };
          const flattenNested = (parties: Record<string, unknown>[], childKey: string): Record<string, unknown>[] => {
            const out: Record<string, unknown>[] = [];
            for (const party of parties) {
              const children = Array.isArray(party[childKey]) ? (party[childKey] as Record<string, unknown>[]) : [];
              if (children.length === 0) {
                out.push({ ctin: party.ctin, partyName: party.partyName });
              } else {
                for (const c of children) {
                  out.push({ ctin: party.ctin, partyName: party.partyName, ...c });
                }
              }
            }
            return out;
          };
          const rows =
            gstr1Sub === 'B2B' ? flattenNested(listFor(['b2b', 'b2bInvoices']), 'inv')
              : gstr1Sub === 'B2CS' ? listFor(['b2cs', 'b2cSmall'])
              : gstr1Sub === 'CDNR' ? flattenNested(listFor(['cdnr', 'creditDebitNotes']), 'nt')
              : gstr1Sub === 'HSN' ? listFor(['hsn', 'hsnSummary'])
              : listFor(['documents', 'doc_issue', 'documentsIssued', 'docs']);
          const cols = rows.length > 0
            ? Object.keys(rows[0] ?? {}).filter((k) => k !== 'itms').slice(0, 10).map((k) => ({ accessorKey: k, header: k.replace(/_/g, ' ') }))
            : [{ accessorKey: 'info', header: 'Details' }];
          return (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {([
                  ['B2B', 'Table 4: B2B'],
                  ['B2CS', 'Table 7: B2C Small'],
                  ['CDNR', 'Table 9B: CDNR'],
                  ['HSN', 'Table 12: HSN'],
                  ['DOCS', 'Table 13: Docs'],
                ] as const).map(([k, lbl]) => (
                  <ErpButton key={k} size="sm" roleVariant={gstr1Sub === k ? 'primary' : 'ghost'} onClick={() => setGstr1Sub(k)}>{lbl}</ErpButton>
                ))}
              </div>
              <ErpDataTable
                data={rows.map((r, i) => ({ ...r, id: i }))}
                isLoading={gstr1Q.isLoading}
                columns={cols}
                emptyMessage={`No GSTR-1 ${gstr1Sub} records for period ${period}.`}
              />
            </div>
          );
        })()}
      </section>
      {postingDoc ? <PostingFlowModal open docType={postingDoc.type} docNo={postingDoc.no} onClose={() => setPostingDoc(null)} /> : null}
    </div>
  );
}
