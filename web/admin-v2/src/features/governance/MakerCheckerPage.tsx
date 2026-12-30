import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu } from '../../components/erp/ActionMenu';
import { ErpButton, ErpInput, ErpSelect, FormField, StatusBadge } from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { KpiCardRow } from '../../components/erp/KpiCardRow';
import { useToast } from '../../components/erp/ToastProvider';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { RegisterPageTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import { formatInr } from '../../core/clock/businessClock';

interface ApprovalRow {
  id: number;
  module?: string;
  actionType?: string;
  entityRef?: string;
  makerUsername?: string;
  status?: string;
  amount?: number;
  beforeSnapshotJson?: string;
  payloadJson?: string;
  revisionComment?: string;
}

export function MakerCheckerPage() {
  const [statusFilter, setStatusFilter] = useState('PENDING');
  const [diffRow, setDiffRow] = useState<ApprovalRow | null>(null);
  const [rejectRow, setRejectRow] = useState<ApprovalRow | null>(null);
  const [reason, setReason] = useState('');
  const { pushToast } = useToast();
  const qc = useQueryClient();

  const summaryQuery = useQuery({
    queryKey: ['maker-checker', 'summary'],
    queryFn: async ({ signal }) => (await apiRequest<Record<string, unknown>>('/api/maker-checker/summary', { signal })).data,
  });

  const listQuery = useQuery({
    queryKey: ['maker-checker', 'requests', statusFilter],
    queryFn: async ({ signal }) => {
      const url = statusFilter ? `/api/maker-checker/requests?status=${encodeURIComponent(statusFilter)}` : '/api/maker-checker/requests';
      const res = await apiRequest<ApprovalRow[] | { rows?: ApprovalRow[]; items?: ApprovalRow[] }>(url, { signal });
      return Array.isArray(res.data) ? res.data : res.data?.rows ?? res.data?.items ?? [];
    },
  });

  const decisionMut = useMutation({
    mutationFn: async ({ id, action, body }: { id: number; action: 'approve' | 'reject' | 'withdraw'; body?: unknown }) =>
      apiRequest(`/api/maker-checker/requests/${id}/${action}`, { method: 'POST', body }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Maker/Checker Decision Recorded' });
      setRejectRow(null);
      setReason('');
      setDiffRow(null);
      void qc.invalidateQueries({ queryKey: ['maker-checker'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Decision Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const columns = useMemo<ColumnDef<ApprovalRow>[]>(
    () => [
      { accessorKey: 'id', header: 'Req #', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">#{row.original.id}</span>, meta: { widthPercent: 8 } },
      { accessorKey: 'module', header: 'Module', cell: ({ row }) => <StatusBadge status={row.original.module ?? 'MODULE'} tone="indigo" />, meta: { widthPercent: 16, align: 'center' } },
      { accessorKey: 'entityRef', header: 'Reference', cell: ({ row }) => <span className="erp-mono">{row.original.entityRef ?? '—'}</span>, meta: { widthPercent: 20 } },
      { accessorKey: 'makerUsername', header: 'Maker', meta: { widthPercent: 16 } },
      { accessorKey: 'amount', header: 'Amount', cell: ({ row }) => <span className="erp-mono erp-fg-success">{formatInr(row.original.amount ?? 0)}</span>, meta: { widthPercent: 14, align: 'right' } },
      { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'PENDING'} />, meta: { widthPercent: 14, align: 'center' } },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => (
          <ActionMenu items={[
            { id: 'diff', label: 'Old vs New Diff', icon: 'view', onSelect: () => setDiffRow(row.original) },
            { id: 'app', label: 'Approve', icon: 'approve', dividerBefore: true, onSelect: () => decisionMut.mutate({ id: row.original.id, action: 'approve', body: { comment: '' } }) },
            { id: 'rej', label: 'Reject', icon: 'reject', onSelect: () => setRejectRow(row.original) },
            { id: 'wd', label: 'Withdraw', icon: 'return', dividerBefore: true, onSelect: () => decisionMut.mutate({ id: row.original.id, action: 'withdraw' }) },
          ]} />
        ),
        meta: { widthPercent: 12, align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const s = summaryQuery.data;

  return (
    <>
      <RegisterPageTemplate
        title="Universal Maker / Checker Center"
        subtitle="v12.0.24 approval queue with Old-vs-New JSON diffing (/api/maker-checker/*)"
        icon="makerChecker"
        actions={<ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void qc.invalidateQueries({ queryKey: ['maker-checker'] })}>Refresh</ErpButton>}
        kpis={
          <KpiCardRow items={[
            { id: 'pend', label: 'Pending Queue', value: String(s?.pendingCount ?? s?.pending ?? 0), icon: 'makerChecker', tone: 'warning' },
            { id: 'app', label: 'Approved', value: String(s?.approvedCount ?? s?.approved ?? 0), icon: 'approve', tone: 'success' },
            { id: 'rej', label: 'Rejected', value: String(s?.rejectedCount ?? s?.rejected ?? 0), icon: 'reject', tone: 'danger' },
            { id: 'sla', label: 'Overdue SLA', value: String(s?.overdueCount ?? s?.overdue ?? 0), icon: 'clock', tone: 'orange' },
          ]} />
        }
        filters={
          <div className="w-56">
            <ErpSelect value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="PENDING">PENDING</option>
              <option value="APPROVED">APPROVED</option>
              <option value="REJECTED">REJECTED</option>
              <option value="WITHDRAWN">WITHDRAWN</option>
              <option value="">All Statuses</option>
            </ErpSelect>
          </div>
        }
        table={<ErpDataTable data={listQuery.data ?? []} columns={columns} emptyMessage={listQuery.isLoading ? 'Loading approvals...' : 'No Maker/Checker requests.'} />}
      />

      <ModalFrame open={Boolean(diffRow)} size="xl" title={`Old vs New Diff — Request #${diffRow?.id ?? ''}`} subtitle={`${diffRow?.module ?? ''} • ${diffRow?.entityRef ?? ''}`} icon="view" onClose={() => setDiffRow(null)}>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="erp-card p-3 space-y-2">
            <StatusBadge status="BEFORE (OLD)" tone="danger" />
            <pre className="erp-mono whitespace-pre-wrap break-all m-0">{diffRow?.beforeSnapshotJson || '(No prior snapshot — new record)'}</pre>
          </div>
          <div className="erp-card p-3 space-y-2">
            <StatusBadge status="AFTER (PROPOSED)" tone="success" />
            <pre className="erp-mono whitespace-pre-wrap break-all m-0">{diffRow?.payloadJson || '(No payload)'}</pre>
          </div>
        </div>
      </ModalFrame>

      <ModalFrame open={Boolean(rejectRow)} title={`Reject Request #${rejectRow?.id ?? ''}`} icon="reject" onClose={() => setRejectRow(null)}>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (rejectRow) decisionMut.mutate({ id: rejectRow.id, action: 'reject', body: { reason, comment: reason } }); }}>
          <FormField label="Rejection Reason" icon="edit" required htmlFor="mc-rsn"><ErpInput id="mc-rsn" value={reason} onChange={(e) => setReason(e.target.value)} /></FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setRejectRow(null)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="reject" disabled={decisionMut.isPending}>Confirm Reject</ErpButton>
          </div>
        </form>
      </ModalFrame>
    </>
  );
}
