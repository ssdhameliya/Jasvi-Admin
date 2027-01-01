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
  FormField,
  StatusBadge,
} from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { QuickDatePresetsBar } from '../../components/erp/FilterBars';
import { KpiCardRow, type KpiCardItem } from '../../components/erp/KpiCardRow';
import { useToast } from '../../components/erp/ToastProvider';
import { AuditTimelineDrawer, DocumentInspectionModal, ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { RegisterPageTemplate } from '../../components/templates/PageTemplates';
import { apiRequest, fetchAuthenticatedBlob, uploadBinary } from '../../core/api/httpClient';
import {
  partyEmailOf,
  partyGstinOf,
  partyNameOf,
  partyPhoneOf,
  saleDueAmount,
  type PaymentRowDto,
  type ReturnSettlementDto,
  type SaleDto,
  type SalePageDto,
} from '../../core/api/salesTypes';
import { useAuth } from '../../core/auth/permissions';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import {
  formatBusinessDate,
  formatInr,
  resolveDatePreset,
  type QuickDatePreset,
} from '../../core/clock/businessClock';
import { downloadOfficialDocument } from '../../core/documents/officialDocs';
import { triggerCsvDownload, triggerXlsxDownload } from '../../core/export/exportCsv';
import { openPrintableRegisterPdf, recordDownloadTransfer } from '../../core/export/exportRegister';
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
} from './components/SalesDialogs';
import { MultiBillReceiptModal } from './components/MultiBillReceiptModal';
import { PostingFlowModal } from './components/PostingFlowModal';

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

export type { SaleDto, SaleLineDto } from '../../core/api/salesTypes';

interface SavedViewDto { name: string; data: string; }

function docStatusOf(row: SaleDto): string {
  const raw = (row.documentStatus ?? '').trim().toUpperCase();
  return raw || 'PENDING APPROVAL';
}

function payStatusOf(row: SaleDto): string {
  const ds = docStatusOf(row);
  if (ds === 'REJECTED' || ds === 'CANCELLED' || ds === 'DELETED') return 'N/A';
  const raw = (row.paymentStatus ?? '').trim().toUpperCase();
  if (raw.includes('PAID') || raw.includes('RETURN')) return raw;
  if (Number(row.pendingApprovalPaymentAmount ?? 0) > 0.009) return 'PAYMENT APPROVAL PENDING';
  return raw || 'PENDING';
}

function isInactiveSale(row: SaleDto): boolean {
  const ds = docStatusOf(row);
  return ds === 'CANCELLED' || ds === 'DELETED' || ds === 'REJECTED';
}

function isApprovalLockedSale(row: SaleDto): boolean {
  const ds = docStatusOf(row);
  return ds === 'PENDING APPROVAL' || ds === 'DRAFT';
}

function isFinanciallyLockedSale(row: SaleDto): boolean {
  const ps = (row.paymentStatus ?? '').toUpperCase();
  return Number(row.paidAmount ?? 0) > 0.009 || Number(row.pendingApprovalPaymentAmount ?? 0) > 0.009 || /PAID|SETTLED|PARTIAL/.test(ps);
}

