import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu, type ActionMenuItem } from '../../components/erp/ActionMenu';
import {
  ErpButton,
  ErpDatePicker,
  ErpInput,
  ErpSelect,
  ErpTextarea,
  ErpToggleSwitch,
  FormField,
  StatusBadge,
} from '../../components/erp/ErpControls';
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
import { triggerCsvDownload, triggerXlsxDownload } from '../../core/export/exportCsv';
import { openPrintableRegisterPdf, recordDownloadTransfer } from '../../core/export/exportRegister';
import { useLookupValues } from '../../core/lookups/useLookups';
import { SalesReturnsPage } from './SalesReturnsPage';
import { DispatchBarcodeModal, EmailDispatchModal, OfficialDocPreviewModal, WhatsappDispatchModal } from './components/SalesDialogs';
import { PostingFlowModal } from './components/PostingFlowModal';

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

function getReasonGuidance(reason: string): string {
  const r = reason.trim().toUpperCase();
  if (!r) return 'Select a reason to preview GL double-entry, inventory restock, and GSTR-1 Table 9B impact.';
  if (r.includes('RATE DIFF') || r.includes('PRICE') || r.includes('OVER BILL') || r.includes('TAX RATE')) {
    return 'Price / Rate Difference: ZERO stock movement. Reverses excess invoice revenue & output GST in GSTR-1 Table 9B.';
  }
  if (r.includes('DISCOUNT') || r.includes('REBATE') || r.includes('INCENTIVE') || r.includes('GOODWILL')) {
    return 'Commercial Rebate (CGST Sec 15(3)(b)): ZERO stock movement. Posts Discount Allowed vs Debtors; verify whether GST reversal applies.';
  }
  return 'Physical Goods Return: Increases warehouse stock at original valuation, reverses sales revenue, and reduces output GST in GSTR-1 Table 9B.';
}

interface DraftLine {
  itemDescription: string;
  hsnSac: string;
  quantity: string;
  unitPrice: string;
  gstRate: string;
}

const emptyLine = (defaultGst = ''): DraftLine => ({
  itemDescription: '',
  hsnSac: '',
  quantity: '1',
  unitPrice: '',
  gstRate: defaultGst,
});

