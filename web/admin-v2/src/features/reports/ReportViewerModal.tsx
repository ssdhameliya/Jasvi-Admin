import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import {
  ErpButton,
  ErpDatePicker,
  ErpInput,
  ErpSelect,
  FormField,
  StatusBadge,
} from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { ExportMenu } from '../../components/erp/ExportMenu';
import { QuickDatePresetsBar } from '../../components/erp/FilterBars';
import { KpiCardRow, type KpiCardItem } from '../../components/erp/KpiCardRow';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { useToast } from '../../components/erp/ToastProvider';
import { apiRequest } from '../../core/api/httpClient';
import { formatInr, resolveDatePreset, todayBusinessIso, type QuickDatePreset } from '../../core/clock/businessClock';
import { triggerCsvDownload, triggerXlsxDownload } from '../../core/export/exportCsv';
import { openPrintableRegisterPdf, recordDownloadTransfer } from '../../core/export/exportRegister';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import { useSettings } from '../../core/settings/settingsStore';

export interface ReportDefinitionDto {
  id: string;
  category: string;
  title: string;
  description: string;
  groupByOptions: string[];
  supportedFilters: string[];
}

export interface ReportFiltersDto {
  parties?: string[];
  customers?: string[];
  suppliers?: string[];
  items?: string[];
  salespeople?: string[];
  documentStatuses?: string[];
  paymentStatuses?: string[];
  returnStatuses?: string[];
  gstRates?: string[];
  warehouses?: string[];
  bankStatuses?: string[];
}

export interface ReportColumnDto {
  key: string;
  label: string;
  type: string;
  defaultVisible: boolean;
  numeric: boolean;
  preferredWidth: number;
}

export interface ReportMetricDto {
  key: string;
  label: string;
  value: number;
  format: string;
  note?: string;
}

export interface ReportRowDto {
  rowKey: string;
  values: string[];
  groupKey?: string;
  targetFxml?: string;
  targetId?: number;
  referenceNo?: string;
}

export interface ReportResultDto {
  reportId: string;
  title: string;
  description: string;
  periodFrom?: string;
  periodTo?: string;
  metrics?: ReportMetricDto[];
  columns?: ReportColumnDto[];
  rows?: ReportRowDto[];
  totalRows?: number;
  page?: number;
  size?: number;
  totalPages?: number;
  groupByOptions?: string[];
  totals?: Record<string, string>;
  generatedAt?: string;
  generatedBy?: string;
}

