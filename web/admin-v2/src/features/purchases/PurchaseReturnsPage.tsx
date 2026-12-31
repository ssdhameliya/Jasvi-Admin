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
import { apiRequest, fetchAuthenticatedBlob, uploadBinary } from '../../core/api/httpClient';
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
import { triggerCsvDownload } from '../../core/export/exportCsv';
import { fetchAllFilteredPages, recordDownloadTransfer } from '../../core/export/exportRegister';
import { useLookupValues } from '../../core/lookups/useLookups';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import { useSettings } from '../../core/settings/settingsStore';
import {
  CreateSalesReturnModal,
  EmailDispatchModal,
  OfficialDocPreviewModal,
  WhatsappDispatchModal,
} from '../sales/components/SalesDialogs';
import { PostingFlowModal } from '../sales/components/PostingFlowModal';

interface MasterLookupItem {
  lookupValue: string;
  description?: string;
  active?: boolean;
}

const ALLOWED_PROOF_EXT = /\.(pdf|png|jpe?g)$/i;
const MAX_PROOF_BYTES = 25 * 1024 * 1024;

export function PurchaseReturnsPage() {
  const [page, setPage] = useState(1);
  const [preset, setPreset] = useState<QuickDatePreset>('ALL');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [q, setQ] = useState('');
  const [partyFilter, setPartyFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [inspectedNo, setInspectedNo] = useState<string | null>(null);
  const [reasonTarget, setReasonTarget] = useState<{ no: string; mode: 'EDIT' | 'REJECT'; value: string; rowVersion?: number } | null>(null);
  const [refundTarget, setRefundTarget] = useState<ReturnSummaryDto | null>(null);
  const [refundType, setRefundType] = useState<'FULL' | 'PARTIAL'>('FULL');
  const [refundForm, setRefundForm] = useState({ date: todayBusinessIso(), amount: '', mode: '', reference: '', bankAccount: '', refundedParty: '', notes: '' });
  const [refundFile, setRefundFile] = useState<File | null>(null);
  const [pickPurchaseOpen, setPickPurchaseOpen] = useState(false);
  const [createForPurchase, setCreateForPurchase] = useState<{ invoiceNo: string; partyId: number } | null>(null);
  const [previewNo, setPreviewNo] = useState<string | null>(null);
  const [postingNo, setPostingNo] = useState<string | null>(null);
  const [emailCtx, setEmailCtx] = useState<{ row: ReturnSummaryDto; entityId: number; recipient: string } | null>(null);
  const [waCtx, setWaCtx] = useState<{ row: ReturnSummaryDto; docId: number; rowVersion: number; phone: string } | null>(null);

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { session, isAdmin, hasPermission } = useAuth();
  const { state: settings } = useSettings();
  const { openDeepLink, consumeForView } = useDeepLink();
  const canEdit = isAdmin || hasPermission('PURCHASE.EDIT');
  const canApprove = isAdmin || hasPermission('PURCHASE.APPROVE');
  const canDelete = isAdmin || hasPermission('PURCHASE.DELETE');
  const canExport = isAdmin || hasPermission('PURCHASE.EXPORT');

  const modesQ = useLookupValues('PAYMENT_MODE');
  const bankLookupsQ = useQuery({
    queryKey: ['master', 'lookups', 'BANK_ACCOUNT'],
    enabled: Boolean(refundTarget),
    queryFn: async ({ signal }) =>
      (await apiRequest<MasterLookupItem[]>('/api/master/lookups/by-category-code?code=BANK_ACCOUNT', { signal })).data ?? [],
  });

  useEffect(() => {
    const target = consumeForView('purchase-returns');
    if (target?.reference) {
      setPreset('ALL');
      setCustomFrom('');
      setCustomTo('');
      setQ(target.reference);
      setPage(1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isCashMode = refundForm.mode.trim().toLowerCase().includes('cash');
  useEffect(() => {
    if (refundTarget && !refundForm.mode && modesQ.data?.length) {
      setRefundForm((p) => ({ ...p, mode: modesQ.data?.[0] ?? '' }));
    }
  }, [refundTarget, refundForm.mode, modesQ.data]);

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
    queryKey: ['returns', 'refunds', refundTarget?.no ?? inspectedNo],
    enabled: Boolean(refundTarget?.no ?? inspectedNo),
    queryFn: async ({ signal }) => {
      const no = refundTarget?.no ?? inspectedNo ?? '';
      return (await apiRequest<ReturnRefundRowDto[]>(`/api/returns/refund-rows?no=${encodeURIComponent(no)}`, { signal })).data ?? [];
    },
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

  const refundMut = useMutation({
    mutationFn: async () => {
      if (!refundTarget) return undefined;
      const remaining = Math.max(0, Number(refundTarget.total ?? 0) - Number(refundTarget.refund ?? 0));
      const amt = Number(refundForm.amount);
      if (!refundForm.date.trim()) throw new Error('Select a refund date.');
      if (!refundForm.mode.trim()) throw new Error('Select a payment mode.');
      if (!Number.isFinite(amt) || amt <= 0) throw new Error('Enter refund amount > 0.');
      if (amt > remaining + 0.001) throw new Error(`Refund exceeds remaining balance (${formatInr(remaining)}).`);
      if (!isCashMode && !refundForm.bankAccount.trim()) throw new Error('Select a bank account for non-cash refunds.');
      if (refundFile && (!ALLOWED_PROOF_EXT.test(refundFile.name) || refundFile.size > MAX_PROOF_BYTES)) {
        throw new Error('Only PDF, PNG, JPG, JPEG files up to 25 MB are allowed.');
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
      if (refundFile && res.data?.id && res.data.id > 0 && !res.staged) {
        await uploadBinary(`/api/support/return-refunds/${res.data.id}/attachment-file`, refundFile, refundFile.name).catch(() => undefined);
      }
      return res;
    },
    onSuccess: (res) => {
      pushToast({ tone: res?.staged ? 'warning' : 'success', title: res?.staged ? 'Refund Staged (HTTP 202)' : 'Refund Recorded' });
      setRefundTarget(null);
      setRefundFile(null);
      invalidateAll();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Refund Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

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
    const remaining = Math.max(0, Number(r.total ?? 0) - Number(r.refund ?? 0));
    const enc = encodeURIComponent(r.no);
    return [
      { id: 'view', label: 'Inspect Return', icon: 'view', onSelect: () => setInspectedNo(r.no) },
      { id: 'posting', label: 'View Posting Flow (GL/Stock/GST)', icon: 'ledger', onSelect: () => setPostingNo(r.no) },
      { id: 'pdf', label: 'Official PDF', icon: 'pdf', onSelect: () => setPreviewNo(r.no) },
      { id: 'excel', label: 'Download Excel', icon: 'excel', onSelect: () => void downloadOfficialDocument('PURCHASE_RETURN', r.no, 'XLSX') },
      { id: 'email', label: 'Send Email', icon: 'email', onSelect: () => void openEmailFlow(r) },
      { id: 'wa', label: 'Send WhatsApp', icon: 'whatsapp', onSelect: () => void openWaFlow(r) },
      ...(isPending && canApprove
        ? [
            { id: 'app', label: 'Approve', icon: 'approve' as const, dividerBefore: true, onSelect: () => actionMut.mutate({ url: `/api/returns/approve-by-no?no=${enc}`, method: 'POST' }) },
            { id: 'rej', label: 'Reject', icon: 'reject' as const, onSelect: () => setReasonTarget({ no: r.no, mode: 'REJECT', value: '' }) },
          ]
        : []),
      ...(isApproved && remaining > 0.009
        ? [{
            id: 'refund',
            label: 'Record Refund',
            icon: 'payment' as const,
            dividerBefore: true,
            onSelect: () => {
              setRefundType('FULL');
              setRefundForm({ date: todayBusinessIso(), amount: remaining.toFixed(2), mode: modesQ.data?.[0] ?? '', reference: '', bankAccount: '', refundedParty: r.party ?? '', notes: '' });
              setRefundTarget(r);
            },
          }]
        : []),
      {
        id: 'cancel',
        label: 'Cancel Return',
        icon: 'cancel',
        dividerBefore: true,
        disabled: !canEdit || up === 'CANCELLED',
        onSelect: () => { if (window.confirm(`Cancel Purchase Return ${r.no}?`)) actionMut.mutate({ url: `/api/returns/cancel-by-no?no=${enc}&sales=false`, method: 'POST' }); },
      },
      {
        id: 'del',
        label: 'Delete Return',
        icon: 'delete',
        disabled: !canDelete || isApproved,
        onSelect: () => { if (window.confirm(`Delete Purchase Return ${r.no}?`)) actionMut.mutate({ url: `/api/returns/delete-by-no?no=${enc}&sales=false`, method: 'DELETE' }); },
      },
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
    [canApprove, canEdit, canDelete, modesQ.data]
  );

  const exportAllCsv = async () => {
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
      const fileName = `purchase-returns-${todayBusinessIso()}.csv`;
      triggerCsvDownload(
        fileName,
        ['Return No.', 'Return Date', 'Purchase No.', 'Supplier', 'Total Amount (₹)', 'Refund Amount (₹)', 'Return Status', 'Refund Status'],
        all.map((r) => [r.no, formatBusinessDate(r.date), r.invoice, r.party, r.total, r.refund, r.status, r.refundStatus])
      );
      recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'CSV', moduleName: 'PURCHASE_RETURN', fileName, status: 'COMPLETED' });
      pushToast({ tone: 'success', title: 'Export All Complete', body: `${all.length} purchase return(s) exported.` });
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Export Failed', body: err instanceof Error ? err.message : 'Error' });
    }
  };

  const det = detailQ.data;
  const bankOptions = (bankLookupsQ.data ?? []).filter((b) => b.active !== false && b.lookupValue?.trim()).map((b) => b.description?.trim() ? `${b.lookupValue.trim()} - ${b.description.trim()}` : b.lookupValue.trim());

  return (
    <>
      <RegisterPageTemplate
        title="Purchase Return Register"
        subtitle="Manage supplier returns, debit notes and refunds"
        icon="return"
        actions={
          <div className="flex flex-wrap gap-2">
            <ErpButton roleVariant="create" size="sm" icon="create" onClick={() => setPickPurchaseOpen(true)}>Create Purchase Return</ErpButton>
            <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void query.refetch()}>Refresh</ErpButton>
          </div>
        }
        kpis={<KpiCardRow items={kpis} />}
        filters={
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
                <ExportMenu disabled={!canExport} onExportExcel={canExport ? () => void exportAllCsv() : undefined} />
                <ErpButton size="sm" roleVariant="secondary" icon="filter" onClick={() => { setPreset('ALL'); setCustomFrom(''); setCustomTo(''); setQ(''); setPartyFilter(''); setStatusFilter(''); setPage(1); }}>Reset</ErpButton>
              </div>
            </div>
          </div>
        }
        table={<ErpDataTable data={rows} columns={columns} isLoading={query.isLoading} onRowClick={(r) => setInspectedNo(r.no)} page={page} pageSize={25} totalRows={query.data?.totalRows ?? rows.length} onPageChange={setPage} hideCsvButton onExportCsv={() => void exportAllCsv()} emptyMessage="No purchase returns found." />}
      />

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
                      <div className="flex items-center gap-2">
                        <strong className="erp-mono erp-fg-success">{formatInr(rf.amount ?? 0)}</strong>
                        {rf.attachment ? (
                          <ErpButton size="sm" roleVariant="view" icon="attachment" onClick={async () => {
                            const res = await fetchAuthenticatedBlob(`/api/support/return-refunds/${rf.id}/attachment-file`, rf.attachment || 'proof');
                            window.open(res.blobUrl, '_blank', 'noopener');
                          }}>Proof</ErpButton>
                        ) : null}
                      </div>
                    </div>
                  ))}
                  {!(refundsQ.data?.length) ? <div className="erp-fg-neutral">No refunds recorded yet.</div> : null}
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
            const canSendEmail = isAdmin || hasPermission('PURCHASE.EMAIL') || hasPermission('COMMUNICATION.CREATE');
            const canSendWa = isAdmin || hasPermission('PURCHASE.WHATSAPP') || canSendEmail;
            return [
              { id: 'edit', label: 'Edit Reason', icon: 'edit' as const, roleVariant: 'edit' as const, disabled: !canEdit || isCancelled, onClick: () => setReasonTarget({ no: inspectedNo, mode: 'EDIT', value: det?.lines?.[0]?.reason ?? '', rowVersion: det?.rowVersion }) },
              { id: 'orig', label: det?.invoice ? `Original Purchase (${det.invoice})` : 'Original Purchase', icon: 'purchase' as const, roleVariant: 'secondary' as const, disabled: !det?.invoice, onClick: () => openDeepLink({ moduleKey: 'PURCHASE', reference: det?.invoice, source: 'Purchase Return Inspector' }) },
              { id: 'refund', label: 'Record Refund', icon: 'payment' as const, roleVariant: 'save' as const, disabled: !canEdit || !isApproved || !rowMatch, onClick: () => { if (rowMatch) setRefundTarget(rowMatch); } },
              { id: 'pdf', label: 'Official PDF', icon: 'pdf' as const, roleVariant: 'export' as const, onClick: () => setPreviewNo(inspectedNo) },
              { id: 'email', label: 'Email', icon: 'email' as const, roleVariant: 'comms' as const, disabled: !canSendEmail || !rowMatch, onClick: () => { if (rowMatch) void openEmailFlow(rowMatch); } },
              { id: 'wa', label: 'WhatsApp', icon: 'whatsapp' as const, roleVariant: 'save' as const, disabled: !canSendWa || !rowMatch, onClick: () => { if (rowMatch) void openWaFlow(rowMatch); } },
              { id: 'posting', label: 'View Posting Flow', icon: 'ledger' as const, roleVariant: 'primary' as const, onClick: () => setPostingNo(inspectedNo) },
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

      <ModalFrame open={Boolean(refundTarget)} title={`Record Supplier Refund — ${refundTarget?.no ?? ''}`} icon="payment" onClose={() => setRefundTarget(null)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); refundMut.mutate(); }}>
          <div className="flex gap-2">
            <ErpButton size="sm" roleVariant={refundType === 'FULL' ? 'primary' : 'ghost'} onClick={() => setRefundType('FULL')}>Full</ErpButton>
            <ErpButton size="sm" roleVariant={refundType === 'PARTIAL' ? 'primary' : 'ghost'} onClick={() => setRefundType('PARTIAL')}>Partial</ErpButton>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Date" required htmlFor="prf-dt"><ErpDatePicker id="prf-dt" value={refundForm.date} onChange={(v) => setRefundForm((p) => ({ ...p, date: v }))} /></FormField>
            <FormField label="Amount (₹)" required htmlFor="prf-amt"><ErpInput id="prf-amt" type="number" step="0.01" value={refundForm.amount} onChange={(e) => setRefundForm((p) => ({ ...p, amount: e.target.value }))} /></FormField>
            <FormField label="Payment Mode" required htmlFor="prf-md"><ErpSelect id="prf-md" value={refundForm.mode} onChange={(e) => setRefundForm((p) => ({ ...p, mode: e.target.value }))}>{(modesQ.data ?? []).map((md) => <option key={md} value={md}>{md}</option>)}</ErpSelect></FormField>
            <FormField label="Bank Account" required={!isCashMode} htmlFor="prf-bk"><ErpSelect id="prf-bk" disabled={isCashMode} value={refundForm.bankAccount} onChange={(e) => setRefundForm((p) => ({ ...p, bankAccount: e.target.value }))}><option value="">{isCashMode ? 'N/A (Cash)' : 'Select Bank...'}</option>{bankOptions.map((b) => <option key={b} value={b}>{b}</option>)}</ErpSelect></FormField>
          </div>
          <FormField label="Reference / UTR" htmlFor="prf-ref"><ErpInput id="prf-ref" value={refundForm.reference} onChange={(e) => setRefundForm((p) => ({ ...p, reference: e.target.value }))} /></FormField>
          <FormField label="Notes" htmlFor="prf-nt"><ErpTextarea id="prf-nt" rows={2} value={refundForm.notes} onChange={(e) => setRefundForm((p) => ({ ...p, notes: e.target.value }))} /></FormField>
          <FormField label="Proof File (PDF/PNG/JPG)" htmlFor="prf-file"><ErpInput id="prf-file" type="file" accept=".pdf,.png,.jpg,.jpeg" onChange={(e) => setRefundFile(e.target.files?.[0] ?? null)} /></FormField>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setRefundTarget(null)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="save" disabled={refundMut.isPending}>Save Refund</ErpButton></div>
        </form>
      </ModalFrame>

      <ModalFrame open={Boolean(reasonTarget)} title={`Reject Return — ${reasonTarget?.no ?? ''}`} icon="reject" onClose={() => setReasonTarget(null)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); if (reasonTarget) actionMut.mutate({ url: `/api/returns/reject-by-no?no=${encodeURIComponent(reasonTarget.no)}&reason=${encodeURIComponent(reasonTarget.value)}`, method: 'POST' }); }}>
          <FormField label="Reason" required htmlFor="prr-rsn"><ErpInput id="prr-rsn" value={reasonTarget?.value ?? ''} onChange={(e) => setReasonTarget((p) => (p ? { ...p, value: e.target.value } : null))} /></FormField>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setReasonTarget(null)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="reject">Confirm Reject</ErpButton></div>
        </form>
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
          onClose={() => setWaCtx(null)}
        />
      ) : null}
    </>
  );
}