function isReturnEligibleSale(row: SaleDto, settlement?: ReturnSettlementDto): boolean {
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

export function SalesRegisterPage({
  onOpenEditor,
  onNavigate,
}: {
  onOpenEditor: (sale?: SaleDto) => void;
  onNavigate?: (view: 'sales-returns' | 'credit-notes') => void;
}) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [preset, setPreset] = useState<QuickDatePreset>('THIS_FY');
  const [fromDate, setFromDate] = useState(() => resolveDatePreset('THIS_FY').from ?? '');
  const [toDate, setToDate] = useState(() => resolveDatePreset('THIS_FY').to ?? '');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [invoiceFilter, setInvoiceFilter] = useState('');
  const [customerFilter, setCustomerFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [docStatusFilter, setDocStatusFilter] = useState('');
  const [returnStatusFilter, setReturnStatusFilter] = useState('');
  const [mailFilter, setMailFilter] = useState('');
  const [waFilter, setWaFilter] = useState('');
  const [invoiceTypeFilter, setInvoiceTypeFilter] = useState('');
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');

  const [inspected, setInspected] = useState<SaleDto | null>(null);
  const [inspectInitialTab, setInspectInitialTab] = useState<string>('items');
  const [paymentSale, setPaymentSale] = useState<SaleDto | null>(null);
  const [rejectSale, setRejectSale] = useState<SaleDto | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [confirmAction, setConfirmAction] = useState<{ kind: 'CANCEL' | 'DELETE'; sale: SaleDto } | null>(null);
  const [previewDocNo, setPreviewDocNo] = useState<string | null>(null);
  const [emailSale, setEmailSale] = useState<SaleDto | null>(null);
  const [waSale, setWaSale] = useState<SaleDto | null>(null);
  const [barcodeSale, setBarcodeSale] = useState<SaleDto | null>(null);
  const [liveStatusSale, setLiveStatusSale] = useState<SaleDto | null>(null);
  const [returnSale, setReturnSale] = useState<SaleDto | null>(null);
  const [auditSale, setAuditSale] = useState<SaleDto | null>(null);
  const [postingSale, setPostingSale] = useState<SaleDto | null>(null);
  const [ewaySale, setEwaySale] = useState<SaleDto | null>(null);
  const [multiBillOpen, setMultiBillOpen] = useState(false);
  const [attUploading, setAttUploading] = useState(false);
  const [saveViewOpen, setSaveViewOpen] = useState(false);
  const [viewName, setViewName] = useState('');
  const [exporting, setExporting] = useState(false);

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { state: settings } = useSettings();
  const { hasPermission, isAdmin } = useAuth();
  const { consumeForView, openDeepLink } = useDeepLink();
  const [highlightedId, setHighlightedId] = useState<number | null>(null);

  useEffect(() => {
    const target = consumeForView('sales');
    if (!target) return;
    if (target.reference && (target.action === 'PAYMENT' || target.reference.toUpperCase().startsWith('PRF'))) {
      openDeepLink({ moduleKey: 'PAYMENT_RECEIPT', reference: target.reference, action: 'PAYMENT', source: target.source || 'Sales Register' });
      return;
    }
    setPreset('ALL');
    setFromDate('');
    setToDate('');
    if (target.reference) {
      setInvoiceFilter(target.reference);
      setSearchInput(target.reference);
      setSearch(target.reference);
    }
    if (target.recordId !== null && target.recordId !== undefined) {
      setHighlightedId(Number(target.recordId) || null);
    }
    setPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [consumeForView]);

  const canCreate = isAdmin || hasPermission('SALES.CREATE');
  const canEdit = isAdmin || hasPermission('SALES.EDIT');
  const canApprove = isAdmin || hasPermission('SALES.APPROVE');
  const canDuplicate = isAdmin || hasPermission('SALES.DUPLICATE');
  const canEmail = isAdmin || hasPermission('SALES.EMAIL') || hasPermission('COMMUNICATION.CREATE');
  const canWhatsapp = isAdmin || hasPermission('SALES.WHATSAPP') || canEmail;
  const canReturn = isAdmin || hasPermission('SALES.RETURN');
  const canCancel = isAdmin || hasPermission('SALES.CANCEL');
  const canDelete = isAdmin || hasPermission('SALES.DELETE');
  const canExport = isAdmin || hasPermission('SALES.EXPORT');

  useEffect(() => {
    const t = window.setTimeout(() => {
      setSearch(searchInput);
      setPage(1);
    }, 220);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  const activeFrom = fromDate || null;
  const activeTo = toDate || null;

  const buildFilterParams = (pNum: number, pSize: number, includeSummary: boolean) => {
    const params = new URLSearchParams({
      page: String(Math.max(0, pNum - 1)),
      size: String(pSize),
      includeSummary: String(includeSummary),
      includeCharts: 'false',
      includeOptions: String(includeSummary),
    });
    if (search.trim()) params.set('q', search.trim());
    if (invoiceFilter.trim()) params.set('invoice', invoiceFilter.trim());
    if (customerFilter) params.set('customer', customerFilter);
    if (statusFilter) params.set('paymentStatus', statusFilter);
    if (docStatusFilter) params.set('documentStatus', docStatusFilter);
    if (returnStatusFilter) params.set('returnStatus', returnStatusFilter);
    params.set('due', 'All');
    if (mailFilter) params.set('mail', mailFilter);
    if (waFilter) params.set('whatsapp', waFilter);
    if (invoiceTypeFilter) params.set('invoiceType', invoiceTypeFilter);
    if (minAmount.trim()) params.set('minAmount', minAmount.trim());
    if (maxAmount.trim()) params.set('maxAmount', maxAmount.trim());
    if (activeFrom) params.set('from', activeFrom);
    if (activeTo) params.set('to', activeTo);
    return params;
  };

  const queryUrl = useMemo(
    () => `/api/operations/sales/page?${buildFilterParams(page, pageSize, true).toString()}`,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [page, pageSize, search, invoiceFilter, customerFilter, statusFilter, docStatusFilter, returnStatusFilter, mailFilter, waFilter, invoiceTypeFilter, minAmount, maxAmount, activeFrom, activeTo]
  );

  const salesQuery = useQuery({
    queryKey: ['operations', 'sales', queryUrl],
    queryFn: async ({ signal }) => (await apiRequest<SalePageDto>(queryUrl, { signal })).data,
  });

  const rows = useMemo(() => salesQuery.data?.rows ?? [], [salesQuery.data?.rows]);
  const invoiceListCsv = useMemo(() => rows.map((r) => r.invoiceNo).filter(Boolean).join(','), [rows]);

  const pageSettlementsQ = useQuery({
    queryKey: ['returns', 'settlements', 'page', invoiceListCsv],
    enabled: Boolean(invoiceListCsv),
    queryFn: async ({ signal }) =>
      (await apiRequest<ReturnSettlementDto[]>(`/api/returns/settlements?type=${encodeURIComponent('SALES RETURN')}&invoices=${encodeURIComponent(invoiceListCsv)}`, { signal })).data ?? [],
  });

  const settlementByInvoice = useMemo(() => {
    const map = new Map<string, ReturnSettlementDto>();
    for (const s of pageSettlementsQ.data ?? []) {
      map.set(s.invoiceNo, s);
    }
    return map;
  }, [pageSettlementsQ.data]);

  const inspectDetailQ = useQuery({
    queryKey: ['operations', 'sales', 'by-invoice', inspected?.invoiceNo],
    enabled: Boolean(inspected?.invoiceNo),
    queryFn: async ({ signal }) =>
      (await apiRequest<SaleDto>(`/api/operations/sales/by-invoice?invoiceNo=${encodeURIComponent(inspected?.invoiceNo ?? '')}`, { signal })).data,
  });

  const inspectPaymentsQ = useQuery({
    queryKey: ['support', 'payments', 'SALE', inspected?.id],
    enabled: Boolean(inspected?.id),
    queryFn: async ({ signal }) =>
      (await apiRequest<PaymentRowDto[]>(`/api/support/payments?type=SALE&id=${inspected?.id}`, { signal })).data ?? [],
  });

  const inspectLinkagesQ = useQuery({
    queryKey: ['bank-statements', 'linkage', 'SALE', inspected?.id, inspected?.invoiceNo],
    enabled: Boolean(inspected?.id),
    queryFn: async ({ signal }) =>
      (await apiRequest<DocumentLinkageDto>(`/api/bank-statements/linkage?type=SALE&id=${inspected?.id}&docNo=${encodeURIComponent(inspected?.invoiceNo ?? '')}`, { signal })).data,
  });

  const handleUploadSaleAttachment = async (sale: SaleDto, file: File) => {
    setAttUploading(true);
    try {
      await uploadBinary(`/api/support/documents/SALE/${sale.id}/attachment-file?rowVersion=${sale.rowVersion ?? 0}`, file, file.name);
      pushToast({ tone: 'success', title: 'Attachment Uploaded', body: file.name });
      void qc.invalidateQueries({ queryKey: ['operations', 'sales'] });
      void inspectDetailQ.refetch();
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Upload Failed', body: err instanceof Error ? err.message : 'Error' });
    } finally {
      setAttUploading(false);
    }
  };

  const savedViewsQ = useQuery({
    queryKey: ['support', 'saved-views', 'SALES_REGISTER'],
    queryFn: async ({ signal }) =>
      (await apiRequest<SavedViewDto[]>('/api/support/saved-views?screen=SALES_REGISTER', { signal })).data ?? [],
  });

  const auditQ = useQuery({
    queryKey: ['support', 'activity', 'SALE', auditSale?.id],
    enabled: Boolean(auditSale?.id),
    queryFn: async ({ signal }) =>
      (await apiRequest<{ id?: number; action?: string; detail?: string; userName?: string; createdAt?: string }[]>(`/api/support/activity?type=SALE&id=${auditSale?.id}`, { signal })).data ?? [],
  });

  const actionMut = useMutation({
    mutationFn: async ({ url, method, body }: { url: string; method: 'POST' | 'DELETE'; body?: unknown }) =>
      apiRequest<{ success?: boolean; message?: string; value?: string }>(url, { method, body }),
    onSuccess: (res) => {
      pushToast({
        tone: res.staged ? 'warning' : 'success',
        title: res.staged ? 'Sent for Approval (HTTP 202)' : 'Action Completed',
        body: res.staged?.userMessage ?? res.data?.message ?? res.data?.value,
      });
      setRejectSale(null);
      setRejectReason('');
      setConfirmAction(null);
      setInspected(null);
      void qc.invalidateQueries({ queryKey: ['operations', 'sales'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Action Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const saveViewMut = useMutation({
    mutationFn: async () => {
      // Exact Desktop SalesListController.java:854 14-field order:
      // [invoice, customer, from, to, paymentStatus, 'All', mail, whatsapp, invoiceType, minAmount, maxAmount, docStatus, search, returnStatus]
      const data = [invoiceFilter, customerFilter, activeFrom ?? '', activeTo ?? '', statusFilter, 'All', mailFilter, waFilter, invoiceTypeFilter, minAmount, maxAmount, docStatusFilter, searchInput, returnStatusFilter].join('|');
      return apiRequest('/api/support/saved-views', {
        method: 'POST',
        body: { userId: null, screen: 'SALES_REGISTER', name: viewName.trim(), data },
      });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Saved View Created', body: viewName.trim() });
      setSaveViewOpen(false);
      setViewName('');
      void savedViewsQ.refetch();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save View Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const applySavedView = (data: string) => {
    const p = data.split('|');
    setInvoiceFilter(p[0] ?? '');
    setCustomerFilter(p[1] ?? '');
    setFromDate(p[2] ?? '');
    setToDate(p[3] ?? '');
    setStatusFilter(p[4] ?? '');
    setMailFilter(p[6] ?? '');
    setWaFilter(p[7] ?? '');
    setInvoiceTypeFilter(p[8] ?? '');
    setMinAmount(p[9] ?? '');
    setMaxAmount(p[10] ?? '');
    setDocStatusFilter(p[11] ?? '');
    setSearchInput(p[12] ?? '');
    setSearch(p[12] ?? '');
    setReturnStatusFilter(p[13] ?? '');
    setPage(1);
  };

  const resetFilters = () => {
    const fy = resolveDatePreset('THIS_FY');
    setPreset('THIS_FY');
    setFromDate(fy.from ?? '');
    setToDate(fy.to ?? '');
    setSearchInput('');
    setSearch('');
    setInvoiceFilter('');
    setCustomerFilter('');
    setStatusFilter('');
    setDocStatusFilter('');
    setReturnStatusFilter('');
    setMailFilter('');
    setWaFilter('');
    setInvoiceTypeFilter('');
    setMinAmount('');
    setMaxAmount('');
    setPage(1);
  };

  const handleDownload = async (row: SaleDto, format: 'PDF' | 'XLSX') => {
    try {
      await downloadOfficialDocument('SALE', row.invoiceNo, format);
      pushToast({ tone: 'success', title: `${format} Downloaded`, body: row.invoiceNo });
    } catch (err) {
      pushToast({ tone: 'danger', title: `${format} Download Failed`, body: err instanceof Error ? err.message : 'Error' });
    }
  };

  const exportAllFilteredFormat = async (fmt: 'XLSX' | 'CSV') => {
    setExporting(true);
    try {
      const collected: SaleDto[] = [];
      let p = 1;
      let totalPages = 1;
      while (p <= totalPages && p <= 50) {
        const res = (await apiRequest<SalePageDto>(`/api/operations/sales/page?${buildFilterParams(p, 200, false).toString()}`)).data;
        collected.push(...(res?.rows ?? []));
        totalPages = Math.max(1, res?.totalPages ?? 1);
        p += 1;
      }
      const headers = ['Invoice', 'Date', 'Due Date', 'Customer', 'Mobile', 'GSTIN', 'Doc Status', 'Payment Status', 'Return Status', 'Email', 'WhatsApp', 'Total', 'Paid', 'Balance'];
      const mapped = collected.map((r) => [
        r.invoiceNo,
        r.invoiceDate,
        r.dueDate,
        partyNameOf(r.customer),
        r.customer?.phone ?? '',
        partyGstinOf(r),
        docStatusOf(r),
        payStatusOf(r),
        settlementByInvoice.get(r.invoiceNo)?.returnStatus ?? 'N/A',
        r.emailSent ? 'Sent' : 'Not Sent',
        r.whatsappSent ? 'Sent' : 'Not Sent',
        Number(r.totalAmount ?? 0),
        Number(r.paidAmount ?? 0),
        Number(saleDueAmount(r)),
      ]);
      const fileName = fmt === 'XLSX' ? 'sales-register.xlsx' : 'sales-register.csv';
      if (fmt === 'XLSX') {
        triggerXlsxDownload(fileName, 'Sales Register', headers, mapped);
      } else {
        triggerCsvDownload(fileName, headers, mapped);
      }
      recordDownloadTransfer({ category: 'EXPORT', fileFormat: fmt, moduleName: 'SALE', fileName, status: 'COMPLETED' });
      pushToast({ tone: 'success', title: `Exported ${fmt}`, body: `${collected.length} rows exported.` });
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Export Failed', body: err instanceof Error ? err.message : 'Error' });
    } finally {
      setExporting(false);
    }
  };

  const exportAllFilteredPdf = async () => {
    setExporting(true);
    try {
      const collected: SaleDto[] = [];
      let p = 1;
      let totalPages = 1;
      while (p <= totalPages && p <= 50) {
        const res = (await apiRequest<SalePageDto>(`/api/operations/sales/page?${buildFilterParams(p, 200, false).toString()}`)).data;
        collected.push(...(res?.rows ?? []));
        totalPages = Math.max(1, res?.totalPages ?? 1);
        p += 1;
      }
      openPrintableRegisterPdf({
        title: 'Sales Register',
        companyName: settings.companyName,
        subtitle: `${collected.length} filtered invoice(s) • ${fromDate || 'All Dates'} to ${toDate || 'Today'}`,
        headers: ['Invoice No.', 'Date', 'Due Date', 'Customer', 'GSTIN', 'Doc Status', 'Payment Status', 'Total', 'Paid', 'Pending'],
        rows: collected.map((r) => [
          r.invoiceNo,
          formatBusinessDate(r.invoiceDate),
          formatBusinessDate(r.dueDate),
          partyNameOf(r.customer),
          partyGstinOf(r),
          docStatusOf(r),
          payStatusOf(r),
          formatInr(r.totalAmount ?? 0),
          formatInr(r.paidAmount ?? 0),
          formatInr(saleDueAmount(r)),
        ]),
        moduleName: 'SALE',
      });
    } catch (err) {
      pushToast({ tone: 'danger', title: 'PDF Export Failed', body: err instanceof Error ? err.message : 'Error' });
    } finally {
      setExporting(false);
    }
  };

  const handleDuplicateToEditor = async (row: SaleDto) => {
    try {
      const det = await apiRequest<SaleDto>(`/api/operations/sales/by-invoice?invoiceNo=${encodeURIComponent(row.invoiceNo)}`);
      const src = det.data ?? row;
      onOpenEditor({
        ...src,
        id: 0,
        invoiceNo: '',
        paidAmount: 0,
        pendingApprovalPaymentAmount: 0,
        emailSent: false,
        whatsappSent: false,
        documentStatus: 'DRAFT',
        rowVersion: 0,
      });
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Duplicate Failed', body: err instanceof Error ? err.message : 'Error' });
    }
  };

  const buildRowActions = (row: SaleDto): readonly ActionMenuItem[] => {
    const ds = docStatusOf(row);
    const inactive = isInactiveSale(row);
    const approvalLocked = isApprovalLockedSale(row);
    const finLocked = isFinanciallyLockedSale(row);
    const returnEligible = isReturnEligibleSale(row, settlementByInvoice.get(row.invoiceNo));
    return [
      { id: 'view', label: 'View Sale', icon: 'view', onSelect: () => { setInspectInitialTab('items'); setInspected(row); } },
      { id: 'audit', label: 'Audit Trail', icon: 'audit', onSelect: () => setAuditSale(row) },
      ...(canEdit ? [{ id: 'edit', label: 'Edit Sale', icon: 'edit' as const, disabled: inactive || finLocked, onSelect: () => onOpenEditor(row) }] : []),
      ...(canDuplicate
        ? [{ id: 'duplicate', label: ds === 'REJECTED' ? 'Clone & Fix as New Sale' : 'Duplicate Sale', icon: 'duplicate' as const, onSelect: () => void handleDuplicateToEditor(row) }]
        : []),
      { id: 'pdf', label: 'View / Print Tax Invoice', icon: 'pdf', dividerBefore: true, onSelect: () => setPreviewDocNo(row.invoiceNo) },
      { id: 'barcode', label: 'Print Dispatch Barcode Label', icon: 'barcode', onSelect: () => setBarcodeSale(row) },
      { id: 'excel', label: 'View / Download Excel', icon: 'excel', onSelect: () => void handleDownload(row, 'XLSX') },
      ...(canEmail ? [{ id: 'email', label: 'Send Email', icon: 'email' as const, dividerBefore: true, disabled: inactive || approvalLocked, onSelect: () => setEmailSale(row) }] : []),
      ...(canWhatsapp ? [{ id: 'whatsapp', label: 'Send WhatsApp', icon: 'whatsapp' as const, disabled: inactive || approvalLocked, onSelect: () => setWaSale(row) }] : []),
      { id: 'payment', label: 'View / Record Payments', icon: 'payment', dividerBefore: true, disabled: inactive || approvalLocked, onSelect: () => setPaymentSale(row) },
      { id: 'linkages', label: 'View Linkages', icon: 'link', onSelect: () => { setInspectInitialTab('links'); setInspected(row); } },
      ...(canEdit ? [{ id: 'attach', label: 'Attach Document...', icon: 'attachment' as const, disabled: inactive, onSelect: () => setInspected(row) }] : []),
      ...(canReturn ? [{ id: 'return', label: 'Create Sales Return', icon: 'return' as const, disabled: !returnEligible, onSelect: () => setReturnSale(row) }] : []),
      ...(onNavigate ? [{ id: 'ret-reg', label: 'View Returns & Approvals', icon: 'folder' as const, onSelect: () => { if (!openDeepLink({ moduleKey: 'SALES_RETURN', reference: row.invoiceNo, source: 'Sales Register' })) onNavigate('sales-returns'); } }] : []),
      { id: 'posting', label: 'View Posting Flow (GL/Stock/GST)', icon: 'ledger', dividerBefore: true, onSelect: () => setPostingSale(row) },
      { id: 'live-open', label: 'View Live Bill Status', icon: 'view', onSelect: () => setLiveStatusSale(row) },
      { id: 'live', label: 'Copy Live Status Link', icon: 'link', onSelect: () => setLiveStatusSale(row) },
      { id: 'eway', label: 'E-Way Bill & Transit', icon: 'challan', onSelect: () => setEwaySale(row) },
      ...(canCancel ? [{ id: 'cancel', label: 'Cancel Sale', icon: 'cancel' as const, dividerBefore: true, disabled: inactive || finLocked, onSelect: () => setConfirmAction({ kind: 'CANCEL', sale: row }) }] : []),
      ...(canDelete ? [{ id: 'delete', label: 'Delete Sale', icon: 'delete' as const, disabled: ds === 'DELETED' || finLocked, onSelect: () => setConfirmAction({ kind: 'DELETE', sale: row }) }] : []),
    ];
  };

  const totals = salesQuery.data?.filteredTotals;
  const metrics = salesQuery.data?.metrics;
  const customerChoices = salesQuery.data?.customers ?? [];
  const sumTotal = totals?.total ?? rows.reduce((s, r) => s + Number(r.totalAmount ?? 0), 0);
  const sumPaid = totals?.paid ?? rows.reduce((s, r) => s + Number(r.paidAmount ?? 0), 0);
  const sumBalance = totals?.balance ?? Math.max(0, sumTotal - sumPaid);

  const kpis: KpiCardItem[] = [
    { id: 'rev', label: 'Total Sales', value: formatInr(metrics?.totalSales ?? sumTotal), icon: 'amount', tone: 'success', sublabel: `${metrics?.invoiceCount ?? salesQuery.data?.totalRows ?? rows.length} invoices` },
    { id: 'today', label: 'Today Sales', value: formatInr(metrics?.todaySales ?? 0), icon: 'calendar', tone: 'primary', sublabel: `${metrics?.todayCount ?? 0} today` },
    { id: 'pending', label: 'Pending', value: formatInr(metrics?.pendingBalance ?? sumBalance), icon: 'wallet', tone: 'warning', sublabel: `${metrics?.pendingCount ?? 0} pending` },
    { id: 'overdue', label: 'Overdue', value: formatInr(metrics?.overdueBalance ?? 0), icon: 'warning', tone: 'danger', sublabel: `${metrics?.overdueCount ?? 0} overdue` },
    { id: 'dueSoon', label: 'Due Soon', value: formatInr(metrics?.dueSoonBalance ?? 0), icon: 'clock', tone: 'orange', sublabel: `${metrics?.dueSoonCount ?? 0} bills` },
    { id: 'emailRate', label: 'Email Rate', value: `${Number(metrics?.emailRate ?? 0).toFixed(0)}%`, icon: 'email', tone: 'purple' },
  ];

  // Exact 15-column 1:1 parity with Jasvi-Desktop SalesList.fxml
  const columns = useMemo<ColumnDef<SaleDto>[]>(
    () => [
      {
        accessorKey: 'invoiceNo',
        header: 'Invoice No.',
        cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.invoiceNo}</span>,
        meta: { widthPercent: 10 },
      },
      { accessorKey: 'invoiceDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.invoiceDate), meta: { widthPercent: 7 } },
      {
        id: 'customerName',
        header: 'Customer',
        cell: ({ row }) => <span className="font-semibold">{partyNameOf(row.original.customer)}</span>,
        meta: { widthPercent: 12 },
      },
      { accessorKey: 'warehouseName', header: 'Godown', cell: ({ row }) => <span className="text-xs">{row.original.warehouseName || '—'}</span>, meta: { widthPercent: 7 } },
      { id: 'mobile', header: 'Mobile', cell: ({ row }) => <span className="erp-mono text-xs">{partyPhoneOf(row.original.customer) || '—'}</span>, meta: { widthPercent: 7 } },
      { id: 'gstin', header: 'GSTIN', cell: ({ row }) => <span className="erp-mono text-xs">{partyGstinOf(row.original) || '—'}</span>, meta: { widthPercent: 9 } },
      { accessorKey: 'totalAmount', header: 'Amount', cell: ({ row }) => <span className="erp-mono erp-fg-success font-bold">{formatInr(row.original.totalAmount ?? 0)}</span>, meta: { widthPercent: 7, align: 'right' } },
      { accessorKey: 'paidAmount', header: 'Paid', cell: ({ row }) => <span className="erp-mono erp-fg-primary">{formatInr(row.original.paidAmount ?? 0)}</span>, meta: { widthPercent: 6, align: 'right' } },
      {
        id: 'pending',
        header: 'Pending',
        cell: ({ row }) => {
          const bal = Math.max(0, Number(row.original.totalAmount ?? 0) - Number(row.original.paidAmount ?? 0));
          return <span className="erp-mono erp-fg-danger font-bold">{formatInr(bal)}</span>;
        },
        meta: { widthPercent: 6, align: 'right' },
      },
      { accessorKey: 'dueDate', header: 'Payment Due', cell: ({ row }) => formatBusinessDate(row.original.dueDate), meta: { widthPercent: 7 } },
      { id: 'docStatus', header: 'Document Status', cell: ({ row }) => <StatusBadge status={docStatusOf(row.original)} />, meta: { widthPercent: 6, align: 'center' } },
      { id: 'payStatus', header: 'Payment Status', cell: ({ row }) => <StatusBadge status={payStatusOf(row.original)} />, meta: { widthPercent: 5, align: 'center' } },
      {
        id: 'returnStatus',
        header: 'Return Status',
        cell: ({ row }) => {
          const rs = settlementByInvoice.get(row.original.invoiceNo)?.returnStatus ?? 'N/A';
          return <StatusBadge status={rs} tone={rs === 'FULLY RETURNED' ? 'success' : rs === 'N/A' ? 'neutral' : 'warning'} />;
        },
        meta: { widthPercent: 4, align: 'center' },
      },
      { id: 'emailSent', header: 'Email', cell: ({ row }) => <StatusBadge status={row.original.emailSent ? 'Sent' : 'Not Sent'} tone={row.original.emailSent ? 'success' : 'neutral'} />, meta: { widthPercent: 3, align: 'center' } },
      { id: 'actions', header: 'Actions', cell: ({ row }) => <ActionMenu label="Actions" items={buildRowActions(row.original)} />, meta: { widthPercent: 4, align: 'center' } },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canEdit, canApprove, canDuplicate, canEmail, canWhatsapp, canReturn, canCancel, canDelete, settlementByInvoice]
  );

  const detail = inspectDetailQ.data ?? inspected;
  const settlement = detail ? settlementByInvoice.get(detail.invoiceNo) : undefined;
  const lines = detail?.lines ?? [];
  const charges = detail?.charges ?? [];
  const chargesExGst = charges.reduce((s, c) => s + Number(c.amount ?? 0), 0);
  const grossCost = lines.reduce((s, l) => s + Number(l.unitCostSnapshot ?? 0) * Number(l.quantity ?? 0), 0);
  const netTaxableRev = Math.max(0, Number(detail?.subtotal ?? 0) + chargesExGst - Number(settlement?.approvedReturnedTaxable ?? 0));
  const netCost = Math.max(0, grossCost - Number(settlement?.approvedReturnedCost ?? 0));
  const netProfit = netTaxableRev - netCost;
  const marginPct = netTaxableRev > 0 ? (netProfit / netTaxableRev) * 100 : 0;
  const errorMsg = salesQuery.error instanceof Error ? salesQuery.error.message : null;

  return (
    <>
      <RegisterPageTemplate
        title="Sales Register"
        subtitle="Manage all sales invoices, collections and customer communication"
        icon="sales"
        actions={
          <div className="flex flex-wrap gap-2">
            {canCreate ? <ErpButton roleVariant="create" size="sm" icon="create" onClick={() => onOpenEditor(undefined)}>New Sale</ErpButton> : null}
            <ErpButton roleVariant="secondary" size="sm" icon="payment" onClick={() => setMultiBillOpen(true)}>Multi-Bill Receipt</ErpButton>
            {canExport ? (
              <ExportMenu
                exporting={exporting}
                onExportExcel={() => void exportAllFilteredFormat('XLSX')}
                onExportCsv={() => void exportAllFilteredFormat('CSV')}
                onExportPdf={() => void exportAllFilteredPdf()}
              />
            ) : (
              <ExportMenu />
            )}
            <ErpButton roleVariant="secondary" size="sm" icon="save" onClick={() => setSaveViewOpen(true)}>Save View</ErpButton>
            <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void salesQuery.refetch()}>Refresh</ErpButton>
          </div>
        }
        kpis={
          errorMsg ? (
            <div className="erp-card p-4 erp-tone-danger text-sm font-semibold">Failed to load sales: {errorMsg}</div>
          ) : (
            <KpiCardRow items={kpis} />
          )
        }
        filters={
          <div className="space-y-2.5">
            <QuickDatePresetsBar value={preset} onChange={(p) => { const r = resolveDatePreset(p); setPreset(p); setFromDate(r.from ?? ''); setToDate(r.to ?? ''); setPage(1); }} />
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2">
              <ErpInput placeholder="Search invoice, customer, mobile or GSTIN..." value={searchInput} onChange={(e) => setSearchInput(e.target.value)} />
              <ErpInput placeholder="Invoice No." value={invoiceFilter} onChange={(e) => { setInvoiceFilter(e.target.value); setPage(1); }} />
              <ErpSelect value={customerFilter} onChange={(e) => { setCustomerFilter(e.target.value); setPage(1); }}>
                <option value="">All customers</option>
                {customerChoices.map((c) => <option key={c} value={c}>{c}</option>)}
              </ErpSelect>
              <ErpDatePicker value={fromDate} onChange={(v) => { setFromDate(v); setPage(1); }} />
              <ErpDatePicker value={toDate} onChange={(v) => { setToDate(v); setPage(1); }} />
              <ErpButton roleVariant="ghost" size="sm" icon="cancel" onClick={resetFilters}>Reset</ErpButton>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
              <ErpInput type="number" step="0.01" placeholder="Amount From" value={minAmount} onChange={(e) => { setMinAmount(e.target.value); setPage(1); }} />
              <ErpInput type="number" step="0.01" placeholder="Amount To" value={maxAmount} onChange={(e) => { setMaxAmount(e.target.value); setPage(1); }} />
              <ErpSelect value={docStatusFilter} onChange={(e) => { setDocStatusFilter(e.target.value); setPage(1); }}>
                <option value="">Document Status</option>
                <option value="DRAFT">DRAFT</option>
                <option value="PENDING APPROVAL">PENDING APPROVAL</option>
                <option value="APPROVED">APPROVED</option>
                <option value="REJECTED">REJECTED</option>
                <option value="CANCELLED">CANCELLED</option>
              </ErpSelect>
              <ErpSelect value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
                <option value="">Payment Status</option>
                <option value="RECEIVABLES">RECEIVABLES</option>
                <option value="PENDING">PENDING</option>
                <option value="PAYMENT APPROVAL PENDING">PAYMENT APPROVAL PENDING</option>
                <option value="PARTIAL">PARTIAL</option>
                <option value="PAID">PAID</option>
                <option value="OVERDUE">OVERDUE</option>
              </ErpSelect>
              <ErpSelect value={returnStatusFilter} onChange={(e) => { setReturnStatusFilter(e.target.value); setPage(1); }}>
                <option value="">Return Status</option>
                <option value="N/A">N/A</option>
                <option value="PENDING APPROVAL">PENDING APPROVAL</option>
                <option value="PARTIALLY RETURNED">PARTIALLY RETURNED</option>
                <option value="FULLY RETURNED">FULLY RETURNED</option>
              </ErpSelect>
              <ErpSelect value={mailFilter} onChange={(e) => { setMailFilter(e.target.value); setPage(1); }}>
                <option value="">Email Status</option>
                <option value="Sent">Sent</option>
                <option value="Not Sent">Not Sent</option>
              </ErpSelect>
              <ErpSelect value={waFilter} onChange={(e) => { setWaFilter(e.target.value); setPage(1); }}>
                <option value="">WhatsApp Status</option>
                <option value="Sent">Sent</option>
                <option value="Not Sent">Not Sent</option>
              </ErpSelect>
              <ErpSelect value={invoiceTypeFilter} onChange={(e) => { setInvoiceTypeFilter(e.target.value); setPage(1); }}>
                <option value="">Invoice Type</option>
                <option value="TAX INVOICE">TAX INVOICE</option>
                <option value="PROFORMA">PROFORMA</option>
                <option value="CASH MEMO">CASH MEMO</option>
              </ErpSelect>
            </div>
            {(savedViewsQ.data ?? []).length > 0 ? (
              <div className="flex flex-wrap gap-1.5 text-xs items-center">
                <span className="erp-fg-neutral">Saved Views:</span>
                {(savedViewsQ.data ?? []).map((v) => (
                  <ErpButton key={v.name} size="sm" roleVariant="ghost" onClick={() => applySavedView(v.data)}>{v.name}</ErpButton>
                ))}
              </div>
            ) : null}
          </div>
        }
        table={
          <ErpDataTable
            data={rows}
            columns={columns}
            page={Math.min(page, Math.max(1, salesQuery.data?.totalPages ?? 1))}
            pageSize={pageSize}
            pageSizeOptions={[10, 25, 50, 100]}
            onPageSizeChange={(sz) => { setPageSize(sz); setPage(1); }}
            totalRows={salesQuery.data?.totalRows ?? rows.length}
            onPageChange={setPage}
            onRowClick={(r) => setInspected(r)}
            highlightedRowId={highlightedId}
            footerTotals={{
              invoiceNo: `Totals (${totals?.rows ?? rows.length})`,
              totalAmount: <span className="erp-mono erp-fg-success">{formatInr(sumTotal)}</span>,
              paidAmount: <span className="erp-mono erp-fg-primary">{formatInr(sumPaid)}</span>,
              pending: <span className="erp-mono erp-fg-danger">{formatInr(sumBalance)}</span>,
            }}
            emptyMessage={salesQuery.isLoading ? 'Loading live invoices...' : 'No invoices match current filters.'}
          />
        }
      />

      {inspected && detail ? (
        <DocumentInspectionModal
          open
          initialTabId={inspectInitialTab}
          docNumber={detail.invoiceNo}
          partyName={`${partyNameOf(detail.customer)}${partyGstinOf(detail) ? ` • ${partyGstinOf(detail)}` : ''}`}
          status={payStatusOf(detail)}
          badges={[detail.gstType ?? 'GST', docStatusOf(detail), ...(detail.warehouseName ? [detail.warehouseName] : [])]}
          overviewCards={[
            { label: 'Order Value', value: formatInr(detail.totalAmount ?? 0), tone: 'success', icon: 'amount' },
            { label: 'Order Cost (COGS)', value: inspectDetailQ.isLoading ? 'Calculating…' : formatInr(netCost), tone: 'warning', icon: 'tax' },
            { label: 'Order Profit (ex-GST)', value: inspectDetailQ.isLoading ? 'Calculating…' : `${formatInr(netProfit)} (${marginPct.toFixed(1)}%)`, tone: netProfit >= 0 ? 'primary' : 'danger', icon: 'statement' },
            { label: 'Collection Due', value: formatInr(saleDueAmount(detail)), tone: 'danger', icon: 'wallet' },
          ]}
          tabs={[
            {
              id: 'items',
              label: 'Consignment Items',
              icon: 'item',
              badge: lines.length,
              content: inspectDetailQ.isLoading ? (
                <p className="text-xs erp-fg-neutral m-0">Loading full invoice lines...</p>
              ) : lines.length === 0 ? (
                <p className="text-xs erp-fg-neutral m-0">No line items recorded.</p>
              ) : (
                <div className="space-y-3 text-xs">
                  <ErpDataTable
                    data={lines.map((l, i) => ({ ...l, id: `${l.itemCode ?? i}-${i}` }))}
                    columns={[
                      { id: 'idx', header: '#', cell: ({ row }) => row.index + 1, meta: { align: 'center' } },
                      { accessorKey: 'itemCode', header: 'Item Code', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.itemCode}</span> },
                      { accessorKey: 'itemDescription', header: 'Item Description' },
                      { accessorKey: 'itemHsn', header: 'HSN / SAC', cell: ({ row }) => <span className="erp-mono">{row.original.itemHsn || '—'}</span> },
                      { accessorKey: 'itemUnit', header: 'Unit' },
                      { accessorKey: 'warehouseName', header: 'Godown', cell: ({ row }) => row.original.warehouseName || detail.warehouseName || '—' },
                      { accessorKey: 'quantity', header: 'Quantity', cell: ({ row }) => <span className="erp-mono">{row.original.quantity ?? 0}</span>, meta: { align: 'right' } },
                      { accessorKey: 'rate', header: 'Rate', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.rate ?? 0)}</span>, meta: { align: 'right' } },
                      { accessorKey: 'discountAmount', header: 'Discount', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.discountAmount ?? 0)}</span>, meta: { align: 'right' } },
                      { accessorKey: 'gstPercent', header: 'GST %', cell: ({ row }) => <span className="erp-mono">{row.original.gstPercent ?? 0}%</span>, meta: { align: 'right' } },
                      {
                        id: 'gstAmt',
                        header: 'GST Amount',
                        cell: ({ row }) => {
                          const taxable = Math.max(0, Number(row.original.quantity ?? 0) * Number(row.original.rate ?? 0) - Number(row.original.discountAmount ?? 0));
                          return <span className="erp-mono erp-fg-warning">{formatInr((taxable * Number(row.original.gstPercent ?? 0)) / 100)}</span>;
                        },
                        meta: { align: 'right' },
                      },
                      { accessorKey: 'totalAmount', header: 'Line Total', cell: ({ row }) => <span className="erp-mono erp-fg-success font-bold">{formatInr(row.original.totalAmount ?? 0)}</span>, meta: { align: 'right' } },
                      { accessorKey: 'unitCostSnapshot', header: 'Unit Cost', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.unitCostSnapshot ?? 0)}</span>, meta: { align: 'right' } },
                      {
                        id: 'lineProfit',
                        header: 'Line Profit',
                        cell: ({ row }) => {
                          const taxable = Math.max(0, Number(row.original.quantity ?? 0) * Number(row.original.rate ?? 0) - Number(row.original.discountAmount ?? 0));
                          const cost = Number(row.original.unitCostSnapshot ?? 0) * Number(row.original.quantity ?? 0);
                          return <span className={`erp-mono font-bold ${taxable - cost >= 0 ? 'erp-fg-primary' : 'erp-fg-danger'}`}>{formatInr(taxable - cost)}</span>;
                        },
                        meta: { align: 'right' },
                      },
                      {
                        id: 'marginPct',
                        header: 'Margin %',
                        cell: ({ row }) => {
                          const taxable = Math.max(0, Number(row.original.quantity ?? 0) * Number(row.original.rate ?? 0) - Number(row.original.discountAmount ?? 0));
                          const cost = Number(row.original.unitCostSnapshot ?? 0) * Number(row.original.quantity ?? 0);
                          return <span className="erp-mono">{taxable > 0 ? `${(((taxable - cost) / taxable) * 100).toFixed(1)}%` : '—'}</span>;
                        },
                        meta: { align: 'right' },
                      },
                    ]}
                    emptyMessage="No line items."
                  />
                  {charges.length > 0 ? (
                    <div className="erp-card p-3 space-y-1">
                      <strong className="text-xs">Additional Charges</strong>
                      {charges.map((c, i) => (
                        <div key={`${c.chargeType}-${i}`} className="flex justify-between">
                          <span>{c.chargeType} {c.taxable ? `(GST ${c.gstPercent}%)` : '(Non-taxable)'}</span>
                          <span className="erp-mono">{formatInr(c.amount)}</span>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ),
            },
            {
              id: 'payments',
              label: 'Payments & Allocations',
              icon: 'payment',
              badge: inspectPaymentsQ.data?.length ?? 0,
              content: inspectPaymentsQ.isLoading ? (
                <p className="text-xs erp-fg-neutral m-0">Loading payment history...</p>
              ) : (
                <div className="space-y-3">
                  {!isInactiveSale(detail) && !isApprovalLockedSale(detail) && saleDueAmount(detail) > 0.009 ? (
                    <div className="flex justify-end">
                      <ErpButton size="sm" roleVariant="save" icon="payment" onClick={() => setPaymentSale(detail)}>Record Payment</ErpButton>
                    </div>
                  ) : null}
                  <PaymentHistoryList
                    payments={inspectPaymentsQ.data ?? []}
                    documentNo={detail.invoiceNo}
                    partyName={partyNameOf(detail.customer)}
                    partyEmail={partyEmailOf(detail.customer)}
                    partyPhone={partyPhoneOf(detail.customer)}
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
                <div className="space-y-3 text-xs">
                  <div className="erp-card p-3 flex flex-wrap items-center justify-between gap-2">
                    <div>Invoice Attachment: <strong className="erp-mono">{detail.attachmentPath || 'None'}</strong></div>
                    <div className="flex flex-wrap gap-2">
                      {detail.attachmentPath ? (
                        <>
                          <ErpButton
                            size="sm"
                            roleVariant="view"
                            icon="view"
                            onClick={async () => {
                              try {
                                const blob = await fetchAuthenticatedBlob(`/api/support/documents/SALE/${detail.id}/attachment-file`, detail.attachmentPath || 'attachment');
                                window.open(blob.blobUrl, '_blank', 'noopener');
                              } catch (err) {
                                pushToast({ tone: 'danger', title: 'Open Failed', body: err instanceof Error ? err.message : 'Error' });
                              }
                            }}
                          >
                            Open File
                          </ErpButton>
                          <ErpButton
                            size="sm"
                            roleVariant="export"
                            icon="export"
                            onClick={async () => {
                              try {
                                const blob = await fetchAuthenticatedBlob(`/api/support/documents/SALE/${detail.id}/attachment-file`, detail.attachmentPath || 'attachment');
                                const a = document.createElement('a');
                                a.href = blob.blobUrl;
                                a.download = blob.filename;
                                a.click();
                              } catch (err) {
                                pushToast({ tone: 'danger', title: 'Download Failed', body: err instanceof Error ? err.message : 'Error' });
                              }
                            }}
                          >
                            Download
                          </ErpButton>
                        </>
                      ) : null}
                    </div>
                  </div>
                  {canEdit ? (
                    <FormField label={attUploading ? 'Uploading...' : 'Upload / Replace Document'} icon="attachment" htmlFor="ins-att">
                      <ErpInput
                        id="ins-att"
                        type="file"
                        disabled={attUploading}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void handleUploadSaleAttachment(detail, f);
                        }}
                      />
                    </FormField>
                  ) : null}
                  <div className="erp-fg-neutral">Payment proofs appear directly inside the Payments & Allocations tab for each receipt.</div>
                </div>
              ),
            },
            {
              id: 'transport',
              label: 'Transport & Notes',
              icon: 'challan',
              content: (
                <div className="space-y-2 text-xs">
                  <div className="erp-card p-3 space-y-1">
                    <div>Transporter: <strong>{detail.transporter || '—'}</strong> • GSTIN: <strong className="erp-mono">{detail.transporterGstin || '—'}</strong></div>
                    <div>Vehicle: <strong className="erp-mono">{detail.vehicleNumber || '—'}</strong> • Door Delivery: <strong>{detail.doorDelivery || '—'}</strong></div>
                    <div>E-Way Bill: <strong className="erp-mono erp-fg-indigo">{detail.ewayBillNo || 'Not Generated'}</strong> • Date: <strong>{detail.ewayBillDate || '—'}</strong> • Distance: <strong>{detail.distanceKm ?? 0} km</strong></div>
                  </div>
                  <div className="erp-card p-3 space-y-1">
                    <div>Billing Address: {detail.billingAddress || '—'}</div>
                    <div>Delivery Address: {detail.deliveryAddress || '—'}</div>
                    <div>Contact: {detail.contactPerson || '—'} {detail.contactPersonMobile || ''}</div>
                    <div>Notes: {detail.notes || detail.remarks || '—'}</div>
                  </div>
                </div>
              ),
            },
            {
              id: 'links',
              label: 'Linked Records',
              icon: 'link',
              content: (
                <div className="space-y-3 text-xs">
                  <div className="erp-card p-3 flex flex-wrap items-center justify-between gap-2">
                    <div>Invoice ID: <strong className="erp-mono">#{detail.id}</strong> • PO/Order: <strong>{detail.orderNo || '—'}</strong> • Ref: <strong>{detail.referenceNo || '—'}</strong></div>
                    <div className="flex gap-2">
                      <ErpButton size="sm" roleVariant="secondary" icon="ledger" onClick={() => setPostingSale(detail)}>Posting Flow (GL/Stock/GST)</ErpButton>
                      <ErpButton size="sm" roleVariant="secondary" icon="audit" onClick={() => setAuditSale(detail)}>Audit Trail</ErpButton>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <strong>Returns & Financial Notes</strong>
                    {settlement ? (
                      <div className="erp-card p-2.5 flex flex-wrap items-center justify-between gap-2">
                        <div>Return Status: <StatusBadge status={settlement.returnStatus ?? 'N/A'} /> • Approved Return: <strong className="erp-mono">{formatInr(settlement.approvedReturnAmount ?? 0)}</strong> • Refunded: <strong className="erp-mono">{formatInr(settlement.settledAmount ?? 0)}</strong></div>
                        <ErpButton size="sm" roleVariant="view" icon="link" onClick={() => openDeepLink({ moduleKey: 'SALES_RETURN', reference: detail.invoiceNo, source: 'Sale Inspector' })}>Open Returns</ErpButton>
                      </div>
                    ) : (
                      <p className="erp-fg-neutral m-0">No sales returns linked to this invoice.</p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <strong>Bank &amp; Statement Reconciliations ({inspectLinkagesQ.data?.linkages?.length ?? 0})</strong>
                    {inspectLinkagesQ.isLoading ? (
                      <p className="erp-fg-neutral m-0">Checking bank &amp; voucher linkages...</p>
                    ) : inspectLinkagesQ.isError ? (
                      <div className="erp-card p-2.5 erp-tone-danger flex items-center justify-between gap-2">
                        <span>Unable to load bank linkages: {inspectLinkagesQ.error instanceof Error ? inspectLinkagesQ.error.message : 'Check BANK_EXPENSE.VIEW permission.'}</span>
                        <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void inspectLinkagesQ.refetch()}>Retry</ErpButton>
                      </div>
                    ) : (inspectLinkagesQ.data?.linkages ?? []).length === 0 ? (
                      <p className="erp-fg-neutral m-0">No bank statement allocations linked yet.</p>
                    ) : (
                      (inspectLinkagesQ.data?.linkages ?? []).map((lk, i) => {
                        const stmtRef = lk.statementReference || lk.originalReference || '';
                        const hasStmtTx = lk.statementTransactionId !== null && lk.statementTransactionId !== undefined;
                        return (
                          <div key={`${lk.statementTransactionId ?? i}-${i}`} className="erp-card p-2.5 flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {stmtRef ? (
                                <ErpButton
                                  size="sm"
                                  roleVariant="ghost"
                                  onClick={() => {
                                    if (hasStmtTx) {
                                      openDeepLink({ moduleKey: 'BANK_STATEMENT', reference: stmtRef, recordId: lk.statementTransactionId, source: 'Sale Linkages' });
                                    } else {
                                      pushToast({ tone: 'info', title: 'Manual / Direct Entry', body: `${stmtRef} is not tied to an imported bank statement line.` });
                                    }
                                  }}
                                >
                                  <span className="erp-mono erp-fg-primary font-bold">{stmtRef}</span>
                                </ErpButton>
                              ) : <span>—</span>}
                              <span>{lk.bankName ?? ''} {lk.bankAccount ?? ''} • {formatBusinessDate(lk.transactionDate)}</span>
                              {lk.financeVoucherNo ? (
                                <ErpButton size="sm" roleVariant="ghost" onClick={() => openDeepLink({ moduleKey: lk.financeVoucherNo?.startsWith('JV') ? 'JOURNAL' : 'BANK_ENTRY', reference: lk.financeVoucherNo, source: 'Sale Linkages' })}>
                                  <StatusBadge status={lk.financeVoucherNo} tone="indigo" />
                                </ErpButton>
                              ) : null}
                              {lk.paymentReference ? (
                                <ErpButton
                                  size="sm"
                                  roleVariant="ghost"
                                  icon="payment"
                                  onClick={() => openDeepLink({ moduleKey: 'PAYMENT_RECEIPT', reference: lk.paymentReference, action: 'PAYMENT', source: 'Sale Linkages' })}
                                >
                                  <span className="erp-mono erp-fg-primary font-bold">{lk.paymentReference}</span>
                                </ErpButton>
                              ) : null}
                            </div>
                            <strong className="erp-mono erp-fg-success">{formatInr(lk.allocatedAmount ?? 0)}</strong>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              ),
            },
          ]}
          dockActions={(() => {
            const inactive = isInactiveSale(detail);
            const appLocked = isApprovalLockedSale(detail);
            const finLocked = isFinanciallyLockedSale(detail);
            const dueAmt = saleDueAmount(detail);
            const retSettle = settlementByInvoice.get(detail.invoiceNo);
            const hasRet = Boolean(retSettle && Number(retSettle.approvedReturnAmount ?? 0) > 0);
            const retEligible = isReturnEligibleSale(detail, retSettle);
            return [
              ...(docStatusOf(detail) === 'PENDING APPROVAL' ? [
                { id: 'approve', label: 'Approve Sale', icon: 'approve' as const, roleVariant: 'approve' as const, disabled: !canApprove, onClick: () => actionMut.mutate({ url: `/api/operations/sales/approve?invoiceNo=${encodeURIComponent(detail.invoiceNo)}`, method: 'POST' }) },
                { id: 'reject', label: 'Reject Sale', icon: 'reject' as const, roleVariant: 'reject' as const, disabled: !canApprove, onClick: () => setRejectSale(detail) },
              ] : []),
              { id: 'edit', label: 'Edit Sale', icon: 'edit', roleVariant: 'edit', disabled: !canEdit || inactive || finLocked, title: finLocked ? 'Financially locked invoice' : inactive ? 'Inactive invoice' : undefined, onClick: () => { setInspected(null); onOpenEditor(detail); } },
              { id: 'dup', label: 'Duplicate Sale', icon: 'duplicate', roleVariant: 'secondary', disabled: !canDuplicate || inactive, onClick: () => { setInspected(null); void handleDuplicateToEditor(detail); } },
              { id: 'pay', label: 'Record Payment', icon: 'payment', roleVariant: 'save', disabled: inactive || appLocked || dueAmt <= 0.009, title: dueAmt <= 0.009 ? 'Fully paid' : appLocked ? 'Awaiting approval' : undefined, onClick: () => setPaymentSale(detail) },
              ...(hasRet ? [{ id: 'viewRet', label: 'View Return', icon: 'view' as const, roleVariant: 'secondary' as const, onClick: () => openDeepLink({ moduleKey: 'SALES_RETURN', reference: detail.invoiceNo, source: 'Sale Inspector' }) }] : []),
              { id: 'ret', label: hasRet ? 'Return Balance' : 'Create Sales Return', icon: 'return', roleVariant: 'warning', disabled: !canReturn || !retEligible, title: !retEligible ? 'Not eligible for return (must be approved & fully paid with returnable balance)' : undefined, onClick: () => setReturnSale(detail) },
              { id: 'pdf', label: 'Tax Invoice PDF', icon: 'pdf', roleVariant: 'export', onClick: () => setPreviewDocNo(detail.invoiceNo) },
              { id: 'excel', label: 'Excel', icon: 'excel', roleVariant: 'export', onClick: () => void handleDownload(detail, 'XLSX') },
              { id: 'email', label: 'Email', icon: 'email', roleVariant: 'comms', disabled: !canEmail || inactive || appLocked, title: appLocked ? 'Awaiting approval' : undefined, onClick: () => setEmailSale(detail) },
              { id: 'wa', label: 'WhatsApp', icon: 'whatsapp', roleVariant: 'save', disabled: !canWhatsapp || inactive || appLocked, title: appLocked ? 'Awaiting approval' : undefined, onClick: () => setWaSale(detail) },
              { id: 'bc', label: 'Barcode', icon: 'barcode', roleVariant: 'secondary', onClick: () => setBarcodeSale(detail) },
              { id: 'audit', label: 'Audit Trail', icon: 'audit', roleVariant: 'secondary', onClick: () => setAuditSale(detail) },
              { id: 'flow', label: 'View Posting Flow', icon: 'ledger', roleVariant: 'primary', onClick: () => setPostingSale(detail) },
              { id: 'eway', label: 'E-Way Bill Center', icon: 'challan', roleVariant: 'secondary', onClick: () => setEwaySale(detail) },
              { id: 'close', label: 'Close', icon: 'cancel', roleVariant: 'ghost', onClick: () => setInspected(null) },
            ];
          })()}
          onCopyNumber={() => {
            void navigator.clipboard?.writeText(detail.invoiceNo);
            pushToast({ tone: 'info', title: 'Copied', body: detail.invoiceNo });
          }}
          onClose={() => setInspected(null)}
        />
      ) : null}

      {paymentSale ? (
        <PaymentRecordModal
          open
          onClose={() => setPaymentSale(null)}
          documentType="SALE"
          documentId={paymentSale.id}
          documentNo={paymentSale.invoiceNo}
          partyName={partyNameOf(paymentSale.customer)}
          partyEmail={partyEmailOf(paymentSale.customer)}
          partyPhone={partyPhoneOf(paymentSale.customer)}
          invoiceDate={paymentSale.invoiceDate}
          dueDate={paymentSale.dueDate}
          totalAmount={paymentSale.totalAmount ?? 0}
          paidAmount={paymentSale.paidAmount ?? 0}
          dueAmount={saleDueAmount(paymentSale)}
          emailSent={Boolean(paymentSale.emailSent)}
          whatsappSent={Boolean(paymentSale.whatsappSent)}
          onEmailInvoice={canEmail ? () => setEmailSale(paymentSale) : undefined}
        />
      ) : null}
      {postingSale ? <PostingFlowModal open docType="SALE" docNo={postingSale.invoiceNo} onClose={() => setPostingSale(null)} /> : null}
      {multiBillOpen ? <MultiBillReceiptModal open documentType="SALE" onClose={() => setMultiBillOpen(false)} /> : null}
      <ModalFrame open={Boolean(ewaySale)} size="sm" title={`E-Way Bill & Transit — ${ewaySale?.invoiceNo ?? ''}`} icon="challan" onClose={() => setEwaySale(null)}>
        {ewaySale ? (
          <div className="space-y-2 text-xs">
            <div className="erp-card p-3 space-y-1">
              <div>E-Way Bill No.: <strong className="erp-mono erp-fg-primary">{ewaySale.ewayBillNo || 'Not Generated'}</strong></div>
              <div>E-Way Bill Date: <strong>{ewaySale.ewayBillDate || '—'}</strong></div>
              <div>Distance: <strong>{ewaySale.distanceKm ?? 0} km</strong></div>
              <div>Transporter: <strong>{ewaySale.transporter || '—'}</strong> ({ewaySale.transporterGstin || '—'})</div>
              <div>Vehicle No.: <strong className="erp-mono">{ewaySale.vehicleNumber || '—'}</strong></div>
            </div>
            <div className="flex justify-end gap-2">
              <ErpButton roleVariant="ghost" size="sm" onClick={() => setEwaySale(null)}>Close</ErpButton>
            </div>
          </div>
        ) : null}
      </ModalFrame>
      {previewDocNo ? <OfficialDocPreviewModal open onClose={() => setPreviewDocNo(null)} type="SALE" docNumber={previewDocNo} /> : null}
      {emailSale ? (
        <EmailDispatchModal
          open
          onClose={() => setEmailSale(null)}
          entityType="SALE"
          entityId={emailSale.id}
          referenceNo={emailSale.invoiceNo}
          defaultRecipient={partyEmailOf(emailSale.customer)}
          defaultSubject={`Tax Invoice ${emailSale.invoiceNo} — ${settings.companyName}`}
          defaultBody={`Dear ${partyNameOf(emailSale.customer)},\n\nPlease find attached Tax Invoice ${emailSale.invoiceNo} dated ${formatBusinessDate(emailSale.invoiceDate)} for ${formatInr(emailSale.totalAmount ?? 0)}.\n\nRegards,\n${settings.companyName}`}
          renderType="SALE"
          partyId={emailSale.customer?.id ?? null}
          partyType="CUSTOMER"
          partyName={partyNameOf(emailSale.customer)}
          totalAmount={Number(emailSale.totalAmount ?? 0)}
          paidAmount={Number(emailSale.paidAmount ?? 0)}
          balanceAmount={saleDueAmount(emailSale)}
          statusBadge={payStatusOf(emailSale)}
          documentDate={emailSale.invoiceDate}
          dueDate={emailSale.dueDate}
          onSent={() => void qc.invalidateQueries({ queryKey: ['operations', 'sales'] })}
        />
      ) : null}
      {waSale ? (
        <WhatsappDispatchModal
          open
          onClose={() => setWaSale(null)}
          documentType="SALE"
          documentNumber={waSale.invoiceNo}
          documentId={waSale.id}
          defaultPhone={partyPhoneOf(waSale.customer)}
          defaultMessage={`Hello ${partyNameOf(waSale.customer)}, please find Tax Invoice ${waSale.invoiceNo} for ${formatInr(waSale.totalAmount ?? 0)} from ${settings.companyName}.`}
          rowVersion={waSale.rowVersion ?? 0}
          partyId={waSale.customer?.id ?? null}
          partyName={partyNameOf(waSale.customer)}
          totalAmount={Number(waSale.totalAmount ?? 0)}
          balanceAmount={saleDueAmount(waSale)}
          documentDate={waSale.invoiceDate}
          dueDate={waSale.dueDate}
          onSent={() => void qc.invalidateQueries({ queryKey: ['operations', 'sales'] })}
        />
      ) : null}
      {barcodeSale ? <DispatchBarcodeModal open onClose={() => setBarcodeSale(null)} docNumber={barcodeSale.invoiceNo} partyName={partyNameOf(barcodeSale.customer)} /> : null}
      {liveStatusSale ? <LiveStatusLinkModal open onClose={() => setLiveStatusSale(null)} invoiceNo={liveStatusSale.invoiceNo} totalAmount={Number(liveStatusSale.totalAmount ?? 0)} /> : null}
      {returnSale ? <CreateSalesReturnModal open onClose={() => setReturnSale(null)} invoiceNo={returnSale.invoiceNo} partyId={Number(returnSale.customer?.id ?? 0)} /> : null}

      <AuditTimelineDrawer
        open={Boolean(auditSale)}
        title={`Audit Trail — ${auditSale?.invoiceNo ?? ''}`}
        entries={(auditQ.data ?? []).map((a, i) => ({
          id: String(a.id ?? i),
          action: a.action ?? 'ACTIVITY',
          actor: a.userName ?? 'System',
          timestamp: a.createdAt ?? '',
          changes: [{ field: 'Detail', before: '', after: a.detail ?? '' }],
        }))}
        onClose={() => setAuditSale(null)}
      />

      <ModalFrame open={Boolean(confirmAction)} title={`${confirmAction?.kind === 'DELETE' ? 'Delete' : 'Cancel'} Sale — ${confirmAction?.sale.invoiceNo ?? ''}`} icon="warning" onClose={() => setConfirmAction(null)}>
        <div className="space-y-3 text-xs">
          <p className="m-0">
            {confirmAction?.kind === 'DELETE'
              ? 'This permanently deletes the invoice and restores stock balances. This action cannot be undone.'
              : 'This cancels the invoice and marks its status CANCELLED while preserving the audit history.'}
          </p>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setConfirmAction(null)}>Keep Invoice</ErpButton>
            <ErpButton
              roleVariant="delete"
              disabled={actionMut.isPending}
              onClick={() => {
                if (!confirmAction) return;
                const inv = encodeURIComponent(confirmAction.sale.invoiceNo);
                actionMut.mutate(
                  confirmAction.kind === 'DELETE'
                    ? { url: `/api/operations/sales?invoiceNo=${inv}`, method: 'DELETE' }
                    : { url: `/api/operations/sales/cancel?invoiceNo=${inv}`, method: 'POST' }
                );
              }}
            >
              Confirm {confirmAction?.kind === 'DELETE' ? 'Delete' : 'Cancel'}
            </ErpButton>
          </div>
        </div>
      </ModalFrame>

      <ModalFrame open={Boolean(rejectSale)} title={`Reject Invoice — ${rejectSale?.invoiceNo ?? ''}`} icon="reject" onClose={() => setRejectSale(null)}>
        <form
          className="space-y-3"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (!rejectReason.trim()) {
              pushToast({ tone: 'warning', title: 'Reason Required', body: 'Enter a rejection reason.' });
              return;
            }
            if (rejectSale) {
              actionMut.mutate({
                url: `/api/operations/sales/reject?invoiceNo=${encodeURIComponent(rejectSale.invoiceNo)}&reason=${encodeURIComponent(rejectReason.trim())}`,
                method: 'POST',
              });
            }
          }}
        >
          <FormField label="Rejection Reason" icon="edit" required htmlFor="sr-reason">
            <ErpInput id="sr-reason" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} />
          </FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setRejectSale(null)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="reject" disabled={actionMut.isPending}>Confirm Reject</ErpButton>
          </div>
        </form>
      </ModalFrame>

      <ModalFrame open={saveViewOpen} title="Save Current Filter View" icon="save" onClose={() => setSaveViewOpen(false)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); if (viewName.trim()) saveViewMut.mutate(); }}>
          <FormField label="View Name" required htmlFor="sv-nm">
            <ErpInput id="sv-nm" value={viewName} onChange={(e) => setViewName(e.target.value)} placeholder="e.g. Overdue Q4" />
          </FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setSaveViewOpen(false)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" disabled={saveViewMut.isPending || !viewName.trim()}>Save View</ErpButton>
          </div>
        </form>
      </ModalFrame>
    </>
  );
}
