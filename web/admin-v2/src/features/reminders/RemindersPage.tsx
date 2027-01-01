import { useEffect, useMemo, useState, type FormEvent } from 'react';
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
import { ExportMenu } from '../../components/erp/ExportMenu';
import { KpiCardRow } from '../../components/erp/KpiCardRow';
import { useToast } from '../../components/erp/ToastProvider';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { RegisterPageTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import { addDaysToIso, formatBusinessDate, todayBusinessIso } from '../../core/clock/businessClock';
import { triggerCsvDownload, triggerXlsxDownload } from '../../core/export/exportCsv';
import { openPrintableRegisterPdf, recordDownloadTransfer } from '../../core/export/exportRegister';
import { useAuth } from '../../core/auth/permissions';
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
  const [priorityFilter, setPriorityFilter] = useState('');
  const [periodFilter, setPeriodFilter] = useState('');
  const [editItem, setEditItem] = useState<ReminderDto | null>(null);
  const [inspectItem, setInspectItem] = useState<(ReminderDto & { id: number }) | null>(null);
  const [snoozeItem, setSnoozeItem] = useState<(ReminderDto & { id: number }) | null>(null);
  const [snoozeDate, setSnoozeDate] = useState('');
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { isAdmin, hasPermission } = useAuth();
  const canCreate = isAdmin || hasPermission('REMINDERS.CREATE');
  const canEdit = isAdmin || hasPermission('REMINDERS.EDIT');
  const canDelete = isAdmin || hasPermission('REMINDERS.DELETE');
  const { pending, consumeForView, openDeepLink } = useDeepLink();
  useEffect(() => {
    const dl = consumeForView('reminders');
    if (dl?.reference) setSearch(dl.reference);
  }, [pending, consumeForView]);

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
      setInspectItem(null);
      void qc.invalidateQueries({ queryKey: ['insights'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Update Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const [deleteItem, setDeleteItem] = useState<(ReminderDto & { id: number }) | null>(null);

  const snoozeMut = useMutation({
    mutationFn: async ({ item, dueDate }: { item: ReminderDto & { id: number }; dueDate: string }) =>
      apiRequest(
        `/api/insights/reminders/${item.id}/status?status=SNOOZED&snoozedUntil=${encodeURIComponent(dueDate)}`,
        { method: 'POST' }
      ),
    onSuccess: () => {
      pushToast({ tone: 'info', title: 'Reminder Snoozed' });
      setSnoozeItem(null);
      setInspectItem(null);
      void qc.invalidateQueries({ queryKey: ['insights'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Snooze Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const delMut = useMutation({
    mutationFn: async (id: number) => apiRequest(`/api/insights/reminders/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      pushToast({ tone: 'info', title: 'Reminder Deleted' });
      setDeleteItem(null);
      setInspectItem(null);
      void qc.invalidateQueries({ queryKey: ['insights'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Delete Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const confirmDelete = (item: ReminderDto & { id: number }) => {
    setDeleteItem(item);
  };

  const all = useMemo(() => remindersQ.data ?? [], [remindersQ.data]);
  const today = todayBusinessIso();
  const plusDaysIso = (base: string, days: number) => addDaysToIso(base, days);
  const next7 = plusDaysIso(today, 7);
  const next30 = plusDaysIso(today, 30);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return all.filter((r) => {
      const st = (r.status ?? 'OPEN').toUpperCase();
      const pr = (r.priority ?? 'NORMAL').toUpperCase();
      if (statusFilter && st !== statusFilter) return false;
      if (priorityFilter && pr !== priorityFilter) return false;
      if (periodFilter === 'OVERDUE' && (st === 'COMPLETED' || !r.dueDate || r.dueDate >= today)) return false;
      if (periodFilter === 'TODAY' && r.dueDate !== today) return false;
      if (periodFilter === 'NEXT_7' && (!r.dueDate || r.dueDate < today || r.dueDate > next7)) return false;
      if (periodFilter === 'NEXT_30' && (!r.dueDate || r.dueDate < today || r.dueDate > next30)) return false;
      if (!q) return true;
      return `${r.title} ${r.referenceNo ?? ''} ${r.notes ?? ''}`.toLowerCase().includes(q);
    });
  }, [all, search, statusFilter, priorityFilter, periodFilter, today, next7, next30]);

  const cols = useMemo<ColumnDef<ReminderDto & { id: number }>[]>(() => [
    { accessorKey: 'title', header: 'Reminder', cell: ({ row }) => <span className="font-bold">{row.original.title}</span> },
    {
      accessorKey: 'referenceNo',
      header: 'Reference',
      cell: ({ row }) => (row.original.referenceNo ? <span className="erp-mono erp-fg-primary">{row.original.referenceNo}</span> : '—'),
    },
    {
      accessorKey: 'dueDate',
      header: 'Due Date',
      cell: ({ row }) => {
        const d = row.original.dueDate;
        const done = (row.original.status ?? '').toUpperCase() === 'COMPLETED';
        const cls = !done && d && d < today ? 'erp-fg-danger font-bold' : !done && d === today ? 'erp-fg-success font-bold' : '';
        return <span className={cls}>{formatBusinessDate(d)}</span>;
      },
    },
    {
      accessorKey: 'priority',
      header: 'Priority',
      cell: ({ row }) => {
        const p = (row.original.priority ?? 'NORMAL').toUpperCase();
        const tone = p === 'URGENT' || p === 'HIGH' ? 'danger' : p === 'LOW' ? 'neutral' : 'info';
        return <StatusBadge status={p} tone={tone} />;
      },
      meta: { align: 'center' },
    },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ row }) => {
        const s = (row.original.status ?? 'OPEN').toUpperCase();
        return <StatusBadge status={s} tone={s === 'COMPLETED' ? 'success' : s === 'SNOOZED' ? 'warning' : 'info'} />;
      },
      meta: { align: 'center' },
    },
    { accessorKey: 'createdBy', header: 'Created By', cell: ({ row }) => row.original.createdBy || '—' },
    {
      id: 'actions',
      header: 'Actions',
      cell: ({ row }) => {
        const isDone = (row.original.status ?? '').toUpperCase() === 'COMPLETED';
        return (
          <ActionMenu items={[
            { id: 'view', label: 'View Details', icon: 'view', onSelect: () => setInspectItem(row.original) },
            ...(canEdit ? [{ id: 'edit', label: 'Edit Reminder', icon: 'edit' as const, onSelect: () => setEditItem(row.original) }] : []),
            ...(row.original.referenceNo ? [{ id: 'open', label: 'Open Reference', icon: 'link' as const, onSelect: () => { openDeepLink({ reference: row.original.referenceNo, source: 'Reminder Center' }); } }] : []),
            ...(canEdit ? [
              { id: 'snooze', label: 'Snooze', icon: 'clock' as const, disabled: isDone, dividerBefore: true, onSelect: () => { setSnoozeDate(plusDaysIso(today, 1)); setSnoozeItem(row.original); } },
              { id: 'done', label: 'Mark Complete', icon: 'approve' as const, disabled: isDone, onSelect: () => statusMut.mutate({ id: row.original.id, status: 'COMPLETED' }) },
              { id: 'reopen', label: 'Reopen', icon: 'refresh' as const, disabled: !isDone, onSelect: () => statusMut.mutate({ id: row.original.id, status: 'OPEN' }) },
            ] : []),
            ...(canDelete ? [{ id: 'del', label: 'Delete', icon: 'delete' as const, dividerBefore: true, onSelect: () => confirmDelete(row.original) }] : []),
          ]} />
        );
      },
      meta: { align: 'center' },
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [today, canEdit, canDelete]);

  const openCount = all.filter((r) => (r.status ?? 'OPEN').toUpperCase() !== 'COMPLETED').length;
  const overdueCount = all.filter((r) => (r.status ?? 'OPEN').toUpperCase() !== 'COMPLETED' && r.dueDate && r.dueDate < today).length;
  const dueTodayCount = all.filter((r) => (r.status ?? 'OPEN').toUpperCase() !== 'COMPLETED' && r.dueDate === today).length;
  const next7Count = all.filter((r) => (r.status ?? 'OPEN').toUpperCase() !== 'COMPLETED' && r.dueDate && r.dueDate >= today && r.dueDate <= next7).length;

  return (
    <>
      <RegisterPageTemplate
        title="Reminder Center"
        subtitle="Track follow-ups, due reminders & linked document actions (/api/insights/reminders)"
        icon="notification"
        actions={
          <div className="flex gap-2">
            {canCreate ? (
              <ErpButton size="sm" roleVariant="create" icon="create" onClick={() => setEditItem({ title: '', dueDate: today, priority: 'NORMAL', status: 'OPEN' })}>
                New Reminder
              </ErpButton>
            ) : null}
            <ExportMenu
              onExportExcel={() => {
                const headers = ['Title', 'Due Date', 'Priority', 'Status', 'Ref', 'Notes'];
                const out = filtered.map((r) => [r.title, r.dueDate ?? '', r.priority ?? '', r.status ?? '', r.referenceNo ?? '', r.notes ?? '']);
                triggerXlsxDownload('reminders.xlsx', 'Reminders', headers, out);
                recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'XLSX', moduleName: 'REMINDER', fileName: 'reminders.xlsx', status: 'COMPLETED' });
              }}
              onExportCsv={() => {
                const headers = ['Title', 'Due Date', 'Priority', 'Status', 'Ref', 'Notes'];
                const out = filtered.map((r) => [r.title, r.dueDate ?? '', r.priority ?? '', r.status ?? '', r.referenceNo ?? '', r.notes ?? '']);
                triggerCsvDownload('reminders.csv', headers, out);
                recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'CSV', moduleName: 'REMINDER', fileName: 'reminders.csv', status: 'COMPLETED' });
              }}
              onExportPdf={() => {
                const headers = ['Title', 'Due Date', 'Priority', 'Status', 'Ref', 'Notes'];
                const out = filtered.map((r) => [r.title, r.dueDate ?? '', r.priority ?? '', r.status ?? '', r.referenceNo ?? '', r.notes ?? '']);
                openPrintableRegisterPdf({ title: 'Reminders & Tasks', subtitle: `${out.length} reminder(s)`, headers, rows: out, moduleName: 'REMINDER' });
              }}
            />
            <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void remindersQ.refetch()}>Refresh</ErpButton>
          </div>
        }
        kpis={
          <KpiCardRow items={[
            { id: 'open', label: 'Open Reminders', value: String(openCount), icon: 'notification', tone: 'primary' },
            { id: 'over', label: 'Overdue', value: String(overdueCount), icon: 'warning', tone: 'danger' },
            { id: 'today', label: 'Due Today', value: String(dueTodayCount), icon: 'clock', tone: 'success' },
            { id: 'next7', label: 'Next 7 Days', value: String(next7Count), icon: 'calendar', tone: 'info' },
          ]} />
        }
        filters={
          <div className="flex flex-wrap gap-2">
            <div className="flex-1 min-w-56"><ErpInput placeholder="Search title, reference, notes..." value={search} onChange={(e) => setSearch(e.target.value)} /></div>
            <ErpSelect value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">All Statuses</option>
              <option value="OPEN">OPEN</option>
              <option value="COMPLETED">COMPLETED</option>
              <option value="SNOOZED">SNOOZED</option>
            </ErpSelect>
            <ErpSelect value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)}>
              <option value="">All Priorities</option>
              <option value="LOW">LOW</option>
              <option value="NORMAL">NORMAL</option>
              <option value="HIGH">HIGH</option>
              <option value="URGENT">URGENT</option>
            </ErpSelect>
            <ErpSelect value={periodFilter} onChange={(e) => setPeriodFilter(e.target.value)}>
              <option value="">All Dates</option>
              <option value="OVERDUE">Overdue</option>
              <option value="TODAY">Due Today</option>
              <option value="NEXT_7">Next 7 Days</option>
              <option value="NEXT_30">Next 30 Days</option>
            </ErpSelect>
            <ErpButton size="sm" roleVariant="secondary" icon="filter" onClick={() => { setSearch(''); setStatusFilter(''); setPriorityFilter(''); setPeriodFilter(''); }}>
              Clear
            </ErpButton>
          </div>
        }
        table={
          <ErpDataTable
            data={filtered.map((r, i) => ({ ...r, id: r.id ?? i }))}
            columns={cols}
            isLoading={remindersQ.isLoading}
            onRowClick={(row) => setInspectItem(row)}
            emptyMessage="No reminders found."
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
              <ErpSelect id="rem-p" value={editItem?.priority ?? 'NORMAL'} onChange={(e) => setEditItem((p) => (p ? { ...p, priority: e.target.value } : p))}>
                <option value="LOW">LOW</option>
                <option value="NORMAL">NORMAL</option>
                <option value="HIGH">HIGH</option>
                <option value="URGENT">URGENT</option>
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

      <ModalFrame open={Boolean(inspectItem)} title={inspectItem?.title ?? 'Reminder Details'} icon="view" onClose={() => setInspectItem(null)}>
        {inspectItem ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Status</div><div className="mt-1"><StatusBadge status={(inspectItem.status ?? 'OPEN').toUpperCase()} /></div></div>
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Priority</div><div className="mt-1"><StatusBadge status={(inspectItem.priority ?? 'NORMAL').toUpperCase()} /></div></div>
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Due Date</div><div className="font-bold mt-1">{formatBusinessDate(inspectItem.dueDate)}</div></div>
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Reference</div><div className="erp-mono font-bold mt-1">{inspectItem.referenceNo || '—'}</div></div>
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Created By</div><div className="font-bold mt-1">{inspectItem.createdBy || '—'}</div></div>
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Snoozed Until</div><div className="font-bold mt-1">{inspectItem.snoozedUntil ? formatBusinessDate(inspectItem.snoozedUntil) : '—'}</div></div>
            </div>
            <div className="erp-card p-3">
              <div className="erp-fg-neutral mb-1">Notes</div>
              <div className="whitespace-pre-wrap">{inspectItem.notes || 'No notes.'}</div>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <ErpButton size="sm" roleVariant="edit" icon="edit" onClick={() => { setEditItem(inspectItem); setInspectItem(null); }}>Edit</ErpButton>
              {(inspectItem.status ?? '').toUpperCase() !== 'COMPLETED' ? (
                <>
                  <ErpButton size="sm" roleVariant="secondary" icon="clock" onClick={() => { setSnoozeDate(plusDaysIso(today, 1)); setSnoozeItem(inspectItem); }}>Snooze</ErpButton>
                  <ErpButton size="sm" roleVariant="approve" icon="approve" onClick={() => statusMut.mutate({ id: inspectItem.id, status: 'COMPLETED' })}>Mark Complete</ErpButton>
                </>
              ) : (
                <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => statusMut.mutate({ id: inspectItem.id, status: 'OPEN' })}>Reopen</ErpButton>
              )}
              <ErpButton size="sm" roleVariant="delete" icon="delete" onClick={() => confirmDelete(inspectItem)}>Delete</ErpButton>
            </div>
          </div>
        ) : null}
      </ModalFrame>

      <ModalFrame open={Boolean(snoozeItem)} title={`Snooze — ${snoozeItem?.title ?? ''}`} icon="clock" size="sm" onClose={() => setSnoozeItem(null)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); if (snoozeItem && snoozeDate >= today) snoozeMut.mutate({ item: snoozeItem, dueDate: snoozeDate }); }}>
          <FormField label="Snooze Until Date" required htmlFor="rem-snz"><ErpDatePicker value={snoozeDate} onChange={setSnoozeDate} /></FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setSnoozeItem(null)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="primary" icon="clock" disabled={snoozeMut.isPending || !snoozeDate || snoozeDate < today}>Confirm Snooze</ErpButton>
          </div>
        </form>
      </ModalFrame>

      <ModalFrame open={Boolean(deleteItem)} title="Delete Reminder?" icon="warning" size="sm" onClose={() => setDeleteItem(null)}>
        <div className="space-y-3 text-xs">
          <p className="m-0">Delete reminder <strong>{deleteItem?.title}</strong>?</p>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setDeleteItem(null)}>Cancel</ErpButton>
            <ErpButton roleVariant="delete" icon="delete" disabled={delMut.isPending} onClick={() => { if (deleteItem) delMut.mutate(deleteItem.id); }}>Delete</ErpButton>
          </div>
        </div>
      </ModalFrame>
    </>
  );
}
