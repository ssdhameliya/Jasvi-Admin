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
import type { CreditNoteDto, MasterPartyDto } from '../../core/api/salesTypes';
import { useAuth } from '../../core/auth/permissions';
import { formatBusinessDate, formatInr } from '../../core/clock/businessClock';
import { downloadOfficialDocument } from '../../core/documents/officialDocs';
import { DispatchBarcodeModal, EmailDispatchModal, OfficialDocPreviewModal, WhatsappDispatchModal } from './components/SalesDialogs';

export function CreditNotesPage() {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [inspected, setInspected] = useState<CreditNoteDto | null>(null);
  const [editNote, setEditNote] = useState<CreditNoteDto | null>(null);
  const [previewNo, setPreviewNo] = useState<string | null>(null);
  const [emailNote, setEmailNote] = useState<CreditNoteDto | null>(null);
  const [waNote, setWaNote] = useState<CreditNoteDto | null>(null);
  const [barcodeNote, setBarcodeNote] = useState<CreditNoteDto | null>(null);

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { hasPermission, isAdmin } = useAuth();
  const canCreate = isAdmin || hasPermission('SALES.CREATE') || hasPermission('CREDIT_NOTE.CREATE');
  const canEdit = isAdmin || hasPermission('SALES.EDIT') || hasPermission('CREDIT_NOTE.EDIT');
  const canDelete = isAdmin || hasPermission('SALES.DELETE') || hasPermission('CREDIT_NOTE.DELETE');

  const query = useQuery({
    queryKey: ['credit-notes'],
    queryFn: async ({ signal }) => (await apiRequest<CreditNoteDto[]>('/api/credit-notes', { signal })).data ?? [],
  });

  const customersQ = useQuery({
    queryKey: ['master', 'parties', 'CUSTOMER'],
    enabled: Boolean(editNote),
    queryFn: async ({ signal }) => (await apiRequest<MasterPartyDto[]>('/api/master/parties?type=CUSTOMER', { signal })).data ?? [],
  });

  const saveMut = useMutation({
    mutationFn: async (n: CreditNoteDto) =>
      apiRequest<CreditNoteDto>(n.id ? `/api/credit-notes/${n.id}` : '/api/credit-notes', {
        method: n.id ? 'PUT' : 'POST',
        body: {
          ...n,
          taxableAmount: Number(n.taxableAmount ?? 0),
          cgstAmount: Number(n.cgstAmount ?? 0),
          sgstAmount: Number(n.sgstAmount ?? 0),
          igstAmount: Number(n.igstAmount ?? 0),
          roundoffAmount: Number(n.roundoffAmount ?? 0),
          totalAmount: Number(n.taxableAmount ?? 0) + Number(n.cgstAmount ?? 0) + Number(n.sgstAmount ?? 0) + Number(n.igstAmount ?? 0) + Number(n.roundoffAmount ?? 0),
          stockReturned: Boolean(n.stockReturned),
        },
      }),
    onSuccess: (res) => {
      pushToast({ tone: res.staged ? 'warning' : 'success', title: res.staged ? 'Staged (HTTP 202)' : 'Credit Note Saved' });
      setEditNote(null);
      void qc.invalidateQueries({ queryKey: ['credit-notes'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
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
    mutationFn: async (id: number) => apiRequest(`/api/credit-notes/${id}`, { method: 'DELETE' }),
    onSuccess: (res) => {
      pushToast({ tone: res.staged ? 'warning' : 'success', title: res.staged ? 'Staged (HTTP 202)' : 'Credit Note Deleted' });
      void qc.invalidateQueries({ queryKey: ['credit-notes'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Delete Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const allRows = query.data ?? [];
  const filtered = allRows.filter((r) => {
    const up = (r.status ?? '').toUpperCase();
    if (statusFilter && up !== statusFilter) return false;
    const s = search.trim().toLowerCase();
    return !s || `${r.creditNoteNo ?? ''} ${r.originalInvoiceNo ?? ''} ${r.partyName ?? ''} ${r.reasonCode ?? ''}`.toLowerCase().includes(s);
  });

  const activeTotal = allRows.filter((r) => (r.status ?? '').toUpperCase() !== 'CANCELLED').reduce((s, r) => s + Number(r.totalAmount ?? 0), 0);
  const kpis: KpiCardItem[] = [
    { id: 'cnt', label: 'Total Notes', value: String(allRows.length), icon: 'sales', tone: 'primary' },
    { id: 'val', label: 'Active Credit Value', value: formatInr(activeTotal), icon: 'amount', tone: 'warning' },
    { id: 'stk', label: 'Stock Returned', value: String(allRows.filter((r) => r.stockReturned).length), icon: 'return', tone: 'success' },
    { id: 'can', label: 'Cancelled', value: String(allRows.filter((r) => (r.status ?? '').toUpperCase() === 'CANCELLED').length), icon: 'cancel', tone: 'danger' },
  ];

  const columns = useMemo<ColumnDef<CreditNoteDto & { id: number }>[]>(
    () => [
      { accessorKey: 'creditNoteNo', header: 'Credit Note #', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.creditNoteNo}</span>, meta: { widthPercent: 15 } },
      { accessorKey: 'noteDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.noteDate), meta: { widthPercent: 10 } },
      { accessorKey: 'originalInvoiceNo', header: 'Original Invoice', cell: ({ row }) => <span className="erp-mono erp-fg-indigo">{row.original.originalInvoiceNo || '—'}</span>, meta: { widthPercent: 14 } },
      { accessorKey: 'partyName', header: 'Customer', meta: { widthPercent: 18 } },
      { accessorKey: 'reasonCode', header: 'Reason', meta: { widthPercent: 11 } },
      { accessorKey: 'stockReturned', header: 'Stock', cell: ({ row }) => <StatusBadge status={row.original.stockReturned ? 'YES' : 'NO'} tone={row.original.stockReturned ? 'success' : 'neutral'} />, meta: { widthPercent: 7, align: 'center' } },
      { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'ACTIVE'} />, meta: { widthPercent: 9, align: 'center' } },
      { accessorKey: 'totalAmount', header: 'Total', cell: ({ row }) => <span className="erp-mono erp-fg-warning font-bold">{formatInr(row.original.totalAmount ?? 0)}</span>, meta: { widthPercent: 9, align: 'right' } },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => {
          const isCancelled = (row.original.status ?? '').toUpperCase() === 'CANCELLED';
          const items: ActionMenuItem[] = [
            { id: 'view', label: 'View / Inspect', icon: 'view', onSelect: () => setInspected(row.original) },
            ...(canEdit && !isCancelled ? [{ id: 'edit', label: 'Edit Note', icon: 'edit' as const, onSelect: () => setEditNote(row.original) }] : []),
            { id: 'pdf', label: 'View / Print PDF', icon: 'pdf', dividerBefore: true, onSelect: () => setPreviewNo(row.original.creditNoteNo ?? '') },
            { id: 'xlsx', label: 'Download Excel', icon: 'excel', onSelect: () => void downloadOfficialDocument('CREDIT_NOTE', row.original.creditNoteNo ?? '', 'XLSX').catch((e) => pushToast({ tone: 'danger', title: 'Excel Failed', body: String(e) })) },
            { id: 'bc', label: 'Print Barcode', icon: 'barcode', onSelect: () => setBarcodeNote(row.original) },
            { id: 'em', label: 'Send Email', icon: 'email', dividerBefore: true, onSelect: () => setEmailNote(row.original) },
            { id: 'wa', label: 'Send WhatsApp', icon: 'whatsapp', onSelect: () => setWaNote(row.original) },
            ...(canEdit && !isCancelled ? [{ id: 'cancel', label: 'Cancel Note', icon: 'cancel' as const, dividerBefore: true, onSelect: () => cancelMut.mutate(row.original.id) }] : []),
            ...(canDelete ? [{ id: 'del', label: 'Delete Note', icon: 'delete' as const, onSelect: () => delMut.mutate(row.original.id) }] : []),
          ];
          return <ActionMenu items={items} />;
        },
        meta: { widthPercent: 7, align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canEdit, canDelete]
  );

  return (
    <>
      <RegisterPageTemplate
        title="Credit Note Register"
        subtitle="Full CreditDebitNoteDtos CRUD, GST breakdown, stock flag, GL link & RBAC"
        icon="sales"
        actions={
          <div className="flex gap-2">
            {canCreate ? (
              <ErpButton roleVariant="create" size="sm" icon="create" onClick={() => setEditNote({ noteDate: new Date().toISOString().slice(0, 10), reasonCode: 'SALES_RETURN', stockReturned: false, taxableAmount: 0, cgstAmount: 0, sgstAmount: 0, igstAmount: 0, roundoffAmount: 0, lines: [] })}>
                New Credit Note
              </ErpButton>
            ) : null}
            <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void query.refetch()}>Refresh</ErpButton>
          </div>
        }
        kpis={<KpiCardRow items={kpis} />}
        filters={
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <ErpInput placeholder="Search credit note #, invoice, customer, reason..." value={search} onChange={(e) => setSearch(e.target.value)} />
            <ErpSelect value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">All Statuses</option>
              <option value="ISSUED">ISSUED</option>
              <option value="ACTIVE">ACTIVE</option>
              <option value="CANCELLED">CANCELLED</option>
            </ErpSelect>
          </div>
        }
        table={<ErpDataTable data={filtered.map((r, i) => ({ ...r, id: r.id ?? i }))} columns={columns} onRowClick={(r) => setInspected(r)} emptyMessage={query.isLoading ? 'Loading credit notes...' : 'No credit notes found.'} />}
      />

      <ModalFrame open={Boolean(inspected)} size="lg" title={`Credit Note — ${inspected?.creditNoteNo ?? ''}`} icon="view" onClose={() => setInspected(null)}>
        {inspected ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Original Invoice</div><strong className="erp-mono">{inspected.originalInvoiceNo || '—'}</strong></div>
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Taxable</div><strong className="erp-mono">{formatInr(inspected.taxableAmount ?? 0)}</strong></div>
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">GST (C+S+I)</div><strong className="erp-mono erp-fg-warning">{formatInr(Number(inspected.cgstAmount ?? 0) + Number(inspected.sgstAmount ?? 0) + Number(inspected.igstAmount ?? 0))}</strong></div>
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Total</div><strong className="erp-mono erp-fg-success">{formatInr(inspected.totalAmount ?? 0)}</strong></div>
            </div>
            <div className="erp-card p-2.5">Customer: <strong>{inspected.partyName}</strong> ({inspected.partyGstin || '—'}) • GL Entry: <strong className="erp-mono">{inspected.glEntryId ?? '—'}</strong> • Stock Returned: <strong>{inspected.stockReturned ? 'Yes' : 'No'}</strong></div>
            {(inspected.lines ?? []).map((l, i) => (
              <div key={String(l.id ?? i)} className="erp-card p-2 flex justify-between"><span>{l.itemDescription ?? l.itemCode} • Qty {l.quantity}</span><strong className="erp-mono">{formatInr(l.totalLineAmount ?? 0)}</strong></div>
            ))}
          </div>
        ) : null}
      </ModalFrame>

      <ModalFrame open={Boolean(editNote)} size="lg" title={editNote?.id ? `Edit Credit Note ${editNote.creditNoteNo}` : 'Create Credit Note'} icon="sales" onClose={() => setEditNote(null)}>
        {editNote ? (
          <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); saveMut.mutate(editNote); }}>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <FormField label="Date" icon="calendar" required htmlFor="cn-dt"><ErpDatePicker id="cn-dt" value={editNote.noteDate ?? ''} onChange={(v) => setEditNote((p) => (p ? { ...p, noteDate: v } : p))} /></FormField>
              <FormField label="Original Invoice #" icon="sales" htmlFor="cn-inv"><ErpInput id="cn-inv" value={editNote.originalInvoiceNo ?? ''} onChange={(e) => setEditNote((p) => (p ? { ...p, originalInvoiceNo: e.target.value } : p))} /></FormField>
              <FormField label="Customer" icon="customer" required htmlFor="cn-cust">
                <ErpSelect id="cn-cust" value={editNote.partyId ? String(editNote.partyId) : ''} onChange={(e) => {
                  const found = (customersQ.data ?? []).find((c) => String(c.id) === e.target.value);
                  setEditNote((p) => (p ? { ...p, partyId: found?.id ?? null, partyName: found?.name ?? '', partyGstin: found?.gstin ?? '' } : p));
                }}>
                  <option value="">Select Customer...</option>
                  {(customersQ.data ?? []).map((c) => <option key={c.id} value={String(c.id)}>{c.name}</option>)}
                </ErpSelect>
              </FormField>
              <FormField label="Reason Code" htmlFor="cn-rsn">
                <ErpSelect id="cn-rsn" value={editNote.reasonCode ?? 'SALES_RETURN'} onChange={(e) => setEditNote((p) => (p ? { ...p, reasonCode: e.target.value } : p))}>
                  <option value="SALES_RETURN">Sales Return</option><option value="POST_SALE_DISCOUNT">Post-Sale Discount</option><option value="RATE_DIFFERENCE">Rate Difference</option><option value="DEFICIENCY">Deficiency</option>
                </ErpSelect>
              </FormField>
              <FormField label="Taxable ₹" htmlFor="cn-tax"><ErpInput id="cn-tax" type="number" step="0.01" value={String(editNote.taxableAmount ?? 0)} onChange={(e) => setEditNote((p) => (p ? { ...p, taxableAmount: Number(e.target.value) || 0 } : p))} /></FormField>
              <FormField label="CGST ₹" htmlFor="cn-cg"><ErpInput id="cn-cg" type="number" step="0.01" value={String(editNote.cgstAmount ?? 0)} onChange={(e) => setEditNote((p) => (p ? { ...p, cgstAmount: Number(e.target.value) || 0 } : p))} /></FormField>
              <FormField label="SGST ₹" htmlFor="cn-sg"><ErpInput id="cn-sg" type="number" step="0.01" value={String(editNote.sgstAmount ?? 0)} onChange={(e) => setEditNote((p) => (p ? { ...p, sgstAmount: Number(e.target.value) || 0 } : p))} /></FormField>
              <FormField label="IGST ₹" htmlFor="cn-ig"><ErpInput id="cn-ig" type="number" step="0.01" value={String(editNote.igstAmount ?? 0)} onChange={(e) => setEditNote((p) => (p ? { ...p, igstAmount: Number(e.target.value) || 0 } : p))} /></FormField>
              <FormField label="Stock Returned" htmlFor="cn-sr">
                <ErpSelect id="cn-sr" value={editNote.stockReturned ? 'YES' : 'NO'} onChange={(e) => setEditNote((p) => (p ? { ...p, stockReturned: e.target.value === 'YES' } : p))}>
                  <option value="NO">No</option><option value="YES">Yes</option>
                </ErpSelect>
              </FormField>
            </div>
            <FormField label="Notes" htmlFor="cn-nt"><ErpTextarea id="cn-nt" rows={2} value={editNote.notes ?? ''} onChange={(e) => setEditNote((p) => (p ? { ...p, notes: e.target.value } : p))} /></FormField>
            <div className="flex justify-end gap-2">
              <ErpButton roleVariant="ghost" onClick={() => setEditNote(null)}>Cancel</ErpButton>
              <ErpButton type="submit" roleVariant="save" disabled={saveMut.isPending}>Save Credit Note</ErpButton>
            </div>
          </form>
        ) : null}
      </ModalFrame>

      {previewNo ? <OfficialDocPreviewModal open onClose={() => setPreviewNo(null)} type="CREDIT_NOTE" docNumber={previewNo} /> : null}
      {emailNote ? <EmailDispatchModal open onClose={() => setEmailNote(null)} entityType="CREDIT_NOTE" entityId={emailNote.id ?? 0} referenceNo={emailNote.creditNoteNo ?? ''} defaultSubject={`Credit Note ${emailNote.creditNoteNo}`} defaultBody={`Please find attached Credit Note ${emailNote.creditNoteNo} for ${formatInr(emailNote.totalAmount ?? 0)}.`} renderType="CREDIT_NOTE" /> : null}
      {waNote ? <WhatsappDispatchModal open onClose={() => setWaNote(null)} documentType="CREDIT_NOTE" documentNumber={waNote.creditNoteNo ?? ''} documentId={waNote.id ?? 0} defaultMessage={`Credit Note ${waNote.creditNoteNo} for ${formatInr(waNote.totalAmount ?? 0)}.`} rowVersion={waNote.rowVersion ?? 0} /> : null}
      {barcodeNote ? <DispatchBarcodeModal open onClose={() => setBarcodeNote(null)} docNumber={barcodeNote.creditNoteNo ?? ''} partyName={barcodeNote.partyName} /> : null}
    </>
  );
}
