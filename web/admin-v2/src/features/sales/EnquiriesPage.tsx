import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu } from '../../components/erp/ActionMenu';
import { ErpButton, ErpInput, StatusBadge } from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { useToast } from '../../components/erp/ToastProvider';
import { RegisterPageTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';

interface EnquiryRow {
  id: number;
  enquiryNo?: string;
  partyName?: string;
  email?: string;
  phone?: string;
  enquiryType?: string;
  status?: string;
  linkedQuotationNo?: string;
}

export function EnquiriesPage() {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const { pushToast } = useToast();
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ['enquiries', page, q],
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams({ page: String(Math.max(0, page - 1)), size: '25' });
      if (q.trim()) p.set('q', q.trim());
      return (await apiRequest<{ rows?: EnquiryRow[]; totalRows?: number }>(`/api/enquiries/page?${p.toString()}`, { signal })).data;
    },
  });

  const statusMut = useMutation({
    mutationFn: async ({ id, status }: { id: number; status: string }) =>
      apiRequest(`/api/enquiries/${id}/status`, { method: 'PUT', body: { status } }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Enquiry Status Updated' });
      void qc.invalidateQueries({ queryKey: ['enquiries'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Update Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const columns = useMemo<ColumnDef<EnquiryRow>[]>(
    () => [
      { accessorKey: 'enquiryNo', header: 'Enquiry #', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.enquiryNo ?? row.original.id}</span>, meta: { widthPercent: 16 } },
      { accessorKey: 'partyName', header: 'Party', meta: { widthPercent: 24 } },
      { accessorKey: 'phone', header: 'Phone', meta: { widthPercent: 14 } },
      { accessorKey: 'linkedQuotationNo', header: 'Linked Quotation', cell: ({ row }) => <span className="erp-mono erp-fg-indigo">{row.original.linkedQuotationNo ?? '—'}</span>, meta: { widthPercent: 18 } },
      { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'NEW'} />, meta: { widthPercent: 14, align: 'center' } },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => (
          <ActionMenu
            items={[
              { id: 'inprog', label: 'Mark In Progress', icon: 'activity', onSelect: () => statusMut.mutate({ id: row.original.id, status: 'IN_PROGRESS' }) },
              { id: 'quoted', label: 'Mark Quoted', icon: 'quotation', onSelect: () => statusMut.mutate({ id: row.original.id, status: 'QUOTED' }) },
              { id: 'closed', label: 'Mark Closed', icon: 'approve', onSelect: () => statusMut.mutate({ id: row.original.id, status: 'CLOSED' }) },
            ]}
          />
        ),
        meta: { widthPercent: 14, align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  return (
    <RegisterPageTemplate
      title="Enquiries & Bidirectional Quotes"
      subtitle="Live enquiries from /api/enquiries/page"
      icon="chat"
      actions={<ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void query.refetch()}>Refresh</ErpButton>}
      filters={<ErpInput placeholder="Search enquiry or party..." value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />}
      table={
        <ErpDataTable
          data={query.data?.rows ?? []}
          columns={columns}
          page={page}
          pageSize={25}
          totalRows={query.data?.totalRows ?? 0}
          onPageChange={setPage}
          emptyMessage={query.isLoading ? 'Loading enquiries...' : 'No enquiries found.'}
        />
      }
    />
  );
}
