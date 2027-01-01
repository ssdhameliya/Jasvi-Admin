import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ActionMenu } from '../../components/erp/ActionMenu';
import {
  ErpButton,
  ErpDatePicker,
  ErpInput,
  ErpSelect,
  ErpToggleSwitch,
  FormField,
  StatusBadge,
} from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { ExportMenu } from '../../components/erp/ExportMenu';
import { KpiCardRow } from '../../components/erp/KpiCardRow';
import { useToast } from '../../components/erp/ToastProvider';
import { useAppDialog } from '../../components/erp/dialogs/AppDialogProvider';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { PostingFlowModal } from '../sales/components/PostingFlowModal';
import { EInvoiceTab } from './components/EInvoiceTab';
import { TdsTab } from './components/TdsTab';
import { useAuth } from '../../core/auth/permissions';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import { apiRequest, downloadAuthenticatedFile } from '../../core/api/httpClient';
import type { Gstr2bMetricsDto, Gstr2bRecordDto, Gstr3bSummaryDto } from '../../core/api/bankingTypes';
import { formatBusinessDate, formatBusinessDateTime, formatInr, todayBusinessIso } from '../../core/clock/businessClock';
import { triggerCsvDownload, triggerXlsxDownload } from '../../core/export/exportCsv';
import { openPrintableRegisterPdf, recordDownloadTransfer } from '../../core/export/exportRegister';

type CompTab = 'GSTR2B' | 'GSTR3B' | 'GSTR1' | 'EINVOICE' | 'TDS' | 'EWAY' | 'TALLY';
type Gstr1Sub = 'B2B' | 'B2CS' | 'CDNR' | 'HSN' | 'DOCS';

interface SupplierNoticeDto {
  reconciliationId: number;
  supplierGstin: string;
  supplierName: string;
  supplierPhone?: string;
  supplierEmail?: string;
  invoiceNo: string;
  invoiceDate: string;
  taxableAmount: number;
  taxAmount: number;
  returnPeriod: string;
  messageText: string;
  whatsappUrl?: string;
  emailSubject?: string;
  emailBody?: string;
}

interface EligibleSaleDto {
  saleId: number;
  invoiceNumber: string;
  invoiceDate: string;
  customerName: string;
  customerGstin: string;
  destinationCity: string;
  totalAmount: number;
}

interface EwbImportResponse {
  totalRows: number;
  updatedCount: number;
  skippedCount: number;
  failedCount: number;
  messages?: string[];
}

interface TallyClientProfileDto {
  id: number;
  clientName: string;
  tallyCompanyName?: string;
  gstin?: string;
}

interface TallyTemplateVersionDto {
  id: number;
  clientProfileId: number;
  templateName: string;
  versionCode?: string;
  isActive?: boolean;
  isLocked?: boolean;
}

interface TallyLineItemDto {
  id: number;
  billRecordId: number;
  lineNumber: number;
  extractedItemName: string;
  mappedTallyStockItem: string;
  hsnSac: string;
  quantity: number;
  uom: string;
  rate: number;
  taxableAmount: number;
  lineAccuracyPercentage: number;
  lineErrorNotes?: string;
}

interface TallyBillDto {
  id: number;
  batchId: number;
  voucherMode: string;
  invoiceNumber: string;
  invoiceDate: string;
  vendorNamePrinted: string;
  vendorGstin: string;
  tallyPartyLedger: string;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  grandTotal: number;
  accuracyPercentage: number;
  status: string;
  lineItems?: TallyLineItemDto[];
}

interface TallyBatchMetricsDto {
  totalBills: number;
  highAccuracyCount: number;
  needsReviewCount: number;
  exportedCount: number;
  totalTaxable: number;
  totalGrandTotal: number;
}

