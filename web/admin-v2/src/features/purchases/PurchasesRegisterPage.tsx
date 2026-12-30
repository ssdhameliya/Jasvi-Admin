import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu, type ActionMenuItem } from '../../components/erp/ActionMenu';
import {
  ErpButton,
  ErpDatePicker,
  ErpInput,
  ErpSelect,
  FormField,
  StatusBadge,
} from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { QuickDatePresetsBar } from '../../components/erp/FilterBars';
import { KpiCardRow, type KpiCardItem } from '../../components/erp/KpiCardRow';
import { useToast } from '../../components/erp/ToastProvider';
import { DocumentInspectionModal, ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { RegisterPageTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import { formatBusinessDate, formatInr, resolveDatePreset, type QuickDatePreset } from '../../core/clock/businessClock';
import { triggerCsvDownload } from '../../core/export/exportCsv';

export interface PurchaseLineDto {
  id?: number;
  itemCode?: string;
  itemName?: string;
  quantity?: number;
  rate?: number;
  discountPercent?: number;
  gstPercent?: number;
  totalAmount?: number;
}

export interface PurchaseDto {
  id: number;
  invoiceNo: string;
  invoiceDate?: string;
  supplier?: string;
  gstin?: string;
  gstType?: string;
  subtotal?: number;
  gstAmount?: number;
  totalAmount?: number;
  paidAmount?: number;
  paymentStatus?: string;
  documentStatus?: string;
  notes?: string;
  lines?: PurchaseLineDto[];
  rowVersion?: number;
}

interface PurchasePageDto {
  rows?: PurchaseDto[];
  totalRows?: number;
  filteredTotals?: { subtotal?: number; gst?: number; total?: number; paid?: number; balance?: number };
}

export function PurchasesRegisterPage({ onOpenEditor }: { onOpenEditor: (purchase?: PurchaseDto) => void }) {
  const [page, setPage] = useState(1);
  const [preset, setPreset] = useState<QuickDatePreset>('ALL');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [inspected, setInspected] = useState<PurchaseDto | null>(null);
  const [payDoc, setPayDoc] = useState<PurchaseDto | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState('BANK_TRANSFER');
  const [payRef, setPayRef] = useState('');
  const [payDate, setPayDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [rejectDoc, setRejectDoc] = useState<PurchaseDto | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const range = resolveDatePreset(preset);

  const queryUrl = useMemo(() => {
    const p = new URLSearchParams({
      page: String(Math.max(0, page - 1)),
      size: '25',
      includeSummary: 'true',
      includeCharts: 'false',
      includeOptions: 'false',
    });
    if (search.trim()) p.set('q', search.trim());
    if (statusFilter) p.set('paymentStatus', statusFilter);
    if (range.from) p.set('from', range.from);
    if (range.to) p.set('to', range.to);
    return `/api/operations/purchases/page?${p.toString()}`;
  }, [page, search, statusFilter, range.from, range.to]);

  const query = useQuery({
    queryKey: ['operations', 'purchases', queryUrl],
    queryFn: async ({ signal }) => (await apiRequest<PurchasePageDto>(queryUrl, { signal })).data,
  });

  const actionMut = useMutation({
    mutationFn: async (url: string) => apiRequest(url, { method: 'POST' }),
    onSuccess: (res) => {
      pushToast({ tone: res.staged ? 'warning' : 'success', title: res.staged ? 'Staged (HTTP 202)' : 'Purchase Updated', body: res.staged?.userMessage });
      setRejectDoc(null);
      setRejectReason('');
      setInspected(null);
      void qc.invalidateQueries({ queryKey: ['operations', 'purchases'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Action Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const payMut = useMutation({
    mutationFn: async () => {
      if (!payDoc) return;
      return apiRequest('/api/support/payments', {
        method: 'POST',
        body: {
          documentType: 'PURCHASE',
          documentId: payDoc.id,
          date: payDate,
          amount: Number(payAmount),
          mode: payMode,
          reference: payRef,
          notes: '',
          receivedFrom: payDoc.supplier ?? '',
          paymentType: 'PAYMENT',
        },
      });
    },
    onSuccess: (res) => {
      pushToast({ tone: res?.staged ? 'warning' : 'success', title: res?.staged ? 'Payment Staged (HTTP 202)' : 'Payment Recorded' });
      setPayDoc(null);
      setPayAmount('');
      setPayRef('');
      void qc.invalidateQueries({ queryKey: ['operations', 'purchases'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Payment Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const rows = query.data?.rows ?? [];
  const totals = query.data?.filteredTotals;
  const sumTotal = totals?.total ?? rows.reduce((s, r) => s + Number(r.totalAmount ?? 0), 0);
  const sumGst = totals?.gst ?? rows.reduce((s, r) => s + Number(r.gstAmount ?? 0), 0);
  const sumPaid = totals?.paid ?? rows.reduce((s, r) => s + Number(r.paidAmount ?? 0), 0);
  const sumDue = totals?.balance ?? Math.max(0, sumTotal - sumPaid);

  const kpis: KpiCardItem[] = [
    { id: 'tot', label: 'Purchase Value', value: formatInr(sumTotal), icon: 'purchase', tone: 'orange', sublabel: `${query.data?.totalRows ?? rows.length} bills` },
    { id: 'gst', label: 'Input GST', value: formatInr(sumGst), icon: 'tax', tone: 'warning' },
    { id: 'paid', label: 'Paid', value: formatInr(sumPaid), icon: 'payment', tone: 'success' },
    { id: 'due', label: 'Payable Due', value: formatInr(sumDue), icon: 'wallet', tone: 'danger' },
  ];

  const columns = useMemo<ColumnDef<PurchaseDto>[]>(
    () => [
      { accessorKey: 'invoiceNo', header: 'Bill #', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.invoiceNo}</span>, meta: { widthPercent: 16 } },
      { accessorKey: 'invoiceDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.invoiceDate), meta: { widthPercent: 11 } },
      { accessorKey: 'supplier', header: 'Supplier', meta: { widthPercent: 24 } },
      { id: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.paymentStatus ?? row.original.documentStatus ?? 'OPEN'} />, meta: { widthPercent: 13, align: 'center' } },
      { accessorKey: 'gstAmount', header: 'GST', cell: ({ row }) => <span className="erp-mono erp-fg-warning">{formatInr(row.original.gstAmount ?? 0)}</span>, meta: { widthPercent: 10, align: 'right' } },
      { accessorKey: 'totalAmount', header: 'Total', cell: ({ row }) => <span className="erp-mono erp-fg-orange font-bold">{formatInr(row.original.totalAmount ?? 0)}</span>, meta: { widthPercent: 11, align: 'right' } },
      {
        id: 'due',
        header: 'Due',
        cell: ({ row }) => <span className="erp-mono erp-fg-danger">{formatInr(Math.max(0, Number(row.original.totalAmount ?? 0) - Number(row.original.paidAmount ?? 0)))}</span>,
        meta: { widthPercent: 7, align: 'right' },
      },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => {
          const r = row.original;
          const items: ActionMenuItem[] = [
            { id: 'view', label: 'Inspect (5-Tab Modal)', icon: 'view', onSelect: () => setInspected(r) },
            { id: 'edit', label: 'Edit Bill', icon: 'edit', onSelect: () => onOpenEditor(r) },
            { id: 'pay', label: 'Record Payment', icon: 'payment', onSelect: () => { setPayAmount(Math.max(0, Number(r.totalAmount ?? 0) - Number(r.paidAmount ?? 0)).toFixed(2)); setPayDoc(r); } },
            { id: 'app', label: 'Approve (Checker)', icon: 'approve', dividerBefore: true, onSelect: () => actionMut.mutate(`/api/operations/purchases/approve?invoiceNo=${encodeURIComponent(r.invoiceNo)}`) },
            { id: 'rej', label: 'Reject (Checker)', icon: 'reject', onSelect: () => setRejectDoc(r) },
            { id: 'pdf', label: 'Official PDF', icon: 'pdf', dividerBefore: true, onSelect: () => window.open(`/api/documents/render?type=PURCHASE&id=${r.id}&format=PDF`, '_blank', 'noopener') },
            { id: 'cancel', label: 'Cancel Bill', icon: 'delete', dividerBefore: true, onSelect: () => actionMut.mutate(`/api/operations/purchases/cancel?invoiceNo=${encodeURIComponent(r.invoiceNo)}`) },
          ];
          return <ActionMenu items={items} />;
        },
        meta: { widthPercent: 8, align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  return (
    <>
      <RegisterPageTemplate
        title="Purchase Register"
        subtitle="Live server-paginated register wired to /api/operations/purchases/page"
        icon="purchase"
        actions={
          <div className="flex gap-2">
            <ErpButton roleVariant="create" size="sm" icon="create" onClick={() => onOpenEditor(undefined)}>New Purchase</ErpButton>
            <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void query.refetch()}>Refresh</ErpButton>
          </div>
        }
        kpis={query.isError ? <div className="erp-card p-4 erp-tone-danger text-sm font-semibold">Failed to load purchases.</div> : <KpiCardRow items={kpis} />}
        filters={
          <div className="space-y-2.5">
            <QuickDatePresetsBar value={preset} onChange={(p) => { setPreset(p); setPage(1); }} />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <ErpInput placeholder="Search bill no, supplier..." value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
              <ErpSelect value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
                <option value="">All Payment Statuses</option>
                <option value="PAID">PAID</option>
                <option value="PARTIAL">PARTIAL</option>
                <option value="UNPAID">UNPAID</option>
              </ErpSelect>
            </div>
          </div>
        }
        table={
          <ErpDataTable
            data={rows}
            columns={columns}
            page={page}
            pageSize={25}
            totalRows={query.data?.totalRows ?? rows.length}
            onPageChange={setPage}
            onExportCsv={() =>
              triggerCsvDownload(
                'purchase-register.csv',
                ['Bill', 'Date', 'Supplier', 'Status', 'GST', 'Total', 'Paid'],
                rows.map((r) => [r.invoiceNo, r.invoiceDate, r.supplier, r.paymentStatus, r.gstAmount, r.totalAmount, r.paidAmount])
              )
            }
            footerTotals={{ invoiceNo: 'Totals', gstAmount: <span className="erp-mono erp-fg-warning">{formatInr(sumGst)}</span>, totalAmount: <span className="erp-mono erp-fg-orange">{formatInr(sumTotal)}</span>, due: <span className="erp-mono erp-fg-danger">{formatInr(sumDue)}</span> }}
            emptyMessage={query.isLoading ? 'Loading purchases...' : 'No purchase bills found.'}
          />
        }
      />

      {inspected ? (
        <DocumentInspectionModal
          open
          docNumber={inspected.invoiceNo}
          partyName={`${inspected.supplier ?? '—'}${inspected.gstin ? ` • ${inspected.gstin}` : ''}`}
          status={inspected.paymentStatus ?? inspected.documentStatus ?? 'OPEN'}
          overviewCards={[
            { label: 'Total', value: formatInr(inspected.totalAmount ?? 0), tone: 'orange', icon: 'purchase' },
            { label: 'Subtotal', value: formatInr(inspected.subtotal ?? 0), tone: 'primary', icon: 'amount' },
            { label: 'Input GST', value: formatInr(inspected.gstAmount ?? 0), tone: 'warning', icon: 'tax' },
            { label: 'Due', value: formatInr(Math.max(0, Number(inspected.totalAmount ?? 0) - Number(inspected.paidAmount ?? 0))), tone: 'danger', icon: 'wallet' },
          ]}
          tabs={[
            { id: 'items', label: 'Items', icon: 'item', badge: inspected.lines?.length ?? 0, content: <p className="text-xs erp-fg-neutral m-0">{inspected.lines?.length ?? 0} line items linked.</p> },
            { id: 'payments', label: 'Payments', icon: 'payment', content: <p className="text-xs m-0">Paid: <strong>{formatInr(inspected.paidAmount ?? 0)}</strong></p> },
            { id: 'links', label: 'Linked Records', icon: 'link', content: <p className="text-xs erp-fg-neutral m-0">Bill ID #{inspected.id}</p> },
            { id: 'attachments', label: 'Attachments', icon: 'attachment', content: <p className="text-xs erp-fg-neutral m-0">Stored via /api/support/payments/&#123;id&#125;/attachment-file.</p> },
            { id: 'notes', label: 'Notes', icon: 'edit', content: <p className="text-xs m-0">{inspected.notes ?? '—'}</p> },
          ]}
          dockActions={[
            { id: 'app', label: 'Approve', icon: 'approve', roleVariant: 'approve', onClick: () => actionMut.mutate(`/api/operations/purchases/approve?invoiceNo=${encodeURIComponent(inspected.invoiceNo)}`) },
            { id: 'rej', label: 'Reject', icon: 'reject', roleVariant: 'reject', onClick: () => setRejectDoc(inspected) },
            { id: 'edit', label: 'Edit', icon: 'edit', roleVariant: 'edit', onClick: () => { setInspected(null); onOpenEditor(inspected); } },
            { id: 'close', label: 'Close', icon: 'cancel', roleVariant: 'ghost', onClick: () => setInspected(null) },
          ]}
          onClose={() => setInspected(null)}
        />
      ) : null}

      <ModalFrame open={Boolean(payDoc)} title={`Record Payment — ${payDoc?.invoiceNo ?? ''}`} icon="payment" onClose={() => setPayDoc(null)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); payMut.mutate(); }}>
          <FormField label="Date" icon="calendar" required htmlFor="pp-dt"><ErpDatePicker id="pp-dt" value={payDate} onChange={setPayDate} /></FormField>
          <FormField label="Amount (₹)" icon="amount" required htmlFor="pp-amt"><ErpInput id="pp-amt" type="number" step="0.01" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} /></FormField>
          <FormField label="Mode" icon="bank" htmlFor="pp-md">
            <ErpSelect id="pp-md" value={payMode} onChange={(e) => setPayMode(e.target.value)}>
              <option value="BANK_TRANSFER">Bank Transfer</option>
              <option value="UPI">UPI</option>
              <option value="CASH">Cash</option>
              <option value="CHEQUE">Cheque</option>
            </ErpSelect>
          </FormField>
          <FormField label="Reference / UTR" icon="tag" htmlFor="pp-ref"><ErpInput id="pp-ref" value={payRef} onChange={(e) => setPayRef(e.target.value)} /></FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setPayDoc(null)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" icon="save" disabled={payMut.isPending}>Save Payment</ErpButton>
          </div>
        </form>
      </ModalFrame>

      <ModalFrame open={Boolean(rejectDoc)} title={`Reject Bill — ${rejectDoc?.invoiceNo ?? ''}`} icon="reject" onClose={() => setRejectDoc(null)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); if (rejectDoc) actionMut.mutate(`/api/operations/purchases/reject?invoiceNo=${encodeURIComponent(rejectDoc.invoiceNo)}&reason=${encodeURIComponent(rejectReason)}`); }}>
          <FormField label="Reason" icon="edit" required htmlFor="pr-rsn"><ErpInput id="pr-rsn" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} /></FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setRejectDoc(null)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="reject" disabled={actionMut.isPending}>Confirm Reject</ErpButton>
          </div>
        </form>
      </ModalFrame>
    </>
  );
}
