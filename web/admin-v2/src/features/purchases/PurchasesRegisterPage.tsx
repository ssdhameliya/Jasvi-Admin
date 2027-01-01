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
import { AuditTimelineDrawer, DocumentInspectionModal, ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { useAppDialog } from '../../components/erp/dialogs/AppDialogProvider';
import { RegisterPageTemplate } from '../../components/templates/PageTemplates';
import { apiRequest, fetchAuthenticatedBlob, uploadBinary } from '../../core/api/httpClient';
import {
  purchaseDueAmount,
  type PurchaseDto,
  type PurchasePageDto,
} from '../../core/api/purchaseTypes';
import {
  partyEmailOf,
  partyNameOf,
  partyPhoneOf,
  type PaymentRowDto,
  type ReturnSettlementDto,
  type SaleLineDto,
} from '../../core/api/salesTypes';
import { useAuth } from '../../core/auth/permissions';
import {
  formatBusinessDate,
  formatInr,
  resolveDatePreset,
  type QuickDatePreset,
} from '../../core/clock/businessClock';
import { downloadOfficialDocument } from '../../core/documents/officialDocs';
import { triggerCsvDownload, triggerXlsxDownload } from '../../core/export/exportCsv';
import { fetchAllFilteredPages, openPrintableRegisterPdf, recordDownloadTransfer } from '../../core/export/exportRegister';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import { useSettings } from '../../core/settings/settingsStore';
import {
  CreateSalesReturnModal,
  DispatchBarcodeModal,
  EmailDispatchModal,
  LiveStatusLinkModal,
  OfficialDocPreviewModal,
  PaymentHistoryList,
  PaymentRecordModal,
  WhatsappDispatchModal,
} from '../sales/components/SalesDialogs';
import { MultiBillReceiptModal } from '../sales/components/MultiBillReceiptModal';
import { PostingFlowModal } from '../sales/components/PostingFlowModal';

export type { PurchaseDto } from '../../core/api/purchaseTypes';

interface LinkageItemDto {
  statementTransactionId?: number;
  statementReference?: string;
  bankName?: string;
  bankAccount?: string;
  transactionDate?: string;
  originalReference?: string;
  financeVoucherNo?: string;
  paymentReference?: string;
  settledBy?: string;
  allocatedAmount?: number;
  status?: string;
}

interface DocumentLinkageDto {
  linked?: boolean;
  linkages?: LinkageItemDto[];
}

function docStatusOf(row: PurchaseDto): string {
  const raw = (row.documentStatus ?? '').trim().toUpperCase();
  return raw || 'PENDING APPROVAL';
}

function payStatusOf(row: PurchaseDto): string {
  const ds = docStatusOf(row);
  if (ds === 'REJECTED' || ds === 'CANCELLED' || ds === 'DELETED') return 'N/A';
  const raw = (row.paymentStatus ?? '').trim().toUpperCase();
  if (raw.includes('PAID') || raw.includes('RETURN')) return raw;
  if (Number(row.pendingApprovalPaymentAmount ?? 0) > 0.009) return 'PAYMENT APPROVAL PENDING';
  return raw || 'PENDING';
}

function isInactivePurchase(row: PurchaseDto): boolean {
  const ds = docStatusOf(row);
  return ds === 'CANCELLED' || ds === 'DELETED' || ds === 'REJECTED';
}

function isApprovalLockedPurchase(row: PurchaseDto): boolean {
  const ds = docStatusOf(row);
  return ds === 'PENDING APPROVAL' || ds === 'DRAFT';
}

function isFinanciallyLockedPurchase(row: PurchaseDto): boolean {
  const ps = (row.paymentStatus ?? '').toUpperCase();
  return (
    Number(row.paidAmount ?? 0) > 0.009 ||
    Number(row.pendingApprovalPaymentAmount ?? 0) > 0.009 ||
    /PAID|SETTLED|PARTIAL/.test(ps)
  );
}

function isReturnEligiblePurchase(row: PurchaseDto, settlement?: ReturnSettlementDto): boolean {
  if (docStatusOf(row) !== 'APPROVED') return false;
  const total = Number(row.totalAmount ?? 0);
  const paid = Number(row.paidAmount ?? 0);
  const ps = (row.paymentStatus ?? '').toUpperCase();
  const isFullyPaid = ps === 'PAID' || ps === 'SETTLED' || (total > 0 && paid + 0.009 >= total);
  if (!isFullyPaid) return false;
  const rs = (settlement?.returnStatus ?? '').trim().toUpperCase();
  const blocked = new Set(['FULLY RETURNED', 'RETURNED', 'RETURN APPROVAL PENDING', 'RETURN PENDING']);
  if (blocked.has(rs) || blocked.has(ps)) {
    return false;
  }
  return true;
}

export function PurchasesRegisterPage({ onOpenEditor }: { onOpenEditor: (purchase?: PurchaseDto) => void }) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [preset, setPreset] = useState<QuickDatePreset>('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [search, setSearch] = useState('');
  const [supplierFilter, setSupplierFilter] = useState('');
  const [docStatusFilter, setDocStatusFilter] = useState('');
  const [payStatusFilter, setPayStatusFilter] = useState('');
  const [returnStatusFilter, setReturnStatusFilter] = useState('');
  const [mailFilter, setMailFilter] = useState('');

  const [inspected, setInspected] = useState<PurchaseDto | null>(null);
  const [inspectInitialTab, setInspectInitialTab] = useState<string>('items');
  const [payDoc, setPayDoc] = useState<PurchaseDto | null>(null);
  const [multiBillOpen, setMultiBillOpen] = useState(false);
  const [postingDoc, setPostingDoc] = useState<{ type: string; no: string } | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PurchaseDto | null>(null);
  const [barcodeDoc, setBarcodeDoc] = useState<PurchaseDto | null>(null);
  const [liveStatusDoc, setLiveStatusDoc] = useState<PurchaseDto | null>(null);
  const [emailDoc, setEmailDoc] = useState<PurchaseDto | null>(null);
  const [waDoc, setWaDoc] = useState<PurchaseDto | null>(null);
  const [returnDoc, setReturnDoc] = useState<PurchaseDto | null>(null);
  const [auditDoc, setAuditDoc] = useState<PurchaseDto | null>(null);
  const [notesDoc, setNotesDoc] = useState<PurchaseDto | null>(null);
  const [notesText, setNotesText] = useState('');
  const [rejectDoc, setRejectDoc] = useState<PurchaseDto | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [guideOpen, setGuideOpen] = useState(false);
  const [attachDoc, setAttachDoc] = useState<PurchaseDto | null>(null);
  const [attachFile, setAttachFile] = useState<File | null>(null);
  const [exporting, setExporting] = useState(false);
  const [highlightedRowId, setHighlightedRowId] = useState<number | string | null>(null);

  const { pushToast } = useToast();
  const appDialog = useAppDialog();
  const qc = useQueryClient();
  const { isAdmin, hasPermission, allowedSubSection } = useAuth();
  const { state: settings } = useSettings();
  const { openDeepLink, consumeForView } = useDeepLink();

  const canCreate = isAdmin || hasPermission('PURCHASE.CREATE');
  const canEdit = isAdmin || hasPermission('PURCHASE.EDIT');
  const canDelete = isAdmin || hasPermission('PURCHASE.DELETE');
  const canApprove = isAdmin || hasPermission('PURCHASE.APPROVE');
  const canExport = isAdmin || hasPermission('PURCHASE.EXPORT');
  const canEmail = isAdmin || hasPermission('PURCHASE.EMAIL') || allowedSubSection('PURCHASE', 'EMAIL') || hasPermission('COMMUNICATION.CREATE');
  const canWhatsapp = isAdmin || hasPermission('PURCHASE.WHATSAPP') || allowedSubSection('PURCHASE', 'WHATSAPP') || canEmail;

  const presetRange = resolveDatePreset(preset);
  const effFrom = fromDate || presetRange.from;
  const effTo = toDate || presetRange.to;

  useEffect(() => {
    const target = consumeForView('purchases');
    if (!target) return;
    if (target.reference && (target.action === 'PAYMENT' || target.reference.toUpperCase().startsWith('PRF'))) {
      openDeepLink({ moduleKey: 'PURCHASE_PAYMENT', reference: target.reference, action: 'PAYMENT', source: target.source || 'Purchase Register' });
      return;
    }
    if (target.reference) {
      setPreset('ALL');
      setFromDate('');
      setToDate('');
      setSearch(target.reference);
      setPage(1);
      setHighlightedRowId(target.recordId ?? target.reference);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [consumeForView]);

  const buildPurchaseParams = (pageIdx: number, size: number, includeSummary: boolean) => {
    const p = new URLSearchParams({
      page: String(pageIdx),
      size: String(size),
      includeSummary: includeSummary ? 'true' : 'false',
      includeOptions: includeSummary ? 'true' : 'false',
    });
    if (search.trim()) p.set('q', search.trim());
    if (supplierFilter) p.set('supplier', supplierFilter);
    if (effFrom) p.set('from', effFrom);
    if (effTo) p.set('to', effTo);
    if (docStatusFilter) p.set('documentStatus', docStatusFilter);
    if (payStatusFilter) p.set('paymentStatus', payStatusFilter);
    if (returnStatusFilter) p.set('returnStatus', returnStatusFilter);
    if (mailFilter) p.set('mail', mailFilter);
    return p;
  };

  const queryUrl = useMemo(() => {
    return `/api/operations/purchases/page?${buildPurchaseParams(Math.max(0, page - 1), pageSize, true).toString()}`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, pageSize, search, supplierFilter, effFrom, effTo, docStatusFilter, payStatusFilter, returnStatusFilter, mailFilter]);

  const query = useQuery({
    queryKey: ['operations', 'purchases', queryUrl],
    queryFn: async ({ signal }) => (await apiRequest<PurchasePageDto>(queryUrl, { signal })).data,
  });

  const rows = useMemo(() => query.data?.rows ?? [], [query.data?.rows]);

  const invoiceListParam = useMemo(() => rows.map((r) => r.invoiceNo).filter(Boolean).join(','), [rows]);
  const settlementsQ = useQuery({
    queryKey: ['returns', 'settlements', 'PURCHASE RETURN', invoiceListParam],
    enabled: Boolean(invoiceListParam),
    queryFn: async ({ signal }) =>
      (await apiRequest<ReturnSettlementDto[]>(`/api/returns/settlements?type=${encodeURIComponent('PURCHASE RETURN')}&invoices=${encodeURIComponent(invoiceListParam)}`, { signal })).data ?? [],
  });

  const settlementByInvoice = useMemo(() => {
    const m = new Map<string, ReturnSettlementDto>();
    for (const s of settlementsQ.data ?? []) {
      if (s.invoiceNo) m.set(s.invoiceNo, s);
    }
    return m;
  }, [settlementsQ.data]);

  const inspectDetailQ = useQuery({
    queryKey: ['operations', 'purchases', 'by-invoice', inspected?.invoiceNo],
    enabled: Boolean(inspected?.invoiceNo),
    queryFn: async ({ signal }) =>
      (await apiRequest<PurchaseDto>(`/api/operations/purchases/by-invoice?invoiceNo=${encodeURIComponent(inspected?.invoiceNo ?? '')}`, { signal })).data,
  });

  const inspectPaymentsQ = useQuery({
    queryKey: ['support', 'payments', 'PURCHASE', inspected?.id],
    enabled: Boolean(inspected?.id),
    queryFn: async ({ signal }) =>
      (await apiRequest<PaymentRowDto[]>(`/api/support/payments?type=PURCHASE&id=${inspected?.id}`, { signal })).data ?? [],
  });

  const inspectLinkagesQ = useQuery({
    queryKey: ['bank-statements', 'linkage', 'PURCHASE', inspected?.id, inspected?.invoiceNo],
    enabled: Boolean(inspected?.id),
    queryFn: async ({ signal }) =>
      (await apiRequest<DocumentLinkageDto>(
        `/api/bank-statements/linkage?type=PURCHASE&id=${inspected?.id}&docNo=${encodeURIComponent(inspected?.invoiceNo ?? '')}`,
        { signal }
      )).data,
  });

  const auditQ = useQuery({
    queryKey: ['support', 'activity', 'PURCHASE', auditDoc?.id],
    enabled: Boolean(auditDoc?.id),
    queryFn: async ({ signal }) =>
      (await apiRequest<{ id?: number; action?: string; detail?: string; userName?: string; createdAt?: string }[]>(
        `/api/support/activity?type=PURCHASE&id=${auditDoc?.id}`,
        { signal }
      )).data ?? [],
  });

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ['operations', 'purchases'] });
    void qc.invalidateQueries({ queryKey: ['returns'] });
    void qc.invalidateQueries({ queryKey: ['support', 'payments'] });
    void qc.invalidateQueries({ queryKey: ['supplier-360'] });
  };

  const actionMut = useMutation({
    mutationFn: async ({ url, method = 'POST', body }: { url: string; method?: 'POST' | 'PUT' | 'DELETE'; body?: unknown }) =>
      apiRequest<{ success?: boolean; message?: string }>(url, { method, body }),
    onSuccess: (res) => {
      pushToast({
        tone: res.staged ? 'warning' : 'success',
        title: res.staged ? 'Staged (HTTP 202)' : 'Purchase Updated',
        body: res.staged?.userMessage ?? res.data?.message,
      });
      setRejectDoc(null);
      setRejectReason('');
      setNotesDoc(null);
      setInspected(null);
      invalidateAll();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Action Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const duplicatePurchase = async (r: PurchaseDto) => {
    try {
      const full = (await apiRequest<PurchaseDto>(`/api/operations/purchases/by-invoice?invoiceNo=${encodeURIComponent(r.invoiceNo)}`)).data ?? r;
      onOpenEditor({
        ...full,
        id: 0,
        invoiceNo: '',
        documentStatus: 'PENDING APPROVAL',
        paymentStatus: 'PENDING',
        paidAmount: 0,
        emailSent: false,
        rowVersion: 0,
      });
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Duplicate Failed', body: err instanceof Error ? err.message : 'Error' });
    }
  };

  const uploadAttachMut = useMutation({
    mutationFn: async () => {
      if (!attachDoc || !attachFile) throw new Error('Select a file to attach.');
      return uploadBinary(
        `/api/support/documents/PURCHASE/${attachDoc.id}/attachment-file?rowVersion=${attachDoc.rowVersion ?? 0}`,
        attachFile,
        attachFile.name
      );
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Attachment Uploaded', body: attachFile?.name });
      setAttachDoc(null);
      setAttachFile(null);
      void qc.invalidateQueries({ queryKey: ['operations', 'purchases'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Upload Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const handleOpenAttachment = async (doc: PurchaseDto) => {
    try {
      const res = await fetchAuthenticatedBlob(
        `/api/support/documents/PURCHASE/${doc.id}/attachment-file`,
        doc.attachmentPath || `${doc.invoiceNo}-attachment`
      );
      window.open(res.blobUrl, '_blank', 'noopener');
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Attachment Open Failed', body: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handleDownloadAttachment = async (doc: PurchaseDto) => {
    try {
      const res = await fetchAuthenticatedBlob(
        `/api/support/documents/PURCHASE/${doc.id}/attachment-file`,
        doc.attachmentPath || `${doc.invoiceNo}-attachment`
      );
      const a = document.createElement('a');
      a.href = res.blobUrl;
      a.download = res.filename;
      a.click();
      URL.revokeObjectURL(res.blobUrl);
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Download Failed', body: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handleCopyLiveStatus = async (doc: PurchaseDto) => {
    try {
      const res = await apiRequest<{ value?: string }>(
        `/api/support/payment-status-token?invoiceNo=${encodeURIComponent(doc.invoiceNo)}&totalAmount=${encodeURIComponent(String(doc.totalAmount ?? 0))}`
      );
      const url = res.data?.value
        ? `${window.location.origin}/payment-status?inv=${encodeURIComponent(doc.invoiceNo)}&token=${encodeURIComponent(res.data.value)}`
        : '';
      if (!url) throw new Error('Token unavailable.');
      await navigator.clipboard?.writeText(url);
      pushToast({ tone: 'success', title: 'Live Status Link Copied', body: doc.invoiceNo });
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Copy Failed', body: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handleDownloadExcel = async (doc: PurchaseDto) => {
    try {
      await downloadOfficialDocument('PURCHASE', doc.invoiceNo, 'XLSX');
      pushToast({ tone: 'success', title: 'Excel Downloaded', body: doc.invoiceNo });
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Excel Download Failed', body: err instanceof Error ? err.message : 'Error' });
    }
  };

  const resetFilters = () => {
    setPreset('ALL');
    setFromDate('');
    setToDate('');
    setSearch('');
    setSupplierFilter('');
    setDocStatusFilter('');
    setPayStatusFilter('');
    setReturnStatusFilter('');
    setMailFilter('');
    setPage(1);
  };

  const m = query.data?.metrics;
  const sumTotal = query.data?.filteredTotals?.total ?? rows.reduce((s, r) => s + Number(r.totalAmount ?? 0), 0);
  const sumPaid = query.data?.filteredTotals?.paid ?? rows.reduce((s, r) => s + Number(r.paidAmount ?? 0), 0);
  const sumDue = query.data?.filteredTotals?.balance ?? Math.max(0, sumTotal - sumPaid);

  const kpis: KpiCardItem[] = [
    {
      id: 'active',
      label: 'Active Purchases',
      value: formatInr(m?.totalPurchases ?? sumTotal),
      icon: 'purchase',
      tone: 'primary',
      sublabel: `${m?.activeDocuments ?? query.data?.totalRows ?? rows.length} active`,
    },
    {
      id: 'orders',
      label: 'Total Orders',
      value: String(m?.activeDocuments ?? query.data?.totalRows ?? rows.length),
      icon: 'ledger',
      tone: 'success',
      sublabel: 'Accounting-active orders',
    },
    {
      id: 'suppliers',
      label: 'Total Suppliers',
      value: String(m?.suppliers ?? 0),
      icon: 'supplier',
      tone: 'orange',
      sublabel: 'Suppliers',
    },
    {
      id: 'items',
      label: 'Total Items',
      value: String(Math.round(m?.itemQuantity ?? 0)),
      icon: 'item',
      tone: 'danger',
      sublabel: 'Items',
    },
    {
      id: 'paid',
      label: 'Total Paid',
      value: formatInr(m?.paidAmount ?? sumPaid),
      icon: 'payment',
      tone: 'purple',
      sublabel: !effFrom && !effTo ? 'All time settled' : 'Settled in range',
    },
  ];

  const buildRowActions = (r: PurchaseDto): ActionMenuItem[] => {
    const inactive = isInactivePurchase(r);
    const approvalLocked = isApprovalLockedPurchase(r);
    const locked = isFinanciallyLockedPurchase(r);
    const isPaid = payStatusOf(r) === 'PAID';
    const settle = settlementByInvoice.get(r.invoiceNo);
    const canRet = isReturnEligiblePurchase(r, settle);
    const hasReturns = Boolean(settle?.returnStatus && !/NONE|^$/i.test(settle.returnStatus));
    const isPendingApproval = docStatusOf(r) === 'PENDING APPROVAL';

    return [
      { id: 'view', label: 'View Purchase', icon: 'view', onSelect: () => { setInspectInitialTab('items'); setInspected(r); } },
      { id: 'audit', label: 'Audit Trail', icon: 'audit', onSelect: () => setAuditDoc(r) },
      { id: 'edit', label: 'Edit Purchase', icon: 'edit', disabled: !canEdit || inactive || locked, onSelect: () => onOpenEditor(r) },
      { id: 'dup', label: 'Duplicate Purchase', icon: 'duplicate', disabled: !canCreate, onSelect: () => void duplicatePurchase(r) },
      { id: 'pdf', label: 'Preview / Download PDF', icon: 'pdf', dividerBefore: true, onSelect: () => setPdfDoc(r) },
      { id: 'barcode', label: 'Print Inward Barcode Label', icon: 'barcode', onSelect: () => setBarcodeDoc(r) },
      { id: 'excel', label: 'View / Download Excel', icon: 'excel', onSelect: () => void handleDownloadExcel(r) },
      { id: 'email', label: 'Send Email', icon: 'email', disabled: !canEmail || approvalLocked, onSelect: () => setEmailDoc(r) },
      { id: 'wa', label: 'Send WhatsApp', icon: 'whatsapp', disabled: !canWhatsapp || approvalLocked, onSelect: () => setWaDoc(r) },
      { id: 'pay', label: 'Record Payment', icon: 'payment', dividerBefore: true, disabled: inactive || approvalLocked || isPaid, onSelect: () => setPayDoc(r) },
      { id: 'ret', label: 'Create Purchase Return', icon: 'return', disabled: !canRet, onSelect: () => setReturnDoc(r) },
      {
        id: 'view-ret',
        label: 'View Returns & Approvals',
        icon: 'return',
        disabled: !hasReturns,
        onSelect: () => openDeepLink({ moduleKey: 'PURCHASE_RETURN', reference: r.invoiceNo, source: 'Purchase Register' }),
      },
      { id: 'notes', label: 'Notes / Remarks', icon: 'edit', onSelect: () => { setNotesDoc(r); setNotesText(r.notes ?? r.remarks ?? ''); } },
      { id: 'linkages', label: 'View Linkages', icon: 'link', dividerBefore: true, onSelect: () => { setInspectInitialTab('linkages'); setInspected(r); } },
      { id: 'attach', label: 'Attach Document...', icon: 'attachment', disabled: !canEdit, onSelect: () => { setAttachDoc(r); setAttachFile(null); } },
      { id: 'posting', label: 'View Posting Flow (GL/Stock/GST)', icon: 'ledger', onSelect: () => setPostingDoc({ type: 'PURCHASE', no: r.invoiceNo }) },
      { id: 'live', label: 'View Live Bill Status', icon: 'view', onSelect: () => setLiveStatusDoc(r) },
      { id: 'copy-live', label: 'Copy Live Status Link', icon: 'duplicate', onSelect: () => void handleCopyLiveStatus(r) },
      { id: 'eway', label: 'E-Way Bill & Transit', icon: 'challan', onSelect: () => openDeepLink({ moduleKey: 'COMPLIANCE', reference: r.invoiceNo, source: 'Purchase Register' }) },
      ...(isPendingApproval && canApprove
        ? [
            { id: 'approve', label: 'Approve Purchase', icon: 'approve' as const, dividerBefore: true, onSelect: () => actionMut.mutate({ url: `/api/operations/purchases/approve?invoiceNo=${encodeURIComponent(r.invoiceNo)}` }) },
            { id: 'reject', label: 'Reject Purchase', icon: 'reject' as const, onSelect: () => setRejectDoc(r) },
          ]
        : []),
      {
        id: 'cancel',
        label: 'Cancel Purchase',
        icon: 'cancel',
        dividerBefore: true,
        disabled: !canEdit || inactive || locked,
        onSelect: () => {
          void appDialog.confirm({
            title: 'Cancel Purchase',
            message: `Cancel Purchase ${r.invoiceNo}?`,
            detail: 'Inventory inward stock and purchase postings will be reversed safely.',
            tone: 'warning',
            confirmLabel: 'Cancel Purchase',
            confirmRole: 'warning',
          }).then((ok) => {
            if (ok) actionMut.mutate({ url: `/api/operations/purchases/cancel?invoiceNo=${encodeURIComponent(r.invoiceNo)}` });
          });
        },
      },
      {
        id: 'delete',
        label: 'Delete Purchase',
        icon: 'delete',
        disabled: !canDelete || locked,
        onSelect: () => {
          void appDialog.confirm({
            title: 'Delete Purchase',
            message: `Delete Purchase ${r.invoiceNo}? This action cannot be undone.`,
            detail: 'The purchase record will be removed from the active register while retaining backend audit history.',
            tone: 'delete',
            confirmLabel: 'Delete Purchase',
            confirmRole: 'delete',
          }).then((ok) => {
            if (ok) actionMut.mutate({ url: `/api/operations/purchases?invoiceNo=${encodeURIComponent(r.invoiceNo)}`, method: 'DELETE' });
          });
        },
      },
    ];
  };

  const columns = useMemo<ColumnDef<PurchaseDto>[]>(
    () => [
      {
        accessorKey: 'invoiceNo',
        header: 'Invoice No.',
        cell: ({ row }) => (
          <ErpButton size="sm" roleVariant="ghost" onClick={() => setInspected(row.original)}>
            <span className="erp-mono erp-fg-orange font-bold">{row.original.invoiceNo}</span>
          </ErpButton>
        ),
      },
      { accessorKey: 'invoiceDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.invoiceDate) },
      { id: 'supplier', header: 'Supplier', cell: ({ row }) => partyNameOf(row.original.supplier) || '—' },
      { accessorKey: 'warehouse', header: 'Godown', cell: ({ row }) => row.original.warehouse || '—' },
      { id: 'mobile', header: 'Mobile', cell: ({ row }) => partyPhoneOf(row.original.supplier) || row.original.contactPersonMobile || '—' },
      { accessorKey: 'totalAmount', header: 'Amount', cell: ({ row }) => <span className="erp-mono erp-fg-orange font-bold">{formatInr(row.original.totalAmount ?? 0)}</span>, meta: { align: 'right' } },
      { accessorKey: 'paidAmount', header: 'Paid', cell: ({ row }) => <span className="erp-mono erp-fg-success">{formatInr(row.original.paidAmount ?? 0)}</span>, meta: { align: 'right' } },
      { id: 'pending', header: 'Pending', cell: ({ row }) => <span className="erp-mono erp-fg-danger">{formatInr(purchaseDueAmount(row.original))}</span>, meta: { align: 'right' } },
      { accessorKey: 'dueDate', header: 'Payment Due', cell: ({ row }) => formatBusinessDate(row.original.dueDate) },
      { id: 'docStatus', header: 'Document Status', cell: ({ row }) => <StatusBadge status={docStatusOf(row.original)} />, meta: { align: 'center' } },
      { id: 'payStatus', header: 'Payment Status', cell: ({ row }) => <StatusBadge status={payStatusOf(row.original)} />, meta: { align: 'center' } },
      {
        id: 'retStatus',
        header: 'Return Status',
        cell: ({ row }) => <StatusBadge status={settlementByInvoice.get(row.original.invoiceNo)?.returnStatus || 'NONE'} tone={settlementByInvoice.get(row.original.invoiceNo)?.returnStatus ? 'warning' : 'neutral'} />,
        meta: { align: 'center' },
      },
      { id: 'mail', header: 'Email', cell: ({ row }) => <StatusBadge status={row.original.emailSent ? 'SENT' : 'PENDING'} tone={row.original.emailSent ? 'success' : 'neutral'} />, meta: { align: 'center' } },
      { id: 'actions', header: 'Actions', cell: ({ row }) => <ActionMenu items={buildRowActions(row.original)} />, meta: { align: 'center' } },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [settlementByInvoice, canCreate, canEdit, canDelete, canApprove, canEmail, canWhatsapp]
  );

  const inspectedFull = inspectDetailQ.data ?? inspected;
  const inspectedLines = inspectedFull?.lines ?? [];
  const inspectedLineColumns = useMemo<ColumnDef<SaleLineDto & { id: number }>[]>(
    () => [
      { id: 'idx', header: '#', cell: ({ row }) => row.index + 1, meta: { align: 'center' } },
      { accessorKey: 'itemCode', header: 'Item Code', cell: ({ row }) => <span className="erp-mono">{row.original.itemCode || '—'}</span> },
      { accessorKey: 'itemDescription', header: 'Item Description', cell: ({ row }) => row.original.itemDescription || '—' },
      { accessorKey: 'itemHsn', header: 'HSN / SAC', cell: ({ row }) => row.original.itemHsn || '—' },
      { accessorKey: 'itemUnit', header: 'Unit', cell: ({ row }) => row.original.itemUnit || '—' },
      { accessorKey: 'warehouseName', header: 'Godown', cell: ({ row }) => row.original.warehouseName || inspectedFull?.warehouse || '—' },
      { accessorKey: 'quantity', header: 'Quantity', cell: ({ row }) => <span className="erp-mono">{row.original.quantity ?? 0}</span>, meta: { align: 'right' } },
      { accessorKey: 'rate', header: 'Rate', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.rate ?? 0)}</span>, meta: { align: 'right' } },
      { accessorKey: 'discountPercent', header: 'Discount', cell: ({ row }) => <span className="erp-mono">{row.original.discountPercent ?? 0}%</span>, meta: { align: 'right' } },
      { accessorKey: 'gstPercent', header: 'GST %', cell: ({ row }) => <span className="erp-mono">{row.original.gstPercent ?? 0}%</span>, meta: { align: 'right' } },
      {
        id: 'gstAmt',
        header: 'GST Amount',
        cell: ({ row }) => {
          const taxable = (Number(row.original.quantity ?? 0) * Number(row.original.rate ?? 0)) - Number(row.original.discountAmount ?? 0);
          return <span className="erp-mono erp-fg-warning">{formatInr((taxable * Number(row.original.gstPercent ?? 0)) / 100)}</span>;
        },
        meta: { align: 'right' },
      },
      { accessorKey: 'totalAmount', header: 'Line Total', cell: ({ row }) => <span className="erp-mono erp-fg-orange font-bold">{formatInr(row.original.totalAmount ?? 0)}</span>, meta: { align: 'right' } },
    ],
    [inspectedFull?.warehouse]
  );

  const exportAllFiltered = async (format: 'XLSX' | 'CSV' | 'PDF') => {
    setExporting(true);
    try {
      const all = await fetchAllFilteredPages<PurchaseDto>(
        (idx, size) => `/api/operations/purchases/page?${buildPurchaseParams(idx, size, false).toString()}`
      );
      const headers = ['Invoice No.', 'Date', 'Supplier', 'Godown', 'Mobile', 'Amount', 'Paid', 'Pending', 'Payment Due', 'Document Status', 'Payment Status', 'Return Status', 'Email'];
      const mapped = all.map((r) => [
        r.invoiceNo,
        formatBusinessDate(r.invoiceDate),
        partyNameOf(r.supplier),
        r.warehouse ?? '',
        partyPhoneOf(r.supplier) || r.contactPersonMobile || '',
        r.totalAmount ?? 0,
        r.paidAmount ?? 0,
        purchaseDueAmount(r),
        formatBusinessDate(r.dueDate),
        docStatusOf(r),
        payStatusOf(r),
        settlementByInvoice.get(r.invoiceNo)?.returnStatus ?? 'NONE',
        r.emailSent ? 'SENT' : 'PENDING',
      ]);
      if (format === 'XLSX') {
        triggerXlsxDownload('purchase-register.xlsx', 'Purchase Register', headers, mapped);
        recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'XLSX', moduleName: 'PURCHASE', fileName: 'purchase-register.xlsx', status: 'COMPLETED' });
        pushToast({ tone: 'success', title: 'Export All Complete', body: `${all.length} purchase bill(s) exported to Excel.` });
      } else if (format === 'CSV') {
        triggerCsvDownload('purchase-register.csv', headers, mapped);
        recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'CSV', moduleName: 'PURCHASE', fileName: 'purchase-register.csv', status: 'COMPLETED' });
        pushToast({ tone: 'success', title: 'Export All Complete', body: `${all.length} purchase bill(s) exported to CSV.` });
      } else {
        openPrintableRegisterPdf({
          title: 'Purchase Register',
          companyName: settings.companyName,
          subtitle: `${all.length} filtered bill(s) • ${effFrom || 'All Dates'} to ${effTo || 'Today'}`,
          headers,
          rows: mapped,
          moduleName: 'PURCHASE',
        });
      }
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Export Failed', body: err instanceof Error ? err.message : 'Error' });
    } finally {
      setExporting(false);
    }
  };

  const supplierOptions = query.data?.suppliers ?? [];

  return (
    <>
      <RegisterPageTemplate
        title="Purchase Register"
        subtitle="Manage supplier purchases, payments and purchase communication"
        icon="purchase"
        actions={
          <div className="flex flex-wrap gap-2">
            <ErpButton roleVariant="secondary" size="sm" icon="view" onClick={() => setGuideOpen(true)}>Screen Guide</ErpButton>
            <ErpButton roleVariant="secondary" size="sm" icon="payment" onClick={() => setMultiBillOpen(true)}>Multi-Bill Payment</ErpButton>
            <ErpButton roleVariant="create" size="sm" icon="create" disabled={!canCreate} onClick={() => onOpenEditor(undefined)}>Create Purchase</ErpButton>
          </div>
        }
        kpis={query.isError ? <div className="erp-card p-4 erp-tone-danger text-sm font-semibold">Failed to load purchases.</div> : <KpiCardRow items={kpis} />}
        filters={
          <div className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              <ErpInput placeholder="Search invoice, supplier, mobile or GSTIN..." value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
              <ErpSelect value={supplierFilter} onChange={(e) => { setSupplierFilter(e.target.value); setPage(1); }}>
                <option value="">All Suppliers</option>
                {supplierOptions.map((s) => <option key={s} value={s}>{s}</option>)}
              </ErpSelect>
              <ErpDatePicker value={fromDate} onChange={(v) => { setFromDate(v); setPage(1); }} />
              <ErpDatePicker value={toDate} onChange={(v) => { setToDate(v); setPage(1); }} />
              <ErpSelect value={docStatusFilter} onChange={(e) => { setDocStatusFilter(e.target.value); setPage(1); }}>
                <option value="">All Document Statuses</option>
                <option value="PENDING APPROVAL">PENDING APPROVAL</option>
                <option value="APPROVED">APPROVED</option>
                <option value="REJECTED">REJECTED</option>
                <option value="CANCELLED">CANCELLED</option>
              </ErpSelect>
              <ErpSelect value={payStatusFilter} onChange={(e) => { setPayStatusFilter(e.target.value); setPage(1); }}>
                <option value="">All Payment Statuses</option>
                <option value="PAID">PAID</option>
                <option value="PARTIAL">PARTIAL</option>
                <option value="PENDING">PENDING</option>
              </ErpSelect>
              <ErpSelect value={returnStatusFilter} onChange={(e) => { setReturnStatusFilter(e.target.value); setPage(1); }}>
                <option value="">All Return Statuses</option>
                <option value="NONE">NONE</option>
                <option value="RETURNED">RETURNED</option>
                <option value="PARTIAL RETURN">PARTIAL RETURN</option>
              </ErpSelect>
              <ErpSelect value={mailFilter} onChange={(e) => { setMailFilter(e.target.value); setPage(1); }}>
                <option value="">All Email Statuses</option>
                <option value="SENT">SENT</option>
                <option value="PENDING">PENDING</option>
              </ErpSelect>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <QuickDatePresetsBar value={preset} onChange={(p) => { setPreset(p); setFromDate(''); setToDate(''); setPage(1); }} />
              <div className="flex flex-wrap gap-2">
                {canExport ? (
                  <ExportMenu
                    exporting={exporting}
                    onExportExcel={() => void exportAllFiltered('XLSX')}
                    onExportCsv={() => void exportAllFiltered('CSV')}
                    onExportPdf={() => void exportAllFiltered('PDF')}
                  />
                ) : (
                  <ExportMenu />
                )}
                <ErpButton roleVariant="secondary" size="sm" icon="filter" onClick={resetFilters}>Reset</ErpButton>
                <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void query.refetch()}>Refresh</ErpButton>
              </div>
            </div>
          </div>
        }
        table={
          <ErpDataTable
            data={rows}
            columns={columns}
            isLoading={query.isLoading}
            onRowClick={(r) => setInspected(r)}
            page={page}
            pageSize={pageSize}
            totalRows={query.data?.totalRows ?? rows.length}
            onPageChange={setPage}
            onPageSizeChange={(n) => { setPageSize(n); setPage(1); }}
            highlightedRowId={highlightedRowId}
            hideCsvButton
            onExportCsv={() => void exportAllFiltered('CSV')}
            footerTotals={{
              invoiceNo: 'Totals',
              totalAmount: <span className="erp-mono erp-fg-orange">{formatInr(sumTotal)}</span>,
              paidAmount: <span className="erp-mono erp-fg-success">{formatInr(sumPaid)}</span>,
              pending: <span className="erp-mono erp-fg-danger">{formatInr(sumDue)}</span>,
            }}
            emptyMessage={query.isLoading ? 'Loading purchases...' : 'No purchases found. Adjust filters or create a new Purchase.'}
          />
        }
      />

      {inspectedFull ? (
        <DocumentInspectionModal
          open
          initialTabId={inspectInitialTab}
          docNumber={inspectedFull.invoiceNo}
          partyName={`${partyNameOf(inspectedFull.supplier) || '—'}${inspectedFull.supplier?.gstin || inspectedFull.billingGstin ? ` • ${inspectedFull.supplier?.gstin || inspectedFull.billingGstin}` : ''}`}
          status={payStatusOf(inspectedFull)}
          overviewCards={[
            { label: 'Total Amount', value: formatInr(inspectedFull.totalAmount ?? 0), tone: 'orange', icon: 'purchase' },
            { label: 'Subtotal', value: formatInr(inspectedFull.subtotal ?? 0), tone: 'primary', icon: 'amount' },
            { label: 'Input GST', value: formatInr(inspectedFull.gstAmount ?? 0), tone: 'warning', icon: 'tax' },
            { label: 'Pending Payable', value: formatInr(purchaseDueAmount(inspectedFull)), tone: 'danger', icon: 'wallet' },
          ]}
          tabs={[
            {
              id: 'items',
              label: `Purchased Items (${inspectedLines.length})`,
              icon: 'item',
              badge: inspectedLines.length,
              content: (
                <ErpDataTable
                  data={inspectedLines.map((l, idx) => ({ ...l, id: idx + 1 }))}
                  columns={inspectedLineColumns}
                  emptyMessage="No purchased line items recorded."
                />
              ),
            },
            {
              id: 'payments',
              label: 'Payments & Allocations',
              icon: 'payment',
              badge: inspectPaymentsQ.data?.length ?? 0,
              content: (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-2">
                    <ErpButton
                      size="sm"
                      roleVariant="save"
                      icon="payment"
                      disabled={isInactivePurchase(inspectedFull) || isApprovalLockedPurchase(inspectedFull) || payStatusOf(inspectedFull) === 'PAID'}
                      onClick={() => setPayDoc(inspectedFull)}
                    >
                      Record Payment
                    </ErpButton>
                    <ErpButton size="sm" roleVariant="secondary" icon="ledger" onClick={() => setPostingDoc({ type: 'PURCHASE', no: inspectedFull.invoiceNo })}>
                      View Posting Flow
                    </ErpButton>
                  </div>
                  <PaymentHistoryList
                    payments={inspectPaymentsQ.data ?? []}
                    documentType="PURCHASE"
                    documentNo={inspectedFull.invoiceNo}
                    partyName={partyNameOf(inspectedFull.supplier)}
                    partyEmail={partyEmailOf(inspectedFull.supplier)}
                    partyPhone={partyPhoneOf(inspectedFull.supplier)}
                    onRefresh={() => void inspectPaymentsQ.refetch()}
                  />
                </div>
              ),
            },
            {
              id: 'attachments',
              label: 'Attachments',
              icon: 'attachment',
              content: (
                <div className="erp-card p-4 space-y-3 text-xs">
                  <div className="font-bold">{inspectedFull.attachmentPath || 'No document attached yet.'}</div>
                  <div className="flex flex-wrap gap-2">
                    <ErpButton size="sm" roleVariant="view" icon="view" disabled={!inspectedFull.attachmentPath} onClick={() => void handleOpenAttachment(inspectedFull)}>Open File</ErpButton>
                    <ErpButton size="sm" roleVariant="export" icon="export" disabled={!inspectedFull.attachmentPath} onClick={() => void handleDownloadAttachment(inspectedFull)}>Download</ErpButton>
                    <ErpButton size="sm" roleVariant="create" icon="attachment" disabled={!canEdit} onClick={() => { setAttachDoc(inspectedFull); setAttachFile(null); }}>Upload Document</ErpButton>
                  </div>
                </div>
              ),
            },
            {
              id: 'logistics',
              label: 'Logistics & Terms',
              icon: 'challan',
              content: (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="erp-card p-3 space-y-1"><div className="font-bold">Billing Address &amp; GSTIN</div><div>{inspectedFull.billingAddress || '—'}</div><div className="erp-mono">{inspectedFull.billingGstin || '—'}</div></div>
                  <div className="erp-card p-3 space-y-1"><div className="font-bold">Delivery Address &amp; GSTIN</div><div>{inspectedFull.deliveryAddress || inspectedFull.billingAddress || '—'}</div><div className="erp-mono">{inspectedFull.deliveryGstin || inspectedFull.billingGstin || '—'}</div></div>
                  <div className="erp-card p-3 space-y-1"><div className="font-bold">Commercial Terms</div><div>Godown: {inspectedFull.warehouse || '—'}</div><div>Payment Terms: {inspectedFull.paymentTerms || '—'}</div><div>PO / Ref: {inspectedFull.orderNo || inspectedFull.referenceNo || '—'}</div><div>PO Date: {formatBusinessDate(inspectedFull.poDate)}</div></div>
                  <div className="erp-card p-3 space-y-1"><div className="font-bold">Transport &amp; Notes</div><div>Transporter: {inspectedFull.transporter || '—'} ({inspectedFull.transporterGstin || '—'})</div><div>Vehicle: {inspectedFull.vehicleNumber || '—'}</div><div>Contact: {inspectedFull.contactPerson || '—'} {inspectedFull.contactPersonMobile || ''}</div><div>Notes: {inspectedFull.notes || inspectedFull.remarks || '—'}</div></div>
                </div>
              ),
            },
            {
              id: 'linkages',
              label: 'Linked Records',
              icon: 'link',
              badge: inspectLinkagesQ.data?.linkages?.length ?? 0,
              content: (() => {
                const retSettle = settlementByInvoice.get(inspectedFull.invoiceNo);
                return (
                  <div className="space-y-3 text-xs">
                    <div className="space-y-1.5">
                      <strong>Returns &amp; Debit Notes</strong>
                      {retSettle ? (
                        <div className="erp-card p-2.5 flex flex-wrap items-center justify-between gap-2">
                          <div>Return Status: <StatusBadge status={retSettle.returnStatus ?? 'N/A'} /> • Approved: <strong className="erp-mono">{formatInr(retSettle.approvedReturnAmount ?? 0)}</strong> • Refunded: <strong className="erp-mono">{formatInr(retSettle.settledAmount ?? 0)}</strong></div>
                          <ErpButton size="sm" roleVariant="view" icon="link" onClick={() => openDeepLink({ moduleKey: 'PURCHASE_RETURN', reference: inspectedFull.invoiceNo, source: 'Purchase Inspector' })}>Open Returns</ErpButton>
                        </div>
                      ) : (
                        <p className="erp-fg-neutral m-0">No purchase returns linked to this bill.</p>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      <strong>Bank &amp; Statement Reconciliations ({inspectLinkagesQ.data?.linkages?.length ?? 0})</strong>
                      {inspectLinkagesQ.isLoading ? (
                        <p className="erp-fg-neutral m-0">Checking bank &amp; voucher linkages...</p>
                      ) : inspectLinkagesQ.isError ? (
                        <div className="erp-card p-3 erp-tone-danger flex items-center justify-between gap-2">
                          <span>Unable to load bank linkages: {inspectLinkagesQ.error instanceof Error ? inspectLinkagesQ.error.message : 'Check BANK_EXPENSE.VIEW permission.'}</span>
                          <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void inspectLinkagesQ.refetch()}>Retry</ErpButton>
                        </div>
                      ) : !(inspectLinkagesQ.data?.linkages?.length) ? (
                        <div className="erp-card p-3 erp-fg-neutral">No bank statement or voucher linkages found for {inspectedFull.invoiceNo}.</div>
                      ) : (
                        inspectLinkagesQ.data.linkages.map((lk, idx) => {
                          const ref = lk.statementReference || lk.paymentReference || lk.financeVoucherNo || '';
                          const hasStmtTx = lk.statementTransactionId !== null && lk.statementTransactionId !== undefined;
                          return (
                            <div key={`${ref || 'lk'}-${idx}`} className="erp-card p-3 flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {ref ? (
                                  <ErpButton
                                    size="sm"
                                    roleVariant="ghost"
                                    onClick={() => {
                                      if (hasStmtTx) {
                                        openDeepLink({ moduleKey: 'BANK_STATEMENT', reference: ref, recordId: lk.statementTransactionId, source: 'Purchase Linkages' });
                                      } else if (lk.financeVoucherNo) {
                                        openDeepLink({ moduleKey: lk.financeVoucherNo.startsWith('JV') ? 'JOURNAL' : 'BANK_ENTRY', reference: lk.financeVoucherNo, source: 'Purchase Linkages' });
                                      } else if (lk.paymentReference) {
                                        openDeepLink({ moduleKey: 'PURCHASE_PAYMENT', reference: lk.paymentReference, action: 'PAYMENT', source: 'Purchase Linkages' });
                                      } else {
                                        openDeepLink({ moduleKey: 'PURCHASE_PAYMENT', reference: ref, action: 'PAYMENT', source: 'Purchase Linkages' });
                                      }
                                    }}
                                  >
                                    <span className="font-bold erp-mono erp-fg-primary">{ref}</span>
                                  </ErpButton>
                                ) : <span>LINK</span>}
                                <span className="erp-fg-neutral">{lk.bankName || ''} {lk.bankAccount || ''} • {formatBusinessDate(lk.transactionDate)}</span>
                              </div>
                              <div className="flex items-center gap-2">
                                <StatusBadge status={lk.status || 'LINKED'} tone="info" />
                                <strong className="erp-mono erp-fg-success">{formatInr(lk.allocatedAmount ?? 0)}</strong>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })(),
            },
          ]}
          dockActions={(() => {
            const inactive = isInactivePurchase(inspectedFull);
            const appLocked = isApprovalLockedPurchase(inspectedFull);
            const finLocked = isFinanciallyLockedPurchase(inspectedFull);
            const isPaid = payStatusOf(inspectedFull) === 'PAID';
            const retSettle = settlementByInvoice.get(inspectedFull.invoiceNo);
            const hasRet = Boolean(retSettle && Number(retSettle.approvedReturnAmount ?? 0) > 0);
            const retEligible = isReturnEligiblePurchase(inspectedFull, retSettle);
            return [
              { id: 'edit', label: 'Edit Purchase', icon: 'edit', roleVariant: 'edit', disabled: !canEdit || inactive || finLocked, title: finLocked ? 'Financially locked bill' : inactive ? 'Inactive bill' : undefined, onClick: () => { setInspected(null); onOpenEditor(inspectedFull); } },
              { id: 'dup', label: 'Duplicate Purchase', icon: 'duplicate', roleVariant: 'secondary', disabled: !canCreate || inactive, onClick: () => { setInspected(null); void duplicatePurchase(inspectedFull); } },
              { id: 'pdf', label: 'Purchase Order PDF', icon: 'pdf', roleVariant: 'export', onClick: () => setPdfDoc(inspectedFull) },
              { id: 'barcode', label: 'Barcode', icon: 'barcode', roleVariant: 'secondary', onClick: () => setBarcodeDoc(inspectedFull) },
              { id: 'excel', label: 'Excel', icon: 'excel', roleVariant: 'export', onClick: () => void handleDownloadExcel(inspectedFull) },
              { id: 'email', label: 'Email', icon: 'email', roleVariant: 'comms', disabled: !canEmail || appLocked, title: appLocked ? 'Awaiting approval' : undefined, onClick: () => setEmailDoc(inspectedFull) },
              { id: 'pay', label: 'Record Payment', icon: 'payment', roleVariant: 'save', disabled: inactive || appLocked || isPaid, title: isPaid ? 'Fully paid' : appLocked ? 'Awaiting approval' : undefined, onClick: () => setPayDoc(inspectedFull) },
              ...(hasRet ? [{ id: 'viewRet', label: 'View Return', icon: 'view' as const, roleVariant: 'secondary' as const, onClick: () => openDeepLink({ moduleKey: 'PURCHASE_RETURN', reference: inspectedFull.invoiceNo, source: 'Purchase Inspector' }) }] : []),
              { id: 'ret', label: hasRet ? 'Return Balance' : 'Create Purchase Return', icon: 'return', roleVariant: 'warning', disabled: !retEligible, title: !retEligible ? 'Not eligible for return (must be approved & fully paid with returnable balance)' : undefined, onClick: () => setReturnDoc(inspectedFull) },
              { id: 'audit', label: 'Audit Trail', icon: 'audit', roleVariant: 'secondary', onClick: () => setAuditDoc(inspectedFull) },
              { id: 'posting', label: 'View Posting Flow', icon: 'ledger', roleVariant: 'primary', onClick: () => setPostingDoc({ type: 'PURCHASE', no: inspectedFull.invoiceNo }) },
              { id: 'eway', label: 'E-Way Bill Center', icon: 'challan', roleVariant: 'secondary', onClick: () => openDeepLink({ moduleKey: 'COMPLIANCE', reference: inspectedFull.invoiceNo, source: 'Purchase Inspector' }) },
              ...(docStatusOf(inspectedFull) === 'PENDING APPROVAL' ? [
                { id: 'app', label: 'Approve Purchase', icon: 'approve' as const, roleVariant: 'approve' as const, disabled: !canApprove, onClick: () => actionMut.mutate({ url: `/api/operations/purchases/approve?invoiceNo=${encodeURIComponent(inspectedFull.invoiceNo)}` }) },
                { id: 'rej', label: 'Reject Purchase', icon: 'reject' as const, roleVariant: 'reject' as const, disabled: !canApprove, onClick: () => setRejectDoc(inspectedFull) },
              ] : []),
              { id: 'close', label: 'Close', icon: 'cancel', roleVariant: 'ghost', onClick: () => setInspected(null) },
            ];
          })()}
          onClose={() => setInspected(null)}
        />
      ) : null}

      {payDoc ? (
        <PaymentRecordModal
          open
          documentType="PURCHASE"
          documentId={payDoc.id}
          documentNo={payDoc.invoiceNo}
          partyName={partyNameOf(payDoc.supplier)}
          partyEmail={partyEmailOf(payDoc.supplier)}
          partyPhone={partyPhoneOf(payDoc.supplier)}
          invoiceDate={payDoc.invoiceDate}
          dueDate={payDoc.dueDate}
          totalAmount={payDoc.totalAmount ?? 0}
          paidAmount={payDoc.paidAmount ?? 0}
          dueAmount={purchaseDueAmount(payDoc)}
          emailSent={Boolean(payDoc.emailSent)}
          onClose={() => setPayDoc(null)}
          onRecorded={() => invalidateAll()}
        />
      ) : null}

      <MultiBillReceiptModal open={multiBillOpen} documentType="PURCHASE" onClose={() => setMultiBillOpen(false)} onAllocated={invalidateAll} />
      {postingDoc ? <PostingFlowModal open docType={postingDoc.type} docNo={postingDoc.no} onClose={() => setPostingDoc(null)} /> : null}
      {pdfDoc ? <OfficialDocPreviewModal open type="PURCHASE" docNumber={pdfDoc.invoiceNo} onClose={() => setPdfDoc(null)} /> : null}
      {barcodeDoc ? <DispatchBarcodeModal open docNumber={barcodeDoc.invoiceNo} partyName={partyNameOf(barcodeDoc.supplier)} onClose={() => setBarcodeDoc(null)} /> : null}
      {liveStatusDoc ? <LiveStatusLinkModal open invoiceNo={liveStatusDoc.invoiceNo} totalAmount={liveStatusDoc.totalAmount ?? 0} onClose={() => setLiveStatusDoc(null)} /> : null}
      {emailDoc ? (
        <EmailDispatchModal
          open
          entityType="PURCHASE"
          renderType="PURCHASE"
          entityId={emailDoc.id}
          referenceNo={emailDoc.invoiceNo}
          defaultRecipient={partyEmailOf(emailDoc.supplier)}
          defaultSubject={`Purchase Order ${emailDoc.invoiceNo} — ${settings.companyName}`}
          defaultBody={`Dear ${partyNameOf(emailDoc.supplier) || 'Supplier'},\n\nPlease find attached Purchase document ${emailDoc.invoiceNo} dated ${formatBusinessDate(emailDoc.invoiceDate)} for ${formatInr(emailDoc.totalAmount ?? 0)}.\n\nRegards,\n${settings.companyName}`}
          partyId={emailDoc.supplier?.id ?? null}
          partyType="SUPPLIER"
          partyName={partyNameOf(emailDoc.supplier)}
          totalAmount={Number(emailDoc.totalAmount ?? 0)}
          paidAmount={Number(emailDoc.paidAmount ?? 0)}
          balanceAmount={purchaseDueAmount(emailDoc)}
          statusBadge={payStatusOf(emailDoc)}
          documentDate={emailDoc.invoiceDate}
          dueDate={emailDoc.dueDate}
          onSent={() => invalidateAll()}
          onClose={() => setEmailDoc(null)}
        />
      ) : null}
      {waDoc ? (
        <WhatsappDispatchModal
          open
          documentType="PURCHASE"
          documentNumber={waDoc.invoiceNo}
          documentId={waDoc.id}
          defaultPhone={partyPhoneOf(waDoc.supplier) || waDoc.contactPersonMobile || ''}
          defaultMessage={`Purchase Order ${waDoc.invoiceNo} from ${settings.companyName} for ${formatInr(waDoc.totalAmount ?? 0)} dated ${formatBusinessDate(waDoc.invoiceDate)}.`}
          rowVersion={waDoc.rowVersion ?? 0}
          partyId={waDoc.supplier?.id ?? null}
          partyName={partyNameOf(waDoc.supplier)}
          totalAmount={Number(waDoc.totalAmount ?? 0)}
          balanceAmount={purchaseDueAmount(waDoc)}
          documentDate={waDoc.invoiceDate}
          dueDate={waDoc.dueDate}
          onSent={() => invalidateAll()}
          onClose={() => setWaDoc(null)}
        />
      ) : null}
      {returnDoc ? (
        <CreateSalesReturnModal
          open
          returnType="PURCHASE RETURN"
          invoiceNo={returnDoc.invoiceNo}
          partyId={Number(returnDoc.supplier?.id ?? 0)}
          onCreated={() => invalidateAll()}
          onClose={() => setReturnDoc(null)}
        />
      ) : null}
      <AuditTimelineDrawer
        open={Boolean(auditDoc)}
        title={`Audit Trail — ${auditDoc?.invoiceNo ?? ''}`}
        entries={(auditQ.data ?? []).map((a, i) => ({
          id: String(a.id ?? i),
          action: a.action ?? 'ACTIVITY',
          actor: a.userName ?? 'System',
          timestamp: a.createdAt ?? '',
          changes: [{ field: 'Detail', before: '', after: a.detail ?? '' }],
        }))}
        onClose={() => setAuditDoc(null)}
      />

      <ModalFrame open={Boolean(notesDoc)} title={`Notes / Remarks — ${notesDoc?.invoiceNo ?? ''}`} icon="edit" onClose={() => setNotesDoc(null)}>
        <form
          className="space-y-3"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (!notesDoc) return;
            actionMut.mutate({
              url: `/api/support/documents/PURCHASE/${encodeURIComponent(String(notesDoc.id))}/notes?rowVersion=${encodeURIComponent(String(notesDoc.rowVersion ?? 0))}`,
              method: 'PUT',
              body: { value: notesText },
            });
          }}
        >
          <FormField label="Notes / Remarks" icon="edit" htmlFor="pn-txt"><ErpTextarea id="pn-txt" rows={4} value={notesText} onChange={(e) => setNotesText(e.target.value)} /></FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setNotesDoc(null)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" icon="save" disabled={actionMut.isPending}>Save Notes</ErpButton>
          </div>
        </form>
      </ModalFrame>

      <ModalFrame open={Boolean(attachDoc)} title={`Attach Document — ${attachDoc?.invoiceNo ?? ''}`} icon="attachment" onClose={() => setAttachDoc(null)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); uploadAttachMut.mutate(); }}>
          <FormField label="Select PDF / Image / Office File (max 25 MB)" icon="attachment" required htmlFor="pa-file">
            <ErpInput id="pa-file" type="file" onChange={(e) => setAttachFile(e.target.files?.[0] ?? null)} />
          </FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setAttachDoc(null)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" icon="import" disabled={uploadAttachMut.isPending || !attachFile}>Upload</ErpButton>
          </div>
        </form>
      </ModalFrame>

      <ModalFrame open={Boolean(rejectDoc)} title={`Reject Purchase — ${rejectDoc?.invoiceNo ?? ''}`} icon="reject" onClose={() => setRejectDoc(null)}>
        <form
          className="space-y-3"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (rejectDoc) actionMut.mutate({ url: `/api/operations/purchases/reject?invoiceNo=${encodeURIComponent(rejectDoc.invoiceNo)}&reason=${encodeURIComponent(rejectReason)}` });
          }}
        >
          <FormField label="Rejection Reason" icon="edit" required htmlFor="pr-rsn"><ErpInput id="pr-rsn" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} /></FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setRejectDoc(null)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="reject" disabled={actionMut.isPending}>Confirm Reject</ErpButton>
          </div>
        </form>
      </ModalFrame>

      <ModalFrame open={guideOpen} size="lg" title="Purchase Register — Screen Guide" icon="view" onClose={() => setGuideOpen(false)}>
        <div className="space-y-2 text-xs">
          <div className="erp-card p-3"><strong>1. Maker/Checker Approval:</strong> New purchases enter PENDING APPROVAL; admins approve or reject before emailing or paying.</div>
          <div className="erp-card p-3"><strong>2. Payments &amp; Multi-Bill:</strong> Use row <em>Record Payment</em> for single bills or <em>Multi-Bill Payment</em> to settle multiple supplier invoices with one GL voucher.</div>
          <div className="erp-card p-3"><strong>3. Returns &amp; Debit Notes:</strong> Only approved, fully settled purchases can initiate Purchase Returns and ITC reversal Debit Notes.</div>
          <div className="erp-card p-3"><strong>4. Posting Flow &amp; Linkages:</strong> Click <em>View Posting Flow (GL/Stock/GST)</em> or inspect the <em>Linked Records</em> tab to trace GL entries and bank reconciliation.</div>
        </div>
      </ModalFrame>
    </>
  );
}