function formatMetric(m: ReportMetricDto): string {
  const f = (m.format ?? '').toUpperCase();
  if (f.includes('CURRENCY') || f.includes('MONEY') || f.includes('INR')) return formatInr(m.value ?? 0);
  if (f.includes('PERCENT') || f.includes('PCT')) return `${Number(m.value ?? 0).toFixed(2)}%`;
  if (f.includes('INT') || f.includes('COUNT')) return String(Math.round(m.value ?? 0));
  return Number(m.value ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

/**
 * 1:1 Web port of Jasvi-Desktop ReportViewer.fxml wired to /api/reporting/run.
 */
export function ReportViewerModal({
  open,
  definition,
  filters,
  onClose,
}: {
  open: boolean;
  definition: ReportDefinitionDto | null;
  filters?: ReportFiltersDto;
  onClose: () => void;
}) {
  const { pushToast } = useToast();
  const { state: settings } = useSettings();
  const { openDeepLink } = useDeepLink();

  const [preset, setPreset] = useState<QuickDatePreset>('THIS_FY');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [search, setSearch] = useState('');
  const [party, setParty] = useState('');
  const [item, setItem] = useState('');
  const [salesperson, setSalesperson] = useState('');
  const [documentStatus, setDocumentStatus] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('');
  const [returnStatus, setReturnStatus] = useState('');
  const [gstRate, setGstRate] = useState('');
  const [warehouse, setWarehouse] = useState('');
  const [bankStatus, setBankStatus] = useState('');
  const [groupBy, setGroupBy] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    if (!open || !definition) return;
    const range = resolveDatePreset('THIS_FY');
    setPreset('THIS_FY');
    setFromDate(range.from ?? '');
    setToDate(range.to ?? '');
    setSearch('');
    setParty('');
    setItem('');
    setSalesperson('');
    setDocumentStatus('');
    setPaymentStatus('');
    setReturnStatus('');
    setGstRate('');
    setWarehouse('');
    setBankStatus('');
    setGroupBy(definition.groupByOptions?.[0] ?? '');
    setPage(1);
  }, [open, definition]);

  const supported = useMemo(
    () => new Set((definition?.supportedFilters ?? []).map((f) => f.toUpperCase())),
    [definition?.supportedFilters]
  );
  const hasFilter = (key: string) => supported.size === 0 || supported.has(key.toUpperCase());

  const runQ = useQuery({
    queryKey: [
      'reporting',
      'run',
      definition?.id,
      fromDate,
      toDate,
      search,
      party,
      item,
      salesperson,
      documentStatus,
      paymentStatus,
      returnStatus,
      gstRate,
      warehouse,
      bankStatus,
      groupBy,
      page,
    ],
    enabled: open && Boolean(definition?.id),
    queryFn: async ({ signal }) =>
      (
        await apiRequest<ReportResultDto>('/api/reporting/run', {
          method: 'POST',
          signal,
          body: {
            reportId: definition?.id,
            from: fromDate || undefined,
            to: toDate || undefined,
            search: search.trim() || undefined,
            party: party || undefined,
            item: item || undefined,
            salesperson: salesperson || undefined,
            documentStatus: documentStatus || undefined,
            paymentStatus: paymentStatus || undefined,
            returnStatus: returnStatus || undefined,
            gstRate: gstRate || undefined,
            warehouse: warehouse || undefined,
            bankStatus: bankStatus || undefined,
            groupBy: groupBy || undefined,
            page: Math.max(0, page - 1),
            size: 50,
          },
        })
      ).data,
  });

  const result = runQ.data;
  const cols = useMemo(() => (result?.columns ?? []).filter((c) => c.defaultVisible !== false), [result?.columns]);
  const allCols = useMemo(() => result?.columns ?? [], [result?.columns]);
  const activeCols = cols.length > 0 ? cols : allCols;

  const colIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    allCols.forEach((c, idx) => map.set(c.key, idx));
    return map;
  }, [allCols]);

  const tableColumns = useMemo<ColumnDef<ReportRowDto & { id: string }>[]>(
    () =>
      activeCols.map((c) => {
        const idx = colIndexMap.get(c.key) ?? 0;
        return {
          id: c.key,
          header: c.label,
          cell: ({ row }) => {
            const raw = row.original.values?.[idx] ?? '—';
            return c.numeric ? <span className="erp-mono font-semibold">{raw}</span> : <span>{raw}</span>;
          },
          meta: c.numeric ? { align: 'right' as const } : undefined,
        };
      }),
    [activeCols, colIndexMap]
  );

  const tableRows = useMemo(
    () => (result?.rows ?? []).map((r, i) => ({ ...r, id: r.rowKey || `row-${i}` })),
    [result?.rows]
  );

  const tones = ['primary', 'success', 'warning', 'info', 'purple', 'orange'] as const;
  const kpis: KpiCardItem[] = (result?.metrics ?? []).slice(0, 6).map((m, idx) => ({
    id: m.key || `m-${idx}`,
    label: m.label,
    value: formatMetric(m),
    icon: idx % 2 === 0 ? 'statement' : 'amount',
    tone: tones[idx % 6] ?? 'primary',
    sublabel: m.note,
  }));

  const exportRows = () =>
    (result?.rows ?? []).map((r) => activeCols.map((c) => r.values?.[colIndexMap.get(c.key) ?? 0] ?? ''));
  const exportHeaders = () => activeCols.map((c) => c.label);

  const handleExportCsv = () => {
    if (!definition) return;
    const fileName = `${definition.id}-${todayBusinessIso()}.csv`;
    triggerCsvDownload(fileName, exportHeaders(), exportRows());
    recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'CSV', moduleName: 'REPORTS', fileName, status: 'COMPLETED' });
    pushToast({ tone: 'success', title: 'Report CSV Exported', body: fileName });
  };

  const handleExportXlsx = () => {
    if (!definition) return;
    const fileName = `${definition.id}-${todayBusinessIso()}.xlsx`;
    triggerXlsxDownload(fileName, definition.title.slice(0, 28), exportHeaders(), exportRows());
    recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'XLSX', moduleName: 'REPORTS', fileName, status: 'COMPLETED' });
    pushToast({ tone: 'success', title: 'Report Excel Exported', body: fileName });
  };

  const handleExportPdf = () => {
    if (!definition) return;
    openPrintableRegisterPdf({
      title: definition.title,
      companyName: settings.companyName,
      subtitle: `${fromDate || 'All'} to ${toDate || 'Today'}`,
      headers: exportHeaders(),
      rows: exportRows(),
      moduleName: 'REPORTS',
    });
  };

  const totalsEntries = Object.entries(result?.totals ?? {});

  return (
    <ModalFrame
      open={open}
      size="workspace"
      tone="report"
      kicker={definition?.category ? definition.category.toUpperCase() : 'REPORT VIEWER'}
      icon="statement"
      title={definition?.title ?? 'Report Viewer'}
      subtitle={definition?.description}
      onClose={onClose}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2 w-full">
          <div className="text-xs erp-fg-neutral">
            {result?.generatedAt ? `Generated ${result.generatedAt}${result.generatedBy ? ` by ${result.generatedBy}` : ''}` : 'Run filters dynamically to inspect live data'}
          </div>
          <div className="flex flex-wrap gap-2">
            <ExportMenu onExportExcel={handleExportXlsx} onExportCsv={handleExportCsv} onExportPdf={handleExportPdf} disabled={tableRows.length === 0} />
            <ErpButton size="sm" roleVariant="secondary" icon="export" disabled={tableRows.length === 0} onClick={handleExportCsv}>
              CSV
            </ErpButton>
            <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void runQ.refetch()}>
              Refresh
            </ErpButton>
            <ErpButton size="sm" roleVariant="ghost" onClick={onClose}>
              Close
            </ErpButton>
          </div>
        </div>
      }
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <QuickDatePresetsBar
            value={preset}
            onChange={(p) => {
              const r = resolveDatePreset(p);
              setPreset(p);
              setFromDate(r.from ?? '');
              setToDate(r.to ?? '');
              setPage(1);
            }}
          />
          <div className="flex flex-wrap gap-2">
            <ErpDatePicker value={fromDate} onChange={(v) => { setFromDate(v); setPage(1); }} />
            <ErpDatePicker value={toDate} onChange={(v) => { setToDate(v); setPage(1); }} />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
          <FormField label="Search" htmlFor="rv-q">
            <ErpInput id="rv-q" placeholder="Search rows, reference..." value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
          </FormField>
          {hasFilter('PARTY') || hasFilter('CUSTOMER') || hasFilter('SUPPLIER') ? (
            <FormField label="Party" htmlFor="rv-party">
              <ErpSelect id="rv-party" value={party} onChange={(e) => { setParty(e.target.value); setPage(1); }}>
                <option value="">All Parties</option>
                {(filters?.parties ?? filters?.customers ?? filters?.suppliers ?? []).map((v) => <option key={v} value={v}>{v}</option>)}
              </ErpSelect>
            </FormField>
          ) : null}
          {hasFilter('ITEM') && (filters?.items?.length ?? 0) > 0 ? (
            <FormField label="Item" htmlFor="rv-item">
              <ErpSelect id="rv-item" value={item} onChange={(e) => { setItem(e.target.value); setPage(1); }}>
                <option value="">All Items</option>
                {(filters?.items ?? []).map((v) => <option key={v} value={v}>{v}</option>)}
              </ErpSelect>
            </FormField>
          ) : null}
          {hasFilter('SALESPERSON') && (filters?.salespeople?.length ?? 0) > 0 ? (
            <FormField label="Salesperson" htmlFor="rv-sp">
              <ErpSelect id="rv-sp" value={salesperson} onChange={(e) => { setSalesperson(e.target.value); setPage(1); }}>
                <option value="">All Salespeople</option>
                {(filters?.salespeople ?? []).map((v) => <option key={v} value={v}>{v}</option>)}
              </ErpSelect>
            </FormField>
          ) : null}
          {hasFilter('DOCUMENT_STATUS') && (filters?.documentStatuses?.length ?? 0) > 0 ? (
            <FormField label="Document Status" htmlFor="rv-ds">
              <ErpSelect id="rv-ds" value={documentStatus} onChange={(e) => { setDocumentStatus(e.target.value); setPage(1); }}>
                <option value="">All Document Statuses</option>
                {(filters?.documentStatuses ?? []).map((v) => <option key={v} value={v}>{v}</option>)}
              </ErpSelect>
            </FormField>
          ) : null}
          {hasFilter('PAYMENT_STATUS') && (filters?.paymentStatuses?.length ?? 0) > 0 ? (
            <FormField label="Payment Status" htmlFor="rv-ps">
              <ErpSelect id="rv-ps" value={paymentStatus} onChange={(e) => { setPaymentStatus(e.target.value); setPage(1); }}>
                <option value="">All Payment Statuses</option>
                {(filters?.paymentStatuses ?? []).map((v) => <option key={v} value={v}>{v}</option>)}
              </ErpSelect>
            </FormField>
          ) : null}
          {hasFilter('RETURN_STATUS') && (filters?.returnStatuses?.length ?? 0) > 0 ? (
            <FormField label="Return Status" htmlFor="rv-rs">
              <ErpSelect id="rv-rs" value={returnStatus} onChange={(e) => { setReturnStatus(e.target.value); setPage(1); }}>
                <option value="">All Return Statuses</option>
                {(filters?.returnStatuses ?? []).map((v) => <option key={v} value={v}>{v}</option>)}
              </ErpSelect>
            </FormField>
          ) : null}
          {hasFilter('GST_RATE') && (filters?.gstRates?.length ?? 0) > 0 ? (
            <FormField label="GST Rate" htmlFor="rv-gst">
              <ErpSelect id="rv-gst" value={gstRate} onChange={(e) => { setGstRate(e.target.value); setPage(1); }}>
                <option value="">All GST Rates</option>
                {(filters?.gstRates ?? []).map((v) => <option key={v} value={v}>{v}%</option>)}
              </ErpSelect>
            </FormField>
          ) : null}
          {hasFilter('WAREHOUSE') && (filters?.warehouses?.length ?? 0) > 0 ? (
            <FormField label="Godown" htmlFor="rv-wh">
              <ErpSelect id="rv-wh" value={warehouse} onChange={(e) => { setWarehouse(e.target.value); setPage(1); }}>
                <option value="">All Godowns</option>
                {(filters?.warehouses ?? []).map((v) => <option key={v} value={v}>{v}</option>)}
              </ErpSelect>
            </FormField>
          ) : null}
          {hasFilter('BANK_STATUS') && (filters?.bankStatuses?.length ?? 0) > 0 ? (
            <FormField label="Bank Status" htmlFor="rv-bs">
              <ErpSelect id="rv-bs" value={bankStatus} onChange={(e) => { setBankStatus(e.target.value); setPage(1); }}>
                <option value="">All Bank Statuses</option>
                {(filters?.bankStatuses ?? []).map((v) => <option key={v} value={v}>{v}</option>)}
              </ErpSelect>
            </FormField>
          ) : null}
          {(definition?.groupByOptions?.length ?? 0) > 0 ? (
            <FormField label="Group By" htmlFor="rv-gb">
              <ErpSelect id="rv-gb" value={groupBy} onChange={(e) => { setGroupBy(e.target.value); setPage(1); }}>
                <option value="">No Grouping</option>
                {(definition?.groupByOptions ?? []).map((g) => <option key={g} value={g}>{g}</option>)}
              </ErpSelect>
            </FormField>
          ) : null}
        </div>

        {kpis.length > 0 ? <KpiCardRow items={kpis} /> : null}

        {runQ.isError ? (
          <div className="erp-card p-3 erp-tone-danger text-xs">
            Failed to run report: {runQ.error instanceof Error ? runQ.error.message : 'Error'}
          </div>
        ) : null}

        <ErpDataTable
          data={tableRows}
          columns={tableColumns}
          isLoading={runQ.isLoading}
          page={page}
          pageSize={50}
          totalRows={result?.totalRows ?? tableRows.length}
          onPageChange={setPage}
          hideCsvButton
          onRowClick={(r) => {
            if (r.referenceNo) {
              openDeepLink({
                moduleKey: r.targetFxml || undefined,
                reference: r.referenceNo,
                source: definition?.title ?? 'Report Viewer',
              });
            }
          }}
          emptyMessage="No report rows match the selected filters."
        />

        {totalsEntries.length > 0 ? (
          <div className="erp-card p-2.5 flex flex-wrap gap-3 text-xs">
            <StatusBadge status="Totals" tone="primary" />
            {totalsEntries.map(([k, v]) => (
              <span key={k}>
                <span className="erp-fg-neutral">{k}:</span> <strong className="erp-mono">{v}</strong>
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </ModalFrame>
  );
}
