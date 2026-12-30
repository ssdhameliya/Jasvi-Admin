import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu, type ActionMenuItem } from '../../components/erp/ActionMenu';
import { ErpButton, ErpDatePicker, ErpInput, ErpSelect, ErpTextarea, FormField, StatusBadge } from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { KpiCardRow, type KpiCardItem } from '../../components/erp/KpiCardRow';
import { useToast } from '../../components/erp/ToastProvider';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { RegisterPageTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import type { CreditNoteDto, MasterPartyDto, SaleDto } from '../../core/api/salesTypes';
import { useAuth } from '../../core/auth/permissions';
import { formatBusinessDate, formatInr, todayBusinessIso } from '../../core/clock/businessClock';
import { downloadOfficialDocument } from '../../core/documents/officialDocs';
import { useLookupValues } from '../../core/lookups/useLookups';
import { DispatchBarcodeModal, EmailDispatchModal, OfficialDocPreviewModal, WhatsappDispatchModal } from './components/SalesDialogs';

const LINKED_RETURN_RE = /(SRT|PRT)\/[A-Za-z0-9/-]+/;

function extractReturnRef(notes?: string | null): string | null {
  if (!notes) return null;
  const m = LINKED_RETURN_RE.exec(notes);
  return m ? m[0] : null;
}

function formatReason(code?: string | null): string {
  if (!code) return '—';
  return code
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function CreditNotesPage() {
  const [search, setSearch] = useState('');
  const [reasonFilter, setReasonFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [inspectedRow, setInspectedRow] = useState<CreditNoteDto | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({
    category: 'GOODS_RETURN' as 'GOODS_RETURN' | 'FINANCIAL',
    noteDate: todayBusinessIso(),
    partyId: '',
    partyName: '',
    partyGstin: '',
    originalInvoiceNo: '',
    reasonCode: '',
    taxableAmount: '',
    gstRate: '18',
    stockReturned: true,
    notes: '',
  });
  const [createConfirmOpen, setCreateConfirmOpen] = useState(false);

  const [editTarget, setEditTarget] = useState<{ id: number; creditNoteNo: string; notes: string; reasonCode: string } | null>(null);
  const [confirmState, setConfirmState] = useState<{ title: string; message: string; onConfirm: () => void } | null>(null);

  const [previewReturnNo, setPreviewReturnNo] = useState<string | null>(null);
  const [emailCtx, setEmailCtx] = useState<{ note: CreditNoteDto; returnNo: string } | null>(null);
  const [waCtx, setWaCtx] = useState<{ note: CreditNoteDto; returnNo: string } | null>(null);
  const [barcodeNote, setBarcodeNote] = useState<CreditNoteDto | null>(null);

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { session, hasPermission } = useAuth();
  const canCreate = hasPermission('CREDIT_NOTE.CREATE') || hasPermission('SALES_RETURNS.CREATE') || hasPermission('SALES.EDIT') || hasPermission('GENERAL_LEDGER.EDIT');
  const canEdit = hasPermission('CREDIT_NOTE.EDIT');
  const canCancel = hasPermission('CREDIT_NOTE.CANCEL') || hasPermission('CREDIT_NOTE.TAB_CANCEL') || canEdit;
  const canDelete = hasPermission('CREDIT_NOTE.DELETE');
  const canPrint = hasPermission('CREDIT_NOTE.PRINT');
  const canEmail = hasPermission('SALES.TAB_EMAIL') || hasPermission('SALES.VIEW');
  const canWhatsapp = hasPermission('SALES.WHATSAPP') || canEmail;

  const reasonLookupsQ = useLookupValues('CREDIT_NOTE_REASON');
  const gstLookupsQ = useLookupValues('GST');

  const query = useQuery({
    queryKey: ['credit-notes'],
    queryFn: async ({ signal }) => (await apiRequest<CreditNoteDto[]>('/api/credit-notes', { signal })).data ?? [],
  });

  const detailQ = useQuery({
    queryKey: ['credit-note', inspectedRow?.id],
    enabled: Boolean(inspectedRow?.id),
    queryFn: async ({ signal }) =>
      (await apiRequest<CreditNoteDto>(`/api/credit-notes/${inspectedRow?.id}`, { signal })).data,
  });

  const customersQ = useQuery({
    queryKey: ['master', 'parties', 'CUSTOMER'],
    enabled: createOpen,
    queryFn: async ({ signal }) => (await apiRequest<MasterPartyDto[]>('/api/master/parties?type=CUSTOMER', { signal })).data ?? [],
  });

  const customerSalesQ = useQuery({
    queryKey: ['operations', 'sales', 'for-cn', createForm.partyId],
    enabled: createOpen && Boolean(createForm.partyId),
    queryFn: async ({ signal }) => (await apiRequest<SaleDto[]>('/api/operations/sales', { signal })).data ?? [],
  });

  const createMut = useMutation({
    mutationFn: async () => {
      const taxable = Number(createForm.taxableAmount);
      const gstRate = Number(createForm.gstRate);
      if (!createForm.partyId) throw new Error('Select a customer.');
      if (!createForm.noteDate) throw new Error('Select a credit note date.');
      if (!Number.isFinite(taxable) || taxable <= 0) throw new Error('Taxable amount must be greater than 0.');
      if (!Number.isFinite(gstRate) || gstRate < 0 || gstRate > 100) throw new Error('GST % must be between 0 and 100.');
      const taxTotal = Number((taxable * (gstRate / 100)).toFixed(2));
      return apiRequest<CreditNoteDto>('/api/credit-notes', {
        method: 'POST',
        body: {
          noteDate: createForm.noteDate,
          originalInvoiceNo: createForm.originalInvoiceNo.trim(),
          partyId: Number(createForm.partyId),
          partyName: createForm.partyName,
          partyGstin: createForm.partyGstin,
          reasonCode: createForm.reasonCode || reasonLookupsQ.data?.[0] || 'SALES_RETURN',
          stockReturned: createForm.stockReturned,
          notes: createForm.notes.trim(),
          lines: [
            {
              itemDescription: createForm.reasonCode || 'Credit Note Adjustment',
              quantity: 1,
              unitPrice: taxable,
              gstRate,
              taxableValue: taxable,
              cgstAmount: 0,
              sgstAmount: 0,
              igstAmount: 0,
              totalLineAmount: Number((taxable + taxTotal).toFixed(2)),
            },
          ],
        },
      });
    },
    onSuccess: (res) => {
      pushToast({
        tone: res.staged ? 'warning' : 'success',
        title: res.staged ? 'Sent for Maker/Checker Approval' : 'Credit Note Created',
        body: res.staged?.userMessage ?? res.data?.creditNoteNo,
      });
      setCreateConfirmOpen(false);
      setCreateOpen(false);
      void qc.invalidateQueries({ queryKey: ['credit-notes'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Create Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const editMut = useMutation({
    mutationFn: async () => {
      if (!editTarget) return;
      const params = new URLSearchParams({
        notes: editTarget.notes.trim(),
        reasonCode: editTarget.reasonCode.trim(),
        user: session?.username ?? 'User',
      });
      return apiRequest<boolean | { success?: boolean }>(`/api/credit-notes/${editTarget.id}?${params.toString()}`, { method: 'PUT' });
    },
    onSuccess: (res) => {
      if (res?.staged) {
        pushToast({ tone: 'warning', title: 'Staged (HTTP 202)', body: res.staged.userMessage });
        setEditTarget(null);
        void qc.invalidateQueries({ queryKey: ['credit-notes'] });
        return;
      }
      if (res?.data === false || (typeof res?.data === 'object' && res.data?.success === false)) {
        pushToast({ tone: 'danger', title: 'Update Failed', body: 'Credit note could not be updated.' });
        return;
      }
      pushToast({ tone: 'success', title: 'Credit Note Updated' });
      setEditTarget(null);
      void qc.invalidateQueries({ queryKey: ['credit-notes'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Update Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const cancelMut = useMutation({
    mutationFn: async (id: number) => apiRequest<boolean | { success?: boolean }>(`/api/credit-notes/${id}/cancel`, { method: 'POST' }),
    onSuccess: (res) => {
      if (res.staged) {
        pushToast({ tone: 'warning', title: 'Staged (HTTP 202)', body: res.staged.userMessage });
        return;
      }
      if (res.data === false || (typeof res.data === 'object' && res.data?.success === false)) {
        pushToast({ tone: 'warning', title: 'Not Cancelled', body: 'Credit note is already cancelled or cannot be cancelled.' });
        return;
      }
      pushToast({ tone: 'success', title: 'Credit Note Cancelled' });
      void qc.invalidateQueries({ queryKey: ['credit-notes'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Cancel Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const delMut = useMutation({
    mutationFn: async (id: number) => apiRequest<boolean | { success?: boolean }>(`/api/credit-notes/${id}`, { method: 'DELETE' }),
    onSuccess: (res) => {
      if (res.staged) {
        pushToast({ tone: 'warning', title: 'Staged (HTTP 202)', body: res.staged.userMessage });
        return;
      }
      if (res.data === false || (typeof res.data === 'object' && res.data?.success === false)) {
        pushToast({ tone: 'warning', title: 'Not Deleted', body: 'Credit note could not be deleted.' });
        return;
      }
      pushToast({ tone: 'success', title: 'Credit Note Deleted' });
      void qc.invalidateQueries({ queryKey: ['credit-notes'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Delete Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const allRows = query.data ?? [];
  const distinctReasons = useMemo(
    () => Array.from(new Set([...(reasonLookupsQ.data ?? []), ...allRows.map((r) => r.reasonCode ?? '').filter(Boolean)])),
    [reasonLookupsQ.data, allRows]
  );

  const filtered = allRows.filter((r) => {
    const up = (r.status ?? '').toUpperCase();
    if (statusFilter && up !== statusFilter) return false;
    if (reasonFilter && (r.reasonCode ?? '').toUpperCase() !== reasonFilter.toUpperCase()) return false;
    const s = search.trim().toLowerCase();
    return !s || `${r.creditNoteNo ?? ''} ${r.originalInvoiceNo ?? ''} ${r.partyName ?? ''} ${r.reasonCode ?? ''}`.toLowerCase().includes(s);
  });

  const activeRows = allRows.filter((r) => {
    const up = (r.status ?? '').toUpperCase();
    return up !== 'CANCELLED' && up !== 'DELETED';
  });
  const activeTotal = activeRows.reduce((s, r) => s + Number(r.totalAmount ?? 0), 0);
  const taxReversed = activeRows.reduce((s, r) => s + Number(r.cgstAmount ?? 0) + Number(r.sgstAmount ?? 0) + Number(r.igstAmount ?? 0), 0);
  const restockedCount = activeRows.filter((r) => r.stockReturned).length;

  const kpis: KpiCardItem[] = [
    { id: 'cnt', label: 'Total Notes', value: String(allRows.length), icon: 'sales', tone: 'primary' },
    { id: 'val', label: 'Credit Note Value', value: formatInr(activeTotal), icon: 'amount', tone: 'warning' },
    { id: 'gst', label: 'GST Reversed', value: formatInr(taxReversed), icon: 'tax', tone: 'danger' },
    { id: 'stk', label: 'Restocked Items', value: String(restockedCount), icon: 'return', tone: 'success' },
  ];

  const columns = useMemo<ColumnDef<CreditNoteDto & { id: number }>[]>(
    () => [
      { accessorKey: 'creditNoteNo', header: 'Credit Note #', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.creditNoteNo}</span>, meta: { widthPercent: 14 } },
      { accessorKey: 'noteDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.noteDate), meta: { widthPercent: 9 } },
      { accessorKey: 'originalInvoiceNo', header: 'Original Invoice', cell: ({ row }) => <span className="erp-mono erp-fg-indigo">{row.original.originalInvoiceNo || '—'}</span>, meta: { widthPercent: 12 } },
      { accessorKey: 'partyName', header: 'Customer', meta: { widthPercent: 15 } },
      { accessorKey: 'reasonCode', header: 'Reason', cell: ({ row }) => formatReason(row.original.reasonCode), meta: { widthPercent: 11 } },
      { accessorKey: 'stockReturned', header: 'Stock', cell: ({ row }) => <StatusBadge status={row.original.stockReturned ? 'RESTOCKED' : 'FINANCIAL ONLY'} tone={row.original.stockReturned ? 'success' : 'neutral'} />, meta: { widthPercent: 8, align: 'center' } },
      { accessorKey: 'taxableAmount', header: 'Taxable', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.taxableAmount ?? 0)}</span>, meta: { widthPercent: 8, align: 'right' } },
      { id: 'gstAmt', header: 'GST Rev.', cell: ({ row }) => <span className="erp-mono erp-fg-danger">{formatInr(Number(row.original.cgstAmount ?? 0) + Number(row.original.sgstAmount ?? 0) + Number(row.original.igstAmount ?? 0))}</span>, meta: { widthPercent: 8, align: 'right' } },
      { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'POSTED'} />, meta: { widthPercent: 7, align: 'center' } },
      { accessorKey: 'totalAmount', header: 'Total', cell: ({ row }) => <span className="erp-mono erp-fg-warning font-bold">{formatInr(row.original.totalAmount ?? 0)}</span>, meta: { widthPercent: 8, align: 'right' } },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => {
          const up = (row.original.status ?? '').toUpperCase();
          const isCancelled = up === 'CANCELLED';
          const isDeleted = up === 'DELETED';
          const isLocked = isCancelled || isDeleted;
          const returnRef = extractReturnRef(row.original.notes);
          const items: ActionMenuItem[] = [
            { id: 'view', label: 'View / Inspect', icon: 'view', onSelect: () => setInspectedRow(row.original) },
            ...(canEdit && !isLocked ? [{ id: 'edit', label: 'Safe Edit (Remarks)', icon: 'edit' as const, onSelect: () => setEditTarget({ id: row.original.id ?? 0, creditNoteNo: row.original.creditNoteNo ?? '', notes: row.original.notes ?? '', reasonCode: row.original.reasonCode ?? '' }) }] : []),
            ...(returnRef ? [
              { id: 'pdf', label: 'Return PDF', icon: 'pdf' as const, dividerBefore: true, onSelect: () => setPreviewReturnNo(returnRef) },
              { id: 'xlsx', label: 'Return Excel', icon: 'excel' as const, onSelect: () => void downloadOfficialDocument('SALES_RETURN', returnRef, 'XLSX').catch((e) => pushToast({ tone: 'danger', title: 'Excel Failed', body: String(e) })) },
              ...(canEmail ? [{ id: 'em', label: 'Send Email', icon: 'email' as const, onSelect: () => setEmailCtx({ note: row.original, returnNo: returnRef }) }] : []),
              ...(canWhatsapp ? [{ id: 'wa', label: 'Send WhatsApp', icon: 'whatsapp' as const, onSelect: () => setWaCtx({ note: row.original, returnNo: returnRef }) }] : []),
            ] : []),
            ...(canPrint ? [{ id: 'bc', label: 'Print Barcode', icon: 'barcode' as const, dividerBefore: !returnRef, onSelect: () => setBarcodeNote(row.original) }] : []),
            ...(canCancel && !isLocked ? [{ id: 'cancel', label: 'Cancel Note', icon: 'cancel' as const, dividerBefore: true, onSelect: () => setConfirmState({ title: 'Cancel Credit Note', message: `Cancel ${row.original.creditNoteNo}? This will reverse GL postings and adjust inventory.`, onConfirm: () => cancelMut.mutate(row.original.id ?? 0) }) }] : []),
            ...(canDelete && !isDeleted ? [{ id: 'del', label: 'Delete Note', icon: 'delete' as const, onSelect: () => setConfirmState({ title: 'Delete Credit Note', message: `Delete ${row.original.creditNoteNo}? This voids the credit note, reverses GL postings, and restores inventory.`, onConfirm: () => delMut.mutate(row.original.id ?? 0) }) }] : []),
          ];
          return <ActionMenu items={items} />;
        },
        meta: { widthPercent: 7, align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canEdit, canCancel, canDelete, canPrint, canEmail, canWhatsapp]
  );

  const inspected = detailQ.data ?? inspectedRow;
  const partySales = (customerSalesQ.data ?? []).filter((s) => String(s.customer?.id ?? '') === createForm.partyId);
  const previewTax = Number((((Number(createForm.taxableAmount) || 0) * (Number(createForm.gstRate) || 0)) / 100).toFixed(2));
  const previewTotal = Number(((Number(createForm.taxableAmount) || 0) + previewTax).toFixed(2));

  return (
    <>
      <RegisterPageTemplate
        title="Credit Note Register"
        subtitle="1:1 Jasvi-Desktop Credit Notes — line-backed creation, Safe Edit query params & linked Return docs"
        icon="sales"
        actions={
          <div className="flex gap-2">
            {canCreate ? (
              <ErpButton
                roleVariant="create"
                size="sm"
                icon="create"
                onClick={() => {
                  setCreateForm({
                    category: 'GOODS_RETURN',
                    noteDate: todayBusinessIso(),
                    partyId: '',
                    partyName: '',
                    partyGstin: '',
                    originalInvoiceNo: '',
                    reasonCode: reasonLookupsQ.data?.[0] ?? '',
                    taxableAmount: '',
                    gstRate: gstLookupsQ.data?.[0] ?? '18',
                    stockReturned: true,
                    notes: '',
                  });
                  setCreateOpen(true);
                }}
              >
                New Credit Note
              </ErpButton>
            ) : null}
            <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void query.refetch()}>Refresh</ErpButton>
          </div>
        }
        kpis={<KpiCardRow items={kpis} />}
        filters={
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <ErpInput placeholder="Search credit note #, invoice, customer, reason..." value={search} onChange={(e) => setSearch(e.target.value)} />
            <ErpSelect value={reasonFilter} onChange={(e) => setReasonFilter(e.target.value)}>
              <option value="">All Reasons</option>
              {distinctReasons.map((rsn) => <option key={rsn} value={rsn}>{formatReason(rsn)}</option>)}
            </ErpSelect>
            <ErpSelect value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">All Statuses</option>
              <option value="POSTED">POSTED</option>
              <option value="CANCELLED">CANCELLED</option>
              <option value="DELETED">DELETED</option>
            </ErpSelect>
          </div>
        }
        table={<ErpDataTable data={filtered.map((r, i) => ({ ...r, id: r.id ?? i }))} columns={columns} onRowClick={(r) => setInspectedRow(r)} emptyMessage={query.isLoading ? 'Loading credit notes...' : 'No credit notes found.'} />}
      />

      <ModalFrame open={Boolean(inspectedRow)} size="lg" title={`Credit Note — ${inspected?.creditNoteNo ?? ''}`} icon="view" onClose={() => setInspectedRow(null)}>
        {detailQ.isLoading ? <p className="text-xs erp-fg-neutral m-0">Loading credit note details...</p> : inspected ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Original Invoice</div><strong className="erp-mono">{inspected.originalInvoiceNo || '—'}</strong></div>
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Taxable</div><strong className="erp-mono">{formatInr(inspected.taxableAmount ?? 0)}</strong></div>
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">GST (C+S+I)</div><strong className="erp-mono erp-fg-danger">{formatInr(Number(inspected.cgstAmount ?? 0) + Number(inspected.sgstAmount ?? 0) + Number(inspected.igstAmount ?? 0))}</strong></div>
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Total</div><strong className="erp-mono erp-fg-success">{formatInr(inspected.totalAmount ?? 0)}</strong></div>
            </div>
            <div className="erp-card p-2.5">
              Customer: <strong>{inspected.partyName}</strong> ({inspected.partyGstin || '—'}) • GL Entry: <strong className="erp-mono">{inspected.glEntryId ?? '—'}</strong> • Stock: <strong>{inspected.stockReturned ? 'Restocked' : 'Financial Only'}</strong>
              {extractReturnRef(inspected.notes) ? <> • Linked Return: <strong className="erp-mono erp-fg-indigo">{extractReturnRef(inspected.notes)}</strong></> : null}
            </div>
            {(inspected.lines ?? []).map((l, i) => (
              <div key={String(l.id ?? i)} className="erp-card p-2 flex justify-between">
                <span>{l.itemDescription ?? l.itemCode} • Qty {l.quantity} • GST {l.gstRate ?? 0}%</span>
                <strong className="erp-mono">{formatInr(l.totalLineAmount ?? 0)}</strong>
              </div>
            ))}
          </div>
        ) : null}
      </ModalFrame>

      <ModalFrame open={createOpen} size="lg" title="Create Credit Note" icon="sales" onClose={() => setCreateOpen(false)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); setCreateConfirmOpen(true); }}>
          <div className="flex gap-2">
            <ErpButton size="sm" roleVariant={createForm.category === 'GOODS_RETURN' ? 'primary' : 'ghost'} onClick={() => setCreateForm((p) => ({ ...p, category: 'GOODS_RETURN', stockReturned: true }))}>Physical Goods Return</ErpButton>
            <ErpButton size="sm" roleVariant={createForm.category === 'FINANCIAL' ? 'primary' : 'ghost'} onClick={() => setCreateForm((p) => ({ ...p, category: 'FINANCIAL', stockReturned: false }))}>Financial Adjustment</ErpButton>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <FormField label="Date" icon="calendar" required htmlFor="cn-dt"><ErpDatePicker id="cn-dt" value={createForm.noteDate} onChange={(v) => setCreateForm((p) => ({ ...p, noteDate: v }))} /></FormField>
            <FormField label="Customer" icon="customer" required htmlFor="cn-cust">
              <ErpSelect id="cn-cust" value={createForm.partyId} onChange={(e) => {
                const found = (customersQ.data ?? []).find((c) => String(c.id) === e.target.value);
                setCreateForm((p) => ({ ...p, partyId: e.target.value, partyName: found?.name ?? '', partyGstin: found?.gstin ?? '', originalInvoiceNo: '' }));
              }}>
                <option value="">Select Customer...</option>
                {(customersQ.data ?? []).map((c) => <option key={c.id} value={String(c.id)}>{c.name}</option>)}
              </ErpSelect>
            </FormField>
            <FormField label="Original Invoice #" icon="sales" htmlFor="cn-inv">
              <ErpSelect id="cn-inv" value={createForm.originalInvoiceNo} onChange={(e) => {
                const s = partySales.find((x) => x.invoiceNo === e.target.value);
                setCreateForm((p) => ({ ...p, originalInvoiceNo: e.target.value, taxableAmount: s?.subtotal ? String(s.subtotal) : p.taxableAmount }));
              }}>
                <option value="">Select Invoice (optional)...</option>
                {partySales.map((s) => <option key={s.id} value={s.invoiceNo}>{s.invoiceNo} ({formatInr(s.totalAmount ?? 0)})</option>)}
              </ErpSelect>
            </FormField>
            <FormField label="Reason" required htmlFor="cn-rsn">
              <ErpSelect id="cn-rsn" value={createForm.reasonCode} onChange={(e) => setCreateForm((p) => ({ ...p, reasonCode: e.target.value }))}>
                <option value="">Select Reason...</option>
                {(reasonLookupsQ.data ?? []).map((rsn) => <option key={rsn} value={rsn}>{formatReason(rsn)}</option>)}
              </ErpSelect>
            </FormField>
            <FormField label="Taxable Amount ₹" required htmlFor="cn-tax">
              <ErpInput id="cn-tax" type="number" step="0.01" min="0.01" value={createForm.taxableAmount} onChange={(e) => setCreateForm((p) => ({ ...p, taxableAmount: e.target.value }))} />
            </FormField>
            <FormField label="GST Rate %" required htmlFor="cn-gr">
              <ErpInput id="cn-gr" type="number" step="0.01" min="0" max="100" value={createForm.gstRate} onChange={(e) => setCreateForm((p) => ({ ...p, gstRate: e.target.value }))} />
            </FormField>
          </div>
          <div className="erp-card p-2.5 text-xs flex flex-wrap gap-4">
            <span>Taxable: <strong className="erp-mono">{formatInr(Number(createForm.taxableAmount) || 0)}</strong></span>
            <span>GST ({createForm.gstRate || 0}%): <strong className="erp-mono erp-fg-danger">{formatInr(previewTax)}</strong></span>
            <span>Total Credit: <strong className="erp-mono erp-fg-success">{formatInr(previewTotal)}</strong></span>
            <span>Inventory: <strong>{createForm.stockReturned ? 'Restock' : 'No Stock Change'}</strong></span>
          </div>
          <FormField label="Notes" htmlFor="cn-nt"><ErpTextarea id="cn-nt" rows={2} value={createForm.notes} onChange={(e) => setCreateForm((p) => ({ ...p, notes: e.target.value }))} /></FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setCreateOpen(false)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" disabled={createMut.isPending}>Review & Create</ErpButton>
          </div>
        </form>
      </ModalFrame>

      <ModalFrame open={createConfirmOpen} title="Confirm Credit Note Statutory Impact" icon="warning" onClose={() => setCreateConfirmOpen(false)}>
        <div className="space-y-3 text-xs">
          <p className="m-0">
            Customer: <strong>{createForm.partyName}</strong> • Invoice: <strong>{createForm.originalInvoiceNo || '—'}</strong> •
            Taxable: <strong>{formatInr(Number(createForm.taxableAmount) || 0)}</strong> • GST: <strong>{formatInr(previewTax)}</strong> •
            Total Credit: <strong>{formatInr(previewTotal)}</strong>. This posts to GL and GSTR-1 Table 9B reversal.
          </p>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setCreateConfirmOpen(false)}>Back</ErpButton>
            <ErpButton roleVariant="save" disabled={createMut.isPending} onClick={() => createMut.mutate()}>Confirm & Issue</ErpButton>
          </div>
        </div>
      </ModalFrame>

      <ModalFrame open={Boolean(editTarget)} title={`Safe Edit — ${editTarget?.creditNoteNo ?? ''}`} subtitle="Financial, tax, party, and stock fields are locked for accounting integrity." icon="edit" onClose={() => setEditTarget(null)}>
        {editTarget ? (
          <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); editMut.mutate(); }}>
            <FormField label="Reason Code" htmlFor="ec-rsn">
              <ErpSelect id="ec-rsn" value={editTarget.reasonCode} onChange={(e) => setEditTarget((p) => (p ? { ...p, reasonCode: e.target.value } : p))}>
                {Array.from(new Set([...(reasonLookupsQ.data ?? []), editTarget.reasonCode].filter(Boolean))).map((r) => <option key={r} value={r}>{formatReason(r)}</option>)}
              </ErpSelect>
            </FormField>
            <FormField label="Remarks / Notes" htmlFor="ec-nt">
              <ErpTextarea id="ec-nt" rows={3} value={editTarget.notes} onChange={(e) => setEditTarget((p) => (p ? { ...p, notes: e.target.value } : p))} />
            </FormField>
            <div className="flex justify-end gap-2">
              <ErpButton roleVariant="ghost" onClick={() => setEditTarget(null)}>Cancel</ErpButton>
              <ErpButton type="submit" roleVariant="save" disabled={editMut.isPending}>Save Remarks</ErpButton>
            </div>
          </form>
        ) : null}
      </ModalFrame>

      <ModalFrame open={Boolean(confirmState)} title={confirmState?.title ?? 'Confirm'} icon="warning" onClose={() => setConfirmState(null)}>
        <div className="space-y-3 text-xs">
          <p className="m-0">{confirmState?.message}</p>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setConfirmState(null)}>Cancel</ErpButton>
            <ErpButton roleVariant="delete" onClick={() => { const fn = confirmState?.onConfirm; setConfirmState(null); fn?.(); }}>Confirm</ErpButton>
          </div>
        </div>
      </ModalFrame>

      {previewReturnNo ? <OfficialDocPreviewModal open onClose={() => setPreviewReturnNo(null)} type="SALES_RETURN" docNumber={previewReturnNo} /> : null}
      {emailCtx ? <EmailDispatchModal open onClose={() => setEmailCtx(null)} entityType="SALES_RETURN" entityId={emailCtx.note.id ?? 0} referenceNo={emailCtx.returnNo} defaultSubject={`Sales Return ${emailCtx.returnNo} (Credit Note ${emailCtx.note.creditNoteNo})`} defaultBody={`Please find attached Sales Return ${emailCtx.returnNo} for ${formatInr(emailCtx.note.totalAmount ?? 0)}.`} renderType="SALES_RETURN" /> : null}
      {waCtx ? <WhatsappDispatchModal open onClose={() => setWaCtx(null)} documentType="SALES_RETURN" documentNumber={waCtx.returnNo} documentId={waCtx.note.id ?? 0} defaultMessage={`Sales Return ${waCtx.returnNo} (Credit Note ${waCtx.note.creditNoteNo}) for ${formatInr(waCtx.note.totalAmount ?? 0)}.`} rowVersion={waCtx.note.rowVersion ?? 0} /> : null}
      {barcodeNote ? <DispatchBarcodeModal open onClose={() => setBarcodeNote(null)} docNumber={barcodeNote.creditNoteNo ?? ''} partyName={barcodeNote.partyName} /> : null}
    </>
  );
}
