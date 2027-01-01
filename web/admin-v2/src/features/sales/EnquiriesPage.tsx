import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu } from '../../components/erp/ActionMenu';
import { ErpButton, ErpInput, ErpSelect, ErpTextarea, FormField, StatusBadge } from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { ExportMenu } from '../../components/erp/ExportMenu';
import { KpiCardRow, type KpiCardItem } from '../../components/erp/KpiCardRow';
import { useToast } from '../../components/erp/ToastProvider';
import { DocumentInspectionModal, ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import { RegisterPageTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import { type EnquiryPageDto, type EnquiryRowDto } from '../../core/api/salesTypes';
import { useAuth } from '../../core/auth/permissions';
import { formatBusinessDateTime } from '../../core/clock/businessClock';
import { triggerCsvDownload, triggerXlsxDownload } from '../../core/export/exportCsv';
import { openPrintableRegisterPdf, recordDownloadTransfer } from '../../core/export/exportRegister';
import { useSettings } from '../../core/settings/settingsStore';
import { validateGstin } from '../../core/validation/gstin';
import { QuotationEditorPage } from './QuotationEditorPage';
import { EmailDispatchModal, WhatsappDispatchModal } from './components/SalesDialogs';

const ENQUIRY_STATUSES = ['NEW', 'IN_REVIEW', 'QUOTED', 'WON', 'LOST', 'SPAM'] as const;
const FEEDBACK_STATUSES = ['NEW', 'IN_REVIEW', 'WON', 'SPAM'] as const;
const PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const;

interface EnquiryMetricsDto {
  totalCount?: number;
  rfqCount?: number;
  feedbackCount?: number;
  newCount?: number;
  inReviewCount?: number;
  quotedCount?: number;
  wonCount?: number;
  averageRating?: number;
}

interface EnquiryActivityItem {
  id?: number;
  actionType?: string;
  detail?: string;
  actorUsername?: string;
  createdAt?: string;
}

interface EnquiryDetailResponse {
  enquiry?: EnquiryRowDto;
  activity?: EnquiryActivityItem[];
}

interface CustomerMatchCandidate {
  id: number;
  code?: string;
  name?: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  active?: boolean;
  matchReason?: string;
  gstin?: string;
  enquiryOnly?: boolean;
}

interface CustomerMatchDto {
  exactMatch?: CustomerMatchCandidate | null;
  candidates?: CustomerMatchCandidate[];
}

interface PrepareQuotationResponse {
  enquiryId: number;
  enquiryNo?: string;
  customerId?: number;
  customerCode?: string;
  customerName?: string;
  suggestedSource?: string;
  suggestedRemarks?: string;
}

function clientDisplay(r: EnquiryRowDto): string {
  const c = (r.companyName ?? '').trim();
  const f = (r.fullName ?? '').trim();
  if (c && f && c.toLowerCase() !== f.toLowerCase()) return `${c} (${f})`;
  return c || f || '—';
}

export function EnquiriesPage() {
  const [tab, setTab] = useState<'RFQ_ALL' | 'FEEDBACK'>('RFQ_ALL');
  const [typeFilter, setTypeFilter] = useState<'RFQ_ALL' | 'CONTACT_RFQ' | 'PRODUCT_RFQ' | 'CATALOG_REQUEST'>('RFQ_ALL');
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [inspected, setInspected] = useState<EnquiryRowDto | null>(null);
  const [workflowDraft, setWorkflowDraft] = useState({ status: 'NEW', priority: 'NORMAL', internalNotes: '' });
  const [statusEdit, setStatusEdit] = useState<{ row: EnquiryRowDto; status: string; priority: string; internalNotes: string } | null>(null);

  const [resolveModal, setResolveModal] = useState<{ row: EnquiryRowDto; match: CustomerMatchDto; selectedPartyId: string; createNew: boolean; customerName: string; contactPerson: string; gstin: string; phone: string; email: string; address: string } | null>(null);
  const [prepareSeed, setPrepareSeed] = useState<PrepareQuotationResponse | null>(null);
  const [emailRow, setEmailRow] = useState<EnquiryRowDto | null>(null);
  const [waRow, setWaRow] = useState<EnquiryRowDto | null>(null);
  const { openDeepLink, consumeForView } = useDeepLink();

  useEffect(() => {
    const target = consumeForView('enquiries');
    if (!target || !target.reference) return;
    setQ(target.reference);
    setDebouncedQ(target.reference);
    setPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [consumeForView]);

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { hasPermission, isAdmin } = useAuth();
  const { getSetting } = useSettings();
  const companyName = getSetting('company.name', '');

  const canUpdateStatus = isAdmin || hasPermission('QUOTATION.EDIT') || hasPermission('QUOTATION.CREATE') || hasPermission('SALES.EDIT');
  const canConvert = isAdmin || hasPermission('QUOTATION.CREATE');
  const canComms = isAdmin || hasPermission('COMMUNICATION.CREATE');

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(q.trim()), 280);
    return () => clearTimeout(t);
  }, [q]);

  const query = useQuery({
    queryKey: ['enquiries', tab, typeFilter, page, debouncedQ, statusFilter],
    enabled: !prepareSeed,
    staleTime: 30_000,
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams({
        page: String(Math.max(0, page - 1)),
        size: '25',
        type: tab === 'FEEDBACK' ? 'FEEDBACK' : typeFilter,
      });
      if (debouncedQ) p.set('q', debouncedQ);
      if (statusFilter) p.set('status', statusFilter);
      return (await apiRequest<EnquiryPageDto & { metrics?: EnquiryMetricsDto }>(`/api/enquiries/page?${p.toString()}`, { signal })).data;
    },
  });

  const detailQ = useQuery({
    queryKey: ['enquiries', 'detail', inspected?.id],
    enabled: Boolean(inspected?.id),
    queryFn: async ({ signal }) =>
      (await apiRequest<EnquiryDetailResponse>(`/api/enquiries/${inspected?.id}`, { signal })).data,
  });

  const statusMut = useMutation({
    mutationFn: async (v: { row: EnquiryRowDto; status: string; priority: string; internalNotes: string }) =>
      apiRequest<EnquiryRowDto>(`/api/enquiries/${v.row.id}/status`, {
        method: 'PUT',
        body: {
          status: v.status,
          priority: PRIORITIES.includes(v.priority as (typeof PRIORITIES)[number]) ? v.priority : 'NORMAL',
          internalNotes: v.internalNotes,
          assignedUserId: (v.row as EnquiryRowDto & { assignedUserId?: number | null }).assignedUserId ?? null,
          note: 'Updated from Admin Enquiries',
          rowVersion: v.row.rowVersion,
        },
      }),
    onSuccess: (res) => {
      pushToast({ tone: 'success', title: 'Enquiry Updated' });
      setStatusEdit(null);
      if (res.data) setInspected(res.data);
      void qc.invalidateQueries({ queryKey: ['enquiries'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Update Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const prepareMut = useMutation({
    mutationFn: async (payload: { row: EnquiryRowDto; body: Record<string, unknown> }) =>
      apiRequest<PrepareQuotationResponse>(`/api/enquiries/${payload.row.id}/prepare-quotation`, {
        method: 'POST',
        body: payload.body,
      }),
    onSuccess: (res, vars) => {
      setResolveModal(null);
      if (res.data) {
        setPrepareSeed(res.data);
      } else {
        setPrepareSeed({
          enquiryId: vars.row.id,
          enquiryNo: vars.row.enquiryNo,
          customerName: clientDisplay(vars.row),
          suggestedRemarks: vars.row.subject ?? vars.row.message,
        });
      }
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Prepare Quotation Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const startConvertFlow = async (row: EnquiryRowDto) => {
    if (!canConvert) {
      pushToast({ tone: 'warning', title: 'Permission Required', body: 'QUOTATION.CREATE is required to convert enquiries.' });
      return;
    }
    if (row.convertedQuotationNo) {
      pushToast({ tone: 'info', title: 'Already Converted', body: `Linked quotation: ${row.convertedQuotationNo}` });
      return;
    }
    try {
      const mRes = await apiRequest<CustomerMatchDto>(`/api/enquiries/${row.id}/customer-match`);
      const match = mRes.data ?? {};
      if (match.exactMatch && !match.exactMatch.enquiryOnly) {
        prepareMut.mutate({ row, body: { partyId: match.exactMatch.id, createNew: false } });
        return;
      }
      setResolveModal({
        row,
        match,
        selectedPartyId: match.exactMatch?.id ? String(match.exactMatch.id) : '',
        createNew: !match.exactMatch && !(match.candidates?.length),
        customerName: row.companyName || row.fullName || '',
        contactPerson: row.fullName || '',
        gstin: match.exactMatch?.gstin ?? '',
        phone: row.phone ?? '',
        email: row.email ?? '',
        address: row.cityState ?? '',
      });
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Customer Match Failed', body: err instanceof Error ? err.message : 'Error' });
    }
  };

  const openInspect = (r: EnquiryRowDto) => {
    setWorkflowDraft({ status: r.status ?? 'NEW', priority: r.priority === 'MEDIUM' ? 'NORMAL' : r.priority || 'NORMAL', internalNotes: r.internalNotes ?? '' });
    setInspected(r);
  };

  const rows = query.data?.rows ?? [];
  const m = query.data?.metrics;
  const kpis: KpiCardItem[] = [
    { id: 'tot', label: 'Total Submissions', value: String(m?.totalCount ?? query.data?.totalRows ?? 0), icon: 'chat', tone: 'primary', sublabel: `${m?.rfqCount ?? 0} RFQ / ${m?.feedbackCount ?? 0} Feedback` },
    { id: 'new', label: 'New', value: String(m?.newCount ?? 0), icon: 'warning', tone: 'warning' },
    { id: 'rev', label: 'In Review', value: String(m?.inReviewCount ?? 0), icon: 'activity', tone: 'info' },
    { id: 'q', label: 'Quoted', value: String(m?.quotedCount ?? 0), icon: 'quotation', tone: 'indigo' },
    { id: 'won', label: 'Won', value: String(m?.wonCount ?? 0), icon: 'approve', tone: 'success', sublabel: m?.averageRating ? `Avg Rating: ${Number(m.averageRating).toFixed(1)} / 5` : 'Avg Rating: —' },
  ];

  // Exact 10-column 1:1 parity with Jasvi-Desktop EnquiriesList.fxml (Tab 1)
  const rfqColumns = useMemo<ColumnDef<EnquiryRowDto>[]>(
    () => [
      { accessorKey: 'enquiryNo', header: '# Reference No', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.enquiryNo}</span>, meta: { widthPercent: 11 } },
      { accessorKey: 'createdAt', header: 'Date', cell: ({ row }) => formatBusinessDateTime(row.original.createdAt), meta: { widthPercent: 10 } },
      { accessorKey: 'enquiryType', header: 'Type', cell: ({ row }) => <StatusBadge status={row.original.enquiryType ?? 'RFQ'} tone="info" />, meta: { widthPercent: 9, align: 'center' } },
      { id: 'client', header: 'Client / Company', cell: ({ row }) => <div><div className="font-semibold">{clientDisplay(row.original)}</div><div className="text-[11px] erp-fg-neutral">{row.original.cityState || ''}</div></div>, meta: { widthPercent: 15 } },
      { accessorKey: 'phone', header: 'Contact & Phone', meta: { widthPercent: 10 } },
      { id: 'details', header: 'Details', cell: ({ row }) => <span className="text-xs">{row.original.productSeries || row.original.subject || '—'}</span>, meta: { widthPercent: 12 } },
      { accessorKey: 'sourcePage', header: 'Source', cell: ({ row }) => <StatusBadge status={row.original.sourcePage || 'Website'} tone="neutral" />, meta: { widthPercent: 8, align: 'center' } },
      { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'NEW'} />, meta: { widthPercent: 8, align: 'center' } },
      {
        id: 'quote',
        header: 'Quotation No.',
        cell: ({ row }) => row.original.convertedQuotationNo ? (
          <ErpButton size="sm" roleVariant="ghost" onClick={() => openDeepLink({ moduleKey: 'QUOTATION', reference: row.original.convertedQuotationNo, source: 'Enquiries Register' })}>
            <span className="erp-mono erp-fg-indigo">{row.original.convertedQuotationNo}</span>
          </ErpButton>
        ) : '—',
        meta: { widthPercent: 10 },
      },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => (
          <ActionMenu
            items={[
              { id: 'view', label: 'View Details', icon: 'view', onSelect: () => openInspect(row.original) },
              ...(canConvert ? [{ id: 'pq', label: 'Convert to Quotation', icon: 'quotation' as const, onSelect: () => void startConvertFlow(row.original) }] : []),
              ...(canUpdateStatus ? [{ id: 'edit', label: 'Update Status', icon: 'edit' as const, onSelect: () => setStatusEdit({ row: row.original, status: row.original.status ?? 'NEW', priority: row.original.priority === 'MEDIUM' ? 'NORMAL' : row.original.priority || 'NORMAL', internalNotes: row.original.internalNotes ?? '' }) }] : []),
              ...(canComms ? [
                { id: 'wa', label: 'Send WhatsApp', icon: 'whatsapp' as const, dividerBefore: true, onSelect: () => setWaRow(row.original) },
                { id: 'em', label: 'Send Email', icon: 'email' as const, onSelect: () => setEmailRow(row.original) },
              ] : []),
              { id: 'copy', label: 'Copy Reference', icon: 'duplicate', onSelect: () => { void navigator.clipboard?.writeText(row.original.enquiryNo); pushToast({ tone: 'info', title: 'Copied', body: row.original.enquiryNo }); } },
            ]}
          />
        ),
        meta: { widthPercent: 8, align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canConvert, canUpdateStatus, canComms]
  );

  // Exact 11-column 1:1 parity with Jasvi-Desktop EnquiriesList.fxml (Tab 2 Feedback)
  const feedbackColumns = useMemo<ColumnDef<EnquiryRowDto>[]>(
    () => [
      { accessorKey: 'enquiryNo', header: '# Reference No', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.enquiryNo}</span>, meta: { widthPercent: 11 } },
      { accessorKey: 'createdAt', header: 'Date', cell: ({ row }) => formatBusinessDateTime(row.original.createdAt), meta: { widthPercent: 10 } },
      { accessorKey: 'fullName', header: 'End User', meta: { widthPercent: 11 } },
      { accessorKey: 'companyName', header: 'Company', meta: { widthPercent: 12 } },
      { accessorKey: 'phone', header: 'Mobile / Phone', meta: { widthPercent: 9 } },
      { accessorKey: 'email', header: 'Email', meta: { widthPercent: 12 } },
      { id: 'rating', header: 'Rating', cell: ({ row }) => row.original.rating ? <StatusBadge status={`${row.original.rating} / 5 ★`} tone={Number(row.original.rating) >= 4 ? 'success' : Number(row.original.rating) >= 3 ? 'warning' : 'danger'} /> : '—', meta: { widthPercent: 7, align: 'center' } },
      { accessorKey: 'message', header: 'Remarks', meta: { widthPercent: 10 } },
      { accessorKey: 'sourcePage', header: 'Source', cell: ({ row }) => <StatusBadge status={row.original.sourcePage || 'Website'} tone="neutral" />, meta: { widthPercent: 6, align: 'center' } },
      { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'NEW'} />, meta: { widthPercent: 6, align: 'center' } },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => (
          <ActionMenu
            items={[
              { id: 'view', label: 'View Details', icon: 'view', onSelect: () => openInspect(row.original) },
              ...(canUpdateStatus ? [{ id: 'edit', label: 'Update Status', icon: 'edit' as const, onSelect: () => setStatusEdit({ row: row.original, status: row.original.status ?? 'NEW', priority: row.original.priority === 'MEDIUM' ? 'NORMAL' : row.original.priority || 'NORMAL', internalNotes: row.original.internalNotes ?? '' }) }] : []),
              ...(canComms ? [
                { id: 'wa', label: 'Send WhatsApp', icon: 'whatsapp' as const, dividerBefore: true, onSelect: () => setWaRow(row.original) },
                { id: 'em', label: 'Send Email', icon: 'email' as const, onSelect: () => setEmailRow(row.original) },
              ] : []),
              { id: 'copy', label: 'Copy Reference', icon: 'duplicate', onSelect: () => { void navigator.clipboard?.writeText(row.original.enquiryNo); pushToast({ tone: 'info', title: 'Copied', body: row.original.enquiryNo }); } },
            ]}
          />
        ),
        meta: { widthPercent: 8, align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canUpdateStatus, canComms]
  );

  if (prepareSeed) {
    return (
      <QuotationEditorPage
        initialEnquiry={prepareSeed}
        onDone={() => {
          setPrepareSeed(null);
          void qc.invalidateQueries({ queryKey: ['enquiries'] });
        }}
      />
    );
  }

  return (
    <>
      <RegisterPageTemplate
        title="Website Enquiries & Client Feedback"
        subtitle="Manage Contact/RFQ leads and Client Feedback submissions separately with 1-click Quotation conversion"
        icon="chat"
        actions={
          <div className="flex gap-2">
            <ErpButton roleVariant={tab === 'RFQ_ALL' ? 'primary' : 'ghost'} size="sm" onClick={() => { setTab('RFQ_ALL'); setPage(1); setStatusFilter(''); }}>Enquiries & RFQs</ErpButton>
            <ErpButton roleVariant={tab === 'FEEDBACK' ? 'primary' : 'ghost'} size="sm" onClick={() => { setTab('FEEDBACK'); setPage(1); setStatusFilter(''); }}>Client Feedback</ErpButton>
            <ExportMenu
              onExportExcel={() => {
                const headers = ['Ref #', 'Date', 'Type', 'Company', 'Phone', 'Email', 'City/State', 'Status'];
                const out = rows.map((r) => [r.enquiryNo, r.createdAt ?? '', r.enquiryType ?? '', r.companyName ?? '', r.phone ?? '', r.email ?? '', r.cityState ?? '', r.status ?? '']);
                triggerXlsxDownload('enquiries.xlsx', tab === 'FEEDBACK' ? 'Feedback' : 'Enquiries', headers, out);
                recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'XLSX', moduleName: 'ENQUIRY', fileName: 'enquiries.xlsx', status: 'COMPLETED' });
              }}
              onExportCsv={() => {
                const headers = ['Ref #', 'Date', 'Type', 'Company', 'Phone', 'Email', 'City/State', 'Status'];
                const out = rows.map((r) => [r.enquiryNo, r.createdAt ?? '', r.enquiryType ?? '', r.companyName ?? '', r.phone ?? '', r.email ?? '', r.cityState ?? '', r.status ?? '']);
                triggerCsvDownload('enquiries.csv', headers, out);
                recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'CSV', moduleName: 'ENQUIRY', fileName: 'enquiries.csv', status: 'COMPLETED' });
              }}
              onExportPdf={() => {
                const headers = ['Ref #', 'Date', 'Type', 'Company', 'Phone', 'Email', 'City/State', 'Status'];
                const out = rows.map((r) => [r.enquiryNo, formatBusinessDateTime(r.createdAt), r.enquiryType ?? '', r.companyName ?? '', r.phone ?? '', r.email ?? '', r.cityState ?? '', r.status ?? '']);
                openPrintableRegisterPdf({ title: tab === 'FEEDBACK' ? 'Client Feedback Register' : 'Website Enquiries & RFQs', subtitle: `${out.length} record(s)`, headers, rows: out, moduleName: 'ENQUIRY' });
              }}
            />
            <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void query.refetch()}>Refresh</ErpButton>
          </div>
        }
        kpis={<KpiCardRow items={kpis} />}
        filters={
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <ErpInput placeholder="Search ref #, client, email, phone..." value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
            {tab === 'RFQ_ALL' ? (
              <ErpSelect value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value as typeof typeFilter); setPage(1); }}>
                <option value="RFQ_ALL">All RFQs</option>
                <option value="CONTACT_RFQ">CONTACT_RFQ</option>
                <option value="PRODUCT_RFQ">PRODUCT_RFQ</option>
                <option value="CATALOG_REQUEST">CATALOG_REQUEST</option>
              </ErpSelect>
            ) : <div />}
            <ErpSelect value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
              <option value="">All Statuses</option>
              {(tab === 'RFQ_ALL' ? ENQUIRY_STATUSES : FEEDBACK_STATUSES).map((s) => <option key={s} value={s}>{s}</option>)}
            </ErpSelect>
            <ErpButton roleVariant="ghost" size="sm" icon="cancel" onClick={() => { setQ(''); setTypeFilter('RFQ_ALL'); setStatusFilter(''); setPage(1); }}>Reset</ErpButton>
          </div>
        }
        table={
          <ErpDataTable
            data={rows}
            columns={tab === 'RFQ_ALL' ? rfqColumns : feedbackColumns}
            page={page}
            pageSize={25}
            totalRows={query.data?.totalRows ?? rows.length}
            onPageChange={setPage}
            onRowClick={openInspect}
            emptyMessage={query.isLoading ? 'Loading enquiries...' : 'No records found.'}
          />
        }
      />

      <DocumentInspectionModal
        open={Boolean(inspected)}
        icon="chat"
        docNumber={inspected?.enquiryNo ?? ''}
        partyName={inspected ? clientDisplay(inspected) : ''}
        status={inspected?.status ?? 'NEW'}
        badges={inspected ? [inspected.enquiryType ?? 'RFQ', inspected.priority || 'NORMAL'] : []}
        onCopyNumber={() => { if (inspected) { void navigator.clipboard?.writeText(inspected.enquiryNo); pushToast({ tone: 'info', title: 'Copied', body: inspected.enquiryNo }); } }}
        onClose={() => setInspected(null)}
        overviewCards={inspected ? [
          { label: 'Client / Company', value: clientDisplay(inspected), tone: 'info', icon: 'customer' },
          { label: 'Status', value: inspected.status ?? 'NEW', tone: 'primary', icon: 'activity' },
          { label: 'Priority', value: inspected.priority || 'NORMAL', tone: 'warning', icon: 'clock' },
          { label: 'Quotation No.', value: inspected.convertedQuotationNo || '—', tone: 'indigo', icon: 'quotation' },
        ] : []}
        tabs={inspected ? [
          {
            id: 'details',
            label: inspected.enquiryType === 'FEEDBACK' ? 'Feedback & Rating Details' : 'Requirements & Specifications',
            icon: 'view',
            content: (
              <div className="space-y-2 text-xs">
                <div className="erp-card p-3">Product: <strong>{inspected.productSeries || '—'}</strong> • Size: {inspected.npsSize || '—'} • Class: {inspected.pressureClass || '—'} • Body: {inspected.bodyMaterial || '—'} • Qty: {inspected.quantityText || '—'}</div>
                <div className="erp-card p-3"><div><strong>{inspected.subject}</strong></div><p className="m-0 mt-1">{inspected.message}</p></div>
                {inspected.convertedQuotationNo ? (
                  <div className="erp-card p-3 flex items-center gap-2">
                    <span>Linked Quotation:</span>
                    <ErpButton size="sm" roleVariant="view" icon="link" onClick={() => openDeepLink({ moduleKey: 'QUOTATION', reference: inspected.convertedQuotationNo, source: 'Enquiry Inspector' })}>{inspected.convertedQuotationNo}</ErpButton>
                  </div>
                ) : null}
              </div>
            ),
          },
          {
            id: 'workflow',
            label: 'Follow-Up & Workflow',
            icon: 'clock',
            content: (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField label="Status" htmlFor="iw-st">
                    <ErpSelect id="iw-st" value={workflowDraft.status} onChange={(e) => setWorkflowDraft((p) => ({ ...p, status: e.target.value }))}>
                      {(inspected.enquiryType === 'FEEDBACK' ? FEEDBACK_STATUSES : ENQUIRY_STATUSES).map((s) => <option key={s} value={s}>{s}</option>)}
                    </ErpSelect>
                  </FormField>
                  <FormField label="Priority" htmlFor="iw-pr">
                    <ErpSelect id="iw-pr" value={workflowDraft.priority} onChange={(e) => setWorkflowDraft((p) => ({ ...p, priority: e.target.value }))}>
                      {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
                    </ErpSelect>
                  </FormField>
                </div>
                <FormField label="Internal Notes" htmlFor="iw-nt"><ErpTextarea id="iw-nt" rows={4} value={workflowDraft.internalNotes} onChange={(e) => setWorkflowDraft((p) => ({ ...p, internalNotes: e.target.value }))} /></FormField>
                {canUpdateStatus ? (
                  <div className="flex justify-end gap-2">
                    <ErpButton size="sm" roleVariant="save" disabled={statusMut.isPending} onClick={() => statusMut.mutate({ row: inspected, ...workflowDraft })}>Save Status & Notes</ErpButton>
                  </div>
                ) : null}
              </div>
            ),
          },
          {
            id: 'activity',
            label: 'Activity Log',
            icon: 'audit',
            badge: detailQ.data?.activity?.length ?? 0,
            content: (
              <div className="space-y-1.5 text-xs">
                {detailQ.isLoading ? <p className="erp-fg-neutral m-0">Loading activity...</p> : (detailQ.data?.activity ?? []).length === 0 ? <p className="erp-fg-neutral m-0">No activity recorded.</p> : (detailQ.data?.activity ?? []).map((a, i) => (
                  <div key={String(a.id ?? i)} className="erp-card p-2.5">
                    <strong>{a.actionType ?? 'UPDATE'}</strong> • {a.actorUsername ?? 'System'} • {formatBusinessDateTime(a.createdAt)}
                    {a.detail ? <div className="erp-fg-neutral mt-0.5">{a.detail}</div> : null}
                  </div>
                ))}
              </div>
            ),
          },
        ] : []}
        dockActions={inspected ? [
          ...(inspected.enquiryType !== 'FEEDBACK' ? [
            inspected.convertedQuotationNo
              ? { id: 'oq', label: `Open Quotation (${inspected.convertedQuotationNo})`, icon: 'link' as const, roleVariant: 'primary' as const, onClick: () => openDeepLink({ moduleKey: 'QUOTATION', reference: inspected.convertedQuotationNo, source: 'Enquiry Inspector' }) }
              : { id: 'pq', label: 'Convert to Quotation', icon: 'quotation' as const, roleVariant: 'primary' as const, disabled: !canConvert, onClick: () => void startConvertFlow(inspected) },
          ] : []),
          { id: 'saveSt', label: 'Save Status & Notes', icon: 'save', roleVariant: 'save', disabled: !canUpdateStatus || statusMut.isPending, onClick: () => statusMut.mutate({ row: inspected, ...workflowDraft }) },
          { id: 'em', label: 'Email', icon: 'email', roleVariant: 'comms', disabled: !canComms, onClick: () => setEmailRow(inspected) },
          { id: 'wa', label: 'WhatsApp', icon: 'whatsapp', roleVariant: 'save', disabled: !canComms, onClick: () => setWaRow(inspected) },
          { id: 'close', label: 'Close', icon: 'cancel', roleVariant: 'ghost', onClick: () => setInspected(null) },
        ] : []}
      />

      <ModalFrame open={Boolean(resolveModal)} size="lg" title={`Resolve Customer — ${resolveModal?.row.enquiryNo ?? ''}`} icon="customer" onClose={() => setResolveModal(null)}>
        {resolveModal ? (
          <form
            className="space-y-3 text-xs"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              if (resolveModal.createNew) {
                if (!resolveModal.customerName.trim()) {
                  pushToast({ tone: 'warning', title: 'Name Required' });
                  return;
                }
                const gstCheck = validateGstin(resolveModal.gstin);
                if (!gstCheck.valid) {
                  pushToast({ tone: 'warning', title: 'Invalid GSTIN', body: gstCheck.error });
                  return;
                }
                prepareMut.mutate({
                  row: resolveModal.row,
                  body: {
                    createNew: true,
                    customerName: resolveModal.customerName.trim(),
                    contactPerson: resolveModal.contactPerson.trim(),
                    gstin: gstCheck.normalized,
                    phone: resolveModal.phone.trim(),
                    email: resolveModal.email.trim(),
                    address: resolveModal.address.trim(),
                  },
                });
              } else {
                if (!resolveModal.selectedPartyId) {
                  pushToast({ tone: 'warning', title: 'Select a Customer' });
                  return;
                }
                const picked = (resolveModal.match.candidates ?? []).find((c) => String(c.id) === resolveModal.selectedPartyId)
                  ?? (resolveModal.match.exactMatch && String(resolveModal.match.exactMatch.id) === resolveModal.selectedPartyId ? resolveModal.match.exactMatch : undefined);
                if (picked && picked.active === false) {
                  pushToast({ tone: 'warning', title: 'Customer Is Inactive', body: 'Select an active customer before converting.' });
                  return;
                }
                let finalGstin: string | undefined;
                if (picked?.enquiryOnly) {
                  const gstCheck = validateGstin(resolveModal.gstin);
                  if (!gstCheck.valid) {
                    pushToast({ tone: 'warning', title: 'GSTIN Required for Provisional Customer', body: gstCheck.error });
                    return;
                  }
                  finalGstin = gstCheck.normalized;
                }
                prepareMut.mutate({
                  row: resolveModal.row,
                  body: { partyId: Number(resolveModal.selectedPartyId), createNew: false, gstin: finalGstin },
                });
              }
            }}
          >
            <div className="flex gap-2">
              <ErpButton size="sm" roleVariant={!resolveModal.createNew ? 'primary' : 'ghost'} onClick={() => setResolveModal((p) => (p ? { ...p, createNew: false } : p))}>Link Existing Customer</ErpButton>
              <ErpButton size="sm" roleVariant={resolveModal.createNew ? 'primary' : 'ghost'} onClick={() => setResolveModal((p) => (p ? { ...p, createNew: true } : p))}>Create New Customer</ErpButton>
            </div>
            {!resolveModal.createNew ? (
              <div className="space-y-3">
                <FormField label="Matching Customer" htmlFor="rm-c">
                  <ErpSelect id="rm-c" value={resolveModal.selectedPartyId} onChange={(e) => setResolveModal((p) => (p ? { ...p, selectedPartyId: e.target.value } : p))}>
                    <option value="">Select Customer...</option>
                    {resolveModal.match.exactMatch ? (
                      <option value={String(resolveModal.match.exactMatch.id)}>
                        {resolveModal.match.exactMatch.name} ({resolveModal.match.exactMatch.code ?? ''}){resolveModal.match.exactMatch.enquiryOnly ? ' [ENQUIRY • NO GSTIN]' : ''}
                      </option>
                    ) : null}
                    {(resolveModal.match.candidates ?? [])
                      .filter((c) => c.id !== resolveModal.match.exactMatch?.id)
                      .map((c) => (
                        <option key={c.id} value={String(c.id)}>
                          {c.name} ({c.code ?? ''}){c.active === false ? ' [INACTIVE]' : ''}{c.enquiryOnly ? ' [ENQUIRY • NO GSTIN]' : ''}
                        </option>
                      ))}
                  </ErpSelect>
                </FormField>
                {(() => {
                  const picked = (resolveModal.match.candidates ?? []).find((c) => String(c.id) === resolveModal.selectedPartyId)
                    ?? (resolveModal.match.exactMatch && String(resolveModal.match.exactMatch.id) === resolveModal.selectedPartyId ? resolveModal.match.exactMatch : undefined);
                  return picked?.enquiryOnly ? (
                    <FormField label="Complete GSTIN (15-char)" required htmlFor="rm-eg">
                      <ErpInput id="rm-eg" value={resolveModal.gstin} onChange={(e) => setResolveModal((p) => (p ? { ...p, gstin: e.target.value.toUpperCase() } : p))} />
                    </FormField>
                  ) : null;
                })()}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField label="Customer Name" required htmlFor="rm-n"><ErpInput id="rm-n" value={resolveModal.customerName} onChange={(e) => setResolveModal((p) => (p ? { ...p, customerName: e.target.value } : p))} /></FormField>
                <FormField label="Contact Person" htmlFor="rm-cp"><ErpInput id="rm-cp" value={resolveModal.contactPerson} onChange={(e) => setResolveModal((p) => (p ? { ...p, contactPerson: e.target.value } : p))} /></FormField>
                <FormField label="GSTIN (15-char)" required htmlFor="rm-g"><ErpInput id="rm-g" value={resolveModal.gstin} onChange={(e) => setResolveModal((p) => (p ? { ...p, gstin: e.target.value.toUpperCase() } : p))} /></FormField>
                <FormField label="Phone" htmlFor="rm-p"><ErpInput id="rm-p" value={resolveModal.phone} onChange={(e) => setResolveModal((p) => (p ? { ...p, phone: e.target.value } : p))} /></FormField>
                <FormField label="Email" htmlFor="rm-e"><ErpInput id="rm-e" value={resolveModal.email} onChange={(e) => setResolveModal((p) => (p ? { ...p, email: e.target.value } : p))} /></FormField>
                <FormField label="City / Address" htmlFor="rm-a"><ErpInput id="rm-a" value={resolveModal.address} onChange={(e) => setResolveModal((p) => (p ? { ...p, address: e.target.value } : p))} /></FormField>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <ErpButton roleVariant="ghost" onClick={() => setResolveModal(null)}>Cancel</ErpButton>
              <ErpButton type="submit" roleVariant="save" disabled={prepareMut.isPending}>Proceed to Quotation</ErpButton>
            </div>
          </form>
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
                  {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
                </ErpSelect>
              </FormField>
            </div>
            <FormField label="Internal Notes" htmlFor="en-nt"><ErpTextarea id="en-nt" rows={3} value={statusEdit.internalNotes} onChange={(e) => setStatusEdit((p) => (p ? { ...p, internalNotes: e.target.value } : p))} /></FormField>
            <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setStatusEdit(null)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="save" disabled={statusMut.isPending}>Save</ErpButton></div>
          </form>
        ) : null}
      </ModalFrame>

      {emailRow ? (
        <EmailDispatchModal
          open
          onClose={() => setEmailRow(null)}
          entityType="ENQUIRY"
          entityId={emailRow.id}
          referenceNo={emailRow.enquiryNo}
          defaultRecipient={emailRow.email ?? ''}
          defaultSubject={`Re: ${emailRow.subject || emailRow.enquiryNo}${companyName ? ` — ${companyName}` : ''}`}
          defaultBody={`Dear ${clientDisplay(emailRow)},\n\nThank you for your ${emailRow.enquiryType === 'FEEDBACK' ? 'feedback' : 'enquiry'} (${emailRow.enquiryNo})${companyName ? ` to ${companyName}` : ''}.`}
          partyName={clientDisplay(emailRow)}
          statusBadge={emailRow.status}
          onSent={() => void qc.invalidateQueries({ queryKey: ['enquiries'] })}
        />
      ) : null}
      {waRow ? (
        <WhatsappDispatchModal
          open
          onClose={() => setWaRow(null)}
          documentType="ENQUIRY"
          documentNumber={waRow.enquiryNo}
          documentId={waRow.id}
          defaultPhone={waRow.phone ?? ''}
          defaultMessage={`Hello ${clientDisplay(waRow)}, thank you for your ${waRow.enquiryType === 'FEEDBACK' ? 'feedback' : 'enquiry'} ${waRow.enquiryNo}.`}
          rowVersion={waRow.rowVersion}
          partyName={clientDisplay(waRow)}
          onSent={() => void qc.invalidateQueries({ queryKey: ['enquiries'] })}
        />
      ) : null}
    </>
  );
}
