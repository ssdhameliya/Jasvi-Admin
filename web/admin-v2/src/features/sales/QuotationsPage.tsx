import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu } from '../../components/erp/ActionMenu';
import { ErpButton, ErpInput, StatusBadge } from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { useToast } from '../../components/erp/ToastProvider';
import { RegisterPageTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import { formatBusinessDate, formatInr } from '../../core/clock/businessClock';

interface QuotationRow {
  id: number;
  quotationNo?: string;
  quotationDate?: string;
  customer?: string;
  status?: string;
  totalAmount?: number;
  rowVersion?: number;
}

export function QuotationsPage() {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const { pushToast } = useToast();
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ['quotations', page, q],
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams({ page: String(Math.max(0, page - 1)), size: '25' });
      if (q.trim()) p.set('q', q.trim());
      return (await apiRequest<{ rows?: QuotationRow[]; totalRows?: number }>(`/api/quotations/page?${p.toString()}`, { signal })).data;
    },
  });

  const mut = useMutation({
    mutationFn: async ({ url, method }: { url: string; method: 'POST' | 'DELETE' }) => apiRequest(url, { method }),
    onSuccess: (res) => {
      pushToast({ tone: res.staged ? 'warning' : 'success', title: res.staged ? 'Staged (HTTP 202)' : 'Quotation Updated' });
      void qc.invalidateQueries({ queryKey: ['quotations'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Action Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const columns = useMemo<ColumnDef<QuotationRow>[]>(
    () => [
      { accessorKey: 'quotationNo', header: 'Quotation #', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.quotationNo}</span>, meta: { widthPercent: 18 } },
      { accessorKey: 'quotationDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.quotationDate), meta: { widthPercent: 12 } },
      { accessorKey: 'customer', header: 'Customer', meta: { widthPercent: 30 } },
      { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'DRAFT'} />, meta: { widthPercent: 14, align: 'center' } },
      { accessorKey: 'totalAmount', header: 'Total', cell: ({ row }) => <span className="erp-mono erp-fg-success font-bold">{formatInr(row.original.totalAmount ?? 0)}</span>, meta: { widthPercent: 14, align: 'right' } },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => (
          <ActionMenu
            items={[
              { id: 'conv', label: 'Convert to Sale', icon: 'transfer', onSelect: () => mut.mutate({ url: `/api/quotations/${row.original.id}/convert?rowVersion=${row.original.rowVersion ?? 0}`, method: 'POST' }) },
              { id: 'dup', label: 'Duplicate', icon: 'duplicate', onSelect: () => mut.mutate({ url: `/api/quotations/${row.original.id}/duplicate`, method: 'POST' }) },
              { id: 'sent', label: 'Mark Sent', icon: 'send', onSelect: () => mut.mutate({ url: `/api/quotations/${row.original.id}/sent?channel=EMAIL&rowVersion=${row.original.rowVersion ?? 0}`, method: 'POST' }) },
              { id: 'del', label: 'Delete', icon: 'delete', dividerBefore: true, onSelect: () => mut.mutate({ url: `/api/quotations/${row.original.id}`, method: 'DELETE' }) },
            ]}
          />
        ),
        meta: { widthPercent: 12, align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  return (
    <RegisterPageTemplate
      title="Quotations"
      subtitle="Live quotations from /api/quotations/page"
      icon="quotation"
      actions={<ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void query.refetch()}>Refresh</ErpButton>}
      filters={<ErpInput placeholder="Search quotation or customer..." value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />}
      table={
        <ErpDataTable
          data={query.data?.rows ?? []}
          columns={columns}
          page={page}
          pageSize={25}
          totalRows={query.data?.totalRows ?? 0}
          onPageChange={setPage}
          emptyMessage={query.isLoading ? 'Loading quotations...' : 'No quotations found.'}
        />
      }
    />
  );
}
