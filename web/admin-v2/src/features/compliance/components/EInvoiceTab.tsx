import { useMemo, useState, type ChangeEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ActionMenu } from '../../../components/erp/ActionMenu';
import {
  ErpButton,
  ErpInput,
  ErpSelect,
  ErpTextarea,
  ErpToggleSwitch,
  FormField,
  StatusBadge,
} from '../../../components/erp/ErpControls';
import { ErpDataTable } from '../../../components/erp/ErpDataTable';
import { ExportMenu } from '../../../components/erp/ExportMenu';
import { KpiCardRow } from '../../../components/erp/KpiCardRow';
import { useToast } from '../../../components/erp/ToastProvider';
import { useAppDialog } from '../../../components/erp/dialogs/AppDialogProvider';
import { ModalFrame } from '../../../components/erp/dialogs/ErpModals';
import { useAuth } from '../../../core/auth/permissions';
import { apiRequest } from '../../../core/api/httpClient';
import { formatBusinessDate, formatInr, todayBusinessIso } from '../../../core/clock/businessClock';
import { triggerCsvDownload, triggerXlsxDownload } from '../../../core/export/exportCsv';
import { openPrintableRegisterPdf, recordDownloadTransfer } from '../../../core/export/exportRegister';

export interface EInvoiceRowDto {
  saleId: number;
  invoiceNo: string;
  invoiceDate: string;
  customerName: string;
  buyerGstin: string;
  taxableValue: number;
  taxAmount: number;
  invoiceTotal: number;
  supplyType: string;
  einvoiceStatus: string;
  irn?: string | null;
  irnAckNo?: string | null;
  irnAckDate?: string | null;
  ewayBillNo?: string | null;
  hasSignedQr: boolean;
}

interface EinvoiceAutomationConfigDto {
  pdfQrEnabled: boolean;
  liveApiEnabled: boolean;
  autoGenerateOnPost: boolean;
  gspProvider: string;
  environment: string;
  customBaseUrl: string;
  gspClientId: string;
  hasGspClientSecret: boolean;
  irpUsername: string;
  hasIrpPassword: boolean;
  ewayAutomationEnabled: boolean;
  gstr2bEnhancedImport: boolean;
  monthlyPackEnabled: boolean;
  monthlyPackDayOfMonth: number;
  monthlyPackEmails: string;
}

interface BulkNicImportResponse {
  totalRows: number;
  registeredCount: number;
  skippedCount: number;
  failedCount: number;
  items?: { invoiceNo: string; irn: string; ackNo: string; status: string; message: string }[];
}

