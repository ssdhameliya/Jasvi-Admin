import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ErpButton, ErpInput, ErpSelect, StatusBadge } from '../../../components/erp/ErpControls';
import { ErpDataTable } from '../../../components/erp/ErpDataTable';
import { KpiCardRow, type KpiCardItem } from '../../../components/erp/KpiCardRow';
import { ModalFrame } from '../../../components/erp/dialogs/ErpModals';
import { useToast } from '../../../components/erp/ToastProvider';
import { apiRequest } from '../../../core/api/httpClient';
import { useAuth } from '../../../core/auth/permissions';
import { formatBusinessDateTime } from '../../../core/clock/businessClock';

interface OutboxItemDto {
  id: number;
  channel?: string;
  recipientTo?: string;
  subject?: string;
  status?: string;
  attemptCount?: number;
  maxAttempts?: number;
  nextRetryAt?: string;
  lastError?: string;
  entityType?: string;
  referenceNo?: string;
  createdBy?: string;
  createdAt?: string;
  sentAt?: string;
}

interface OutboxSummaryDto {
  total?: number;
  sent?: number;
  retrying?: number;
  pending?: number;
  failed?: number;
}

interface OutboxPageDto {
  rows?: OutboxItemDto[];
  summary?: OutboxSummaryDto;
  totalRows?: number;
}

/**
 * 1:1 Web port of Jasvi-Desktop EmailOutboxDialog.java wired to:
 * - GET  /api/authority/email/outbox
 * - POST /api/authority/email/outbox/{id}/retry
 */
export function EmailOutboxModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { isAdmin, hasPermission } = useAuth();
  const canRetry = isAdmin || hasPermission('COMMUNICATION.RESEND') || hasPermission('COMMUNICATION.CREATE');

  const outboxQ = useQuery({
    queryKey: ['email-outbox', statusFilter, q, page],
    enabled: open,
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams({
        status: statusFilter,
        q: q.trim(),
        page: String(Math.max(0, page - 1)),
        size: '25',
      });
      return (await apiRequest<OutboxPageDto>(`/api/authority/email/outbox?${p.toString()}`, { signal })).data;
    },
  });

  const retryMut = useMutation({
    mutationFn: async (id: number) =>
      apiRequest<{ success?: boolean; status?: string; message?: string }>(`/api/authority/email/outbox/${id}/retry`, {
        method: 'POST',
      }),
    onSuccess: (res) => {
      pushToast({
        tone: res.data?.success ? 'success' : 'warning',
        title: res.data?.success ? 'Outbox Retry Triggered' : 'Retry Status',
        body: res.data?.message,
      });
      void qc.invalidateQueries({ queryKey: ['email-outbox'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Retry Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const sum = outboxQ.data?.summary;
  const kpis: KpiCardItem[] = [
    { id: 'tot', label: 'Total Queued', value: String(sum?.total ?? 0), icon: 'email', tone: 'primary' },
    { id: 'snt', label: 'Sent', value: String(sum?.sent ?? 0), icon: 'approve', tone: 'success' },
    { id: 'rty', label: 'Retrying', value: String(sum?.retrying ?? 0), icon: 'clock', tone: 'warning' },
    { id: 'pnd', label: 'Pending', value: String(sum?.pending ?? 0), icon: 'activity', tone: 'info' },
    { id: 'fld', label: 'Failed', value: String(sum?.failed ?? 0), icon: 'warning', tone: 'danger' },
  ];

  const columns = useMemo<ColumnDef<OutboxItemDto>[]>(
    () => [
      { accessorKey: 'createdAt', header: 'Queued At', cell: ({ row }) => row.original.createdAt ? formatBusinessDateTime(row.original.createdAt) : '—' },
      { accessorKey: 'recipientTo', header: 'Recipient' },
      { accessorKey: 'subject', header: 'Subject' },
      { accessorKey: 'referenceNo', header: 'Ref #', cell: ({ row }) => <span className="erp-mono erp-fg-primary">{row.original.referenceNo || '—'}</span> },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => {
          const st = (row.original.status ?? 'PENDING').toUpperCase();
          return <StatusBadge status={st} tone={st === 'SENT' ? 'success' : st === 'FAILED' ? 'danger' : st === 'RETRYING' ? 'warning' : 'info'} />;
        },
        meta: { align: 'center' },
      },
      { id: 'attempts', header: 'Attempts', cell: ({ row }) => <span className="erp-mono">{row.original.attemptCount ?? 0}/{row.original.maxAttempts ?? 3}</span>, meta: { align: 'center' } },
      { accessorKey: 'lastError', header: 'Last Error', cell: ({ row }) => <span className="text-xs erp-fg-danger">{row.original.lastError || '—'}</span> },
      {
        id: 'actions',
        header: 'Action',
        cell: ({ row }) => {
          const st = (row.original.status ?? '').toUpperCase();
          const retryable = st === 'FAILED' || st === 'RETRYING' || st === 'PENDING';
          return (
            <ErpButton
              size="sm"
              roleVariant="secondary"
              icon="refresh"
              disabled={!canRetry || !retryable || retryMut.isPending}
              onClick={() => retryMut.mutate(row.original.id)}
            >
              Retry
            </ErpButton>
          );
        },
        meta: { align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canRetry, retryMut.isPending]
  );

  return (
    <ModalFrame
      open={open}
      size="workspace"
      tone="notification"
      kicker="EMAIL OUTBOX & RETRY ENGINE"
      icon="email"
      title="Email Outbox Monitor"
      subtitle="Inspect queued, retrying, sent, and failed SMTP deliveries"
      onClose={onClose}
      footer={
        <div className="flex gap-2">
          <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void outboxQ.refetch()}>Refresh</ErpButton>
          <ErpButton size="sm" roleVariant="ghost" onClick={onClose}>Close</ErpButton>
        </div>
      }
    >
      <div className="space-y-3">
        <KpiCardRow items={kpis} />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <ErpInput placeholder="Search recipient, subject, reference..." value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
          <ErpSelect value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
            <option value="ALL">All Statuses</option>
            <option value="SENT">SENT</option>
            <option value="RETRYING">RETRYING</option>
            <option value="PENDING">PENDING</option>
            <option value="FAILED">FAILED</option>
          </ErpSelect>
          <ErpButton size="sm" roleVariant="ghost" icon="cancel" onClick={() => { setQ(''); setStatusFilter('ALL'); setPage(1); }}>Reset</ErpButton>
        </div>
        <ErpDataTable
          data={outboxQ.data?.rows ?? []}
          columns={columns}
          isLoading={outboxQ.isLoading}
          page={page}
          pageSize={25}
          totalRows={outboxQ.data?.totalRows ?? 0}
          onPageChange={setPage}
          hideCsvButton
          emptyMessage="No email outbox entries match your filter."
        />
      </div>
    </ModalFrame>
  );
}
