import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu, type ActionMenuItem } from '../../components/erp/ActionMenu';
import { ExportMenu } from '../../components/erp/ExportMenu';
import { ErpButton, ErpDatePicker, ErpInput, ErpSelect, ErpTextarea, FormField, StatusBadge } from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { QuickDatePresetsBar } from '../../components/erp/FilterBars';
import { KpiCardRow, type KpiCardItem } from '../../components/erp/KpiCardRow';
import { useToast } from '../../components/erp/ToastProvider';
import { DocumentInspectionModal, ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import { RegisterPageTemplate } from '../../components/templates/PageTemplates';
import { apiRequest, fetchAuthenticatedBlob, uploadBinary } from '../../core/api/httpClient';
import type { ReturnDetailsDto, ReturnPageDto, ReturnRefundRowDto, ReturnSummaryDto, SaleDto } from '../../core/api/salesTypes';
import { useAuth } from '../../core/auth/permissions';
import { formatBusinessDate, formatInr, resolveDatePreset, todayBusinessIso, type QuickDatePreset } from '../../core/clock/businessClock';
import { downloadOfficialDocument } from '../../core/documents/officialDocs';
import { triggerCsvDownload } from '../../core/export/exportCsv';
import { fetchAllFilteredPages, recordDownloadTransfer } from '../../core/export/exportRegister';
import { useLookupValues } from '../../core/lookups/useLookups';
import { CreateSalesReturnModal, EmailDispatchModal, OfficialDocPreviewModal, WhatsappDispatchModal } from './components/SalesDialogs';
import { PostingFlowModal } from './components/PostingFlowModal';

interface MasterLookupItem {
  lookupValue: string;
  description?: string;
  active?: boolean;
}

const ALLOWED_PROOF_EXT = /\.(pdf|png|jpe?g)$/i;
const MAX_PROOF_BYTES = 25 * 1024 * 1024;

export function SalesReturnsPage() {
  const [page, setPage] = useState(1);
  const [preset, setPreset] = useState<QuickDatePreset>('THIS_FY');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [partyFilter, setPartyFilter] = useState('');

  const [inspectedNo, setInspectedNo] = useState<string | null>(null);
  const [reasonTarget, setReasonTarget] = useState<{ no: string; mode: 'EDIT' | 'REJECT'; value: string; rowVersion?: number; loading?: boolean } | null>(null);
  const [confirmState, setConfirmState] = useState<{ title: string; message: string; onConfirm: () => void } | null>(null);
  const [refundTarget, setRefundTarget] = useState<ReturnSummaryDto | null>(null);
  const [postingNo, setPostingNo] = useState<string | null>(null);
  const [refundType, setRefundType] = useState<'FULL' | 'PARTIAL'>('FULL');
  const [refundForm, setRefundForm] = useState({ date: todayBusinessIso(), amount: '', mode: '', reference: '', bankAccount: '', refundedParty: '', notes: '' });
  const [refundFile, setRefundFile] = useState<File | null>(null);
  const [pickSaleOpen, setPickSaleOpen] = useState(false);
  const [createForSale, setCreateForSale] = useState<{ invoiceNo: string; partyId: number } | null>(null);
  const [previewNo, setPreviewNo] = useState<string | null>(null);
  const [emailCtx, setEmailCtx] = useState<{ row: ReturnSummaryDto; entityId: number; recipient: string } | null>(null);
  const [waCtx, setWaCtx] = useState<{ row: ReturnSummaryDto; docId: number; rowVersion: number; phone: string } | null>(null);

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { session, hasPermission, isAdmin } = useAuth();
  const canEdit = isAdmin || hasPermission('SALES.EDIT');
  const canApprove = isAdmin || hasPermission('SALES.APPROVE');
  const canDelete = isAdmin || hasPermission('SALES.DELETE');
  const canExport = isAdmin || hasPermission('SALES.EXPORT');
  const canEmail = isAdmin || hasPermission('SALES.EMAIL') || hasPermission('COMMUNICATION.CREATE');
  const canWhatsapp = isAdmin || hasPermission('SALES.WHATSAPP') || canEmail;
  const canCancelPerm = isAdmin || hasPermission('SALES.CANCEL') || canEdit;
  const { openDeepLink, consumeForView } = useDeepLink();

  const modesQ = useLookupValues('PAYMENT_MODE');

  useEffect(() => {
    const target = consumeForView('sales-returns');
    if (!target || !target.reference) return;
    setPreset('ALL');
    setCustomFrom('');
    setCustomTo('');
    setQ(target.reference);
    setPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const bankLookupsQ = useQuery({
    queryKey: ['master', 'lookups', 'BANK_ACCOUNT'],
    enabled: Boolean(refundTarget),
    queryFn: async ({ signal }) =>
      (await apiRequest<MasterLookupItem[]>('/api/master/lookups/by-category-code?code=BANK_ACCOUNT', { signal })).data ?? [],
  });

  const isCashMode = refundForm.mode.trim().toLowerCase().includes('cash');

  useEffect(() => {
    if (refundTarget && !refundForm.mode && modesQ.data?.length) {
      setRefundForm((p) => ({ ...p, mode: modesQ.data?.[0] ?? '' }));
    }
  }, [refundTarget, refundForm.mode, modesQ.data]);

  useEffect(() => {
    if (isCashMode && refundForm.bankAccount) {
      setRefundForm((p) => ({ ...p, bankAccount: '' }));
    }
  }, [isCashMode, refundForm.bankAccount]);

  const presetRange = resolveDatePreset(preset);
  const fromDate = customFrom || presetRange.from;
  const toDate = customTo || presetRange.to;

  const query = useQuery({
    queryKey: ['returns', 'SALES RETURN', page, q, statusFilter, partyFilter, fromDate, toDate],
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams({ type: 'SALES RETURN', page: String(Math.max(0, page - 1)), size: '25' });
      if (q.trim()) p.set('q', q.trim());
      if (statusFilter) p.set('status', statusFilter);
      if (partyFilter) p.set('party', partyFilter);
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
    queryKey: ['returns', 'refunds', refundTarget?.no ?? inspectedNo],
    enabled: Boolean(refundTarget?.no ?? inspectedNo),
    queryFn: async ({ signal }) => {
      const no = refundTarget?.no ?? inspectedNo ?? '';
      return (await apiRequest<ReturnRefundRowDto[]>(`/api/returns/refund-rows?no=${encodeURIComponent(no)}`, { signal })).data ?? [];
    },
  });

  const salesPickQ = useQuery({
    queryKey: ['operations', 'sales', 'for-return-pick'],
    enabled: pickSaleOpen,
    queryFn: async ({ signal }) => (await apiRequest<SaleDto[]>('/api/operations/sales', { signal })).data ?? [],
  });

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ['returns'] });
    void qc.invalidateQueries({ queryKey: ['operations', 'sales'] });
    void qc.invalidateQueries({ queryKey: ['inventory'] });
    void qc.invalidateQueries({ queryKey: ['master', 'items'] });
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

  const removeProofMut = useMutation({
    mutationFn: async (refundId: number) => apiRequest(`/api/support/return-refunds/${refundId}/attachment-file`, { method: 'DELETE' }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Refund Proof Removed' });
      void qc.invalidateQueries({ queryKey: ['returns', 'refunds'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Remove Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const openEditReason = async (r: ReturnSummaryDto) => {
    setReasonTarget({ no: r.no, mode: 'EDIT', value: r.reason ?? '', rowVersion: undefined, loading: true });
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
      const resolved = await apiRequest<{ id?: number }>(`/api/support/resolve-record?moduleKey=SALES_RETURN&reference=${enc}`);
      entityId = resolved.data?.id ?? 0;
    } catch { /* fallback 0 */ }
    if (!recipient) {
      try {
        const em = await apiRequest<{ value?: string }>(`/api/support/returns/party-email?no=${enc}`);
        recipient = em.data?.value ?? '';
      } catch { /* leave empty */ }
    }
    setEmailCtx({ row: r, entityId, recipient });
  };

  const openWaFlow = async (r: ReturnSummaryDto) => {
    const enc = encodeURIComponent(r.no);
    let docId = 0;
    let rowVersion = 0;
    let phone = '';
    try {
      const resolved = await apiRequest<{ id?: number }>(`/api/support/resolve-record?moduleKey=SALES_RETURN&reference=${enc}`);
      docId = resolved.data?.id ?? 0;
    } catch { /* fallback */ }
    try {
      const det = await apiRequest<ReturnDetailsDto>(`/api/returns/details?no=${enc}`);
      rowVersion = det.data?.rowVersion ?? 0;
    } catch { /* fallback */ }
    if (r.invoice) {
      try {
        const sale = await apiRequest<SaleDto>(`/api/operations/sales/by-invoice?invoiceNo=${encodeURIComponent(r.invoice)}`);
        phone = sale.data?.customer?.phone ?? '';
      } catch { /* fallback */ }
    }
    setWaCtx({ row: r, docId, rowVersion, phone });
  };

  const refundMut = useMutation({
    mutationFn: async () => {
      if (!refundTarget) return { warning: undefined as string | undefined, staged: undefined };
      const remaining = Math.max(0, Number(refundTarget.total ?? 0) - Number(refundTarget.refund ?? 0));
      const amt = Number(refundForm.amount);
      if (!refundForm.date.trim()) throw new Error('Select a refund date.');
      if (!refundForm.mode.trim()) throw new Error('Select a payment mode.');
      if (!Number.isFinite(amt) || amt <= 0) throw new Error('Enter a refund amount > 0.');
      if (amt > remaining + 0.001) throw new Error(`Refund cannot exceed remaining balance (${formatInr(remaining)}).`);
      if (!isCashMode && !refundForm.bankAccount.trim()) throw new Error('Select a bank account for non-cash refunds.');
      if (refundFile) {
        if (!ALLOWED_PROOF_EXT.test(refundFile.name)) throw new Error('Only PDF, PNG, JPG, JPEG files are allowed.');
        if (refundFile.size > MAX_PROOF_BYTES) throw new Error('Proof file exceeds 25 MB limit.');
      }
      const res = await apiRequest<{ id?: number }>(`/api/returns/record-refund?no=${encodeURIComponent(refundTarget.no)}`, {
        method: 'POST',
        body: {
          date: refundForm.date,
          amount: amt,
          mode: refundForm.mode.trim(),
          reference: refundForm.reference.trim(),
          bankAccount: isCashMode ? '' : refundForm.bankAccount.trim(),
          refundedParty: refundForm.refundedParty.trim() || refundTarget.party || '',
          notes: refundForm.notes.trim(),
          refundType,
          createdBy: session?.username ?? 'User',
        },
      });
      let warning: string | undefined;
      if (refundFile && res.data?.id && res.data.id > 0 && !res.staged) {
        try {
          await uploadBinary(`/api/support/return-refunds/${res.data.id}/attachment-file`, refundFile, refundFile.name);
        } catch (err) {
          warning = `Refund was saved, but proof upload failed: ${err instanceof Error ? err.message : 'Error'}`;
        }
      }
      return { warning, staged: res.staged };
    },
    onSuccess: (out) => {
      pushToast({
        tone: out?.staged || out?.warning ? 'warning' : 'success',
        title: out?.staged ? 'Refund Staged (HTTP 202)' : out?.warning ? 'Refund Saved (Proof Warning)' : 'Refund Recorded',
        body: out?.warning ?? out?.staged?.userMessage,
      });
      setRefundTarget(null);
      setRefundFile(null);
      invalidateAll();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Refund Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const exportCsv = async () => {
    try {
      const all = await fetchAllFilteredPages<ReturnSummaryDto>((idx, size) => {
        const p = new URLSearchParams({ type: 'SALES RETURN', page: String(idx), size: String(size) });
        if (q.trim()) p.set('q', q.trim());
        if (statusFilter) p.set('status', statusFilter);
        if (partyFilter) p.set('party', partyFilter);
        if (fromDate) p.set('from', fromDate);
        if (toDate) p.set('to', toDate);
        return `/api/returns/page?${p.toString()}`;
      });
      const fileName = `sales-returns-${todayBusinessIso()}.csv`;
      triggerCsvDownload(
        fileName,
        ['Return #', 'Date', 'Invoice #', 'Customer', 'Reason', 'Status', 'Refund Status', 'Total', 'Refunded'],
        all.map((r) => [r.no, formatBusinessDate(r.date), r.invoice, r.party, r.reason, r.status, r.refundStatus, r.total, r.refund])
      );
      recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'CSV', moduleName: 'SALES_RETURN', fileName, status: 'COMPLETED' });
      pushToast({ tone: 'success', title: 'Export All Complete', body: `${all.length} sales return(s) exported.` });
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Export Failed', body: err instanceof Error ? err.message : 'Error' });
    }
  };

  const m = query.data?.metrics;
  const kpis: KpiCardItem[] = [
    { id: 'tot', label: 'Total Returns', value: formatInr(m?.total ?? 0), icon: 'return', tone: 'warning', sublabel: `${m?.count ?? query.data?.totalRows ?? 0} returns` },
    { id: 'mon', label: 'This Month', value: formatInr(m?.monthAmount ?? 0), icon: 'calendar', tone: 'info' },
    { id: 'pend', label: 'Pending Approval', value: formatInr(m?.pendingAmount ?? 0), icon: 'clock', tone: 'orange' },
    { id: 'app', label: 'Approved', value: formatInr(m?.approvedAmount ?? 0), icon: 'approve', tone: 'success' },
    { id: 'ref', label: 'Refunded', value: formatInr(m?.refundAmount ?? 0), icon: 'payment', tone: 'primary' },
  ];

  const buildActions = (r: ReturnSummaryDto): readonly ActionMenuItem[] => {
    const up = (r.status ?? '').toUpperCase();
    const isPending = up.includes('PENDING');
    const isApproved = up === 'APPROVED';
    const isInactive = up.includes('CANCEL') || up.includes('REJECT') || up.includes('DELETE');
    const refundAmt = Number(r.refund ?? 0);
    const totalAmt = Number(r.total ?? 0);
    const bal = Math.max(0, totalAmt - refundAmt);
    const canCancel = (isPending || isApproved) && refundAmt <= 0.0001;
    const canQuickApply = isApproved && refundAmt < totalAmt - 0.009 && canEdit;
    const enc = encodeURIComponent(r.no);
    return [
      { id: 'view', label: 'Inspect Details', icon: 'view', onSelect: () => setInspectedNo(r.no) },
      ...(canEdit && !isInactive ? [{ id: 'reason', label: 'Edit Reason', icon: 'edit' as const, onSelect: () => void openEditReason(r) }] : []),
      ...(canApprove && isPending
        ? [
            { id: 'app', label: 'Approve Return', icon: 'approve' as const, dividerBefore: true, onSelect: () => setConfirmState({ title: 'Approve Sales Return', message: `Approve ${r.no}? This moves stock back into inventory and posts credit adjustments.`, onConfirm: () => actionMut.mutate({ url: `/api/returns/approve-by-no?no=${enc}`, method: 'POST' }) }) },
            { id: 'rej', label: 'Reject Return', icon: 'reject' as const, onSelect: () => setReasonTarget({ no: r.no, mode: 'REJECT', value: '' }) },
          ]
        : []),
      ...(isApproved && canEdit && bal > 0.009
        ? [{
            id: 'ref',
            label: 'Record Refund',
            icon: 'payment' as const,
            dividerBefore: true,
            onSelect: () => {
              setRefundType('FULL');
              setRefundFile(null);
              setRefundForm({ date: todayBusinessIso(), amount: bal.toFixed(2), mode: modesQ.data?.[0] ?? '', reference: '', bankAccount: '', refundedParty: r.party ?? '', notes: '' });
              setRefundTarget(r);
            },
          }]
        : []),
      ...(canQuickApply
        ? [{
            id: 'qa',
            label: 'Quick Apply (Offset)',
            icon: 'transfer' as const,
            onSelect: () => setConfirmState({ title: 'Quick Apply Credit Note / Return', message: `Apply ${r.no} (${formatInr(bal)}) to outstanding unpaid invoices in FIFO order?`, onConfirm: () => actionMut.mutate({ url: `/api/returns/quick-apply-by-no?no=${enc}`, method: 'POST' }) }),
          }]
        : []),
      { id: 'pdf', label: 'View / Print PDF', icon: 'pdf', dividerBefore: true, onSelect: () => setPreviewNo(r.no) },
      { id: 'xlsx', label: 'Download Excel', icon: 'excel', onSelect: () => void downloadOfficialDocument('SALES_RETURN', r.no, 'XLSX').catch((e) => pushToast({ tone: 'danger', title: 'Excel Failed', body: String(e) })) },
      { id: 'flow', label: 'View Posting Flow (GL/Stock/GST)', icon: 'ledger', onSelect: () => setPostingNo(r.no) },
      ...(canEmail ? [{ id: 'em', label: 'Send Email', icon: 'email' as const, onSelect: () => void openEmailFlow(r) }] : []),
      ...(canWhatsapp ? [{ id: 'wa', label: 'Send WhatsApp', icon: 'whatsapp' as const, onSelect: () => void openWaFlow(r) }] : []),
      ...(canCancel && canCancelPerm
        ? [{ id: 'can', label: 'Cancel Return', icon: 'cancel' as const, dividerBefore: true, onSelect: () => setConfirmState({ title: 'Cancel Sales Return', message: `Cancel ${r.no}? Stock and ledger postings will be reversed.`, onConfirm: () => actionMut.mutate({ url: `/api/returns/cancel-by-no?no=${enc}&sales=true`, method: 'POST' }) }) }]
        : []),
      ...(canDelete && canCancel
        ? [{ id: 'del', label: 'Delete Return', icon: 'delete' as const, onSelect: () => setConfirmState({ title: 'Delete Sales Return', message: `Delete ${r.no}? It will be removed from the register (audit retained) and stock reversed.`, onConfirm: () => actionMut.mutate({ url: `/api/returns/delete-by-no?no=${enc}&sales=true`, method: 'DELETE' }) }) }]
        : []),
    ];
  };

  const rows = (query.data?.rows ?? []).map((r) => ({ ...r, id: r.no }));
  const eligibleSales = (salesPickQ.data ?? []).filter((s) => {
    const st = (s.documentStatus ?? '').toUpperCase();
    return st !== 'DELETED' && st !== 'CANCELLED' && st !== 'REJECTED' && st !== 'PENDING APPROVAL' && st !== 'DRAFT';
  });

  const bankOptions = (bankLookupsQ.data ?? [])
    .filter((b) => b.active !== false && b.lookupValue?.trim())
    .map((b) => (b.description?.trim() ? `${b.lookupValue.trim()} - ${b.description.trim()}` : b.lookupValue.trim()));

  const remainingRefund = refundTarget ? Math.max(0, Number(refundTarget.total ?? 0) - Number(refundTarget.refund ?? 0)) : 0;
  const afterRefundBalance = Math.max(0, remainingRefund - (Number(refundForm.amount) || 0));

  // Exact 9-column 1:1 parity with Jasvi-Desktop SalesReturns.fxml
  const columns = useMemo<ColumnDef<ReturnSummaryDto & { id: string }>[]>(
    () => [
      { accessorKey: 'no', header: 'Return No.', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.no}</span>, meta: { widthPercent: 13 } },
      { accessorKey: 'date', header: 'Return Date', cell: ({ row }) => formatBusinessDate(row.original.date), meta: { widthPercent: 9 } },
      {
        accessorKey: 'invoice',
        header: 'Original Invoice',
        cell: ({ row }) => row.original.invoice ? (
          <ErpButton size="sm" roleVariant="ghost" onClick={() => openDeepLink({ moduleKey: 'SALE', reference: row.original.invoice, source: 'Sales Returns' })}>
            <span className="erp-mono erp-fg-indigo">{row.original.invoice}</span>
          </ErpButton>
        ) : '—',
        meta: { widthPercent: 13 },
      },
      { accessorKey: 'party', header: 'Customer', meta: { widthPercent: 15 } },
      { accessorKey: 'total', header: 'Amount (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-warning font-bold">{formatInr(row.original.total ?? 0)}</span>, meta: { widthPercent: 10, align: 'right' } },
      { accessorKey: 'reason', header: 'Reason', meta: { widthPercent: 13 } },
      { accessorKey: 'status', header: 'Return Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'PENDING'} />, meta: { widthPercent: 11, align: 'center' } },
      { accessorKey: 'refundStatus', header: 'Refund Status', cell: ({ row }) => <StatusBadge status={row.original.refundStatus ?? 'UNREFUNDED'} tone="info" />, meta: { widthPercent: 9, align: 'center' } },
      { id: 'actions', header: 'Actions', cell: ({ row }) => <ActionMenu items={buildActions(row.original)} />, meta: { widthPercent: 7, align: 'center' } },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canEdit, canApprove, canDelete, canEmail, canWhatsapp, canCancelPerm, modesQ.data]
  );

  return (
    <>
      <RegisterPageTemplate
        title="Sales Return Register"
        subtitle="Manage customer sales returns, approvals and refunds"
        icon="return"
        actions={
          <div className="flex gap-2">
            {canEdit ? <ErpButton roleVariant="create" size="sm" icon="create" onClick={() => setPickSaleOpen(true)}>Add Sales Return</ErpButton> : null}
            {canExport ? <ExportMenu onExportExcel={() => void exportCsv()} /> : <ExportMenu />}
            <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void query.refetch()}>Refresh</ErpButton>
          </div>
        }
        kpis={<KpiCardRow items={kpis} />}
        filters={
          <div className="space-y-2">
            <QuickDatePresetsBar value={preset} onChange={(p) => { setPreset(p); setCustomFrom(''); setCustomTo(''); setPage(1); }} />
            <div className="grid grid-cols-1 sm:grid-cols-6 gap-2 items-end">
              <ErpInput placeholder="Search return #, invoice, customer..." value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
              <ErpSelect value={partyFilter} onChange={(e) => { setPartyFilter(e.target.value); setPage(1); }}>
                <option value="">All Customers</option>
                {(query.data?.parties ?? []).map((p) => <option key={p} value={p}>{p}</option>)}
              </ErpSelect>
              <ErpSelect value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
                <option value="">All Statuses</option>
                <option value="PENDING APPROVAL">PENDING APPROVAL</option>
                <option value="APPROVED">APPROVED</option>
                <option value="REJECTED">REJECTED</option>
                <option value="CANCELLED">CANCELLED</option>
              </ErpSelect>
              <ErpDatePicker value={customFrom} onChange={(v) => { setCustomFrom(v); setPage(1); }} />
              <ErpDatePicker value={customTo} onChange={(v) => { setCustomTo(v); setPage(1); }} />
              <ErpButton roleVariant="ghost" size="sm" icon="cancel" onClick={() => { setQ(''); setPartyFilter(''); setStatusFilter(''); setCustomFrom(''); setCustomTo(''); setPreset('THIS_FY'); setPage(1); }}>Reset</ErpButton>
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
            onRowClick={(r) => setInspectedNo(r.no)}
            emptyMessage={query.isLoading ? 'Loading sales returns...' : 'No sales returns found.'}
          />
        }
      />

      <ModalFrame open={pickSaleOpen} title="Select Eligible Original Sale Invoice" icon="sales" onClose={() => setPickSaleOpen(false)}>
        <div className="space-y-1.5 max-h-80 overflow-y-auto text-xs">
          {eligibleSales.map((s) => (
            <div key={s.id} className="erp-card p-2.5 flex items-center justify-between gap-2">
              <div><strong className="erp-mono erp-fg-primary">{s.invoiceNo}</strong> • {s.customer?.name ?? '—'} • {formatInr(s.totalAmount ?? 0)}</div>
              <ErpButton size="sm" roleVariant="primary" onClick={() => { setPickSaleOpen(false); setCreateForSale({ invoiceNo: s.invoiceNo, partyId: Number(s.customer?.id ?? 0) }); }}>Select</ErpButton>
            </div>
          ))}
          {eligibleSales.length === 0 ? <p className="text-xs erp-fg-neutral m-0">No eligible active invoices found.</p> : null}
        </div>
      </ModalFrame>

      {createForSale ? <CreateSalesReturnModal open onClose={() => setCreateForSale(null)} invoiceNo={createForSale.invoiceNo} partyId={createForSale.partyId} /> : null}

      <DocumentInspectionModal
        open={Boolean(inspectedNo)}
        icon="return"
        docNumber={inspectedNo ?? ''}
        partyName={detailQ.data?.party ?? ''}
        status={detailQ.data?.status ?? 'PENDING'}
        badges={detailQ.data ? [detailQ.data.refundStatus ?? 'UNREFUNDED', `Pending: ${formatInr(Math.max(0, Number(detailQ.data.total ?? 0) - Number(detailQ.data.refund ?? 0)))}`] : []}
        onCopyNumber={() => { if (inspectedNo) { void navigator.clipboard?.writeText(inspectedNo); pushToast({ tone: 'info', title: 'Copied', body: inspectedNo }); } }}
        onClose={() => setInspectedNo(null)}
        overviewCards={detailQ.data ? [
          { label: 'Original Invoice', value: detailQ.data.invoice || '—', tone: 'indigo', icon: 'sales' },
          { label: 'Customer', value: detailQ.data.party || '—', tone: 'info', icon: 'customer' },
          { label: 'Total Amount', value: formatInr(detailQ.data.total ?? 0), tone: 'warning', icon: 'amount' },
          { label: 'Refunded', value: formatInr(detailQ.data.refund ?? 0), tone: 'success', icon: 'wallet' },
        ] : []}
        tabs={detailQ.data ? [
          {
            id: 'lines',
            label: `Returned Lines (${detailQ.data.lines?.length ?? 0})`,
            icon: 'item',
            content: detailQ.isLoading ? <p className="text-xs erp-fg-neutral m-0">Loading return details...</p> : (
              <div className="space-y-1.5 text-xs">
                {(detailQ.data.lines ?? []).map((l, i) => (
                  <div key={i} className="erp-card p-2.5 flex flex-wrap justify-between gap-2">
                    <span><strong>{l.name ?? l.code}</strong> • {l.quantity} {l.unit ?? ''} • Reason: {l.reason || '—'}</span>
                    <span className="erp-mono font-bold erp-fg-warning">{formatInr(l.amount ?? 0)}</span>
                  </div>
                ))}
              </div>
            ),
          },
          {
            id: 'refunds',
            label: 'Refunds & Settlements',
            icon: 'payment',
            badge: refundsQ.data?.length ?? 0,
            content: (
              <div className="space-y-1.5 text-xs">
                {(refundsQ.data ?? []).length === 0 ? <p className="erp-fg-neutral m-0">No refunds recorded yet.</p> : (refundsQ.data ?? []).map((rf) => (
                  <div key={rf.id} className="erp-card p-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <div>{formatBusinessDate(rf.date)} • {rf.mode} • Ref {rf.reference || '—'} • Bank {rf.bankAccount || '—'}</div>
                      <div className="flex gap-1.5">
                        <StatusBadge status={rf.status ?? 'RECORDED'} tone="success" />
                        {rf.emailStatus ? <StatusBadge status={`Email: ${rf.emailStatus}`} tone="info" /> : null}
                        {rf.notes ? <span className="erp-fg-neutral">{rf.notes}</span> : null}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <strong className="erp-mono erp-fg-success">{formatInr(rf.amount ?? 0)}</strong>
                      {rf.attachment ? (
                        <>
                          <ErpButton
                            size="sm"
                            roleVariant="secondary"
                            icon="attachment"
                            onClick={async () => {
                              try {
                                const blob = await fetchAuthenticatedBlob(`/api/support/return-refunds/${rf.id}/attachment-file`, rf.attachment || 'proof');
                                window.open(blob.blobUrl, '_blank', 'noopener');
                              } catch (err) {
                                pushToast({ tone: 'danger', title: 'Preview Failed', body: err instanceof Error ? err.message : 'Error' });
                              }
                            }}
                          >
                            Proof
                          </ErpButton>
                          {canEdit ? <ErpButton size="sm" roleVariant="delete" icon="delete" onClick={() => setConfirmState({ title: 'Remove Refund Proof', message: 'Remove proof attachment from this refund?', onConfirm: () => removeProofMut.mutate(rf.id) })}>Remove</ErpButton> : null}
                        </>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            ),
          },
          {
            id: 'notes',
            label: 'Notes & Original Document',
            icon: 'link',
            content: (
              <div className="space-y-2 text-xs">
                <div className="erp-card p-3 flex flex-wrap items-center gap-2">
                  <span>Original Invoice:</span>
                  {detailQ.data.invoice ? (
                    <ErpButton size="sm" roleVariant="view" icon="link" onClick={() => openDeepLink({ moduleKey: 'SALE', reference: detailQ.data?.invoice, source: 'Sales Return Inspector' })}>{detailQ.data.invoice}</ErpButton>
                  ) : <strong>—</strong>}
                </div>
                <div className="erp-card p-3">Return Date: <strong>{formatBusinessDate(detailQ.data.date)}</strong> • Status: <strong>{detailQ.data.status}</strong></div>
              </div>
            ),
          },
        ] : []}
        dockActions={detailQ.data ? (() => {
          const det = detailQ.data;
          const rowMatch = (query.data?.rows ?? []).find((x) => x.no === det.no);
          const st = (det.status ?? '').toUpperCase();
          const isPending = st.includes('PENDING');
          const isCancelled = st.includes('CANCEL') || st.includes('REJECT');
          const isApproved = st === 'APPROVED' || st.includes('SETTLED') || st.includes('PARTIAL');
          return [
            { id: 'edit', label: 'Edit Reason', icon: 'edit' as const, roleVariant: 'edit' as const, disabled: !canEdit || isCancelled || !rowMatch, title: isCancelled ? 'Cancelled returns cannot be edited' : undefined, onClick: () => { if (rowMatch) void openEditReason(rowMatch); } },
            { id: 'orig', label: det.invoice ? `Original Invoice (${det.invoice})` : 'Original Invoice', icon: 'sales' as const, roleVariant: 'secondary' as const, disabled: !det.invoice, onClick: () => openDeepLink({ moduleKey: 'SALE', reference: det.invoice, source: 'Sales Return Inspector' }) },
            { id: 'refund', label: 'Record Refund', icon: 'payment' as const, roleVariant: 'save' as const, disabled: !canEdit || !isApproved || !rowMatch, title: !isApproved ? 'Approve return before recording refund' : undefined, onClick: () => { if (rowMatch) setRefundTarget(rowMatch); } },
            { id: 'pdf', label: 'Preview PDF', icon: 'pdf' as const, roleVariant: 'export' as const, onClick: () => setPreviewNo(det.no) },
            { id: 'email', label: 'Email', icon: 'email' as const, roleVariant: 'comms' as const, disabled: !canEmail || !rowMatch, onClick: () => { if (rowMatch) void openEmailFlow(rowMatch); } },
            { id: 'wa', label: 'WhatsApp', icon: 'whatsapp' as const, roleVariant: 'save' as const, disabled: !canWhatsapp || !rowMatch, onClick: () => { if (rowMatch) void openWaFlow(rowMatch); } },
            { id: 'flow', label: 'Posting Flow', icon: 'ledger' as const, roleVariant: 'primary' as const, onClick: () => setPostingNo(det.no) },
            { id: 'eway', label: 'E-Way Bill Center', icon: 'challan' as const, roleVariant: 'secondary' as const, onClick: () => openDeepLink({ moduleKey: 'COMPLIANCE', reference: det.no, source: 'Sales Return Inspector' }) },
            ...(isPending ? [
              { id: 'app', label: 'Approve Return', icon: 'approve' as const, roleVariant: 'approve' as const, disabled: !canApprove, onClick: () => actionMut.mutate({ url: `/api/returns/approve-by-no?no=${encodeURIComponent(det.no)}`, method: 'POST' }) },
              { id: 'rej', label: 'Reject Return', icon: 'reject' as const, roleVariant: 'reject' as const, disabled: !canApprove, onClick: () => setReasonTarget({ no: det.no, mode: 'REJECT', value: '', rowVersion: det.rowVersion }) },
            ] : []),
            { id: 'close', label: 'Close', icon: 'cancel' as const, roleVariant: 'ghost' as const, onClick: () => setInspectedNo(null) },
          ];
        })() : [
          { id: 'close', label: 'Close', icon: 'cancel', roleVariant: 'ghost', onClick: () => setInspectedNo(null) },
        ]}
      />
      {postingNo ? <PostingFlowModal open docType="SALES_RETURN" docNo={postingNo} onClose={() => setPostingNo(null)} /> : null}

      <ModalFrame open={Boolean(reasonTarget)} title={`${reasonTarget?.mode === 'EDIT' ? 'Edit Reason' : 'Reject Return'} — ${reasonTarget?.no ?? ''}`} icon="edit" onClose={() => setReasonTarget(null)}>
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
            } else {
              actionMut.mutate({ url: `/api/returns/reject-by-no?no=${enc}&reason=${val}`, method: 'POST' });
            }
          }}
        >
          <FormField label="Reason / Remark" icon="edit" required htmlFor="rt-rsn">
            <ErpTextarea id="rt-rsn" rows={3} disabled={reasonTarget?.loading} value={reasonTarget?.value ?? ''} onChange={(e) => setReasonTarget((p) => (p ? { ...p, value: e.target.value } : p))} />
          </FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setReasonTarget(null)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" disabled={actionMut.isPending || reasonTarget?.loading}>Submit</ErpButton>
          </div>
        </form>
      </ModalFrame>

      <ModalFrame open={Boolean(refundTarget)} title={`Record Customer Refund — ${refundTarget?.no ?? ''}`} subtitle={`Remaining: ${formatInr(remainingRefund)} • After: ${formatInr(afterRefundBalance)}`} icon="payment" onClose={() => { setRefundTarget(null); setRefundFile(null); }}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); refundMut.mutate(); }}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex gap-2">
              <ErpButton size="sm" roleVariant={refundType === 'FULL' ? 'primary' : 'ghost'} onClick={() => { setRefundType('FULL'); setRefundForm((p) => ({ ...p, amount: remainingRefund.toFixed(2) })); }}>Full Refund</ErpButton>
              <ErpButton size="sm" roleVariant={refundType === 'PARTIAL' ? 'primary' : 'ghost'} onClick={() => setRefundType('PARTIAL')}>Partial Refund</ErpButton>
            </div>
            <span className="text-xs erp-mono erp-fg-warning font-bold">Balance After: {formatInr(afterRefundBalance)}</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Date" icon="calendar" required htmlFor="rf-dt"><ErpDatePicker id="rf-dt" value={refundForm.date} onChange={(v) => setRefundForm((p) => ({ ...p, date: v }))} /></FormField>
            <FormField label="Amount (₹)" icon="amount" required htmlFor="rf-amt">
              <ErpInput
                id="rf-amt"
                type="number"
                step="0.01"
                min="0.01"
                max={remainingRefund.toFixed(2)}
                value={refundForm.amount}
                onChange={(e) => {
                  const v = e.target.value;
                  setRefundForm((p) => ({ ...p, amount: v }));
                  setRefundType(Number(v) >= remainingRefund - 0.009 ? 'FULL' : 'PARTIAL');
                }}
              />
            </FormField>
            <FormField label="Mode" icon="bank" required htmlFor="rf-md">
              <ErpSelect id="rf-md" value={refundForm.mode} onChange={(e) => setRefundForm((p) => ({ ...p, mode: e.target.value }))}>
                <option value="">{modesQ.isLoading ? 'Loading modes...' : 'Select Mode...'}</option>
                {(modesQ.data ?? []).map((md) => <option key={md} value={md}>{md}</option>)}
              </ErpSelect>
            </FormField>
            <FormField label="Bank Account" icon="bank" required={!isCashMode} htmlFor="rf-bk">
              <ErpSelect id="rf-bk" value={refundForm.bankAccount} disabled={isCashMode} onChange={(e) => setRefundForm((p) => ({ ...p, bankAccount: e.target.value }))}>
                <option value="">{isCashMode ? 'N/A (Cash Mode)' : 'Select Bank Account...'}</option>
                {bankOptions.map((b) => <option key={b} value={b}>{b}</option>)}
              </ErpSelect>
            </FormField>
          </div>
          <FormField label="Refunded To" icon="customer" required htmlFor="rf-to"><ErpInput id="rf-to" value={refundForm.refundedParty} onChange={(e) => setRefundForm((p) => ({ ...p, refundedParty: e.target.value }))} /></FormField>
          <FormField label="Reference" icon="tag" htmlFor="rf-ref"><ErpInput id="rf-ref" value={refundForm.reference} onChange={(e) => setRefundForm((p) => ({ ...p, reference: e.target.value }))} /></FormField>
          <FormField label="Notes" htmlFor="rf-nt"><ErpTextarea id="rf-nt" rows={2} value={refundForm.notes} onChange={(e) => setRefundForm((p) => ({ ...p, notes: e.target.value }))} /></FormField>
          <FormField label="Refund Proof (PDF / PNG / JPG, ≤ 25 MB)" icon="attachment" htmlFor="rf-fl">
            <ErpInput
              id="rf-fl"
              type="file"
              accept=".pdf,.png,.jpg,.jpeg"
              onChange={(e) => {
                const f = e.target.files?.[0] ?? null;
                if (f && (!ALLOWED_PROOF_EXT.test(f.name) || f.size > MAX_PROOF_BYTES)) {
                  pushToast({ tone: 'danger', title: 'Invalid Proof File', body: 'Allowed: PDF, PNG, JPG, JPEG up to 25 MB.' });
                  return;
                }
                setRefundFile(f);
              }}
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => { setRefundTarget(null); setRefundFile(null); }}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" disabled={refundMut.isPending}>Record Refund</ErpButton>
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

      {previewNo ? <OfficialDocPreviewModal open onClose={() => setPreviewNo(null)} type="SALES_RETURN" docNumber={previewNo} /> : null}
      {emailCtx ? <EmailDispatchModal open onClose={() => setEmailCtx(null)} entityType="SALES_RETURN" entityId={emailCtx.entityId} referenceNo={emailCtx.row.no} defaultRecipient={emailCtx.recipient} defaultSubject={`Sales Return ${emailCtx.row.no}`} defaultBody={`Dear ${emailCtx.row.party ?? 'Customer'},\n\nPlease find attached Sales Return ${emailCtx.row.no} for ${formatInr(emailCtx.row.total ?? 0)}.`} renderType="SALES_RETURN" /> : null}
      {waCtx ? <WhatsappDispatchModal open onClose={() => setWaCtx(null)} documentType="SALES_RETURN" documentNumber={waCtx.row.no} documentId={waCtx.docId} defaultPhone={waCtx.phone} rowVersion={waCtx.rowVersion} defaultMessage={`Sales Return ${waCtx.row.no} for ${formatInr(waCtx.row.total ?? 0)}.`} /> : null}
    </>
  );
}
