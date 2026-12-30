import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu, type ActionMenuItem } from '../../components/erp/ActionMenu';
import {
  ErpButton,
  ErpInput,
  ErpSelect,
  FormField,
  StatusBadge,
} from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { QuickDatePresetsBar } from '../../components/erp/FilterBars';
import { KpiCardRow, type KpiCardItem } from '../../components/erp/KpiCardRow';
import { useToast } from '../../components/erp/ToastProvider';
import { AuditTimelineDrawer, DocumentInspectionModal, ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { RegisterPageTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import {
  partyEmailOf,
  partyGstinOf,
  partyNameOf,
  partyPhoneOf,
  saleDueAmount,
  type PaymentRowDto,
  type ReturnSettlementDto,
  type SaleDto,
  type SalePageDto,
} from '../../core/api/salesTypes';
import { useAuth } from '../../core/auth/permissions';
import {
  formatBusinessDate,
  formatInr,
  resolveDatePreset,
  type QuickDatePreset,
} from '../../core/clock/businessClock';
import { downloadOfficialDocument } from '../../core/documents/officialDocs';
import { triggerCsvDownload } from '../../core/export/exportCsv';
import {
  CreateSalesReturnModal,
  DispatchBarcodeModal,
  EmailDispatchModal,
  LiveStatusLinkModal,
  OfficialDocPreviewModal,
  PaymentHistoryList,
  PaymentRecordModal,
  WhatsappDispatchModal,
} from './components/SalesDialogs';

export type { SaleDto, SaleLineDto } from '../../core/api/salesTypes';

interface SavedViewDto { name: string; data: string; }

export function SalesRegisterPage({
  onOpenEditor,
  onNavigate,
}: {
  onOpenEditor: (sale?: SaleDto) => void;
  onNavigate?: (view: 'sales-returns' | 'credit-notes') => void;
}) {
  const [page, setPage] = useState(1);
  const [preset, setPreset] = useState<QuickDatePreset>('ALL');
  const [search, setSearch] = useState('');
  const [customerFilter, setCustomerFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [docStatusFilter, setDocStatusFilter] = useState('');
  const [returnStatusFilter, setReturnStatusFilter] = useState('');
  const [mailFilter, setMailFilter] = useState('');
  const [waFilter, setWaFilter] = useState('');
  const [invoiceTypeFilter, setInvoiceTypeFilter] = useState('');
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');
  const [showMoreFilters, setShowMoreFilters] = useState(false);

  const [inspected, setInspected] = useState<SaleDto | null>(null);
  const [paymentSale, setPaymentSale] = useState<SaleDto | null>(null);
  const [rejectSale, setRejectSale] = useState<SaleDto | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [previewDocNo, setPreviewDocNo] = useState<string | null>(null);
  const [emailSale, setEmailSale] = useState<SaleDto | null>(null);
  const [waSale, setWaSale] = useState<SaleDto | null>(null);
  const [barcodeSale, setBarcodeSale] = useState<SaleDto | null>(null);
  const [liveStatusSale, setLiveStatusSale] = useState<SaleDto | null>(null);
  const [returnSale, setReturnSale] = useState<SaleDto | null>(null);
  const [auditSale, setAuditSale] = useState<SaleDto | null>(null);

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { hasPermission, isAdmin } = useAuth();
  const canEdit = isAdmin || hasPermission('SALES.EDIT');
  const canApprove = isAdmin || hasPermission('SALES.APPROVE');
  const canDelete = isAdmin || hasPermission('SALES.DELETE');
  const canEmail = isAdmin || hasPermission('COMMUNICATION.CREATE') || hasPermission('SALES.EMAIL');

  const range = resolveDatePreset(preset);
  const queryUrl = useMemo(() => {
    const params = new URLSearchParams({
      page: String(Math.max(0, page - 1)),
      size: '25',
      includeSummary: 'true',
      includeCharts: 'false',
      includeOptions: 'true',
    });
    if (search.trim()) params.set('q', search.trim());
    if (customerFilter) params.set('customer', customerFilter);
    if (statusFilter) params.set('paymentStatus', statusFilter);
    if (docStatusFilter) params.set('documentStatus', docStatusFilter);
    if (returnStatusFilter) params.set('returnStatus', returnStatusFilter);
    if (mailFilter) params.set('mail', mailFilter);
    if (waFilter) params.set('whatsapp', waFilter);
    if (invoiceTypeFilter) params.set('invoiceType', invoiceTypeFilter);
    if (minAmount.trim()) params.set('minAmount', minAmount.trim());
    if (maxAmount.trim()) params.set('maxAmount', maxAmount.trim());
    if (range.from) params.set('from', range.from);
    if (range.to) params.set('to', range.to);
    return `/api/operations/sales/page?${params.toString()}`;
  }, [page, search, customerFilter, statusFilter, docStatusFilter, returnStatusFilter, mailFilter, waFilter, invoiceTypeFilter, minAmount, maxAmount, range.from, range.to]);

  const salesQuery = useQuery({
    queryKey: ['operations', 'sales', queryUrl],
    queryFn: async ({ signal }) => (await apiRequest<SalePageDto>(queryUrl, { signal })).data,
  });

  // Live full-row hydration for Inspector modal
  const inspectDetailQ = useQuery({
    queryKey: ['operations', 'sales', 'by-invoice', inspected?.invoiceNo],
    enabled: Boolean(inspected?.invoiceNo),
    queryFn: async ({ signal }) =>
      (await apiRequest<SaleDto>(`/api/operations/sales/by-invoice?invoiceNo=${encodeURIComponent(inspected?.invoiceNo ?? '')}`, { signal })).data,
  });

  const inspectPaymentsQ = useQuery({
    queryKey: ['support', 'payments', 'SALE', inspected?.id],
    enabled: Boolean(inspected?.id),
    queryFn: async ({ signal }) =>
      (await apiRequest<PaymentRowDto[]>(`/api/support/payments?type=SALE&id=${inspected?.id}`, { signal })).data ?? [],
  });

  const inspectReturnsQ = useQuery({
    queryKey: ['returns', 'settlements', inspected?.invoiceNo],
    enabled: Boolean(inspected?.invoiceNo),
    queryFn: async ({ signal }) =>
      (await apiRequest<ReturnSettlementDto[]>(`/api/returns/settlements?type=${encodeURIComponent('SALES RETURN')}&invoices=${encodeURIComponent(inspected?.invoiceNo ?? '')}`, { signal })).data ?? [],
  });

  const savedViewsQ = useQuery({
    queryKey: ['support', 'saved-views', 'SALES_REGISTER'],
    queryFn: async ({ signal }) =>
      (await apiRequest<SavedViewDto[]>('/api/support/saved-views?screen=SALES_REGISTER', { signal })).data ?? [],
  });

  const auditQ = useQuery({
    queryKey: ['support', 'activity', 'SALE', auditSale?.id],
    enabled: Boolean(auditSale?.id),
    queryFn: async ({ signal }) =>
      (await apiRequest<{ id?: number; action?: string; detail?: string; userName?: string; createdAt?: string }[]>(`/api/support/activity?type=SALE&id=${auditSale?.id}`, { signal })).data ?? [],
  });

  const actionMut = useMutation({
    mutationFn: async ({ url, method, body }: { url: string; method: 'POST' | 'DELETE'; body?: unknown }) =>
      apiRequest<{ success?: boolean; message?: string; value?: string }>(url, { method, body }),
    onSuccess: (res) => {
      pushToast({
        tone: res.staged ? 'warning' : 'success',
        title: res.staged ? 'Sent for Approval (HTTP 202)' : 'Action Completed',
        body: res.staged?.userMessage ?? res.data?.message ?? res.data?.value,
      });
      setRejectSale(null);
      setRejectReason('');
      setInspected(null);
      void qc.invalidateQueries({ queryKey: ['operations', 'sales'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Action Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const resetFilters = () => {
    setPreset('ALL');
    setSearch('');
    setCustomerFilter('');
    setStatusFilter('');
    setDocStatusFilter('');
    setReturnStatusFilter('');
    setMailFilter('');
    setWaFilter('');
    setInvoiceTypeFilter('');
    setMinAmount('');
    setMaxAmount('');
    setPage(1);
  };

  const handleDownload = async (row: SaleDto, format: 'PDF' | 'XLSX') => {
    try {
      await downloadOfficialDocument('SALE', row.invoiceNo, format);
      pushToast({ tone: 'success', title: `${format} Downloaded`, body: row.invoiceNo });
    } catch (err) {
      pushToast({ tone: 'danger', title: `${format} Download Failed`, body: err instanceof Error ? err.message : 'Error' });
    }
  };

  const buildRowActions = (row: SaleDto): readonly ActionMenuItem[] => {
    const isPendingApproval = (row.documentStatus ?? '').toUpperCase().includes('PENDING');
    return [
      { id: 'view', label: 'View / Inspect (5-Tab)', icon: 'view', onSelect: () => setInspected(row) },
      ...(canEdit ? [{ id: 'edit', label: 'Edit Sale', icon: 'edit' as const, onSelect: () => onOpenEditor(row) }] : []),
      { id: 'duplicate', label: 'Duplicate Sale', icon: 'duplicate', onSelect: () => actionMut.mutate({ url: `/api/support/sales/${row.id}/duplicate`, method: 'POST' }) },
      { id: 'payment', label: 'View / Record Payments', icon: 'payment', onSelect: () => setPaymentSale(row) },
      ...(canApprove && isPendingApproval
        ? [
            { id: 'approve', label: 'Approve (Checker)', icon: 'approve' as const, dividerBefore: true, onSelect: () => actionMut.mutate({ url: `/api/operations/sales/approve?invoiceNo=${encodeURIComponent(row.invoiceNo)}`, method: 'POST' }) },
            { id: 'reject', label: 'Reject (Checker)', icon: 'reject' as const, onSelect: () => setRejectSale(row) },
          ]
        : []),
      { id: 'pdf', label: 'View / Print Tax Invoice', icon: 'pdf', dividerBefore: true, onSelect: () => setPreviewDocNo(row.invoiceNo) },
      { id: 'excel', label: 'Download Excel', icon: 'excel', onSelect: () => void handleDownload(row, 'XLSX') },
      { id: 'barcode', label: 'Dispatch Barcode Label', icon: 'barcode', onSelect: () => setBarcodeSale(row) },
      ...(canEmail ? [{ id: 'email', label: 'Send Email', icon: 'email' as const, dividerBefore: true, onSelect: () => setEmailSale(row) }] : []),
      { id: 'whatsapp', label: 'Send WhatsApp', icon: 'whatsapp', onSelect: () => setWaSale(row) },
      { id: 'live', label: 'Live Bill Status Link', icon: 'link', onSelect: () => setLiveStatusSale(row) },
      { id: 'return', label: 'Create Sales Return', icon: 'return', dividerBefore: true, onSelect: () => setReturnSale(row) },
      ...(onNavigate ? [{ id: 'ret-reg', label: 'View Returns & Credit Notes', icon: 'folder' as const, onSelect: () => onNavigate('sales-returns') }] : []),
      { id: 'audit', label: 'Audit Trail', icon: 'audit', onSelect: () => setAuditSale(row) },
      { id: 'cancel', label: 'Cancel Sale', icon: 'cancel', dividerBefore: true, onSelect: () => actionMut.mutate({ url: `/api/operations/sales/cancel?invoiceNo=${encodeURIComponent(row.invoiceNo)}`, method: 'POST' }) },
      ...(canDelete ? [{ id: 'delete', label: 'Delete Sale', icon: 'delete' as const, onSelect: () => actionMut.mutate({ url: `/api/operations/sales?invoiceNo=${encodeURIComponent(row.invoiceNo)}`, method: 'DELETE' }) }] : []),
    ];
  };

  const rows = salesQuery.data?.rows ?? [];
  const totals = salesQuery.data?.filteredTotals;
  const metrics = salesQuery.data?.metrics;
  const customerChoices = salesQuery.data?.customers ?? [];

  const sumTotal = totals?.total ?? rows.reduce((s, r) => s + Number(r.totalAmount ?? 0), 0);
  const sumPaid = totals?.paid ?? rows.reduce((s, r) => s + Number(r.paidAmount ?? 0), 0);
  const sumBalance = totals?.balance ?? Math.max(0, sumTotal - sumPaid);

  const kpis: KpiCardItem[] = [
    { id: 'rev', label: 'Total Sales', value: formatInr(metrics?.totalSales ?? sumTotal), icon: 'amount', tone: 'success', sublabel: `${metrics?.invoiceCount ?? salesQuery.data?.totalRows ?? rows.length} invoices` },
    { id: 'today', label: 'Today Sales', value: formatInr(metrics?.todaySales ?? 0), icon: 'calendar', tone: 'primary', sublabel: `${metrics?.todayCount ?? 0} today` },
    { id: 'pending', label: 'Pending Balance', value: formatInr(metrics?.pendingBalance ?? sumBalance), icon: 'wallet', tone: 'warning', sublabel: `${metrics?.pendingCount ?? 0} pending` },
    { id: 'overdue', label: 'Overdue', value: formatInr(metrics?.overdueBalance ?? 0), icon: 'warning', tone: 'danger', sublabel: `${metrics?.overdueCount ?? 0} overdue` },
    { id: 'dueSoon', label: 'Due Soon', value: formatInr(metrics?.dueSoonBalance ?? 0), icon: 'clock', tone: 'orange', sublabel: `${metrics?.dueSoonCount ?? 0} bills` },
    { id: 'emailRate', label: 'Email Rate', value: `${Number(metrics?.emailRate ?? 0).toFixed(0)}%`, icon: 'email', tone: 'purple' },
  ];

  const columns = useMemo<ColumnDef<SaleDto>[]>(
    () => [
      {
        accessorKey: 'invoiceNo',
        header: 'Invoice #',
        cell: ({ row }) => (
          <div className="space-y-0.5">
            <div className="erp-mono erp-fg-primary font-bold">{row.original.invoiceNo}</div>
            {row.original.warehouseName ? <div className="text-[11px] erp-fg-neutral">{row.original.warehouseName}</div> : null}
          </div>
        ),
        meta: { widthPercent: 14 },
      },
      {
        accessorKey: 'invoiceDate',
        header: 'Date',
        cell: ({ row }) => (
          <div className="space-y-0.5">
            <div>{formatBusinessDate(row.original.invoiceDate)}</div>
            {row.original.dueDate ? <div className="text-[11px] erp-fg-neutral">Due {formatBusinessDate(row.original.dueDate)}</div> : null}
          </div>
        ),
        meta: { widthPercent: 10 },
      },
      {
        id: 'customerName',
        header: 'Customer',
        cell: ({ row }) => (
          <div className="space-y-0.5">
            <div className="font-semibold">{partyNameOf(row.original.customer)}</div>
            <div className="text-[11px] erp-fg-neutral erp-mono">
              {partyPhoneOf(row.original.customer)}{partyGstinOf(row.original) ? ` • ${partyGstinOf(row.original)}` : ''}
            </div>
          </div>
        ),
        meta: { widthPercent: 21 },
      },
      {
        id: 'docStatus',
        header: 'Doc Status',
        cell: ({ row }) => <StatusBadge status={row.original.documentStatus ?? 'APPROVED'} />,
        meta: { widthPercent: 10, align: 'center' },
      },
      {
        id: 'payStatus',
        header: 'Payment',
        cell: ({ row }) => (
          <div className="flex flex-col items-center gap-0.5">
            <StatusBadge status={row.original.paymentStatus ?? 'UNPAID'} />
            {Number(row.original.pendingApprovalPaymentAmount ?? 0) > 0.009 ? (
              <span className="text-[10px] erp-fg-warning font-semibold">Pending Appr.</span>
            ) : null}
          </div>
        ),
        meta: { widthPercent: 10, align: 'center' },
      },
      {
        id: 'comms',
        header: 'Mail / WA',
        cell: ({ row }) => (
          <div className="flex justify-center gap-1">
            <StatusBadge status={row.original.emailSent ? 'M✓' : 'M-'} tone={row.original.emailSent ? 'success' : 'neutral'} />
            <StatusBadge status={row.original.whatsappSent ? 'W✓' : 'W-'} tone={row.original.whatsappSent ? 'success' : 'neutral'} />
          </div>
        ),
        meta: { widthPercent: 9, align: 'center' },
      },
      {
        accessorKey: 'totalAmount',
        header: 'Total',
        cell: ({ row }) => <span className="erp-mono erp-fg-success font-bold">{formatInr(row.original.totalAmount ?? 0)}</span>,
        meta: { widthPercent: 10, align: 'right' },
      },
      {
        id: 'balance',
        header: 'Balance',
        cell: ({ row }) => <span className="erp-mono erp-fg-danger">{formatInr(saleDueAmount(row.original))}</span>,
        meta: { widthPercent: 8, align: 'right' },
      },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => <ActionMenu label="Actions" items={buildRowActions(row.original)} />,
        meta: { widthPercent: 8, align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canEdit, canApprove, canDelete, canEmail]
  );

  const detail = inspectDetailQ.data ?? inspected;
  const settlement = inspectReturnsQ.data?.[0];
  const lines = detail?.lines ?? [];
  const charges = detail?.charges ?? [];
  const chargesExGst = charges.reduce((s, c) => s + Number(c.amount ?? 0), 0);
  const grossCost = lines.reduce((s, l) => s + Number(l.unitCostSnapshot ?? 0) * Number(l.quantity ?? 0), 0);
  const netTaxableRev = Math.max(0, Number(detail?.subtotal ?? 0) - Number(detail?.discountAmount ?? 0) - Number(settlement?.approvedReturnedTaxable ?? 0));
  const netCost = Math.max(0, grossCost - Number(settlement?.approvedReturnedCost ?? 0));
  const netProfit = netTaxableRev - netCost;
  const marginPct = netTaxableRev > 0 ? (netProfit / netTaxableRev) * 100 : 0;

  const errorMsg = salesQuery.error instanceof Error ? salesQuery.error.message : null;

  return (
    <>
      <RegisterPageTemplate
        title="Sales Register"
        subtitle="Full Desktop parity wired to /api/operations/sales/page, /by-invoice, /documents/render & real comms"
        icon="sales"
        actions={
          <div className="flex flex-wrap gap-2">
            <ErpButton roleVariant="create" size="sm" icon="create" onClick={() => onOpenEditor(undefined)}>New Sale (F2)</ErpButton>
            <ErpButton roleVariant="export" size="sm" icon="print" onClick={() => window.print()}>Print</ErpButton>
            <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void salesQuery.refetch()}>Refresh</ErpButton>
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
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
              <ErpInput placeholder="Search invoice, customer, GSTIN..." value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
              <ErpSelect value={customerFilter} onChange={(e) => { setCustomerFilter(e.target.value); setPage(1); }}>
                <option value="">All Customers</option>
                {customerChoices.map((c) => <option key={c} value={c}>{c}</option>)}
              </ErpSelect>
              <ErpSelect value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
                <option value="">All Payment Statuses</option>
                <option value="PAID">PAID</option>
                <option value="PARTIAL">PARTIAL</option>
                <option value="UNPAID">UNPAID</option>
                <option value="OVERDUE">OVERDUE</option>
              </ErpSelect>
              <ErpSelect value={docStatusFilter} onChange={(e) => { setDocStatusFilter(e.target.value); setPage(1); }}>
                <option value="">All Doc Statuses</option>
                <option value="APPROVED">APPROVED</option>
                <option value="PENDING APPROVAL">PENDING APPROVAL</option>
                <option value="REJECTED">REJECTED</option>
                <option value="CANCELLED">CANCELLED</option>
              </ErpSelect>
              <div className="flex gap-1.5">
                <ErpButton roleVariant="secondary" size="sm" icon="filter" onClick={() => setShowMoreFilters((v) => !v)}>
                  {showMoreFilters ? 'Less' : 'More'}
                </ErpButton>
                <ErpButton roleVariant="ghost" size="sm" icon="cancel" onClick={resetFilters}>Reset</ErpButton>
              </div>
            </div>
            {showMoreFilters ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 pt-1">
                <ErpSelect value={returnStatusFilter} onChange={(e) => { setReturnStatusFilter(e.target.value); setPage(1); }}>
                  <option value="">Return: All</option>
                  <option value="NONE">None</option>
                  <option value="PARTIAL">Partial</option>
                  <option value="FULL">Fully Returned</option>
                </ErpSelect>
                <ErpSelect value={mailFilter} onChange={(e) => { setMailFilter(e.target.value); setPage(1); }}>
                  <option value="">Email: All</option>
                  <option value="SENT">Sent</option>
                  <option value="NOT_SENT">Not Sent</option>
                </ErpSelect>
                <ErpSelect value={waFilter} onChange={(e) => { setWaFilter(e.target.value); setPage(1); }}>
                  <option value="">WhatsApp: All</option>
                  <option value="SENT">Sent</option>
                  <option value="NOT_SENT">Not Sent</option>
                </ErpSelect>
                <ErpInput placeholder="Invoice Type" value={invoiceTypeFilter} onChange={(e) => { setInvoiceTypeFilter(e.target.value); setPage(1); }} />
                <ErpInput type="number" placeholder="Min ₹" value={minAmount} onChange={(e) => { setMinAmount(e.target.value); setPage(1); }} />
                <ErpInput type="number" placeholder="Max ₹" value={maxAmount} onChange={(e) => { setMaxAmount(e.target.value); setPage(1); }} />
              </div>
            ) : null}
            {(savedViewsQ.data ?? []).length > 0 ? (
              <div className="flex flex-wrap gap-1.5 text-xs items-center">
                <span className="erp-fg-neutral">Saved Views:</span>
                {(savedViewsQ.data ?? []).map((v) => (
                  <ErpButton key={v.name} size="sm" roleVariant="ghost" onClick={() => pushToast({ tone: 'info', title: 'Saved View', body: v.name })}>{v.name}</ErpButton>
                ))}
              </div>
            ) : null}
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
            onRowClick={(r) => setInspected(r)}
            onExportCsv={() =>
              triggerCsvDownload(
                'sales-register.csv',
                ['Invoice', 'Date', 'Due Date', 'Customer', 'GSTIN', 'Doc Status', 'Payment Status', 'Email', 'WhatsApp', 'Total', 'Paid', 'Balance'],
                rows.map((r) => [r.invoiceNo, r.invoiceDate, r.dueDate, partyNameOf(r.customer), partyGstinOf(r), r.documentStatus, r.paymentStatus, r.emailSent ? 'Sent' : 'No', r.whatsappSent ? 'Sent' : 'No', r.totalAmount, r.paidAmount, saleDueAmount(r)])
              )
            }
            footerTotals={{
              invoiceNo: `Totals (${totals?.rows ?? rows.length})`,
              totalAmount: <span className="erp-mono erp-fg-success">{formatInr(sumTotal)}</span>,
              balance: <span className="erp-mono erp-fg-danger">{formatInr(sumBalance)}</span>,
            }}
            emptyMessage={salesQuery.isLoading ? 'Loading live invoices...' : 'No invoices match current filters.'}
          />
        }
      />

      {inspected && detail ? (
        <DocumentInspectionModal
          open
          docNumber={detail.invoiceNo}
          partyName={`${partyNameOf(detail.customer)}${partyGstinOf(detail) ? ` • ${partyGstinOf(detail)}` : ''}`}
          status={detail.paymentStatus ?? detail.documentStatus ?? 'OPEN'}
          badges={[detail.gstType ?? 'GST', detail.documentStatus ?? 'APPROVED', ...(detail.warehouseName ? [detail.warehouseName] : [])]}
          overviewCards={[
            { label: 'Grand Total', value: formatInr(detail.totalAmount ?? 0), tone: 'success', icon: 'amount' },
            { label: 'Net Profit (ex-GST)', value: `${formatInr(netProfit)} (${marginPct.toFixed(1)}%)`, tone: netProfit >= 0 ? 'primary' : 'danger', icon: 'statement' },
            { label: 'COGS / Charges', value: `${formatInr(netCost)} / ${formatInr(chargesExGst)}`, tone: 'warning', icon: 'tax' },
            { label: 'Balance Due', value: formatInr(saleDueAmount(detail)), tone: 'danger', icon: 'wallet' },
          ]}
          tabs={[
            {
              id: 'items',
              label: 'Consignment Items',
              icon: 'item',
              badge: lines.length,
              content: inspectDetailQ.isLoading ? (
                <p className="text-xs erp-fg-neutral m-0">Loading full invoice lines...</p>
              ) : lines.length === 0 ? (
                <p className="text-xs erp-fg-neutral m-0">No line items recorded.</p>
              ) : (
                <div className="space-y-1.5 text-xs">
                  {lines.map((l, i) => (
                    <div key={`${l.itemCode ?? i}-${i}`} className="erp-card p-2.5 flex justify-between gap-2">
                      <div>
                        <strong>{l.itemDescription ?? l.itemCode}</strong>
                        <div className="erp-fg-neutral erp-mono">{l.itemCode} • HSN {l.itemHsn || '—'} • {l.quantity} {l.itemUnit || ''} × {formatInr(l.rate ?? 0)} • GST {l.gstPercent ?? 0}%</div>
                      </div>
                      <span className="erp-mono font-bold erp-fg-success">{formatInr(l.totalAmount ?? 0)}</span>
                    </div>
                  ))}
                  {charges.length > 0 ? (
                    <div className="pt-2 border-t space-y-1">
                      <strong className="text-xs">Additional Charges</strong>
                      {charges.map((c, i) => (
                        <div key={`${c.chargeType}-${i}`} className="flex justify-between">
                          <span>{c.chargeType} {c.taxable ? `(GST ${c.gstPercent}%)` : '(Non-taxable)'}</span>
                          <span className="erp-mono">{formatInr(c.amount)}</span>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ),
            },
            {
              id: 'payments',
              label: 'Payments & Allocations',
              icon: 'payment',
              badge: inspectPaymentsQ.data?.length ?? 0,
              content: inspectPaymentsQ.isLoading ? (
                <p className="text-xs erp-fg-neutral m-0">Loading payment history...</p>
              ) : (
                <PaymentHistoryList payments={inspectPaymentsQ.data ?? []} />
              ),
            },
            {
              id: 'links',
              label: 'Linked Records',
              icon: 'link',
              content: (
                <div className="space-y-2 text-xs">
                  <div className="erp-card p-2.5">Invoice ID: <strong className="erp-mono">#{detail.id}</strong> • PO/Order: <strong>{detail.orderNo || '—'}</strong> • Ref: <strong>{detail.referenceNo || '—'}</strong></div>
                  {settlement ? (
                    <div className="erp-card p-2.5">
                      Return Status: <StatusBadge status={settlement.returnStatus ?? 'NONE'} /> • Approved Return: <strong className="erp-mono">{formatInr(settlement.approvedReturnAmount ?? 0)}</strong> • Refunded: <strong className="erp-mono">{formatInr(settlement.settledAmount ?? 0)}</strong>
                    </div>
                  ) : (
                    <p className="erp-fg-neutral m-0">No sales returns linked to this invoice.</p>
                  )}
                </div>
              ),
            },
            {
              id: 'attachments',
              label: 'Attachments',
              icon: 'attachment',
              content: (
                <div className="space-y-2 text-xs">
                  <div>Invoice Attachment: <strong>{detail.attachmentPath || 'None'}</strong></div>
                  <div className="erp-fg-neutral">Payment proofs appear directly inside the Payments tab for each recorded receipt.</div>
                </div>
              ),
            },
            {
              id: 'transport',
              label: 'Transport & Notes',
              icon: 'challan',
              content: (
                <div className="space-y-1.5 text-xs">
                  <div>Transporter: <strong>{detail.transporter || '—'}</strong> ({detail.transporterGstin || '—'})</div>
                  <div>Vehicle: <strong className="erp-mono">{detail.vehicleNumber || '—'}</strong> • Door Delivery: <strong>{detail.doorDelivery || '—'}</strong></div>
                  <div>E-Way Bill: <strong className="erp-mono">{detail.ewayBillNo || '—'}</strong> • Distance: <strong>{detail.distanceKm ?? '—'} km</strong></div>
                  <div>Billing Address: {detail.billingAddress || '—'}</div>
                  <div>Delivery Address: {detail.deliveryAddress || '—'}</div>
                  <div>Contact: {detail.contactPerson || '—'} {detail.contactPersonMobile || ''}</div>
                  <div>Notes: {detail.notes || detail.remarks || '—'}</div>
                </div>
              ),
            },
          ]}
          dockActions={[
            ...(canApprove ? [{ id: 'approve', label: 'Approve', icon: 'approve' as const, roleVariant: 'approve' as const, onClick: () => actionMut.mutate({ url: `/api/operations/sales/approve?invoiceNo=${encodeURIComponent(detail.invoiceNo)}`, method: 'POST' }) }] : []),
            ...(canApprove ? [{ id: 'reject', label: 'Reject', icon: 'reject' as const, roleVariant: 'reject' as const, onClick: () => setRejectSale(detail) }] : []),
            ...(canEdit ? [{ id: 'edit', label: 'Edit', icon: 'edit' as const, roleVariant: 'edit' as const, onClick: () => { setInspected(null); onOpenEditor(detail); } }] : []),
            { id: 'pay', label: 'Payment', icon: 'payment', roleVariant: 'save', onClick: () => { setPaymentSale(detail); setInspected(null); } },
            { id: 'pdf', label: 'PDF', icon: 'pdf', roleVariant: 'export', onClick: () => setPreviewDocNo(detail.invoiceNo) },
            { id: 'excel', label: 'Excel', icon: 'excel', roleVariant: 'export', onClick: () => void handleDownload(detail, 'XLSX') },
            { id: 'email', label: 'Email', icon: 'email', roleVariant: 'comms', onClick: () => setEmailSale(detail) },
            { id: 'wa', label: 'WhatsApp', icon: 'whatsapp', roleVariant: 'save', onClick: () => setWaSale(detail) },
            { id: 'bc', label: 'Barcode', icon: 'barcode', roleVariant: 'secondary', onClick: () => setBarcodeSale(detail) },
            { id: 'close', label: 'Close', icon: 'cancel', roleVariant: 'ghost', onClick: () => setInspected(null) },
          ]}
          onCopyNumber={() => {
            void navigator.clipboard?.writeText(detail.invoiceNo);
            pushToast({ tone: 'info', title: 'Copied', body: detail.invoiceNo });
          }}
          onClose={() => setInspected(null)}
        />
      ) : null}

      {paymentSale ? (
        <PaymentRecordModal
          open
          onClose={() => setPaymentSale(null)}
          documentType="SALE"
          documentId={paymentSale.id}
          documentNo={paymentSale.invoiceNo}
          partyName={partyNameOf(paymentSale.customer)}
          dueAmount={saleDueAmount(paymentSale)}
        />
      ) : null}

      {previewDocNo ? (
        <OfficialDocPreviewModal open onClose={() => setPreviewDocNo(null)} type="SALE" docNumber={previewDocNo} />
      ) : null}

      {emailSale ? (
        <EmailDispatchModal
          open
          onClose={() => setEmailSale(null)}
          entityType="SALE"
          entityId={emailSale.id}
          referenceNo={emailSale.invoiceNo}
          defaultRecipient={partyEmailOf(emailSale.customer)}
          defaultSubject={`Tax Invoice ${emailSale.invoiceNo} — Jasvi Industries`}
          defaultBody={`Dear ${partyNameOf(emailSale.customer)},\n\nPlease find attached Tax Invoice ${emailSale.invoiceNo} dated ${formatBusinessDate(emailSale.invoiceDate)} for ${formatInr(emailSale.totalAmount ?? 0)}.\n\nRegards,\nJasvi Industries`}
          renderType="SALE"
          onSent={() => void qc.invalidateQueries({ queryKey: ['operations', 'sales'] })}
        />
      ) : null}

      {waSale ? (
        <WhatsappDispatchModal
          open
          onClose={() => setWaSale(null)}
          documentType="SALE"
          documentNumber={waSale.invoiceNo}
          documentId={waSale.id}
          defaultPhone={partyPhoneOf(waSale.customer)}
          defaultMessage={`Hello ${partyNameOf(waSale.customer)}, please find Tax Invoice ${waSale.invoiceNo} for ${formatInr(waSale.totalAmount ?? 0)}.`}
          rowVersion={waSale.rowVersion ?? 0}
          onSent={() => void qc.invalidateQueries({ queryKey: ['operations', 'sales'] })}
        />
      ) : null}

      {barcodeSale ? (
        <DispatchBarcodeModal open onClose={() => setBarcodeSale(null)} docNumber={barcodeSale.invoiceNo} partyName={partyNameOf(barcodeSale.customer)} />
      ) : null}

      {liveStatusSale ? (
        <LiveStatusLinkModal open onClose={() => setLiveStatusSale(null)} invoiceNo={liveStatusSale.invoiceNo} totalAmount={Number(liveStatusSale.totalAmount ?? 0)} />
      ) : null}

      {returnSale ? (
        <CreateSalesReturnModal open onClose={() => setReturnSale(null)} invoiceNo={returnSale.invoiceNo} partyId={Number(returnSale.customer?.id ?? 0)} />
      ) : null}

      <AuditTimelineDrawer
        open={Boolean(auditSale)}
        title={`Audit Trail — ${auditSale?.invoiceNo ?? ''}`}
        entries={(auditQ.data ?? []).map((a, i) => ({
          id: String(a.id ?? i),
          action: a.action ?? 'ACTIVITY',
          actor: a.userName ?? 'System',
          timestamp: a.createdAt ?? '',
          changes: [{ field: 'Detail', before: '', after: a.detail ?? '' }],
        }))}
        onClose={() => setAuditSale(null)}
      />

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
