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

interface ReturnRow {
  id?: number | string;
  returnNo?: string;
  returnDate?: string;
  party?: string;
  status?: string;
  totalAmount?: number;
}

export function SalesReturnsPage() {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const { pushToast } = useToast();
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ['returns', 'sales', page, q],
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams({ type: 'SALES', page: String(Math.max(0, page - 1)), size: '25' });
      if (q.trim()) p.set('q', q.trim());
      return (await apiRequest<{ rows?: ReturnRow[]; totalRows?: number }>(`/api/returns/page?${p.toString()}`, { signal })).data;
    },
  });

  const actionMut = useMutation({
    mutationFn: async (url: string) => apiRequest(url, { method: 'POST' }),
    onSuccess: (res) => {
      pushToast({ tone: res.staged ? 'warning' : 'success', title: res.staged ? 'Staged (HTTP 202)' : 'Return Updated' });
      void qc.invalidateQueries({ queryKey: ['returns', 'sales'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Action Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const rows = (query.data?.rows ?? []).map((r, i) => ({ ...r, id: r.id ?? r.returnNo ?? i }));

  const columns = useMemo<ColumnDef<ReturnRow & { id: number | string }>[]>(
    () => [
      { accessorKey: 'returnNo', header: 'Return #', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.returnNo}</span>, meta: { widthPercent: 18 } },
      { accessorKey: 'returnDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.returnDate), meta: { widthPercent: 13 } },
      { accessorKey: 'party', header: 'Customer', meta: { widthPercent: 29 } },
      { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'PENDING'} />, meta: { widthPercent: 14, align: 'center' } },
      { accessorKey: 'totalAmount', header: 'Amount', cell: ({ row }) => <span className="erp-mono erp-fg-warning font-bold">{formatInr(row.original.totalAmount ?? 0)}</span>, meta: { widthPercent: 14, align: 'right' } },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => {
          const no = encodeURIComponent(row.original.returnNo ?? '');
          return (
            <ActionMenu
              items={[
                { id: 'app', label: 'Approve', icon: 'approve', onSelect: () => actionMut.mutate(`/api/returns/${no}/approve`) },
                { id: 'rej', label: 'Reject', icon: 'reject', onSelect: () => actionMut.mutate(`/api/returns/${no}/reject?reason=Rejected%20via%20Web%20Admin`) },
                { id: 'can', label: 'Cancel', icon: 'delete', dividerBefore: true, onSelect: () => actionMut.mutate(`/api/returns/${no}/cancel?sales=true`) },
              ]}
            />
          );
        },
        meta: { widthPercent: 12, align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  return (
    <RegisterPageTemplate
      title="Sales Returns"
      subtitle="Live sales returns from /api/returns/page?type=SALES"
      icon="return"
      actions={<ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void query.refetch()}>Refresh</ErpButton>}
      filters={<ErpInput placeholder="Search return no or customer..." value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />}
      table={
        <ErpDataTable
          data={rows}
          columns={columns}
          page={page}
          pageSize={25}
          totalRows={query.data?.totalRows ?? rows.length}
          onPageChange={setPage}
          emptyMessage={query.isLoading ? 'Loading sales returns...' : 'No sales returns found.'}
        />
      }
    />
  );
}
