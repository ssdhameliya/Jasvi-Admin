import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu, type ActionMenuItem } from '../../components/erp/ActionMenu';
import {
  ErpButton,
  ErpInput,
  ErpSelect,
  ErpTextarea,
  FormField,
  StatusBadge,
} from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { ExportMenu } from '../../components/erp/ExportMenu';
import { KpiCardRow, type KpiCardItem } from '../../components/erp/KpiCardRow';
import { useToast } from '../../components/erp/ToastProvider';
import { AuditTimelineDrawer, DocumentInspectionModal, ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { RegisterPageTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import type { DebitNoteDto, PurchaseDto } from '../../core/api/purchaseTypes';
import type { MasterPartyDto } from '../../core/api/salesTypes';
import { triggerCsvDownload } from '../../core/export/exportCsv';
import { useAuth } from '../../core/auth/permissions';
import { formatBusinessDate, formatInr, todayBusinessIso } from '../../core/clock/businessClock';
import { downloadOfficialDocument } from '../../core/documents/officialDocs';
import { useLookupValues } from '../../core/lookups/useLookups';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import { useSettings } from '../../core/settings/settingsStore';
import {
  DispatchBarcodeModal,
  EmailDispatchModal,
  OfficialDocPreviewModal,
  WhatsappDispatchModal,
} from '../sales/components/SalesDialogs';
import { PostingFlowModal } from '../sales/components/PostingFlowModal';
import { PurchaseReturnsPage } from './PurchaseReturnsPage';

const FALLBACK_REASONS = ['Purchase Return', 'Rate Difference', 'Post-Purchase Discount', 'Damaged Goods', 'Correction'] as const;
const FALLBACK_GST_RATES = ['0', '5', '12', '18', '28'] as const;

export function DebitNotesPage() {
  const [activeTab, setActiveTab] = useState<'NOTES' | 'RETURNS'>('NOTES');
  const [search, setSearch] = useState('');
  const [reasonFilter, setReasonFilter] = useState('');
  const [inspectedRow, setInspectedRow] = useState<DebitNoteDto | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<{ id: number; debitNoteNo: string; notes: string; reasonCode: string } | null>(null);
  const [barcodeNote, setBarcodeNote] = useState<DebitNoteDto | null>(null);
  const [auditNote, setAuditNote] = useState<DebitNoteDto | null>(null);
  const [previewNo, setPreviewNo] = useState<string | null>(null);
  const [postingNo, setPostingNo] = useState<string | null>(null);
  const [emailNote, setEmailNote] = useState<DebitNoteDto | null>(null);
  const [waNote, setWaNote] = useState<DebitNoteDto | null>(null);

  const [form, setForm] = useState({
    supplierId: '',
    supplierName: '',
    supplierGstin: '',
    originalBillNo: '',
    reasonCode: '',
    taxableAmount: '',
    gstRate: '18',
    stockReturned: true,
    notes: '',
  });

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { session, isAdmin, hasPermission } = useAuth();
  const { state: settings } = useSettings();
  const { pending, consumeForView, openDeepLink } = useDeepLink();
  const canCreate = isAdmin || hasPermission('DEBIT_NOTE.CREATE') || hasPermission('PURCHASE.EDIT');
  const canEdit = isAdmin || hasPermission('DEBIT_NOTE.EDIT') || hasPermission('PURCHASE.EDIT');
  const canDelete = isAdmin || hasPermission('DEBIT_NOTE.DELETE');

  const reasonLookupsQ = useLookupValues('DEBIT_NOTE_REASON');
  const gstLookupsQ = useLookupValues('GST');

  const query = useQuery({
    queryKey: ['debit-notes'],
    queryFn: async ({ signal }) => (await apiRequest<DebitNoteDto[]>('/api/debit-notes', { signal })).data ?? [],
  });

  useEffect(() => {
    const dl = consumeForView('debit-notes');
    if (dl?.reference) setSearch(dl.reference);
  }, [pending, consumeForView]);

  const detailQ = useQuery({
    queryKey: ['debit-note', inspectedRow?.id],
    enabled: Boolean(inspectedRow?.id),
    queryFn: async ({ signal }) => (await apiRequest<DebitNoteDto>(`/api/debit-notes/${inspectedRow?.id}`, { signal })).data,
  });

  const auditQ = useQuery({
    queryKey: ['support', 'activity', 'DEBIT_NOTE', auditNote?.id],
    enabled: Boolean(auditNote?.id),
    queryFn: async ({ signal }) =>
      (await apiRequest<{ id?: number; action?: string; detail?: string; userName?: string; createdAt?: string }[]>(
        `/api/support/activity?type=DEBIT_NOTE&id=${auditNote?.id}`,
        { signal }
      )).data ?? [],
  });

  const suppliersQ = useQuery({
    queryKey: ['master', 'parties', 'SUPPLIER'],
    enabled: createOpen,
    queryFn: async ({ signal }) => (await apiRequest<MasterPartyDto[]>('/api/master/parties?type=SUPPLIER', { signal })).data ?? [],
  });

  const purchasesQ = useQuery({
    queryKey: ['operations', 'purchases', 'for-dn'],
    enabled: createOpen && Boolean(form.supplierId),
    queryFn: async ({ signal }) => (await apiRequest<PurchaseDto[]>('/api/operations/purchases', { signal })).data ?? [],
  });

  const createMut = useMutation({
    mutationFn: async () => {
      const taxable = Number(form.taxableAmount);
      const gstRate = Number(form.gstRate);
      if (!form.supplierId) throw new Error('Select a supplier.');
      if (!Number.isFinite(taxable) || taxable <= 0) throw new Error('Taxable amount must be greater than 0.');
      const resolvedReason = form.reasonCode || reasonLookupsQ.data?.[0] || FALLBACK_REASONS[0];
      const tax = Number((taxable * (gstRate / 100)).toFixed(2));
      const total = Number((taxable + tax).toFixed(2));
      const companyGstin = (settings.values['company.gstin'] ?? settings.values['gstin'] ?? '').trim().toUpperCase();
      const supGstin = form.supplierGstin.trim().toUpperCase();
      const isInterState = Boolean(companyGstin.length >= 2 && supGstin.length >= 2 && companyGstin.slice(0, 2) !== supGstin.slice(0, 2));
      const cgst = isInterState ? 0 : Number((tax / 2).toFixed(2));
      const sgst = isInterState ? 0 : Number((tax - cgst).toFixed(2));
      const igst = isInterState ? tax : 0;
      return apiRequest<DebitNoteDto>(`/api/debit-notes?user=${encodeURIComponent(session?.username ?? 'User')}`, {
        method: 'POST',
        body: {
          noteDate: todayBusinessIso(),
          originalBillNo: form.originalBillNo.trim(),
          supplierId: Number(form.supplierId),
          supplierName: form.supplierName,
          supplierGstin: form.supplierGstin,
          reasonCode: resolvedReason,
          taxableAmount: taxable,
          cgstAmount: cgst,
          sgstAmount: sgst,
          igstAmount: igst,
          roundoffAmount: 0,
          totalAmount: total,
          stockReturned: form.stockReturned,
          notes: form.notes.trim(),
          lines: [
            {
              itemDescription: `Debit Note Adjustment: ${resolvedReason}`,
              quantity: 1,
              unitPrice: taxable,
              gstRate,
              taxableValue: taxable,
              cgstAmount: cgst,
              sgstAmount: sgst,
              igstAmount: igst,
              totalLineAmount: total,
            },
          ],
        },
      });
    },
    onSuccess: (res) => {
      setCreateOpen(false);
      void qc.invalidateQueries({ queryKey: ['debit-notes'] });
      pushToast({ tone: res.staged ? 'warning' : 'success', title: res.staged ? 'Staged (HTTP 202)' : `Debit Note Created: ${res.data?.debitNoteNo ?? ''}` });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Create Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const editMut = useMutation({
    mutationFn: async () => {
      if (!editTarget) return;
      const p = new URLSearchParams({ notes: editTarget.notes.trim(), reasonCode: editTarget.reasonCode, user: session?.username ?? 'User' });
      return apiRequest<boolean>(`/api/debit-notes/${editTarget.id}?${p.toString()}`, { method: 'PUT' });
    },
    onSuccess: () => {
      setEditTarget(null);
      void qc.invalidateQueries({ queryKey: ['debit-notes'] });
      pushToast({ tone: 'success', title: 'Debit Note Updated' });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Update Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const cancelMut = useMutation({
    mutationFn: async (id: number) => apiRequest<boolean>(`/api/debit-notes/${id}/cancel?user=${encodeURIComponent(session?.username ?? 'User')}`, { method: 'POST' }),
    onSuccess: (res) => {
      pushToast({ tone: res.staged ? 'warning' : 'success', title: res.staged ? 'Staged (HTTP 202)' : 'Debit Note Cancelled' });
      void qc.invalidateQueries({ queryKey: ['debit-notes'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Cancel Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const delMut = useMutation({
    mutationFn: async (id: number) => apiRequest<boolean>(`/api/debit-notes/${id}?user=${encodeURIComponent(session?.username ?? 'User')}`, { method: 'DELETE' }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Debit Note Deleted' });
      void qc.invalidateQueries({ queryKey: ['debit-notes'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Delete Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const allRows = (query.data ?? []).map((r, i) => ({ ...r, id: r.id ?? i }));
  const distinctReasons = Array.from(new Set([...(reasonLookupsQ.data?.length ? reasonLookupsQ.data : FALLBACK_REASONS), ...allRows.map((r) => r.reasonCode ?? '').filter(Boolean)]));
  const filtered = allRows.filter((r) => {
    if (reasonFilter && (r.reasonCode ?? '').toUpperCase() !== reasonFilter.toUpperCase()) return false;
    const s = search.trim().toLowerCase();
    return !s || `${r.debitNoteNo ?? ''} ${r.originalBillNo ?? ''} ${r.supplierName ?? ''} ${r.reasonCode ?? ''}`.toLowerCase().includes(s);
  });

  const activeRows = allRows.filter((r) => !['CANCELLED', 'DELETED'].includes((r.status ?? '').toUpperCase()));
  const kpis: KpiCardItem[] = [
    { id: 'cnt', label: 'Total Notes', value: String(allRows.length), icon: 'purchase', tone: 'primary', sublabel: 'Current fiscal period' },
    { id: 'val', label: 'Debit Note Value', value: formatInr(activeRows.reduce((s, r) => s + Number(r.totalAmount ?? 0), 0)), icon: 'amount', tone: 'purple', sublabel: 'Total supplier claims' },
    { id: 'itc', label: 'ITC Reversed', value: formatInr(activeRows.reduce((s, r) => s + Number(r.cgstAmount ?? 0) + Number(r.sgstAmount ?? 0) + Number(r.igstAmount ?? 0), 0)), icon: 'tax', tone: 'orange', sublabel: 'Input credit reversed' },
    { id: 'stk', label: 'Returned Items', value: String(activeRows.filter((r) => r.stockReturned).length), icon: 'return', tone: 'success', sublabel: 'Goods returned to supplier' },
  ];

  const columns = useMemo<ColumnDef<DebitNoteDto & { id: number }>[]>(
    () => [
      { accessorKey: 'debitNoteNo', header: 'Debit Note No.', cell: ({ row }) => <ErpButton size="sm" roleVariant="ghost" onClick={() => setInspectedRow(row.original)}><span className="erp-mono erp-fg-orange font-bold">{row.original.debitNoteNo}</span></ErpButton> },
      { accessorKey: 'noteDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.noteDate) },
      { accessorKey: 'supplierName', header: 'Supplier Name' },
      {
        accessorKey: 'originalBillNo',
        header: 'Original Purchase Bill',
        cell: ({ row }) =>
          row.original.originalBillNo ? (
            <ErpButton size="sm" roleVariant="ghost" onClick={() => openDeepLink({ moduleKey: 'PURCHASE', reference: row.original.originalBillNo, source: 'Debit Notes' })}>
              <span className="erp-mono erp-fg-indigo">{row.original.originalBillNo}</span>
            </ErpButton>
          ) : '—',
      },
      { accessorKey: 'reasonCode', header: 'Reason' },
      { accessorKey: 'stockReturned', header: 'Stock Impact', cell: ({ row }) => <StatusBadge status={row.original.stockReturned ? 'Dispatched' : 'Financial'} tone={row.original.stockReturned ? 'success' : 'neutral'} />, meta: { align: 'center' } },
      { accessorKey: 'taxableAmount', header: 'Taxable (₹)', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.taxableAmount ?? 0)}</span>, meta: { align: 'right' } },
      {
        id: 'itc',
        header: 'ITC Reversal (₹)',
        cell: ({ row }) => <span className="erp-mono erp-fg-warning">{formatInr(Number(row.original.cgstAmount ?? 0) + Number(row.original.sgstAmount ?? 0) + Number(row.original.igstAmount ?? 0))}</span>,
        meta: { align: 'right' },
      },
      { accessorKey: 'totalAmount', header: 'Total Amount (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-orange font-bold">{formatInr(row.original.totalAmount ?? 0)}</span>, meta: { align: 'right' } },
      { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'ISSUED'} />, meta: { align: 'center' } },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => {
          const r = row.original;
          const items: ActionMenuItem[] = [
            { id: 'view', label: 'Inspect', icon: 'view', onSelect: () => setInspectedRow(r) },
            { id: 'edit', label: 'Edit Notes / Reason', icon: 'edit', disabled: !canEdit, onSelect: () => setEditTarget({ id: r.id, debitNoteNo: r.debitNoteNo ?? '', notes: r.notes ?? '', reasonCode: r.reasonCode ?? '' }) },
            { id: 'posting', label: 'View Posting Flow', icon: 'ledger', onSelect: () => { if (r.debitNoteNo) setPostingNo(r.debitNoteNo); } },
            { id: 'barcode', label: 'Barcode Label', icon: 'barcode', onSelect: () => setBarcodeNote(r) },
            { id: 'audit', label: 'Audit Trail', icon: 'audit', onSelect: () => setAuditNote(r) },
            { id: 'pdf', label: 'Official PDF', icon: 'pdf', dividerBefore: true, onSelect: () => { if (r.debitNoteNo) setPreviewNo(r.debitNoteNo); } },
            { id: 'excel', label: 'Download Excel', icon: 'excel', onSelect: () => { if (r.debitNoteNo) void downloadOfficialDocument('DEBIT_NOTE', r.debitNoteNo, 'XLSX'); } },
            { id: 'email', label: 'Send Email', icon: 'email', onSelect: () => setEmailNote(r) },
            { id: 'wa', label: 'Send WhatsApp', icon: 'whatsapp', onSelect: () => setWaNote(r) },
            { id: 'cancel', label: 'Cancel Note', icon: 'cancel', dividerBefore: true, disabled: !canEdit || (r.status ?? '').toUpperCase() === 'CANCELLED', onSelect: () => { if (window.confirm(`Cancel Debit Note ${r.debitNoteNo ?? r.id}?`)) cancelMut.mutate(r.id); } },
            { id: 'del', label: 'Delete Note', icon: 'delete', disabled: !canDelete, onSelect: () => { if (window.confirm(`Delete Debit Note ${r.debitNoteNo ?? r.id}?`)) delMut.mutate(r.id); } },
          ];
          return <ActionMenu items={items} />;
        },
        meta: { align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canEdit, canDelete]
  );

  const det = detailQ.data ?? inspectedRow;
  const gstRates = gstLookupsQ.data?.length ? gstLookupsQ.data : [...FALLBACK_GST_RATES];

  if (activeTab === 'RETURNS') {
    return (
      <div className="space-y-3">
        <div className="flex gap-2">
          <ErpButton size="sm" roleVariant="secondary" icon="purchase" onClick={() => setActiveTab('NOTES')}>Issued Debit Notes</ErpButton>
          <ErpButton size="sm" roleVariant="primary" icon="return" onClick={() => setActiveTab('RETURNS')}>Return Approvals</ErpButton>
        </div>
        <PurchaseReturnsPage />
      </div>
    );
  }

  return (
    <>
      <RegisterPageTemplate
        title="Purchase Return & Debit Notes"
        subtitle="Manage purchase returns, supplier rate adjustments, and GST input tax credit reversals"
        icon="purchase"
        actions={
          <div className="flex flex-wrap gap-2">
            <ErpButton size="sm" roleVariant="create" icon="create" disabled={!canCreate} onClick={() => setCreateOpen(true)}>New Return / Debit Note</ErpButton>
            <ExportMenu onExportExcel={() => triggerCsvDownload('debit-notes.csv', ['Debit Note #', 'Date', 'Supplier', 'Bill Ref', 'Total'], filtered.map((d) => [d.debitNoteNo, d.noteDate ?? '', d.supplierName ?? '', d.originalBillNo ?? '', d.totalAmount ?? 0]))} />
            <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void query.refetch()}>Refresh</ErpButton>
          </div>
        }
        kpis={<KpiCardRow items={kpis} />}
        filters={
          <div className="space-y-2">
            <div className="flex gap-2">
              <ErpButton size="sm" roleVariant="primary" icon="purchase" onClick={() => setActiveTab('NOTES')}>Issued Debit Notes</ErpButton>
              <ErpButton size="sm" roleVariant="secondary" icon="return" onClick={() => setActiveTab('RETURNS')}>Return Approvals</ErpButton>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <ErpInput placeholder="Search debit notes, supplier, purchase bill number..." value={search} onChange={(e) => setSearch(e.target.value)} />
              <ErpSelect value={reasonFilter} onChange={(e) => setReasonFilter(e.target.value)}>
                <option value="">All Reasons</option>
                {distinctReasons.map((r) => <option key={r} value={r}>{r}</option>)}
              </ErpSelect>
            </div>
          </div>
        }
        table={<ErpDataTable data={filtered} columns={columns} isLoading={query.isLoading} onRowClick={(r) => setInspectedRow(r)} emptyMessage="No Debit Notes found." />}
      />

      {det ? (
        <DocumentInspectionModal
          open
          docNumber={det.debitNoteNo ?? ''}
          partyName={`${det.supplierName ?? '—'}${det.supplierGstin ? ` • ${det.supplierGstin}` : ''}`}
          status={det.status ?? 'ISSUED'}
          overviewCards={[
            { label: 'Taxable Amount', value: formatInr(det.taxableAmount ?? 0), tone: 'primary', icon: 'amount' },
            { label: 'CGST + SGST', value: formatInr(Number(det.cgstAmount ?? 0) + Number(det.sgstAmount ?? 0)), tone: 'warning', icon: 'tax' },
            { label: 'IGST Reversal', value: formatInr(det.igstAmount ?? 0), tone: 'info', icon: 'tax' },
            { label: 'Total Claim', value: formatInr(det.totalAmount ?? 0), tone: 'orange', icon: 'purchase' },
          ]}
          tabs={[
            { id: 'ref', label: 'Document Reference', icon: 'purchase', content: <div className="erp-card p-3 text-xs space-y-1"><div>Date: {formatBusinessDate(det.noteDate)}</div><div>Original Bill: {det.originalBillNo || '—'}</div><div>Reason: {det.reasonCode || '—'}</div><div>Stock Dispatched: {det.stockReturned ? 'Yes' : 'No'}</div><div>Notes: {det.notes || '—'}</div></div> },
            { id: 'lines', label: `Lines (${det.lines?.length ?? 0})`, icon: 'item', content: <div className="space-y-2 text-xs">{(det.lines ?? []).map((l, i) => <div key={i} className="erp-card p-2.5 flex justify-between"><span>{l.itemDescription || l.itemCode}</span><strong className="erp-mono erp-fg-orange">{formatInr(l.totalLineAmount ?? 0)}</strong></div>)}</div> },
            { id: 'tax', label: 'ITC Breakdown', icon: 'tax', content: <div className="erp-card p-3 text-xs space-y-1"><div>CGST Reversal: {formatInr(det.cgstAmount ?? 0)}</div><div>SGST Reversal: {formatInr(det.sgstAmount ?? 0)}</div><div>IGST Reversal: {formatInr(det.igstAmount ?? 0)}</div></div> },
          ]}
          dockActions={[
            { id: 'posting', label: 'View Posting Flow', icon: 'ledger', roleVariant: 'primary', onClick: () => { if (det.debitNoteNo) setPostingNo(det.debitNoteNo); } },
            { id: 'barcode', label: 'Barcode Label', icon: 'barcode', roleVariant: 'secondary', onClick: () => setBarcodeNote(det) },
            { id: 'em', label: 'Email', icon: 'email', roleVariant: 'comms', onClick: () => setEmailNote(det) },
            { id: 'wa', label: 'WhatsApp', icon: 'whatsapp', roleVariant: 'save', onClick: () => setWaNote(det) },
            { id: 'audit', label: 'Audit Trail', icon: 'audit', roleVariant: 'secondary', onClick: () => setAuditNote(det) },
            { id: 'eway', label: 'E-Way Bill Center', icon: 'challan', roleVariant: 'secondary', onClick: () => openDeepLink({ moduleKey: 'COMPLIANCE', reference: det.debitNoteNo ?? '', source: 'Debit Note Inspector' }) },
            { id: 'close', label: 'Close', icon: 'cancel', roleVariant: 'ghost', onClick: () => setInspectedRow(null) },
          ]}
          onClose={() => setInspectedRow(null)}
        />
      ) : null}

      <ModalFrame open={createOpen} size="lg" title="New Return / Debit Note" icon="purchase" onClose={() => setCreateOpen(false)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); createMut.mutate(); }}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Supplier" required htmlFor="dn-sup">
              <ErpSelect id="dn-sup" value={form.supplierId} onChange={(e) => {
                const s = (suppliersQ.data ?? []).find((x) => String(x.id) === e.target.value);
                setForm((p) => ({ ...p, supplierId: e.target.value, supplierName: s?.name ?? '', supplierGstin: s?.gstin ?? '' }));
              }}>
                <option value="">Select Supplier...</option>
                {(suppliersQ.data ?? []).map((s) => <option key={s.id} value={String(s.id)}>{s.partyCode} — {s.name}</option>)}
              </ErpSelect>
            </FormField>
            <FormField label="Original Purchase Bill" htmlFor="dn-bill">
              <ErpSelect id="dn-bill" value={form.originalBillNo} onChange={(e) => setForm((p) => ({ ...p, originalBillNo: e.target.value }))}>
                <option value="">Optional...</option>
                {(purchasesQ.data ?? []).filter((p) => String(p.supplier?.id ?? '') === form.supplierId).map((p) => <option key={p.id} value={p.invoiceNo}>{p.invoiceNo}</option>)}
              </ErpSelect>
            </FormField>
            <FormField label="Reason" required htmlFor="dn-rsn">
              <ErpSelect id="dn-rsn" value={form.reasonCode} onChange={(e) => setForm((p) => ({ ...p, reasonCode: e.target.value }))}>
                <option value="">Select Reason...</option>
                {distinctReasons.map((r) => <option key={r} value={r}>{r}</option>)}
              </ErpSelect>
            </FormField>
            <FormField label="Taxable Amount (₹)" required htmlFor="dn-taxable"><ErpInput id="dn-taxable" type="number" step="0.01" value={form.taxableAmount} onChange={(e) => setForm((p) => ({ ...p, taxableAmount: e.target.value }))} /></FormField>
            <FormField label="GST %" htmlFor="dn-gst"><ErpSelect id="dn-gst" value={form.gstRate} onChange={(e) => setForm((p) => ({ ...p, gstRate: e.target.value }))}>{gstRates.map((g) => <option key={g} value={g}>{g}%</option>)}</ErpSelect></FormField>
            <FormField label="Stock Impact" htmlFor="dn-stk"><ErpButton size="sm" roleVariant={form.stockReturned ? 'primary' : 'secondary'} onClick={() => setForm((p) => ({ ...p, stockReturned: !p.stockReturned }))}>{form.stockReturned ? 'Goods Returned (Stock Out)' : 'Financial Adjustment Only'}</ErpButton></FormField>
          </div>
          <FormField label="Notes" htmlFor="dn-notes"><ErpTextarea id="dn-notes" rows={2} value={form.notes} onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))} /></FormField>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setCreateOpen(false)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="save" disabled={createMut.isPending}>Create Debit Note</ErpButton></div>
        </form>
      </ModalFrame>

      <ModalFrame open={Boolean(editTarget)} title={`Edit Debit Note — ${editTarget?.debitNoteNo ?? ''}`} icon="edit" onClose={() => setEditTarget(null)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); editMut.mutate(); }}>
          <FormField label="Reason" htmlFor="ed-dn-r"><ErpSelect id="ed-dn-r" value={editTarget?.reasonCode ?? ''} onChange={(e) => setEditTarget((p) => (p ? { ...p, reasonCode: e.target.value } : null))}>{distinctReasons.map((r) => <option key={r} value={r}>{r}</option>)}</ErpSelect></FormField>
          <FormField label="Notes" htmlFor="ed-dn-n"><ErpTextarea id="ed-dn-n" rows={3} value={editTarget?.notes ?? ''} onChange={(e) => setEditTarget((p) => (p ? { ...p, notes: e.target.value } : null))} /></FormField>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setEditTarget(null)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="save" disabled={editMut.isPending}>Save Changes</ErpButton></div>
        </form>
      </ModalFrame>

      {barcodeNote?.debitNoteNo ? <DispatchBarcodeModal open docNumber={barcodeNote.debitNoteNo} partyName={barcodeNote.supplierName} onClose={() => setBarcodeNote(null)} /> : null}
      <AuditTimelineDrawer
        open={Boolean(auditNote)}
        title={`Audit Trail — ${auditNote?.debitNoteNo ?? ''}`}
        entries={(auditQ.data ?? []).map((a, i) => ({
          id: String(a.id ?? i),
          action: a.action ?? 'ACTIVITY',
          actor: a.userName ?? 'System',
          timestamp: a.createdAt ?? '',
          changes: [{ field: 'Detail', before: '', after: a.detail ?? '' }],
        }))}
        onClose={() => setAuditNote(null)}
      />
      {previewNo ? <OfficialDocPreviewModal open type="DEBIT_NOTE" docNumber={previewNo} onClose={() => setPreviewNo(null)} /> : null}
      {postingNo ? <PostingFlowModal open docType="DEBIT_NOTE" docNo={postingNo} onClose={() => setPostingNo(null)} /> : null}
      {emailNote?.debitNoteNo ? (
        <EmailDispatchModal
          open
          entityType="DEBIT_NOTE"
          renderType="DEBIT_NOTE"
          entityId={emailNote.id ?? 0}
          referenceNo={emailNote.debitNoteNo}
          defaultRecipient={(suppliersQ.data ?? []).find((s) => s.id === emailNote.supplierId)?.email ?? ''}
          defaultSubject={`Debit Note ${emailNote.debitNoteNo} — ${settings.companyName}`}
          defaultBody={`Dear ${emailNote.supplierName || 'Supplier'},\n\nPlease find attached Debit Note ${emailNote.debitNoteNo} for ${formatInr(emailNote.totalAmount ?? 0)}.\n\nRegards,\n${settings.companyName}`}
          onSent={() => void qc.invalidateQueries({ queryKey: ['debit-notes'] })}
          onClose={() => setEmailNote(null)}
        />
      ) : null}
      {waNote?.debitNoteNo ? (
        <WhatsappDispatchModal
          open
          documentType="DEBIT_NOTE"
          documentNumber={waNote.debitNoteNo}
          documentId={waNote.id ?? 0}
          defaultPhone={(suppliersQ.data ?? []).find((s) => s.id === waNote.supplierId)?.phone ?? ''}
          defaultMessage={`Debit Note ${waNote.debitNoteNo} from ${settings.companyName} for ${formatInr(waNote.totalAmount ?? 0)}.`}
          rowVersion={waNote.rowVersion ?? 0}
          onSent={() => void qc.invalidateQueries({ queryKey: ['debit-notes'] })}
          onClose={() => setWaNote(null)}
        />
      ) : null}
    </>
  );
}