function defaultPeriod(): string {
  const iso = todayBusinessIso();
  const [y, m] = iso.split('-');
  return `${m ?? '01'}${y ?? '2026'}`;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

function downloadTextFile(filename: string, content: string, mime = 'application/json;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function ComplianceTallyPage({ initialTab = 'GSTR2B' }: { initialTab?: CompTab }) {
  const [tab, setTab] = useState<CompTab>(initialTab);
  const [gstr1Sub, setGstr1Sub] = useState<Gstr1Sub>('B2B');
  const [period, setPeriod] = useState(defaultPeriod);
  const [inspected2b, setInspected2b] = useState<Gstr2bRecordDto | null>(null);
  const [postingDoc, setPostingDoc] = useState<{ type: string; no: string } | null>(null);

  // GSTR-2B filters & modals (GstComplianceCenter.fxml)
  const [gstr2bFrom, setGstr2bFrom] = useState('');
  const [gstr2bTo, setGstr2bTo] = useState('');
  const [gstr2bSearch, setGstr2bSearch] = useState('');
  const [gstr2bStatus, setGstr2bStatus] = useState('ALL');
  const [gstr1Search, setGstr1Search] = useState('');
  const [import2bOpen, setImport2bOpen] = useState(false);
  const [import2bFile, setImport2bFile] = useState<File | null>(null);
  const [noticeData, setNoticeData] = useState<SupplierNoticeDto | null>(null);

  // E-Way Bill filters & modals (EWayBillCenter.fxml)
  const [ewayView, setEwayView] = useState<'EXISTING' | 'ELIGIBLE'>('EXISTING');
  const [ewaySearch, setEwaySearch] = useState('');
  const [ewayStatusFilter, setEwayStatusFilter] = useState('ALL');
  const [ewaySalesSearch, setEwaySalesSearch] = useState('');
  const [genEwbSale, setGenEwbSale] = useState<EligibleSaleDto | null>(null);
  const [vehTarget, setVehTarget] = useState<Record<string, unknown> | null>(null);
  const [ewbTransId, setEwbTransId] = useState('');
  const [ewbTransName, setEwbTransName] = useState('');
  const [ewbVehicleNo, setEwbVehicleNo] = useState('');
  const [ewbDistKm, setEwbDistKm] = useState('100');
  const [ewbNo, setEwbNo] = useState('');
  const [ewbDate, setEwbDate] = useState(todayBusinessIso());
  const [importEwbOpen, setImportEwbOpen] = useState(false);
  const [importEwbFile, setImportEwbFile] = useState<File | null>(null);
  const [importEwbSummary, setImportEwbSummary] = useState<EwbImportResponse | null>(null);

  // Bill-to-Tally workspace state & modals (BillToTally.fxml)
  const [tallyProfileId, setTallyProfileId] = useState('');
  const [tallyTemplateId, setTallyTemplateId] = useState('');
  const [tallyBatchId, setTallyBatchId] = useState('');
  const [selectedBillId, setSelectedBillId] = useState<number | null>(null);
  const [tallyUrl, setTallyUrl] = useState('http://localhost:9000');
  const [xmlModalOpen, setXmlModalOpen] = useState(false);
  const [xmlFrom, setXmlFrom] = useState('');
  const [xmlTo, setXmlTo] = useState(todayBusinessIso());
  const [xmlVoucherType, setXmlVoucherType] = useState('ALL');
  const [xmlCompany, setXmlCompany] = useState('');
  const [xmlIncludeMasters, setXmlIncludeMasters] = useState(true);

  const { pushToast } = useToast();
  const dialog = useAppDialog();
  const qc = useQueryClient();
  const { isAdmin, hasPermission } = useAuth();
  const canGstEdit = isAdmin || hasPermission('GST_COMPLIANCE.RECONCILE');
  const canGstExport = isAdmin || hasPermission('GST_COMPLIANCE.EXPORT');
  const canEwayEdit = isAdmin || hasPermission('EWAY_BILL.CREATE') || hasPermission('EWAY_BILL.EDIT');
  const canEwayExport = isAdmin || hasPermission('EWAY_BILL.EXPORT');
  const canTallyEdit = isAdmin || hasPermission('TALLY.CREATE') || hasPermission('TALLY.EDIT');
  const canTallyExport = isAdmin || hasPermission('TALLY.EXPORT');
  const { pending, consumeForView, openDeepLink } = useDeepLink();

  useEffect(() => {
    const dl =
      consumeForView('eway-bill') ??
      consumeForView('gst-compliance') ??
      consumeForView('compliance') ??
      consumeForView('tally-batches');
    if (!dl) return;
    if (dl.view === 'eway-bill') setTab('EWAY');
    else if (dl.view === 'tally-batches') setTab('TALLY');
    else if (dl.view === 'gst-compliance' || dl.view === 'compliance') setTab('GSTR2B');
    if (dl.reference && (dl.reference.startsWith('IN/') || dl.reference.startsWith('PU/'))) {
      setPostingDoc({ type: dl.reference.startsWith('PU/') ? 'PURCHASE' : 'SALE', no: dl.reference });
    }
  }, [pending, consumeForView]);

  const gstr2bQ = useQuery({
    queryKey: ['gst', '2b', period],
    enabled: tab === 'GSTR2B' && Boolean(period),
    queryFn: async ({ signal }) => {
      const res = await apiRequest<Gstr2bRecordDto[]>(`/api/gst/reconciliation/${encodeURIComponent(period)}`, { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const gstr2bMetricsQ = useQuery({
    queryKey: ['gst', '2b-metrics', period],
    enabled: tab === 'GSTR2B' && Boolean(period),
    queryFn: async ({ signal }) =>
      (await apiRequest<Gstr2bMetricsDto>(`/api/gst/metrics/${encodeURIComponent(period)}`, { signal })).data,
  });

  const gstr3bQ = useQuery({
    queryKey: ['gst', 'gstr3b', period],
    enabled: (tab === 'GSTR3B' || tab === 'GSTR2B') && Boolean(period),
    queryFn: async ({ signal }) =>
      (await apiRequest<Gstr3bSummaryDto>(`/api/gst/gstr3b/${encodeURIComponent(period)}`, { signal })).data,
  });

  const gstr1Q = useQuery({
    queryKey: ['gst', 'gstr1', period],
    enabled: tab === 'GSTR1' && Boolean(period),
    queryFn: async ({ signal }) => (await apiRequest<unknown>(`/api/gst/gstr1/${encodeURIComponent(period)}`, { signal })).data,
  });

  const ewayQ = useQuery({
    queryKey: ['eway-bill'],
    enabled: tab === 'EWAY',
    queryFn: async ({ signal }) => {
      const res = await apiRequest<Record<string, unknown>[]>('/api/eway-bill', { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const ewayEligibleQ = useQuery({
    queryKey: ['eway-bill', 'eligible'],
    enabled: tab === 'EWAY',
    queryFn: async ({ signal }) => {
      const res = await apiRequest<EligibleSaleDto[]>('/api/eway-bill/eligible-sales', { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const tallyProfilesQ = useQuery({
    queryKey: ['tally', 'profiles'],
    enabled: tab === 'TALLY',
    queryFn: async ({ signal }) => {
      const res = await apiRequest<TallyClientProfileDto[]>('/api/tally-automation/profiles', { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const tallyTemplatesQ = useQuery({
    queryKey: ['tally', 'templates', tallyProfileId],
    enabled: tab === 'TALLY' && Boolean(tallyProfileId),
    queryFn: async ({ signal }) => {
      const res = await apiRequest<TallyTemplateVersionDto[]>(
        `/api/tally-automation/clients/${encodeURIComponent(tallyProfileId)}/templates`,
        { signal }
      );
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const tallyQ = useQuery({
    queryKey: ['tally', 'batches'],
    enabled: tab === 'TALLY',
    queryFn: async ({ signal }) => {
      const res = await apiRequest<Record<string, unknown>[] | { content?: Record<string, unknown>[] }>(
        '/api/tally-automation/batches?page=0&size=50',
        { signal }
      );
      if (Array.isArray(res.data)) return res.data;
      if (res.data && Array.isArray(res.data.content)) return res.data.content;
      return [];
    },
  });

  useEffect(() => {
    if (tab !== 'TALLY') return;
    const first = tallyQ.data?.[0];
    if (!tallyBatchId && first) {
      setTallyBatchId(String(first.id ?? ''));
    }
  }, [tab, tallyBatchId, tallyQ.data]);

  const selectedBatch = useMemo(
    () => (tallyQ.data ?? []).find((b) => String(b.id ?? '') === tallyBatchId) ?? null,
    [tallyQ.data, tallyBatchId]
  );

  const selectedBatchId = Number(tallyBatchId || 0);

  const batchBillsQ = useQuery({
    queryKey: ['tally', 'batch-bills', selectedBatchId],
    enabled: tab === 'TALLY' && selectedBatchId > 0,
    queryFn: async ({ signal }) => {
      const res = await apiRequest<TallyBillDto[]>(`/api/tally-automation/batches/${selectedBatchId}/bills`, { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const batchMetricsQ = useQuery({
    queryKey: ['tally', 'batch-metrics', selectedBatchId],
    enabled: tab === 'TALLY' && selectedBatchId > 0,
    queryFn: async ({ signal }) =>
      (await apiRequest<TallyBatchMetricsDto>(`/api/tally-automation/batches/${selectedBatchId}/metrics`, { signal })).data,
  });

  const selectedBill = useMemo(
    () => (batchBillsQ.data ?? []).find((b) => b.id === selectedBillId) ?? (batchBillsQ.data ?? [])[0] ?? null,
    [batchBillsQ.data, selectedBillId]
  );

  const postOffsetMut = useMutation({
    mutationFn: async () => apiRequest(`/api/gst/gstr3b/${encodeURIComponent(period)}/post-utilization`, { method: 'POST' }),
    onSuccess: () => pushToast({ tone: 'success', title: 'Monthly ITC Offset Posted to GL', body: period }),
    onError: (err) => pushToast({ tone: 'danger', title: 'Post Offset Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const import2bMut = useMutation({
    mutationFn: async () => {
      if (!import2bFile) throw new Error('Select a GSTR-2B JSON or Excel file.');
      const base64Content = await fileToBase64(import2bFile);
      return apiRequest<Gstr2bRecordDto[]>(`/api/gst/reconciliation/${encodeURIComponent(period)}/import-file`, {
        method: 'POST',
        body: { fileName: import2bFile.name, base64Content },
      });
    },
    onSuccess: (res) => {
      pushToast({ tone: 'success', title: 'GSTR-2B Imported & Reconciled', body: `${Array.isArray(res.data) ? res.data.length : 0} record(s)` });
      setImport2bOpen(false);
      setImport2bFile(null);
      void qc.invalidateQueries({ queryKey: ['gst', '2b'] });
      void qc.invalidateQueries({ queryKey: ['gst', '2b-metrics'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'GSTR-2B Import Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const noticeMut = useMutation({
    mutationFn: async (id: number) => (await apiRequest<SupplierNoticeDto>(`/api/gst/reconciliation/${id}/notice`)).data,
    onSuccess: (d) => {
      if (d) setNoticeData(d);
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Notice Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const monthlyPackMut = useMutation({
    mutationFn: async () =>
      (await apiRequest<{ message?: string; sentCount?: number }>(`/api/gst/monthly-pack/run?period=${encodeURIComponent(period)}`, {
        method: 'POST',
      })).data,
    onSuccess: (d) => pushToast({ tone: 'success', title: 'Monthly Compliance Pack Run', body: d?.message ?? `Period ${period}` }),
    onError: (err) => pushToast({ tone: 'danger', title: 'Monthly Pack Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const genEwbMut = useMutation({
    mutationFn: async () => {
      if (!genEwbSale) throw new Error('Select a sale.');
      return apiRequest(`/api/eway-bill/generate/${genEwbSale.saleId}`, {
        method: 'POST',
        body: {
          transporterId: ewbTransId.trim(),
          transporterName: ewbTransName.trim(),
          vehicleNo: ewbVehicleNo.trim().toUpperCase(),
          distanceKm: Number(ewbDistKm) || 0,
          ewayBillNo: ewbNo.trim(),
          ewayBillDate: ewbDate,
        },
      });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'E-Way Bill Generated', body: genEwbSale?.invoiceNumber });
      setGenEwbSale(null);
      setEwayView('EXISTING');
      void qc.invalidateQueries({ queryKey: ['eway-bill'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Generate E-Way Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const updateVehMut = useMutation({
    mutationFn: async () => {
      if (!vehTarget) throw new Error('No E-Way Bill selected.');
      const id = Number(vehTarget.id ?? 0);
      return apiRequest(`/api/eway-bill/${id}/update-vehicle`, {
        method: 'PUT',
        body: {
          vehicleNo: ewbVehicleNo.trim().toUpperCase(),
          transporterId: ewbTransId.trim(),
          transporterName: ewbTransName.trim(),
          distanceKm: Number(ewbDistKm) || 0,
        },
      });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Vehicle Details Updated' });
      setVehTarget(null);
      void qc.invalidateQueries({ queryKey: ['eway-bill'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Update Vehicle Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const exportEwbJsonMut = useMutation({
    mutationFn: async (row: Record<string, unknown>) => {
      const id = Number(row.id ?? 0);
      const res = await apiRequest<Record<string, unknown>>(`/api/eway-bill/${id}/export-json`);
      return { row, data: res.data };
    },
    onSuccess: ({ row, data }) => {
      const safe = String(row.ewayBillNo ?? row.docNo ?? row.id ?? 'ewb').replace(/[^\w-]+/g, '_');
      downloadTextFile(`eway-nic-${safe}.json`, JSON.stringify(data ?? {}, null, 2));
      pushToast({ tone: 'success', title: 'E-Way NIC JSON Exported' });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Export Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const importEwbMut = useMutation({
    mutationFn: async () => {
      if (!importEwbFile) throw new Error('Select an E-Way response JSON/Excel file.');
      const base64Content = await fileToBase64(importEwbFile);
      return (await apiRequest<EwbImportResponse>('/api/eway-bill/import-response', {
        method: 'POST',
        body: { fileName: importEwbFile.name, base64Content },
      })).data;
    },
    onSuccess: (d) => {
      setImportEwbSummary(d ?? null);
      pushToast({
        tone: (d?.failedCount ?? 0) > 0 ? 'warning' : 'success',
        title: 'E-Way Portal Response Imported',
        body: `Updated: ${d?.updatedCount ?? 0}, Skipped: ${d?.skippedCount ?? 0}, Failed: ${d?.failedCount ?? 0}`,
      });
      void qc.invalidateQueries({ queryKey: ['eway-bill'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Import Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const tallyExportMut = useMutation({
    mutationFn: async (format: 'XML' | 'JSON' | 'GST_PORTAL' | 'EXCEL') => {
      const billIds = (batchBillsQ.data ?? []).map((b) => b.id);
      return (await apiRequest<{ success: boolean; exportedCount: number; message: string; payloadContent?: string }>(
        '/api/tally-automation/export',
        { method: 'POST', body: { batchId: selectedBatchId, billIds, exportFormat: format, tallyUrl: tallyUrl.trim() } }
      )).data;
    },
    onSuccess: (d, format) => {
      if (d?.payloadContent) {
        const ext = format === 'XML' ? 'xml' : format === 'EXCEL' ? 'csv' : 'json';
        const suffix = format === 'GST_PORTAL' ? '-gst-portal' : '';
        downloadTextFile(
          `tally-batch-${selectedBatchId}${suffix}.${ext}`,
          d.payloadContent,
          format === 'XML' ? 'application/xml' : format === 'EXCEL' ? 'text/csv' : 'application/json'
        );
      }
      pushToast({ tone: d?.success ? 'success' : 'warning', title: `Tally ${format.replace('_', ' ')} Export`, body: d?.message ?? 'Done' });
      void qc.invalidateQueries({ queryKey: ['tally'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Tally Export Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const deleteBillMut = useMutation({
    mutationFn: async (billId: number) => apiRequest(`/api/tally-automation/bills/${billId}`, { method: 'DELETE' }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Bill Removed from Batch' });
      setSelectedBillId(null);
      void qc.invalidateQueries({ queryKey: ['tally', 'batch-bills', selectedBatchId] });
      void qc.invalidateQueries({ queryKey: ['tally', 'batch-metrics', selectedBatchId] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Delete Bill Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const markExportedMut = useMutation({
    mutationFn: async () => {
      const billIds = (batchBillsQ.data ?? []).map((b) => b.id);
      return apiRequest('/api/tally-automation/export/mark-exported', {
        method: 'POST',
        body: { batchId: selectedBatchId, billIds, tallyUrl: tallyUrl.trim() },
      });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Batch Bills Marked Exported' });
      void qc.invalidateQueries({ queryKey: ['tally'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Mark Exported Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const erpXmlMut = useMutation({
    mutationFn: async () =>
      (await apiRequest<{ success: boolean; voucherCount: number; masterCount: number; message: string; xmlContent?: string }>(
        '/api/tally-automation/erp-vouchers/xml',
        {
          method: 'POST',
          body: {
            fromDate: xmlFrom || null,
            toDate: xmlTo || null,
            voucherTypeFilter: xmlVoucherType,
            companyName: xmlCompany.trim(),
            includeMasters: xmlIncludeMasters,
          },
        }
      )).data,
    onSuccess: (d) => {
      if (d?.xmlContent) {
        downloadTextFile(`erp-vouchers-tally-${todayBusinessIso()}.xml`, d.xmlContent, 'application/xml;charset=utf-8');
      }
      pushToast({
        tone: d?.success ? 'success' : 'warning',
        title: 'ERP Tally XML Generated',
        body: d?.message ?? `${d?.voucherCount ?? 0} voucher(s), ${d?.masterCount ?? 0} master(s)`,
      });
      setXmlModalOpen(false);
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'XML Export Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const m2b = gstr2bMetricsQ.data;
  const filtered2b = useMemo(() => {
    const q = gstr2bSearch.trim().toLowerCase();
    return (gstr2bQ.data ?? []).filter((r) => {
      if (gstr2bStatus !== 'ALL' && String(r.matchStatus ?? '').toUpperCase() !== gstr2bStatus) return false;
      const dt = String(r.invoiceDate ?? '').slice(0, 10);
      if (gstr2bFrom && dt && dt < gstr2bFrom) return false;
      if (gstr2bTo && dt && dt > gstr2bTo) return false;
      if (q) {
        const hay = `${r.supplierGstin ?? ''} ${r.supplierTradeName ?? ''} ${r.invoiceNumber ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [gstr2bQ.data, gstr2bSearch, gstr2bStatus, gstr2bFrom, gstr2bTo]);

  const filteredEway = useMemo(() => {
    const q = ewaySearch.trim().toLowerCase();
    return (ewayQ.data ?? []).filter((r) => {
      const st = String(r.status ?? '').toUpperCase();
      if (ewayStatusFilter !== 'ALL' && !st.includes(ewayStatusFilter)) return false;
      if (q) {
        const hay = `${r.ewayBillNo ?? ''} ${r.docNo ?? r.invoiceNo ?? ''} ${r.vehicleNo ?? ''} ${r.toPartyName ?? r.partyName ?? r.customerName ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [ewayQ.data, ewaySearch, ewayStatusFilter]);

  const filteredEwayTotalValue = useMemo(
    () => filteredEway.reduce((s, r) => s + Number(r.totalValue ?? 0), 0),
    [filteredEway]
  );

  const filteredEligibleSales = useMemo(() => {
    const q = ewaySalesSearch.trim().toLowerCase();
    return (ewayEligibleQ.data ?? []).filter((s) => {
      if (!q) return true;
      return `${s.invoiceNumber ?? ''} ${s.customerName ?? ''} ${s.customerGstin ?? ''} ${s.destinationCity ?? ''}`.toLowerCase().includes(q);
    });
  }, [ewayEligibleQ.data, ewaySalesSearch]);

  const filteredEligibleTotal = useMemo(
    () => filteredEligibleSales.reduce((s, r) => s + Number(r.totalAmount ?? 0), 0),
    [filteredEligibleSales]
  );

  const handleDeleteBill = async (bill: TallyBillDto) => {
    const ok = await dialog.confirm({
      title: 'Delete Extracted Bill',
      message: `Remove invoice "${bill.invoiceNumber || `#${bill.id}`}" from batch ${String(selectedBatch?.batchReference ?? selectedBatchId)}?`,
      tone: 'delete',
      confirmLabel: 'Delete Bill',
      confirmRole: 'delete',
    });
    if (ok) deleteBillMut.mutate(bill.id);
  };

  const pageTitle =
    tab === 'GSTR2B' ? 'GST Compliance & 2B Reconciliation Center'
      : tab === 'GSTR3B' ? 'GSTR-3B Tax Set-Off'
      : tab === 'GSTR1' ? 'GSTR-1 Statutory Return Center'
      : tab === 'EINVOICE' ? 'e-Invoice (IRN & Signed QR)'
      : tab === 'TDS' ? 'TDS Register & Form 26Q'
      : tab === 'EWAY' ? 'E-Way Bill & E-Invoice Center'
      : 'Multi-Format Bill-to-Tally Automation';

  return (
    <div className="erp-page-fullwidth">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="font-extrabold text-lg">{pageTitle}</div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {(tab === 'GSTR2B' || tab === 'GSTR1' || tab === 'GSTR3B') ? (
            <div className="w-36">
              <ErpInput id="gst-per" aria-label="GST Period (MMYYYY)" value={period} placeholder="MMYYYY" onChange={(e) => setPeriod(e.target.value)} />
            </div>
          ) : null}
          {tab === 'GSTR2B' && canGstEdit ? (
            <ErpButton size="sm" roleVariant="primary" icon="import" onClick={() => setImport2bOpen(true)}>
              Import GSTR-2B
            </ErpButton>
          ) : null}
          {tab === 'GSTR2B' && isAdmin ? (
            <ErpButton size="sm" roleVariant="secondary" icon="send" disabled={monthlyPackMut.isPending} onClick={() => monthlyPackMut.mutate()}>
              Run Monthly Pack
            </ErpButton>
          ) : null}
          {tab === 'GSTR1' ? (
            <ErpButton size="sm" roleVariant="export" icon="export" onClick={() => { void downloadAuthenticatedFile(`/api/gst/gstr1/${encodeURIComponent(period)}/json`, `gstr1-${period}.json`); }}>
              Export GSTR-1 JSON
            </ErpButton>
          ) : null}
          {tab === 'GSTR3B' ? (
            <ErpButton size="sm" roleVariant="save" icon="save" disabled={!(isAdmin || hasPermission('GST_COMPLIANCE.POST_GL')) || postOffsetMut.isPending} onClick={() => postOffsetMut.mutate()}>
              Post Monthly ITC Offset to GL
            </ErpButton>
          ) : null}
          {tab === 'TALLY' ? (
            <>
              <ErpButton size="sm" roleVariant="secondary" icon="supplier" onClick={() => openDeepLink({ moduleKey: 'CLIENTS_DIRECTORY', reference: '', source: 'Bill to Tally' })}>
                Clients Directory
              </ErpButton>
              <ErpButton size="sm" roleVariant="secondary" icon="folder" onClick={() => openDeepLink({ moduleKey: 'CLIENT_TEMPLATES', reference: '', source: 'Bill to Tally' })}>
                Client Templates
              </ErpButton>
              {canTallyExport ? (
                <ErpButton size="sm" roleVariant="export" icon="export" onClick={() => setXmlModalOpen(true)}>
                  Export ERP Vouchers XML
                </ErpButton>
              ) : null}
            </>
          ) : null}
          {(tab === 'GSTR2B' || tab === 'GSTR3B' || tab === 'GSTR1') ? (
            <>
              <ErpButton size="sm" roleVariant="secondary" icon="sales" onClick={() => openDeepLink({ moduleKey: 'CREDIT_NOTE', reference: '', source: 'GST Compliance' })}>
                Credit Notes
              </ErpButton>
              <ErpButton size="sm" roleVariant="secondary" icon="purchase" onClick={() => openDeepLink({ moduleKey: 'DEBIT_NOTE', reference: '', source: 'GST Compliance' })}>
                Debit Notes
              </ErpButton>
            </>
          ) : null}
          {tab !== 'EINVOICE' && tab !== 'TDS' && (tab === 'EWAY' ? canEwayExport : tab === 'TALLY' ? canTallyExport : canGstExport) ? (
            <ExportMenu
              onExportExcel={() => {
                if (tab === 'GSTR2B') {
                  triggerXlsxDownload(`gstr2b-${period}.xlsx`, 'GSTR-2B', ['GSTIN', 'Supplier', 'Invoice', 'Date', 'Taxable', 'IGST', 'CGST', 'SGST', 'Status'], (gstr2bQ.data ?? []).map((r) => [r.supplierGstin, r.supplierTradeName ?? '', r.invoiceNumber, r.invoiceDate ?? '', Number(r.taxableValue ?? 0), Number(r.igstAmount ?? 0), Number(r.cgstAmount ?? 0), Number(r.sgstAmount ?? 0), r.matchStatus ?? '']));
                  recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'XLSX', moduleName: 'GST', fileName: `gstr2b-${period}.xlsx`, status: 'COMPLETED' });
                } else if (tab === 'EWAY') {
                  triggerXlsxDownload('eway-bills.xlsx', 'E-Way Bills', ['ID', 'E-Way No', 'Doc No', 'Party', 'Vehicle', 'Distance', 'Value', 'Status'], (ewayQ.data ?? []).map((r) => [String(r.id ?? ''), String(r.ewayBillNo ?? ''), String(r.docNo ?? ''), String(r.toPartyName ?? ''), String(r.vehicleNo ?? ''), Number(r.actualDistKm ?? 0), Number(r.totalValue ?? 0), String(r.status ?? '')]));
                  recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'XLSX', moduleName: 'EWAY', fileName: 'eway-bills.xlsx', status: 'COMPLETED' });
                } else if (tab === 'TALLY') {
                  triggerXlsxDownload('tally-batches.xlsx', 'Tally Batches', ['Batch Ref', 'Client', 'Files', 'Processed', 'Status'], (tallyQ.data ?? []).map((r) => [String(r.batchReference ?? ''), String(r.clientName ?? ''), Number(r.totalFiles ?? 0), Number(r.processedCount ?? 0), String(r.status ?? '')]));
                  recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'XLSX', moduleName: 'TALLY', fileName: 'tally-batches.xlsx', status: 'COMPLETED' });
                } else {
                  void downloadAuthenticatedFile(`/api/gst/gstr1/${encodeURIComponent(period)}/json`, `gstr1-${period}.json`);
                }
              }}
              onExportCsv={() => {
                if (tab === 'GSTR2B') {
                  triggerCsvDownload(`gstr2b-${period}.csv`, ['GSTIN', 'Supplier', 'Invoice', 'Date', 'Taxable', 'IGST', 'CGST', 'SGST', 'Status'], (gstr2bQ.data ?? []).map((r) => [r.supplierGstin, r.supplierTradeName ?? '', r.invoiceNumber, r.invoiceDate ?? '', Number(r.taxableValue ?? 0), Number(r.igstAmount ?? 0), Number(r.cgstAmount ?? 0), Number(r.sgstAmount ?? 0), r.matchStatus ?? '']));
                  recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'CSV', moduleName: 'GST', fileName: `gstr2b-${period}.csv`, status: 'COMPLETED' });
                } else if (tab === 'EWAY') {
                  triggerCsvDownload('eway-bills.csv', ['ID', 'E-Way No', 'Doc No', 'Party', 'Vehicle', 'Distance', 'Value', 'Status'], (ewayQ.data ?? []).map((r) => [String(r.id ?? ''), String(r.ewayBillNo ?? ''), String(r.docNo ?? ''), String(r.toPartyName ?? ''), String(r.vehicleNo ?? ''), Number(r.actualDistKm ?? 0), Number(r.totalValue ?? 0), String(r.status ?? '')]));
                  recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'CSV', moduleName: 'EWAY', fileName: 'eway-bills.csv', status: 'COMPLETED' });
                } else if (tab === 'TALLY') {
                  triggerCsvDownload('tally-batches.csv', ['Batch Ref', 'Client', 'Files', 'Processed', 'Status'], (tallyQ.data ?? []).map((r) => [String(r.batchReference ?? ''), String(r.clientName ?? ''), Number(r.totalFiles ?? 0), Number(r.processedCount ?? 0), String(r.status ?? '')]));
                  recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'CSV', moduleName: 'TALLY', fileName: 'tally-batches.csv', status: 'COMPLETED' });
                } else {
                  void downloadAuthenticatedFile(`/api/gst/gstr1/${encodeURIComponent(period)}/json`, `gstr1-${period}.json`);
                }
              }}
              onExportPdf={() => {
                if (tab === 'GSTR2B') {
                  openPrintableRegisterPdf({ title: `GSTR-2B Reconciliation (${period})`, headers: ['GSTIN', 'Supplier', 'Invoice', 'Date', 'Taxable', 'IGST', 'CGST', 'SGST', 'Status'], rows: (gstr2bQ.data ?? []).map((r) => [r.supplierGstin, r.supplierTradeName ?? '', r.invoiceNumber, r.invoiceDate ?? '', Number(r.taxableValue ?? 0), Number(r.igstAmount ?? 0), Number(r.cgstAmount ?? 0), Number(r.sgstAmount ?? 0), r.matchStatus ?? '']), moduleName: 'GST' });
                } else if (tab === 'EWAY') {
                  openPrintableRegisterPdf({ title: 'E-Way Bill Register', headers: ['ID', 'E-Way No', 'Doc No', 'Party', 'Vehicle', 'Distance', 'Value', 'Status'], rows: (ewayQ.data ?? []).map((r) => [String(r.id ?? ''), String(r.ewayBillNo ?? ''), String(r.docNo ?? ''), String(r.toPartyName ?? ''), String(r.vehicleNo ?? ''), Number(r.actualDistKm ?? 0), Number(r.totalValue ?? 0), String(r.status ?? '')]), moduleName: 'EWAY' });
                } else {
                  openPrintableRegisterPdf({ title: tab === 'TALLY' ? 'Tally Batches' : `GST Return (${period})`, headers: ['Batch Ref', 'Client', 'Files', 'Processed', 'Status'], rows: (tallyQ.data ?? []).map((r) => [String(r.batchReference ?? ''), String(r.clientName ?? ''), Number(r.totalFiles ?? 0), Number(r.processedCount ?? 0), String(r.status ?? '')]), moduleName: 'TALLY' });
                }
              }}
            />
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {([
          ['GSTR2B', 'GSTR-2B ITC Recon'],
          ['GSTR3B', 'GSTR-3B Set-Off'],
          ['GSTR1', 'GSTR-1 Return'],
          ['EINVOICE', 'e-Invoice (IRN & QR)'],
          ['TDS', 'TDS & Form 26Q'],
          ['EWAY', 'E-Way Bills'],
          ['TALLY', 'Bill to Tally Batches'],
        ] as const).map(([k, label]) => (
          <ErpButton key={k} roleVariant={tab === k ? 'primary' : 'ghost'} size="sm" onClick={() => setTab(k)}>
            {label}
          </ErpButton>
        ))}
      </div>

      <section className="erp-card p-4">
        {tab === 'EINVOICE' ? (
          <EInvoiceTab />
        ) : tab === 'TDS' ? (
          <TdsTab />
        ) : tab === 'GSTR2B' ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold erp-fg-neutral">From:</span>
              <div className="w-36"><ErpDatePicker id="g2b-from" value={gstr2bFrom} onChange={setGstr2bFrom} /></div>
              <span className="text-xs font-semibold erp-fg-neutral">To:</span>
              <div className="w-36"><ErpDatePicker id="g2b-to" value={gstr2bTo} onChange={setGstr2bTo} /></div>
              <div className="flex-1 min-w-52">
                <ErpInput
                  id="g2b-search"
                  value={gstr2bSearch}
                  placeholder="Search GSTIN, supplier, invoice number..."
                  onChange={(e) => setGstr2bSearch(e.target.value)}
                />
              </div>
              <div className="erp-w-filter-md">
                <ErpSelect id="g2b-status" aria-label="Filter by Status" value={gstr2bStatus} onChange={(e) => setGstr2bStatus(e.target.value)}>
                  <option value="ALL">All Statuses</option>
                  <option value="MATCHED">Matched</option>
                  <option value="VALUE_DIFF">Value Diff</option>
                  <option value="MISSING_IN_BOOKS">Missing in Books</option>
                  <option value="MISSING_IN_2B">Missing in 2B</option>
                </ErpSelect>
              </div>
              <ErpButton size="sm" roleVariant="secondary" icon="filter" onClick={() => void gstr2bQ.refetch()}>
                Filter
              </ErpButton>
              <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => { void gstr2bQ.refetch(); void gstr2bMetricsQ.refetch(); void gstr3bQ.refetch(); }}>
                Refresh
              </ErpButton>
            </div>
            <KpiCardRow
              items={[
                { id: 'el', label: 'Eligible ITC', value: formatInr(m2b?.eligibleItcAmount ?? 0), icon: 'approve', tone: 'success', pill: 'Eligible', pillTone: 'success', sublabel: 'Input Tax Credit' },
                { id: 'rk', label: 'ITC at Risk', value: formatInr(m2b?.itcAtRiskAmount ?? 0), icon: 'warning', tone: 'danger', pill: 'Risk', pillTone: 'danger', sublabel: 'GSTIN Unverified' },
                { id: 'df', label: 'Discrepancies', value: String(m2b?.valueDiffCount ?? 0), icon: 'reconcile', tone: 'orange', pill: 'Diff', pillTone: 'warning', sublabel: 'Roundoff / Rate Diff' },
                { id: 'mb', label: 'Pending Bills', value: String(m2b?.missingInBooksCount ?? 0), icon: 'purchase', tone: 'purple', pill: 'Pending', pillTone: 'neutral', sublabel: 'Missing in Books' },
                { id: 'nt', label: 'Net Cash Tax', value: formatInr(gstr3bQ.data?.totalNetCashPayable ?? 0), icon: 'wallet', tone: 'teal', pill: 'Tax', pillTone: 'info', sublabel: 'Challan PMT-06' },
              ]}
            />
            <div className={inspected2b ? 'grid grid-cols-1 lg:grid-cols-3 gap-3 items-start' : ''}>
              <div className={inspected2b ? 'lg:col-span-2 min-w-0' : ''}>
                <ErpDataTable
                  data={filtered2b}
                  isLoading={gstr2bQ.isLoading}
                  highlightedRowId={inspected2b?.id ?? null}
                  onRowClick={(r) => setInspected2b(r)}
                  columns={[
                    { accessorKey: 'supplierGstin', header: 'Supplier GSTIN', cell: ({ row }) => <span className="erp-mono font-bold">{row.original.supplierGstin}</span> },
                    { accessorKey: 'supplierTradeName', header: 'Supplier Name' },
                    { accessorKey: 'invoiceNumber', header: 'Invoice No.' },
                    { accessorKey: 'invoiceDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.invoiceDate) },
                    { accessorKey: 'taxableValue', header: 'Taxable (₹)', cell: ({ row }) => formatInr(row.original.taxableValue ?? 0), meta: { align: 'right' } },
                    { accessorKey: 'igstAmount', header: 'IGST (₹)', cell: ({ row }) => formatInr(row.original.igstAmount ?? 0), meta: { align: 'right' } },
                    { accessorKey: 'cgstAmount', header: 'CGST (₹)', cell: ({ row }) => formatInr(row.original.cgstAmount ?? 0), meta: { align: 'right' } },
                    { accessorKey: 'sgstAmount', header: 'SGST (₹)', cell: ({ row }) => formatInr(row.original.sgstAmount ?? 0), meta: { align: 'right' } },
                    { accessorKey: 'matchStatus', header: 'Recon Status', cell: ({ row }) => <StatusBadge status={row.original.matchStatus ?? 'PENDING'} />, meta: { align: 'center' } },
                    {
                      id: 'notice',
                      header: 'Actions',
                      meta: { align: 'center' },
                      cell: ({ row }) => (
                        <ActionMenu
                          items={[
                            { id: 'view', label: 'Inspect Record', icon: 'view', onSelect: () => setInspected2b(row.original) },
                            {
                              id: 'notice',
                              label: 'Rule 36(4) Notice',
                              icon: 'warning',
                              onSelect: () => noticeMut.mutate(Number(row.original.id)),
                            },
                          ]}
                        />
                      ),
                    },
                  ]}
                  emptyMessage="No GSTR-2B reconciliation records found."
                />
              </div>
              {inspected2b ? (
                <aside className="erp-card p-3 space-y-3" aria-label="Reconciliation Details">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-bold text-sm">Reconciliation Details</div>
                      <div className="text-xs erp-fg-neutral">Invoice &amp; ITC Verification</div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <ErpButton
                        size="sm"
                        roleVariant="secondary"
                        icon="audit"
                        onClick={() => openDeepLink({ moduleKey: 'AUDIT', reference: inspected2b.invoiceNumber ?? '', source: 'GSTR-2B Recon' })}
                      >
                        Audit Trail
                      </ErpButton>
                      <ErpButton size="sm" roleVariant="ghost" onClick={() => setInspected2b(null)}>
                        Close
                      </ErpButton>
                    </div>
                  </div>
                  <div className="border-t pt-2 space-y-1.5 text-xs">
                    <div className="font-bold erp-fg-primary">Document Reference</div>
                    <div className="flex justify-between gap-2"><span className="erp-fg-neutral">Invoice No:</span><span className="erp-mono font-bold">{inspected2b.invoiceNumber || '—'}</span></div>
                    <div className="flex justify-between gap-2"><span className="erp-fg-neutral">Date:</span><span className="font-semibold">{formatBusinessDate(inspected2b.invoiceDate)}</span></div>
                    <div className="flex justify-between gap-2"><span className="erp-fg-neutral">Supplier:</span><span className="font-semibold text-right">{inspected2b.supplierTradeName || '—'}</span></div>
                    <div className="flex justify-between gap-2"><span className="erp-fg-neutral">Supplier GSTIN:</span><span className="erp-mono font-bold">{inspected2b.supplierGstin || '—'}</span></div>
                  </div>
                  <div className="border-t pt-2 space-y-1.5 text-xs">
                    <div className="font-bold erp-fg-teal">Tax Breakdown</div>
                    <div className="flex justify-between gap-2"><span className="erp-fg-neutral">Taxable Value:</span><span className="erp-mono font-bold">{formatInr(inspected2b.taxableValue ?? 0)}</span></div>
                    <div className="flex justify-between gap-2"><span className="erp-fg-neutral">CGST:</span><span className="erp-mono font-bold">{formatInr(inspected2b.cgstAmount ?? 0)}</span></div>
                    <div className="flex justify-between gap-2"><span className="erp-fg-neutral">SGST:</span><span className="erp-mono font-bold">{formatInr(inspected2b.sgstAmount ?? 0)}</span></div>
                    <div className="flex justify-between gap-2"><span className="erp-fg-neutral">IGST:</span><span className="erp-mono font-bold">{formatInr(inspected2b.igstAmount ?? 0)}</span></div>
                    <div className="flex justify-between gap-2"><span className="erp-fg-neutral">Total ITC:</span><span className="erp-mono font-bold erp-fg-success">{formatInr((inspected2b.igstAmount ?? 0) + (inspected2b.cgstAmount ?? 0) + (inspected2b.sgstAmount ?? 0))}</span></div>
                  </div>
                  <div className="border-t pt-2 space-y-1.5 text-xs">
                    <div className="font-bold erp-fg-purple">Compliance Status</div>
                    <div className="flex justify-between items-center gap-2"><span className="erp-fg-neutral">Recon Status:</span><StatusBadge status={inspected2b.matchStatus ?? 'PENDING'} /></div>
                    <div className="flex justify-between gap-2"><span className="erp-fg-neutral">ITC Eligibility:</span><span className="font-bold">{inspected2b.itcEligibility || 'Eligible'}</span></div>
                  </div>
                  <div className="border-t pt-2 flex flex-wrap justify-end gap-2">
                    <ErpButton size="sm" roleVariant="warning" icon="warning" onClick={() => noticeMut.mutate(Number(inspected2b.id))}>
                      Notify Supplier
                    </ErpButton>
                    {inspected2b.invoiceNumber ? (
                      <ErpButton
                        size="sm"
                        roleVariant="primary"
                        icon="purchase"
                        onClick={() => openDeepLink({ moduleKey: 'PURCHASE', reference: inspected2b.invoiceNumber ?? '', source: 'GSTR-2B Recon' })}
                      >
                        Open Purchase Bill
                      </ErpButton>
                    ) : null}
                  </div>
                </aside>
              ) : null}
            </div>
          </div>
        ) : tab === 'GSTR3B' ? (() => {
          const g = gstr3bQ.data;
          const taxRows = g
            ? [
                { id: 'igst', taxHead: 'IGST', outwardTaxLiability: Number(g.outwardIgst ?? 0), eligibleItcAvailable: Number(g.itcAvailableIgst ?? 0), itcConsumed: Number(g.itcSetOffIgst ?? 0), itcReversed: Number(g.itcReversedIgst ?? 0), netCashPayable: Number(g.netPayableIgst ?? 0) },
                { id: 'cgst', taxHead: 'CGST', outwardTaxLiability: Number(g.outwardCgst ?? 0), eligibleItcAvailable: Number(g.itcAvailableCgst ?? 0), itcConsumed: Number(g.itcSetOffCgst ?? 0), itcReversed: Number(g.itcReversedCgst ?? 0), netCashPayable: Number(g.netPayableCgst ?? 0) },
                { id: 'sgst', taxHead: 'SGST', outwardTaxLiability: Number(g.outwardSgst ?? 0), eligibleItcAvailable: Number(g.itcAvailableSgst ?? 0), itcConsumed: Number(g.itcSetOffSgst ?? 0), itcReversed: Number(g.itcReversedSgst ?? 0), netCashPayable: Number(g.netPayableSgst ?? 0) },
              ]
            : [];
          return (
            <div className="space-y-3">
              <KpiCardRow
                items={[
                  { id: '3b-out', label: 'Outward Taxable', value: formatInr(g?.outwardTaxable ?? 0), icon: 'sales', tone: 'primary' },
                  { id: '3b-rcm', label: 'RCM Tax', value: formatInr(g?.rcmTax ?? 0), icon: 'tax', tone: 'warning' },
                  { id: '3b-net', label: 'Net Cash Payable', value: formatInr(g?.totalNetCashPayable ?? 0), icon: 'wallet', tone: 'danger' },
                ]}
              />
              <ErpDataTable
                data={taxRows}
                isLoading={gstr3bQ.isLoading}
                columns={[
                  { accessorKey: 'taxHead', header: 'Tax Head', cell: ({ row }) => <span className="font-bold">{row.original.taxHead}</span> },
                  { accessorKey: 'outwardTaxLiability', header: 'Outward Tax Liability (₹)', cell: ({ row }) => formatInr(row.original.outwardTaxLiability), meta: { align: 'right' } },
                  { accessorKey: 'eligibleItcAvailable', header: 'Eligible ITC Available (₹)', cell: ({ row }) => formatInr(row.original.eligibleItcAvailable), meta: { align: 'right' } },
                  { accessorKey: 'itcReversed', header: 'ITC Reversed (₹)', cell: ({ row }) => formatInr(row.original.itcReversed), meta: { align: 'right' } },
                  { accessorKey: 'itcConsumed', header: 'ITC Set-Off (₹)', cell: ({ row }) => formatInr(row.original.itcConsumed), meta: { align: 'right' } },
                  { accessorKey: 'netCashPayable', header: 'Net Cash Payable (₹)', cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(row.original.netCashPayable)}</span>, meta: { align: 'right' } },
                ]}
                emptyMessage="No GSTR-3B summary for this period."
              />
            </div>
          );
        })() : tab === 'EWAY' ? (
          <div className="space-y-3">
            <KpiCardRow
              items={[
                { id: 'ew-t', label: 'Total E-Way Bills', value: String((ewayQ.data ?? []).length), icon: 'challan', tone: 'primary', pill: 'All Permits', pillTone: 'neutral', sublabel: 'Issued transit permits' },
                { id: 'ew-a', label: 'Active In-Transit', value: String((ewayQ.data ?? []).filter((r) => String(r.status ?? '').toUpperCase().includes('ACTIVE')).length), icon: 'approve', tone: 'success', pill: 'Live', pillTone: 'success', sublabel: 'Consignments in transit' },
                { id: 'ew-p', label: 'Pending Generation', value: String((ewayEligibleQ.data ?? []).length), icon: 'clock', tone: 'warning', pill: 'Action Req.', pillTone: 'warning', sublabel: 'Sales > ₹50,000 threshold' },
                { id: 'ew-v', label: 'Consignment Value', value: formatInr((ewayQ.data ?? []).reduce((s, r) => s + Number(r.totalValue ?? 0), 0)), icon: 'amount', tone: 'purple', pill: 'Transit', pillTone: 'info', sublabel: 'Goods under dispatch' },
              ]}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                <ErpButton size="sm" roleVariant={ewayView === 'EXISTING' ? 'primary' : 'ghost'} onClick={() => setEwayView('EXISTING')}>
                  Active E-Way Bills
                </ErpButton>
                <ErpButton size="sm" roleVariant={ewayView === 'ELIGIBLE' ? 'primary' : 'ghost'} onClick={() => setEwayView('ELIGIBLE')}>
                  Pending Eligible Invoices (&gt; ₹50,000)
                </ErpButton>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {canEwayEdit ? (
                  <ErpButton size="sm" roleVariant="secondary" icon="import" onClick={() => { setImportEwbSummary(null); setImportEwbFile(null); setImportEwbOpen(true); }}>
                    Import NIC EWB Response
                  </ErpButton>
                ) : null}
                <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => { void ewayQ.refetch(); void ewayEligibleQ.refetch(); }}>
                  Refresh
                </ErpButton>
              </div>
            </div>

            {ewayView === 'EXISTING' ? (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex-1 min-w-56">
                    <ErpInput
                      id="ewb-search"
                      value={ewaySearch}
                      placeholder="Search E-Way bill no, invoice, vehicle no, consignee..."
                      onChange={(e) => setEwaySearch(e.target.value)}
                    />
                  </div>
                  <div className="erp-w-filter-md">
                    <ErpSelect id="ewb-status-filter" aria-label="Filter by Status" value={ewayStatusFilter} onChange={(e) => setEwayStatusFilter(e.target.value)}>
                      <option value="ALL">All Statuses</option>
                      <option value="ACTIVE">Active</option>
                      <option value="PENDING">Pending</option>
                      <option value="CANCELLED">Cancelled</option>
                      <option value="EXPIRED">Expired</option>
                    </ErpSelect>
                  </div>
                </div>
                <ErpDataTable
                  data={filteredEway.map((r, i) => ({ ...(r as Record<string, unknown>), id: String(r.id ?? r.ewayBillNo ?? i) }))}
                  isLoading={ewayQ.isLoading}
                  columns={[
                    { accessorKey: 'ewayBillNo', header: 'E-Way Bill No.', cell: ({ row }) => { const o = row.original as Record<string, unknown>; return <span className="erp-mono font-bold erp-fg-primary">{String(o.ewayBillNo ?? o.docNo ?? '—')}</span>; } },
                    { accessorKey: 'ewayBillDate', header: 'Date', cell: ({ row }) => { const o = row.original as Record<string, unknown>; return formatBusinessDate(String(o.ewayBillDate ?? '')); } },
                    { accessorKey: 'docNo', header: 'Invoice No.', cell: ({ row }) => { const o = row.original as Record<string, unknown>; return <span className="erp-mono">{String(o.docNo ?? o.invoiceNo ?? '—')}</span>; } },
                    { accessorKey: 'toPartyName', header: 'Consignee / Party', cell: ({ row }) => { const o = row.original as Record<string, unknown>; return String(o.toPartyName ?? o.partyName ?? o.customerName ?? '—'); } },
                    { accessorKey: 'vehicleNo', header: 'Vehicle No.', cell: ({ row }) => { const o = row.original as Record<string, unknown>; return <span className="erp-mono">{String(o.vehicleNo ?? '—')}</span>; } },
                    { accessorKey: 'actualDistKm', header: 'Distance (km)', meta: { align: 'right' }, cell: ({ row }) => { const o = row.original as Record<string, unknown>; return String(o.actualDistKm ?? '—'); } },
                    { accessorKey: 'totalValue', header: 'Value (₹)', meta: { align: 'right' }, cell: ({ row }) => { const o = row.original as Record<string, unknown>; return <span className="erp-mono">{formatInr(Number(o.totalValue ?? 0))}</span>; } },
                    { accessorKey: 'status', header: 'Status', cell: ({ row }) => { const o = row.original as Record<string, unknown>; return <StatusBadge status={String(o.status ?? 'ACTIVE')} />; }, meta: { align: 'center' } },
                    {
                      id: 'actions',
                      header: 'Actions',
                      meta: { align: 'center' },
                      cell: ({ row }) => {
                        const o = row.original as Record<string, unknown>;
                        return (
                          <ActionMenu
                            items={[
                              ...(canEwayExport
                                ? [{ id: 'json', label: 'Export NIC JSON', icon: 'export' as const, onSelect: () => exportEwbJsonMut.mutate(o) }]
                                : []),
                              ...(canEwayEdit
                                ? [{
                                    id: 'veh',
                                    label: 'Update Vehicle (Part-B)',
                                    icon: 'challan' as const,
                                    onSelect: () => {
                                      setVehTarget(o);
                                      setEwbVehicleNo(String(o.vehicleNo ?? ''));
                                      setEwbTransId('');
                                      setEwbTransName('');
                                      setEwbDistKm(String(o.actualDistKm ?? '100'));
                                    },
                                  }]
                                : []),
                            ]}
                          />
                        );
                      },
                    },
                  ]}
                  emptyMessage="No E-Way Bills Found."
                />
                <div className="erp-card px-3 py-2 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <span className="erp-fg-neutral">Total Records: <span className="font-bold">{(ewayQ.data ?? []).length}</span></span>
                  <div className="flex flex-wrap items-center gap-4">
                    <span className="erp-fg-neutral">Filtered Bills: <span className="font-bold erp-mono">{filteredEway.length}</span></span>
                    <span className="erp-fg-neutral">Total Consignment Value: <span className="font-bold erp-mono erp-fg-primary">{formatInr(filteredEwayTotalValue)}</span></span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex-1 min-w-56">
                    <ErpInput
                      id="ewb-sales-search"
                      value={ewaySalesSearch}
                      placeholder="Search eligible invoices, customer name, GSTIN..."
                      onChange={(e) => setEwaySalesSearch(e.target.value)}
                    />
                  </div>
                </div>
                <ErpDataTable
                  data={filteredEligibleSales.map((s) => ({ ...s, id: s.saleId }))}
                  isLoading={ewayEligibleQ.isLoading}
                  columns={[
                    { accessorKey: 'invoiceNumber', header: 'Invoice No.', cell: ({ row }) => <span className="erp-mono font-bold erp-fg-primary">{row.original.invoiceNumber}</span> },
                    { accessorKey: 'invoiceDate', header: 'Invoice Date', cell: ({ row }) => formatBusinessDate(row.original.invoiceDate) },
                    { accessorKey: 'customerName', header: 'Customer Name' },
                    { accessorKey: 'customerGstin', header: 'Customer GSTIN', cell: ({ row }) => <span className="erp-mono">{row.original.customerGstin || '—'}</span> },
                    { accessorKey: 'destinationCity', header: 'Destination City' },
                    { accessorKey: 'totalAmount', header: 'Invoice Total (₹)', meta: { align: 'right' }, cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(row.original.totalAmount)}</span> },
                    {
                      id: 'gen',
                      header: 'Action',
                      meta: { align: 'center' },
                      cell: ({ row }) => (
                        <ErpButton
                          size="sm"
                          roleVariant="primary"
                          icon="challan"
                          disabled={!canEwayEdit}
                          onClick={() => {
                            setGenEwbSale(row.original);
                            setEwbTransId('');
                            setEwbTransName('');
                            setEwbVehicleNo('');
                            setEwbDistKm('100');
                            setEwbNo('');
                            setEwbDate(todayBusinessIso());
                          }}
                        >
                          Generate E-Way Bill
                        </ErpButton>
                      ),
                    },
                  ]}
                  emptyMessage="No Pending Eligible Sales."
                />
                <div className="erp-card px-3 py-2 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <span className="erp-fg-neutral">Eligible Invoices: <span className="font-bold">{(ewayEligibleQ.data ?? []).length}</span></span>
                  <div className="flex flex-wrap items-center gap-4">
                    <span className="erp-fg-neutral">Filtered Invoices: <span className="font-bold erp-mono">{filteredEligibleSales.length}</span></span>
                    <span className="erp-fg-neutral">Total Eligible Value: <span className="font-bold erp-mono erp-fg-primary">{formatInr(filteredEligibleTotal)}</span></span>
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : tab === 'TALLY' ? (
          <div className="space-y-3">
            <div className="erp-card p-3 flex flex-wrap items-end gap-3">
              <div className="min-w-52 flex-1">
                <FormField label="Client Profile" icon="supplier" htmlFor="tally-profile">
                  <ErpSelect
                    id="tally-profile"
                    value={tallyProfileId}
                    onChange={(e) => {
                      setTallyProfileId(e.target.value);
                      setTallyTemplateId('');
                    }}
                  >
                    <option value="">All Clients</option>
                    {(tallyProfilesQ.data ?? []).map((p) => (
                      <option key={p.id} value={String(p.id)}>
                        {p.clientName}{p.gstin ? ` (${p.gstin})` : ''}
                      </option>
                    ))}
                  </ErpSelect>
                </FormField>
              </div>
              <div className="min-w-44">
                <FormField label="Template" icon="folder" htmlFor="tally-template">
                  <ErpSelect id="tally-template" value={tallyTemplateId} onChange={(e) => setTallyTemplateId(e.target.value)}>
                    <option value="">Default Template</option>
                    {(tallyTemplatesQ.data ?? []).map((t) => (
                      <option key={t.id} value={String(t.id)}>
                        {t.templateName}{t.versionCode ? ` (${t.versionCode})` : ''}
                      </option>
                    ))}
                  </ErpSelect>
                </FormField>
              </div>
              <div className="min-w-56 flex-1">
                <FormField label="Active Batch" icon="transfer" htmlFor="tally-batch">
                  <ErpSelect
                    id="tally-batch"
                    value={tallyBatchId}
                    onChange={(e) => {
                      setTallyBatchId(e.target.value);
                      setSelectedBillId(null);
                    }}
                  >
                    <option value="">Select Batch...</option>
                    {(tallyQ.data ?? []).map((b) => {
                      const o = b as Record<string, unknown>;
                      const ref = String(o.batchReference ?? o.batchName ?? `Batch #${o.id}`);
                      const cli = o.clientName ? ` — ${String(o.clientName)}` : '';
                      return (
                        <option key={String(o.id)} value={String(o.id)}>
                          {ref}{cli}
                        </option>
                      );
                    })}
                  </ErpSelect>
                </FormField>
              </div>
              <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => { void tallyQ.refetch(); void tallyProfilesQ.refetch(); if (selectedBatchId > 0) { void batchBillsQ.refetch(); void batchMetricsQ.refetch(); } }}>
                Refresh
              </ErpButton>
            </div>

            {batchMetricsQ.data ? (
              <KpiCardRow
                items={[
                  { id: 'tb-tot', label: 'Total Bills', value: String(batchMetricsQ.data.totalBills), icon: 'purchase', tone: 'primary', pill: 'Batch' },
                  { id: 'tb-hi', label: 'High Accuracy', value: String(batchMetricsQ.data.highAccuracyCount), icon: 'approve', tone: 'success', pill: 'Verified' },
                  { id: 'tb-rv', label: 'Needs Review', value: String(batchMetricsQ.data.needsReviewCount), icon: 'warning', tone: 'warning', pill: 'Review' },
                  { id: 'tb-ex', label: 'Exported', value: String(batchMetricsQ.data.exportedCount), icon: 'transfer', tone: 'purple', pill: 'Sent' },
                  { id: 'tb-gt', label: 'Grand Total', value: formatInr(batchMetricsQ.data.totalGrandTotal), icon: 'amount', tone: 'info', pill: 'Value' },
                ]}
              />
            ) : null}

            <div className="erp-card p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold text-sm">Extracted Bills &amp; Vouchers</div>
                <div className="flex flex-wrap items-center gap-2">
                  {selectedBatch ? (
                    <span className="text-xs erp-fg-neutral erp-mono">
                      {String(selectedBatch.batchReference ?? `Batch #${selectedBatchId}`)}
                      {selectedBatch.createdAt ? ` • ${formatBusinessDateTime(new Date(String(selectedBatch.createdAt)))}` : ''}
                    </span>
                  ) : null}
                  <ErpButton
                    size="sm"
                    roleVariant="delete"
                    icon="delete"
                    disabled={!canTallyEdit || !selectedBill || deleteBillMut.isPending}
                    onClick={() => { if (selectedBill) void handleDeleteBill(selectedBill); }}
                  >
                    Delete
                  </ErpButton>
                </div>
              </div>
              <ErpDataTable
                data={batchBillsQ.data ?? []}
                isLoading={tallyQ.isLoading || batchBillsQ.isLoading}
                highlightedRowId={selectedBill?.id ?? null}
                onRowClick={(row) => setSelectedBillId(row.id)}
                columns={[
                  { accessorKey: 'status', header: 'Status', meta: { align: 'center' }, cell: ({ row }) => <StatusBadge status={row.original.status} /> },
                  { accessorKey: 'accuracyPercentage', header: 'Accuracy', meta: { align: 'right' }, cell: ({ row }) => `${row.original.accuracyPercentage ?? 0}%` },
                  { accessorKey: 'invoiceNumber', header: 'Invoice No', cell: ({ row }) => <span className="erp-mono font-bold erp-fg-primary">{row.original.invoiceNumber}</span> },
                  { accessorKey: 'invoiceDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.invoiceDate) },
                  { accessorKey: 'vendorNamePrinted', header: 'Printed Vendor' },
                  { accessorKey: 'vendorGstin', header: 'GSTIN', cell: ({ row }) => <span className="erp-mono">{row.original.vendorGstin || '—'}</span> },
                  { accessorKey: 'tallyPartyLedger', header: 'Tally Party Ledger' },
                  { accessorKey: 'taxableAmount', header: 'Taxable (₹)', meta: { align: 'right' }, cell: ({ row }) => formatInr(row.original.taxableAmount) },
                  {
                    id: 'totalGst',
                    header: 'GST (₹)',
                    meta: { align: 'right' },
                    cell: ({ row }) => formatInr(Number(row.original.cgstAmount ?? 0) + Number(row.original.sgstAmount ?? 0) + Number(row.original.igstAmount ?? 0)),
                  },
                  { accessorKey: 'igstAmount', header: 'IGST (₹)', meta: { align: 'right' }, cell: ({ row }) => formatInr(row.original.igstAmount ?? 0) },
                  { accessorKey: 'grandTotal', header: 'Grand Total (₹)', meta: { align: 'right' }, cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(row.original.grandTotal)}</span> },
                  {
                    id: 'actions',
                    header: 'Actions',
                    meta: { align: 'center' },
                    cell: ({ row }) => (
                      <ActionMenu
                        items={[
                          { id: 'items', label: 'View Line Items', icon: 'view', onSelect: () => setSelectedBillId(row.original.id) },
                          ...(canTallyEdit
                            ? [{ id: 'del', label: 'Delete Bill', icon: 'delete' as const, onSelect: () => void handleDeleteBill(row.original) }]
                            : []),
                        ]}
                      />
                    ),
                  },
                ]}
                emptyMessage="No bills in active batch."
              />
            </div>

            <div className="erp-card p-3 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <div className="font-bold text-sm">Line Items (Inventory Mode)</div>
                {selectedBill ? (
                  <span className="text-xs erp-fg-neutral erp-mono">
                    {selectedBill.invoiceNumber} — {selectedBill.vendorNamePrinted}
                  </span>
                ) : null}
              </div>
              <ErpDataTable
                data={(selectedBill?.lineItems ?? []).map((li, i) => ({ ...li, id: li.id ?? i }))}
                isLoading={batchBillsQ.isLoading}
                columns={[
                  { accessorKey: 'lineNumber', header: '#', meta: { align: 'center' } },
                  { accessorKey: 'extractedItemName', header: 'Extracted Item' },
                  { accessorKey: 'mappedTallyStockItem', header: 'Mapped Tally Item' },
                  { accessorKey: 'hsnSac', header: 'HSN/SAC', cell: ({ row }) => <span className="erp-mono">{row.original.hsnSac || '—'}</span> },
                  { accessorKey: 'quantity', header: 'Qty', meta: { align: 'right' } },
                  { accessorKey: 'uom', header: 'Unit' },
                  { accessorKey: 'rate', header: 'Rate (₹)', meta: { align: 'right' }, cell: ({ row }) => formatInr(row.original.rate ?? 0) },
                  { accessorKey: 'taxableAmount', header: 'Taxable (₹)', meta: { align: 'right' }, cell: ({ row }) => formatInr(row.original.taxableAmount ?? 0) },
                  { accessorKey: 'lineAccuracyPercentage', header: 'Accuracy', meta: { align: 'right' }, cell: ({ row }) => `${row.original.lineAccuracyPercentage ?? 0}%` },
                ]}
                emptyMessage="Select a bill above to view extracted line items."
              />
            </div>

            <div className="erp-card p-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold erp-fg-neutral">TallyPrime URL:</span>
                <div className="w-52">
                  <ErpInput id="tally-url" value={tallyUrl} onChange={(e) => setTallyUrl(e.target.value)} />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {canTallyExport ? (
                  <>
                    <ErpButton size="sm" roleVariant="secondary" icon="export" disabled={!selectedBatchId || tallyExportMut.isPending} onClick={() => tallyExportMut.mutate('JSON')}>
                      Export Tally JSON
                    </ErpButton>
                    <ErpButton size="sm" roleVariant="secondary" icon="export" disabled={!selectedBatchId || tallyExportMut.isPending} onClick={() => tallyExportMut.mutate('GST_PORTAL')}>
                      Export GST Portal JSON
                    </ErpButton>
                    <ErpButton size="sm" roleVariant="secondary" icon="excel" disabled={!selectedBatchId || tallyExportMut.isPending} onClick={() => tallyExportMut.mutate('EXCEL')}>
                      Export Tally Excel
                    </ErpButton>
                    <ErpButton size="sm" roleVariant="export" icon="export" disabled={!selectedBatchId || tallyExportMut.isPending} onClick={() => tallyExportMut.mutate('XML')}>
                      Export Tally XML
                    </ErpButton>
                  </>
                ) : null}
                {canTallyEdit ? (
                  <ErpButton size="sm" roleVariant="save" icon="approve" disabled={!selectedBatchId || markExportedMut.isPending} onClick={() => markExportedMut.mutate()}>
                    Mark Exported
                  </ErpButton>
                ) : null}
              </div>
            </div>
          </div>
        ) : (() => {
          const payload = (gstr1Q.data ?? {}) as Record<string, unknown>;
          const listFor = (keys: string[]): Record<string, unknown>[] => {
            for (const k of keys) {
              if (Array.isArray(payload[k])) return payload[k] as Record<string, unknown>[];
            }
            return [];
          };
          const flattenNested = (parties: Record<string, unknown>[], childKey: string): Record<string, unknown>[] => {
            const out: Record<string, unknown>[] = [];
            for (const party of parties) {
              const children = Array.isArray(party[childKey]) ? (party[childKey] as Record<string, unknown>[]) : [];
              if (children.length === 0) out.push({ ctin: party.ctin, partyName: party.partyName });
              else for (const c of children) out.push({ ctin: party.ctin, partyName: party.partyName, ...c });
            }
            return out;
          };
          const rawRows =
            gstr1Sub === 'B2B' ? flattenNested(listFor(['b2b', 'b2bInvoices']), 'inv')
              : gstr1Sub === 'B2CS' ? listFor(['b2cs', 'b2cSmall'])
              : gstr1Sub === 'CDNR' ? flattenNested(listFor(['cdnr', 'creditDebitNotes']), 'nt')
              : gstr1Sub === 'HSN' ? listFor(['hsn', 'hsnSummary'])
              : listFor(['documents', 'doc_issue', 'documentsIssued', 'docs']);
          const q1 = gstr1Search.trim().toLowerCase();
          const rows = q1 ? rawRows.filter((r) => JSON.stringify(r).toLowerCase().includes(q1)) : rawRows;
          const cols = rawRows.length > 0
            ? Object.keys(rawRows[0] ?? {}).filter((k) => k !== 'itms').slice(0, 10).map((k) => ({ accessorKey: k, header: k.replace(/_/g, ' ') }))
            : [{ accessorKey: 'info', header: 'Details' }];
          return (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex-1 min-w-56">
                  <ErpInput
                    id="gstr1-search"
                    value={gstr1Search}
                    placeholder="Search customer GSTIN, party name, invoice number, HSN..."
                    onChange={(e) => setGstr1Search(e.target.value)}
                  />
                </div>
                <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void gstr1Q.refetch()}>
                  Refresh
                </ErpButton>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {([
                  ['B2B', 'Table 4: B2B Invoices'],
                  ['B2CS', 'Table 7: B2C Small'],
                  ['CDNR', 'Table 9B: CDNR (Credit/Debit Notes)'],
                  ['HSN', 'Table 12: HSN Summary'],
                  ['DOCS', 'Table 13: Documents Issued'],
                ] as const).map(([k, lbl]) => (
                  <ErpButton key={k} size="sm" roleVariant={gstr1Sub === k ? 'primary' : 'ghost'} onClick={() => setGstr1Sub(k)}>{lbl}</ErpButton>
                ))}
              </div>
              <ErpDataTable
                data={rows.map((r, i) => ({ ...r, id: i }))}
                isLoading={gstr1Q.isLoading}
                columns={cols}
                emptyMessage={`No GSTR-1 ${gstr1Sub} records for period ${period}.`}
              />
            </div>
          );
        })()}
      </section>

      <ModalFrame
        open={import2bOpen}
        title={`Import GSTR-2B — ${period}`}
        subtitle="Upload GST portal GSTR-2B JSON or Excel statement"
        icon="import"
        size="sm"
        onClose={() => setImport2bOpen(false)}
        footer={
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="secondary" onClick={() => setImport2bOpen(false)}>Cancel</ErpButton>
            <ErpButton roleVariant="save" icon="import" disabled={!import2bFile || import2bMut.isPending} onClick={() => import2bMut.mutate()}>
              Import &amp; Reconcile
            </ErpButton>
          </div>
        }
      >
        <FormField label="GSTR-2B File (.json / .xlsx)" icon="import" htmlFor="g2b-file">
          <ErpInput
            id="g2b-file"
            type="file"
            accept=".json,.xlsx,.xls"
            onChange={(e: ChangeEvent<HTMLInputElement>) => setImport2bFile(e.target.files?.[0] ?? null)}
          />
        </FormField>
      </ModalFrame>

      <ModalFrame
        open={Boolean(noticeData)}
        title={`Rule 36(4) Supplier Notice — ${noticeData?.invoiceNo ?? ''}`}
        subtitle={noticeData?.supplierName}
        icon="warning"
        size="md"
        onClose={() => setNoticeData(null)}
        footer={
          noticeData ? (
            <div className="flex flex-wrap justify-end gap-2">
              <ErpButton
                roleVariant="secondary"
                icon="duplicate"
                onClick={() => {
                  void navigator.clipboard?.writeText(noticeData.messageText ?? '');
                  pushToast({ tone: 'success', title: 'Notice Text Copied' });
                }}
              >
                Copy Notice
              </ErpButton>
              {noticeData.whatsappUrl ? (
                <ErpButton roleVariant="primary" icon="whatsapp" onClick={() => window.open(noticeData.whatsappUrl, '_blank', 'noopener,noreferrer')}>
                  Open WhatsApp
                </ErpButton>
              ) : null}
              <ErpButton roleVariant="secondary" onClick={() => setNoticeData(null)}>Close</ErpButton>
            </div>
          ) : undefined
        }
      >
        {noticeData ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2">
              <div className="erp-card p-2"><div className="erp-fg-neutral">GSTIN</div><div className="erp-mono font-bold">{noticeData.supplierGstin}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Return Period</div><div className="erp-mono font-bold">{noticeData.returnPeriod}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Taxable Amount</div><div className="erp-mono font-bold">{formatInr(noticeData.taxableAmount)}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Tax at Risk</div><div className="erp-mono font-bold erp-fg-danger">{formatInr(noticeData.taxAmount)}</div></div>
            </div>
            <div className="erp-card p-3 whitespace-pre-wrap">{noticeData.messageText}</div>
          </div>
        ) : null}
      </ModalFrame>

      <ModalFrame
        open={Boolean(genEwbSale)}
        title={`Generate E-Way Bill — ${genEwbSale?.invoiceNumber ?? ''}`}
        subtitle={genEwbSale?.customerName}
        icon="challan"
        size="md"
        onClose={() => setGenEwbSale(null)}
        footer={
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="secondary" onClick={() => setGenEwbSale(null)}>Cancel</ErpButton>
            <ErpButton roleVariant="save" icon="save" disabled={genEwbMut.isPending} onClick={() => genEwbMut.mutate()}>
              Generate E-Way Bill
            </ErpButton>
          </div>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <FormField label="Transporter Name" icon="supplier" htmlFor="ewb-tname">
            <ErpInput id="ewb-tname" value={ewbTransName} onChange={(e) => setEwbTransName(e.target.value)} />
          </FormField>
          <FormField label="Transporter GSTIN / ID" icon="key" htmlFor="ewb-tid">
            <ErpInput id="ewb-tid" value={ewbTransId} onChange={(e) => setEwbTransId(e.target.value.toUpperCase())} />
          </FormField>
          <FormField label="Vehicle Number" icon="challan" htmlFor="ewb-veh">
            <ErpInput id="ewb-veh" value={ewbVehicleNo} placeholder="GJ01AB1234" onChange={(e) => setEwbVehicleNo(e.target.value.toUpperCase())} />
          </FormField>
          <FormField label="Distance (km)" icon="reconcile" htmlFor="ewb-dist">
            <ErpInput id="ewb-dist" type="number" value={ewbDistKm} onChange={(e) => setEwbDistKm(e.target.value)} />
          </FormField>
          <FormField label="E-Way Bill No. (If Portal Generated)" icon="audit" htmlFor="ewb-no">
            <ErpInput id="ewb-no" value={ewbNo} onChange={(e) => setEwbNo(e.target.value)} />
          </FormField>
          <FormField label="E-Way Bill Date" icon="clock" htmlFor="ewb-dt">
            <ErpInput id="ewb-dt" type="date" value={ewbDate} onChange={(e) => setEwbDate(e.target.value)} />
          </FormField>
        </div>
      </ModalFrame>

      <ModalFrame
        open={Boolean(vehTarget)}
        title={`Update Vehicle (Part-B) — ${String(vehTarget?.ewayBillNo ?? vehTarget?.docNo ?? '')}`}
        icon="challan"
        size="sm"
        onClose={() => setVehTarget(null)}
        footer={
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="secondary" onClick={() => setVehTarget(null)}>Cancel</ErpButton>
            <ErpButton roleVariant="save" icon="save" disabled={!ewbVehicleNo.trim() || updateVehMut.isPending} onClick={() => updateVehMut.mutate()}>
              Save Vehicle Update
            </ErpButton>
          </div>
        }
      >
        <div className="space-y-3">
          <FormField label="New Vehicle Number" icon="challan" htmlFor="veh-no">
            <ErpInput id="veh-no" value={ewbVehicleNo} placeholder="GJ01AB1234" onChange={(e) => setEwbVehicleNo(e.target.value.toUpperCase())} />
          </FormField>
          <FormField label="Distance (km)" icon="reconcile" htmlFor="veh-dist">
            <ErpInput id="veh-dist" type="number" value={ewbDistKm} onChange={(e) => setEwbDistKm(e.target.value)} />
          </FormField>
          <FormField label="Transporter Name" icon="supplier" htmlFor="veh-tname">
            <ErpInput id="veh-tname" value={ewbTransName} onChange={(e) => setEwbTransName(e.target.value)} />
          </FormField>
        </div>
      </ModalFrame>

      <ModalFrame
        open={importEwbOpen}
        title="Import E-Way Portal Response"
        subtitle="Upload NIC E-Way response JSON or Excel file"
        icon="import"
        size="md"
        onClose={() => setImportEwbOpen(false)}
        footer={
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="secondary" onClick={() => setImportEwbOpen(false)}>Close</ErpButton>
            <ErpButton roleVariant="save" icon="import" disabled={!importEwbFile || importEwbMut.isPending} onClick={() => importEwbMut.mutate()}>
              Import File
            </ErpButton>
          </div>
        }
      >
        <div className="space-y-3">
          <FormField label="Response File (.json / .xlsx)" icon="import" htmlFor="ewb-file">
            <ErpInput
              id="ewb-file"
              type="file"
              accept=".json,.xlsx,.xls"
              onChange={(e: ChangeEvent<HTMLInputElement>) => setImportEwbFile(e.target.files?.[0] ?? null)}
            />
          </FormField>
          {importEwbSummary ? (
            <div className="erp-card p-3 text-xs space-y-1">
              <div className="font-bold">
                Total: {importEwbSummary.totalRows} • Updated: {importEwbSummary.updatedCount} • Skipped: {importEwbSummary.skippedCount} • Failed: {importEwbSummary.failedCount}
              </div>
              {(importEwbSummary.messages ?? []).slice(0, 10).map((m, idx) => (
                <div key={idx} className="erp-fg-neutral">{m}</div>
              ))}
            </div>
          ) : null}
        </div>
      </ModalFrame>

      <ModalFrame
        open={xmlModalOpen}
        title="Export ERP Vouchers to Tally XML"
        subtitle="Generate Tally Prime compatible XML vouchers and optional ledgers"
        icon="export"
        size="sm"
        onClose={() => setXmlModalOpen(false)}
        footer={
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="secondary" onClick={() => setXmlModalOpen(false)}>Cancel</ErpButton>
            <ErpButton roleVariant="export" icon="export" disabled={erpXmlMut.isPending} onClick={() => erpXmlMut.mutate()}>
              Generate XML
            </ErpButton>
          </div>
        }
      >
        <div className="space-y-3">
          <FormField label="From Date" icon="clock" htmlFor="xml-from">
            <ErpInput id="xml-from" type="date" value={xmlFrom} onChange={(e) => setXmlFrom(e.target.value)} />
          </FormField>
          <FormField label="To Date" icon="clock" htmlFor="xml-to">
            <ErpInput id="xml-to" type="date" value={xmlTo} onChange={(e) => setXmlTo(e.target.value)} />
          </FormField>
          <FormField label="Voucher Type Filter" icon="filter" htmlFor="xml-type">
            <ErpSelect id="xml-type" value={xmlVoucherType} onChange={(e) => setXmlVoucherType(e.target.value)}>
              <option value="ALL">All Vouchers</option>
              <option value="SALES">Sales</option>
              <option value="PURCHASE">Purchase</option>
              <option value="RECEIPT">Receipt</option>
              <option value="PAYMENT">Payment</option>
              <option value="JOURNAL">Journal</option>
            </ErpSelect>
          </FormField>
          <FormField label="Tally Company Name (Optional)" icon="company" htmlFor="xml-comp">
            <ErpInput id="xml-comp" value={xmlCompany} onChange={(e) => setXmlCompany(e.target.value)} />
          </FormField>
          <ErpToggleSwitch checked={xmlIncludeMasters} onChange={setXmlIncludeMasters} label="Include Ledger & Item Masters" tone="primary" />
        </div>
      </ModalFrame>

      {postingDoc ? <PostingFlowModal open docType={postingDoc.type} docNo={postingDoc.no} onClose={() => setPostingDoc(null)} /> : null}
    </div>
  );
}
