import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ErpButton, StatusBadge } from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { KpiCardRow, type KpiCardItem } from '../../components/erp/KpiCardRow';
import { useAppDialog } from '../../components/erp/dialogs/AppDialogProvider';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { useToast } from '../../components/erp/ToastProvider';
import { apiRequest } from '../../core/api/httpClient';
import { formatBusinessDateTime } from '../../core/clock/businessClock';

interface WorkstationRow {
  machineId?: string;
  machine_id?: string;
  hostname?: string;
  username?: string;
  lastSeenAt?: string;
  last_seen_at?: string;
  appVersion?: string;
  status?: string;
}

interface CompanyWorkstationsResponse {
  success?: boolean;
  message?: string;
  companyCode?: string;
  companyName?: string;
  tier?: string;
  maxUsers?: number;
  activeCount?: number;
  workstations?: WorkstationRow[];
}

/**
 * 1:1 Web port of Jasvi-Desktop CompanyWorkstationsDialog.java wired to:
 * - GET  /api/license/company/workstations
 * - POST /api/license/company/workstations/{machineId}/release
 */
export function CompanyWorkstationsModal({
  open,
  companyCode,
  onClose,
}: {
  open: boolean;
  companyCode?: string;
  onClose: () => void;
}) {
  const { pushToast } = useToast();
  const appDialog = useAppDialog();
  const qc = useQueryClient();

  const qs = companyCode?.trim() ? `?companyCode=${encodeURIComponent(companyCode.trim())}` : '';
  const query = useQuery({
    queryKey: ['license', 'company-workstations', companyCode ?? ''],
    enabled: open,
    queryFn: async ({ signal }) =>
      (await apiRequest<CompanyWorkstationsResponse>(`/api/license/company/workstations${qs}`, { signal })).data,
  });

  const releaseMut = useMutation({
    mutationFn: async (machineId: string) =>
      apiRequest<{ success?: boolean; message?: string }>(
        `/api/license/company/workstations/${encodeURIComponent(machineId)}/release${qs}`,
        { method: 'POST' }
      ),
    onSuccess: (res) => {
      pushToast({ tone: 'success', title: 'Workstation Seat Released', body: res.data?.message });
      void qc.invalidateQueries({ queryKey: ['license', 'company-workstations'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Release Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const data = query.data;
  const rows = (data?.workstations ?? []).map((w, i) => ({
    ...w,
    id: w.machineId ?? w.machine_id ?? String(i),
    resolvedId: w.machineId ?? w.machine_id ?? '',
    resolvedSeen: w.lastSeenAt ?? w.last_seen_at ?? '',
  }));

  const kpis: KpiCardItem[] = [
    { id: 'co', label: 'Workspace', value: data?.companyName || data?.companyCode || 'Current', icon: 'company', tone: 'primary' },
    { id: 'tr', label: 'License Tier', value: data?.tier || '—', icon: 'key', tone: 'purple' },
    { id: 'ac', label: 'Active Seats', value: `${data?.activeCount ?? rows.length} / ${data?.maxUsers ?? 0}`, icon: 'userCheck', tone: 'success' },
  ];

  const columns = useMemo<ColumnDef<(typeof rows)[number]>[]>(
    () => [
      { accessorKey: 'resolvedId', header: 'Machine ID', cell: ({ row }) => <span className="erp-mono font-bold erp-fg-primary">{row.original.resolvedId || '—'}</span> },
      { accessorKey: 'hostname', header: 'Hostname', cell: ({ row }) => row.original.hostname || '—' },
      { accessorKey: 'username', header: 'Last User', cell: ({ row }) => row.original.username || '—' },
      { accessorKey: 'appVersion', header: 'App Version', cell: ({ row }) => <span className="erp-mono">{row.original.appVersion || '—'}</span> },
      { accessorKey: 'resolvedSeen', header: 'Last Seen', cell: ({ row }) => row.original.resolvedSeen ? formatBusinessDateTime(row.original.resolvedSeen) : '—' },
      { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status || 'ACTIVE'} tone="success" />, meta: { align: 'center' } },
      {
        id: 'actions',
        header: 'Action',
        cell: ({ row }) => (
          <ErpButton
            size="sm"
            roleVariant="delete"
            icon="cancel"
            disabled={!row.original.resolvedId || releaseMut.isPending}
            onClick={() => {
              void appDialog.confirm({
                title: 'Release Workstation Seat',
                message: `Release active seat for "${row.original.hostname || row.original.resolvedId}"?`,
                detail: 'That terminal will need to re-acquire a seat on next login.',
                tone: 'delete',
                confirmLabel: 'Release Seat',
              }).then((ok) => {
                if (ok) releaseMut.mutate(row.original.resolvedId);
              });
            }}
          >
            Release Seat
          </ErpButton>
        ),
        meta: { align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [releaseMut.isPending]
  );

  return (
    <ModalFrame
      open={open}
      size="lg"
      tone="security"
      kicker="REGISTERED TERMINALS"
      icon="key"
      title="Company Workstations & Seats"
      subtitle="View active workstation activations and safely release idle seats"
      onClose={onClose}
      footer={
        <div className="flex gap-2">
          <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void query.refetch()}>Refresh</ErpButton>
          <ErpButton size="sm" roleVariant="ghost" onClick={onClose}>Close</ErpButton>
        </div>
      }
    >
      <div className="space-y-3">
        <KpiCardRow items={kpis} />
        {data && data.success === false && data.message ? (
          <div className="erp-card p-3 erp-tone-warning text-xs">{data.message}</div>
        ) : null}
        <ErpDataTable
          data={rows}
          columns={columns}
          isLoading={query.isLoading}
          hideCsvButton
          emptyMessage="No registered workstations found."
        />
      </div>
    </ModalFrame>
  );
}
