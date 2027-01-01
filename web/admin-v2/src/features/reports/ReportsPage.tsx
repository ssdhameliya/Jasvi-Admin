import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu, type ActionMenuItem } from '../../components/erp/ActionMenu';
import { ErpButton, ErpInput, ErpSelect, StatusBadge } from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { KpiCardRow, type KpiCardItem } from '../../components/erp/KpiCardRow';
import { useToast } from '../../components/erp/ToastProvider';
import { useAppDialog } from '../../components/erp/dialogs/AppDialogProvider';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { RegisterPageTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import { useAuth } from '../../core/auth/permissions';
import {
  ReportViewerModal,
  type ReportDefinitionDto,
  type ReportFiltersDto,
} from './ReportViewerModal';

interface ScheduleRowDto {
  id: number;
  name: string;
  savedReport?: string;
  reportTitle?: string;
  frequency?: string;
  time?: string;
  format?: string;
  delivery?: string;
  recipients?: string;
  nextRun?: string;
  lastRun?: string;
  status?: string;
  lastStatus?: string;
  lastError?: string;
  rowVersion: number;
}

interface SchedulePageDto {
  schedules: ScheduleRowDto[];
  summary?: {
    activeSchedules?: number;
    nextRun?: string;
    nextSchedule?: string;
    reportsThisMonth?: number;
    failuresLast30Days?: number;
  };
}

interface RunHistoryDto {
  id: number;
  startedAt?: string;
  finishedAt?: string;
  status?: string;
  reportTitle?: string;
  format?: string;
  rowCount?: number;
  error?: string;
  triggeredBy?: string;
}

/**
 * 1:1 Web port of Jasvi-Desktop Reports.fxml wired to /api/reporting and /api/reporting/schedules.
 */
export function ReportsPage() {
  const [tab, setTab] = useState<'CATALOG' | 'SCHEDULES'>('CATALOG');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [activeReport, setActiveReport] = useState<ReportDefinitionDto | null>(null);
  const [historySchedule, setHistorySchedule] = useState<ScheduleRowDto | null>(null);

  const { pushToast } = useToast();
  const appDialog = useAppDialog();
  const qc = useQueryClient();
  const { isAdmin, hasPermission } = useAuth();
  const { pending, consumeForView } = useDeepLink();

  useEffect(() => {
    const dl = consumeForView('reports');
    if (!dl?.reference) return;
    setTab('CATALOG');
    setSearch(dl.reference);
  }, [pending, consumeForView]);
  const canEdit = isAdmin || hasPermission('REPORTS.EDIT');
  const canCreate = isAdmin || hasPermission('REPORTS.CREATE');
  const canDelete = isAdmin || hasPermission('REPORTS.DELETE');
  const canExport = isAdmin || hasPermission('REPORTS.EXPORT');

  const defsQ = useQuery({
    queryKey: ['reporting', 'definitions'],
    queryFn: async ({ signal }) => (await apiRequest<ReportDefinitionDto[]>('/api/reporting/definitions', { signal })).data ?? [],
  });

  const filtersQ = useQuery({
    queryKey: ['reporting', 'filters'],
    queryFn: async ({ signal }) => (await apiRequest<ReportFiltersDto>('/api/reporting/filters', { signal })).data,
  });

  const schedQ = useQuery({
    queryKey: ['reporting', 'schedules'],
    enabled: tab === 'SCHEDULES',
    queryFn: async ({ signal }) => (await apiRequest<SchedulePageDto>('/api/reporting/schedules', { signal })).data,
  });

  const historyQ = useQuery({
    queryKey: ['reporting', 'schedules', 'history', historySchedule?.id],
    enabled: Boolean(historySchedule?.id),
    queryFn: async ({ signal }) =>
      (await apiRequest<RunHistoryDto[]>(`/api/reporting/schedules/${historySchedule?.id}/history`, { signal })).data ?? [],
  });

  const schedMut = useMutation({
    mutationFn: async ({ url, method }: { url: string; method: 'POST' | 'DELETE' }) =>
      apiRequest<{ success?: boolean; message?: string }>(url, { method }),
    onSuccess: (res) => {
      pushToast({ tone: 'success', title: 'Schedule Updated', body: res.data?.message });
      void qc.invalidateQueries({ queryKey: ['reporting', 'schedules'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Schedule Action Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const definitions = useMemo(() => defsQ.data ?? [], [defsQ.data]);
  const categories = useMemo(
    () => Array.from(new Set(definitions.map((d) => d.category).filter(Boolean))).sort(),
    [definitions]
  );

  const filteredDefs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return definitions.filter((d) => {
      if (category && d.category !== category) return false;
      if (!q) return true;
      return `${d.title} ${d.description} ${d.category} ${d.id}`.toLowerCase().includes(q);
    });
  }, [definitions, category, search]);

  const schedules = schedQ.data?.schedules ?? [];
  const summary = schedQ.data?.summary;

  const catalogKpis: KpiCardItem[] = [
    { id: 'tot', label: 'Available Reports', value: String(definitions.length), icon: 'statement', tone: 'primary', sublabel: 'Live server definitions' },
    { id: 'cat', label: 'Categories', value: String(categories.length), icon: 'folder', tone: 'purple', sublabel: 'Functional modules' },
    { id: 'flt', label: 'Filtered', value: String(filteredDefs.length), icon: 'filter', tone: 'info', sublabel: 'Matching search' },
    { id: 'act', label: 'Active Schedules', value: String(summary?.activeSchedules ?? 0), icon: 'clock', tone: 'success', sublabel: summary?.nextRun ? `Next: ${summary.nextRun}` : 'Open Scheduled tab' },
  ];

  const scheduleKpis: KpiCardItem[] = [
    { id: 'sa', label: 'Active Schedules', value: String(summary?.activeSchedules ?? 0), icon: 'clock', tone: 'primary' },
    { id: 'sm', label: 'Reports This Month', value: String(summary?.reportsThisMonth ?? 0), icon: 'statement', tone: 'success' },
    { id: 'sf', label: 'Failures (30d)', value: String(summary?.failuresLast30Days ?? 0), icon: 'warning', tone: (summary?.failuresLast30Days ?? 0) > 0 ? 'danger' : 'teal' },
    { id: 'sn', label: 'Next Scheduled Run', value: summary?.nextRun || '—', icon: 'calendar', tone: 'info', sublabel: summary?.nextSchedule },
  ];

  const catalogCols = useMemo<ColumnDef<ReportDefinitionDto>[]>(
    () => [
      { accessorKey: 'category', header: 'Category', cell: ({ row }) => <StatusBadge status={row.original.category || 'GENERAL'} tone="indigo" /> },
      {
        accessorKey: 'title',
        header: 'Report Name',
        cell: ({ row }) => (
          <ErpButton size="sm" roleVariant="ghost" onClick={() => setActiveReport(row.original)}>
            <span className="font-bold erp-fg-primary">{row.original.title}</span>
          </ErpButton>
        ),
      },
      { accessorKey: 'description', header: 'Description' },
      { id: 'filters', header: 'Supported Filters', cell: ({ row }) => <span className="text-xs erp-fg-neutral">{(row.original.supportedFilters ?? []).length} filters</span>, meta: { align: 'center' } },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => (
          <ErpButton size="sm" roleVariant="primary" icon="view" onClick={() => setActiveReport(row.original)}>
            Run Report
          </ErpButton>
        ),
        meta: { align: 'center' },
      },
    ],
    []
  );

  const scheduleCols = useMemo<ColumnDef<ScheduleRowDto>[]>(
    () => [
      { accessorKey: 'name', header: 'Schedule Name', cell: ({ row }) => <span className="font-bold erp-fg-primary">{row.original.name}</span> },
      { accessorKey: 'reportTitle', header: 'Report' },
      { accessorKey: 'frequency', header: 'Frequency', cell: ({ row }) => <StatusBadge status={`${row.original.frequency ?? ''} ${row.original.time ?? ''}`.trim()} tone="info" /> },
      { accessorKey: 'format', header: 'Format', cell: ({ row }) => <span className="erp-mono">{row.original.format || '—'}</span>, meta: { align: 'center' } },
      { accessorKey: 'nextRun', header: 'Next Run' },
      { accessorKey: 'lastRun', header: 'Last Run' },
      { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'ACTIVE'} />, meta: { align: 'center' } },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => {
          const r = row.original;
          const paused = (r.status ?? '').toUpperCase().includes('PAUSE');
          const items: ActionMenuItem[] = [
            { id: 'hist', label: 'Run History', icon: 'audit', onSelect: () => setHistorySchedule(r) },
            ...(canEdit && canExport ? [{ id: 'run', label: 'Run Now', icon: 'approve' as const, onSelect: () => schedMut.mutate({ url: `/api/reporting/schedules/${r.id}/run`, method: 'POST' }) }] : []),
            ...(canEdit ? [{
              id: 'toggle',
              label: paused ? 'Resume Schedule' : 'Pause Schedule',
              icon: paused ? 'refresh' as const : 'clock' as const,
              onSelect: () => schedMut.mutate({ url: `/api/reporting/schedules/${r.id}/${paused ? 'resume' : 'pause'}?rowVersion=${r.rowVersion}`, method: 'POST' }),
            }] : []),
            ...(canCreate && canExport ? [{ id: 'dup', label: 'Duplicate Schedule', icon: 'duplicate' as const, onSelect: () => schedMut.mutate({ url: `/api/reporting/schedules/${r.id}/duplicate`, method: 'POST' }) }] : []),
            ...(canDelete ? [{
              id: 'del',
              label: 'Delete Schedule',
              icon: 'delete' as const,
              dividerBefore: true,
              onSelect: () => {
                void appDialog.confirm({
                  title: 'Delete Report Schedule',
                  message: `Delete schedule "${r.name}"?`,
                  tone: 'delete',
                  confirmLabel: 'Delete',
                }).then((ok) => {
                  if (ok) schedMut.mutate({ url: `/api/reporting/schedules/${r.id}?rowVersion=${r.rowVersion}`, method: 'DELETE' });
                });
              },
            }] : []),
          ];
          return <ActionMenu items={items} />;
        },
        meta: { align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canEdit, canCreate, canDelete, canExport]
  );

  return (
    <>
      <RegisterPageTemplate
        title="Reports & Analytics Hub"
        subtitle="Run live operational, GST, inventory, and financial reports or manage automated schedules"
        icon="statement"
        actions={
          <div className="flex flex-wrap gap-2">
            <ErpButton size="sm" roleVariant={tab === 'CATALOG' ? 'primary' : 'secondary'} icon="statement" onClick={() => setTab('CATALOG')}>
              Report Catalog ({definitions.length})
            </ErpButton>
            <ErpButton size="sm" roleVariant={tab === 'SCHEDULES' ? 'primary' : 'secondary'} icon="clock" onClick={() => setTab('SCHEDULES')}>
              Scheduled Reports
            </ErpButton>
            <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => { void defsQ.refetch(); if (tab === 'SCHEDULES') void schedQ.refetch(); }}>
              Refresh
            </ErpButton>
          </div>
        }
        kpis={<KpiCardRow items={tab === 'CATALOG' ? catalogKpis : scheduleKpis} />}
        filters={
          tab === 'CATALOG' ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <ErpInput placeholder="Search report name, description, module..." value={search} onChange={(e) => setSearch(e.target.value)} />
              <ErpSelect value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="">All Categories</option>
                {categories.map((c) => <option key={c} value={c}>{c}</option>)}
              </ErpSelect>
              <ErpButton size="sm" roleVariant="ghost" icon="cancel" onClick={() => { setSearch(''); setCategory(''); }}>
                Reset
              </ErpButton>
            </div>
          ) : undefined
        }
        table={
          tab === 'CATALOG' ? (
            <ErpDataTable
              data={filteredDefs}
              columns={catalogCols}
              isLoading={defsQ.isLoading}
              onRowClick={(r) => setActiveReport(r)}
              emptyMessage={defsQ.isError ? 'Failed to load report definitions.' : 'No reports match your filter.'}
            />
          ) : (
            <ErpDataTable
              data={schedules}
              columns={scheduleCols}
              isLoading={schedQ.isLoading}
              emptyMessage="No scheduled reports configured."
            />
          )
        }
      />

      <ReportViewerModal
        open={Boolean(activeReport)}
        definition={activeReport}
        filters={filtersQ.data}
        onClose={() => setActiveReport(null)}
      />

      <ModalFrame
        open={Boolean(historySchedule)}
        size="lg"
        tone="report"
        kicker="EXECUTION HISTORY"
        icon="audit"
        title={`Run History — ${historySchedule?.name ?? ''}`}
        onClose={() => setHistorySchedule(null)}
      >
        <ErpDataTable
          data={historyQ.data ?? []}
          isLoading={historyQ.isLoading}
          hideCsvButton
          columns={[
            { accessorKey: 'startedAt', header: 'Started' },
            { accessorKey: 'finishedAt', header: 'Finished' },
            { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? '—'} />, meta: { align: 'center' } },
            { accessorKey: 'format', header: 'Format', meta: { align: 'center' } },
            { accessorKey: 'rowCount', header: 'Rows', meta: { align: 'right' } },
            { accessorKey: 'triggeredBy', header: 'By' },
            { accessorKey: 'error', header: 'Error', cell: ({ row }) => row.original.error || '—' },
          ]}
          emptyMessage="No execution history recorded yet."
        />
      </ModalFrame>
    </>
  );
}
