import { useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu } from '../../../components/erp/ActionMenu';
import { ErpButton, ErpDatePicker, ErpInput, ErpSelect, StatusBadge } from '../../../components/erp/ErpControls';
import { ErpDataTable } from '../../../components/erp/ErpDataTable';
import { ExportMenu } from '../../../components/erp/ExportMenu';
import { KpiCardRow } from '../../../components/erp/KpiCardRow';
import { useToast } from '../../../components/erp/ToastProvider';
import { ModalFrame } from '../../../components/erp/dialogs/ErpModals';
import { apiRequest } from '../../../core/api/httpClient';
import type {
  AllocationDetailDto,
  DesktopAgingReport,
  DesktopAgingRow,
  SettlementHistoryDto,
} from '../../../core/api/financeTypes';
import { formatBusinessDate, formatInr, todayBusinessIso } from '../../../core/clock/businessClock';
import { triggerCsvDownload } from '../../../core/export/exportCsv';

export function AgingAnalysisView() {
  const [reportType, setReportType] = useState<'DEBTOR' | 'CREDITOR'>('DEBTOR');
  const [asOfDate, setAsOfDate] = useState(() => todayBusinessIso());
  const [search, setSearch] = useState('');
  const [riskFilter, setRiskFilter] = useState('');
  const [detailParty, setDetailParty] = useState<DesktopAgingRow | null>(null);
  const { pushToast } = useToast();

  const agingQ = useQuery({
    queryKey: ['fin', 'aging', reportType, asOfDate],
    queryFn: async ({ signal }) =>
      (await apiRequest<DesktopAgingReport>(`/api/financial/aging?type=${reportType}&asOfDate=${encodeURIComponent(asOfDate)}`, { signal })).data,
  });

  const remindMut = useMutation({
    mutationFn: async (partyId: number) => apiRequest(`/api/aging/remind/${partyId}`, { method: 'POST' }),
    onSuccess: () => pushToast({ tone: 'success', title: 'Payment Reminder Queued' }),
    onError: (err) => pushToast({ tone: 'danger', title: 'Reminder Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (agingQ.data?.rows ?? []).filter((r) => {
      if (riskFilter && (r.riskLevel ?? '').toUpperCase() !== riskFilter) return false;
      if (!q) return true;
      return `${r.partyName} ${r.phone ?? ''} ${r.email ?? ''}`.toLowerCase().includes(q);
    });
  }, [agingQ.data, search, riskFilter]);

  const cols = useMemo<ColumnDef<DesktopAgingRow & { id: number }>[]>(() => [
    { accessorKey: 'partyName', header: 'Party / Account Name', cell: ({ row }) => <span className="font-bold">{row.original.partyName}</span> },
    { accessorKey: 'totalOutstanding', header: 'Total Balance (₹)', cell: ({ row }) => <span className="erp-mono font-bold erp-fg-primary">{formatInr(row.original.totalOutstanding ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'bucket0To30', header: '0–30 Days (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-success">{formatInr(row.original.bucket0To30 ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'bucket31To60', header: '31–60 Days (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-warning">{formatInr(row.original.bucket31To60 ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'bucket61To90', header: '61–90 Days (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-orange">{formatInr(row.original.bucket61To90 ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'bucket90Plus', header: '90+ Days (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-danger">{formatInr(row.original.bucket90Plus ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'riskLevel', header: 'Risk Status', cell: ({ row }) => <StatusBadge status={row.original.riskLevel ?? 'NORMAL'} />, meta: { align: 'center' } },
    { accessorKey: 'lastRemindedAt', header: 'Last Reminder', cell: ({ row }) => row.original.lastRemindedAt ? formatBusinessDate(row.original.lastRemindedAt) : '—' },
    {
      id: 'actions',
      header: 'Actions',
      cell: ({ row }) => (
        <ActionMenu items={[
          { id: 'rem', label: 'Send Payment Reminder', icon: 'email', onSelect: () => remindMut.mutate(row.original.partyId) },
        ]} />
      ),
      meta: { align: 'center' },
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], []);

  const exportCsv = () =>
    triggerCsvDownload(`aging-${reportType.toLowerCase()}.csv`, ['Party', 'Total', '0-30', '31-60', '61-90', '90+', 'Risk'], rows.map((r) => [r.partyName, r.totalOutstanding, r.bucket0To30, r.bucket31To60, r.bucket61To90, r.bucket90Plus, r.riskLevel]));

  const rep = agingQ.data;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2">
          <ErpButton size="sm" roleVariant={reportType === 'DEBTOR' ? 'primary' : 'ghost'} onClick={() => setReportType('DEBTOR')}>Receivables (AR)</ErpButton>
          <ErpButton size="sm" roleVariant={reportType === 'CREDITOR' ? 'primary' : 'ghost'} onClick={() => setReportType('CREDITOR')}>Payables (AP)</ErpButton>
        </div>
        <div className="flex gap-2">
          <ErpDatePicker value={asOfDate} onChange={setAsOfDate} />
          <ExportMenu onExportExcel={exportCsv} />
        </div>
      </div>

      <KpiCardRow items={[
        { id: 'tot', label: 'Total Outstanding', value: formatInr(rep?.grandTotal ?? 0), icon: 'wallet', tone: 'primary', sublabel: `${rep?.totalParties ?? 0} parties` },
        { id: 'b1', label: 'Current (0–30 Days)', value: formatInr(rep?.grandBucket0To30 ?? 0), icon: 'approve', tone: 'success' },
        { id: 'b2', label: 'Overdue (31–60 Days)', value: formatInr(rep?.grandBucket31To60 ?? 0), icon: 'clock', tone: 'orange' },
        { id: 'b3', label: 'Critical (>60 Days)', value: formatInr((rep?.grandBucket61To90 ?? 0) + (rep?.grandBucket90Plus ?? 0)), icon: 'warning', tone: 'danger' },
      ]} />

      <div className="flex flex-wrap gap-2">
        <div className="flex-1 min-w-56"><ErpInput placeholder="Search party name, phone, email..." value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        <ErpSelect value={riskFilter} onChange={(e) => setRiskFilter(e.target.value)}>
          <option value="">All Risk Levels</option>
          {['NORMAL', 'LOW', 'MODERATE', 'HIGH', 'CRITICAL'].map((k) => <option key={k} value={k}>{k}</option>)}
        </ErpSelect>
      </div>

      <ErpDataTable data={rows.map((r) => ({ ...r, id: r.partyId }))} columns={cols} isLoading={rep === undefined} onRowClick={(r) => setDetailParty(r)} hideCsvButton onExportCsv={exportCsv} />

      <ModalFrame open={Boolean(detailParty)} title={detailParty?.partyName ?? 'Aging Details'} icon="clock" size="md" onClose={() => setDetailParty(null)}>
        {detailParty ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <div className="erp-card p-2"><div className="erp-fg-neutral">Total Outstanding</div><div className="erp-mono font-bold erp-fg-primary">{formatInr(detailParty.totalOutstanding ?? 0)}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">0–30 Days</div><div className="erp-mono erp-fg-success font-bold">{formatInr(detailParty.bucket0To30 ?? 0)}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">31–60 Days</div><div className="erp-mono erp-fg-warning font-bold">{formatInr(detailParty.bucket31To60 ?? 0)}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">61–90 Days</div><div className="erp-mono erp-fg-orange font-bold">{formatInr(detailParty.bucket61To90 ?? 0)}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">90+ Days</div><div className="erp-mono erp-fg-danger font-bold">{formatInr(detailParty.bucket90Plus ?? 0)}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Risk Level</div><div className="mt-1"><StatusBadge status={detailParty.riskLevel ?? 'NORMAL'} /></div></div>
            </div>
            <div className="flex justify-end gap-2">
              <ErpButton size="sm" roleVariant="primary" icon="email" onClick={() => { remindMut.mutate(detailParty.partyId); setDetailParty(null); }}>Send Payment Reminder</ErpButton>
              <ErpButton size="sm" roleVariant="ghost" onClick={() => setDetailParty(null)}>Close</ErpButton>
            </div>
          </div>
        ) : null}
      </ModalFrame>
    </div>
  );
}

export function SettlementsView() {
  const [settleType, setSettleType] = useState<'SALE' | 'PURCHASE'>('SALE');
  const [search, setSearch] = useState('');
  const [detailPayment, setDetailPayment] = useState<SettlementHistoryDto | null>(null);

  const histQ = useQuery({
    queryKey: ['settlements', 'history', settleType],
    queryFn: async ({ signal }) => {
      const res = await apiRequest<SettlementHistoryDto[]>(`/api/settlements/history?type=${settleType}`, { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const allocQ = useQuery({
    queryKey: ['settlements', 'alloc', detailPayment?.paymentId],
    enabled: Boolean(detailPayment),
    queryFn: async ({ signal }) => {
      const res = await apiRequest<AllocationDetailDto[]>(`/api/settlements/history/${detailPayment?.paymentId ?? 0}/allocations`, { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (histQ.data ?? []).filter((r) => !q || `${r.paymentReference ?? ''} ${r.partyName ?? ''} ${r.referenceNo ?? ''}`.toLowerCase().includes(q));
  }, [histQ.data, search]);

  const cols = useMemo<ColumnDef<SettlementHistoryDto & { id: number }>[]>(() => [
    { accessorKey: 'paymentReference', header: 'Payment Ref', cell: ({ row }) => <span className="erp-mono font-bold erp-fg-primary">{row.original.paymentReference || `#${row.original.paymentId}`}</span> },
    { accessorKey: 'paymentDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.paymentDate) },
    { accessorKey: 'partyName', header: 'Party', cell: ({ row }) => row.original.partyName || '—' },
    { accessorKey: 'settlementScope', header: 'Scope', cell: ({ row }) => <StatusBadge status={row.original.settlementScope ?? 'MULTI_BILL'} tone="indigo" />, meta: { align: 'center' } },
    { accessorKey: 'paymentMode', header: 'Mode' },
    { accessorKey: 'referenceNo', header: 'Ref / UTR', cell: ({ row }) => <span className="erp-mono">{row.original.referenceNo || '—'}</span> },
    { accessorKey: 'totalAmount', header: 'Total (₹)', cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(row.original.totalAmount ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'allocatedAmount', header: 'Allocated (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-success">{formatInr(row.original.allocatedAmount ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'unallocatedAmount', header: 'Advance Bal (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-warning">{formatInr(row.original.unallocatedAmount ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'billCount', header: 'Bills Settled', meta: { align: 'center' } },
    {
      id: 'actions',
      header: 'Actions',
      cell: ({ row }) => <ErpButton size="sm" roleVariant="view" icon="view" onClick={() => setDetailPayment(row.original)}>Allocations</ErpButton>,
      meta: { align: 'center' },
    },
  ], []);

  const totalCollected = rows.reduce((s, r) => s + Number(r.totalAmount ?? 0), 0);
  const totalAlloc = rows.reduce((s, r) => s + Number(r.allocatedAmount ?? 0), 0);
  const totalAdv = rows.reduce((s, r) => s + Number(r.unallocatedAmount ?? 0), 0);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2">
          <ErpButton size="sm" roleVariant={settleType === 'SALE' ? 'primary' : 'ghost'} onClick={() => setSettleType('SALE')}>Sales Receipts</ErpButton>
          <ErpButton size="sm" roleVariant={settleType === 'PURCHASE' ? 'primary' : 'ghost'} onClick={() => setSettleType('PURCHASE')}>Purchase Payments</ErpButton>
        </div>
        <div className="w-64"><ErpInput placeholder="Search payment ref, party, UTR..." value={search} onChange={(e) => setSearch(e.target.value)} /></div>
      </div>

      <KpiCardRow items={[
        { id: 'cnt', label: 'Posted Vouchers', value: String(rows.length), icon: 'payment', tone: 'primary' },
        { id: 'tot', label: 'Total Collected / Paid', value: formatInr(totalCollected), icon: 'amount', tone: 'success' },
        { id: 'all', label: 'Allocated to Bills', value: formatInr(totalAlloc), icon: 'approve', tone: 'teal' },
        { id: 'adv', label: 'Remaining Advance', value: formatInr(totalAdv), icon: 'wallet', tone: 'orange' },
      ]} />

      <ErpDataTable data={rows.map((r) => ({ ...r, id: r.paymentId }))} columns={cols} isLoading={histQ.isLoading} onRowClick={(r) => setDetailPayment(r)} />

      <ModalFrame open={Boolean(detailPayment)} size="lg" title={`Bill Allocations — ${detailPayment?.paymentReference ?? ''}`} subtitle={detailPayment?.partyName} icon="payment" onClose={() => setDetailPayment(null)}>
        <ErpDataTable
          data={(allocQ.data ?? []).map((a, i) => ({ ...a, id: `${a.documentId}-${i}` }))}
          columns={[
            { accessorKey: 'invoiceNo', header: 'Invoice No.' },
            { accessorKey: 'invoiceDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.invoiceDate) },
            { accessorKey: 'refType', header: 'Ref Type' },
            { accessorKey: 'billTotal', header: 'Bill Total', cell: ({ row }) => formatInr(row.original.billTotal ?? 0), meta: { align: 'right' } },
            { accessorKey: 'allocatedAmount', header: 'Allocated', cell: ({ row }) => <span className="erp-mono erp-fg-success font-bold">{formatInr(row.original.allocatedAmount ?? 0)}</span>, meta: { align: 'right' } },
            { accessorKey: 'remainingBalance', header: 'Remaining', cell: ({ row }) => formatInr(row.original.remainingBalance ?? 0), meta: { align: 'right' } },
          ]}
        />
      </ModalFrame>
    </div>
  );
}
