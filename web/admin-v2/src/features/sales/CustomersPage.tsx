import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu } from '../../components/erp/ActionMenu';
import { ErpButton, ErpInput, ErpTextarea, FormField } from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { useToast } from '../../components/erp/ToastProvider';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { MasterCrudTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import { formatInr } from '../../core/clock/businessClock';

interface PartyRow {
  id: number;
  partyCode?: string;
  name?: string;
  email?: string;
  phone?: string;
  gstin?: string;
  address?: string;
  rowVersion?: number;
}

export function CustomersPage() {
  const [search, setSearch] = useState('');
  const [editModal, setEditModal] = useState<Partial<PartyRow> | null>(null);
  const [customer360, setCustomer360] = useState<PartyRow | null>(null);
  const { pushToast } = useToast();
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ['master', 'parties', 'CUSTOMER'],
    queryFn: async ({ signal }) => (await apiRequest<PartyRow[]>('/api/master/parties?type=CUSTOMER', { signal })).data ?? [],
  });

  const summary360 = useQuery({
    queryKey: ['customer-360', customer360?.id],
    enabled: Boolean(customer360?.id),
    queryFn: async ({ signal }) =>
      (await apiRequest<Record<string, unknown>>(`/api/customer-360/${customer360?.id}/summary`, { signal })).data,
  });

  const saveMut = useMutation({
    mutationFn: async (p: Partial<PartyRow>) =>
      apiRequest('/api/master/parties?type=CUSTOMER', {
        method: p.id !== undefined ? 'PUT' : 'POST',
        body: {
          id: p.id,
          partyCode: p.partyCode ?? '',
          name: p.name ?? '',
          email: p.email ?? '',
          phone: p.phone ?? '',
          gstin: p.gstin ?? '',
          address: p.address ?? '',
        },
      }),
    onSuccess: (res) => {
      pushToast({ tone: res.staged ? 'warning' : 'success', title: res.staged ? 'Staged (HTTP 202)' : 'Customer Saved' });
      setEditModal(null);
      void qc.invalidateQueries({ queryKey: ['master', 'parties', 'CUSTOMER'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const deleteMut = useMutation({
    mutationFn: async (row: PartyRow) =>
      apiRequest(`/api/master/parties/${row.id}?rowVersion=${row.rowVersion ?? 0}`, { method: 'DELETE' }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Customer Deleted' });
      void qc.invalidateQueries({ queryKey: ['master', 'parties', 'CUSTOMER'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Delete Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const filtered = (query.data ?? []).filter((r) => {
    const q = search.trim().toLowerCase();
    return !q || `${r.partyCode ?? ''} ${r.name ?? ''} ${r.email ?? ''} ${r.phone ?? ''} ${r.gstin ?? ''}`.toLowerCase().includes(q);
  });

  const columns = useMemo<ColumnDef<PartyRow>[]>(
    () => [
      { accessorKey: 'partyCode', header: 'Code', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.partyCode}</span>, meta: { widthPercent: 12 } },
      { accessorKey: 'name', header: 'Customer Name', meta: { widthPercent: 28 } },
      { accessorKey: 'phone', header: 'Phone', meta: { widthPercent: 14 } },
      { accessorKey: 'email', header: 'Email', meta: { widthPercent: 20 } },
      { accessorKey: 'gstin', header: 'GSTIN', cell: ({ row }) => <span className="erp-mono">{row.original.gstin ?? '—'}</span>, meta: { widthPercent: 16 } },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => (
          <ActionMenu
            items={[
              { id: '360', label: 'Customer 360', icon: 'view', onSelect: () => setCustomer360(row.original) },
              { id: 'edit', label: 'Edit Customer', icon: 'edit', onSelect: () => setEditModal(row.original) },
              { id: 'del', label: 'Delete', icon: 'delete', dividerBefore: true, onSelect: () => deleteMut.mutate(row.original) },
            ]}
          />
        ),
        meta: { widthPercent: 10, align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const s = summary360.data;

  return (
    <>
      <MasterCrudTemplate
        title="Customers & Customer 360"
        subtitle="Live customer directory from /api/master/parties?type=CUSTOMER"
        icon="customer"
        actions={
          <div className="flex gap-2">
            <ErpButton roleVariant="create" size="sm" icon="create" onClick={() => setEditModal({})}>Add Customer</ErpButton>
            <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void query.refetch()}>Refresh</ErpButton>
          </div>
        }
        toolbar={<ErpInput placeholder="Search code, name, phone, email, GSTIN..." value={search} onChange={(e) => setSearch(e.target.value)} />}
        content={<ErpDataTable data={filtered} columns={columns} emptyMessage={query.isLoading ? 'Loading customers...' : 'No customers found.'} />}
      />

      <ModalFrame open={Boolean(editModal)} title={editModal?.id !== undefined ? 'Edit Customer' : 'Add Customer'} icon="customer" onClose={() => setEditModal(null)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); if (editModal) saveMut.mutate(editModal); }}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Code" icon="tag" htmlFor="cu-code"><ErpInput id="cu-code" value={editModal?.partyCode ?? ''} onChange={(e) => setEditModal((p) => ({ ...p, partyCode: e.target.value }))} /></FormField>
            <FormField label="Name" icon="customer" required htmlFor="cu-name"><ErpInput id="cu-name" value={editModal?.name ?? ''} onChange={(e) => setEditModal((p) => ({ ...p, name: e.target.value }))} /></FormField>
            <FormField label="Phone" icon="phone" htmlFor="cu-ph"><ErpInput id="cu-ph" value={editModal?.phone ?? ''} onChange={(e) => setEditModal((p) => ({ ...p, phone: e.target.value }))} /></FormField>
            <FormField label="Email" icon="email" htmlFor="cu-em"><ErpInput id="cu-em" type="email" value={editModal?.email ?? ''} onChange={(e) => setEditModal((p) => ({ ...p, email: e.target.value }))} /></FormField>
            <FormField label="GSTIN" icon="company" htmlFor="cu-gst"><ErpInput id="cu-gst" value={editModal?.gstin ?? ''} onChange={(e) => setEditModal((p) => ({ ...p, gstin: e.target.value }))} /></FormField>
          </div>
          <FormField label="Address" icon="folder" htmlFor="cu-addr"><ErpTextarea id="cu-addr" value={editModal?.address ?? ''} onChange={(e) => setEditModal((p) => ({ ...p, address: e.target.value }))} /></FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setEditModal(null)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" icon="save" disabled={saveMut.isPending}>Save Customer</ErpButton>
          </div>
        </form>
      </ModalFrame>

      <ModalFrame open={Boolean(customer360)} size="lg" title={`Customer 360 — ${customer360?.name ?? ''}`} subtitle={customer360?.gstin ?? customer360?.partyCode} icon="view" onClose={() => setCustomer360(null)}>
        {summary360.isLoading ? (
          <p className="text-xs erp-fg-neutral m-0">Loading Customer 360 summary...</p>
        ) : summary360.isError ? (
          <div className="erp-card p-3 erp-tone-danger text-xs font-semibold">Unable to load Customer 360 summary.</div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="erp-card p-3">
              <div className="erp-fg-neutral">Total Sales</div>
              <div className="font-extrabold text-sm erp-mono erp-fg-success mt-1">{formatInr(Number(s?.totalSales ?? s?.lifetimeSales ?? 0))}</div>
            </div>
            <div className="erp-card p-3">
              <div className="erp-fg-neutral">Total Paid</div>
              <div className="font-extrabold text-sm erp-mono erp-fg-primary mt-1">{formatInr(Number(s?.totalPaid ?? 0))}</div>
            </div>
            <div className="erp-card p-3">
              <div className="erp-fg-neutral">Outstanding</div>
              <div className="font-extrabold text-sm erp-mono erp-fg-danger mt-1">{formatInr(Number(s?.outstanding ?? s?.balanceDue ?? 0))}</div>
            </div>
            <div className="erp-card p-3">
              <div className="erp-fg-neutral">Invoices</div>
              <div className="font-extrabold text-sm erp-mono mt-1">{String(s?.invoiceCount ?? s?.totalInvoices ?? 0)}</div>
            </div>
          </div>
        )}
      </ModalFrame>
    </>
  );
}
