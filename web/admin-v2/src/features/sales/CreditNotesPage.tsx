import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu, type ActionMenuItem } from '../../components/erp/ActionMenu';
import { ErpButton, ErpInput, ErpSelect, ErpTextarea, FormField, StatusBadge } from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { ExportMenu } from '../../components/erp/ExportMenu';
import { KpiCardRow, type KpiCardItem } from '../../components/erp/KpiCardRow';
import { useToast } from '../../components/erp/ToastProvider';
import { DocumentInspectionModal, ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import { RegisterPageTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import type { CreditNoteDto, MasterPartyDto, SaleDto } from '../../core/api/salesTypes';
import { useAuth } from '../../core/auth/permissions';
import { formatBusinessDate, formatInr, todayBusinessIso } from '../../core/clock/businessClock';
import { downloadOfficialDocument } from '../../core/documents/officialDocs';
import { triggerCsvDownload } from '../../core/export/exportCsv';
import { useLookupValues } from '../../core/lookups/useLookups';
import { SalesReturnsPage } from './SalesReturnsPage';
import { DispatchBarcodeModal, EmailDispatchModal, OfficialDocPreviewModal, WhatsappDispatchModal } from './components/SalesDialogs';
import { PostingFlowModal } from './components/PostingFlowModal';

const FALLBACK_REASONS = ['Sales Return', 'Rate Difference', 'Post-Sale Discount', 'Correction'] as const;
const FALLBACK_GST_RATES = ['0', '5', '12', '18', '28'] as const;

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
  const [activeTab, setActiveTab] = useState<'NOTES' | 'RETURNS'>('NOTES');
  const [search, setSearch] = useState('');
  const [reasonFilter, setReasonFilter] = useState('');
  const [inspectedRow, setInspectedRow] = useState<CreditNoteDto | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({
    category: 'GOODS_RETURN' as 'GOODS_RETURN' | 'FINANCIAL',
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

  const [editTarget, setEditTarget] = useState<{ id: number; creditNoteNo: string; notes: string } | null>(null);
  const [reverseConfirm, setReverseConfirm] = useState('');
  const [reverseMode, setReverseMode] = useState(false);
  const [confirmState, setConfirmState] = useState<{ title: string; message: string; onConfirm: () => void } | null>(null);

  const [previewReturnNo, setPreviewReturnNo] = useState<string | null>(null);
  const [emailCtx, setEmailCtx] = useState<{ note: CreditNoteDto; returnNo: string; entityId: number; recipient: string } | null>(null);
  const [waCtx, setWaCtx] = useState<{ note: CreditNoteDto; returnNo: string; docId: number; rowVersion: number; phone: string } | null>(null);
  const [barcodeNote, setBarcodeNote] = useState<CreditNoteDto | null>(null);
  const [postingCnNo, setPostingCnNo] = useState<string | null>(null);

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { session, hasPermission, isAdmin } = useAuth();
  const canCreate = isAdmin || hasPermission('CREDIT_NOTE.CREATE') || hasPermission('SALES_RETURNS.CREATE') || hasPermission('SALES.EDIT') || hasPermission('GENERAL_LEDGER.EDIT');
  const canEdit = isAdmin || hasPermission('CREDIT_NOTE.EDIT');
  const canCancel = isAdmin || hasPermission('CREDIT_NOTE.CANCEL') || canEdit;
  const canDelete = isAdmin || hasPermission('CREDIT_NOTE.DELETE');
  const canPrint = isAdmin || hasPermission('CREDIT_NOTE.PRINT');
  const canEmail = isAdmin || hasPermission('SALES.EMAIL') || hasPermission('COMMUNICATION.CREATE');
  const canWhatsapp = isAdmin || hasPermission('SALES.WHATSAPP') || canEmail;

  const reasonLookupsQ = useLookupValues('CREDIT_NOTE_REASON');
  const gstLookupsQ = useLookupValues('GST');
  const { pending, consumeForView, openDeepLink } = useDeepLink();

  const query = useQuery({
    queryKey: ['credit-notes'],
    queryFn: async ({ signal }) => (await apiRequest<CreditNoteDto[]>('/api/credit-notes', { signal })).data ?? [],
  });

  useEffect(() => {
    const dl = consumeForView('credit-notes');
    if (dl?.reference) setSearch(dl.reference);
  }, [pending, consumeForView]);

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

  const pendingReturnsQ = useQuery({
    queryKey: ['returns', 'SALES RETURN', 'pending-count'],
    queryFn: async ({ signal }) => {
      const res = await apiRequest<{ totalRows?: number }>('/api/returns/page?type=SALES+RETURN&status=PENDING+APPROVAL&page=0&size=1', { signal });
      return res.data?.totalRows ?? 0;
    },
  });

  const openLinkedEmail = async (note: CreditNoteDto, returnNo: string) => {
    const enc = encodeURIComponent(returnNo);
    let entityId = 0;
    let recipient = '';
    try {
      const r = await apiRequest<{ id?: number }>(`/api/support/resolve-record?moduleKey=SALES_RETURN&reference=${enc}`);
      entityId = r.data?.id ?? 0;
    } catch { /* fallback 0 */ }
    try {
      const em = await apiRequest<{ value?: string }>(`/api/support/returns/party-email?no=${enc}`);
      recipient = em.data?.value ?? '';
    } catch { /* leave empty */ }
    setEmailCtx({ note, returnNo, entityId, recipient });
  };

  const openLinkedWa = async (note: CreditNoteDto, returnNo: string) => {
    const enc = encodeURIComponent(returnNo);
    let docId = 0;
    let rowVersion = 0;
    let phone = '';
    try {
      const r = await apiRequest<{ id?: number }>(`/api/support/resolve-record?moduleKey=SALES_RETURN&reference=${enc}`);
      docId = r.data?.id ?? 0;
    } catch { /* fallback */ }
    try {
      const det = await apiRequest<{ rowVersion?: number; invoice?: string }>(`/api/returns/details?no=${enc}`);
      rowVersion = det.data?.rowVersion ?? 0;
      if (det.data?.invoice) {
        const s = await apiRequest<SaleDto>(`/api/operations/sales/by-invoice?invoiceNo=${encodeURIComponent(det.data.invoice)}`);
        phone = s.data?.customer?.phone ?? '';
      }
    } catch { /* fallback */ }
    setWaCtx({ note, returnNo, docId, rowVersion, phone });
  };

  const createMut = useMutation({
    mutationFn: async () => {
      const taxable = Number(createForm.taxableAmount);
      const gstRate = Number(createForm.gstRate);
      if (!createForm.partyId) throw new Error('Select a customer.');
      if (!Number.isFinite(taxable) || taxable <= 0) throw new Error('Taxable amount must be greater than 0.');
      if (!Number.isFinite(gstRate) || gstRate < 0 || gstRate > 100) throw new Error('GST % must be between 0 and 100.');
      const resolvedReason = createForm.reasonCode || reasonLookupsQ.data?.[0] || FALLBACK_REASONS[0];
      const taxTotal = Number((taxable * (gstRate / 100)).toFixed(2));
      const grandTotal = Number((taxable + taxTotal).toFixed(2));
      return apiRequest<CreditNoteDto>('/api/credit-notes', {
        method: 'POST',
        body: {
          noteDate: todayBusinessIso(),
          originalInvoiceNo: createForm.originalInvoiceNo.trim(),
          partyId: Number(createForm.partyId),
          partyName: createForm.partyName,
          partyGstin: createForm.partyGstin,
          reasonCode: resolvedReason,
          taxableAmount: taxable,
          cgstAmount: 0,
          sgstAmount: 0,
          igstAmount: 0,
          roundoffAmount: 0,
          totalAmount: grandTotal,
          stockReturned: createForm.stockReturned,
          notes: createForm.notes.trim(),
          lines: [
            {
              itemDescription: `Credit Note Adjustment: ${resolvedReason}`,
              quantity: 1,
              unitPrice: taxable,
              gstRate,
              taxableValue: taxable,
              cgstAmount: 0,
              sgstAmount: 0,
              igstAmount: 0,
              totalLineAmount: grandTotal,
            },
          ],
        },
      });
    },
    onSuccess: (res) => {
      setCreateConfirmOpen(false);
      setCreateOpen(false);
      void qc.invalidateQueries({ queryKey: ['credit-notes'] });
      if (res.staged) return; // Global httpClient hook already displays Maker/Checker toast
      pushToast({ tone: 'success', title: 'Credit Note Created', body: res.data?.creditNoteNo });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Create Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const editMut = useMutation({
    mutationFn: async () => {
      if (!editTarget) return;
      const params = new URLSearchParams({
        notes: editTarget.notes.trim(),
        user: session?.username ?? 'User',
      });
      return apiRequest<boolean | { success?: boolean }>(`/api/credit-notes/${editTarget.id}?${params.toString()}`, { method: 'PUT' });
    },
    onSuccess: (res) => {
      setEditTarget(null);
      void qc.invalidateQueries({ queryKey: ['credit-notes'] });
      void qc.invalidateQueries({ queryKey: ['credit-note'] });
      if (res?.staged) return;
      if (res?.data === false || (typeof res?.data === 'object' && res.data?.success === false)) {
        pushToast({ tone: 'danger', title: 'Update Failed', body: 'Credit note could not be updated.' });
        return;
      }
      pushToast({ tone: 'success', title: 'Credit Note Updated' });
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
    () => Array.from(new Set([...(reasonLookupsQ.data?.length ? reasonLookupsQ.data : FALLBACK_REASONS), ...allRows.map((r) => r.reasonCode ?? '').filter(Boolean)])),
    [reasonLookupsQ.data, allRows]
  );
  const gstRates = gstLookupsQ.data?.length ? gstLookupsQ.data : [...FALLBACK_GST_RATES];

  const filtered = allRows.filter((r) => {
    if (reasonFilter && (r.reasonCode ?? '').toUpperCase() !== reasonFilter.toUpperCase() && formatReason(r.reasonCode).toUpperCase() !== reasonFilter.toUpperCase()) return false;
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
    { id: 'cnt', label: 'Total Notes', value: String(allRows.length), icon: 'sales', tone: 'purple', sublabel: 'Current fiscal period' },
    { id: 'val', label: 'Credit Note Value', value: formatInr(activeTotal), icon: 'amount', tone: 'danger', sublabel: 'Total customer credits' },
    { id: 'gst', label: 'GST Reversed', value: formatInr(taxReversed), icon: 'tax', tone: 'warning', sublabel: 'Output tax reduction' },
    { id: 'stk', label: 'Restocked Items', value: String(restockedCount), icon: 'return', tone: 'success', sublabel: 'Physical goods returned' },
  ];

  const columns = useMemo<ColumnDef<CreditNoteDto & { id: number }>[]>(
    () => [
      { accessorKey: 'creditNoteNo', header: 'Credit Note No.', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.creditNoteNo}</span>, meta: { widthPercent: 12 } },
      { accessorKey: 'noteDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.noteDate), meta: { widthPercent: 8 } },
      { accessorKey: 'partyName', header: 'Customer Name', meta: { widthPercent: 15 } },
      { accessorKey: 'originalInvoiceNo', header: 'Original Invoice', cell: ({ row }) => <span className="erp-mono erp-fg-indigo">{row.original.originalInvoiceNo || '—'}</span>, meta: { widthPercent: 11 } },
      { accessorKey: 'reasonCode', header: 'Reason', cell: ({ row }) => formatReason(row.original.reasonCode), meta: { widthPercent: 10 } },
      { accessorKey: 'stockReturned', header: 'Stock Impact', cell: ({ row }) => <StatusBadge status={row.original.stockReturned ? 'Restocked' : 'Financial'} tone={row.original.stockReturned ? 'success' : 'neutral'} />, meta: { widthPercent: 8, align: 'center' } },
      { accessorKey: 'taxableAmount', header: 'Taxable (₹)', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.taxableAmount ?? 0)}</span>, meta: { widthPercent: 8, align: 'right' } },
      { id: 'gstAmt', header: 'GST Reversal (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-warning">{formatInr(Number(row.original.cgstAmount ?? 0) + Number(row.original.sgstAmount ?? 0) + Number(row.original.igstAmount ?? 0))}</span>, meta: { widthPercent: 8, align: 'right' } },
      { accessorKey: 'totalAmount', header: 'Total Amount (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-danger font-bold">{formatInr(row.original.totalAmount ?? 0)}</span>, meta: { widthPercent: 8, align: 'right' } },
      { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'POSTED'} />, meta: { widthPercent: 6, align: 'center' } },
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
            ...(canEdit && !isLocked ? [{ id: 'edit', label: 'Edit Note', icon: 'edit' as const, onSelect: () => { setReverseMode(false); setReverseConfirm(''); setEditTarget({ id: row.original.id ?? 0, creditNoteNo: row.original.creditNoteNo ?? '', notes: row.original.notes ?? '' }); } }] : []),
            ...(returnRef ? [
              { id: 'pdf', label: 'Return PDF', icon: 'pdf' as const, dividerBefore: true, onSelect: () => setPreviewReturnNo(returnRef) },
              { id: 'xlsx', label: 'Return Excel', icon: 'excel' as const, onSelect: () => void downloadOfficialDocument('SALES_RETURN', returnRef, 'XLSX').catch((e) => pushToast({ tone: 'danger', title: 'Excel Failed', body: String(e) })) },
              ...(canEmail ? [{ id: 'em', label: 'Send Email', icon: 'email' as const, onSelect: () => void openLinkedEmail(row.original, returnRef) }] : []),
              ...(canWhatsapp ? [{ id: 'wa', label: 'Send WhatsApp', icon: 'whatsapp' as const, onSelect: () => void openLinkedWa(row.original, returnRef) }] : []),
            ] : []),
            ...(canPrint ? [{ id: 'bc', label: 'Print Barcode', icon: 'barcode' as const, dividerBefore: !returnRef, onSelect: () => setBarcodeNote(row.original) }] : []),
            { id: 'flow', label: 'View Posting Flow (GL/Stock/GST)', icon: 'ledger', onSelect: () => setPostingCnNo(row.original.creditNoteNo ?? null) },
            ...(canCancel && !isLocked ? [{ id: 'cancel', label: 'Cancel Note', icon: 'cancel' as const, dividerBefore: true, onSelect: () => setConfirmState({ title: 'Cancel Credit Note', message: `Cancel ${row.original.creditNoteNo}? This will reverse GL postings and adjust inventory.`, onConfirm: () => cancelMut.mutate(row.original.id ?? 0) }) }] : []),
            ...(canDelete && !isDeleted ? [{ id: 'del', label: 'Delete Note', icon: 'delete' as const, onSelect: () => setConfirmState({ title: 'Delete Credit Note', message: `Delete ${row.original.creditNoteNo}? This voids the credit note, reverses GL postings, and restores inventory.`, onConfirm: () => delMut.mutate(row.original.id ?? 0) }) }] : []),
          ];
          return <ActionMenu items={items} />;
        },
        meta: { widthPercent: 6, align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canEdit, canCancel, canDelete, canPrint, canEmail, canWhatsapp]
  );

  if (activeTab === 'RETURNS') {
    return (
      <div className="space-y-3">
        <div className="flex gap-2">
          <ErpButton roleVariant="ghost" size="sm" onClick={() => setActiveTab('NOTES')}>Issued Credit Notes</ErpButton>
          <ErpButton roleVariant="primary" size="sm" onClick={() => setActiveTab('RETURNS')}>Return Approvals ({pendingReturnsQ.data ?? 0})</ErpButton>
        </div>
        <SalesReturnsPage />
      </div>
    );
  }

  const inspected = detailQ.data ?? inspectedRow;
  const partySales = (customerSalesQ.data ?? []).filter((s) => String(s.customer?.id ?? '') === createForm.partyId);
  const previewTax = Number((((Number(createForm.taxableAmount) || 0) * (Number(createForm.gstRate) || 0)) / 100).toFixed(2));
  const previewTotal = Number(((Number(createForm.taxableAmount) || 0) + previewTax).toFixed(2));

  return (
    <>
      <div className="flex gap-2 mb-3">
        <ErpButton roleVariant="primary" size="sm" onClick={() => setActiveTab('NOTES')}>Issued Credit Notes</ErpButton>
        <ErpButton roleVariant="ghost" size="sm" onClick={() => setActiveTab('RETURNS')}>Return Approvals ({pendingReturnsQ.data ?? 0})</ErpButton>
      </div>
      <RegisterPageTemplate
        title="Sales Return & Credit Notes"
        subtitle="Manage sales returns, price adjustments, dealer discounts, and GST output liability reversals"
        icon="sales"
        actions={
          <div className="flex gap-2">
            {canCreate ? (
              <ErpButton
                roleVariant="create"
                size="sm"
                icon="create"
                onClick={() => {
                  const defaultGst = gstRates.includes('18') ? '18' : gstRates[0] ?? '18';
                  setCreateForm({
                    category: 'GOODS_RETURN',
                    partyId: '',
                    partyName: '',
                    partyGstin: '',
                    originalInvoiceNo: '',
                    reasonCode: reasonLookupsQ.data?.[0] ?? FALLBACK_REASONS[0],
                    taxableAmount: '',
                    gstRate: defaultGst,
                    stockReturned: true,
                    notes: '',
                  });
                  setCreateOpen(true);
                }}
              >
                New Credit Note
              </ErpButton>
            ) : null}
            <ExportMenu onExportExcel={() => triggerCsvDownload('credit-notes.csv', ['Credit Note #', 'Date', 'Customer', 'Invoice Ref', 'Reason', 'Total'], filtered.map((c) => [c.creditNoteNo, c.noteDate ?? '', c.partyName ?? '', c.originalInvoiceNo ?? '', c.reasonCode ?? '', c.totalAmount ?? 0]))} />
            <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void query.refetch()}>Refresh</ErpButton>
          </div>
        }
        kpis={<KpiCardRow items={kpis} />}
        filters={
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <ErpInput placeholder="Search credit note #, invoice, customer, reason..." value={search} onChange={(e) => setSearch(e.target.value)} />
            <ErpSelect value={reasonFilter} onChange={(e) => setReasonFilter(e.target.value)}>
              <option value="">All Reasons</option>
              {distinctReasons.map((rsn) => <option key={rsn} value={rsn}>{formatReason(rsn)}</option>)}
            </ErpSelect>
          </div>
        }
        table={<ErpDataTable data={filtered.map((r, i) => ({ ...r, id: r.id ?? i }))} columns={columns} onRowClick={(r) => setInspectedRow(r)} emptyMessage={query.isLoading ? 'Loading credit notes...' : 'No credit notes found.'} />}
      />

      <DocumentInspectionModal
        open={Boolean(inspectedRow)}
        icon="wallet"
        docNumber={inspected?.creditNoteNo ?? ''}
        partyName={inspected?.partyName ?? ''}
        status={inspected?.status ?? 'POSTED'}
        badges={[inspected?.stockReturned ? 'Restocked' : 'Financial Only']}
        onCopyNumber={() => { if (inspected?.creditNoteNo) { void navigator.clipboard?.writeText(inspected.creditNoteNo); pushToast({ tone: 'info', title: 'Copied', body: inspected.creditNoteNo }); } }}
        onClose={() => setInspectedRow(null)}
        overviewCards={inspected ? [
          { label: 'Original Invoice', value: inspected.originalInvoiceNo || '—', tone: 'indigo', icon: 'sales' },
          { label: 'Taxable', value: formatInr(inspected.taxableAmount ?? 0), tone: 'info', icon: 'amount' },
          { label: 'GST Reversal', value: formatInr(Number(inspected.cgstAmount ?? 0) + Number(inspected.sgstAmount ?? 0) + Number(inspected.igstAmount ?? 0)), tone: 'warning', icon: 'tax' },
          { label: 'Total Amount', value: formatInr(inspected.totalAmount ?? 0), tone: 'danger', icon: 'wallet' },
        ] : []}
        tabs={inspected ? [
          {
            id: 'items',
            label: 'Line Items',
            icon: 'item',
            badge: inspected.lines?.length ?? 0,
            content: detailQ.isLoading ? <p className="text-xs erp-fg-neutral m-0">Loading credit note details...</p> : (
              <div className="space-y-1.5 text-xs">
                {(inspected.lines ?? []).map((l, i) => (
                  <div key={String(l.id ?? i)} className="erp-card p-2.5 flex flex-wrap justify-between gap-2">
                    <span><strong className="erp-mono erp-fg-primary">{l.itemCode}</strong> {l.itemDescription ?? ''} • Qty {l.quantity} • GST {l.gstRate ?? 0}%</span>
                    <strong className="erp-mono erp-fg-danger">{formatInr(l.totalLineAmount ?? 0)}</strong>
                  </div>
                ))}
              </div>
            ),
          },
          {
            id: 'statutory',
            label: 'GST & General Ledger Impact',
            icon: 'ledger',
            content: (
              <div className="space-y-2 text-xs">
                <div className="erp-card p-3">Customer: <strong>{inspected.partyName}</strong> ({inspected.partyGstin || '—'}) • GL Entry: <strong className="erp-mono">{inspected.glEntryId ?? '—'}</strong></div>
                <div className="erp-card p-3">CGST: <strong>{formatInr(inspected.cgstAmount ?? 0)}</strong> • SGST: <strong>{formatInr(inspected.sgstAmount ?? 0)}</strong> • IGST: <strong>{formatInr(inspected.igstAmount ?? 0)}</strong></div>
              </div>
            ),
          },
          {
            id: 'notes',
            label: 'Notes & Audit',
            icon: 'audit',
            content: (
              <div className="space-y-2 text-xs">
                <div className="erp-card p-3 flex flex-wrap items-center gap-2">
                  <span>Original Invoice:</span>
                  {inspected.originalInvoiceNo ? (
                    <ErpButton size="sm" roleVariant="view" icon="link" onClick={() => openDeepLink({ moduleKey: 'SALE', reference: inspected.originalInvoiceNo, source: 'Credit Note Inspector' })}>{inspected.originalInvoiceNo}</ErpButton>
                  ) : <strong>—</strong>}
                  {extractReturnRef(inspected.notes) ? (
                    <>
                      <span>• Linked Return:</span>
                      <ErpButton size="sm" roleVariant="view" icon="link" onClick={() => openDeepLink({ moduleKey: 'SALES_RETURN', reference: extractReturnRef(inspected.notes) ?? undefined, source: 'Credit Note Inspector' })}>{extractReturnRef(inspected.notes)}</ErpButton>
                    </>
                  ) : null}
                </div>
                <div className="erp-card p-3">Notes: {inspected.notes || '—'}</div>
              </div>
            ),
          },
        ] : []}
        dockActions={[
          ...(inspected ? [
            { id: 'flow', label: 'Posting Flow', icon: 'ledger' as const, roleVariant: 'primary' as const, disabled: !inspected.creditNoteNo, onClick: () => setPostingCnNo(inspected.creditNoteNo ?? null) },
            { id: 'bc', label: 'Barcode', icon: 'barcode' as const, roleVariant: 'secondary' as const, disabled: !canPrint, onClick: () => setBarcodeNote(inspected) },
            { id: 'em', label: 'Email', icon: 'email' as const, roleVariant: 'comms' as const, disabled: !canEmail || !extractReturnRef(inspected.notes), title: !extractReturnRef(inspected.notes) ? 'Only return-linked credit notes can be emailed' : undefined, onClick: () => { const retNo = extractReturnRef(inspected.notes); if (retNo) setEmailCtx({ note: inspected, returnNo: retNo, entityId: inspected.id ?? 0, recipient: '' }); } },
            { id: 'wa', label: 'WhatsApp', icon: 'whatsapp' as const, roleVariant: 'save' as const, disabled: !canWhatsapp || !extractReturnRef(inspected.notes), title: !extractReturnRef(inspected.notes) ? 'Only return-linked credit notes can be sent via WhatsApp' : undefined, onClick: () => { const retNo = extractReturnRef(inspected.notes); if (retNo) setWaCtx({ note: inspected, returnNo: retNo, docId: inspected.id ?? 0, rowVersion: inspected.rowVersion ?? 0, phone: '' }); } },
            { id: 'audit', label: 'Audit Trail', icon: 'audit' as const, roleVariant: 'secondary' as const, onClick: () => openDeepLink({ moduleKey: 'AUDIT', reference: inspected.creditNoteNo ?? '', source: 'Credit Note Inspector' }) },
            { id: 'eway', label: 'E-Way Bill Center', icon: 'challan' as const, roleVariant: 'secondary' as const, onClick: () => openDeepLink({ moduleKey: 'COMPLIANCE', reference: inspected.creditNoteNo ?? '', source: 'Credit Note Inspector' }) },
          ] : []),
          { id: 'close', label: 'Close', icon: 'cancel', roleVariant: 'ghost', onClick: () => setInspectedRow(null) },
        ]}
      />
      {postingCnNo ? <PostingFlowModal open docType="CREDIT_NOTE" docNo={postingCnNo} onClose={() => setPostingCnNo(null)} /> : null}

      <ModalFrame open={createOpen} size="lg" title="Create Credit Note" icon="sales" onClose={() => setCreateOpen(false)}>
        <form
          className="space-y-3"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            const taxable = Number(createForm.taxableAmount);
            const gstRate = Number(createForm.gstRate);
            if (!createForm.partyId) { pushToast({ tone: 'warning', title: 'Customer Required' }); return; }
            if (!Number.isFinite(taxable) || taxable <= 0) { pushToast({ tone: 'warning', title: 'Valid Taxable Amount Required' }); return; }
            if (!Number.isFinite(gstRate) || gstRate < 0 || gstRate > 100) { pushToast({ tone: 'warning', title: 'GST % must be 0–100' }); return; }
            setCreateConfirmOpen(true);
          }}
        >
          <div className="flex gap-2">
            <ErpButton size="sm" roleVariant={createForm.category === 'GOODS_RETURN' ? 'primary' : 'ghost'} onClick={() => setCreateForm((p) => ({ ...p, category: 'GOODS_RETURN', stockReturned: true }))}>Physical Goods Return</ErpButton>
            <ErpButton size="sm" roleVariant={createForm.category === 'FINANCIAL' ? 'primary' : 'ghost'} onClick={() => setCreateForm((p) => ({ ...p, category: 'FINANCIAL', stockReturned: false }))}>Financial Adjustment</ErpButton>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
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
                const fallbackTaxable = Number(s?.subtotal ?? 0) > 0 ? String(s?.subtotal) : Number(s?.totalAmount ?? 0) > 0 ? String(s?.totalAmount) : createForm.taxableAmount;
                setCreateForm((p) => ({ ...p, originalInvoiceNo: e.target.value, taxableAmount: fallbackTaxable }));
              }}>
                <option value="">Select Invoice (optional)...</option>
                {partySales.map((s) => <option key={s.id} value={s.invoiceNo}>{s.invoiceNo} ({formatInr(s.totalAmount ?? 0)})</option>)}
              </ErpSelect>
            </FormField>
            <FormField label="Reason" required htmlFor="cn-rsn">
              <ErpSelect id="cn-rsn" value={createForm.reasonCode} onChange={(e) => setCreateForm((p) => ({ ...p, reasonCode: e.target.value }))}>
                <option value="">Select Reason...</option>
                {(reasonLookupsQ.data?.length ? reasonLookupsQ.data : FALLBACK_REASONS).map((rsn) => <option key={rsn} value={rsn}>{formatReason(rsn)}</option>)}
              </ErpSelect>
            </FormField>
            <FormField label="Taxable Amount ₹" required htmlFor="cn-tax">
              <ErpInput id="cn-tax" type="number" step="0.01" min="0.01" value={createForm.taxableAmount} onChange={(e) => setCreateForm((p) => ({ ...p, taxableAmount: e.target.value }))} />
            </FormField>
            <FormField label="GST Rate %" required htmlFor="cn-gr">
              <ErpSelect id="cn-gr" value={createForm.gstRate} onChange={(e) => setCreateForm((p) => ({ ...p, gstRate: e.target.value }))}>
                {gstRates.map((g) => <option key={g} value={g}>{g}%</option>)}
              </ErpSelect>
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

      <ModalFrame open={Boolean(editTarget)} title={`Safe Edit — ${editTarget?.creditNoteNo ?? ''}`} subtitle="Financial, tax, party, and stock fields are locked for accounting integrity." icon="edit" onClose={() => { setEditTarget(null); setReverseMode(false); setReverseConfirm(''); }}>
        {editTarget ? (
          <div className="space-y-3 text-xs">
            <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); editMut.mutate(); }}>
              <FormField label="Remarks / Notes" htmlFor="ec-nt">
                <ErpTextarea id="ec-nt" rows={3} value={editTarget.notes} onChange={(e) => setEditTarget((p) => (p ? { ...p, notes: e.target.value } : p))} />
              </FormField>
              <div className="flex flex-wrap justify-between gap-2">
                {canCancel ? (
                  <ErpButton roleVariant="warning" size="sm" onClick={() => setReverseMode((v) => !v)}>Cancel & Reissue...</ErpButton>
                ) : <div />}
                <div className="flex gap-2">
                  <ErpButton roleVariant="ghost" onClick={() => setEditTarget(null)}>Cancel</ErpButton>
                  <ErpButton type="submit" roleVariant="save" disabled={editMut.isPending}>Save Remarks</ErpButton>
                </div>
              </div>
            </form>
            {reverseMode ? (
              <div className="erp-card p-3 space-y-2">
                <p className="m-0 erp-fg-danger font-semibold">Type REVERSE to cancel this Credit Note and open a replacement:</p>
                <div className="flex gap-2">
                  <ErpInput placeholder="Type REVERSE" value={reverseConfirm} onChange={(e) => setReverseConfirm(e.target.value)} />
                  <ErpButton
                    roleVariant="delete"
                    size="sm"
                    disabled={reverseConfirm.trim() !== 'REVERSE' || cancelMut.isPending}
                    onClick={() => {
                      const id = editTarget.id;
                      setEditTarget(null);
                      setReverseMode(false);
                      setReverseConfirm('');
                      cancelMut.mutate(id);
                      setCreateOpen(true);
                    }}
                  >
                    Confirm Reverse
                  </ErpButton>
                </div>
              </div>
            ) : null}
          </div>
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
      {emailCtx ? <EmailDispatchModal open onClose={() => setEmailCtx(null)} entityType="SALES_RETURN" entityId={emailCtx.entityId} referenceNo={emailCtx.returnNo} defaultRecipient={emailCtx.recipient} defaultSubject={`Sales Return ${emailCtx.returnNo} (Credit Note ${emailCtx.note.creditNoteNo})`} defaultBody={`Please find attached Sales Return ${emailCtx.returnNo} for ${formatInr(emailCtx.note.totalAmount ?? 0)}.`} renderType="SALES_RETURN" /> : null}
      {waCtx ? <WhatsappDispatchModal open onClose={() => setWaCtx(null)} documentType="SALES_RETURN" documentNumber={waCtx.returnNo} documentId={waCtx.docId} defaultPhone={waCtx.phone} defaultMessage={`Sales Return ${waCtx.returnNo} (Credit Note ${waCtx.note.creditNoteNo}) for ${formatInr(waCtx.note.totalAmount ?? 0)}.`} rowVersion={waCtx.rowVersion} /> : null}
      {barcodeNote ? <DispatchBarcodeModal open onClose={() => setBarcodeNote(null)} docNumber={barcodeNote.creditNoteNo ?? ''} partyName={barcodeNote.partyName} /> : null}
    </>
  );
}
