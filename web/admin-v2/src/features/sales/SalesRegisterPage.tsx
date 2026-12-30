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
import {
  formatBusinessDate,
  formatInr,
  resolveDatePreset,
  type QuickDatePreset,
} from '../../core/clock/businessClock';
import { triggerCsvDownload } from '../../core/export/exportCsv';

export interface SaleLineDto {
  id?: number;
  itemCode?: string;
  itemName?: string;
  hsnCode?: string;
  quantity?: number;
  rate?: number;
  discountPercent?: number;
  gstPercent?: number;
  totalAmount?: number;
}

export interface SaleDto {
  id: number;
  invoiceNo: string;
  invoiceDate?: string;
  customer?: string;
  gstin?: string;
  gstType?: string;
  subtotal?: number;
  discountAmount?: number;
  gstAmount?: number;
  totalAmount?: number;
  paidAmount?: number;
  paymentStatus?: string;
  documentStatus?: string;
  emailSent?: boolean;
  whatsappSent?: boolean;
  transporter?: string;
  vehicleNumber?: string;
  ewayBillNo?: string;
  notes?: string;
  lines?: SaleLineDto[];
  rowVersion?: number;
}

interface SalePageDto {
  rows?: SaleDto[];
  page?: number;
  size?: number;
  totalRows?: number;
  totalPages?: number;
  filteredTotals?: { subtotal?: number; gst?: number; total?: number; paid?: number; balance?: number };
  metrics?: { totalInvoices?: number; paidInvoices?: number; pendingInvoices?: number; overdueInvoices?: number };
}

