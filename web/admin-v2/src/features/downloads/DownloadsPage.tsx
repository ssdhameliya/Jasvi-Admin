import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu, type ActionMenuItem } from '../../components/erp/ActionMenu';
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
import { RegisterPageTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import {
  formatBusinessDate,
  formatBusinessDateTime,
  resolveDatePreset,
  type QuickDatePreset,
} from '../../core/clock/businessClock';
import { triggerCsvDownload } from '../../core/export/exportCsv';
import { openPrintableRegisterPdf } from '../../core/export/exportRegister';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import { useSettings } from '../../core/settings/settingsStore';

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

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { openDeepLink } = useDeepLink();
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
  const kpis: KpiCardItem[] = [
    { id: 'all', label: 'All Transfers', value: String(m?.totalTransfers ?? filtered.length), icon: 'export', tone: 'primary', sublabel: 'Exports, imports & sent files' },
    { id: 'ok', label: 'Completed', value: String(m?.completedCount ?? 0), icon: 'approve', tone: 'success', sublabel: 'Generated & delivered files' },
    { id: 'fail', label: 'Failed / Retry', value: String(m?.failedCount ?? 0), icon: 'warning', tone: 'danger', sublabel: 'Transfers needing attention' },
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
        cell: ({ row }) => (
          <div className="space-y-0.5">
            <div className="font-bold">{row.original.fileName || row.original.documentRef || '—'}</div>
            {row.original.documentRef ? <div className="erp-mono erp-fg-primary text-xs">{row.original.documentRef}</div> : null}
          </div>
        ),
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
          const items: ActionMenuItem[] = [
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

  const exportLogCsv = () =>
    triggerCsvDownload(
      'downloads-transfer-log.csv',
      ['Date & Time', 'Category', 'Format', 'File Name', 'Document Ref', 'Module', 'Channel', 'Recipient', 'Size', 'Status', 'Retries', 'User', 'Error'],
      filtered.map((r) => [
        formatBusinessDateTime(r.createdAt),
        r.category,
        r.fileFormat,
        r.fileName,
        r.documentRef,
        r.moduleName,
        r.channel,
        r.recipient,
        formatBytes(r.fileSizeBytes),
        r.status,
        r.retryCount ?? 0,
        r.createdBy,
        r.errorMessage,
      ])
    );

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
    <RegisterPageTemplate
      title="Downloads & Transfer Center"
      subtitle="Open, inspect and track all exported files, imports, templates, Email PDFs/Excels & WhatsApp documents"
      icon="export"
      actions={
        <div className="flex flex-wrap gap-2">
          <ErpButton roleVariant="export" size="sm" icon="excel" onClick={exportLogCsv}>Export Log Excel</ErpButton>
          <ErpButton roleVariant="export" size="sm" icon="pdf" onClick={exportLogPdf}>Export Log PDF</ErpButton>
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
              <option value="EMAIL">EMAIL</option>
              <option value="WHATSAPP">WHATSAPP</option>
              <option value="TEMPLATE">TEMPLATE</option>
            </ErpSelect>
            <ErpSelect value={format} onChange={(e) => setFormat(e.target.value)}>
              <option value="">All Formats</option>
              <option value="PDF">PDF</option>
              <option value="XLSX">XLSX</option>
              <option value="CSV">CSV</option>
            </ErpSelect>
            <ErpSelect value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All Statuses</option>
              <option value="COMPLETED">COMPLETED</option>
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
      table={<ErpDataTable data={filtered} columns={columns} onExportCsv={exportLogCsv} emptyMessage={listQ.isLoading ? 'Loading transfers...' : 'No downloads or transfers logged yet.'} />}
    />
  );
}