interface GspConnectionTestResult {
  success: boolean;
  provider: string;
  environment: string;
  message: string;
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

function downloadJsonText(filename: string, jsonText: string): void {
  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function EInvoiceTab() {
  const { pushToast } = useToast();
  const { confirm } = useAppDialog();
  const qc = useQueryClient();
  const { isAdmin, hasPermission } = useAuth();
  const canEdit = isAdmin || hasPermission('GST_COMPLIANCE.RECONCILE') || hasPermission('GST_COMPLIANCE.CREATE');
  const canExport = isAdmin || hasPermission('GST_COMPLIANCE.EXPORT');

  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  const [registerTarget, setRegisterTarget] = useState<EInvoiceRowDto | null>(null);
  const [irnVal, setIrnVal] = useState('');
  const [ackNo, setAckNo] = useState('');
  const [ackDate, setAckDate] = useState(todayBusinessIso());
  const [signedQr, setSignedQr] = useState('');
  const [signedJwt, setSignedJwt] = useState('');

  const [cancelTarget, setCancelTarget] = useState<EInvoiceRowDto | null>(null);
  const [cancelReason, setCancelReason] = useState('Data Entry Mistake');
  const [cancelLive, setCancelLive] = useState(false);

  const [importOpen, setImportOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importSummary, setImportSummary] = useState<BulkNicImportResponse | null>(null);

  const [configOpen, setConfigOpen] = useState(false);
  const [cfgDraft, setCfgDraft] = useState<EinvoiceAutomationConfigDto & { gspClientSecret: string; irpPassword: string }>({
    pdfQrEnabled: true,
    liveApiEnabled: false,
    autoGenerateOnPost: false,
    gspProvider: 'MASTERGST',
    environment: 'SANDBOX',
    customBaseUrl: '',
    gspClientId: '',
    hasGspClientSecret: false,
    gspClientSecret: '',
    irpUsername: '',
    hasIrpPassword: false,
    irpPassword: '',
    ewayAutomationEnabled: false,
    gstr2bEnhancedImport: true,
    monthlyPackEnabled: false,
    monthlyPackDayOfMonth: 12,
    monthlyPackEmails: '',
  });

  const eligibleQ = useQuery({
    queryKey: ['gst', 'einvoice', 'eligible', fromDate, toDate],
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams();
      if (fromDate) params.set('fromDate', fromDate);
      if (toDate) params.set('toDate', toDate);
      const qs = params.toString();
      const res = await apiRequest<EInvoiceRowDto[]>(`/api/gst/einvoice/eligible${qs ? `?${qs}` : ''}`, { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const configQ = useQuery({
    queryKey: ['gst', 'einvoice', 'config'],
    queryFn: async ({ signal }) => (await apiRequest<EinvoiceAutomationConfigDto>('/api/gst/einvoice/config', { signal })).data,
  });

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = eligibleQ.data ?? [];
    if (!q) return list;
    return list.filter((r) =>
      `${r.invoiceNo} ${r.customerName} ${r.buyerGstin} ${r.irn ?? ''} ${r.einvoiceStatus}`.toLowerCase().includes(q)
    );
  }, [eligibleQ.data, search]);

  const counts = useMemo(() => {
    const list = eligibleQ.data ?? [];
    let generated = 0;
    let pending = 0;
    let cancelled = 0;
    let withQr = 0;
    for (const r of list) {
      const st = (r.einvoiceStatus ?? '').toUpperCase();
      if (st.includes('CANCEL')) cancelled += 1;
      else if (st.includes('GENERATED') || st.includes('ACTIVE') || Boolean(r.irn)) generated += 1;
      else pending += 1;
      if (r.hasSignedQr) withQr += 1;
    }
    return { total: list.length, generated, pending, cancelled, withQr };
  }, [eligibleQ.data]);

  const refreshAll = () => {
    void qc.invalidateQueries({ queryKey: ['gst', 'einvoice'] });
  };

  const toggleSelect = (saleId: number) => {
    setSelectedIds((prev) => (prev.includes(saleId) ? prev.filter((id) => id !== saleId) : [...prev, saleId]));
  };

  const downloadNicMut = useMutation({
    mutationFn: async (row: EInvoiceRowDto) => {
      const res = await apiRequest<unknown>(`/api/gst/einvoice/${row.saleId}/nic-json`);
      return { row, payload: typeof res.data === 'string' ? res.data : JSON.stringify(res.data, null, 2) };
    },
    onSuccess: ({ row, payload }) => {
      const safe = row.invoiceNo.replace(/[^\w-]+/g, '_');
      downloadJsonText(`einvoice-${safe}.json`, payload);
      pushToast({ tone: 'success', title: 'NIC JSON Exported', body: row.invoiceNo });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Export Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const bulkNicMut = useMutation({
    mutationFn: async () => {
      const res = await apiRequest<unknown>('/api/gst/einvoice/bulk-nic-json', {
        method: 'POST',
        body: { saleIds: selectedIds },
      });
      return typeof res.data === 'string' ? res.data : JSON.stringify(res.data, null, 2);
    },
    onSuccess: (payload) => {
      downloadJsonText(`einvoice-bulk-${todayBusinessIso()}.json`, payload);
      pushToast({ tone: 'success', title: 'Bulk NIC JSON Exported', body: `${selectedIds.length} invoice(s)` });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Bulk Export Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const liveGenMut = useMutation({
    mutationFn: async (saleId: number) =>
      apiRequest<{ status: string; message: string; irn?: string }>(`/api/gst/einvoice/${saleId}/generate-live`, { method: 'POST' }),
    onSuccess: (res) => {
      const ok = res.data?.status?.toUpperCase() === 'REGISTERED' || res.data?.status?.toUpperCase() === 'SUCCESS' || Boolean(res.data?.irn);
      pushToast({ tone: ok ? 'success' : 'warning', title: res.data?.status ?? 'IRN Result', body: res.data?.message ?? 'Completed' });
      refreshAll();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Live IRN Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const liveBatchMut = useMutation({
    mutationFn: async () =>
      (await apiRequest<BulkNicImportResponse>('/api/gst/einvoice/generate-live-batch', { method: 'POST', body: { saleIds: selectedIds } })).data,
    onSuccess: (d) => {
      pushToast({
        tone: (d?.failedCount ?? 0) > 0 ? 'warning' : 'success',
        title: 'Batch IRN Generation Completed',
        body: `Registered: ${d?.registeredCount ?? 0}, Skipped: ${d?.skippedCount ?? 0}, Failed: ${d?.failedCount ?? 0}`,
      });
      setSelectedIds([]);
      refreshAll();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Batch Generation Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const registerMut = useMutation({
    mutationFn: async () => {
      if (!registerTarget) throw new Error('No invoice selected');
      return apiRequest(`/api/gst/einvoice/${registerTarget.saleId}/register-irn`, {
        method: 'POST',
        body: { irn: irnVal.trim(), ackNo: ackNo.trim(), ackDate: ackDate.trim(), signedQrCode: signedQr.trim(), signedInvoiceJwt: signedJwt.trim() },
      });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'IRN Registered', body: registerTarget?.invoiceNo });
      setRegisterTarget(null);
      refreshAll();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Register IRN Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const cancelMut = useMutation({
    mutationFn: async () => {
      if (!cancelTarget) throw new Error('No invoice selected');
      const path = cancelLive ? `/api/gst/einvoice/${cancelTarget.saleId}/cancel-live` : `/api/gst/einvoice/${cancelTarget.saleId}/cancel`;
      return apiRequest(path, { method: 'POST', body: { reason: cancelReason.trim() } });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'IRN Cancelled', body: cancelTarget?.invoiceNo });
      setCancelTarget(null);
      refreshAll();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Cancel IRN Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const importMut = useMutation({
    mutationFn: async () => {
      if (!importFile) throw new Error('Select a NIC response JSON/Excel file.');
      const base64Content = await fileToBase64(importFile);
      return (await apiRequest<BulkNicImportResponse>('/api/gst/einvoice/import-response', {
        method: 'POST',
        body: { fileName: importFile.name, base64Content },
      })).data;
    },
    onSuccess: (d) => {
      setImportSummary(d ?? null);
      pushToast({
        tone: (d?.failedCount ?? 0) > 0 ? 'warning' : 'success',
        title: 'NIC Response Imported',
        body: `Registered: ${d?.registeredCount ?? 0}, Skipped: ${d?.skippedCount ?? 0}, Failed: ${d?.failedCount ?? 0}`,
      });
      refreshAll();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Import Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const saveConfigMut = useMutation({
    mutationFn: async () =>
      apiRequest('/api/gst/einvoice/config', {
        method: 'PUT',
        body: {
          pdfQrEnabled: cfgDraft.pdfQrEnabled,
          liveApiEnabled: cfgDraft.liveApiEnabled,
          autoGenerateOnPost: cfgDraft.autoGenerateOnPost,
          gspProvider: cfgDraft.gspProvider,
          environment: cfgDraft.environment,
          customBaseUrl: cfgDraft.customBaseUrl,
          gspClientId: cfgDraft.gspClientId,
          gspClientSecret: cfgDraft.gspClientSecret,
          irpUsername: cfgDraft.irpUsername,
          irpPassword: cfgDraft.irpPassword,
          ewayAutomationEnabled: cfgDraft.ewayAutomationEnabled,
          gstr2bEnhancedImport: cfgDraft.gstr2bEnhancedImport,
          monthlyPackEnabled: cfgDraft.monthlyPackEnabled,
          monthlyPackDayOfMonth: Number(cfgDraft.monthlyPackDayOfMonth) || 12,
          monthlyPackEmails: cfgDraft.monthlyPackEmails,
        },
      }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'e-Invoice Automation Config Saved' });
      setConfigOpen(false);
      void qc.invalidateQueries({ queryKey: ['gst', 'einvoice', 'config'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Config Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const testGspMut = useMutation({
    mutationFn: async () => (await apiRequest<GspConnectionTestResult>('/api/gst/einvoice/config/test', { method: 'POST' })).data,
    onSuccess: (d) =>
      pushToast({
        tone: d?.success ? 'success' : 'warning',
        title: d?.success ? 'GSP Connection Verified' : 'GSP Test Warning',
        body: d?.message ?? 'Done',
      }),
    onError: (err) => pushToast({ tone: 'danger', title: 'GSP Test Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const openConfig = () => {
    const c = configQ.data;
    if (c) {
      setCfgDraft({ ...c, gspClientSecret: '', irpPassword: '' });
    }
    setConfigOpen(true);
  };

  return (
    <div className="space-y-3">
      <KpiCardRow
        items={[
          { id: 'ei-all', label: 'Eligible B2B', value: String(counts.total), icon: 'sales', tone: 'primary' },
          { id: 'ei-gen', label: 'IRN Generated', value: String(counts.generated), icon: 'approve', tone: 'success' },
          { id: 'ei-pnd', label: 'Pending IRN', value: String(counts.pending), icon: 'clock', tone: 'warning' },
          { id: 'ei-can', label: 'Cancelled', value: String(counts.cancelled), icon: 'warning', tone: 'danger' },
          { id: 'ei-qr', label: 'Signed QR Ready', value: String(counts.withQr), icon: 'tax', tone: 'purple' },
        ]}
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-56">
            <ErpInput aria-label="Search e-Invoice" placeholder="Search invoice, GSTIN, IRN..." value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div className="w-40">
            <ErpInput type="date" aria-label="From Date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
          </div>
          <div className="w-40">
            <ErpInput type="date" aria-label="To Date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
          </div>
          <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={refreshAll}>Refresh</ErpButton>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedIds.length > 0 && canExport ? (
            <ErpButton size="sm" roleVariant="export" icon="export" disabled={bulkNicMut.isPending} onClick={() => bulkNicMut.mutate()}>
              Bulk NIC JSON ({selectedIds.length})
            </ErpButton>
          ) : null}
          {selectedIds.length > 0 && canEdit ? (
            <ErpButton
              size="sm"
              roleVariant="primary"
              icon="send"
              disabled={liveBatchMut.isPending}
              onClick={async () => {
                const ok = await confirm({
                  title: 'Generate Live IRN Batch',
                  message: `Submit ${selectedIds.length} selected invoice(s) to the configured GSP/IRP?`,
                  confirmLabel: 'Generate Batch',
                });
                if (ok) liveBatchMut.mutate();
              }}
            >
              Generate Live ({selectedIds.length})
            </ErpButton>
          ) : null}
          {canEdit ? (
            <ErpButton size="sm" roleVariant="secondary" icon="import" onClick={() => { setImportSummary(null); setImportFile(null); setImportOpen(true); }}>
              Import NIC Response
            </ErpButton>
          ) : null}
          {isAdmin ? (
            <ErpButton size="sm" roleVariant="secondary" icon="settings" onClick={openConfig}>
              GSP Config
            </ErpButton>
          ) : null}
          {canExport ? (
            <ExportMenu
              onExportExcel={() => {
                const headers = ['Invoice No', 'Date', 'Customer', 'Buyer GSTIN', 'Taxable', 'Tax', 'Total', 'Status', 'IRN', 'Ack No', 'Ack Date'];
                const out = rows.map((r) => [r.invoiceNo, r.invoiceDate, r.customerName, r.buyerGstin, Number(r.taxableValue ?? 0), Number(r.taxAmount ?? 0), Number(r.invoiceTotal ?? 0), r.einvoiceStatus, r.irn ?? '', r.irnAckNo ?? '', r.irnAckDate ?? '']);
                triggerXlsxDownload(`einvoice-register-${todayBusinessIso()}.xlsx`, 'e-Invoice', headers, out);
                recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'XLSX', moduleName: 'EINVOICE', fileName: `einvoice-register-${todayBusinessIso()}.xlsx`, status: 'COMPLETED' });
              }}
              onExportCsv={() => {
                const headers = ['Invoice No', 'Date', 'Customer', 'Buyer GSTIN', 'Taxable', 'Tax', 'Total', 'Status', 'IRN', 'Ack No', 'Ack Date'];
                const out = rows.map((r) => [r.invoiceNo, r.invoiceDate, r.customerName, r.buyerGstin, Number(r.taxableValue ?? 0), Number(r.taxAmount ?? 0), Number(r.invoiceTotal ?? 0), r.einvoiceStatus, r.irn ?? '', r.irnAckNo ?? '', r.irnAckDate ?? '']);
                triggerCsvDownload(`einvoice-register-${todayBusinessIso()}.csv`, headers, out);
                recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'CSV', moduleName: 'EINVOICE', fileName: `einvoice-register-${todayBusinessIso()}.csv`, status: 'COMPLETED' });
              }}
              onExportPdf={() => {
                const headers = ['Invoice No', 'Date', 'Customer', 'Buyer GSTIN', 'Taxable', 'Tax', 'Total', 'Status', 'IRN'];
                const out = rows.map((r) => [r.invoiceNo, r.invoiceDate, r.customerName, r.buyerGstin, Number(r.taxableValue ?? 0), Number(r.taxAmount ?? 0), Number(r.invoiceTotal ?? 0), r.einvoiceStatus, r.irn ?? '']);
                openPrintableRegisterPdf({ title: 'e-Invoice Register', subtitle: `${out.length} invoice(s)`, headers, rows: out, moduleName: 'EINVOICE' });
              }}
            />
          ) : null}
        </div>
      </div>

      <ErpDataTable
        data={rows.map((r) => ({ ...r, id: r.saleId }))}
        isLoading={eligibleQ.isLoading}
        columns={[
          {
            id: 'sel',
            header: 'Pick',
            cell: ({ row }) => (
              <ErpButton
                size="sm"
                roleVariant={selectedIds.includes(row.original.saleId) ? 'primary' : 'ghost'}
                icon={selectedIds.includes(row.original.saleId) ? 'approve' : 'create'}
                onClick={() => toggleSelect(row.original.saleId)}
              >
                {selectedIds.includes(row.original.saleId) ? 'Selected' : 'Select'}
              </ErpButton>
            ),
            meta: { align: 'center' },
          },
          { accessorKey: 'invoiceNo', header: 'Invoice No.', cell: ({ row }) => <span className="erp-mono font-bold erp-fg-primary">{row.original.invoiceNo}</span> },
          { accessorKey: 'invoiceDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.invoiceDate) },
          { accessorKey: 'customerName', header: 'Customer' },
          { accessorKey: 'buyerGstin', header: 'Buyer GSTIN', cell: ({ row }) => <span className="erp-mono">{row.original.buyerGstin}</span> },
          { accessorKey: 'invoiceTotal', header: 'Total (₹)', meta: { align: 'right' }, cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(row.original.invoiceTotal ?? 0)}</span> },
          { accessorKey: 'irn', header: 'IRN', cell: ({ row }) => <span className="erp-mono text-xs">{row.original.irn ? `${row.original.irn.slice(0, 12)}…` : '—'}</span> },
          { accessorKey: 'irnAckNo', header: 'Ack No.', cell: ({ row }) => <span className="erp-mono">{row.original.irnAckNo || '—'}</span> },
          { accessorKey: 'einvoiceStatus', header: 'Status', meta: { align: 'center' }, cell: ({ row }) => <StatusBadge status={row.original.einvoiceStatus || 'PENDING'} /> },
          {
            id: 'actions',
            header: 'Actions',
            meta: { align: 'center' },
            cell: ({ row }) => {
              const r = row.original;
              const hasIrn = Boolean(r.irn);
              const isCancelled = (r.einvoiceStatus ?? '').toUpperCase().includes('CANCEL');
              return (
                <ActionMenu
                  items={[
                    { id: 'nic', label: 'Export NIC JSON', icon: 'export', onSelect: () => downloadNicMut.mutate(r) },
                    ...(canEdit && !hasIrn && !isCancelled
                      ? [
                          { id: 'live', label: 'Generate Live IRN', icon: 'send' as const, onSelect: () => liveGenMut.mutate(r.saleId) },
                          {
                            id: 'reg',
                            label: 'Register Portal IRN',
                            icon: 'edit' as const,
                            onSelect: () => {
                              setRegisterTarget(r);
                              setIrnVal('');
                              setAckNo('');
                              setAckDate(todayBusinessIso());
                              setSignedQr('');
                              setSignedJwt('');
                            },
                          },
                        ]
                      : []),
                    ...(canEdit && hasIrn && !isCancelled
                      ? [
                          {
                            id: 'cancel',
                            label: 'Cancel IRN',
                            icon: 'delete' as const,
                            dividerBefore: true,
                            onSelect: () => {
                              setCancelTarget(r);
                              setCancelReason('Data Entry Mistake');
                              setCancelLive(false);
                            },
                          },
                        ]
                      : []),
                  ]}
                />
              );
            },
          },
        ]}
        emptyMessage="No B2B e-Invoice eligible sales found."
      />

      <ModalFrame
        open={Boolean(registerTarget)}
        title={`Register Portal IRN — ${registerTarget?.invoiceNo ?? ''}`}
        subtitle={registerTarget?.customerName}
        icon="tax"
        size="md"
        onClose={() => setRegisterTarget(null)}
        footer={
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="secondary" onClick={() => setRegisterTarget(null)}>Cancel</ErpButton>
            <ErpButton roleVariant="save" icon="save" disabled={!irnVal.trim() || registerMut.isPending} onClick={() => registerMut.mutate()}>
              Save IRN &amp; QR
            </ErpButton>
          </div>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="md:col-span-2">
            <FormField label="IRN (64-char Hash)" icon="key" htmlFor="ei-irn">
              <ErpInput id="ei-irn" value={irnVal} placeholder="Paste NIC IRN hash" onChange={(e) => setIrnVal(e.target.value)} />
            </FormField>
          </div>
          <FormField label="Ack No." icon="audit" htmlFor="ei-ack">
            <ErpInput id="ei-ack" value={ackNo} placeholder="Acknowledgement number" onChange={(e) => setAckNo(e.target.value)} />
          </FormField>
          <FormField label="Ack Date" icon="clock" htmlFor="ei-ackdt">
            <ErpInput id="ei-ackdt" type="date" value={ackDate} onChange={(e) => setAckDate(e.target.value)} />
          </FormField>
          <div className="md:col-span-2">
            <FormField label="Signed QR Code" icon="barcode" htmlFor="ei-qr">
              <ErpTextarea id="ei-qr" rows={3} value={signedQr} placeholder="Paste SignedQRCode string from NIC portal" onChange={(e) => setSignedQr(e.target.value)} />
            </FormField>
          </div>
          <div className="md:col-span-2">
            <FormField label="Signed Invoice JWT (Optional)" icon="lock" htmlFor="ei-jwt">
              <ErpTextarea id="ei-jwt" rows={2} value={signedJwt} placeholder="Optional SignedInvoice JWT" onChange={(e) => setSignedJwt(e.target.value)} />
            </FormField>
          </div>
        </div>
      </ModalFrame>

      <ModalFrame
        open={Boolean(cancelTarget)}
        title={`Cancel IRN — ${cancelTarget?.invoiceNo ?? ''}`}
        subtitle={cancelTarget?.irn ?? ''}
        icon="warning"
        size="sm"
        onClose={() => setCancelTarget(null)}
        footer={
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="secondary" onClick={() => setCancelTarget(null)}>Close</ErpButton>
            <ErpButton roleVariant="delete" icon="delete" disabled={!cancelReason.trim() || cancelMut.isPending} onClick={() => cancelMut.mutate()}>
              Confirm Cancel IRN
            </ErpButton>
          </div>
        }
      >
        <div className="space-y-3">
          <FormField label="Cancellation Reason" icon="warning" htmlFor="ei-can-reason">
            <ErpInput id="ei-can-reason" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
          </FormField>
          <ErpToggleSwitch checked={cancelLive} onChange={setCancelLive} label="Also Cancel via Live GSP API" tone="danger" />
        </div>
      </ModalFrame>

      <ModalFrame
        open={importOpen}
        title="Import NIC Portal Response"
        subtitle="Upload NIC e-Invoice response JSON or Excel file"
        icon="import"
        size="md"
        onClose={() => setImportOpen(false)}
        footer={
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="secondary" onClick={() => setImportOpen(false)}>Close</ErpButton>
            <ErpButton roleVariant="save" icon="import" disabled={!importFile || importMut.isPending} onClick={() => importMut.mutate()}>
              Import Response
            </ErpButton>
          </div>
        }
      >
        <div className="space-y-3">
          <FormField label="NIC Response File (.json / .xlsx)" icon="import" htmlFor="ei-file">
            <ErpInput
              id="ei-file"
              type="file"
              accept=".json,.xlsx,.xls"
              onChange={(e: ChangeEvent<HTMLInputElement>) => setImportFile(e.target.files?.[0] ?? null)}
            />
          </FormField>
          {importSummary ? (
            <div className="erp-card p-3 space-y-2 text-xs">
              <div className="font-bold">
                Processed {importSummary.totalRows}: {importSummary.registeredCount} registered, {importSummary.skippedCount} skipped, {importSummary.failedCount} failed.
              </div>
              {(importSummary.items ?? []).slice(0, 15).map((it, idx) => (
                <div key={`${it.invoiceNo}-${idx}`} className="flex items-center justify-between gap-2">
                  <span className="erp-mono font-bold">{it.invoiceNo}</span>
                  <StatusBadge status={it.status} />
                  <span className="erp-fg-neutral truncate">{it.message}</span>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </ModalFrame>

      <ModalFrame
        open={configOpen}
        title="e-Invoice & GSP Automation Settings"
        subtitle="Live IRP integration and monthly compliance pack"
        icon="settings"
        size="lg"
        onClose={() => setConfigOpen(false)}
        footer={
          <div className="flex flex-wrap justify-between gap-2 w-full">
            <ErpButton roleVariant="secondary" icon="send" disabled={testGspMut.isPending} onClick={() => testGspMut.mutate()}>
              Test GSP Connection
            </ErpButton>
            <div className="flex gap-2">
              <ErpButton roleVariant="secondary" onClick={() => setConfigOpen(false)}>Cancel</ErpButton>
              <ErpButton roleVariant="save" icon="save" disabled={saveConfigMut.isPending} onClick={() => saveConfigMut.mutate()}>
                Save Config
              </ErpButton>
            </div>
          </div>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <ErpToggleSwitch checked={cfgDraft.pdfQrEnabled} onChange={(v) => setCfgDraft((p) => ({ ...p, pdfQrEnabled: v }))} label="Embed IRN QR on Sale PDF" tone="success" />
          <ErpToggleSwitch checked={cfgDraft.liveApiEnabled} onChange={(v) => setCfgDraft((p) => ({ ...p, liveApiEnabled: v }))} label="Enable Live GSP/IRP API" tone="primary" />
          <ErpToggleSwitch checked={cfgDraft.autoGenerateOnPost} onChange={(v) => setCfgDraft((p) => ({ ...p, autoGenerateOnPost: v }))} label="Auto-Generate IRN on Invoice Post" tone="warning" />
          <ErpToggleSwitch checked={cfgDraft.ewayAutomationEnabled} onChange={(v) => setCfgDraft((p) => ({ ...p, ewayAutomationEnabled: v }))} label="Enable E-Way Automation" tone="primary" />
          <ErpToggleSwitch checked={cfgDraft.gstr2bEnhancedImport} onChange={(v) => setCfgDraft((p) => ({ ...p, gstr2bEnhancedImport: v }))} label="Enhanced GSTR-2B Import" tone="success" />
          <ErpToggleSwitch checked={cfgDraft.monthlyPackEnabled} onChange={(v) => setCfgDraft((p) => ({ ...p, monthlyPackEnabled: v }))} label="Auto Monthly Compliance Pack" tone="primary" />
          <FormField label="GSP Provider" icon="company" htmlFor="gsp-prov">
            <ErpSelect id="gsp-prov" value={cfgDraft.gspProvider} onChange={(e) => setCfgDraft((p) => ({ ...p, gspProvider: e.target.value }))}>
              <option value="MASTERGST">MasterGST</option>
              <option value="CLEARTAX">ClearTax</option>
              <option value="NIC_DIRECT">NIC Direct</option>
              <option value="CUSTOM">Custom Gateway</option>
            </ErpSelect>
          </FormField>
          <FormField label="Environment" icon="settings" htmlFor="gsp-env">
            <ErpSelect id="gsp-env" value={cfgDraft.environment} onChange={(e) => setCfgDraft((p) => ({ ...p, environment: e.target.value }))}>
              <option value="SANDBOX">Sandbox</option>
              <option value="PRODUCTION">Production</option>
            </ErpSelect>
          </FormField>
          <FormField label="GSP Client ID" icon="key" htmlFor="gsp-cid">
            <ErpInput id="gsp-cid" value={cfgDraft.gspClientId} onChange={(e) => setCfgDraft((p) => ({ ...p, gspClientId: e.target.value }))} />
          </FormField>
          <FormField label="GSP Client Secret" icon="lock" htmlFor="gsp-sec" hint={cfgDraft.hasGspClientSecret ? 'Configured — leave blank to keep' : 'Required for live GSP'}>
            <ErpInput id="gsp-sec" type="password" value={cfgDraft.gspClientSecret} onChange={(e) => setCfgDraft((p) => ({ ...p, gspClientSecret: e.target.value }))} />
          </FormField>
          <FormField label="IRP Username" icon="customer" htmlFor="irp-user">
            <ErpInput id="irp-user" value={cfgDraft.irpUsername} onChange={(e) => setCfgDraft((p) => ({ ...p, irpUsername: e.target.value }))} />
          </FormField>
          <FormField label="IRP Password" icon="lock" htmlFor="irp-pass" hint={cfgDraft.hasIrpPassword ? 'Configured — leave blank to keep' : 'Required for live IRP'}>
            <ErpInput id="irp-pass" type="password" value={cfgDraft.irpPassword} onChange={(e) => setCfgDraft((p) => ({ ...p, irpPassword: e.target.value }))} />
          </FormField>
          <FormField label="Custom Base URL" icon="link" htmlFor="gsp-url">
            <ErpInput id="gsp-url" value={cfgDraft.customBaseUrl} placeholder="https://..." onChange={(e) => setCfgDraft((p) => ({ ...p, customBaseUrl: e.target.value }))} />
          </FormField>
          <FormField label="Monthly Pack Day of Month" icon="clock" htmlFor="mp-day">
            <ErpInput id="mp-day" type="number" value={String(cfgDraft.monthlyPackDayOfMonth)} onChange={(e) => setCfgDraft((p) => ({ ...p, monthlyPackDayOfMonth: Number(e.target.value) || 12 }))} />
          </FormField>
          <div className="md:col-span-2">
            <FormField label="Monthly Pack Email Recipients" icon="email" htmlFor="mp-emails">
              <ErpInput id="mp-emails" value={cfgDraft.monthlyPackEmails} placeholder="ca@company.in, accounts@company.in" onChange={(e) => setCfgDraft((p) => ({ ...p, monthlyPackEmails: e.target.value }))} />
            </FormField>
          </div>
        </div>
      </ModalFrame>
    </div>
  );
}
