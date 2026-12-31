import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu } from '../../components/erp/ActionMenu';
import {
  ErpButton,
  ErpDatePicker,
  ErpInput,
  ErpSelect,
  ErpTextarea,
  FormField,
  StatusBadge,
} from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { KpiCardRow } from '../../components/erp/KpiCardRow';
import { useToast } from '../../components/erp/ToastProvider';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { RegisterPageTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import { formatBusinessDate, todayBusinessIso } from '../../core/clock/businessClock';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';

interface ReminderDto {
  id?: number;
  title: string;
  referenceNo?: string;
  dueDate?: string;
  priority?: string;
  notes?: string;
  status?: string;
  createdBy?: string;
  snoozedUntil?: string;
}

export function RemindersPage() {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [editItem, setEditItem] = useState<ReminderDto | null>(null);
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { openDeepLink } = useDeepLink();

  const remindersQ = useQuery({
    queryKey: ['insights', 'reminders'],
    queryFn: async ({ signal }) => {
      const res = await apiRequest<ReminderDto[]>('/api/insights/reminders', { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const saveMut = useMutation({
    mutationFn: async (r: ReminderDto) =>
      apiRequest(r.id ? `/api/insights/reminders/${r.id}` : '/api/insights/reminders', {
        method: r.id ? 'PUT' : 'POST',
        body: r,
      }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Reminder Saved' });
      setEditItem(null);
      void qc.invalidateQueries({ queryKey: ['insights'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const statusMut = useMutation({
    mutationFn: async ({ id, status }: { id: number; status: string }) =>
      apiRequest(`/api/insights/reminders/${id}/status?status=${encodeURIComponent(status)}`, { method: 'POST' }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Reminder Updated' });
      void qc.invalidateQueries({ queryKey: ['insights'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Update Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const delMut = useMutation({
    mutationFn: async (id: number) => apiRequest(`/api/insights/reminders/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      pushToast({ tone: 'info', title: 'Reminder Deleted' });
      void qc.invalidateQueries({ queryKey: ['insights'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Delete Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const all = remindersQ.data ?? [];
  const today = todayBusinessIso();
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return all.filter((r) => {
      if (statusFilter && (r.status ?? '').toUpperCase() !== statusFilter) return false;
      if (!q) return true;
      return `${r.title} ${r.referenceNo ?? ''} ${r.notes ?? ''}`.toLowerCase().includes(q);
    });
  }, [all, search, statusFilter]);

  const cols = useMemo<ColumnDef<ReminderDto & { id: number }>[]>(() => [
    { accessorKey: 'title', header: 'Reminder Title', cell: ({ row }) => <span className="font-bold">{row.original.title}</span> },
    {
      accessorKey: 'referenceNo',
      header: 'Reference',
      cell: ({ row }) => (row.original.referenceNo ? <span className="erp-mono erp-fg-primary">{row.original.referenceNo}</span> : '—'),
    },
    { accessorKey: 'dueDate', header: 'Due Date', cell: ({ row }) => formatBusinessDate(row.original.dueDate) },
    { accessorKey: 'priority', header: 'Priority', cell: ({ row }) => <StatusBadge status={row.original.priority ?? 'MEDIUM'} tone={row.original.priority === 'HIGH' ? 'danger' : 'warning'} />, meta: { align: 'center' } },
    { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'OPEN'} tone={row.original.status === 'DONE' ? 'success' : 'info'} />, meta: { align: 'center' } },
    { accessorKey: 'createdBy', header: 'Created By', cell: ({ row }) => row.original.createdBy || '—' },
    {
      id: 'actions',
      header: 'Actions',
      cell: ({ row }) => (
        <ActionMenu items={[
          { id: 'edit', label: 'Edit Reminder', icon: 'edit', onSelect: () => setEditItem(row.original) },
          ...(row.original.referenceNo ? [{ id: 'open', label: 'Open Reference', icon: 'link' as const, onSelect: () => { openDeepLink({ reference: row.original.referenceNo, source: 'Reminder Center' }); } }] : []),
          { id: 'done', label: 'Mark Done', icon: 'approve', dividerBefore: true, onSelect: () => statusMut.mutate({ id: row.original.id, status: 'DONE' }) },
          { id: 'reopen', label: 'Reopen', icon: 'refresh', onSelect: () => statusMut.mutate({ id: row.original.id, status: 'OPEN' }) },
          { id: 'del', label: 'Delete', icon: 'delete', dividerBefore: true, onSelect: () => delMut.mutate(row.original.id) },
        ]} />
      ),
      meta: { align: 'center' },
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], []);

  const openCount = all.filter((r) => (r.status ?? 'OPEN').toUpperCase() !== 'DONE').length;
  const overdueCount = all.filter((r) => (r.status ?? 'OPEN').toUpperCase() !== 'DONE' && r.dueDate && r.dueDate < today).length;
  const doneCount = all.filter((r) => (r.status ?? '').toUpperCase() === 'DONE').length;

  return (
    <>
      <RegisterPageTemplate
        title="Reminder Center"
        subtitle="Track follow-ups, due reminders & linked document actions (/api/insights/reminders)"
        icon="notification"
        actions={
          <div className="flex gap-2">
            <ErpButton size="sm" roleVariant="create" icon="create" onClick={() => setEditItem({ title: '', dueDate: today, priority: 'MEDIUM', status: 'OPEN' })}>
              New Reminder
            </ErpButton>
            <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void remindersQ.refetch()}>Refresh</ErpButton>
          </div>
        }
        kpis={
          <KpiCardRow items={[
            { id: 'tot', label: 'Total Reminders', value: String(all.length), icon: 'notification', tone: 'primary' },
            { id: 'open', label: 'Open', value: String(openCount), icon: 'clock', tone: 'warning' },
            { id: 'over', label: 'Overdue', value: String(overdueCount), icon: 'warning', tone: 'danger' },
            { id: 'done', label: 'Completed', value: String(doneCount), icon: 'approve', tone: 'success' },
          ]} />
        }
        filters={
          <div className="flex flex-wrap gap-2">
            <div className="flex-1 min-w-56"><ErpInput placeholder="Search title, reference, notes..." value={search} onChange={(e) => setSearch(e.target.value)} /></div>
            <ErpSelect value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">All Statuses</option>
              <option value="OPEN">OPEN</option>
              <option value="DONE">DONE</option>
              <option value="SNOOZED">SNOOZED</option>
            </ErpSelect>
          </div>
        }
        table={
          <ErpDataTable
            data={filtered.map((r, i) => ({ ...r, id: r.id ?? i }))}
            columns={cols}
            emptyMessage={remindersQ.isLoading ? 'Loading reminders...' : 'No reminders found.'}
          />
        }
      />

      <ModalFrame open={Boolean(editItem)} title={editItem?.id ? 'Edit Reminder' : 'New Reminder'} icon="notification" onClose={() => setEditItem(null)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); if (editItem?.title.trim()) saveMut.mutate(editItem); }}>
          <FormField label="Title" required htmlFor="rem-t"><ErpInput id="rem-t" value={editItem?.title ?? ''} onChange={(e) => setEditItem((p) => (p ? { ...p, title: e.target.value } : p))} /></FormField>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <FormField label="Reference No." htmlFor="rem-r"><ErpInput id="rem-r" value={editItem?.referenceNo ?? ''} onChange={(e) => setEditItem((p) => (p ? { ...p, referenceNo: e.target.value } : p))} /></FormField>
            <FormField label="Due Date" htmlFor="rem-d"><ErpDatePicker value={editItem?.dueDate ?? ''} onChange={(v) => setEditItem((p) => (p ? { ...p, dueDate: v } : p))} /></FormField>
            <FormField label="Priority" htmlFor="rem-p">
              <ErpSelect id="rem-p" value={editItem?.priority ?? 'MEDIUM'} onChange={(e) => setEditItem((p) => (p ? { ...p, priority: e.target.value } : p))}>
                <option value="LOW">LOW</option>
                <option value="MEDIUM">MEDIUM</option>
                <option value="HIGH">HIGH</option>
              </ErpSelect>
            </FormField>
          </div>
          <FormField label="Notes" htmlFor="rem-n"><ErpTextarea id="rem-n" value={editItem?.notes ?? ''} onChange={(e) => setEditItem((p) => (p ? { ...p, notes: e.target.value } : p))} /></FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setEditItem(null)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" icon="save" disabled={saveMut.isPending}>Save Reminder</ErpButton>
          </div>
        </form>
      </ModalFrame>
    </>
  );
}