export function CreditNotesPage() {
  const [activeTab, setActiveTab] = useState<'NOTES' | 'RETURNS'>('NOTES');
  const [search, setSearch] = useState('');
  const [reasonFilter, setReasonFilter] = useState('');
  const [inspectedRow, setInspectedRow] = useState<CreditNoteDto | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({
    noteDate: todayBusinessIso(),
    partyId: '',
    partyName: '',
    partyGstin: '',
    originalInvoiceNo: '',
    reasonCode: '',
    stockReturned: true,
    notes: '',
  });
  const [draftLines, setDraftLines] = useState<DraftLine[]>([emptyLine('')]);
  const [createConfirmOpen, setCreateConfirmOpen] = useState(false);

  const [editTarget, setEditTarget] = useState<{ id: number; creditNoteNo: string; reasonCode: string; notes: string } | null>(null);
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
  const lookupReasons = useMemo(() => reasonLookupsQ.data ?? [], [reasonLookupsQ.data]);
  const gstRates = useMemo(() => gstLookupsQ.data ?? [], [gstLookupsQ.data]);
  const { pending, consumeForView, openDeepLink } = useDeepLink();

  const query = useQuery({
    queryKey: ['credit-notes'],
    queryFn: async ({ signal }) => (await apiRequest<CreditNoteDto[]>('/api/credit-notes', { signal })).data ?? [],
  });

  useEffect(() => {
    const dl = consumeForView('credit-notes');
    if (dl?.reference) {
      setActiveTab('NOTES');
      setSearch(dl.reference);
    }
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
    } catch { /* fallback 0 */ }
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

  const lineSummary = useMemo(() => {
    let taxable = 0;
    let tax = 0;
    for (const l of draftLines) {
      const q = Number(l.quantity) || 0;
      const p = Number(l.unitPrice) || 0;
      const r = Number(l.gstRate) || 0;
      const lt = q * p;
      taxable += lt;
      tax += (lt * r) / 100;
    }
    return {
      taxable: Number(taxable.toFixed(2)),
      tax: Number(tax.toFixed(2)),
      total: Number((taxable + tax).toFixed(2)),
    };
  }, [draftLines]);

  const createMut = useMutation({
    mutationFn: async () => {
      if (!createForm.partyId) throw new Error('Select a customer.');
      if (!createForm.reasonCode.trim()) throw new Error('Select or enter a credit note reason.');
      const lines = draftLines.map((l) => {
        const qty = Number(l.quantity);
        const unitPrice = Number(l.unitPrice);
        const gstRate = Number(l.gstRate);
        if (!Number.isFinite(qty) || qty <= 0) throw new Error('Line quantity must be greater than 0.');
        if (!Number.isFinite(unitPrice) || unitPrice <= 0) throw new Error('Line unit price must be greater than 0.');
        if (!Number.isFinite(gstRate) || gstRate < 0 || gstRate > 100) throw new Error('GST % must be between 0 and 100.');
        const tv = Number((qty * unitPrice).toFixed(2));
        const tx = Number(((tv * gstRate) / 100).toFixed(2));
        return {
          itemDescription: l.itemDescription.trim() || `Credit Note Adjustment: ${createForm.reasonCode.trim()}`,
          hsnSac: l.hsnSac.trim() || undefined,
          quantity: qty,
          unitPrice,
          gstRate,
          taxableValue: tv,
          // Server CreditDebitNoteService.java:185-212 automatically computes CGST+SGST vs IGST when 0 is sent
          cgstAmount: 0,
          sgstAmount: 0,
          igstAmount: 0,
          totalLineAmount: Number((tv + tx).toFixed(2)),
        };
      });
      if (lines.length === 0) throw new Error('Add at least one line item.');
      return apiRequest<CreditNoteDto>('/api/credit-notes', {
        method: 'POST',
        body: {
          noteDate: createForm.noteDate || todayBusinessIso(),
          originalInvoiceNo: createForm.originalInvoiceNo.trim(),
          partyId: Number(createForm.partyId),
          partyName: createForm.partyName,
          partyGstin: createForm.partyGstin,
          reasonCode: createForm.reasonCode.trim(),
          taxableAmount: lineSummary.taxable,
          cgstAmount: 0,
          sgstAmount: 0,
          igstAmount: 0,
          roundoffAmount: 0,
          totalAmount: lineSummary.total,
          stockReturned: createForm.stockReturned,
          notes: createForm.notes.trim(),
          lines,
        },
      });
    },
    onSuccess: (res) => {
      setCreateConfirmOpen(false);
      setCreateOpen(false);
      void qc.invalidateQueries({ queryKey: ['credit-notes'] });
      if (res.staged) return; // Global httpClient displays Maker/Checker toast
      pushToast({ tone: 'success', title: 'Credit Note Created', body: res.data?.creditNoteNo });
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
      if (res.staged) return; // Global httpClient displays Maker/Checker toast (no duplicate warning)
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
      if (res.staged) return; // Global httpClient displays Maker/Checker toast (no duplicate warning)
      if (res.data === false || (typeof res.data === 'object' && res.data?.success === false)) {
        pushToast({ tone: 'warning', title: 'Not Deleted', body: 'Credit note could not be deleted.' });
        return;
      }
      pushToast({ tone: 'success', title: 'Credit Note Deleted' });
      void qc.invalidateQueries({ queryKey: ['credit-notes'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Delete Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const allRows = useMemo(() => query.data ?? [], [query.data]);
  const distinctReasons = useMemo(
    () => Array.from(new Set([...lookupReasons, ...allRows.map((r) => r.reasonCode ?? '').filter(Boolean)])),
    [lookupReasons, allRows]
  );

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
            { id: 'view', label: 'View Note', icon: 'view', onSelect: () => setInspectedRow(row.original) },
            ...(canEdit && !isLocked ? [{ id: 'edit', label: 'Edit Note', icon: 'edit' as const, onSelect: () => { setReverseMode(false); setReverseConfirm(''); setEditTarget({ id: row.original.id ?? 0, creditNoteNo: row.original.creditNoteNo ?? '', reasonCode: row.original.reasonCode ?? '', notes: row.original.notes ?? '' }); } }] : []),
            ...(canPrint ? [{ id: 'bc', label: 'Print Barcode', icon: 'barcode' as const, onSelect: () => setBarcodeNote(row.original) }] : []),
            ...(returnRef ? [
              { id: 'pdf', label: 'Print Return PDF', icon: 'pdf' as const, dividerBefore: true, onSelect: () => setPreviewReturnNo(returnRef) },
              { id: 'xlsx', label: 'View / Download Return Excel', icon: 'excel' as const, onSelect: () => void downloadOfficialDocument('SALES_RETURN', returnRef, 'XLSX').catch((e) => pushToast({ tone: 'danger', title: 'Excel Failed', body: String(e) })) },
              ...(canEmail ? [{ id: 'em', label: 'Send Return Email', icon: 'email' as const, onSelect: () => void openLinkedEmail(row.original, returnRef) }] : []),
              ...(canWhatsapp ? [{ id: 'wa', label: 'Send Return WhatsApp', icon: 'whatsapp' as const, onSelect: () => void openLinkedWa(row.original, returnRef) }] : []),
            ] : []),
            { id: 'flow', label: 'View Posting Flow (GL/Stock/GST)', icon: 'ledger', dividerBefore: !returnRef, onSelect: () => setPostingCnNo(row.original.creditNoteNo ?? null) },
            { id: 'audit', label: 'Audit Trail', icon: 'audit', onSelect: () => openDeepLink({ moduleKey: 'AUDIT', reference: row.original.creditNoteNo ?? '', source: 'Credit Notes' }) },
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

  const inspected = detailQ.data ?? inspectedRow;
  const partySales = (customerSalesQ.data ?? []).filter((s) => String(s.customer?.id ?? '') === createForm.partyId);

  const tabBar = (
    <div className="flex flex-wrap gap-2">
      <ErpButton roleVariant={activeTab === 'NOTES' ? 'primary' : 'ghost'} size="sm" icon="sales" onClick={() => setActiveTab('NOTES')}>Issued Credit Notes</ErpButton>
      <ErpButton roleVariant={activeTab === 'RETURNS' ? 'primary' : 'ghost'} size="sm" icon="return" onClick={() => setActiveTab('RETURNS')}>
        Return Approvals ({pendingReturnsQ.data ?? 0})
      </ErpButton>
    </div>
  );

  return (
    <>
      <RegisterPageTemplate
        title="Sales Return & Credit Notes"
        subtitle="Manage sales returns, price adjustments, dealer discounts, and GST output liability reversals"
        icon="sales"
        actions={
          <div className="flex flex-wrap gap-2">
            <ErpButton roleVariant="secondary" size="sm" icon="ledger" onClick={() => setGuideOpen(true)}>How It Works</ErpButton>
            {canCreate ? (
              <ErpButton
                roleVariant="create"
                size="sm"
                icon="create"
                onClick={() => {
                  const defaultGst = gstRates.includes('18') ? '18' : (gstRates[0] ?? '0');
                  setCreateForm({
                    noteDate: todayBusinessIso(),
                    partyId: '',
                    partyName: '',
                    partyGstin: '',
                    originalInvoiceNo: '',
                    reasonCode: lookupReasons[0] ?? '',
                    stockReturned: true,
                    notes: '',
                  });
                  setDraftLines([emptyLine(defaultGst)]);
                  setCreateOpen(true);
                }}
              >
                New Credit Note
              </ErpButton>
            ) : null}
            <ExportMenu
              onExportExcel={() => {
                const headers = ['Credit Note #', 'Date', 'Customer', 'Invoice Ref', 'Reason', 'Total'];
                const out = filtered.map((c) => [c.creditNoteNo, c.noteDate ?? '', c.partyName ?? '', c.originalInvoiceNo ?? '', c.reasonCode ?? '', Number(c.totalAmount ?? 0)]);
                triggerXlsxDownload('credit-notes.xlsx', 'Credit Notes', headers, out);
                recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'XLSX', moduleName: 'CREDIT_NOTE', fileName: 'credit-notes.xlsx', status: 'COMPLETED' });
              }}
              onExportCsv={() => {
                const headers = ['Credit Note #', 'Date', 'Customer', 'Invoice Ref', 'Reason', 'Total'];
                const out = filtered.map((c) => [c.creditNoteNo, c.noteDate ?? '', c.partyName ?? '', c.originalInvoiceNo ?? '', c.reasonCode ?? '', c.totalAmount ?? 0]);
                triggerCsvDownload('credit-notes.csv', headers, out);
                recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'CSV', moduleName: 'CREDIT_NOTE', fileName: 'credit-notes.csv', status: 'COMPLETED' });
              }}
              onExportPdf={() => {
                const headers = ['Credit Note #', 'Date', 'Customer', 'Invoice Ref', 'Reason', 'Total (₹)'];
                const out = filtered.map((c) => [c.creditNoteNo, formatBusinessDate(c.noteDate), c.partyName ?? '', c.originalInvoiceNo ?? '', formatReason(c.reasonCode), formatInr(c.totalAmount ?? 0)]);
                openPrintableRegisterPdf({ title: 'Credit Notes Register', subtitle: `${out.length} credit note(s)`, headers, rows: out, moduleName: 'CREDIT_NOTE' });
              }}
            />
            <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void query.refetch()}>Refresh</ErpButton>
          </div>
        }
        kpis={<KpiCardRow items={kpis} />}
        filters={
          <div className="space-y-2">
            {tabBar}
            {activeTab === 'NOTES' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <ErpInput placeholder="Search credit note #, invoice, customer, reason..." value={search} onChange={(e) => setSearch(e.target.value)} />
                <ErpSelect value={reasonFilter} onChange={(e) => setReasonFilter(e.target.value)}>
                  <option value="">All Reasons</option>
                  {distinctReasons.map((rsn) => <option key={rsn} value={rsn}>{formatReason(rsn)}</option>)}
                </ErpSelect>
              </div>
            ) : null}
          </div>
        }
        table={
          activeTab === 'RETURNS' ? (
            <SalesReturnsPage
              embedded
              onOpenLinkedNote={(retNo) => {
                setActiveTab('NOTES');
                setSearch(retNo);
              }}
            />
          ) : (
            <ErpDataTable data={filtered.map((r, i) => ({ ...r, id: r.id ?? i }))} columns={columns} onRowClick={(r) => setInspectedRow(r)} emptyMessage={query.isLoading ? 'Loading credit notes...' : 'No credit notes found.'} />
          )
        }
      />

      <ModalFrame open={guideOpen} size="md" icon="ledger" title="Credit Notes & Sales Returns — How It Works" onClose={() => setGuideOpen(false)}>
        <div className="space-y-2 text-xs">
          <div className="erp-card p-3"><strong>1. Physical Goods Return:</strong> Restocks inventory at warehouse valuation, reverses sales revenue, and reduces Output GST in GSTR-1 Table 9B.</div>
          <div className="erp-card p-3"><strong>2. Rate Difference / Financial Adjustment:</strong> Zero inventory change; adjusts customer balance and posts balanced GL journals.</div>
          <div className="erp-card p-3"><strong>3. Statutory Tax Split:</strong> Server automatically computes CGST+SGST vs IGST from the original invoice place of supply.</div>
        </div>
      </ModalFrame>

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
            { id: 'em', label: 'Email', icon: 'email' as const, roleVariant: 'comms' as const, disabled: !canEmail || !extractReturnRef(inspected.notes), title: !extractReturnRef(inspected.notes) ? 'Only return-linked credit notes can be emailed' : undefined, onClick: () => { const retNo = extractReturnRef(inspected.notes); if (retNo) void openLinkedEmail(inspected, retNo); } },
            { id: 'wa', label: 'WhatsApp', icon: 'whatsapp' as const, roleVariant: 'save' as const, disabled: !canWhatsapp || !extractReturnRef(inspected.notes), title: !extractReturnRef(inspected.notes) ? 'Only return-linked credit notes can be sent via WhatsApp' : undefined, onClick: () => { const retNo = extractReturnRef(inspected.notes); if (retNo) void openLinkedWa(inspected, retNo); } },
            { id: 'audit', label: 'Audit Trail', icon: 'audit' as const, roleVariant: 'secondary' as const, onClick: () => openDeepLink({ moduleKey: 'AUDIT', reference: inspected.creditNoteNo ?? '', source: 'Credit Note Inspector' }) },
            { id: 'eway', label: 'E-Way Bill Center', icon: 'challan' as const, roleVariant: 'secondary' as const, onClick: () => openDeepLink({ moduleKey: 'COMPLIANCE', reference: inspected.creditNoteNo ?? '', source: 'Credit Note Inspector' }) },
          ] : []),
          { id: 'close', label: 'Close', icon: 'cancel', roleVariant: 'ghost', onClick: () => setInspectedRow(null) },
        ]}
      />
      {postingCnNo ? <PostingFlowModal open docType="CREDIT_NOTE" docNo={postingCnNo} onClose={() => setPostingCnNo(null)} /> : null}

      <ModalFrame open={createOpen} size="xl" title="Create Credit Note" icon="sales" onClose={() => setCreateOpen(false)}>
        <form
          className="space-y-3"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (!createForm.partyId) { pushToast({ tone: 'warning', title: 'Customer Required' }); return; }
            if (!createForm.reasonCode.trim()) { pushToast({ tone: 'warning', title: 'Reason Required' }); return; }
            if (lineSummary.taxable <= 0) { pushToast({ tone: 'warning', title: 'Valid Line Amounts Required' }); return; }
            setCreateConfirmOpen(true);
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <ErpToggleSwitch
              checked={createForm.stockReturned}
              onChange={(v) => setCreateForm((p) => ({ ...p, stockReturned: v }))}
              label={createForm.stockReturned ? 'Physical Goods Return (Restock Inventory)' : 'Financial Adjustment Only (No Stock Change)'}
              tone={createForm.stockReturned ? 'success' : 'info'}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <FormField label="Note Date" icon="calendar" required htmlFor="cn-dt">
              <ErpDatePicker id="cn-dt" value={createForm.noteDate} onChange={(v) => setCreateForm((p) => ({ ...p, noteDate: v }))} />
            </FormField>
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
                const fallbackTaxable = Number(s?.subtotal ?? 0) > 0 ? String(s?.subtotal) : Number(s?.totalAmount ?? 0) > 0 ? String(s?.totalAmount) : '';
                setCreateForm((p) => ({ ...p, originalInvoiceNo: e.target.value }));
                if (fallbackTaxable) {
                  setDraftLines((prev) => prev.map((ln, idx) => (idx === 0 && !ln.unitPrice ? { ...ln, unitPrice: fallbackTaxable } : ln)));
                }
              }}>
                <option value="">Select Invoice (optional)...</option>
                {partySales.map((s) => <option key={s.id} value={s.invoiceNo}>{s.invoiceNo} ({formatInr(s.totalAmount ?? 0)})</option>)}
              </ErpSelect>
            </FormField>
            <FormField label="Reason" icon="tag" required htmlFor="cn-rsn">
              {lookupReasons.length > 0 ? (
                <ErpSelect id="cn-rsn" value={createForm.reasonCode} onChange={(e) => setCreateForm((p) => ({ ...p, reasonCode: e.target.value }))}>
                  <option value="">Select Reason...</option>
                  {lookupReasons.map((rsn) => <option key={rsn} value={rsn}>{formatReason(rsn)}</option>)}
                </ErpSelect>
              ) : (
                <ErpInput id="cn-rsn" placeholder="Master lookup empty — enter reason" value={createForm.reasonCode} onChange={(e) => setCreateForm((p) => ({ ...p, reasonCode: e.target.value }))} />
              )}
            </FormField>
          </div>

          {/* Dynamic Reason-Specific Guidance Callout (lblReasonHelp) */}
          <div className="erp-card p-2.5 text-xs erp-fg-primary">
            <strong>Impact Preview:</strong> {getReasonGuidance(createForm.reasonCode)}
          </div>

          {/* Multi-Line Item Editor */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold">Credit Note Lines ({draftLines.length})</span>
              <ErpButton size="sm" roleVariant="secondary" icon="create" onClick={() => setDraftLines((p) => [...p, emptyLine(gstRates[0] ?? '0')])}>Add Line</ErpButton>
            </div>
            {draftLines.map((ln, idx) => (
              <div key={idx} className="erp-card p-2.5 grid grid-cols-1 sm:grid-cols-6 gap-2 items-end text-xs">
                <div className="sm:col-span-2">
                  <FormField label="Description" htmlFor={`cn-ld-${idx}`}>
                    <ErpInput id={`cn-ld-${idx}`} value={ln.itemDescription} placeholder="Item / adjustment description" onChange={(e) => setDraftLines((p) => p.map((x, i) => (i === idx ? { ...x, itemDescription: e.target.value } : x)))} />
                  </FormField>
                </div>
                <FormField label="HSN/SAC" htmlFor={`cn-lh-${idx}`}>
                  <ErpInput id={`cn-lh-${idx}`} value={ln.hsnSac} onChange={(e) => setDraftLines((p) => p.map((x, i) => (i === idx ? { ...x, hsnSac: e.target.value } : x)))} />
                </FormField>
                <FormField label="Qty" htmlFor={`cn-lq-${idx}`}>
                  <ErpInput id={`cn-lq-${idx}`} type="number" step="0.01" min="0.01" value={ln.quantity} onChange={(e) => setDraftLines((p) => p.map((x, i) => (i === idx ? { ...x, quantity: e.target.value } : x)))} />
                </FormField>
                <FormField label="Unit Price ₹" htmlFor={`cn-lp-${idx}`}>
                  <ErpInput id={`cn-lp-${idx}`} type="number" step="0.01" min="0.01" value={ln.unitPrice} onChange={(e) => setDraftLines((p) => p.map((x, i) => (i === idx ? { ...x, unitPrice: e.target.value } : x)))} />
                </FormField>
                <div className="flex items-end gap-1.5">
                  <div className="flex-1">
                    <FormField label="GST %" htmlFor={`cn-lg-${idx}`}>
                      {gstRates.length > 0 ? (
                        <ErpSelect id={`cn-lg-${idx}`} value={ln.gstRate} onChange={(e) => setDraftLines((p) => p.map((x, i) => (i === idx ? { ...x, gstRate: e.target.value } : x)))}>
                          {gstRates.map((g) => <option key={g} value={g}>{g}%</option>)}
                        </ErpSelect>
                      ) : (
                        <ErpInput id={`cn-lg-${idx}`} type="number" step="0.01" min="0" max="100" value={ln.gstRate} onChange={(e) => setDraftLines((p) => p.map((x, i) => (i === idx ? { ...x, gstRate: e.target.value } : x)))} />
                      )}
                    </FormField>
                  </div>
                  {draftLines.length > 1 ? (
                    <ErpButton size="sm" roleVariant="delete" icon="delete" onClick={() => setDraftLines((p) => p.filter((_, i) => i !== idx))} />
                  ) : null}
                </div>
              </div>
            ))}
          </div>

          <div className="erp-card p-2.5 text-xs flex flex-wrap gap-4">
            <span>Taxable: <strong className="erp-mono">{formatInr(lineSummary.taxable)}</strong></span>
            <span>GST: <strong className="erp-mono erp-fg-danger">{formatInr(lineSummary.tax)}</strong></span>
            <span>Total Credit: <strong className="erp-mono erp-fg-success">{formatInr(lineSummary.total)}</strong></span>
            <span>Inventory: <strong>{createForm.stockReturned ? 'Restock' : 'No Stock Change'}</strong></span>
          </div>

          <FormField label="Notes" htmlFor="cn-nt"><ErpTextarea id="cn-nt" rows={2} value={createForm.notes} onChange={(e) => setCreateForm((p) => ({ ...p, notes: e.target.value }))} /></FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setCreateOpen(false)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" disabled={createMut.isPending}>Review &amp; Create</ErpButton>
          </div>
        </form>
      </ModalFrame>

      <ModalFrame open={createConfirmOpen} title="Confirm Credit Note Statutory Impact" icon="warning" onClose={() => setCreateConfirmOpen(false)}>
        <div className="space-y-3 text-xs">
          <p className="m-0">
            Customer: <strong>{createForm.partyName}</strong> • Invoice: <strong>{createForm.originalInvoiceNo || '—'}</strong> •
            Lines: <strong>{draftLines.length}</strong> • Taxable: <strong>{formatInr(lineSummary.taxable)}</strong> •
            GST: <strong>{formatInr(lineSummary.tax)}</strong> • Total Credit: <strong>{formatInr(lineSummary.total)}</strong>.
            This posts to GL and GSTR-1 Table 9B reversal.
          </p>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setCreateConfirmOpen(false)}>Back</ErpButton>
            <ErpButton roleVariant="save" disabled={createMut.isPending} onClick={() => createMut.mutate()}>Confirm &amp; Issue</ErpButton>
          </div>
        </div>
      </ModalFrame>

      <ModalFrame open={Boolean(editTarget)} title={`Safe Edit — ${editTarget?.creditNoteNo ?? ''}`} subtitle="Financial, tax, party, and stock fields are locked for accounting integrity." icon="edit" onClose={() => { setEditTarget(null); setReverseMode(false); setReverseConfirm(''); }}>
        {editTarget ? (
          <div className="space-y-3 text-xs">
            <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); editMut.mutate(); }}>
              <FormField label="Reason" icon="tag" htmlFor="ec-rsn">
                {distinctReasons.length > 0 ? (
                  <ErpSelect id="ec-rsn" value={editTarget.reasonCode} onChange={(e) => setEditTarget((p) => (p ? { ...p, reasonCode: e.target.value } : p))}>
                    <option value="">Select Reason...</option>
                    {distinctReasons.map((r) => <option key={r} value={r}>{formatReason(r)}</option>)}
                  </ErpSelect>
                ) : (
                  <ErpInput id="ec-rsn" value={editTarget.reasonCode} onChange={(e) => setEditTarget((p) => (p ? { ...p, reasonCode: e.target.value } : p))} />
                )}
              </FormField>
              <FormField label="Remarks / Notes" htmlFor="ec-nt">
                <ErpTextarea id="ec-nt" rows={3} value={editTarget.notes} onChange={(e) => setEditTarget((p) => (p ? { ...p, notes: e.target.value } : p))} />
              </FormField>
              <div className="flex flex-wrap justify-between gap-2">
                {canCancel ? (
                  <ErpButton roleVariant="warning" size="sm" onClick={() => setReverseMode((v) => !v)}>Cancel &amp; Reissue...</ErpButton>
                ) : <div />}
                <div className="flex gap-2">
                  <ErpButton roleVariant="ghost" onClick={() => setEditTarget(null)}>Cancel</ErpButton>
                  <ErpButton type="submit" roleVariant="save" disabled={editMut.isPending}>Save Changes</ErpButton>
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
      {emailCtx ? <EmailDispatchModal open onClose={() => setEmailCtx(null)} entityType="SALES_RETURN" entityId={emailCtx.entityId} referenceNo={emailCtx.returnNo} defaultRecipient={emailCtx.recipient} defaultSubject={`Sales Return ${emailCtx.returnNo} (Credit Note ${emailCtx.note.creditNoteNo})`} defaultBody={`Please find attached Sales Return ${emailCtx.returnNo} for ${formatInr(emailCtx.note.totalAmount ?? 0)}.`} renderType="SALES_RETURN" partyName={emailCtx.note.partyName ?? ''} totalAmount={Number(emailCtx.note.totalAmount ?? 0)} statusBadge={emailCtx.note.status} onSent={() => void qc.invalidateQueries({ queryKey: ['credit-notes'] })} /> : null}
      {waCtx ? <WhatsappDispatchModal open onClose={() => setWaCtx(null)} documentType="SALES_RETURN" documentNumber={waCtx.returnNo} documentId={waCtx.docId} defaultPhone={waCtx.phone} defaultMessage={`Sales Return ${waCtx.returnNo} (Credit Note ${waCtx.note.creditNoteNo}) for ${formatInr(waCtx.note.totalAmount ?? 0)}.`} rowVersion={waCtx.rowVersion} partyName={waCtx.note.partyName ?? ''} totalAmount={Number(waCtx.note.totalAmount ?? 0)} onSent={() => void qc.invalidateQueries({ queryKey: ['credit-notes'] })} /> : null}
      {barcodeNote ? <DispatchBarcodeModal open onClose={() => setBarcodeNote(null)} docNumber={barcodeNote.creditNoteNo ?? ''} partyName={barcodeNote.partyName} /> : null}
    </>
  );
}
