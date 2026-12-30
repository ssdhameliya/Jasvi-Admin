import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu } from '../../components/erp/ActionMenu';
import { ErpButton, StatusBadge } from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { useToast } from '../../components/erp/ToastProvider';
import { RegisterPageTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import { formatBusinessDate, formatInr } from '../../core/clock/businessClock';

interface CreditNoteRow {
  id: number;
  creditNoteNo?: string;
  noteDate?: string;
  originalInvoiceNo?: string;
  partyName?: string;
  status?: string;
  totalAmount?: number;
}

export function CreditNotesPage() {
  const { pushToast } = useToast();
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ['credit-notes'],
    queryFn: async ({ signal }) => (await apiRequest<CreditNoteRow[]>('/api/credit-notes', { signal })).data ?? [],
  });

  const cancelMut = useMutation({
    mutationFn: async (id: number) => apiRequest(`/api/credit-notes/${id}/cancel`, { method: 'POST' }),
    onSuccess: (res) => {
      pushToast({ tone: res.staged ? 'warning' : 'success', title: res.staged ? 'Staged (HTTP 202)' : 'Credit Note Cancelled' });
      void qc.invalidateQueries({ queryKey: ['credit-notes'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Cancel Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const columns = useMemo<ColumnDef<CreditNoteRow>[]>(
    () => [
      { accessorKey: 'creditNoteNo', header: 'Credit Note #', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.creditNoteNo}</span>, meta: { widthPercent: 18 } },
      { accessorKey: 'noteDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.noteDate), meta: { widthPercent: 12 } },
      { accessorKey: 'originalInvoiceNo', header: 'Original Invoice', cell: ({ row }) => <span className="erp-mono erp-fg-indigo">{row.original.originalInvoiceNo ?? '—'}</span>, meta: { widthPercent: 18 } },
      { accessorKey: 'partyName', header: 'Customer', meta: { widthPercent: 22 } },
      { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'ACTIVE'} />, meta: { widthPercent: 10, align: 'center' } },
      { accessorKey: 'totalAmount', header: 'Total', cell: ({ row }) => <span className="erp-mono erp-fg-warning font-bold">{formatInr(row.original.totalAmount ?? 0)}</span>, meta: { widthPercent: 12, align: 'right' } },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => (
          <ActionMenu items={[{ id: 'cancel', label: 'Cancel Note', icon: 'delete', onSelect: () => cancelMut.mutate(row.original.id) }]} />
        ),
        meta: { widthPercent: 8, align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  return (
    <RegisterPageTemplate
      title="Credit Notes"
      subtitle="Live credit notes from /api/credit-notes"
      icon="sales"
      actions={<ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void query.refetch()}>Refresh</ErpButton>}
      table={<ErpDataTable data={query.data ?? []} columns={columns} emptyMessage={query.isLoading ? 'Loading credit notes...' : 'No credit notes found.'} />}
    />
  );
}
