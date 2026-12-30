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

interface DebitNoteRow { id: number; debitNoteNo?: string; noteDate?: string; originalInvoiceNo?: string; partyName?: string; status?: string; totalAmount?: number; }

export function DebitNotesPage() {
  const { pushToast } = useToast();
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ['debit-notes'],
    queryFn: async ({ signal }) => (await apiRequest<DebitNoteRow[]>('/api/debit-notes', { signal })).data ?? [],
  });

  const cancelMut = useMutation({
    mutationFn: async (id: number) => apiRequest(`/api/debit-notes/${id}/cancel`, { method: 'POST' }),
    onSuccess: (res) => {
      pushToast({ tone: res.staged ? 'warning' : 'success', title: res.staged ? 'Staged (HTTP 202)' : 'Debit Note Cancelled' });
      void qc.invalidateQueries({ queryKey: ['debit-notes'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Cancel Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const columns = useMemo<ColumnDef<DebitNoteRow>[]>(
    () => [
      { accessorKey: 'debitNoteNo', header: 'Debit Note #', cell: ({ row }) => <span className="erp-mono erp-fg-orange font-bold">{row.original.debitNoteNo}</span>, meta: { widthPercent: 18 } },
      { accessorKey: 'noteDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.noteDate), meta: { widthPercent: 12 } },
      { accessorKey: 'originalInvoiceNo', header: 'Original Bill', cell: ({ row }) => <span className="erp-mono erp-fg-indigo">{row.original.originalInvoiceNo ?? '—'}</span>, meta: { widthPercent: 18 } },
      { accessorKey: 'partyName', header: 'Supplier', meta: { widthPercent: 22 } },
      { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'ACTIVE'} />, meta: { widthPercent: 10, align: 'center' } },
      { accessorKey: 'totalAmount', header: 'Total', cell: ({ row }) => <span className="erp-mono erp-fg-warning font-bold">{formatInr(row.original.totalAmount ?? 0)}</span>, meta: { widthPercent: 12, align: 'right' } },
      { id: 'actions', header: 'Actions', cell: ({ row }) => <ActionMenu items={[{ id: 'cancel', label: 'Cancel Note', icon: 'delete', onSelect: () => cancelMut.mutate(row.original.id) }]} />, meta: { widthPercent: 8, align: 'center' } },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  return (
    <RegisterPageTemplate
      title="Debit Notes"
      subtitle="Live debit notes from /api/debit-notes"
      icon="purchase"
      actions={<ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void query.refetch()}>Refresh</ErpButton>}
      table={<ErpDataTable data={query.data ?? []} columns={columns} emptyMessage={query.isLoading ? 'Loading debit notes...' : 'No debit notes found.'} />}
    />
  );
}
