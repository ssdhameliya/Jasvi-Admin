import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu } from '../../components/erp/ActionMenu';
import { ErpButton, ErpDatePicker, ErpInput, ErpSelect, ErpTextarea, FormField, StatusBadge } from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { QuickDatePresetsBar } from '../../components/erp/FilterBars';
import { KpiCardRow, type KpiCardItem } from '../../components/erp/KpiCardRow';
import { useToast } from '../../components/erp/ToastProvider';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { RegisterPageTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import type { QuotationPageDto, QuoteDto, WarehouseDto } from '../../core/api/salesTypes';
import { formatBusinessDate, formatInr, resolveDatePreset, type QuickDatePreset } from '../../core/clock/businessClock';
import { downloadOfficialDocument } from '../../core/documents/officialDocs';
import { QuotationEditorPage } from './QuotationEditorPage';
import { EmailDispatchModal, OfficialDocPreviewModal, WhatsappDispatchModal } from './components/SalesDialogs';

export function QuotationsPage() {
  const [page, setPage] = useState(1);
  const [preset, setPreset] = useState<QuickDatePreset>('ALL');
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [salespersonFilter, setSalespersonFilter] = useState('');

  const [editorState, setEditorState] = useState<{ open: boolean; id?: number }>({ open: false });
  const [inspected, setInspected] = useState<QuoteDto | null>(null);
  const [followTarget, setFollowTarget] = useState<{ row: QuoteDto; date: string; notes: string } | null>(null);
  const [convertTarget, setConvertTarget] = useState<{ row: QuoteDto; warehouseId: string } | null>(null);
  const [previewNo, setPreviewNo] = useState<string | null>(null);
  const [emailRow, setEmailRow] = useState<QuoteDto | null>(null);
  const [waRow, setWaRow] = useState<QuoteDto | null>(null);

  const { pushToast } = useToast();
  const qc = useQueryClient();

  const range = resolveDatePreset(preset);
  const query = useQuery({
    queryKey: ['quotations', page, q, statusFilter, salespersonFilter, range.from, range.to],
    enabled: !editorState.open,
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams({ page: String(Math.max(0, page - 1)), size: '25' });
      if (q.trim()) p.set('q', q.trim());
      if (statusFilter) p.set('status', statusFilter);
      if (salespersonFilter) p.set('salesperson', salespersonFilter);
      if (range.from) p.set('from', range.from);
      if (range.to) p.set('to', range.to);
      return (await apiRequest<QuotationPageDto>(`/api/quotations/page?${p.toString()}`, { signal })).data;
    },
  });

  const whQ = useQuery({
    queryKey: ['inventory', 'warehouses'],
    enabled: Boolean(convertTarget),
    queryFn: async ({ signal }) => (await apiRequest<WarehouseDto[]>('/api/inventory/warehouses', { signal })).data ?? [],
  });

  const mut = useMutation({
    mutationFn: async ({ url, method, body }: { url: string; method: 'POST' | 'DELETE'; body?: unknown }) =>
      apiRequest<{ value?: string; message?: string }>(url, { method, body }),
    onSuccess: (res) => {
      pushToast({ tone: res.staged ? 'warning' : 'success', title: res.staged ? 'Staged (HTTP 202)' : 'Quotation Updated', body: res.data?.value ?? res.data?.message });
      setFollowTarget(null);
      setConvertTarget(null);
      void qc.invalidateQueries({ queryKey: ['quotations'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Action Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const m = query.data?.metrics;
  const kpis: KpiCardItem[] = [
    { id: 'tot', label: 'Total Value', value: formatInr(m?.totalValue ?? query.data?.filteredAmount ?? 0), icon: 'quotation', tone: 'primary', sublabel: `${m?.totalCount ?? query.data?.totalRows ?? 0} quotes` },
    { id: 'pend', label: 'Pending', value: formatInr(m?.pendingValue ?? 0), icon: 'clock', tone: 'warning', sublabel: `${m?.pendingCount ?? 0} open` },
    { id: 'acc', label: 'Accepted', value: formatInr(m?.acceptedValue ?? 0), icon: 'approve', tone: 'success', sublabel: `${m?.acceptedCount ?? 0} won` },
    { id: 'conv', label: 'Conversion Rate', value: `${Number(m?.conversionRate ?? 0).toFixed(1)}%`, icon: 'statement', tone: 'indigo' },
  ];

  const columns = useMemo<ColumnDef<QuoteDto>[]>(
    () => [
      { accessorKey: 'no', header: 'Quotation #', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.no}</span>, meta: { widthPercent: 15 } },
      { accessorKey: 'date', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.date), meta: { widthPercent: 10 } },
      { accessorKey: 'valid', header: 'Valid Till', cell: ({ row }) => formatBusinessDate(row.original.valid), meta: { widthPercent: 10 } },
      { accessorKey: 'customer', header: 'Customer', meta: { widthPercent: 21 } },
      { accessorKey: 'salesperson', header: 'Salesperson', meta: { widthPercent: 11 } },
      { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'DRAFT'} />, meta: { widthPercent: 11, align: 'center' } },
      { accessorKey: 'amount', header: 'Total', cell: ({ row }) => <span className="erp-mono erp-fg-success font-bold">{formatInr(row.original.amount ?? 0)}</span>, meta: { widthPercent: 12, align: 'right' } },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => (
          <ActionMenu
            items={[
              { id: 'view', label: 'View / Inspect', icon: 'view', onSelect: () => setInspected(row.original) },
              { id: 'edit', label: 'Edit Quotation', icon: 'edit', onSelect: () => setEditorState({ open: true, id: row.original.id }) },
              { id: 'pdf', label: 'View / Print PDF', icon: 'pdf', dividerBefore: true, onSelect: () => setPreviewNo(row.original.no) },
              { id: 'xlsx', label: 'Download Excel', icon: 'excel', onSelect: () => void downloadOfficialDocument('QUOTATION', row.original.no, 'XLSX').catch((e) => pushToast({ tone: 'danger', title: 'Excel Failed', body: String(e) })) },
              { id: 'em', label: 'Send Email', icon: 'email', dividerBefore: true, onSelect: () => setEmailRow(row.original) },
              { id: 'wa', label: 'Send WhatsApp', icon: 'whatsapp', onSelect: () => setWaRow(row.original) },
              { id: 'fu', label: 'Create Follow-Up', icon: 'clock', dividerBefore: true, onSelect: () => setFollowTarget({ row: row.original, date: row.original.followUp || new Date().toISOString().slice(0, 10), notes: '' }) },
              { id: 'conv', label: 'Convert to Sale', icon: 'transfer', onSelect: () => setConvertTarget({ row: row.original, warehouseId: '' }) },
              { id: 'dup', label: 'Duplicate', icon: 'duplicate', onSelect: () => mut.mutate({ url: `/api/quotations/${row.original.id}/duplicate`, method: 'POST' }) },
              { id: 'sent', label: 'Mark Sent (Email)', icon: 'send', onSelect: () => mut.mutate({ url: `/api/quotations/${row.original.id}/sent?channel=EMAIL&rowVersion=${row.original.rowVersion}`, method: 'POST' }) },
              { id: 'del', label: 'Delete', icon: 'delete', dividerBefore: true, onSelect: () => mut.mutate({ url: `/api/quotations/${row.original.id}`, method: 'DELETE' }) },
            ]}
          />
        ),
        meta: { widthPercent: 10, align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  if (editorState.open) {
    return <QuotationEditorPage quotationId={editorState.id} onDone={() => setEditorState({ open: false })} />;
  }

  return (
    <>
      <RegisterPageTemplate
        title="Quotations"
        subtitle="Exact QuotationDtos.QuoteDto, Editor, Inspector, Follow-Up & Godown Convert"
        icon="quotation"
        actions={
          <div className="flex gap-2">
            <ErpButton roleVariant="create" size="sm" icon="create" onClick={() => setEditorState({ open: true })}>New Quotation</ErpButton>
            <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void query.refetch()}>Refresh</ErpButton>
          </div>
        }
        kpis={<KpiCardRow items={kpis} />}
        filters={
          <div className="space-y-2">
            <QuickDatePresetsBar value={preset} onChange={(p) => { setPreset(p); setPage(1); }} />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <ErpInput placeholder="Search quotation #, customer..." value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
              <ErpSelect value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
                <option value="">All Statuses</option><option value="DRAFT">DRAFT</option><option value="SENT">SENT</option><option value="ACCEPTED">ACCEPTED</option><option value="CONVERTED">CONVERTED</option><option value="EXPIRED">EXPIRED</option>
              </ErpSelect>
              <ErpSelect value={salespersonFilter} onChange={(e) => { setSalespersonFilter(e.target.value); setPage(1); }}>
                <option value="">All Salespersons</option>
                {(query.data?.salespersons ?? []).map((sp) => <option key={sp} value={sp}>{sp}</option>)}
              </ErpSelect>
            </div>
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
            <div className="erp-card p-2.5">Remarks: {inspected.remarks || '—'}</div>
          </div>
        ) : null}
      </ModalFrame>

      <ModalFrame open={Boolean(followTarget)} title={`Follow-Up — ${followTarget?.row.no ?? ''}`} icon="clock" onClose={() => setFollowTarget(null)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); if (followTarget) mut.mutate({ url: `/api/quotations/${followTarget.row.id}/follow-up`, method: 'POST', body: { date: followTarget.date, notes: followTarget.notes, rowVersion: followTarget.row.rowVersion } }); }}>
          <FormField label="Follow-Up Date" icon="calendar" required htmlFor="fu-dt"><ErpDatePicker id="fu-dt" value={followTarget?.date ?? ''} onChange={(v) => setFollowTarget((p) => (p ? { ...p, date: v } : p))} /></FormField>
          <FormField label="Notes" icon="edit" htmlFor="fu-nt"><ErpTextarea id="fu-nt" rows={3} value={followTarget?.notes ?? ''} onChange={(e) => setFollowTarget((p) => (p ? { ...p, notes: e.target.value } : p))} /></FormField>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setFollowTarget(null)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="save" disabled={mut.isPending}>Save Follow-Up</ErpButton></div>
        </form>
      </ModalFrame>

      <ModalFrame open={Boolean(convertTarget)} title={`Convert to Sale — ${convertTarget?.row.no ?? ''}`} icon="transfer" onClose={() => setConvertTarget(null)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); if (convertTarget) { const wh = convertTarget.warehouseId ? `&warehouseId=${encodeURIComponent(convertTarget.warehouseId)}` : ''; mut.mutate({ url: `/api/quotations/${convertTarget.row.id}/convert?rowVersion=${convertTarget.row.rowVersion}${wh}`, method: 'POST' }); } }}>
          <FormField label="Source Godown / Warehouse" icon="warehouse" htmlFor="cv-wh">
            <ErpSelect id="cv-wh" value={convertTarget?.warehouseId ?? ''} onChange={(e) => setConvertTarget((p) => (p ? { ...p, warehouseId: e.target.value } : p))}>
              <option value="">Default Warehouse</option>
              {(whQ.data ?? []).map((w) => <option key={w.id} value={String(w.id)}>{w.name}</option>)}
            </ErpSelect>
          </FormField>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setConvertTarget(null)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="approve" disabled={mut.isPending}>Convert Now</ErpButton></div>
        </form>
      </ModalFrame>

      {previewNo ? <OfficialDocPreviewModal open onClose={() => setPreviewNo(null)} type="QUOTATION" docNumber={previewNo} /> : null}
      {emailRow ? <EmailDispatchModal open onClose={() => setEmailRow(null)} entityType="QUOTATION" entityId={emailRow.id} referenceNo={emailRow.no} defaultRecipient={emailRow.email ?? ''} defaultSubject={`Quotation ${emailRow.no} — Jasvi Industries`} defaultBody={`Dear ${emailRow.customer ?? 'Customer'},\n\nPlease find attached Quotation ${emailRow.no} for ${formatInr(emailRow.amount ?? 0)}.`} renderType="QUOTATION" /> : null}
      {waRow ? <WhatsappDispatchModal open onClose={() => setWaRow(null)} documentType="QUOTATION" documentNumber={waRow.no} documentId={waRow.id} defaultPhone={waRow.phone ?? ''} defaultMessage={`Quotation ${waRow.no} for ${formatInr(waRow.amount ?? 0)}.`} rowVersion={waRow.rowVersion} /> : null}
    </>
  );
}
