import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu } from '../../components/erp/ActionMenu';
import { ErpButton, ErpDatePicker, ErpInput, ErpSelect, ErpTextarea, FormField, StatusBadge } from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { KpiCardRow, type KpiCardItem } from '../../components/erp/KpiCardRow';
import { useToast } from '../../components/erp/ToastProvider';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { RegisterPageTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import type { QuotationPageDto, QuoteDto, QuoteLineDto, WarehouseDto } from '../../core/api/salesTypes';
import { useAuth } from '../../core/auth/permissions';
import { formatBusinessDate, formatInr, todayBusinessIso } from '../../core/clock/businessClock';
import { downloadOfficialDocument } from '../../core/documents/officialDocs';
import { useLookupValues } from '../../core/lookups/useLookups';
import { useSettings } from '../../core/settings/settingsStore';
import { QuotationEditorPage } from './QuotationEditorPage';
import { EmailDispatchModal, OfficialDocPreviewModal, WhatsappDispatchModal } from './components/SalesDialogs';

export function QuotationsPage() {
  const [page, setPage] = useState(1);
  const [fromDate, setFromDate] = useState(() => todayBusinessIso(-180));
  const [toDate, setToDate] = useState(() => todayBusinessIso());
  const [q, setQ] = useState('');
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
  const { session, hasPermission } = useAuth();
  const { getSetting } = useSettings();
  const companyName = getSetting('company.name', '');
  const actor = session?.displayName || session?.username || 'System';

  const canCreate = hasPermission('QUOTATION.CREATE');
  const canEdit = hasPermission('QUOTATION.EDIT');
  const canExport = hasPermission('QUOTATION.EXPORT');
  const canDelete = hasPermission('QUOTATION.DELETE');
  const canEmail = hasPermission('QUOTATION.TAB_EMAIL') || hasPermission('QUOTATION.VIEW');
  const canWhatsapp = hasPermission('QUOTATION.TAB_WHATSAPP') || hasPermission('QUOTATION.VIEW');
  const canConvert = hasPermission('QUOTATION.TAB_CONVERT_SALE') || hasPermission('QUOTATION.VIEW');
  const canDuplicate = hasPermission('QUOTATION.TAB_DUPLICATE') || hasPermission('QUOTATION.VIEW');

  const sourcesQ = useLookupValues('QUOTATION_SOURCE');

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);

  const query = useQuery({
    queryKey: ['quotations', page, debouncedQ, statusFilter, salespersonFilter, sourceFilter, followUpFilter, fromDate, toDate],
    enabled: !editorState.open,
    staleTime: 60_000,
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams({ page: String(Math.max(0, page - 1)), size: '25' });
      if (debouncedQ) p.set('q', debouncedQ);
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
  const avgValue = totalCount > 0 ? totalValue / totalCount : 0;

  const kpis: KpiCardItem[] = [
    { id: 'tot', label: 'Total Value', value: formatInr(totalValue), icon: 'quotation', tone: 'primary', sublabel: `${totalCount} quotes` },
    { id: 'pend', label: 'Pending', value: formatInr(m?.pendingValue ?? 0), icon: 'clock', tone: 'warning', sublabel: `${m?.pendingCount ?? 0} open` },
    { id: 'acc', label: 'Accepted', value: formatInr(m?.acceptedValue ?? 0), icon: 'approve', tone: 'success', sublabel: `${m?.acceptedCount ?? 0} won` },
    { id: 'conv', label: 'Conversion Rate', value: `${Number(m?.conversionRate ?? 0).toFixed(1)}%`, icon: 'statement', tone: 'indigo' },
    { id: 'avg', label: 'Average Quote', value: formatInr(avgValue), icon: 'amount', tone: 'info' },
  ];

  const columns = useMemo<ColumnDef<QuoteDto>[]>(
    () => [
      { accessorKey: 'no', header: 'Quotation #', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.no}</span>, meta: { widthPercent: 13 } },
      { accessorKey: 'date', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.date), meta: { widthPercent: 8 } },
      { accessorKey: 'valid', header: 'Valid Till', cell: ({ row }) => formatBusinessDate(row.original.valid), meta: { widthPercent: 8 } },
      { accessorKey: 'customer', header: 'Customer', meta: { widthPercent: 16 } },
      { accessorKey: 'salesperson', header: 'Salesperson', meta: { widthPercent: 9 } },
      { accessorKey: 'followUp', header: 'Follow Up', cell: ({ row }) => formatBusinessDate(row.original.followUp), meta: { widthPercent: 8 } },
      { accessorKey: 'sourceEnquiryNo', header: 'Enquiry', cell: ({ row }) => <span className="erp-mono erp-fg-indigo">{row.original.sourceEnquiryNo || '—'}</span>, meta: { widthPercent: 9 } },
      { accessorKey: 'converted', header: 'Converted', cell: ({ row }) => <span className="erp-mono">{row.original.converted || '—'}</span>, meta: { widthPercent: 8 } },
      { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'DRAFT'} />, meta: { widthPercent: 7, align: 'center' } },
      { accessorKey: 'amount', header: 'Total', cell: ({ row }) => <span className="erp-mono erp-fg-success font-bold">{formatInr(row.original.amount ?? 0)}</span>, meta: { widthPercent: 8, align: 'right' } },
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
                ...(!isConverted ? [{ id: 'fu', label: 'Create Follow-Up', icon: 'clock' as const, dividerBefore: true, onSelect: () => setFollowTarget({ row: r, date: r.followUp || todayBusinessIso(1), notes: `Follow up for ${r.no}` }) }] : []),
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
        subtitle={`Filtered Total: ${formatInr(query.data?.filteredAmount ?? 0)}`}
        icon="quotation"
        actions={
          <div className="flex gap-2">
            {canCreate ? <ErpButton roleVariant="create" size="sm" icon="create" onClick={() => setEditorState({ open: true })}>New Quotation</ErpButton> : null}
            <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void query.refetch()}>Refresh</ErpButton>
          </div>
        }
        kpis={<KpiCardRow items={kpis} />}
        filters={
          <div className="grid grid-cols-1 sm:grid-cols-4 lg:grid-cols-8 gap-2 items-end">
            <ErpInput placeholder="Search quotation #, customer..." value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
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
            <ErpSelect value={followUpFilter} onChange={(e) => { setFollowUpFilter(e.target.value); setPage(1); }}>
              <option value="">All Follow-Ups</option>
              <option value="Overdue">Overdue</option>
              <option value="Today">Today</option>
              <option value="Next 7 Days">Next 7 Days</option>
              <option value="Not Set">Not Set</option>
            </ErpSelect>
            <ErpDatePicker value={fromDate} onChange={(v) => { setFromDate(v); setPage(1); }} />
            <ErpDatePicker value={toDate} onChange={(v) => { setToDate(v); setPage(1); }} />
            <ErpButton roleVariant="ghost" size="sm" icon="cancel" onClick={() => { setQ(''); setStatusFilter(''); setSalespersonFilter(''); setSourceFilter(''); setFollowUpFilter(''); setFromDate(todayBusinessIso(-180)); setToDate(todayBusinessIso()); setPage(1); }}>Reset</ErpButton>
          </div>
        }
        table={<ErpDataTable data={query.data?.rows ?? []} columns={columns} page={page} pageSize={25} totalRows={query.data?.totalRows ?? 0} onPageChange={setPage} onRowClick={(r) => setInspected(r)} emptyMessage={query.isLoading ? 'Loading quotations...' : 'No quotations found.'} />}
      />

      <ModalFrame open={Boolean(inspected)} size="lg" title={`Quotation — ${inspected?.no ?? ''}`} icon="quotation" onClose={() => setInspected(null)}>
        {inspected ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Customer</div><strong>{inspected.customer}</strong></div>
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Amount</div><strong className="erp-mono erp-fg-success">{formatInr(inspected.amount ?? 0)}</strong></div>
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Valid Till</div><strong>{formatBusinessDate(inspected.valid)}</strong></div>
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Converted</div><strong className="erp-mono">{inspected.converted || '—'}</strong></div>
            </div>
            <div className="erp-card p-2.5">Phone: {inspected.phone || '—'} • Email: {inspected.email || '—'} • GSTIN: {inspected.gstin || '—'} • Source Enquiry: <strong className="erp-mono">{inspected.sourceEnquiryNo || '—'}</strong></div>
            <div className="space-y-1">
              <strong>Quoted Items ({quoteLinesQ.data?.length ?? 0})</strong>
              {quoteLinesQ.isLoading ? <p className="erp-fg-neutral m-0">Loading lines...</p> : (quoteLinesQ.data ?? []).map((l, i) => (
                <div key={i} className="erp-card p-2 flex flex-wrap justify-between gap-2">
                  <span><strong className="erp-mono">{l.code}</strong> {l.description} • Qty {l.quantity} {l.unit ?? ''} • Rate {formatInr(l.rate)} • Disc {l.discount}% • GST {l.gst}%</span>
                  <strong className="erp-mono">{formatInr(l.total)}</strong>
                </div>
              ))}
            </div>
            <div className="erp-card p-2.5">Remarks: {inspected.remarks || '—'}</div>
          </div>
        ) : null}
      </ModalFrame>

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
              {activeWarehouses.map((w) => <option key={w.id} value={String(w.id)}>{w.warehouseName}{w.isDefault ? ' (Default)' : ''}</option>)}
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
            <ErpButton roleVariant="delete" onClick={() => { const fn = confirmState?.onConfirm; setConfirmState(null); fn?.(); }}>Confirm</ErpButton>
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
          onSent={() => markSentAfterDispatch(waRow, 'WHATSAPP')}
        />
      ) : null}
    </>
  );
}
