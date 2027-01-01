import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu, type ActionMenuItem } from '../../components/erp/ActionMenu';
import { ExportMenu } from '../../components/erp/ExportMenu';
import {
  ErpButton,
  ErpDatePicker,
  ErpInput,
  ErpSelect,
  StatusBadge,
} from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { QuickDatePresetsBar } from '../../components/erp/FilterBars';
import { KpiCardRow, type KpiCardItem } from '../../components/erp/KpiCardRow';
import { useToast } from '../../components/erp/ToastProvider';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { RegisterPageTemplate } from '../../components/templates/PageTemplates';
import { apiRequest, downloadAuthenticatedFile, fetchAuthenticatedBlob } from '../../core/api/httpClient';
import {
  formatBusinessDate,
  formatBusinessDateTime,
  resolveDatePreset,
  type QuickDatePreset,
} from '../../core/clock/businessClock';
import { buildDocumentRenderUrl, downloadOfficialDocument } from '../../core/documents/officialDocs';
import { triggerCsvDownload, triggerXlsxDownload } from '../../core/export/exportCsv';
import { openPrintableRegisterPdf, recordDownloadTransfer } from '../../core/export/exportRegister';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import { useSettings } from '../../core/settings/settingsStore';

const RENDERABLE_TYPES = new Set([
  'SALE', 'PURCHASE', 'QUOTATION', 'SALES_RETURN', 'PURCHASE_RETURN',
  'CREDIT_NOTE', 'DEBIT_NOTE', 'PAYMENT_RECEIPT',
]);

type RenderDocType = 'SALE' | 'PURCHASE' | 'QUOTATION' | 'SALES_RETURN' | 'PURCHASE_RETURN' | 'CREDIT_NOTE' | 'DEBIT_NOTE' | 'PAYMENT_RECEIPT';

function getRenderableType(item: DownloadItemDto): RenderDocType | null {
  const candidate = (item.entityType || item.moduleName || '').toUpperCase().replace(/\s+/g, '_');
  if (RENDERABLE_TYPES.has(candidate) && item.documentRef) {
    return candidate as RenderDocType;
  }
  return null;
}

function getTemplateModule(item: DownloadItemDto): string | null {
  if ((item.category ?? '').toUpperCase() !== 'TEMPLATE') return null;
  const mod = (item.moduleName || item.entityType || '').toLowerCase().trim();
  if (mod.includes('item')) return 'items';
  if (mod.includes('customer')) return 'customers';
  if (mod.includes('supplier')) return 'suppliers';
  return mod || null;
}

interface DownloadItemDto {
  id: number;
  category?: string;
  fileFormat?: string;
  moduleName?: string;
  documentRef?: string;
  entityType?: string;
  entityId?: number | null;
  fileName?: string;
  filePath?: string;
  fileSizeBytes?: number;
  recipient?: string;
  channel?: string;
  status?: string;
  errorMessage?: string;
  retryCount?: number;
  createdBy?: string;
  createdAt?: string;
  updatedAt?: string;
}

interface DownloadMetricsDto {
  totalTransfers?: number;
  completedCount?: number;
  failedCount?: number;
  exportImportCount?: number;
  sentCopiesCount?: number;
}

