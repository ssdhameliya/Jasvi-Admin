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
import type { MakerCheckerRequestRow, MakerCheckerSummaryDto } from '../../core/api/governanceTypes';
import { formatInr } from '../../core/clock/businessClock';

export function MakerCheckerPage() {
  const [statusFilter, setStatusFilter] = useState('PENDING');
  const [diffRow, setDiffRow] = useState<MakerCheckerRequestRow | null>(null);
  const [rejectRow, setRejectRow] = useState<MakerCheckerRequestRow | null>(null);
  const [reason, setReason] = useState('');
  const { pushToast } = useToast();
  const qc = useQueryClient();

  const summaryQuery = useQuery({
    queryKey: ['maker-checker', 'summary'],
    queryFn: async ({ signal }) => (await apiRequest<MakerCheckerSummaryDto>('/api/maker-checker/summary', { signal })).data,
  });

  const listQuery = useQuery({
    queryKey: ['maker-checker', 'requests', statusFilter],
    queryFn: async ({ signal }) => {
      const url = statusFilter ? `/api/maker-checker/requests?status=${encodeURIComponent(statusFilter)}` : '/api/maker-checker/requests';
      const res = await apiRequest<MakerCheckerRequestRow[] | { rows?: MakerCheckerRequestRow[]; items?: MakerCheckerRequestRow[] }>(url, { signal });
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

  const columns = useMemo<ColumnDef<MakerCheckerRequestRow>[]>(
    () => [
      { accessorKey: 'id', header: 'Req #', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">#{row.original.id}</span> },
      { accessorKey: 'module', header: 'Module', cell: ({ row }) => <StatusBadge status={row.original.module ?? row.original.moduleKey ?? 'MODULE'} tone="indigo" />, meta: { align: 'center' } },
      { accessorKey: 'documentRef', header: 'Reference', cell: ({ row }) => <span className="erp-mono font-semibold">{row.original.documentRef || '—'}</span> },
      { accessorKey: 'actionType', header: 'Action', cell: ({ row }) => <StatusBadge status={row.original.actionType ?? 'CHANGE'} tone="info" />, meta: { align: 'center' } },
      { accessorKey: 'makerUsername', header: 'Maker', cell: ({ row }) => row.original.makerUsername || '—' },
      { accessorKey: 'amount', header: 'Amount', cell: ({ row }) => <span className="erp-mono erp-fg-success">{formatInr(row.original.amount ?? 0)}</span>, meta: { align: 'right' } },
      { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'PENDING'} />, meta: { align: 'center' } },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => (
          <ActionMenu items={[
            { id: 'diff', label: 'Old vs New Diff', icon: 'view', onSelect: () => setDiffRow(row.original) },
            { id: 'app', label: 'Approve', icon: 'approve', dividerBefore: true, onSelect: () => decisionMut.mutate({ id: row.original.id, action: 'approve' }) },
            { id: 'rej', label: 'Reject', icon: 'reject', onSelect: () => setRejectRow(row.original) },
            { id: 'wd', label: 'Withdraw', icon: 'return', dividerBefore: true, onSelect: () => decisionMut.mutate({ id: row.original.id, action: 'withdraw' }) },
          ]} />
        ),
        meta: { align: 'center' },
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
            { id: 'tot', label: 'Total Pending', value: String(s?.totalPending ?? 0), icon: 'makerChecker', tone: 'warning', sublabel: `My submissions: ${s?.mySubmissionsPending ?? 0}` },
            { id: 'sp', label: 'Sales & Purchases', value: String((s?.salePending ?? 0) + (s?.purchasePending ?? 0)), icon: 'sales', tone: 'primary', sublabel: `Sales: ${s?.salePending ?? 0} • Pur: ${s?.purchasePending ?? 0}` },
            { id: 'pb', label: 'Payments & Bank', value: String((s?.paymentPending ?? 0) + (s?.bankMatchPending ?? 0)), icon: 'bank', tone: 'teal', sublabel: `Pay: ${s?.paymentPending ?? 0} • Bank: ${s?.bankMatchPending ?? 0}` },
            { id: 'rev', label: 'Revision Requested', value: String(s?.revisionRequestedCount ?? 0), icon: 'edit', tone: 'orange', sublabel: `Returns: ${s?.returnPending ?? 0} • Other: ${s?.otherPending ?? 0}` },
          ]} />
        }
        filters={
          <div className="w-56">
            <ErpSelect value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="PENDING">PENDING</option>
              <option value="APPROVED">APPROVED</option>
              <option value="REJECTED">REJECTED</option>
              <option value="REVISION_REQUESTED">REVISION_REQUESTED</option>
              <option value="WITHDRAWN">WITHDRAWN</option>
              <option value="">All Statuses</option>
            </ErpSelect>
          </div>
        }
        table={<ErpDataTable data={listQuery.data ?? []} columns={columns} isLoading={listQuery.isLoading} onRowClick={(r) => setDiffRow(r)} emptyMessage="No Maker/Checker requests." />}
      />

      <ModalFrame open={Boolean(diffRow)} size="xl" title={`Old vs New Diff — Request #${diffRow?.id ?? ''}`} subtitle={`${diffRow?.module ?? ''} • ${diffRow?.documentRef ?? ''}`} icon="view" onClose={() => setDiffRow(null)}>
        {diffRow ? (() => {
          let beforeObj: Record<string, unknown> = {};
          let afterObj: Record<string, unknown> = {};
          try { if (diffRow.beforeSnapshotJson) beforeObj = JSON.parse(diffRow.beforeSnapshotJson) as Record<string, unknown>; } catch { /* ignore */ }
          try { if (diffRow.payloadJson) afterObj = JSON.parse(diffRow.payloadJson) as Record<string, unknown>; } catch { /* ignore */ }
          const allKeys = Array.from(new Set([...Object.keys(beforeObj), ...Object.keys(afterObj)]));
          return (
            <div className="space-y-3 text-xs">
              {allKeys.length > 0 ? (
                <ErpDataTable
                  data={allKeys.map((k, idx) => ({
                    id: idx,
                    field: k,
                    oldVal: beforeObj[k] === undefined ? '—' : String(beforeObj[k]),
                    newVal: afterObj[k] === undefined ? '—' : String(afterObj[k]),
                    changed: (beforeObj[k] === undefined ? '—' : String(beforeObj[k])) !== (afterObj[k] === undefined ? '—' : String(afterObj[k])),
                  }))}
                  columns={[
                    { accessorKey: 'field', header: 'Field', cell: ({ row }) => <span className="erp-mono font-semibold">{row.original.field}</span> },
                    { accessorKey: 'oldVal', header: 'Old Value', cell: ({ row }) => <span className="erp-mono erp-fg-danger">{row.original.oldVal}</span> },
                    { accessorKey: 'newVal', header: 'Proposed Value', cell: ({ row }) => <span className="erp-mono erp-fg-success">{row.original.newVal}</span> },
                    { accessorKey: 'changed', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.changed ? 'MODIFIED' : 'SAME'} tone={row.original.changed ? 'warning' : 'neutral'} />, meta: { align: 'center' } },
                  ]}
                />
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="erp-card p-3 space-y-2"><StatusBadge status="BEFORE (OLD)" tone="danger" /><pre className="erp-mono whitespace-pre-wrap break-all m-0">{diffRow.beforeSnapshotJson || '(No prior snapshot)'}</pre></div>
                  <div className="erp-card p-3 space-y-2"><StatusBadge status="AFTER (PROPOSED)" tone="success" /><pre className="erp-mono whitespace-pre-wrap break-all m-0">{diffRow.payloadJson || '(No payload)'}</pre></div>
                </div>
              )}
              <div className="flex justify-end gap-2">
                {(diffRow.status ?? '').toUpperCase() === 'PENDING' ? (
                  <>
                    <ErpButton size="sm" roleVariant="approve" icon="approve" onClick={() => decisionMut.mutate({ id: diffRow.id, action: 'approve' })}>Approve Request</ErpButton>
                    <ErpButton size="sm" roleVariant="reject" icon="reject" onClick={() => { setRejectRow(diffRow); setDiffRow(null); }}>Reject Request</ErpButton>
                  </>
                ) : null}
                <ErpButton size="sm" roleVariant="ghost" onClick={() => setDiffRow(null)}>Close</ErpButton>
              </div>
            </div>
          );
        })() : null}
      </ModalFrame>

      <ModalFrame open={Boolean(rejectRow)} title={`Reject Request #${rejectRow?.id ?? ''}`} icon="reject" onClose={() => setRejectRow(null)}>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (rejectRow) decisionMut.mutate({ id: rejectRow.id, action: 'reject', body: { reason } }); }}>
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
