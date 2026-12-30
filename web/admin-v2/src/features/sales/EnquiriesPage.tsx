import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu } from '../../components/erp/ActionMenu';
import { ErpButton, ErpInput, ErpSelect, ErpTextarea, FormField, StatusBadge } from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { KpiCardRow, type KpiCardItem } from '../../components/erp/KpiCardRow';
import { useToast } from '../../components/erp/ToastProvider';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { RegisterPageTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import { enquiryClientDisplay, type EnquiryPageDto, type EnquiryRowDto } from '../../core/api/salesTypes';
import { formatBusinessDateTime } from '../../core/clock/businessClock';
import { QuotationEditorPage } from './QuotationEditorPage';
import { EmailDispatchModal, WhatsappDispatchModal } from './components/SalesDialogs';

const ENQUIRY_STATUSES = ['NEW', 'IN_REVIEW', 'QUOTED', 'WON', 'LOST', 'SPAM'] as const;
const FEEDBACK_STATUSES = ['NEW', 'IN_REVIEW', 'WON', 'SPAM'] as const;

export function EnquiriesPage() {
  const [tab, setTab] = useState<'RFQ' | 'FEEDBACK'>('RFQ');
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [inspected, setInspected] = useState<EnquiryRowDto | null>(null);
  const [statusEdit, setStatusEdit] = useState<{ row: EnquiryRowDto; status: string; priority: string; internalNotes: string } | null>(null);
  const [prepareQuoteFor, setPrepareQuoteFor] = useState<EnquiryRowDto | null>(null);
  const [emailRow, setEmailRow] = useState<EnquiryRowDto | null>(null);
  const [waRow, setWaRow] = useState<EnquiryRowDto | null>(null);

  const { pushToast } = useToast();
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ['enquiries', tab, page, q, statusFilter],
    enabled: !prepareQuoteFor,
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams({ page: String(Math.max(0, page - 1)), size: '25', type: tab });
      if (q.trim()) p.set('q', q.trim());
      if (statusFilter) p.set('status', statusFilter);
      return (await apiRequest<EnquiryPageDto>(`/api/enquiries/page?${p.toString()}`, { signal })).data;
    },
  });

  const matchQ = useQuery({
    queryKey: ['enquiries', 'customer-match', inspected?.id],
    enabled: Boolean(inspected?.id) && inspected?.enquiryType !== 'FEEDBACK',
    queryFn: async ({ signal }) =>
      (await apiRequest<Record<string, unknown>>(`/api/enquiries/${inspected?.id}/customer-match`, { signal })).data,
  });

  const statusMut = useMutation({
    mutationFn: async (v: { row: EnquiryRowDto; status: string; priority?: string; internalNotes?: string }) =>
      apiRequest(`/api/enquiries/${v.row.id}/status`, {
        method: 'PUT',
        body: {
          status: v.status,
          priority: v.priority ?? v.row.priority ?? 'MEDIUM',
          internalNotes: v.internalNotes ?? v.row.internalNotes ?? '',
          rowVersion: v.row.rowVersion,
        },
      }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Enquiry Updated' });
      setStatusEdit(null);
      void qc.invalidateQueries({ queryKey: ['enquiries'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Update Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const prepareMut = useMutation({
    mutationFn: async (row: EnquiryRowDto) =>
      apiRequest(`/api/enquiries/${row.id}/prepare-quotation`, { method: 'POST', body: { rowVersion: row.rowVersion } }),
    onSuccess: (_res, row) => {
      setPrepareQuoteFor(row);
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Prepare Quotation Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const rows = query.data?.rows ?? [];
  const kpis: KpiCardItem[] = [
    { id: 'tot', label: 'Total', value: String(query.data?.totalRows ?? rows.length), icon: 'chat', tone: 'primary' },
    { id: 'new', label: 'New', value: String(rows.filter((r) => r.status === 'NEW').length), icon: 'warning', tone: 'warning' },
    { id: 'rev', label: 'In Review', value: String(rows.filter((r) => r.status === 'IN_REVIEW').length), icon: 'activity', tone: 'info' },
    { id: 'q', label: tab === 'RFQ' ? 'Quoted' : 'Avg Rating', value: tab === 'RFQ' ? String(rows.filter((r) => r.status === 'QUOTED').length) : (() => { const rated = rows.filter((r) => (r.rating ?? 0) > 0); return rated.length ? (rated.reduce((s, r) => s + Number(r.rating ?? 0), 0) / rated.length).toFixed(1) : '—'; })(), icon: tab === 'RFQ' ? 'quotation' : 'approve', tone: 'success' },
  ];

  const columns = useMemo<ColumnDef<EnquiryRowDto>[]>(
    () => [
      { accessorKey: 'enquiryNo', header: 'Ref #', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.enquiryNo}</span>, meta: { widthPercent: 14 } },
      { accessorKey: 'createdAt', header: 'Date', cell: ({ row }) => formatBusinessDateTime(row.original.createdAt), meta: { widthPercent: 13 } },
      { id: 'client', header: 'Client / Company', cell: ({ row }) => <div><div className="font-semibold">{enquiryClientDisplay(row.original)}</div><div className="text-[11px] erp-fg-neutral">{row.original.cityState || ''}</div></div>, meta: { widthPercent: 20 } },
      { accessorKey: 'phone', header: 'Contact', cell: ({ row }) => <div className="text-xs"><div>{row.original.phone || '—'}</div><div className="erp-fg-neutral">{row.original.email || ''}</div></div>, meta: { widthPercent: 15 } },
      tab === 'RFQ'
        ? { id: 'quote', header: 'Linked Quote', cell: ({ row }) => <span className="erp-mono erp-fg-indigo">{row.original.convertedQuotationNo || '—'}</span>, meta: { widthPercent: 13 } }
        : { id: 'rating', header: 'Rating', cell: ({ row }) => <span className="font-bold erp-fg-warning">{row.original.rating ? `${row.original.rating} ★` : '—'}</span>, meta: { widthPercent: 13, align: 'center' } },
      { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'NEW'} />, meta: { widthPercent: 13, align: 'center' } },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => (
          <ActionMenu
            items={[
              { id: 'view', label: 'Inspect Details', icon: 'view', onSelect: () => setInspected(row.original) },
              { id: 'edit', label: 'Update Status / Notes', icon: 'edit', onSelect: () => setStatusEdit({ row: row.original, status: row.original.status ?? 'NEW', priority: row.original.priority ?? 'MEDIUM', internalNotes: row.original.internalNotes ?? '' }) },
              ...(tab === 'RFQ' ? [{ id: 'pq', label: 'Prepare Quotation', icon: 'quotation' as const, dividerBefore: true, onSelect: () => prepareMut.mutate(row.original) }] : []),
              { id: 'em', label: 'Send Email', icon: 'email', dividerBefore: true, onSelect: () => setEmailRow(row.original) },
              { id: 'wa', label: 'Send WhatsApp', icon: 'whatsapp', onSelect: () => setWaRow(row.original) },
              { id: 'rev', label: 'Mark In Review', icon: 'activity', dividerBefore: true, onSelect: () => statusMut.mutate({ row: row.original, status: 'IN_REVIEW' }) },
              { id: 'won', label: 'Mark Won', icon: 'approve', onSelect: () => statusMut.mutate({ row: row.original, status: 'WON' }) },
            ]}
          />
        ),
        meta: { widthPercent: 12, align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tab]
  );

  if (prepareQuoteFor) {
    return (
      <QuotationEditorPage
        initialEnquiry={{ enquiryId: prepareQuoteFor.id, customerName: enquiryClientDisplay(prepareQuoteFor), subject: prepareQuoteFor.subject ?? prepareQuoteFor.message }}
        onDone={() => {
          setPrepareQuoteFor(null);
          void qc.invalidateQueries({ queryKey: ['enquiries'] });
        }}
      />
    );
  }

  return (
    <>
      <RegisterPageTemplate
        title="Website Enquiries & Feedback"
        subtitle="Exact EnquiryDtos.EnquiryRow, rowVersion concurrency, 2 Tabs & Prepare Quotation"
        icon="chat"
        actions={
          <div className="flex gap-2">
            <ErpButton roleVariant={tab === 'RFQ' ? 'primary' : 'ghost'} size="sm" onClick={() => { setTab('RFQ'); setPage(1); setStatusFilter(''); }}>Enquiries & RFQs</ErpButton>
            <ErpButton roleVariant={tab === 'FEEDBACK' ? 'primary' : 'ghost'} size="sm" onClick={() => { setTab('FEEDBACK'); setPage(1); setStatusFilter(''); }}>Client Feedback</ErpButton>
            <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void query.refetch()}>Refresh</ErpButton>
          </div>
        }
        kpis={<KpiCardRow items={kpis} />}
        filters={
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <ErpInput placeholder="Search ref #, client, email, phone..." value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
            <ErpSelect value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
              <option value="">All Statuses</option>
              {(tab === 'RFQ' ? ENQUIRY_STATUSES : FEEDBACK_STATUSES).map((s) => <option key={s} value={s}>{s}</option>)}
            </ErpSelect>
            <ErpButton roleVariant="ghost" size="sm" icon="cancel" onClick={() => { setQ(''); setStatusFilter(''); setPage(1); }}>Reset</ErpButton>
          </div>
        }
        table={<ErpDataTable data={rows} columns={columns} page={page} pageSize={25} totalRows={query.data?.totalRows ?? rows.length} onPageChange={setPage} onRowClick={(r) => setInspected(r)} emptyMessage={query.isLoading ? 'Loading enquiries...' : 'No records found.'} />}
      />

      <ModalFrame open={Boolean(inspected)} size="lg" title={`Enquiry — ${inspected?.enquiryNo ?? ''}`} icon="chat" onClose={() => setInspected(null)}>
        {inspected ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Client</div><strong>{enquiryClientDisplay(inspected)}</strong></div>
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Status</div><StatusBadge status={inspected.status ?? 'NEW'} /></div>
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Priority</div><strong>{inspected.priority || '—'}</strong></div>
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Linked Quote</div><strong className="erp-mono">{inspected.convertedQuotationNo || '—'}</strong></div>
            </div>
            <div className="erp-card p-2.5">Product: <strong>{inspected.productSeries || '—'}</strong> • Size: {inspected.npsSize || '—'} • Class: {inspected.pressureClass || '—'} • Body: {inspected.bodyMaterial || '—'} • Qty: {inspected.quantityText || '—'}</div>
            <div className="erp-card p-2.5"><div><strong>{inspected.subject}</strong></div><p className="m-0 mt-1">{inspected.message}</p></div>
            {matchQ.data ? <div className="erp-card p-2.5">Customer Match: <span className="erp-mono">{JSON.stringify(matchQ.data)}</span></div> : null}
          </div>
        ) : null}
      </ModalFrame>

      <ModalFrame open={Boolean(statusEdit)} title={`Update Enquiry — ${statusEdit?.row.enquiryNo ?? ''}`} icon="edit" onClose={() => setStatusEdit(null)}>
        {statusEdit ? (
          <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); statusMut.mutate(statusEdit); }}>
            <div className="grid grid-cols-2 gap-3">
              <FormField label="Status" htmlFor="en-st">
                <ErpSelect id="en-st" value={statusEdit.status} onChange={(e) => setStatusEdit((p) => (p ? { ...p, status: e.target.value } : p))}>
                  {(statusEdit.row.enquiryType === 'FEEDBACK' ? FEEDBACK_STATUSES : ENQUIRY_STATUSES).map((s) => <option key={s} value={s}>{s}</option>)}
                </ErpSelect>
              </FormField>
              <FormField label="Priority" htmlFor="en-pr">
                <ErpSelect id="en-pr" value={statusEdit.priority} onChange={(e) => setStatusEdit((p) => (p ? { ...p, priority: e.target.value } : p))}>
                  <option value="LOW">LOW</option><option value="MEDIUM">MEDIUM</option><option value="HIGH">HIGH</option><option value="URGENT">URGENT</option>
                </ErpSelect>
              </FormField>
            </div>
            <FormField label="Internal Notes" htmlFor="en-nt"><ErpTextarea id="en-nt" rows={3} value={statusEdit.internalNotes} onChange={(e) => setStatusEdit((p) => (p ? { ...p, internalNotes: e.target.value } : p))} /></FormField>
            <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setStatusEdit(null)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="save" disabled={statusMut.isPending}>Save</ErpButton></div>
          </form>
        ) : null}
      </ModalFrame>

      {emailRow ? <EmailDispatchModal open onClose={() => setEmailRow(null)} entityType="ENQUIRY" entityId={emailRow.id} referenceNo={emailRow.enquiryNo} defaultRecipient={emailRow.email ?? ''} defaultSubject={`Re: ${emailRow.subject || emailRow.enquiryNo} — Jasvi Industries`} defaultBody={`Dear ${enquiryClientDisplay(emailRow)},\n\nThank you for contacting Jasvi Industries regarding ${emailRow.enquiryNo}.`} /> : null}
      {waRow ? <WhatsappDispatchModal open onClose={() => setWaRow(null)} documentType="ENQUIRY" documentNumber={waRow.enquiryNo} documentId={waRow.id} defaultPhone={waRow.phone ?? ''} defaultMessage={`Hello ${enquiryClientDisplay(waRow)}, regarding your enquiry ${waRow.enquiryNo}...`} rowVersion={waRow.rowVersion} /> : null}
    </>
  );
}