function formatBytes(bytes?: number): string {
  const b = Number(bytes ?? 0);
  if (b <= 0) return '—';
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

export function DownloadsPage() {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [format, setFormat] = useState('');
  const [status, setStatus] = useState('');
  const [preset, setPreset] = useState<QuickDatePreset>('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [inspectItem, setInspectItem] = useState<DownloadItemDto | null>(null);

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { pending, consumeForView, openDeepLink } = useDeepLink();
  useEffect(() => {
    const dl = consumeForView('downloads');
    if (dl?.reference) setSearch(dl.reference);
  }, [pending, consumeForView]);
  const { state: settings } = useSettings();

  const metricsQ = useQuery({
    queryKey: ['downloads', 'metrics'],
    queryFn: async ({ signal }) => (await apiRequest<DownloadMetricsDto>('/api/downloads/metrics', { signal })).data,
  });

  const listQ = useQuery({
    queryKey: ['downloads', 'list', category, format, status, search],
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams();
      if (category) p.set('category', category);
      if (format) p.set('format', format);
      if (status) p.set('status', status);
      if (search.trim()) p.set('q', search.trim());
      const qs = p.toString();
      return (await apiRequest<DownloadItemDto[]>(`/api/downloads${qs ? `?${qs}` : ''}`, { signal })).data ?? [];
    },
  });

  const deleteMut = useMutation({
    mutationFn: async (id: number) => apiRequest(`/api/downloads/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Transfer Removed' });
      void qc.invalidateQueries({ queryKey: ['downloads'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Delete Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const handleDownloadCopy = async (r: DownloadItemDto, formatOverride?: 'PDF' | 'XLSX') => {
    try {
      const renderType = getRenderableType(r);
      const tplMod = getTemplateModule(r);
      if (renderType && r.documentRef) {
        const fmt = formatOverride ?? ((r.fileFormat ?? '').toUpperCase() === 'XLSX' ? 'XLSX' : 'PDF');
        await downloadOfficialDocument(renderType, r.documentRef, fmt);
        pushToast({ tone: 'success', title: `Downloaded ${fmt}`, body: r.documentRef });
        return;
      }
      if (tplMod) {
        const name = r.fileName || `${tplMod}-template.xlsx`;
        await downloadAuthenticatedFile(`/api/master/import/template/${encodeURIComponent(tplMod)}`, name);
        pushToast({ tone: 'success', title: 'Template Downloaded', body: name });
        return;
      }
      const ok = openDeepLink({
        moduleKey: r.entityType || r.moduleName,
        reference: r.documentRef,
        recordId: r.entityId ?? undefined,
        source: 'Downloads Center',
      });
      pushToast({
        tone: 'info',
        title: ok ? 'Register Opened to Re-Export' : 'Not Stored on Server Disk',
        body: ok
          ? 'In-memory browser CSV exports are not stored on disk; re-run Export from the register.'
          : (r.fileName || 'File not stored on server.'),
      });
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Download Copy Failed', body: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handlePreviewPdf = async (r: DownloadItemDto) => {
    const renderType = getRenderableType(r);
    if (!renderType || !r.documentRef) return;
    try {
      const res = await fetchAuthenticatedBlob(buildDocumentRenderUrl(renderType, r.documentRef, 'PDF'), `${r.documentRef}.pdf`);
      window.open(res.blobUrl, '_blank', 'noopener');
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Preview PDF Failed', body: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handleRetryRegenerate = async (r: DownloadItemDto) => {
    const renderType = getRenderableType(r);
    const tplMod = getTemplateModule(r);
    try {
      let bytes = r.fileSizeBytes ?? 0;
      let fileName = r.fileName ?? '';
      if (renderType && r.documentRef) {
        const fmt = (r.fileFormat ?? '').toUpperCase() === 'XLSX' ? 'XLSX' : 'PDF';
        const res = await downloadOfficialDocument(renderType, r.documentRef, fmt);
        bytes = res.bytes;
        fileName = res.filename;
      } else if (tplMod) {
        const res = await downloadAuthenticatedFile(`/api/master/import/template/${encodeURIComponent(tplMod)}`, r.fileName || `${tplMod}-template.xlsx`);
        bytes = res.bytes;
        fileName = res.filename;
      } else {
        throw new Error('This entry is an in-memory browser export. Open the register to re-export.');
      }
      await apiRequest(`/api/downloads/${r.id}/retry-status`, {
        method: 'POST',
        body: { status: 'COMPLETED', fileName, filePath: r.filePath ?? '', fileSizeBytes: bytes, errorMessage: '' },
      });
      pushToast({ tone: 'success', title: 'Regenerated & Completed', body: fileName });
      void qc.invalidateQueries({ queryKey: ['downloads'] });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Regeneration failed';
      await apiRequest(`/api/downloads/${r.id}/retry-status`, {
        method: 'POST',
        body: { status: 'FAILED', fileName: r.fileName ?? '', filePath: r.filePath ?? '', fileSizeBytes: r.fileSizeBytes ?? 0, errorMessage: msg },
      }).catch(() => undefined);
      void qc.invalidateQueries({ queryKey: ['downloads'] });
      pushToast({ tone: 'danger', title: 'Retry Failed', body: msg });
    }
  };

  const presetRange = resolveDatePreset(preset);
  const effFrom = fromDate || presetRange.from;
  const effTo = toDate || presetRange.to;

  const filtered = useMemo(() => {
    const rows = listQ.data ?? [];
    return rows.filter((r) => {
      const d = (r.createdAt ?? '').slice(0, 10);
      if (effFrom && d && d < effFrom) return false;
      if (effTo && d && d > effTo) return false;
      return true;
    });
  }, [listQ.data, effFrom, effTo]);

  const m = metricsQ.data;
  const totalTx = Number(m?.totalTransfers ?? filtered.length);
  const completedTx = Number(m?.completedCount ?? 0);
  const successPct = totalTx > 0 ? `${Math.round((completedTx / totalTx) * 100)}% success` : 'No transfers yet';
  const kpis: KpiCardItem[] = [
    { id: 'all', label: 'All Transfers', value: String(totalTx), icon: 'export', tone: 'primary', sublabel: 'Exports, imports & sent files', onClick: () => setStatus('') },
    { id: 'ok', label: 'Completed', value: String(completedTx), icon: 'approve', tone: 'success', sublabel: successPct, onClick: () => setStatus('COMPLETED') },
    { id: 'fail', label: 'Failed / Retry', value: String(m?.failedCount ?? 0), icon: 'warning', tone: 'danger', sublabel: 'Click to filter attention items', onClick: () => setStatus('FAILED') },
    { id: 'exp', label: 'Exports & Imports', value: String(m?.exportImportCount ?? 0), icon: 'excel', tone: 'purple', sublabel: 'Excel, PDF, CSV & Templates' },
    { id: 'sent', label: 'Email & WhatsApp', value: String(m?.sentCopiesCount ?? 0), icon: 'send', tone: 'teal', sublabel: 'Dispatched PDFs & workbooks' },
  ];

  const columns = useMemo<ColumnDef<DownloadItemDto>[]>(
    () => [
      { accessorKey: 'createdAt', header: 'Date & Time', cell: ({ row }) => formatBusinessDateTime(row.original.createdAt) },
      { accessorKey: 'category', header: 'Category', cell: ({ row }) => <StatusBadge status={row.original.category || 'EXPORT'} tone="info" />, meta: { align: 'center' } },
      { accessorKey: 'fileFormat', header: 'Format', cell: ({ row }) => <StatusBadge status={row.original.fileFormat || 'FILE'} tone="indigo" />, meta: { align: 'center' } },
      {
        id: 'file',
        header: 'File Name / Document',
        cell: ({ row }) => {
          const r = row.original;
          const label = r.fileName || r.documentRef || '—';
          return (
            <div className="space-y-0.5">
              <ErpButton
                roleVariant="ghost"
                size="sm"
                className="font-bold erp-fg-primary text-left p-0 h-auto justify-start hover:underline"
                onClick={() => { void handleDownloadCopy(r); }}
              >
                {label}
              </ErpButton>
              {r.documentRef ? <div className="erp-mono erp-fg-neutral text-xs">{r.documentRef}</div> : null}
            </div>
          );
        },
      },
      { accessorKey: 'moduleName', header: 'Module', cell: ({ row }) => row.original.moduleName || '—' },
      {
        id: 'channel',
        header: 'Channel & Recipient',
        cell: ({ row }) => (
          <div>
            <div>{row.original.channel || '—'}</div>
            {row.original.recipient ? <div className="erp-fg-neutral text-xs">{row.original.recipient}</div> : null}
          </div>
        ),
      },
      { accessorKey: 'fileSizeBytes', header: 'Size', cell: ({ row }) => <span className="erp-mono">{formatBytes(row.original.fileSizeBytes)}</span>, meta: { align: 'right' } },
      {
        id: 'status',
        header: 'Status & Retries',
        cell: ({ row }) => (
          <div className="flex flex-col items-center gap-0.5">
            <StatusBadge status={row.original.status || 'COMPLETED'} tone={(row.original.status ?? '').toUpperCase() === 'FAILED' ? 'danger' : 'success'} />
            {(row.original.retryCount ?? 0) > 0 ? <span className="text-xs erp-fg-warning">Retries: {row.original.retryCount}</span> : null}
          </div>
        ),
        meta: { align: 'center' },
      },
      { accessorKey: 'createdBy', header: 'User', cell: ({ row }) => row.original.createdBy || '—' },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => {
          const r = row.original;
          const renderType = getRenderableType(r);
          const tplMod = getTemplateModule(r);
          const isServerFile = Boolean(renderType || tplMod);
          const isFailed = (r.status ?? '').toUpperCase() === 'FAILED';
          const items: ActionMenuItem[] = [
            isServerFile
              ? { id: 'dl', label: 'Download Copy', icon: 'export' as const, onSelect: () => { void handleDownloadCopy(r); } }
              : { id: 'reopen', label: 'Re-open Register', icon: 'link' as const, onSelect: () => { void handleDownloadCopy(r); } },
            ...(renderType
              ? [
                  { id: 'prev', label: 'Preview PDF', icon: 'pdf' as const, onSelect: () => { void handlePreviewPdf(r); } },
                  { id: 'dl-xlsx', label: 'Download Excel', icon: 'excel' as const, onSelect: () => { void handleDownloadCopy(r, 'XLSX'); } },
                ]
              : []),
            ...(isServerFile
              ? [{ id: 'retry', label: isFailed ? 'Retry / Regenerate' : 'Regenerate Copy', icon: 'refresh' as const, onSelect: () => { void handleRetryRegenerate(r); } }]
              : []),
            ...((r.channel ?? '').toUpperCase() === 'EMAIL' || (r.channel ?? '').toUpperCase() === 'WHATSAPP' || Boolean(renderType)
              ? [{
                  id: 'retry-comm',
                  label: (r.channel ?? '').toUpperCase() === 'WHATSAPP' ? 'Retry Send WhatsApp' : 'Retry Send Email',
                  icon: ((r.channel ?? '').toUpperCase() === 'WHATSAPP' ? 'whatsapp' : 'email') as 'whatsapp' | 'email',
                  onSelect: () => {
                    const ok = openDeepLink({
                      moduleKey: renderType || r.entityType || 'COMMUNICATION',
                      reference: r.documentRef || r.recipient || '',
                      recordId: r.entityId ?? undefined,
                      source: 'Downloads Center',
                    });
                    if (!ok) pushToast({ tone: 'info', title: 'Open Communication Center', body: r.recipient || r.documentRef || '' });
                  },
                }]
              : []),
            ...(r.documentRef || r.entityType
              ? [{
                  id: 'open',
                  label: 'Open Linked Record',
                  icon: 'link' as const,
                  onSelect: () => {
                    const ok = openDeepLink({
                      moduleKey: r.entityType || r.moduleName,
                      reference: r.documentRef,
                      recordId: r.entityId ?? undefined,
                      source: 'Downloads Center',
                    });
                    if (!ok) pushToast({ tone: 'warning', title: 'No Linked Screen', body: r.documentRef || r.moduleName || '' });
                  },
                }]
              : []),
            { id: 'del', label: 'Remove Log Entry', icon: 'delete', dividerBefore: true, onSelect: () => deleteMut.mutate(r.id) },
          ];
          return <ActionMenu items={items} />;
        },
        meta: { align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const exportHeaders = ['Date & Time', 'Category', 'Format', 'File Name', 'Document Ref', 'Module', 'Channel', 'Recipient', 'Size', 'Status', 'Retries', 'User', 'Error'];
  const buildExportRows = () =>
    filtered.map((r) => [
      formatBusinessDateTime(r.createdAt),
      r.category ?? '',
      r.fileFormat ?? '',
      r.fileName ?? '',
      r.documentRef ?? '',
      r.moduleName ?? '',
      r.channel ?? '',
      r.recipient ?? '',
      formatBytes(r.fileSizeBytes),
      r.status ?? '',
      r.retryCount ?? 0,
      r.createdBy ?? '',
      r.errorMessage ?? '',
    ]);

  const exportLogXlsx = () => {
    triggerXlsxDownload('downloads-transfer-log.xlsx', 'Transfers', exportHeaders, buildExportRows());
    recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'XLSX', moduleName: 'Downloads Center', fileName: 'downloads-transfer-log.xlsx', status: 'COMPLETED' });
  };

  const exportLogCsv = () => {
    triggerCsvDownload('downloads-transfer-log.csv', exportHeaders, buildExportRows());
    recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'CSV', moduleName: 'Downloads Center', fileName: 'downloads-transfer-log.csv', status: 'COMPLETED' });
  };

  const exportLogPdf = () =>
    openPrintableRegisterPdf({
      title: 'Downloads & Transfer Log',
      companyName: settings.companyName,
      subtitle: `${filtered.length} transfer(s) • ${effFrom || 'All Dates'} to ${effTo || 'Today'}`,
      headers: ['Date', 'Category', 'Format', 'File / Document', 'Module', 'Channel', 'Size', 'Status', 'User'],
      rows: filtered.map((r) => [
        formatBusinessDate(r.createdAt),
        r.category ?? '',
        r.fileFormat ?? '',
        r.fileName || r.documentRef || '',
        r.moduleName ?? '',
        r.channel ?? '',
        formatBytes(r.fileSizeBytes),
        r.status ?? '',
        r.createdBy ?? '',
      ]),
      moduleName: 'Downloads Center',
    });

  return (
    <>
    <RegisterPageTemplate
      title="Downloads & Transfer Center"
      subtitle="Open, inspect and track all exported files, imports, templates, Email PDFs/Excels & WhatsApp documents"
      icon="export"
      actions={
        <div className="flex flex-wrap gap-2">
          <ExportMenu onExportExcel={exportLogXlsx} onExportCsv={exportLogCsv} onExportPdf={exportLogPdf} />
          <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => { void listQ.refetch(); void metricsQ.refetch(); }}>Refresh</ErpButton>
        </div>
      }
      kpis={<KpiCardRow items={kpis} />}
      filters={
        <div className="space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2">
            <div className="lg:col-span-2">
              <ErpInput placeholder="Search file name, doc #, module, recipient..." value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <ErpSelect value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">All Categories</option>
              <option value="EXPORT">EXPORT</option>
              <option value="IMPORT">IMPORT</option>
              <option value="EMAIL_PDF">EMAIL_PDF</option>
              <option value="EMAIL_EXCEL">EMAIL_EXCEL</option>
              <option value="WHATSAPP_PDF">WHATSAPP_PDF</option>
              <option value="DOCUMENT_PDF">DOCUMENT_PDF</option>
              <option value="DOCUMENT_EXCEL">DOCUMENT_EXCEL</option>
              <option value="TEMPLATE">TEMPLATE</option>
              <option value="REPORT">REPORT</option>
              <option value="BACKUP">BACKUP</option>
            </ErpSelect>
            <ErpSelect value={format} onChange={(e) => setFormat(e.target.value)}>
              <option value="">All Formats</option>
              <option value="PDF">PDF</option>
              <option value="XLSX">XLSX</option>
              <option value="XLS">XLS</option>
              <option value="CSV">CSV</option>
              <option value="ZIP">ZIP</option>
              <option value="JSON">JSON</option>
              <option value="EMAIL">EMAIL</option>
              <option value="FILE">FILE</option>
            </ErpSelect>
            <ErpSelect value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All Statuses</option>
              <option value="COMPLETED">COMPLETED</option>
              <option value="PENDING">PENDING</option>
              <option value="FAILED">FAILED</option>
            </ErpSelect>
            <ErpButton roleVariant="secondary" size="sm" icon="filter" onClick={() => { setSearch(''); setCategory(''); setFormat(''); setStatus(''); setPreset('ALL'); setFromDate(''); setToDate(''); }}>Reset</ErpButton>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <QuickDatePresetsBar value={preset} onChange={(p) => { setPreset(p); setFromDate(''); setToDate(''); }} />
            <div className="flex gap-2">
              <ErpDatePicker value={fromDate} onChange={setFromDate} />
              <ErpDatePicker value={toDate} onChange={setToDate} />
            </div>
          </div>
        </div>
      }
      table={<ErpDataTable data={filtered} columns={columns} isLoading={listQ.isLoading} onRowClick={(r) => setInspectItem(r)} hideCsvButton onExportCsv={exportLogCsv} emptyMessage="No downloads or transfers logged yet." />}
    />
    <ModalFrame open={Boolean(inspectItem)} title={inspectItem?.fileName || inspectItem?.documentRef || 'Transfer Details'} icon="export" size="md" onClose={() => setInspectItem(null)}>
      {inspectItem ? (
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <div className="erp-card p-2.5"><div className="erp-fg-neutral">Category</div><div className="font-bold mt-1">{inspectItem.category || '—'}</div></div>
            <div className="erp-card p-2.5"><div className="erp-fg-neutral">Format</div><div className="font-bold erp-mono mt-1">{inspectItem.fileFormat || '—'}</div></div>
            <div className="erp-card p-2.5"><div className="erp-fg-neutral">Status</div><div className="mt-1"><StatusBadge status={inspectItem.status || 'UNKNOWN'} /></div></div>
            <div className="erp-card p-2.5"><div className="erp-fg-neutral">Module</div><div className="font-bold mt-1">{inspectItem.moduleName || '—'}</div></div>
            <div className="erp-card p-2.5"><div className="erp-fg-neutral">Document Ref</div><div className="erp-mono font-bold mt-1">{inspectItem.documentRef || '—'}</div></div>
            <div className="erp-card p-2.5"><div className="erp-fg-neutral">Size / Retries</div><div className="erp-mono mt-1">{formatBytes(inspectItem.fileSizeBytes)} • {inspectItem.retryCount ?? 0}</div></div>
            <div className="erp-card p-2.5"><div className="erp-fg-neutral">Channel</div><div className="font-bold mt-1">{inspectItem.channel || '—'}</div></div>
            <div className="erp-card p-2.5"><div className="erp-fg-neutral">Recipient</div><div className="font-bold mt-1 break-all">{inspectItem.recipient || '—'}</div></div>
            <div className="erp-card p-2.5"><div className="erp-fg-neutral">User</div><div className="font-bold mt-1">{inspectItem.createdBy || '—'}</div></div>
          </div>
          {inspectItem.errorMessage ? (
            <div className="erp-card p-3 erp-tone-danger">
              <div className="font-bold mb-1">Error Details</div>
              <pre className="whitespace-pre-wrap erp-mono m-0">{inspectItem.errorMessage}</pre>
            </div>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            {getRenderableType(inspectItem) || getTemplateModule(inspectItem) ? (
              <ErpButton size="sm" roleVariant="secondary" icon="export" onClick={() => { void handleDownloadCopy(inspectItem); }}>
                Download Copy
              </ErpButton>
            ) : null}
            {(inspectItem.channel ?? '').toUpperCase() === 'EMAIL' || (inspectItem.channel ?? '').toUpperCase() === 'WHATSAPP' || Boolean(getRenderableType(inspectItem)) ? (
              <ErpButton
                size="sm"
                roleVariant="comms"
                icon={(inspectItem.channel ?? '').toUpperCase() === 'WHATSAPP' ? 'whatsapp' : 'email'}
                onClick={() => {
                  openDeepLink({
                    moduleKey: getRenderableType(inspectItem) || inspectItem.entityType || 'COMMUNICATION',
                    reference: inspectItem.documentRef || inspectItem.recipient || '',
                    recordId: inspectItem.entityId ?? undefined,
                    source: 'Downloads Center',
                  });
                  setInspectItem(null);
                }}
              >
                {(inspectItem.channel ?? '').toUpperCase() === 'WHATSAPP' ? 'Retry Send WhatsApp' : 'Retry Send Email'}
              </ErpButton>
            ) : null}
            {inspectItem.documentRef ? (
              <ErpButton size="sm" roleVariant="primary" icon="link" onClick={() => { openDeepLink({ reference: inspectItem.documentRef, moduleKey: inspectItem.entityType || inspectItem.moduleName, source: 'Downloads Center' }); setInspectItem(null); }}>
                Open Linked Record
              </ErpButton>
            ) : null}
            <ErpButton size="sm" roleVariant="ghost" onClick={() => setInspectItem(null)}>Close</ErpButton>
          </div>
        </div>
      ) : null}
    </ModalFrame>
    </>
  );
}
