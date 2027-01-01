import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu, type ActionMenuItem } from '../../components/erp/ActionMenu';
import { ExportMenu } from '../../components/erp/ExportMenu';
import {
  ErpButton,
  ErpDatePicker,
  ErpInput,
  ErpSelect,
  ErpTextarea,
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
import type { PurchaseDto } from '../../core/api/purchaseTypes';
import type { ReturnDetailsDto, ReturnPageDto, ReturnRefundRowDto, ReturnSummaryDto } from '../../core/api/salesTypes';
import { useAuth } from '../../core/auth/permissions';
import {
  formatBusinessDate,
  formatInr,
  resolveDatePreset,
  todayBusinessIso,
  type QuickDatePreset,
} from '../../core/clock/businessClock';
import { downloadOfficialDocument } from '../../core/documents/officialDocs';
import { triggerCsvDownload, triggerXlsxDownload } from '../../core/export/exportCsv';
import { fetchAllFilteredPages, openPrintableRegisterPdf, recordDownloadTransfer } from '../../core/export/exportRegister';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import { useSettings } from '../../core/settings/settingsStore';
import {
  CreateSalesReturnModal,
  EmailDispatchModal,
  OfficialDocPreviewModal,
  WhatsappDispatchModal,
} from '../sales/components/SalesDialogs';
import { PostingFlowModal } from '../sales/components/PostingFlowModal';
import { ReturnRefundModal } from '../sales/components/ReturnRefundModal';

type ReasonMode = 'EDIT' | 'REJECT' | 'REVISION' | 'WITHDRAW';

export function PurchaseReturnsPage({
  embedded = false,
  onOpenLinkedNote,
}: {
  embedded?: boolean;
  onOpenLinkedNote?: (returnNo: string) => void;
} = {}) {
  const [page, setPage] = useState(1);
  const [preset, setPreset] = useState<QuickDatePreset>('ALL');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [q, setQ] = useState('');
  const [partyFilter, setPartyFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [inspectedNo, setInspectedNo] = useState<string | null>(null);
  const [reasonTarget, setReasonTarget] = useState<{ no: string; mode: ReasonMode; value: string; rowVersion?: number; loading?: boolean } | null>(null);
  const [confirmState, setConfirmState] = useState<{ title: string; message: string; onConfirm: () => void } | null>(null);
  const [refundTarget, setRefundTarget] = useState<ReturnSummaryDto | null>(null);
  const [pickPurchaseOpen, setPickPurchaseOpen] = useState(false);
  const [createForPurchase, setCreateForPurchase] = useState<{ invoiceNo: string; partyId: number } | null>(null);
  const [previewNo, setPreviewNo] = useState<string | null>(null);
  const [postingNo, setPostingNo] = useState<string | null>(null);
  const [emailCtx, setEmailCtx] = useState<{ row: ReturnSummaryDto; entityId: number; recipient: string } | null>(null);
  const [waCtx, setWaCtx] = useState<{ row: ReturnSummaryDto; docId: number; rowVersion: number; phone: string } | null>(null);

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { isAdmin, hasPermission, allowedSubSection } = useAuth();
  const { state: settings } = useSettings();
  const { openDeepLink, consumeForView } = useDeepLink();
  const canEdit = isAdmin || hasPermission('PURCHASE.EDIT');
  const canApprove = isAdmin || hasPermission('PURCHASE.APPROVE') || hasPermission('PURCHASE_RETURNS.APPROVE');
  const canDelete = isAdmin || hasPermission('PURCHASE.DELETE');
  const canExport = isAdmin || hasPermission('PURCHASE.EXPORT');
  const canEmail = isAdmin || hasPermission('PURCHASE.EMAIL') || allowedSubSection('PURCHASE', 'EMAIL') || hasPermission('COMMUNICATION.CREATE');
  const canWhatsapp = isAdmin || hasPermission('PURCHASE.WHATSAPP') || allowedSubSection('PURCHASE', 'WHATSAPP') || canEmail;
  const canCancelPerm = isAdmin || hasPermission('PURCHASE.CANCEL') || canEdit;

  useEffect(() => {
    if (embedded) return;
    const target = consumeForView('purchase-returns');
    if (target?.reference) {
      setPreset('ALL');
      setCustomFrom('');
      setCustomTo('');
      setQ(target.reference);
      setPage(1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [consumeForView, embedded]);

  const presetRange = resolveDatePreset(preset);
  const fromDate = customFrom || presetRange.from;
  const toDate = customTo || presetRange.to;

  const query = useQuery({
    queryKey: ['returns', 'PURCHASE RETURN', page, q, partyFilter, statusFilter, fromDate, toDate],
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams({ type: 'PURCHASE RETURN', page: String(Math.max(0, page - 1)), size: '25' });
      if (q.trim()) p.set('q', q.trim());
      if (partyFilter) p.set('party', partyFilter);
      if (statusFilter) p.set('status', statusFilter);
      if (fromDate) p.set('from', fromDate);
      if (toDate) p.set('to', toDate);
      return (await apiRequest<ReturnPageDto>(`/api/returns/page?${p.toString()}`, { signal })).data;
    },
  });

  const detailQ = useQuery({
    queryKey: ['returns', 'details', inspectedNo],
    enabled: Boolean(inspectedNo),
    queryFn: async ({ signal }) =>
      (await apiRequest<ReturnDetailsDto>(`/api/returns/details?no=${encodeURIComponent(inspectedNo ?? '')}`, { signal })).data,
  });

  const refundsQ = useQuery({
    queryKey: ['returns', 'refunds', inspectedNo],
    enabled: Boolean(inspectedNo),
    queryFn: async ({ signal }) =>
      (await apiRequest<ReturnRefundRowDto[]>(`/api/returns/refund-rows?no=${encodeURIComponent(inspectedNo ?? '')}`, { signal })).data ?? [],
  });

  const purchasePickQ = useQuery({
    queryKey: ['operations', 'purchases', 'for-return-pick'],
    enabled: pickPurchaseOpen,
    queryFn: async ({ signal }) => (await apiRequest<PurchaseDto[]>('/api/operations/purchases', { signal })).data ?? [],
  });

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ['returns'] });
    void qc.invalidateQueries({ queryKey: ['operations', 'purchases'] });
    void qc.invalidateQueries({ queryKey: ['inventory'] });
  };

  const actionMut = useMutation({
    mutationFn: async ({ url, method, body }: { url: string; method: 'POST' | 'PUT' | 'DELETE'; body?: unknown }) =>
      apiRequest<{ success?: boolean; message?: string }>(url, { method, body }),
    onSuccess: (res) => {
      pushToast({ tone: res.staged ? 'warning' : 'success', title: res.staged ? 'Staged (HTTP 202)' : 'Return Updated', body: res.staged?.userMessage ?? res.data?.message });
      setReasonTarget(null);
      invalidateAll();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Action Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const openEditReason = async (r: ReturnSummaryDto) => {
    setReasonTarget({ no: r.no, mode: 'EDIT', value: r.reason ?? '', loading: true });
    try {
      const det = await apiRequest<ReturnDetailsDto>(`/api/returns/details?no=${encodeURIComponent(r.no)}`);
      setReasonTarget({ no: r.no, mode: 'EDIT', value: det.data?.lines?.[0]?.reason ?? r.reason ?? '', rowVersion: det.data?.rowVersion ?? 0, loading: false });
    } catch (err) {
      setReasonTarget(null);
      pushToast({ tone: 'danger', title: 'Could not load return details', body: err instanceof Error ? err.message : 'Error' });
    }
  };

  const openEmailFlow = async (r: ReturnSummaryDto) => {
    const enc = encodeURIComponent(r.no);
    let entityId = 0;
    let recipient = r.email ?? '';
    try {
      const res = await apiRequest<{ id?: number }>(`/api/support/resolve-record?moduleKey=PURCHASE_RETURN&reference=${enc}`);
      entityId = res.data?.id ?? 0;
    } catch { /* fallback */ }
    if (!recipient) {
      try {
        const em = await apiRequest<{ value?: string }>(`/api/support/returns/party-email?no=${enc}`);
        recipient = em.data?.value ?? '';
      } catch { /* fallback */ }
    }
    setEmailCtx({ row: r, entityId, recipient });
  };

  const openWaFlow = async (r: ReturnSummaryDto) => {
    const enc = encodeURIComponent(r.no);
    let docId = 0;
    let rowVersion = 0;
    let phone = '';
    try {
      const res = await apiRequest<{ id?: number }>(`/api/support/resolve-record?moduleKey=PURCHASE_RETURN&reference=${enc}`);
      docId = res.data?.id ?? 0;
    } catch { /* fallback */ }
    try {
      const det = await apiRequest<ReturnDetailsDto>(`/api/returns/details?no=${enc}`);
      rowVersion = det.data?.rowVersion ?? 0;
    } catch { /* fallback */ }
    if (r.invoice) {
      try {
        const p = await apiRequest<PurchaseDto>(`/api/operations/purchases/by-invoice?invoiceNo=${encodeURIComponent(r.invoice)}`);
        phone = p.data?.supplier?.phone ?? '';
      } catch { /* fallback */ }
    }
    setWaCtx({ row: r, docId, rowVersion, phone });
  };

  const m = query.data?.metrics;
  const kpis: KpiCardItem[] = [
    { id: 'tot', label: 'Total Returns', value: formatInr(m?.total ?? 0), icon: 'return', tone: 'primary', sublabel: 'Active returns' },
    { id: 'mon', label: 'This Month', value: String(m?.monthCount ?? 0), icon: 'calendar', tone: 'success', sublabel: 'Returns this month' },
    { id: 'cnt', label: 'Return Count', value: String(m?.count ?? query.data?.totalRows ?? 0), icon: 'ledger', tone: 'orange', sublabel: 'Filtered active' },
    { id: 'ref', label: 'Refunded Amount', value: formatInr(m?.refundAmount ?? 0), icon: 'payment', tone: 'purple', sublabel: 'Processed' },
    { id: 'avg', label: 'Average Return', value: formatInr(m?.average ?? 0), icon: 'amount', tone: 'danger', sublabel: 'Per return' },
  ];

  const rows = (query.data?.rows ?? []).map((r, i) => ({ ...r, id: `${r.no}-${i}` }));
  const buildActions = (r: ReturnSummaryDto): ActionMenuItem[] => {
    const up = (r.status ?? '').toUpperCase();
    const isPending = up.includes('PENDING');
    const isApproved = up === 'APPROVED';
    const isInactive = up.includes('CANCEL') || up.includes('REJECT') || up.includes('DELETE');
    const refundAmt = Number(r.refund ?? 0);
    const totalAmt = Number(r.total ?? 0);
    const remaining = Math.max(0, totalAmt - refundAmt);
    const hasRefundActivity = refundAmt > 0.009 || (r.refundStatus ?? '').toUpperCase().includes('PARTIAL') || (r.refundStatus ?? '').toUpperCase().includes('REFUNDED');
    const canQuickApply = isApproved && remaining > 0.009 && canEdit;
    const canCancel = (isPending || isApproved) && refundAmt <= 0.0001;
    const enc = encodeURIComponent(r.no);
    return [
      { id: 'view', label: 'Inspect Return', icon: 'view', onSelect: () => setInspectedNo(r.no) },
      { id: 'posting', label: 'View Posting Flow (GL/Stock/GST)', icon: 'ledger', onSelect: () => setPostingNo(r.no) },
      { id: 'audit', label: 'Audit Trail', icon: 'audit', onSelect: () => openDeepLink({ moduleKey: 'AUDIT', reference: r.no, source: 'Purchase Returns' }) },
      ...(canEdit && !isInactive ? [{ id: 'reason', label: 'Edit Reason', icon: 'edit' as const, onSelect: () => void openEditReason(r) }] : []),
      ...(r.invoice ? [{ id: 'orig', label: 'View Original Purchase', icon: 'purchase' as const, onSelect: () => openDeepLink({ moduleKey: 'PURCHASE', reference: r.invoice, source: 'Purchase Returns' }) }] : []),
      ...(isApproved && onOpenLinkedNote ? [{ id: 'dn', label: 'View Linked Debit Note', icon: 'wallet' as const, onSelect: () => onOpenLinkedNote(r.no) }] : []),
      ...(isPending && canApprove
        ? [
            { id: 'app', label: 'Approve Return', icon: 'approve' as const, dividerBefore: true, onSelect: () => setConfirmState({ title: 'Approve Purchase Return', message: `Approve ${r.no}? Stock and debit note postings will apply.`, onConfirm: () => actionMut.mutate({ url: `/api/returns/approve-by-no?no=${enc}`, method: 'POST' }) }) },
            { id: 'rej', label: 'Reject Return', icon: 'reject' as const, onSelect: () => setReasonTarget({ no: r.no, mode: 'REJECT', value: '' }) },
            { id: 'rev', label: 'Return for Revision', icon: 'return' as const, onSelect: () => setReasonTarget({ no: r.no, mode: 'REVISION', value: '' }) },
          ]
        : []),
      ...(isPending && canEdit
        ? [{ id: 'wd', label: 'Withdraw Return', icon: 'cancel' as const, onSelect: () => setReasonTarget({ no: r.no, mode: 'WITHDRAW', value: '' }) }]
        : []),
      ...(isApproved && canEdit && remaining > 0.009
        ? [{ id: 'refund', label: 'Record Refund', icon: 'payment' as const, dividerBefore: true, onSelect: () => setRefundTarget(r) }]
        : []),
      ...(hasRefundActivity
        ? [{ id: 'hist', label: 'View Payments & Refunds', icon: 'wallet' as const, onSelect: () => setRefundTarget(r) }]
        : []),
      ...(canQuickApply
        ? [{ id: 'qa', label: 'Quick Apply (Offset Bills)', icon: 'transfer' as const, onSelect: () => setConfirmState({ title: 'Quick Apply Debit Note / Return', message: `Apply ${r.no} (${formatInr(remaining)}) to outstanding supplier bills in FIFO order?`, onConfirm: () => actionMut.mutate({ url: `/api/returns/quick-apply-by-no?no=${enc}`, method: 'POST' }) }) }]
        : []),
      { id: 'pdf', label: 'Print / PDF', icon: 'pdf', dividerBefore: true, onSelect: () => setPreviewNo(r.no) },
      { id: 'excel', label: 'View / Download Excel', icon: 'excel', onSelect: () => void downloadOfficialDocument('PURCHASE_RETURN', r.no, 'XLSX').catch((e) => pushToast({ tone: 'danger', title: 'Excel Failed', body: String(e) })) },
      ...(canEmail ? [{ id: 'email', label: 'Send Email', icon: 'email' as const, onSelect: () => void openEmailFlow(r) }] : []),
      ...(canWhatsapp ? [{ id: 'wa', label: 'Send WhatsApp', icon: 'whatsapp' as const, onSelect: () => void openWaFlow(r) }] : []),
      ...(canCancel && canCancelPerm
        ? [{ id: 'cancel', label: 'Cancel Return', icon: 'cancel' as const, dividerBefore: true, onSelect: () => setConfirmState({ title: 'Cancel Purchase Return', message: `Cancel ${r.no} and reverse its stock movement?`, onConfirm: () => actionMut.mutate({ url: `/api/returns/cancel-by-no?no=${enc}&sales=false`, method: 'POST' }) }) }]
        : []),
      ...(canDelete && canCancel
        ? [{ id: 'del', label: 'Delete Return', icon: 'delete' as const, onSelect: () => setConfirmState({ title: 'Delete Purchase Return', message: `Delete ${r.no}? Audit record will be retained as DELETED and active stock movement reversed.`, onConfirm: () => actionMut.mutate({ url: `/api/returns/delete-by-no?no=${enc}&sales=false`, method: 'DELETE' }) }) }]
        : []),
    ];
  };

  const columns = useMemo<ColumnDef<ReturnSummaryDto & { id: string }>[]>(
    () => [
      { accessorKey: 'no', header: 'Return No.', cell: ({ row }) => <ErpButton size="sm" roleVariant="ghost" onClick={() => setInspectedNo(row.original.no)}><span className="erp-mono erp-fg-orange font-bold">{row.original.no}</span></ErpButton> },
      { accessorKey: 'date', header: 'Return Date', cell: ({ row }) => formatBusinessDate(row.original.date) },
      {
        accessorKey: 'invoice',
        header: 'Purchase No.',
        cell: ({ row }) =>
          row.original.invoice ? (
            <ErpButton size="sm" roleVariant="ghost" onClick={() => openDeepLink({ moduleKey: 'PURCHASE', reference: row.original.invoice, source: 'Purchase Returns' })}>
              <span className="erp-mono erp-fg-indigo">{row.original.invoice}</span>
            </ErpButton>
          ) : '—',
      },
      { accessorKey: 'party', header: 'Supplier' },
      { accessorKey: 'total', header: 'Total Amount (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-warning font-bold">{formatInr(row.original.total ?? 0)}</span>, meta: { align: 'right' } },
      { accessorKey: 'refund', header: 'Refund Amount (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-success">{formatInr(row.original.refund ?? 0)}</span>, meta: { align: 'right' } },
      { accessorKey: 'status', header: 'Return Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'PENDING'} />, meta: { align: 'center' } },
      { accessorKey: 'refundStatus', header: 'Refund Status', cell: ({ row }) => <StatusBadge status={row.original.refundStatus ?? 'PENDING'} />, meta: { align: 'center' } },
      { id: 'actions', header: 'Actions', cell: ({ row }) => <ActionMenu items={buildActions(row.original)} />, meta: { align: 'center' } },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canApprove, canEdit, canDelete, canEmail, canWhatsapp, canCancelPerm, onOpenLinkedNote]
  );

  const exportAllFormat = async (fmt: 'XLSX' | 'CSV') => {
    try {
      const all = await fetchAllFilteredPages<ReturnSummaryDto>((idx, size) => {
        const p = new URLSearchParams({ type: 'PURCHASE RETURN', page: String(idx), size: String(size) });
        if (q.trim()) p.set('q', q.trim());
        if (partyFilter) p.set('party', partyFilter);
        if (statusFilter) p.set('status', statusFilter);
        if (fromDate) p.set('from', fromDate);
        if (toDate) p.set('to', toDate);
        return `/api/returns/page?${p.toString()}`;
      });
      const headers = ['Return No.', 'Return Date', 'Purchase No.', 'Supplier', 'Total Amount (₹)', 'Refund Amount (₹)', 'Return Status', 'Refund Status'];
      const mapped = all.map((r) => [r.no, formatBusinessDate(r.date), r.invoice, r.party, Number(r.total ?? 0), Number(r.refund ?? 0), r.status, r.refundStatus]);
      const fileName = `purchase-returns-${todayBusinessIso()}.${fmt === 'XLSX' ? 'xlsx' : 'csv'}`;
      if (fmt === 'XLSX') {
        triggerXlsxDownload(fileName, 'Purchase Returns', headers, mapped);
      } else {
        triggerCsvDownload(fileName, headers, mapped);
      }
      recordDownloadTransfer({ category: 'EXPORT', fileFormat: fmt, moduleName: 'PURCHASE_RETURN', fileName, status: 'COMPLETED' });
      pushToast({ tone: 'success', title: `Export ${fmt} Complete`, body: `${all.length} purchase return(s) exported.` });
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Export Failed', body: err instanceof Error ? err.message : 'Error' });
    }
  };

  const exportAllPdf = async () => {
    try {
      const all = await fetchAllFilteredPages<ReturnSummaryDto>((idx, size) => {
        const p = new URLSearchParams({ type: 'PURCHASE RETURN', page: String(idx), size: String(size) });
        if (q.trim()) p.set('q', q.trim());
        if (partyFilter) p.set('party', partyFilter);
        if (statusFilter) p.set('status', statusFilter);
        if (fromDate) p.set('from', fromDate);
        if (toDate) p.set('to', toDate);
        return `/api/returns/page?${p.toString()}`;
      });
      openPrintableRegisterPdf({
        title: 'Purchase Return Register',
        companyName: settings.companyName,
        subtitle: `${fromDate || 'All'} to ${toDate || 'Today'}`,
        headers: ['Return No.', 'Date', 'Purchase No.', 'Supplier', 'Total (₹)', 'Refund (₹)', 'Status', 'Refund Status'],
        rows: all.map((r) => [r.no, formatBusinessDate(r.date), r.invoice ?? '', r.party ?? '', formatInr(r.total ?? 0), formatInr(r.refund ?? 0), r.status ?? '', r.refundStatus ?? '']),
        moduleName: 'PURCHASE_RETURN',
      });
    } catch (err) {
      pushToast({ tone: 'danger', title: 'PDF Export Failed', body: err instanceof Error ? err.message : 'Error' });
    }
  };

  const det = detailQ.data;
  const filterBar = (
    <div className="space-y-2.5">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
        <ErpInput placeholder="Search return, purchase or supplier..." value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <ErpSelect value={partyFilter} onChange={(e) => { setPartyFilter(e.target.value); setPage(1); }}>
          <option value="">All Suppliers</option>
          {(query.data?.parties ?? []).map((p) => <option key={p} value={p}>{p}</option>)}
        </ErpSelect>
        <ErpDatePicker value={customFrom} onChange={(v) => { setCustomFrom(v); setPage(1); }} />
        <ErpDatePicker value={customTo} onChange={(v) => { setCustomTo(v); setPage(1); }} />
        <ErpSelect value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
          <option value="">All Statuses</option>
          <option value="PENDING APPROVAL">PENDING APPROVAL</option>
          <option value="APPROVED">APPROVED</option>
          <option value="REJECTED">REJECTED</option>
          <option value="CANCELLED">CANCELLED</option>
        </ErpSelect>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <QuickDatePresetsBar value={preset} onChange={(p) => { setPreset(p); setCustomFrom(''); setCustomTo(''); setPage(1); }} />
        <div className="flex gap-2">
          {!embedded ? <ExportMenu disabled={!canExport} onExportExcel={canExport ? () => void exportAllFormat('XLSX') : undefined} onExportCsv={canExport ? () => void exportAllFormat('CSV') : undefined} onExportPdf={canExport ? () => void exportAllPdf() : undefined} /> : null}
          <ErpButton size="sm" roleVariant="secondary" icon="filter" onClick={() => { setPreset('ALL'); setCustomFrom(''); setCustomTo(''); setQ(''); setPartyFilter(''); setStatusFilter(''); setPage(1); }}>Reset</ErpButton>
        </div>
      </div>
    </div>
  );

  const tableEl = (
    <ErpDataTable data={rows} columns={columns} isLoading={query.isLoading} onRowClick={(r) => setInspectedNo(r.no)} page={page} pageSize={25} totalRows={query.data?.totalRows ?? rows.length} onPageChange={setPage} hideCsvButton onExportCsv={() => void exportAllFormat('CSV')} emptyMessage="No purchase returns found." />
  );

  const reasonTitle =
    reasonTarget?.mode === 'EDIT'
      ? `Edit Reason — ${reasonTarget.no}`
      : reasonTarget?.mode === 'REVISION'
        ? `Return for Revision — ${reasonTarget.no}`
        : reasonTarget?.mode === 'WITHDRAW'
          ? `Withdraw Return — ${reasonTarget.no}`
          : `Reject Return — ${reasonTarget?.no ?? ''}`;

  return (
    <>
      {embedded ? (
        <div className="space-y-3">
          {filterBar}
          {tableEl}
        </div>
      ) : (
        <RegisterPageTemplate
          title="Purchase Return Register"
          subtitle="Manage supplier returns, debit notes and refunds"
          icon="return"
          actions={
            <div className="flex flex-wrap gap-2">
              {canEdit ? <ErpButton roleVariant="create" size="sm" icon="create" onClick={() => setPickPurchaseOpen(true)}>Create Purchase Return</ErpButton> : null}
              <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void query.refetch()}>Refresh</ErpButton>
            </div>
          }
          kpis={<KpiCardRow items={kpis} />}
          filters={filterBar}
          table={tableEl}
        />
      )}

      {inspectedNo ? (
        <DocumentInspectionModal
          open
          docNumber={inspectedNo}
          partyName={det?.party ?? '—'}
          status={det?.status ?? 'PENDING'}
          overviewCards={[
            { label: 'Purchase No.', value: det?.invoice ?? '—', tone: 'indigo', icon: 'purchase' },
            { label: 'Total Amount', value: formatInr(det?.total ?? 0), tone: 'orange', icon: 'amount' },
            { label: 'Refunded', value: formatInr(det?.refund ?? 0), tone: 'success', icon: 'payment' },
            { label: 'Refund Status', value: det?.refundStatus ?? 'PENDING', tone: 'warning', icon: 'wallet' },
          ]}
          tabs={[
            {
              id: 'lines',
              label: `Returned Lines (${det?.lines?.length ?? 0})`,
              icon: 'item',
              content: (
                <div className="space-y-2 text-xs">
                  {(det?.lines ?? []).map((l, idx) => (
                    <div key={`${l.code}-${idx}`} className="erp-card p-3 flex justify-between gap-2">
                      <div><strong>{l.name}</strong> <span className="erp-mono erp-fg-neutral">({l.code})</span><div className="erp-fg-neutral">Qty: {l.quantity} {l.unit} • Reason: {l.reason || '—'}</div></div>
                      <strong className="erp-mono erp-fg-orange">{formatInr(l.amount ?? 0)}</strong>
                    </div>
                  ))}
                </div>
              ),
            },
            {
              id: 'refunds',
              label: `Refund Ledger (${refundsQ.data?.length ?? 0})`,
              icon: 'payment',
              content: (
                <div className="space-y-2 text-xs">
                  {(refundsQ.data ?? []).map((rf) => (
                    <div key={rf.id} className="erp-card p-3 flex flex-wrap justify-between gap-2">
                      <div><strong className="erp-mono">{rf.reference || `RF-${rf.id}`}</strong> • {formatBusinessDate(rf.date)} • {rf.mode}</div>
                      <strong className="erp-mono erp-fg-success">{formatInr(rf.amount ?? 0)}</strong>
                    </div>
                  ))}
                  {!(refundsQ.data?.length) ? <div className="erp-fg-neutral">No refunds recorded yet.</div> : null}
                  <div className="flex justify-end pt-1">
                    <ErpButton
                      size="sm"
                      roleVariant="save"
                      icon="payment"
                      onClick={() => {
                        const match = (query.data?.rows ?? []).find((x) => x.no === inspectedNo);
                        if (match) setRefundTarget(match);
                      }}
                    >
                      Open Full Refund Workspace
                    </ErpButton>
                  </div>
                </div>
              ),
            },
            {
              id: 'info',
              label: 'Details & Notes',
              icon: 'edit',
              content: (
                <div className="space-y-2 text-xs">
                  <div className="erp-card p-3 flex flex-wrap items-center gap-2">
                    <span>Original Purchase:</span>
                    {det?.invoice ? (
                      <ErpButton size="sm" roleVariant="view" icon="link" onClick={() => openDeepLink({ moduleKey: 'PURCHASE', reference: det.invoice, source: 'Purchase Return Inspector' })}>{det.invoice}</ErpButton>
                    ) : <strong>—</strong>}
                  </div>
                  <div className="erp-card p-3 space-y-1">
                    <div>Date: {formatBusinessDate(det?.date)}</div>
                    <div>Notes: {det?.notes || '—'}</div>
                    <div>Created: {det?.createdAt || '—'}</div>
                  </div>
                </div>
              ),
            },
          ]}
          dockActions={(() => {
            const rowMatch = (query.data?.rows ?? []).find((x) => x.no === inspectedNo);
            const st = (det?.status ?? '').toUpperCase();
            const isPending = st.includes('PENDING');
            const isCancelled = st.includes('CANCEL') || st.includes('REJECT');
            const isApproved = st === 'APPROVED' || st.includes('SETTLED') || st.includes('PARTIAL');
            return [
              { id: 'edit', label: 'Edit Reason', icon: 'edit' as const, roleVariant: 'edit' as const, disabled: !canEdit || isCancelled || !rowMatch, onClick: () => { if (rowMatch) void openEditReason(rowMatch); } },
              { id: 'orig', label: det?.invoice ? `Original Purchase (${det.invoice})` : 'Original Purchase', icon: 'purchase' as const, roleVariant: 'secondary' as const, disabled: !det?.invoice, onClick: () => openDeepLink({ moduleKey: 'PURCHASE', reference: det?.invoice, source: 'Purchase Return Inspector' }) },
              { id: 'refund', label: 'Refund Workspace', icon: 'payment' as const, roleVariant: 'save' as const, disabled: !isApproved || !rowMatch, onClick: () => { if (rowMatch) setRefundTarget(rowMatch); } },
              { id: 'pdf', label: 'Official PDF', icon: 'pdf' as const, roleVariant: 'export' as const, onClick: () => setPreviewNo(inspectedNo) },
              { id: 'email', label: 'Email', icon: 'email' as const, roleVariant: 'comms' as const, disabled: !canEmail || !rowMatch, onClick: () => { if (rowMatch) void openEmailFlow(rowMatch); } },
              { id: 'wa', label: 'WhatsApp', icon: 'whatsapp' as const, roleVariant: 'save' as const, disabled: !canWhatsapp || !rowMatch, onClick: () => { if (rowMatch) void openWaFlow(rowMatch); } },
              { id: 'posting', label: 'View Posting Flow', icon: 'ledger' as const, roleVariant: 'primary' as const, onClick: () => setPostingNo(inspectedNo) },
              { id: 'audit', label: 'Audit Trail', icon: 'audit' as const, roleVariant: 'secondary' as const, onClick: () => openDeepLink({ moduleKey: 'AUDIT', reference: inspectedNo, source: 'Purchase Return Inspector' }) },
              { id: 'eway', label: 'E-Way Bill Center', icon: 'challan' as const, roleVariant: 'secondary' as const, onClick: () => openDeepLink({ moduleKey: 'COMPLIANCE', reference: inspectedNo, source: 'Purchase Return Inspector' }) },
              ...(isPending ? [
                { id: 'app', label: 'Approve Return', icon: 'approve' as const, roleVariant: 'approve' as const, disabled: !canApprove, onClick: () => actionMut.mutate({ url: `/api/returns/approve-by-no?no=${encodeURIComponent(inspectedNo)}`, method: 'POST' }) },
                { id: 'rej', label: 'Reject Return', icon: 'reject' as const, roleVariant: 'reject' as const, disabled: !canApprove, onClick: () => setReasonTarget({ no: inspectedNo, mode: 'REJECT', value: '', rowVersion: det?.rowVersion }) },
              ] : []),
              { id: 'close', label: 'Close', icon: 'cancel' as const, roleVariant: 'ghost' as const, onClick: () => setInspectedNo(null) },
            ];
          })()}
          onClose={() => setInspectedNo(null)}
        />
      ) : null}

      <ModalFrame open={pickPurchaseOpen} size="lg" title="Select Purchase Bill for Return" icon="purchase" onClose={() => setPickPurchaseOpen(false)}>
        <div className="space-y-2 max-h-96 overflow-y-auto text-xs">
          {(purchasePickQ.data ?? []).map((p) => (
            <div key={p.id} className="erp-card p-3 flex items-center justify-between gap-2">
              <div><strong className="erp-mono erp-fg-orange">{p.invoiceNo}</strong> • {p.supplier?.name || '—'} • {formatInr(p.totalAmount ?? 0)}</div>
              <ErpButton size="sm" roleVariant="create" icon="return" onClick={() => { setPickPurchaseOpen(false); setCreateForPurchase({ invoiceNo: p.invoiceNo, partyId: Number(p.supplier?.id ?? 0) }); }}>Select</ErpButton>
            </div>
          ))}
        </div>
      </ModalFrame>

      {createForPurchase ? (
        <CreateSalesReturnModal open returnType="PURCHASE RETURN" invoiceNo={createForPurchase.invoiceNo} partyId={createForPurchase.partyId} onCreated={() => invalidateAll()} onClose={() => setCreateForPurchase(null)} />
      ) : null}

      <ReturnRefundModal
        open={Boolean(refundTarget)}
        returnType="PURCHASE RETURN"
        returnRow={refundTarget}
        onClose={() => setRefundTarget(null)}
        onUpdated={invalidateAll}
      />

      <ModalFrame open={Boolean(reasonTarget)} title={reasonTitle} icon={reasonTarget?.mode === 'EDIT' ? 'edit' : 'reject'} onClose={() => setReasonTarget(null)}>
        <form
          className="space-y-3"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (!reasonTarget) return;
            const trimmed = reasonTarget.value.trim();
            if (!trimmed) {
              pushToast({ tone: 'warning', title: 'Reason Required', body: 'Please enter a non-blank reason.' });
              return;
            }
            const enc = encodeURIComponent(reasonTarget.no);
            const val = encodeURIComponent(trimmed);
            if (reasonTarget.mode === 'EDIT') {
              actionMut.mutate({ url: `/api/returns/update-by-no?no=${enc}`, method: 'PUT', body: { field: 'reason', value: trimmed, expectedRowVersion: reasonTarget.rowVersion ?? 0 } });
            } else if (reasonTarget.mode === 'REVISION') {
              actionMut.mutate({ url: `/api/returns/return-revision-by-no?no=${enc}&reason=${val}`, method: 'POST' });
            } else if (reasonTarget.mode === 'WITHDRAW') {
              actionMut.mutate({ url: `/api/returns/withdraw-by-no?no=${enc}&reason=${val}`, method: 'POST' });
            } else {
              actionMut.mutate({ url: `/api/returns/reject-by-no?no=${enc}&reason=${val}`, method: 'POST' });
            }
          }}
        >
          <FormField label="Reason / Remark" required htmlFor="prr-rsn">
            <ErpTextarea id="prr-rsn" rows={3} disabled={reasonTarget?.loading} value={reasonTarget?.value ?? ''} onChange={(e) => setReasonTarget((p) => (p ? { ...p, value: e.target.value } : null))} />
          </FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setReasonTarget(null)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant={reasonTarget?.mode === 'EDIT' ? 'save' : 'reject'} disabled={actionMut.isPending || reasonTarget?.loading}>Submit</ErpButton>
          </div>
        </form>
      </ModalFrame>

      <ModalFrame open={Boolean(confirmState)} title={confirmState?.title ?? 'Confirm'} icon="warning" onClose={() => setConfirmState(null)}>
        <div className="space-y-3 text-xs">
          <p className="m-0">{confirmState?.message}</p>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setConfirmState(null)}>Cancel</ErpButton>
            <ErpButton roleVariant="approve" onClick={() => { const fn = confirmState?.onConfirm; setConfirmState(null); fn?.(); }}>Confirm</ErpButton>
          </div>
        </div>
      </ModalFrame>

      {previewNo ? <OfficialDocPreviewModal open type="PURCHASE_RETURN" docNumber={previewNo} onClose={() => setPreviewNo(null)} /> : null}
      {postingNo ? <PostingFlowModal open docType="PURCHASE_RETURN" docNo={postingNo} onClose={() => setPostingNo(null)} /> : null}
      {emailCtx ? (
        <EmailDispatchModal
          open
          entityType="PURCHASE_RETURN"
          renderType="PURCHASE_RETURN"
          entityId={emailCtx.entityId}
          referenceNo={emailCtx.row.no}
          defaultRecipient={emailCtx.recipient}
          defaultSubject={`Purchase Return ${emailCtx.row.no} — ${settings.companyName}`}
          defaultBody={`Dear ${emailCtx.row.party || 'Supplier'},\n\nPlease find attached Purchase Return ${emailCtx.row.no} for ${formatInr(emailCtx.row.total ?? 0)}.\n\nRegards,\n${settings.companyName}`}
          partyType="SUPPLIER"
          partyName={emailCtx.row.party ?? ''}
          totalAmount={Number(emailCtx.row.total ?? 0)}
          statusBadge={emailCtx.row.status}
          documentDate={emailCtx.row.date}
          onSent={() => void qc.invalidateQueries({ queryKey: ['returns'] })}
          onClose={() => setEmailCtx(null)}
        />
      ) : null}
      {waCtx ? (
        <WhatsappDispatchModal
          open
          documentType="PURCHASE_RETURN"
          documentNumber={waCtx.row.no}
          documentId={waCtx.docId}
          defaultPhone={waCtx.phone}
          defaultMessage={`Purchase Return ${waCtx.row.no} from ${settings.companyName} for ${formatInr(waCtx.row.total ?? 0)}.`}
          rowVersion={waCtx.rowVersion}
          partyName={waCtx.row.party ?? ''}
          totalAmount={Number(waCtx.row.total ?? 0)}
          documentDate={waCtx.row.date}
          onSent={() => void qc.invalidateQueries({ queryKey: ['returns'] })}
          onClose={() => setWaCtx(null)}
        />
      ) : null}
    </>
  );
}
