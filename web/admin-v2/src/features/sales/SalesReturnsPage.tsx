import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu, type ActionMenuItem } from '../../components/erp/ActionMenu';
import { ErpButton, ErpDatePicker, ErpInput, ErpSelect, ErpTextarea, FormField, StatusBadge } from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { QuickDatePresetsBar } from '../../components/erp/FilterBars';
import { KpiCardRow, type KpiCardItem } from '../../components/erp/KpiCardRow';
import { useToast } from '../../components/erp/ToastProvider';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { RegisterPageTemplate } from '../../components/templates/PageTemplates';
import { apiRequest, uploadBinary } from '../../core/api/httpClient';
import type { ReturnDetailsDto, ReturnPageDto, ReturnRefundRowDto, ReturnSummaryDto, SaleDto } from '../../core/api/salesTypes';
import { useAuth } from '../../core/auth/permissions';
import { formatBusinessDate, formatInr, resolveDatePreset, type QuickDatePreset } from '../../core/clock/businessClock';
import { downloadOfficialDocument } from '../../core/documents/officialDocs';
import { CreateSalesReturnModal, EmailDispatchModal, OfficialDocPreviewModal, WhatsappDispatchModal } from './components/SalesDialogs';

export function SalesReturnsPage() {
  const [page, setPage] = useState(1);
  const [preset, setPreset] = useState<QuickDatePreset>('ALL');
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [partyFilter, setPartyFilter] = useState('');

  const [inspectedNo, setInspectedNo] = useState<string | null>(null);
  const [reasonTarget, setReasonTarget] = useState<{ no: string; mode: 'EDIT' | 'REJECT' | 'REVISION' | 'WITHDRAW'; value: string; rowVersion?: number } | null>(null);
  const [refundTarget, setRefundTarget] = useState<ReturnSummaryDto | null>(null);
  const [refundForm, setRefundForm] = useState({ date: new Date().toISOString().slice(0, 10), amount: '', mode: 'BANK_TRANSFER', reference: '', bankAccount: '', notes: '' });
  const [refundFile, setRefundFile] = useState<File | null>(null);
  const [pickSaleOpen, setPickSaleOpen] = useState(false);
  const [createForSale, setCreateForSale] = useState<{ invoiceNo: string; partyId: number } | null>(null);
  const [previewNo, setPreviewNo] = useState<string | null>(null);
  const [emailTarget, setEmailTarget] = useState<ReturnSummaryDto | null>(null);
  const [waTarget, setWaTarget] = useState<ReturnSummaryDto | null>(null);

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { hasPermission, isAdmin } = useAuth();
  const canEdit = isAdmin || hasPermission('SALES.EDIT');
  const canApprove = isAdmin || hasPermission('SALES.APPROVE');
  const canDelete = isAdmin || hasPermission('SALES.DELETE');

  const range = resolveDatePreset(preset);
  const query = useQuery({
    queryKey: ['returns', 'SALES RETURN', page, q, statusFilter, partyFilter, range.from, range.to],
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams({ type: 'SALES RETURN', page: String(Math.max(0, page - 1)), size: '25' });
      if (q.trim()) p.set('q', q.trim());
      if (statusFilter) p.set('status', statusFilter);
      if (partyFilter) p.set('party', partyFilter);
      if (range.from) p.set('from', range.from);
      if (range.to) p.set('to', range.to);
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

  const actionMut = useMutation({
    mutationFn: async ({ url, method, body }: { url: string; method: 'POST' | 'PUT' | 'DELETE'; body?: unknown }) =>
      apiRequest<{ success?: boolean; message?: string }>(url, { method, body }),
    onSuccess: (res) => {
      pushToast({ tone: res.staged ? 'warning' : 'success', title: res.staged ? 'Staged (HTTP 202)' : 'Return Updated', body: res.staged?.userMessage ?? res.data?.message });
      setReasonTarget(null);
      void qc.invalidateQueries({ queryKey: ['returns'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Action Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const refundMut = useMutation({
    mutationFn: async () => {
      if (!refundTarget) return;
      const amt = Number(refundForm.amount);
      if (!Number.isFinite(amt) || amt <= 0) throw new Error('Enter a refund amount > 0.');
      const res = await apiRequest<{ id?: number }>(`/api/returns/record-refund?no=${encodeURIComponent(refundTarget.no)}`, {
        method: 'POST',
        body: {
          date: refundForm.date,
          amount: amt,
          mode: refundForm.mode,
          reference: refundForm.reference.trim(),
          bankAccount: refundForm.bankAccount.trim(),
          refundedParty: refundTarget.party ?? '',
          notes: refundForm.notes.trim(),
          refundType: 'REFUND',
        },
      });
      if (refundFile && res.data?.id && !res.staged) {
        await uploadBinary(`/api/support/return-refunds/${res.data.id}/attachment-file`, refundFile, refundFile.name);
      }
      return res;
    },
    onSuccess: (res) => {
      pushToast({ tone: res?.staged ? 'warning' : 'success', title: res?.staged ? 'Refund Staged (HTTP 202)' : 'Refund Recorded' });
      setRefundTarget(null);
      setRefundFile(null);
      void qc.invalidateQueries({ queryKey: ['returns'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Refund Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const m = query.data?.metrics;
  const kpis: KpiCardItem[] = [
    { id: 'tot', label: 'Total Returns', value: formatInr(m?.total ?? 0), icon: 'return', tone: 'warning', sublabel: `${m?.count ?? query.data?.totalRows ?? 0} returns` },
    { id: 'app', label: 'Approved', value: formatInr(m?.approvedAmount ?? 0), icon: 'approve', tone: 'success' },
    { id: 'pend', label: 'Pending Approval', value: formatInr(m?.pendingAmount ?? 0), icon: 'clock', tone: 'orange' },
    { id: 'ref', label: 'Refunded', value: formatInr(m?.refundAmount ?? 0), icon: 'payment', tone: 'primary' },
  ];

  const buildActions = (r: ReturnSummaryDto): readonly ActionMenuItem[] => {
    const up = (r.status ?? '').toUpperCase();
    const isPending = up.includes('PENDING');
    const isApproved = up === 'APPROVED';
    const canCancel = !isApproved && !up.includes('CANCEL') && !up.includes('REJECT');
    const enc = encodeURIComponent(r.no);
    return [
      { id: 'view', label: 'Inspect Details', icon: 'view', onSelect: () => setInspectedNo(r.no) },
      ...(canEdit ? [{ id: 'reason', label: 'Edit Reason', icon: 'edit' as const, onSelect: () => setReasonTarget({ no: r.no, mode: 'EDIT', value: r.reason ?? '' }) }] : []),
      ...(canApprove && isPending
        ? [
            { id: 'app', label: 'Approve Return', icon: 'approve' as const, dividerBefore: true, onSelect: () => actionMut.mutate({ url: `/api/returns/approve-by-no?no=${enc}`, method: 'POST' }) },
            { id: 'rej', label: 'Reject Return', icon: 'reject' as const, onSelect: () => setReasonTarget({ no: r.no, mode: 'REJECT', value: '' }) },
            { id: 'rev', label: 'Return for Revision', icon: 'return' as const, onSelect: () => setReasonTarget({ no: r.no, mode: 'REVISION', value: '' }) },
          ]
        : []),
      ...(isPending ? [{ id: 'wd', label: 'Withdraw Return', icon: 'cancel' as const, onSelect: () => setReasonTarget({ no: r.no, mode: 'WITHDRAW', value: '' }) }] : []),
      ...(isApproved
        ? [
            { id: 'ref', label: 'Record Refund', icon: 'payment' as const, dividerBefore: true, onSelect: () => { const bal = Math.max(0, Number(r.total ?? 0) - Number(r.refund ?? 0)); setRefundForm((p) => ({ ...p, amount: bal > 0 ? bal.toFixed(2) : '', reference: '', notes: '' })); setRefundTarget(r); } },
            { id: 'qa', label: 'Quick Apply (Offset)', icon: 'transfer' as const, onSelect: () => actionMut.mutate({ url: `/api/returns/${enc}/quick-apply`, method: 'POST' }) },
          ]
        : []),
      { id: 'pdf', label: 'View / Print PDF', icon: 'pdf', dividerBefore: true, onSelect: () => setPreviewNo(r.no) },
      { id: 'xlsx', label: 'Download Excel', icon: 'excel', onSelect: () => void downloadOfficialDocument('SALES_RETURN', r.no, 'XLSX').catch((e) => pushToast({ tone: 'danger', title: 'Excel Failed', body: String(e) })) },
      { id: 'em', label: 'Send Email', icon: 'email', onSelect: () => setEmailTarget(r) },
      { id: 'wa', label: 'Send WhatsApp', icon: 'whatsapp', onSelect: () => setWaTarget(r) },
      ...(canCancel ? [{ id: 'can', label: 'Cancel Return', icon: 'cancel' as const, dividerBefore: true, onSelect: () => actionMut.mutate({ url: `/api/returns/cancel-by-no?no=${enc}&sales=true`, method: 'POST' }) }] : []),
      ...(canDelete && canCancel ? [{ id: 'del', label: 'Delete Return', icon: 'delete' as const, onSelect: () => actionMut.mutate({ url: `/api/returns/delete-by-no?no=${enc}&sales=true`, method: 'DELETE' }) }] : []),
    ];
  };

  const rows = (query.data?.rows ?? []).map((r) => ({ ...r, id: r.no }));

  const columns = useMemo<ColumnDef<ReturnSummaryDto & { id: string }>[]>(
    () => [
      { accessorKey: 'no', header: 'Return #', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.no}</span>, meta: { widthPercent: 16 } },
      { accessorKey: 'date', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.date), meta: { widthPercent: 10 } },
      { accessorKey: 'invoice', header: 'Invoice #', cell: ({ row }) => <span className="erp-mono erp-fg-indigo">{row.original.invoice || '—'}</span>, meta: { widthPercent: 14 } },
      { accessorKey: 'party', header: 'Customer', meta: { widthPercent: 18 } },
      { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'PENDING'} />, meta: { widthPercent: 12, align: 'center' } },
      { accessorKey: 'refundStatus', header: 'Refund', cell: ({ row }) => <StatusBadge status={row.original.refundStatus ?? 'UNREFUNDED'} tone="info" />, meta: { widthPercent: 10, align: 'center' } },
      { accessorKey: 'total', header: 'Total', cell: ({ row }) => <span className="erp-mono erp-fg-warning font-bold">{formatInr(row.original.total ?? 0)}</span>, meta: { widthPercent: 11, align: 'right' } },
      { id: 'actions', header: 'Actions', cell: ({ row }) => <ActionMenu items={buildActions(row.original)} />, meta: { widthPercent: 9, align: 'center' } },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canEdit, canApprove, canDelete]
  );

  return (
    <>
      <RegisterPageTemplate
        title="Sales Return Register"
        subtitle="Exact ReturnDtos.Summary & slash-safe *-by-no endpoints (type=SALES RETURN)"
        icon="return"
        actions={
          <div className="flex gap-2">
            <ErpButton roleVariant="create" size="sm" icon="create" onClick={() => setPickSaleOpen(true)}>Add Sales Return</ErpButton>
            <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void query.refetch()}>Refresh</ErpButton>
          </div>
        }
        kpis={<KpiCardRow items={kpis} />}
        filters={
          <div className="space-y-2">
            <QuickDatePresetsBar value={preset} onChange={(p) => { setPreset(p); setPage(1); }} />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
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

      <ModalFrame open={pickSaleOpen} title="Select Original Sale Invoice" icon="sales" onClose={() => setPickSaleOpen(false)}>
        <div className="space-y-1.5 max-h-80 overflow-y-auto text-xs">
          {(salesPickQ.data ?? []).map((s) => (
            <div key={s.id} className="erp-card p-2.5 flex items-center justify-between gap-2">
              <div><strong className="erp-mono erp-fg-primary">{s.invoiceNo}</strong> • {s.customer?.name ?? '—'} • {formatInr(s.totalAmount ?? 0)}</div>
              <ErpButton size="sm" roleVariant="primary" onClick={() => { setPickSaleOpen(false); setCreateForSale({ invoiceNo: s.invoiceNo, partyId: Number(s.customer?.id ?? 0) }); }}>Select</ErpButton>
            </div>
          ))}
        </div>
      </ModalFrame>

      {createForSale ? <CreateSalesReturnModal open onClose={() => setCreateForSale(null)} invoiceNo={createForSale.invoiceNo} partyId={createForSale.partyId} /> : null}

      <ModalFrame open={Boolean(inspectedNo)} size="lg" title={`Sales Return Details — ${inspectedNo ?? ''}`} icon="return" onClose={() => setInspectedNo(null)}>
        {detailQ.isLoading ? <p className="text-xs erp-fg-neutral m-0">Loading return details...</p> : detailQ.data ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Invoice</div><strong className="erp-mono">{detailQ.data.invoice}</strong></div>
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Customer</div><strong>{detailQ.data.party}</strong></div>
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Total</div><strong className="erp-mono erp-fg-warning">{formatInr(detailQ.data.total ?? 0)}</strong></div>
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Refunded</div><strong className="erp-mono erp-fg-success">{formatInr(detailQ.data.refund ?? 0)}</strong></div>
            </div>
            <div className="space-y-1">
              <strong>Returned Lines ({detailQ.data.lines?.length ?? 0})</strong>
              {(detailQ.data.lines ?? []).map((l, i) => (
                <div key={i} className="erp-card p-2 flex justify-between"><span><strong>{l.name ?? l.code}</strong> • {l.quantity} {l.unit ?? ''} • {l.reason || '—'}</span><span className="erp-mono font-bold">{formatInr(l.amount ?? 0)}</span></div>
              ))}
            </div>
            <div className="space-y-1">
              <strong>Refund History ({refundsQ.data?.length ?? 0})</strong>
              {(refundsQ.data ?? []).map((rf) => (
                <div key={rf.id} className="erp-card p-2 flex justify-between"><span>{formatBusinessDate(rf.date)} • {rf.mode} • Ref {rf.reference || '—'}</span><strong className="erp-mono erp-fg-success">{formatInr(rf.amount ?? 0)}</strong></div>
              ))}
            </div>
          </div>
        ) : null}
      </ModalFrame>

      <ModalFrame open={Boolean(reasonTarget)} title={`${reasonTarget?.mode ?? ''} — ${reasonTarget?.no ?? ''}`} icon="edit" onClose={() => setReasonTarget(null)}>
        <form
          className="space-y-3"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (!reasonTarget) return;
            const enc = encodeURIComponent(reasonTarget.no);
            const val = encodeURIComponent(reasonTarget.value.trim());
            if (reasonTarget.mode === 'EDIT') {
              actionMut.mutate({ url: `/api/returns/update-by-no?no=${enc}`, method: 'PUT', body: { field: 'reason', value: reasonTarget.value.trim(), expectedRowVersion: reasonTarget.rowVersion ?? 0 } });
            } else if (reasonTarget.mode === 'REJECT') {
              actionMut.mutate({ url: `/api/returns/reject-by-no?no=${enc}&reason=${val}`, method: 'POST' });
            } else if (reasonTarget.mode === 'REVISION') {
              actionMut.mutate({ url: `/api/returns/return-revision-by-no?no=${enc}&reason=${val}`, method: 'POST' });
            } else {
              actionMut.mutate({ url: `/api/returns/withdraw-by-no?no=${enc}&reason=${val}`, method: 'POST' });
            }
          }}
        >
          <FormField label="Reason / Remark" icon="edit" required htmlFor="rt-rsn">
            <ErpTextarea id="rt-rsn" rows={3} value={reasonTarget?.value ?? ''} onChange={(e) => setReasonTarget((p) => (p ? { ...p, value: e.target.value } : p))} />
          </FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setReasonTarget(null)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" disabled={actionMut.isPending}>Submit</ErpButton>
          </div>
        </form>
      </ModalFrame>

      <ModalFrame open={Boolean(refundTarget)} title={`Record Customer Refund — ${refundTarget?.no ?? ''}`} icon="payment" onClose={() => setRefundTarget(null)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); refundMut.mutate(); }}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Date" icon="calendar" required htmlFor="rf-dt"><ErpDatePicker id="rf-dt" value={refundForm.date} onChange={(v) => setRefundForm((p) => ({ ...p, date: v }))} /></FormField>
            <FormField label="Amount (₹)" icon="amount" required htmlFor="rf-amt"><ErpInput id="rf-amt" type="number" step="0.01" value={refundForm.amount} onChange={(e) => setRefundForm((p) => ({ ...p, amount: e.target.value }))} /></FormField>
            <FormField label="Mode" icon="bank" htmlFor="rf-md">
              <ErpSelect id="rf-md" value={refundForm.mode} onChange={(e) => setRefundForm((p) => ({ ...p, mode: e.target.value }))}>
                <option value="BANK_TRANSFER">Bank Transfer</option><option value="UPI">UPI</option><option value="CASH">Cash</option><option value="CHEQUE">Cheque</option>
              </ErpSelect>
            </FormField>
            <FormField label="Reference" icon="tag" htmlFor="rf-ref"><ErpInput id="rf-ref" value={refundForm.reference} onChange={(e) => setRefundForm((p) => ({ ...p, reference: e.target.value }))} /></FormField>
          </div>
          <FormField label="Bank Account" icon="bank" htmlFor="rf-bk"><ErpInput id="rf-bk" value={refundForm.bankAccount} onChange={(e) => setRefundForm((p) => ({ ...p, bankAccount: e.target.value }))} /></FormField>
          <FormField label="Notes" htmlFor="rf-nt"><ErpTextarea id="rf-nt" rows={2} value={refundForm.notes} onChange={(e) => setRefundForm((p) => ({ ...p, notes: e.target.value }))} /></FormField>
          <FormField label="Refund Proof (optional)" icon="attachment" htmlFor="rf-fl"><ErpInput id="rf-fl" type="file" onChange={(e) => setRefundFile(e.target.files?.[0] ?? null)} /></FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setRefundTarget(null)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" disabled={refundMut.isPending}>Record Refund</ErpButton>
          </div>
        </form>
      </ModalFrame>

      {previewNo ? <OfficialDocPreviewModal open onClose={() => setPreviewNo(null)} type="SALES_RETURN" docNumber={previewNo} /> : null}
      {emailTarget ? <EmailDispatchModal open onClose={() => setEmailTarget(null)} entityType="SALES_RETURN" entityId={0} referenceNo={emailTarget.no} defaultRecipient={emailTarget.email ?? ''} defaultSubject={`Sales Return ${emailTarget.no}`} defaultBody={`Dear ${emailTarget.party ?? 'Customer'},\n\nPlease find attached Sales Return ${emailTarget.no} for ${formatInr(emailTarget.total ?? 0)}.`} renderType="SALES_RETURN" /> : null}
      {waTarget ? <WhatsappDispatchModal open onClose={() => setWaTarget(null)} documentType="SALES_RETURN" documentNumber={waTarget.no} documentId={0} defaultMessage={`Sales Return ${waTarget.no} for ${formatInr(waTarget.total ?? 0)}.`} /> : null}
    </>
  );
}