export function SalesRegisterPage({ onOpenEditor }: { onOpenEditor: (sale?: SaleDto) => void }) {
  const [page, setPage] = useState(1); // 1-based UI, 0-based API
  const [preset, setPreset] = useState<QuickDatePreset>('ALL');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [inspected, setInspected] = useState<SaleDto | null>(null);
  const [paymentSale, setPaymentSale] = useState<SaleDto | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState('BANK_TRANSFER');
  const [payRef, setPayRef] = useState('');
  const [payDate, setPayDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [rejectSale, setRejectSale] = useState<SaleDto | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const { pushToast } = useToast();
  const qc = useQueryClient();

  const range = resolveDatePreset(preset);
  const queryUrl = useMemo(() => {
    const params = new URLSearchParams({
      page: String(Math.max(0, page - 1)),
      size: '25',
      includeSummary: 'true',
      includeCharts: 'false',
      includeOptions: 'false',
    });
    if (search.trim()) params.set('q', search.trim());
    if (statusFilter) params.set('paymentStatus', statusFilter);
    if (range.from) params.set('from', range.from);
    if (range.to) params.set('to', range.to);
    return `/api/operations/sales/page?${params.toString()}`;
  }, [page, search, statusFilter, range.from, range.to]);

  const salesQuery = useQuery({
    queryKey: ['operations', 'sales', queryUrl],
    queryFn: async ({ signal }) => (await apiRequest<SalePageDto>(queryUrl, { signal })).data,
  });

  const actionMut = useMutation({
    mutationFn: async ({ url, method, body }: { url: string; method: 'POST' | 'DELETE'; body?: unknown }) =>
      apiRequest(url, { method, body }),
    onSuccess: (res) => {
      pushToast({
        tone: res.staged ? 'warning' : 'success',
        title: res.staged ? 'Sent for Approval (HTTP 202)' : 'Action Completed',
        body: res.staged?.userMessage,
      });
      setRejectSale(null);
      setRejectReason('');
      setInspected(null);
      void qc.invalidateQueries({ queryKey: ['operations', 'sales'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Action Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const paymentMut = useMutation({
    mutationFn: async () => {
      if (!paymentSale) return;
      return apiRequest('/api/support/payments', {
        method: 'POST',
        body: {
          documentType: 'SALE',
          documentId: paymentSale.id,
          date: payDate,
          amount: Number(payAmount),
          mode: payMode,
          reference: payRef,
          notes: '',
          receivedFrom: paymentSale.customer ?? '',
          paymentType: 'RECEIPT',
        },
      });
    },
    onSuccess: (res) => {
      pushToast({
        tone: res?.staged ? 'warning' : 'success',
        title: res?.staged ? 'Payment Staged (HTTP 202)' : 'Payment Recorded',
        body: res?.staged?.userMessage,
      });
      setPaymentSale(null);
      setPayAmount('');
      setPayRef('');
      void qc.invalidateQueries({ queryKey: ['operations', 'sales'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Payment Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const buildRowActions = (row: SaleDto): readonly ActionMenuItem[] => [
    { id: 'view', label: 'Inspect (5-Tab Modal)', icon: 'view', onSelect: () => setInspected(row) },
    { id: 'edit', label: 'Edit Invoice', icon: 'edit', onSelect: () => onOpenEditor(row) },
    {
      id: 'payment',
      label: 'Record Payment',
      icon: 'payment',
      onSelect: () => {
        const due = Math.max(0, Number(row.totalAmount ?? 0) - Number(row.paidAmount ?? 0));
        setPayAmount(due > 0 ? due.toFixed(2) : '');
        setPaymentSale(row);
      },
    },
    {
      id: 'approve',
      label: 'Approve (Checker)',
      icon: 'approve',
      dividerBefore: true,
      onSelect: () =>
        actionMut.mutate({
          url: `/api/operations/sales/approve?invoiceNo=${encodeURIComponent(row.invoiceNo)}`,
          method: 'POST',
        }),
    },
    {
      id: 'reject',
      label: 'Reject (Checker)',
      icon: 'reject',
      onSelect: () => setRejectSale(row),
    },
    {
      id: 'pdf',
      label: 'Official PDF',
      icon: 'pdf',
      dividerBefore: true,
      onSelect: () => window.open(`/api/documents/render?type=SALE&id=${encodeURIComponent(String(row.id))}&format=PDF`, '_blank', 'noopener'),
    },
    {
      id: 'excel',
      label: 'Download Excel',
      icon: 'excel',
      onSelect: () => window.open(`/api/documents/render?type=SALE&id=${encodeURIComponent(String(row.id))}&format=XLSX`, '_blank', 'noopener'),
    },
    {
      id: 'print',
      label: 'Print',
      icon: 'print',
      onSelect: () => window.print(),
    },
    {
      id: 'email',
      label: 'Mark Email Sent',
      icon: 'email',
      dividerBefore: true,
      onSelect: () => actionMut.mutate({ url: `/api/operations/sales/email-sent/${row.id}`, method: 'POST' }),
    },
    {
      id: 'whatsapp',
      label: 'Send WhatsApp',
      icon: 'whatsapp',
      onSelect: () => pushToast({ tone: 'info', title: 'WhatsApp Dispatch', body: `Open WAHA dispatch for ${row.invoiceNo} (Phase 4 modal)` }),
    },
    {
      id: 'barcode',
      label: 'Dispatch Barcode',
      icon: 'barcode',
      onSelect: () => pushToast({ tone: 'indigo', title: 'Barcode Studio', body: row.invoiceNo }),
    },
    {
      id: 'return',
      label: 'Sales Return',
      icon: 'return',
      dividerBefore: true,
      onSelect: () => pushToast({ tone: 'warning', title: 'Sales Return', body: `Navigate to Returns for ${row.invoiceNo}` }),
    },
    {
      id: 'audit',
      label: 'Audit Trail',
      icon: 'audit',
      onSelect: () => setInspected(row),
    },
    {
      id: 'cancel',
      label: 'Cancel Invoice',
      icon: 'delete',
      dividerBefore: true,
      onSelect: () =>
        actionMut.mutate({
          url: `/api/operations/sales/cancel?invoiceNo=${encodeURIComponent(row.invoiceNo)}`,
          method: 'POST',
        }),
    },
  ];

  const rows = salesQuery.data?.rows ?? [];
  const totals = salesQuery.data?.filteredTotals;
  const sumTotal = totals?.total ?? rows.reduce((s, r) => s + Number(r.totalAmount ?? 0), 0);
  const sumGst = totals?.gst ?? rows.reduce((s, r) => s + Number(r.gstAmount ?? 0), 0);
  const sumPaid = totals?.paid ?? rows.reduce((s, r) => s + Number(r.paidAmount ?? 0), 0);
  const sumBalance = totals?.balance ?? Math.max(0, sumTotal - sumPaid);

  const kpis: KpiCardItem[] = [
    { id: 'rev', label: 'Sales Revenue', value: formatInr(sumTotal), icon: 'amount', tone: 'success', sublabel: `${salesQuery.data?.totalRows ?? rows.length} invoices` },
    { id: 'gst', label: 'Total GST', value: formatInr(sumGst), icon: 'tax', tone: 'warning' },
    { id: 'paid', label: 'Collected', value: formatInr(sumPaid), icon: 'payment', tone: 'primary' },
    { id: 'due', label: 'Balance Due', value: formatInr(sumBalance), icon: 'wallet', tone: 'danger' },
  ];

  const columns = useMemo<ColumnDef<SaleDto>[]>(
    () => [
      {
        accessorKey: 'invoiceNo',
        header: 'Invoice #',
        cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.invoiceNo}</span>,
        meta: { widthPercent: 16 },
      },
      {
        accessorKey: 'invoiceDate',
        header: 'Date',
        cell: ({ row }) => formatBusinessDate(row.original.invoiceDate),
        meta: { widthPercent: 11 },
      },
      { accessorKey: 'customer', header: 'Customer', meta: { widthPercent: 23 } },
      {
        id: 'status',
        header: 'Status',
        cell: ({ row }) => <StatusBadge status={row.original.paymentStatus ?? row.original.documentStatus ?? 'OPEN'} />,
        meta: { widthPercent: 13, align: 'center' },
      },
      {
        accessorKey: 'gstAmount',
        header: 'GST',
        cell: ({ row }) => <span className="erp-mono erp-fg-warning">{formatInr(row.original.gstAmount ?? 0)}</span>,
        meta: { widthPercent: 10, align: 'right' },
      },
      {
        accessorKey: 'totalAmount',
        header: 'Total',
        cell: ({ row }) => <span className="erp-mono erp-fg-success font-bold">{formatInr(row.original.totalAmount ?? 0)}</span>,
        meta: { widthPercent: 12, align: 'right' },
      },
      {
        id: 'balance',
        header: 'Due',
        cell: ({ row }) => (
          <span className="erp-mono erp-fg-danger">
            {formatInr(Math.max(0, Number(row.original.totalAmount ?? 0) - Number(row.original.paidAmount ?? 0)))}
          </span>
        ),
        meta: { widthPercent: 7, align: 'right' },
      },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => <ActionMenu label="Actions" items={buildRowActions(row.original)} />,
        meta: { widthPercent: 8, align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const errorMsg = salesQuery.error instanceof Error ? salesQuery.error.message : null;

  return (
    <>
      <RegisterPageTemplate
        title="Sales Register"
        subtitle="Live server-paginated register wired to /api/operations/sales/page"
        icon="sales"
        actions={
          <div className="flex gap-2">
            <ErpButton roleVariant="create" size="sm" icon="create" onClick={() => onOpenEditor(undefined)}>
              New Invoice (F2)
            </ErpButton>
            <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void salesQuery.refetch()}>
              Refresh
            </ErpButton>
          </div>
        }
        kpis={
          errorMsg ? (
            <div className="erp-card p-4 erp-tone-danger text-sm font-semibold">Failed to load sales: {errorMsg}</div>
          ) : (
            <KpiCardRow items={kpis} />
          )
        }
        filters={
          <div className="space-y-2.5">
            <QuickDatePresetsBar value={preset} onChange={(p) => { setPreset(p); setPage(1); }} />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <ErpInput
                placeholder="Search invoice, customer, GSTIN..."
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              />
              <ErpSelect value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
                <option value="">All Payment Statuses</option>
                <option value="PAID">PAID</option>
                <option value="PARTIAL">PARTIAL</option>
                <option value="UNPAID">UNPAID</option>
                <option value="OVERDUE">OVERDUE</option>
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
            totalRows={salesQuery.data?.totalRows ?? rows.length}
            onPageChange={setPage}
            onExportCsv={() =>
              triggerCsvDownload(
                'sales-register.csv',
                ['Invoice', 'Date', 'Customer', 'Status', 'GST', 'Total', 'Paid'],
                rows.map((r) => [r.invoiceNo, r.invoiceDate, r.customer, r.paymentStatus, r.gstAmount, r.totalAmount, r.paidAmount])
              )
            }
            footerTotals={{
              invoiceNo: 'Totals',
              gstAmount: <span className="erp-mono erp-fg-warning">{formatInr(sumGst)}</span>,
              totalAmount: <span className="erp-mono erp-fg-success">{formatInr(sumTotal)}</span>,
              balance: <span className="erp-mono erp-fg-danger">{formatInr(sumBalance)}</span>,
            }}
            emptyMessage={salesQuery.isLoading ? 'Loading live invoices...' : 'No invoices match current filters.'}
          />
        }
      />

      {inspected ? (
        <DocumentInspectionModal
          open
          docNumber={inspected.invoiceNo}
          partyName={`${inspected.customer ?? '—'}${inspected.gstin ? ` • ${inspected.gstin}` : ''}`}
          status={inspected.paymentStatus ?? inspected.documentStatus ?? 'OPEN'}
          badges={[inspected.gstType ?? 'GST', inspected.documentStatus ?? 'ACTIVE']}
          overviewCards={[
            { label: 'Grand Total', value: formatInr(inspected.totalAmount ?? 0), tone: 'success', icon: 'amount' },
            { label: 'Subtotal', value: formatInr(inspected.subtotal ?? 0), tone: 'primary', icon: 'sales' },
            { label: 'GST', value: formatInr(inspected.gstAmount ?? 0), tone: 'warning', icon: 'tax' },
            { label: 'Balance Due', value: formatInr(Math.max(0, Number(inspected.totalAmount ?? 0) - Number(inspected.paidAmount ?? 0))), tone: 'danger', icon: 'wallet' },
          ]}
          tabs={[
            {
              id: 'items',
              label: 'Consignment Items',
              icon: 'item',
              badge: inspected.lines?.length ?? 0,
              content: (inspected.lines ?? []).length === 0 ? (
                <p className="text-xs erp-fg-neutral m-0">No line items embedded in list row; click Edit to inspect full invoice.</p>
              ) : (
                <div className="space-y-1.5">
                  {(inspected.lines ?? []).map((l, i) => (
                    <div key={String(l.id ?? i)} className="erp-card p-2.5 flex justify-between gap-2 text-xs">
                      <span><strong>{l.itemName ?? l.itemCode}</strong> • Qty {l.quantity} × {formatInr(l.rate ?? 0)}</span>
                      <span className="erp-mono font-bold">{formatInr(l.totalAmount ?? 0)}</span>
                    </div>
                  ))}
                </div>
              ),
            },
            { id: 'payments', label: 'Payments', icon: 'payment', content: <p className="text-xs m-0">Paid to date: <strong className="erp-mono">{formatInr(inspected.paidAmount ?? 0)}</strong></p> },
            { id: 'links', label: 'Linked Records', icon: 'link', content: <p className="text-xs erp-fg-neutral m-0">Invoice ID #{inspected.id}</p> },
            { id: 'attachments', label: 'Attachments', icon: 'attachment', content: <p className="text-xs erp-fg-neutral m-0">Raw binary proofs managed via /api/support/payments/&#123;id&#125;/attachment-file.</p> },
            { id: 'transport', label: 'Transport & Notes', icon: 'challan', content: <p className="text-xs m-0">Transporter: {inspected.transporter ?? '—'} • Vehicle: {inspected.vehicleNumber ?? '—'} • E-Way: {inspected.ewayBillNo ?? '—'}</p> },
          ]}
          dockActions={[
            { id: 'approve', label: 'Approve', icon: 'approve', roleVariant: 'approve', onClick: () => actionMut.mutate({ url: `/api/operations/sales/approve?invoiceNo=${encodeURIComponent(inspected.invoiceNo)}`, method: 'POST' }) },
            { id: 'reject', label: 'Reject', icon: 'reject', roleVariant: 'reject', onClick: () => setRejectSale(inspected) },
            { id: 'edit', label: 'Edit', icon: 'edit', roleVariant: 'edit', onClick: () => { setInspected(null); onOpenEditor(inspected); } },
            { id: 'pay', label: 'Payment', icon: 'payment', roleVariant: 'save', onClick: () => { setPaymentSale(inspected); setInspected(null); } },
            { id: 'pdf', label: 'PDF', icon: 'pdf', roleVariant: 'export', onClick: () => window.open(`/api/documents/render?type=SALE&id=${inspected.id}&format=PDF`, '_blank', 'noopener') },
            { id: 'excel', label: 'Excel', icon: 'excel', roleVariant: 'export', onClick: () => window.open(`/api/documents/render?type=SALE&id=${inspected.id}&format=XLSX`, '_blank', 'noopener') },
            { id: 'close', label: 'Close', icon: 'cancel', roleVariant: 'ghost', onClick: () => setInspected(null) },
          ]}
          onCopyNumber={() => {
            void navigator.clipboard?.writeText(inspected.invoiceNo);
            pushToast({ tone: 'info', title: 'Copied', body: inspected.invoiceNo });
          }}
          onClose={() => setInspected(null)}
        />
      ) : null}

      <ModalFrame open={Boolean(paymentSale)} title={`Record Payment — ${paymentSale?.invoiceNo ?? ''}`} icon="payment" onClose={() => setPaymentSale(null)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); paymentMut.mutate(); }}>
          <FormField label="Date" icon="calendar" required htmlFor="sp-date"><ErpDatePicker id="sp-date" value={payDate} onChange={setPayDate} /></FormField>
          <FormField label="Amount (₹)" icon="amount" required htmlFor="sp-amt"><ErpInput id="sp-amt" type="number" step="0.01" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} /></FormField>
          <FormField label="Mode" icon="bank" htmlFor="sp-mode">
            <ErpSelect id="sp-mode" value={payMode} onChange={(e) => setPayMode(e.target.value)}>
              <option value="BANK_TRANSFER">Bank Transfer</option>
              <option value="UPI">UPI</option>
              <option value="CASH">Cash</option>
              <option value="CHEQUE">Cheque</option>
            </ErpSelect>
          </FormField>
          <FormField label="Reference / UTR" icon="tag" htmlFor="sp-ref"><ErpInput id="sp-ref" value={payRef} onChange={(e) => setPayRef(e.target.value)} /></FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setPaymentSale(null)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" icon="save" disabled={paymentMut.isPending}>Record Payment</ErpButton>
          </div>
        </form>
      </ModalFrame>

      <ModalFrame open={Boolean(rejectSale)} title={`Reject Invoice — ${rejectSale?.invoiceNo ?? ''}`} icon="reject" onClose={() => setRejectSale(null)}>
        <form
          className="space-y-3"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (rejectSale) {
              actionMut.mutate({
                url: `/api/operations/sales/reject?invoiceNo=${encodeURIComponent(rejectSale.invoiceNo)}&reason=${encodeURIComponent(rejectReason)}`,
                method: 'POST',
              });
            }
          }}
        >
          <FormField label="Rejection Reason" icon="edit" required htmlFor="sr-reason">
            <ErpInput id="sr-reason" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} />
          </FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setRejectSale(null)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="reject" disabled={actionMut.isPending}>Confirm Reject</ErpButton>
          </div>
        </form>
      </ModalFrame>
    </>
  );
}
