import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu } from '../../components/erp/ActionMenu';
import { ExportMenu } from '../../components/erp/ExportMenu';
import { ErpButton, ErpDatePicker, ErpInput, ErpSelect, ErpTextarea, FormField, StatusBadge } from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { KpiCardRow, type KpiCardItem } from '../../components/erp/KpiCardRow';
import { useToast } from '../../components/erp/ToastProvider';
import { DocumentInspectionModal, ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import { triggerCsvDownload, triggerXlsxDownload } from '../../core/export/exportCsv';
import { openPrintableRegisterPdf, recordDownloadTransfer } from '../../core/export/exportRegister';
import { RegisterPageTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import type { QuotationPageDto, QuoteDto, QuoteLineDto, WarehouseDto } from '../../core/api/salesTypes';
import { useAuth } from '../../core/auth/permissions';
import { formatBusinessDate, formatInr, monthsAgoBusinessIso, todayBusinessIso } from '../../core/clock/businessClock';
import { downloadOfficialDocument } from '../../core/documents/officialDocs';
import { useLookupValues } from '../../core/lookups/useLookups';
import { useSettings } from '../../core/settings/settingsStore';
import { QuotationEditorPage } from './QuotationEditorPage';
import { EmailDispatchModal, OfficialDocPreviewModal, WhatsappDispatchModal } from './components/SalesDialogs';

export function QuotationsPage() {
  const [page, setPage] = useState(1);
  const [fromDate, setFromDate] = useState(() => monthsAgoBusinessIso(6));
  const [toDate, setToDate] = useState(() => todayBusinessIso());
  const [q, setQ] = useState('');
  const [numberFilter, setNumberFilter] = useState('');
  const [customerFilter, setCustomerFilter] = useState('');
  const [validFilter, setValidFilter] = useState('');
  const [minAmount, setMinAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [salespersonFilter, setSalespersonFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [followUpFilter, setFollowUpFilter] = useState('');

  const [editorState, setEditorState] = useState<{ open: boolean; id?: number }>({ open: false });
  const [inspected, setInspected] = useState<QuoteDto | null>(null);
  const [followTarget, setFollowTarget] = useState<{ row: QuoteDto; date: string; notes: string } | null>(null);
  const [convertTarget, setConvertTarget] = useState<{ row: QuoteDto; warehouseId: string } | null>(null);
  const [confirmState, setConfirmState] = useState<{ title: string; message: string; onConfirm: () => void } | null>(null);
  const [previewNo, setPreviewNo] = useState<string | null>(null);
  const [emailRow, setEmailRow] = useState<QuoteDto | null>(null);
  const [waRow, setWaRow] = useState<QuoteDto | null>(null);

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { session, hasPermission, isAdmin } = useAuth();
  const { getSetting } = useSettings();
  const companyName = getSetting('company.name', '');
  const actor = session?.displayName || session?.username || 'System';

  const canCreate = isAdmin || hasPermission('QUOTATION.CREATE');
  const canEdit = isAdmin || hasPermission('QUOTATION.EDIT');
  const canExport = isAdmin || hasPermission('QUOTATION.EXPORT');
  const canDelete = isAdmin || hasPermission('QUOTATION.DELETE');
  const canEmail = isAdmin || hasPermission('QUOTATION.EMAIL') || hasPermission('COMMUNICATION.CREATE');
  const canWhatsapp = isAdmin || hasPermission('QUOTATION.WHATSAPP') || canEmail;
  const canConvert = isAdmin || (hasPermission('QUOTATION.CONVERT_SALE') && canEdit && hasPermission('SALES.CREATE'));
  const canDuplicate = isAdmin || (hasPermission('QUOTATION.DUPLICATE') && canCreate);
  const { openDeepLink, consumeForView } = useDeepLink();

  const sourcesQ = useLookupValues('QUOTATION_SOURCE');

  useEffect(() => {
    const target = consumeForView('quotations');
    if (!target || !target.reference) return;
    setNumberFilter(target.reference);
    setQ(target.reference);
    setDebouncedQ(target.reference);
    setPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [consumeForView]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);

  const query = useQuery({
    queryKey: ['quotations', page, debouncedQ, numberFilter, customerFilter, validFilter, minAmount, maxAmount, statusFilter, salespersonFilter, sourceFilter, followUpFilter, fromDate, toDate],
    enabled: !editorState.open,
    staleTime: 60_000,
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams({ page: String(Math.max(0, page - 1)), size: '25' });
      if (debouncedQ) p.set('q', debouncedQ);
      if (numberFilter.trim()) p.set('number', numberFilter.trim());
      if (customerFilter) p.set('customer', customerFilter);
      if (validFilter) p.set('valid', validFilter);
      if (minAmount.trim()) p.set('minAmount', minAmount.trim());
      if (maxAmount.trim()) p.set('maxAmount', maxAmount.trim());
      if (statusFilter) p.set('status', statusFilter);
      if (salespersonFilter) p.set('salesperson', salespersonFilter);
      if (sourceFilter) p.set('source', sourceFilter);
      if (followUpFilter) p.set('followUp', followUpFilter);
      if (fromDate) p.set('from', fromDate);
      if (toDate) p.set('to', toDate);
      return (await apiRequest<QuotationPageDto>(`/api/quotations/page?${p.toString()}`, { signal })).data;
    },
  });

  const quoteLinesQ = useQuery({
    queryKey: ['quotations', 'lines', inspected?.id],
    enabled: Boolean(inspected?.id),
    queryFn: async ({ signal }) =>
      (await apiRequest<QuoteLineDto[]>(`/api/quotations/${inspected?.id}/lines`, { signal })).data ?? [],
  });

  const whQ = useQuery({
    queryKey: ['inventory', 'warehouses'],
    enabled: Boolean(convertTarget),
    queryFn: async ({ signal }) => (await apiRequest<WarehouseDto[]>('/api/inventory/warehouses', { signal })).data ?? [],
  });

  const convertLinesQ = useQuery({
    queryKey: ['quotations', 'lines', convertTarget?.row.id],
    enabled: Boolean(convertTarget?.row.id),
    queryFn: async ({ signal }) =>
      (await apiRequest<QuoteLineDto[]>(`/api/quotations/${convertTarget?.row.id}/lines`, { signal })).data ?? [],
  });

  const convertStockQ = useQuery({
    queryKey: ['inventory', 'godown-stock'],
    enabled: Boolean(convertTarget),
    queryFn: async ({ signal }) =>
      (await apiRequest<{ warehouseId?: number; itemCode?: string; quantity?: number }[]>('/api/inventory/godown-stock', { signal })).data ?? [],
  });

  const whReadiness = (whId: number): string => {
    const qLines = convertLinesQ.data ?? [];
    if (qLines.length === 0) return '';
    const stock = convertStockQ.data ?? [];
    let ready = 0;
    for (const l of qLines) {
      const row = stock.find((s) => s.warehouseId === whId && (s.itemCode ?? '').toUpperCase() === (l.code ?? '').toUpperCase());
      if (Number(row?.quantity ?? 0) >= Number(l.quantity ?? 0)) ready += 1;
    }
    return ready === qLines.length ? ' — Stock Ready' : ` — ${ready}/${qLines.length} lines ready`;
  };

  const activeWarehouses = useMemo(() => (whQ.data ?? []).filter((w) => w.active !== false), [whQ.data]);

  useEffect(() => {
    if (convertTarget && !convertTarget.warehouseId && activeWarehouses.length > 0) {
      const def = activeWarehouses.find((w) => w.isDefault) ?? activeWarehouses[0];
      if (def) setConvertTarget((p) => (p ? { ...p, warehouseId: String(def.id) } : p));
    }
  }, [convertTarget, activeWarehouses]);

  const mut = useMutation({
    mutationFn: async ({ url, method, body }: { url: string; method: 'POST' | 'DELETE'; body?: unknown }) =>
      apiRequest<{ value?: string; message?: string }>(url, { method, body }),
    onSuccess: (res) => {
      pushToast({ tone: res.staged ? 'warning' : 'success', title: res.staged ? 'Staged (HTTP 202)' : 'Quotation Updated', body: res.data?.value ?? res.data?.message });
      setFollowTarget(null);
      setConvertTarget(null);
      void qc.invalidateQueries({ queryKey: ['quotations'] });
      void qc.invalidateQueries({ queryKey: ['operations', 'sales'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Action Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const markSentAfterDispatch = (row: QuoteDto, channel: 'EMAIL' | 'WHATSAPP') => {
    void apiRequest(`/api/quotations/${row.id}/sent?channel=${channel}&rowVersion=${row.rowVersion}`, { method: 'POST' })
      .catch(() => undefined)
      .finally(() => void qc.invalidateQueries({ queryKey: ['quotations'] }));
  };

  const m = query.data?.metrics;
  const totalCount = m?.totalCount ?? query.data?.totalRows ?? 0;
  const totalValue = m?.totalValue ?? query.data?.filteredAmount ?? 0;

  const kpis: KpiCardItem[] = [
    { id: 'tot', label: 'Total Value', value: formatInr(totalValue), icon: 'quotation', tone: 'primary', sublabel: `${totalCount} quotations` },
    { id: 'pend', label: 'Pending', value: formatInr(m?.pendingValue ?? 0), icon: 'clock', tone: 'warning', sublabel: `${m?.pendingCount ?? 0} open` },
    { id: 'acc', label: 'Accepted', value: formatInr(m?.acceptedValue ?? 0), icon: 'approve', tone: 'success', sublabel: `${m?.acceptedCount ?? 0} won` },
    { id: 'exp', label: 'Expired', value: formatInr(m?.expiredValue ?? 0), icon: 'cancel', tone: 'danger', sublabel: `${m?.expiredCount ?? 0} quotations` },
    { id: 'conv', label: 'Conversion Rate', value: `${Number(m?.conversionRate ?? 0).toFixed(1)}%`, icon: 'statement', tone: 'indigo', sublabel: `Accepted / ${totalCount} total` },
    { id: 'avg', label: 'Average Value', value: formatInr(m?.average ?? 0), icon: 'amount', tone: 'info', sublabel: 'All quotations' },
  ];

  // Exact 12-column 1:1 parity with Jasvi-Desktop Quotations.fxml
  const columns = useMemo<ColumnDef<QuoteDto>[]>(
    () => [
      { accessorKey: 'no', header: 'Quotation No.', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.no}</span>, meta: { widthPercent: 11 } },
      { accessorKey: 'date', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.date), meta: { widthPercent: 8 } },
      { accessorKey: 'customer', header: 'Customer', meta: { widthPercent: 14 } },
      { accessorKey: 'amount', header: 'Amount', cell: ({ row }) => <span className="erp-mono erp-fg-success font-bold">{formatInr(row.original.amount ?? 0)}</span>, meta: { widthPercent: 8, align: 'right' } },
      { accessorKey: 'valid', header: 'Valid Upto', cell: ({ row }) => formatBusinessDate(row.original.valid), meta: { widthPercent: 8 } },
      { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'DRAFT'} />, meta: { widthPercent: 7, align: 'center' } },
      { accessorKey: 'followUp', header: 'Follow Up', cell: ({ row }) => formatBusinessDate(row.original.followUp), meta: { widthPercent: 8 } },
      {
        accessorKey: 'sourceEnquiryNo',
        header: 'Enquiry Ref',
        cell: ({ row }) => row.original.sourceEnquiryNo ? (
          <ErpButton size="sm" roleVariant="ghost" onClick={() => openDeepLink({ moduleKey: 'ENQUIRY', reference: row.original.sourceEnquiryNo, source: 'Quotation Register' })}>
            <span className="erp-mono erp-fg-indigo">{row.original.sourceEnquiryNo}</span>
          </ErpButton>
        ) : '—',
        meta: { widthPercent: 8 },
      },
      {
        accessorKey: 'converted',
        header: 'Converted To',
        cell: ({ row }) => row.original.converted ? (
          <ErpButton size="sm" roleVariant="ghost" onClick={() => openDeepLink({ moduleKey: 'SALE', reference: row.original.converted, source: 'Quotation Register' })}>
            <span className="erp-mono erp-fg-primary">{row.original.converted}</span>
          </ErpButton>
        ) : '—',
        meta: { widthPercent: 9 },
      },
      { accessorKey: 'salesperson', header: 'Sales Person', meta: { widthPercent: 7 } },
      { accessorKey: 'createdBy', header: 'Created By', meta: { widthPercent: 6 } },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => {
          const r = row.original;
          const st = (r.status ?? '').toUpperCase();
          const isConverted = Boolean(r.converted);
          const canConvertRow = canConvert && !isConverted && st !== 'REJECTED' && st !== 'EXPIRED';
          const canDeleteRow = canDelete && !isConverted && st !== 'ACCEPTED';
          return (
            <ActionMenu
              items={[
                { id: 'view', label: 'View / Inspect', icon: 'view', onSelect: () => setInspected(r) },
                ...(canEdit && !isConverted ? [{ id: 'edit', label: 'Edit Quotation', icon: 'edit' as const, onSelect: () => setEditorState({ open: true, id: r.id }) }] : []),
                ...(canExport ? [
                  { id: 'pdf', label: 'View / Print PDF', icon: 'pdf' as const, dividerBefore: true, onSelect: () => setPreviewNo(r.no) },
                  { id: 'xlsx', label: 'Download Excel', icon: 'excel' as const, onSelect: () => void downloadOfficialDocument('QUOTATION', r.no, 'XLSX').catch((e) => pushToast({ tone: 'danger', title: 'Excel Failed', body: String(e) })) },
                ] : []),
                ...(canEmail ? [{ id: 'em', label: 'Send Email', icon: 'email' as const, dividerBefore: true, onSelect: () => setEmailRow(r) }] : []),
                ...(canWhatsapp ? [{ id: 'wa', label: 'Send WhatsApp', icon: 'whatsapp' as const, onSelect: () => setWaRow(r) }] : []),
                ...(canEdit && !isConverted ? [{ id: 'fu', label: 'Create Follow-Up', icon: 'clock' as const, dividerBefore: true, onSelect: () => setFollowTarget({ row: r, date: r.followUp || todayBusinessIso(1), notes: `Follow up for ${r.no}` }) }] : []),
                ...(canConvertRow ? [{ id: 'conv', label: 'Convert to Sale', icon: 'transfer' as const, onSelect: () => setConvertTarget({ row: r, warehouseId: '' }) }] : []),
                ...(canDuplicate ? [{ id: 'dup', label: 'Duplicate', icon: 'duplicate' as const, onSelect: () => setConfirmState({ title: 'Duplicate Quotation', message: `Duplicate ${r.no}?`, onConfirm: () => mut.mutate({ url: `/api/quotations/${r.id}/duplicate?user=${encodeURIComponent(actor)}`, method: 'POST' }) }) }] : []),
                ...(canDeleteRow ? [{
                  id: 'del',
                  label: 'Delete',
                  icon: 'delete' as const,
                  dividerBefore: true,
                  onSelect: () => setConfirmState({
                    title: 'Delete Quotation',
                    message: `Delete ${r.no}?`,
                    onConfirm: () => {
                      mut.mutate({ url: `/api/quotations/${r.id}?rowVersion=${r.rowVersion}`, method: 'DELETE' });
                      if (inspected?.id === r.id) setInspected(null);
                    },
                  }),
                }] : []),
              ]}
            />
          );
        },
        meta: { widthPercent: 6, align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canEdit, canExport, canEmail, canWhatsapp, canConvert, canDuplicate, canDelete, actor, inspected?.id]
  );

  if (editorState.open) {
    return <QuotationEditorPage quotationId={editorState.id} onDone={() => setEditorState({ open: false })} />;
  }

  return (
    <>
      <RegisterPageTemplate
        title="Quotation Register"
        subtitle="Manage all quotations, follow-ups, conversion and customer communication"
        icon="quotation"
        actions={
          <div className="flex flex-wrap gap-2">
            {canCreate ? <ErpButton roleVariant="create" size="sm" icon="create" onClick={() => setEditorState({ open: true })}>New Quotation</ErpButton> : null}
            {canExport ? (
              <ExportMenu
                onExportExcel={() => {
                  const headers = ['Quotation No.', 'Date', 'Customer', 'Amount', 'Valid Upto', 'Status', 'Follow Up', 'Enquiry Ref', 'Converted To', 'Sales Person', 'Created By'];
                  const rowsOut = (query.data?.rows ?? []).map((r) => [r.no, r.date ?? '', r.customer, Number(r.amount ?? 0), r.valid ?? '', r.status ?? '', r.followUp ?? '', r.sourceEnquiryNo ?? '', r.converted ?? '', r.salesperson ?? '', r.createdBy ?? '']);
                  triggerXlsxDownload('quotations-register.xlsx', 'Quotations', headers, rowsOut);
                  recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'XLSX', moduleName: 'QUOTATION', fileName: 'quotations-register.xlsx', status: 'COMPLETED' });
                }}
                onExportCsv={() => {
                  const headers = ['Quotation No.', 'Date', 'Customer', 'Amount', 'Valid Upto', 'Status', 'Follow Up', 'Enquiry Ref', 'Converted To', 'Sales Person', 'Created By'];
                  const rowsOut = (query.data?.rows ?? []).map((r) => [r.no, r.date ?? '', r.customer, String(r.amount ?? 0), r.valid ?? '', r.status ?? '', r.followUp ?? '', r.sourceEnquiryNo ?? '', r.converted ?? '', r.salesperson ?? '', r.createdBy ?? '']);
                  triggerCsvDownload('quotations-register.csv', headers, rowsOut);
                  recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'CSV', moduleName: 'QUOTATION', fileName: 'quotations-register.csv', status: 'COMPLETED' });
                }}
                onExportPdf={() => {
                  const headers = ['Quotation No.', 'Date', 'Customer', 'Amount (₹)', 'Valid Upto', 'Status', 'Follow Up', 'Enquiry Ref', 'Converted To', 'Sales Person'];
                  const rowsOut = (query.data?.rows ?? []).map((r) => [r.no, formatBusinessDate(r.date), r.customer, formatInr(r.amount ?? 0), formatBusinessDate(r.valid), r.status ?? '', formatBusinessDate(r.followUp), r.sourceEnquiryNo ?? '', r.converted ?? '', r.salesperson ?? '']);
                  openPrintableRegisterPdf({ title: 'Quotation Register', subtitle: `${rowsOut.length} quotation(s)`, headers, rows: rowsOut, moduleName: 'QUOTATION' });
                }}
              />
            ) : (
              <ExportMenu />
            )}
            <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void query.refetch()}>Refresh</ErpButton>
          </div>
        }
        kpis={<KpiCardRow items={kpis} />}
        filters={
          <div className="space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-2 items-end">
              <ErpInput placeholder="Search quotation #, customer..." value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
              <ErpInput placeholder="Quotation No." value={numberFilter} onChange={(e) => { setNumberFilter(e.target.value); setPage(1); }} />
              <ErpSelect value={customerFilter} onChange={(e) => { setCustomerFilter(e.target.value); setPage(1); }}>
                <option value="">All Customers</option>
                {(query.data?.customers ?? []).map((c) => <option key={c} value={c}>{c}</option>)}
              </ErpSelect>
              <ErpSelect value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
                <option value="">All Statuses</option>
                <option value="DRAFT">DRAFT</option>
                <option value="SENT">SENT</option>
                <option value="ACCEPTED">ACCEPTED</option>
                <option value="REJECTED">REJECTED</option>
                <option value="EXPIRED">EXPIRED</option>
              </ErpSelect>
              <ErpSelect value={salespersonFilter} onChange={(e) => { setSalespersonFilter(e.target.value); setPage(1); }}>
                <option value="">All Salespersons</option>
                {(query.data?.salespersons ?? []).map((sp) => <option key={sp} value={sp}>{sp}</option>)}
              </ErpSelect>
              <ErpSelect value={sourceFilter} onChange={(e) => { setSourceFilter(e.target.value); setPage(1); }}>
                <option value="">All Sources</option>
                {(sourcesQ.data ?? []).map((s) => <option key={s} value={s}>{s}</option>)}
              </ErpSelect>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-7 gap-2 items-end">
              <ErpSelect value={followUpFilter} onChange={(e) => { setFollowUpFilter(e.target.value); setPage(1); }}>
                <option value="">All Follow-Ups</option>
                <option value="Overdue">Overdue</option>
                <option value="Today">Today</option>
                <option value="Next 7 Days">Next 7 Days</option>
                <option value="Not Set">Not Set</option>
              </ErpSelect>
              <ErpDatePicker value={fromDate} onChange={(v) => { setFromDate(v); setPage(1); }} />
              <ErpDatePicker value={toDate} onChange={(v) => { setToDate(v); setPage(1); }} />
              <ErpDatePicker value={validFilter} onChange={(v) => { setValidFilter(v); setPage(1); }} />
              <ErpInput type="number" step="0.01" placeholder="Amount From" value={minAmount} onChange={(e) => { setMinAmount(e.target.value); setPage(1); }} />
              <ErpInput type="number" step="0.01" placeholder="Amount To" value={maxAmount} onChange={(e) => { setMaxAmount(e.target.value); setPage(1); }} />
              <ErpButton roleVariant="ghost" size="sm" icon="cancel" onClick={() => { setQ(''); setNumberFilter(''); setCustomerFilter(''); setValidFilter(''); setMinAmount(''); setMaxAmount(''); setStatusFilter(''); setSalespersonFilter(''); setSourceFilter(''); setFollowUpFilter(''); setFromDate(monthsAgoBusinessIso(6)); setToDate(todayBusinessIso()); setPage(1); }}>Reset</ErpButton>
            </div>
          </div>
        }
        table={
          <ErpDataTable
            data={query.data?.rows ?? []}
            columns={columns}
            page={page}
            pageSize={25}
            totalRows={query.data?.totalRows ?? 0}
            onPageChange={setPage}
            toolbarLeft={<span className="text-xs erp-fg-neutral">Filtered Total: <strong className="erp-mono erp-fg-success">{formatInr(query.data?.filteredAmount ?? 0)}</strong></span>}
            onRowClick={(r) => setInspected(r)}
            emptyMessage={query.isLoading ? 'Loading quotations...' : 'No quotations found.'}
          />
        }
      />

      <DocumentInspectionModal
        open={Boolean(inspected)}
        icon="quotation"
        docNumber={inspected?.no ?? ''}
        partyName={inspected?.customer ?? ''}
        status={inspected?.status ?? 'DRAFT'}
        badges={inspected?.converted ? [`Converted: ${inspected.converted}`] : inspected?.sourceEnquiryNo ? [`Enquiry: ${inspected.sourceEnquiryNo}`] : []}
        onCopyNumber={() => { if (inspected) { void navigator.clipboard?.writeText(inspected.no); pushToast({ tone: 'info', title: 'Copied', body: inspected.no }); } }}
        onClose={() => setInspected(null)}
        overviewCards={inspected ? [
          { label: 'Total Amount', value: formatInr(inspected.amount ?? 0), tone: 'success', icon: 'amount' },
          { label: 'Valid Upto', value: formatBusinessDate(inspected.valid), tone: 'warning', icon: 'calendar' },
          { label: 'Follow Up', value: formatBusinessDate(inspected.followUp), tone: 'info', icon: 'clock' },
          { label: 'Converted To', value: inspected.converted || 'Not Converted', tone: 'indigo', icon: 'transfer' },
        ] : []}
        tabs={inspected ? [
          {
            id: 'items',
            label: 'Quoted Items',
            icon: 'item',
            badge: quoteLinesQ.data?.length ?? 0,
            content: quoteLinesQ.isLoading ? <p className="text-xs erp-fg-neutral m-0">Loading lines...</p> : (
              <div className="space-y-1.5 text-xs">
                {(quoteLinesQ.data ?? []).map((l, i) => (
                  <div key={i} className="erp-card p-2.5 flex flex-wrap justify-between gap-2">
                    <span><strong className="erp-mono erp-fg-primary">{l.code}</strong> {l.description} • Qty {l.quantity} {l.unit ?? ''} • Rate {formatInr(l.rate)} • Disc {l.discount}% • GST {l.gst}%</span>
                    <strong className="erp-mono erp-fg-success">{formatInr(l.total)}</strong>
                  </div>
                ))}
              </div>
            ),
          },
          {
            id: 'followup',
            label: 'Follow-Up & Conversion',
            icon: 'transfer',
            content: (
              <div className="space-y-2 text-xs">
                <div className="erp-card p-3">Follow Up Date: <strong>{formatBusinessDate(inspected.followUp)}</strong> • Sales Person: <strong>{inspected.salesperson || '—'}</strong> • Created By: <strong>{inspected.createdBy || '—'}</strong></div>
                <div className="erp-card p-3 flex flex-wrap gap-2 items-center">
                  <span>Source Enquiry:</span>
                  {inspected.sourceEnquiryNo ? (
                    <ErpButton size="sm" roleVariant="view" icon="link" onClick={() => openDeepLink({ moduleKey: 'ENQUIRY', reference: inspected.sourceEnquiryNo, source: 'Quotation Inspector' })}>{inspected.sourceEnquiryNo}</ErpButton>
                  ) : <strong>—</strong>}
                  <span>• Converted Invoice:</span>
                  {inspected.converted ? (
                    <ErpButton size="sm" roleVariant="view" icon="link" onClick={() => openDeepLink({ moduleKey: 'SALE', reference: inspected.converted, source: 'Quotation Inspector' })}>{inspected.converted}</ErpButton>
                  ) : <strong>—</strong>}
                </div>
              </div>
            ),
          },
          {
            id: 'notes',
            label: 'Terms & Notes',
            icon: 'edit',
            content: (
              <div className="space-y-2 text-xs">
                <div className="erp-card p-3">Phone: <strong>{inspected.phone || '—'}</strong> • Email: <strong>{inspected.email || '—'}</strong> • GSTIN: <strong className="erp-mono">{inspected.gstin || '—'}</strong></div>
                <div className="erp-card p-3">Remarks: {inspected.remarks || '—'}</div>
              </div>
            ),
          },
        ] : []}
        dockActions={inspected ? [
          { id: 'edit', label: 'Edit Quotation', icon: 'edit', roleVariant: 'edit', disabled: !canEdit || Boolean(inspected.converted), title: inspected.converted ? 'Converted quotations cannot be edited' : undefined, onClick: () => { setInspected(null); setEditorState({ open: true, id: inspected.id }); } },
          { id: 'dup', label: 'Duplicate', icon: 'duplicate', roleVariant: 'secondary', disabled: !canDuplicate, onClick: () => setConfirmState({ title: 'Duplicate Quotation', message: `Duplicate ${inspected.no}?`, onConfirm: () => { mut.mutate({ url: `/api/quotations/${inspected.id}/duplicate?user=${encodeURIComponent(actor)}`, method: 'POST' }); setInspected(null); } }) },
          { id: 'pdf', label: 'Preview PDF', icon: 'pdf', roleVariant: 'export', disabled: !canExport, onClick: () => setPreviewNo(inspected.no) },
          { id: 'em', label: 'Email', icon: 'email', roleVariant: 'comms', disabled: !canEmail, onClick: () => setEmailRow(inspected) },
          { id: 'wa', label: 'WhatsApp', icon: 'whatsapp', roleVariant: 'save', disabled: !canWhatsapp, onClick: () => setWaRow(inspected) },
          { id: 'fu', label: 'Follow Up', icon: 'clock', roleVariant: 'secondary', disabled: !canEdit || Boolean(inspected.converted), title: inspected.converted ? 'Converted quotations cannot add follow-ups' : undefined, onClick: () => setFollowTarget({ row: inspected, date: inspected.followUp || todayBusinessIso(), notes: inspected.remarks || '' }) },
          inspected.converted
            ? { id: 'vs', label: `View Sale (${inspected.converted})`, icon: 'link', roleVariant: 'primary', onClick: () => openDeepLink({ moduleKey: 'SALE', reference: inspected.converted, source: 'Quotation Inspector' }) }
            : { id: 'conv', label: 'Convert to Sale', icon: 'transfer', roleVariant: 'primary', disabled: !canConvert, onClick: () => setConvertTarget({ row: inspected, warehouseId: '' }) },
          ...(inspected.sourceEnquiryNo ? [{ id: 'enq', label: `Open Enquiry`, icon: 'link' as const, roleVariant: 'secondary' as const, onClick: () => openDeepLink({ moduleKey: 'ENQUIRY', reference: inspected.sourceEnquiryNo, source: 'Quotation Inspector' }) }] : []),
          { id: 'audit', label: 'Audit Trail', icon: 'audit', roleVariant: 'secondary', onClick: () => openDeepLink({ moduleKey: 'AUDIT', reference: inspected.no, source: 'Quotation Inspector' }) },
          { id: 'close', label: 'Close', icon: 'cancel', roleVariant: 'ghost', onClick: () => setInspected(null) },
        ] : []}
      />

      <ModalFrame open={Boolean(followTarget)} title={`Follow-Up — ${followTarget?.row.no ?? ''}`} icon="clock" onClose={() => setFollowTarget(null)}>
        <form
          className="space-y-3"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (!followTarget) return;
            if (!followTarget.date.trim()) {
              pushToast({ tone: 'warning', title: 'Date Required', body: 'Select a follow-up date.' });
              return;
            }
            mut.mutate({ url: `/api/quotations/${followTarget.row.id}/follow-up`, method: 'POST', body: { date: followTarget.date, notes: followTarget.notes, rowVersion: followTarget.row.rowVersion } });
          }}
        >
          <FormField label="Follow-Up Date" icon="calendar" required htmlFor="fu-dt"><ErpDatePicker id="fu-dt" value={followTarget?.date ?? ''} onChange={(v) => setFollowTarget((p) => (p ? { ...p, date: v } : p))} /></FormField>
          <FormField label="Notes" icon="edit" htmlFor="fu-nt"><ErpTextarea id="fu-nt" rows={3} value={followTarget?.notes ?? ''} onChange={(e) => setFollowTarget((p) => (p ? { ...p, notes: e.target.value } : p))} /></FormField>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setFollowTarget(null)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="save" disabled={mut.isPending}>Save Follow-Up</ErpButton></div>
        </form>
      </ModalFrame>

      <ModalFrame open={Boolean(convertTarget)} title={`Convert to Sale — ${convertTarget?.row.no ?? ''}`} icon="transfer" onClose={() => setConvertTarget(null)}>
        <form
          className="space-y-3"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (!convertTarget) return;
            const wh = convertTarget.warehouseId ? `&warehouseId=${encodeURIComponent(convertTarget.warehouseId)}` : '';
            mut.mutate({ url: `/api/quotations/${convertTarget.row.id}/convert?user=${encodeURIComponent(actor)}&rowVersion=${convertTarget.row.rowVersion}${wh}`, method: 'POST' });
          }}
        >
          <FormField label="Source Godown / Warehouse" icon="warehouse" required htmlFor="cv-wh">
            <ErpSelect id="cv-wh" value={convertTarget?.warehouseId ?? ''} onChange={(e) => setConvertTarget((p) => (p ? { ...p, warehouseId: e.target.value } : p))}>
              <option value="">Select Warehouse...</option>
              {activeWarehouses.map((w) => <option key={w.id} value={String(w.id)}>{w.warehouseName}{w.isDefault ? ' (Default)' : ''}{whReadiness(w.id)}</option>)}
            </ErpSelect>
          </FormField>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setConvertTarget(null)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="approve" disabled={mut.isPending}>Convert Now</ErpButton></div>
        </form>
      </ModalFrame>

      <ModalFrame open={Boolean(confirmState)} title={confirmState?.title ?? 'Confirm'} icon="warning" onClose={() => setConfirmState(null)}>
        <div className="space-y-3 text-xs">
          <p className="m-0">{confirmState?.message}</p>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setConfirmState(null)}>Cancel</ErpButton>
            <ErpButton roleVariant={confirmState?.title.includes('Delete') ? 'delete' : 'primary'} onClick={() => { const fn = confirmState?.onConfirm; setConfirmState(null); fn?.(); }}>Confirm</ErpButton>
          </div>
        </div>
      </ModalFrame>

      {previewNo ? <OfficialDocPreviewModal open onClose={() => setPreviewNo(null)} type="QUOTATION" docNumber={previewNo} /> : null}
      {emailRow ? (
        <EmailDispatchModal
          open
          onClose={() => setEmailRow(null)}
          entityType="QUOTATION"
          entityId={emailRow.id}
          referenceNo={emailRow.no}
          defaultRecipient={emailRow.email ?? ''}
          defaultSubject={`Quotation ${emailRow.no}${companyName ? ` — ${companyName}` : ''}`}
          defaultBody={`Dear ${emailRow.customer ?? 'Customer'},\n\nPlease find attached Quotation ${emailRow.no} for ${formatInr(emailRow.amount ?? 0)}.`}
          renderType="QUOTATION"
          partyId={emailRow.customerId || null}
          partyType="CUSTOMER"
          partyName={emailRow.customer ?? ''}
          totalAmount={Number(emailRow.amount ?? 0)}
          statusBadge={emailRow.status}
          documentDate={emailRow.date}
          dueDate={emailRow.valid}
          onSent={() => markSentAfterDispatch(emailRow, 'EMAIL')}
        />
      ) : null}
      {waRow ? (
        <WhatsappDispatchModal
          open
          onClose={() => setWaRow(null)}
          documentType="QUOTATION"
          documentNumber={waRow.no}
          documentId={waRow.id}
          defaultPhone={waRow.phone ?? ''}
          defaultMessage={`Quotation ${waRow.no} for ${formatInr(waRow.amount ?? 0)}.`}
          rowVersion={waRow.rowVersion}
          partyId={waRow.customerId || null}
          partyName={waRow.customer ?? ''}
          totalAmount={Number(waRow.amount ?? 0)}
          documentDate={waRow.date}
          dueDate={waRow.valid}
          onSent={() => markSentAfterDispatch(waRow, 'WHATSAPP')}
        />
      ) : null}
    </>
  );
}
