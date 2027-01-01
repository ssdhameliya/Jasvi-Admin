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
import { AuditTimelineDrawer, DocumentInspectionModal, ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { RegisterPageTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import type { DebitNoteDto, PurchaseDto } from '../../core/api/purchaseTypes';
import type { MasterPartyDto } from '../../core/api/salesTypes';
import { triggerCsvDownload, triggerXlsxDownload } from '../../core/export/exportCsv';
import { openPrintableRegisterPdf, recordDownloadTransfer } from '../../core/export/exportRegister';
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

function getReasonGuidance(reason: string): string {
  const r = reason.trim().toUpperCase();
  if (!r) return 'Select a reason to preview GL double-entry, inventory dispatch, and GSTR-3B Table 4B(2) ITC reversal.';
  if (r.includes('RATE DIFF') || r.includes('PRICE') || r.includes('OVER BILL') || r.includes('TAX RATE')) {
    return 'Price / Rate Difference: ZERO stock movement. Adjusts supplier payable & reverses excess Input Tax Credit in GSTR-3B Table 4B(2).';
  }
  if (r.includes('DISCOUNT') || r.includes('REBATE') || r.includes('INCENTIVE')) {
    return 'Commercial Rebate: ZERO stock movement. Adjusts supplier liability and purchase cost.';
  }
  return 'Physical Goods Return: Dispatches stock outward, reduces supplier payable, and reverses Input Tax Credit in GSTR-3B Table 4B(2).';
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

export function DebitNotesPage() {
  const [activeTab, setActiveTab] = useState<'NOTES' | 'RETURNS'>('NOTES');
  const [search, setSearch] = useState('');
  const [reasonFilter, setReasonFilter] = useState('');
  const [inspectedRow, setInspectedRow] = useState<DebitNoteDto | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<{ id: number; debitNoteNo: string; notes: string; reasonCode: string } | null>(null);
  const [confirmState, setConfirmState] = useState<{ title: string; message: string; onConfirm: () => void } | null>(null);
  const [barcodeNote, setBarcodeNote] = useState<DebitNoteDto | null>(null);
  const [auditNote, setAuditNote] = useState<DebitNoteDto | null>(null);
  const [previewNo, setPreviewNo] = useState<string | null>(null);
  const [postingNo, setPostingNo] = useState<string | null>(null);
  const [emailNote, setEmailNote] = useState<DebitNoteDto | null>(null);
  const [waNote, setWaNote] = useState<DebitNoteDto | null>(null);
  const [loadingBill, setLoadingBill] = useState(false);

  const handleSelectOriginalBill = async (invoiceNo: string) => {
    setForm((p) => ({ ...p, originalBillNo: invoiceNo }));
    if (!invoiceNo.trim()) return;
    setLoadingBill(true);
    try {
      const res = await apiRequest<PurchaseDto>(`/api/operations/purchases/by-invoice?invoiceNo=${encodeURIComponent(invoiceNo.trim())}`);
      const bill = res.data;
      if (!bill) return;
      const populatedLines = (bill.lines ?? []).map((ln) => ({
        itemDescription: ln.itemDescription || ln.itemCode || '',
        hsnSac: ln.itemHsn || '',
        quantity: ln.quantity != null ? String(ln.quantity) : '1',
        unitPrice: ln.rate != null ? String(ln.rate) : '',
        gstRate: ln.gstPercent != null ? String(ln.gstPercent) : (gstRates[0] ?? '0'),
      }));
      if (populatedLines.length > 0) {
        setDraftLines(populatedLines);
      } else if (bill.subtotal != null && bill.subtotal > 0) {
        setDraftLines([{
          itemDescription: `Adjustment against ${bill.invoiceNo}`,
          hsnSac: '',
          quantity: '1',
          unitPrice: String(bill.subtotal),
          gstRate: gstRates[0] ?? '0',
        }]);
      }
      pushToast({ tone: 'info', title: 'Bill Loaded', body: `Populated ${populatedLines.length || 1} line(s) from ${bill.invoiceNo}.` });
    } catch (err) {
      pushToast({ tone: 'warning', title: 'Could Not Load Bill Details', body: err instanceof Error ? err.message : 'Enter line amounts manually.' });
    } finally {
      setLoadingBill(false);
    }
  };

  const [form, setForm] = useState({
    noteDate: todayBusinessIso(),
    supplierId: '',
    supplierName: '',
    supplierGstin: '',
    originalBillNo: '',
    reasonCode: '',
    stockReturned: true,
    notes: '',
  });
  const [draftLines, setDraftLines] = useState<DraftLine[]>([emptyLine('')]);

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { session, isAdmin, hasPermission, allowedSubSection } = useAuth();
  const { state: settings } = useSettings();
  const { pending, consumeForView, openDeepLink } = useDeepLink();
  const canCreate = isAdmin || hasPermission('DEBIT_NOTE.CREATE') || hasPermission('PURCHASE.EDIT');
  const canEdit = isAdmin || hasPermission('DEBIT_NOTE.EDIT') || hasPermission('PURCHASE.EDIT');
  const canCancel = isAdmin || hasPermission('DEBIT_NOTE.CANCEL') || allowedSubSection('DEBIT_NOTE', 'CANCEL') || canEdit;
  const canDelete = isAdmin || hasPermission('DEBIT_NOTE.DELETE');
  const canPrint = isAdmin || hasPermission('DEBIT_NOTE.PRINT') || hasPermission('PURCHASE.EXPORT');
  const canEmail = isAdmin || hasPermission('PURCHASE.EMAIL') || allowedSubSection('PURCHASE', 'EMAIL') || hasPermission('COMMUNICATION.CREATE');
  const canWhatsapp = isAdmin || hasPermission('PURCHASE.WHATSAPP') || allowedSubSection('PURCHASE', 'WHATSAPP') || canEmail;

  const reasonLookupsQ = useLookupValues('DEBIT_NOTE_REASON');
  const gstLookupsQ = useLookupValues('GST');
  const lookupReasons = useMemo(() => reasonLookupsQ.data ?? [], [reasonLookupsQ.data]);
  const gstRates = useMemo(() => gstLookupsQ.data ?? [], [gstLookupsQ.data]);

  const query = useQuery({
    queryKey: ['debit-notes'],
    queryFn: async ({ signal }) => (await apiRequest<DebitNoteDto[]>('/api/debit-notes', { signal })).data ?? [],
  });

  const pendingReturnsQ = useQuery({
    queryKey: ['returns', 'PURCHASE RETURN', 'pending-count'],
    queryFn: async ({ signal }) => {
      const res = await apiRequest<{ totalRows?: number }>('/api/returns/page?type=PURCHASE+RETURN&status=PENDING+APPROVAL&page=0&size=1', { signal });
      return res.data?.totalRows ?? 0;
    },
  });

  useEffect(() => {
    const dl = consumeForView('debit-notes');
    if (dl?.reference) {
      setActiveTab('NOTES');
      setSearch(dl.reference);
    }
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
    enabled: createOpen || Boolean(emailNote) || Boolean(waNote),
    queryFn: async ({ signal }) => (await apiRequest<MasterPartyDto[]>('/api/master/parties?type=SUPPLIER', { signal })).data ?? [],
  });

  const purchasesQ = useQuery({
    queryKey: ['operations', 'purchases', 'for-dn'],
    enabled: createOpen && Boolean(form.supplierId),
    queryFn: async ({ signal }) => (await apiRequest<PurchaseDto[]>('/api/operations/purchases', { signal })).data ?? [],
  });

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
      if (!form.supplierId) throw new Error('Select a supplier.');
      if (!form.reasonCode.trim()) throw new Error('Select or enter a debit note reason.');
      const companyGstin = (settings.values['company.gstin'] ?? settings.values['gstin'] ?? '').trim().toUpperCase();
      const supGstin = form.supplierGstin.trim().toUpperCase();
      const isInterState = Boolean(companyGstin.length >= 2 && supGstin.length >= 2 && companyGstin.slice(0, 2) !== supGstin.slice(0, 2));

      let totalCgst = 0;
      let totalSgst = 0;
      let totalIgst = 0;
      const lines = draftLines.map((l) => {
        const qty = Number(l.quantity);
        const unitPrice = Number(l.unitPrice);
        const gstRate = Number(l.gstRate);
        if (!Number.isFinite(qty) || qty <= 0) throw new Error('Line quantity must be greater than 0.');
        if (!Number.isFinite(unitPrice) || unitPrice <= 0) throw new Error('Line unit price must be greater than 0.');
        if (!Number.isFinite(gstRate) || gstRate < 0 || gstRate > 100) throw new Error('GST % must be between 0 and 100.');
        const tv = Number((qty * unitPrice).toFixed(2));
        const tx = Number(((tv * gstRate) / 100).toFixed(2));
        const cgst = isInterState ? 0 : Number((tx / 2).toFixed(2));
        const sgst = isInterState ? 0 : Number((tx - cgst).toFixed(2));
        const igst = isInterState ? tx : 0;
        totalCgst += cgst;
        totalSgst += sgst;
        totalIgst += igst;
        return {
          itemDescription: l.itemDescription.trim() || `Debit Note Adjustment: ${form.reasonCode.trim()}`,
          hsnSac: l.hsnSac.trim() || undefined,
          quantity: qty,
          unitPrice,
          gstRate,
          taxableValue: tv,
          cgstAmount: cgst,
          sgstAmount: sgst,
          igstAmount: igst,
          totalLineAmount: Number((tv + tx).toFixed(2)),
        };
      });
      if (lines.length === 0) throw new Error('Add at least one line item.');
      return apiRequest<DebitNoteDto>(`/api/debit-notes?user=${encodeURIComponent(session?.username ?? 'User')}`, {
        method: 'POST',
        body: {
          noteDate: form.noteDate || todayBusinessIso(),
          originalBillNo: form.originalBillNo.trim(),
          supplierId: Number(form.supplierId),
          supplierName: form.supplierName,
          supplierGstin: form.supplierGstin,
          reasonCode: form.reasonCode.trim(),
          taxableAmount: lineSummary.taxable,
          cgstAmount: Number(totalCgst.toFixed(2)),
          sgstAmount: Number(totalSgst.toFixed(2)),
          igstAmount: Number(totalIgst.toFixed(2)),
          roundoffAmount: 0,
          totalAmount: lineSummary.total,
          stockReturned: form.stockReturned,
          notes: form.notes.trim(),
          lines,
        },
      });
    },
    onSuccess: (res) => {
      setCreateOpen(false);
      void qc.invalidateQueries({ queryKey: ['debit-notes'] });
      if (res.staged) return;
      pushToast({ tone: 'success', title: `Debit Note Created: ${res.data?.debitNoteNo ?? ''}` });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Create Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const editMut = useMutation({
    mutationFn: async () => {
      if (!editTarget) return;
      const p = new URLSearchParams({ notes: editTarget.notes.trim(), reasonCode: editTarget.reasonCode, user: session?.username ?? 'User' });
      return apiRequest<boolean>(`/api/debit-notes/${editTarget.id}?${p.toString()}`, { method: 'PUT' });
    },
    onSuccess: (res) => {
      setEditTarget(null);
      void qc.invalidateQueries({ queryKey: ['debit-notes'] });
      if (res?.staged) return;
      pushToast({ tone: 'success', title: 'Debit Note Updated' });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Update Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const cancelMut = useMutation({
    mutationFn: async (id: number) => apiRequest<boolean>(`/api/debit-notes/${id}/cancel?user=${encodeURIComponent(session?.username ?? 'User')}`, { method: 'POST' }),
    onSuccess: (res) => {
      if (res.staged) return;
      pushToast({ tone: 'success', title: 'Debit Note Cancelled' });
      void qc.invalidateQueries({ queryKey: ['debit-notes'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Cancel Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const delMut = useMutation({
    mutationFn: async (id: number) => apiRequest<boolean>(`/api/debit-notes/${id}?user=${encodeURIComponent(session?.username ?? 'User')}`, { method: 'DELETE' }),
    onSuccess: (res) => {
      if (res.staged) return;
      pushToast({ tone: 'success', title: 'Debit Note Deleted' });
      void qc.invalidateQueries({ queryKey: ['debit-notes'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Delete Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const allRows = (query.data ?? []).map((r, i) => ({ ...r, id: r.id ?? i }));
  const distinctReasons = useMemo(
    () => Array.from(new Set([...lookupReasons, ...allRows.map((r) => r.reasonCode ?? '').filter(Boolean)])),
    [lookupReasons, allRows]
  );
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
          const isCancelled = (r.status ?? '').toUpperCase() === 'CANCELLED';
          const items: ActionMenuItem[] = [
            { id: 'view', label: 'Inspect', icon: 'view', onSelect: () => setInspectedRow(r) },
            ...(canEdit ? [{ id: 'edit', label: 'Edit Notes / Reason', icon: 'edit' as const, onSelect: () => setEditTarget({ id: r.id, debitNoteNo: r.debitNoteNo ?? '', notes: r.notes ?? '', reasonCode: r.reasonCode ?? '' }) }] : []),
            { id: 'posting', label: 'View Posting Flow', icon: 'ledger', onSelect: () => { if (r.debitNoteNo) setPostingNo(r.debitNoteNo); } },
            ...(canPrint ? [{ id: 'barcode', label: 'Print Barcode', icon: 'barcode' as const, onSelect: () => setBarcodeNote(r) }] : []),
            { id: 'audit', label: 'Audit Trail', icon: 'audit', onSelect: () => setAuditNote(r) },
            { id: 'pdf', label: 'Official PDF', icon: 'pdf', dividerBefore: true, onSelect: () => { if (r.debitNoteNo) setPreviewNo(r.debitNoteNo); } },
            { id: 'excel', label: 'Download Excel', icon: 'excel', onSelect: () => { if (r.debitNoteNo) void downloadOfficialDocument('DEBIT_NOTE', r.debitNoteNo, 'XLSX'); } },
            ...(canEmail ? [{ id: 'email', label: 'Send Email', icon: 'email' as const, onSelect: () => setEmailNote(r) }] : []),
            ...(canWhatsapp ? [{ id: 'wa', label: 'Send WhatsApp', icon: 'whatsapp' as const, onSelect: () => setWaNote(r) }] : []),
            ...(canCancel && !isCancelled ? [{ id: 'cancel', label: 'Cancel Note', icon: 'cancel' as const, dividerBefore: true, onSelect: () => setConfirmState({ title: 'Cancel Debit Note', message: `Cancel Debit Note ${r.debitNoteNo ?? r.id}? GL postings and inventory adjustments will reverse.`, onConfirm: () => cancelMut.mutate(r.id) }) }] : []),
            ...(canDelete ? [{ id: 'del', label: 'Delete Note', icon: 'delete' as const, onSelect: () => setConfirmState({ title: 'Delete Debit Note', message: `Delete Debit Note ${r.debitNoteNo ?? r.id}? This voids the debit note and reverses its postings.`, onConfirm: () => delMut.mutate(r.id) }) }] : []),
          ];
          return <ActionMenu items={items} />;
        },
        meta: { align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canEdit, canCancel, canDelete, canPrint, canEmail, canWhatsapp]
  );

  const det = detailQ.data ?? inspectedRow;
  const tabBar = (
    <div className="flex flex-wrap gap-2">
      <ErpButton size="sm" roleVariant={activeTab === 'NOTES' ? 'primary' : 'secondary'} icon="purchase" onClick={() => setActiveTab('NOTES')}>Issued Debit Notes</ErpButton>
      <ErpButton size="sm" roleVariant={activeTab === 'RETURNS' ? 'primary' : 'secondary'} icon="return" onClick={() => setActiveTab('RETURNS')}>
        Return Approvals ({pendingReturnsQ.data ?? 0})
      </ErpButton>
    </div>
  );

  return (
    <>
      <RegisterPageTemplate
        title="Purchase Return & Debit Notes"
        subtitle="Manage purchase returns, supplier rate adjustments, and GST input tax credit reversals"
        icon="purchase"
        actions={
          <div className="flex flex-wrap gap-2">
            <ErpButton size="sm" roleVariant="secondary" icon="ledger" onClick={() => setGuideOpen(true)}>How It Works</ErpButton>
            {canCreate ? (
              <ErpButton
                size="sm"
                roleVariant="create"
                icon="create"
                onClick={() => {
                  const defaultGst = gstRates.includes('18') ? '18' : (gstRates[0] ?? '0');
                  setForm({
                    noteDate: todayBusinessIso(),
                    supplierId: '',
                    supplierName: '',
                    supplierGstin: '',
                    originalBillNo: '',
                    reasonCode: lookupReasons[0] ?? '',
                    stockReturned: true,
                    notes: '',
                  });
                  setDraftLines([emptyLine(defaultGst)]);
                  setCreateOpen(true);
                }}
              >
                New Return / Debit Note
              </ErpButton>
            ) : null}
            <ExportMenu
              onExportExcel={() => {
                const headers = ['Debit Note #', 'Date', 'Supplier', 'Bill Ref', 'Total'];
                const out = filtered.map((d) => [d.debitNoteNo, d.noteDate ?? '', d.supplierName ?? '', d.originalBillNo ?? '', Number(d.totalAmount ?? 0)]);
                triggerXlsxDownload('debit-notes.xlsx', 'Debit Notes', headers, out);
                recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'XLSX', moduleName: 'DEBIT_NOTE', fileName: 'debit-notes.xlsx', status: 'COMPLETED' });
              }}
              onExportCsv={() => {
                const headers = ['Debit Note #', 'Date', 'Supplier', 'Bill Ref', 'Total'];
                const out = filtered.map((d) => [d.debitNoteNo, d.noteDate ?? '', d.supplierName ?? '', d.originalBillNo ?? '', d.totalAmount ?? 0]);
                triggerCsvDownload('debit-notes.csv', headers, out);
                recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'CSV', moduleName: 'DEBIT_NOTE', fileName: 'debit-notes.csv', status: 'COMPLETED' });
              }}
              onExportPdf={() => {
                const headers = ['Debit Note #', 'Date', 'Supplier', 'Bill Ref', 'Total (₹)'];
                const out = filtered.map((d) => [d.debitNoteNo, formatBusinessDate(d.noteDate), d.supplierName ?? '', d.originalBillNo ?? '', formatInr(d.totalAmount ?? 0)]);
                openPrintableRegisterPdf({ title: 'Debit Notes Register', subtitle: `${out.length} debit note(s)`, headers, rows: out, moduleName: 'DEBIT_NOTE' });
              }}
            />
            <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void query.refetch()}>Refresh</ErpButton>
          </div>
        }
        kpis={<KpiCardRow items={kpis} />}
        filters={
          <div className="space-y-2">
            {tabBar}
            {activeTab === 'NOTES' ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <ErpInput placeholder="Search debit notes, supplier, purchase bill number..." value={search} onChange={(e) => setSearch(e.target.value)} />
                <ErpSelect value={reasonFilter} onChange={(e) => setReasonFilter(e.target.value)}>
                  <option value="">All Reasons</option>
                  {distinctReasons.map((r) => <option key={r} value={r}>{r}</option>)}
                </ErpSelect>
              </div>
            ) : null}
          </div>
        }
        table={
          activeTab === 'RETURNS' ? (
            <PurchaseReturnsPage
              embedded
              onOpenLinkedNote={(retNo) => {
                setActiveTab('NOTES');
                setSearch(retNo);
              }}
            />
          ) : (
            <ErpDataTable data={filtered} columns={columns} isLoading={query.isLoading} onRowClick={(r) => setInspectedRow(r)} emptyMessage="No Debit Notes found." />
          )
        }
      />

      <ModalFrame open={guideOpen} size="md" icon="ledger" title="Debit Notes & Purchase Returns — How It Works" onClose={() => setGuideOpen(false)}>
        <div className="space-y-2 text-xs">
          <div className="erp-card p-3"><strong>1. Physical Goods Return:</strong> Dispatches stock outward, reduces supplier payable, and reverses ITC in GSTR-3B Table 4B(2).</div>
          <div className="erp-card p-3"><strong>2. Rate Difference / Financial Adjustment:</strong> Zero stock movement; adjusts supplier balance and posts balanced GL journals.</div>
          <div className="erp-card p-3"><strong>3. Statutory Tax Split:</strong> Splits CGST+SGST vs IGST automatically based on company vs supplier GSTIN state codes.</div>
        </div>
      </ModalFrame>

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
            {
              id: 'ref',
              label: 'Document Reference',
              icon: 'purchase',
              content: (
                <div className="erp-card p-3 text-xs space-y-2">
                  <div>Date: <strong>{formatBusinessDate(det.noteDate)}</strong></div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span>Original Bill:</span>
                    {det.originalBillNo ? (
                      <ErpButton size="sm" roleVariant="view" icon="link" onClick={() => openDeepLink({ moduleKey: 'PURCHASE', reference: det.originalBillNo, source: 'Debit Note Inspector' })}>{det.originalBillNo}</ErpButton>
                    ) : <strong>—</strong>}
                    {det.notes?.match(/PR\/[\w/-]+/i)?.[0] ? (
                      <>
                        <span>• Linked Return:</span>
                        <ErpButton size="sm" roleVariant="view" icon="link" onClick={() => openDeepLink({ moduleKey: 'PURCHASE_RETURN', reference: det.notes?.match(/PR\/[\w/-]+/i)?.[0], source: 'Debit Note Inspector' })}>{det.notes?.match(/PR\/[\w/-]+/i)?.[0]}</ErpButton>
                      </>
                    ) : null}
                  </div>
                  <div>Reason: {det.reasonCode || '—'}</div>
                  <div>Stock Dispatched: {det.stockReturned ? 'Yes' : 'No'}</div>
                  <div>Notes: {det.notes || '—'}</div>
                </div>
              ),
            },
            { id: 'lines', label: `Lines (${det.lines?.length ?? 0})`, icon: 'item', content: <div className="space-y-2 text-xs">{(det.lines ?? []).map((l, i) => <div key={i} className="erp-card p-2.5 flex justify-between"><span>{l.itemDescription || l.itemCode}</span><strong className="erp-mono erp-fg-orange">{formatInr(l.totalLineAmount ?? 0)}</strong></div>)}</div> },
            { id: 'tax', label: 'ITC Breakdown', icon: 'tax', content: <div className="erp-card p-3 text-xs space-y-1"><div>CGST Reversal: {formatInr(det.cgstAmount ?? 0)}</div><div>SGST Reversal: {formatInr(det.sgstAmount ?? 0)}</div><div>IGST Reversal: {formatInr(det.igstAmount ?? 0)}</div></div> },
          ]}
          dockActions={[
            { id: 'posting', label: 'View Posting Flow', icon: 'ledger', roleVariant: 'primary', onClick: () => { if (det.debitNoteNo) setPostingNo(det.debitNoteNo); } },
            { id: 'barcode', label: 'Barcode Label', icon: 'barcode', roleVariant: 'secondary', disabled: !canPrint, onClick: () => setBarcodeNote(det) },
            { id: 'em', label: 'Email', icon: 'email', roleVariant: 'comms', disabled: !canEmail, onClick: () => setEmailNote(det) },
            { id: 'wa', label: 'WhatsApp', icon: 'whatsapp', roleVariant: 'save', disabled: !canWhatsapp, onClick: () => setWaNote(det) },
            { id: 'audit', label: 'Audit Trail', icon: 'audit', roleVariant: 'secondary', onClick: () => setAuditNote(det) },
            { id: 'eway', label: 'E-Way Bill Center', icon: 'challan', roleVariant: 'secondary', onClick: () => openDeepLink({ moduleKey: 'COMPLIANCE', reference: det.debitNoteNo ?? '', source: 'Debit Note Inspector' }) },
            { id: 'close', label: 'Close', icon: 'cancel', roleVariant: 'ghost', onClick: () => setInspectedRow(null) },
          ]}
          onClose={() => setInspectedRow(null)}
        />
      ) : null}

      <ModalFrame open={createOpen} size="xl" title="New Return / Debit Note" icon="purchase" onClose={() => setCreateOpen(false)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); createMut.mutate(); }}>
          <ErpToggleSwitch
            checked={form.stockReturned}
            onChange={(v) => setForm((p) => ({ ...p, stockReturned: v }))}
            label={form.stockReturned ? 'Goods Returned (Stock Out)' : 'Financial Adjustment Only (No Stock Change)'}
            tone={form.stockReturned ? 'success' : 'info'}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <FormField label="Note Date" icon="calendar" required htmlFor="dn-dt">
              <ErpDatePicker id="dn-dt" value={form.noteDate} onChange={(v) => setForm((p) => ({ ...p, noteDate: v }))} />
            </FormField>
            <FormField label="Supplier" icon="supplier" required htmlFor="dn-sup">
              <ErpSelect id="dn-sup" value={form.supplierId} onChange={(e) => {
                const s = (suppliersQ.data ?? []).find((x) => String(x.id) === e.target.value);
                setForm((p) => ({ ...p, supplierId: e.target.value, supplierName: s?.name ?? '', supplierGstin: s?.gstin ?? '', originalBillNo: '' }));
              }}>
                <option value="">Select Supplier...</option>
                {(suppliersQ.data ?? []).map((s) => <option key={s.id} value={String(s.id)}>{s.partyCode} — {s.name}</option>)}
              </ErpSelect>
            </FormField>
            <FormField label={loadingBill ? 'Original Purchase Bill (Loading...)' : 'Original Purchase Bill'} icon="purchase" htmlFor="dn-bill">
              <ErpSelect id="dn-bill" value={form.originalBillNo} disabled={loadingBill} onChange={(e) => void handleSelectOriginalBill(e.target.value)}>
                <option value="">Optional...</option>
                {(purchasesQ.data ?? []).filter((p) => String(p.supplier?.id ?? '') === form.supplierId).map((p) => <option key={p.id} value={p.invoiceNo}>{p.invoiceNo}</option>)}
              </ErpSelect>
            </FormField>
            <FormField label="Reason" icon="tag" required htmlFor="dn-rsn">
              {lookupReasons.length > 0 ? (
                <ErpSelect id="dn-rsn" value={form.reasonCode} onChange={(e) => setForm((p) => ({ ...p, reasonCode: e.target.value }))}>
                  <option value="">Select Reason...</option>
                  {lookupReasons.map((r) => <option key={r} value={r}>{r}</option>)}
                </ErpSelect>
              ) : (
                <ErpInput id="dn-rsn" placeholder="Master lookup empty — enter reason" value={form.reasonCode} onChange={(e) => setForm((p) => ({ ...p, reasonCode: e.target.value }))} />
              )}
            </FormField>
          </div>

          <div className="erp-card p-2.5 text-xs erp-fg-primary">
            <strong>Impact Preview:</strong> {getReasonGuidance(form.reasonCode)}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold">Debit Note Lines ({draftLines.length})</span>
              <ErpButton size="sm" roleVariant="secondary" icon="create" onClick={() => setDraftLines((p) => [...p, emptyLine(gstRates[0] ?? '0')])}>Add Line</ErpButton>
            </div>
            {draftLines.map((ln, idx) => (
              <div key={idx} className="erp-card p-2.5 grid grid-cols-1 sm:grid-cols-6 gap-2 items-end text-xs">
                <div className="sm:col-span-2">
                  <FormField label="Description" htmlFor={`dn-ld-${idx}`}>
                    <ErpInput id={`dn-ld-${idx}`} value={ln.itemDescription} placeholder="Item / claim description" onChange={(e) => setDraftLines((p) => p.map((x, i) => (i === idx ? { ...x, itemDescription: e.target.value } : x)))} />
                  </FormField>
                </div>
                <FormField label="HSN/SAC" htmlFor={`dn-lh-${idx}`}>
                  <ErpInput id={`dn-lh-${idx}`} value={ln.hsnSac} onChange={(e) => setDraftLines((p) => p.map((x, i) => (i === idx ? { ...x, hsnSac: e.target.value } : x)))} />
                </FormField>
                <FormField label="Qty" htmlFor={`dn-lq-${idx}`}>
                  <ErpInput id={`dn-lq-${idx}`} type="number" step="0.01" min="0.01" value={ln.quantity} onChange={(e) => setDraftLines((p) => p.map((x, i) => (i === idx ? { ...x, quantity: e.target.value } : x)))} />
                </FormField>
                <FormField label="Unit Cost ₹" htmlFor={`dn-lp-${idx}`}>
                  <ErpInput id={`dn-lp-${idx}`} type="number" step="0.01" min="0.01" value={ln.unitPrice} onChange={(e) => setDraftLines((p) => p.map((x, i) => (i === idx ? { ...x, unitPrice: e.target.value } : x)))} />
                </FormField>
                <div className="flex items-end gap-1.5">
                  <div className="flex-1">
                    <FormField label="GST %" htmlFor={`dn-lg-${idx}`}>
                      {gstRates.length > 0 ? (
                        <ErpSelect id={`dn-lg-${idx}`} value={ln.gstRate} onChange={(e) => setDraftLines((p) => p.map((x, i) => (i === idx ? { ...x, gstRate: e.target.value } : x)))}>
                          {gstRates.map((g) => <option key={g} value={g}>{g}%</option>)}
                        </ErpSelect>
                      ) : (
                        <ErpInput id={`dn-lg-${idx}`} type="number" step="0.01" min="0" max="100" value={ln.gstRate} onChange={(e) => setDraftLines((p) => p.map((x, i) => (i === idx ? { ...x, gstRate: e.target.value } : x)))} />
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
            <span>ITC Reversal: <strong className="erp-mono erp-fg-warning">{formatInr(lineSummary.tax)}</strong></span>
            <span>Total Debit: <strong className="erp-mono erp-fg-orange">{formatInr(lineSummary.total)}</strong></span>
            <span>Inventory: <strong>{form.stockReturned ? 'Dispatch Out' : 'No Stock Change'}</strong></span>
          </div>

          <FormField label="Notes" htmlFor="dn-notes"><ErpTextarea id="dn-notes" rows={2} value={form.notes} onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))} /></FormField>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setCreateOpen(false)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="save" disabled={createMut.isPending}>Create Debit Note</ErpButton></div>
        </form>
      </ModalFrame>

      <ModalFrame open={Boolean(editTarget)} title={`Edit Debit Note — ${editTarget?.debitNoteNo ?? ''}`} icon="edit" onClose={() => setEditTarget(null)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); editMut.mutate(); }}>
          <FormField label="Reason" htmlFor="ed-dn-r">
            {distinctReasons.length > 0 ? (
              <ErpSelect id="ed-dn-r" value={editTarget?.reasonCode ?? ''} onChange={(e) => setEditTarget((p) => (p ? { ...p, reasonCode: e.target.value } : null))}>
                {distinctReasons.map((r) => <option key={r} value={r}>{r}</option>)}
              </ErpSelect>
            ) : (
              <ErpInput id="ed-dn-r" value={editTarget?.reasonCode ?? ''} onChange={(e) => setEditTarget((p) => (p ? { ...p, reasonCode: e.target.value } : null))} />
            )}
          </FormField>
          <FormField label="Notes" htmlFor="ed-dn-n"><ErpTextarea id="ed-dn-n" rows={3} value={editTarget?.notes ?? ''} onChange={(e) => setEditTarget((p) => (p ? { ...p, notes: e.target.value } : null))} /></FormField>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setEditTarget(null)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="save" disabled={editMut.isPending}>Save Changes</ErpButton></div>
        </form>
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
