import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu } from '../../components/erp/ActionMenu';
import { ErpButton, ErpInput, FormField, StatusBadge } from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { useToast } from '../../components/erp/ToastProvider';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { MasterCrudTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import { formatInr } from '../../core/clock/businessClock';

interface ItemRow {
  id?: number | string;
  itemCode?: string;
  code?: string;
  itemName?: string;
  name?: string;
  hsnCode?: string;
  unit?: string;
  saleRate?: number;
  purchaseRate?: number;
  gstPercent?: number;
  stockQty?: number;
  active?: boolean;
  rowVersion?: number;
}

export function ItemMasterPage() {
  const [search, setSearch] = useState('');
  const [editItem, setEditItem] = useState<Partial<ItemRow> | null>(null);
  const { pushToast } = useToast();
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ['master', 'items'],
    queryFn: async ({ signal }) => (await apiRequest<ItemRow[]>('/api/master/items', { signal })).data ?? [],
  });

  const saveMut = useMutation({
    mutationFn: async (item: Partial<ItemRow>) =>
      apiRequest('/api/master/items', {
        method: item.id !== undefined ? 'PUT' : 'POST',
        body: {
          ...item,
          itemCode: item.itemCode ?? item.code ?? '',
          itemName: item.itemName ?? item.name ?? '',
          saleRate: Number(item.saleRate ?? 0),
          purchaseRate: Number(item.purchaseRate ?? 0),
          gstPercent: Number(item.gstPercent ?? 18),
          rowVersion: item.rowVersion ?? 0,
        },
      }),
    onSuccess: (res) => {
      pushToast({ tone: res.staged ? 'warning' : 'success', title: res.staged ? 'Staged (HTTP 202)' : 'Item Saved' });
      setEditItem(null);
      void qc.invalidateQueries({ queryKey: ['master', 'items'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const delMut = useMutation({
    mutationFn: async (code: string) => apiRequest(`/api/master/items/${encodeURIComponent(code)}`, { method: 'DELETE' }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Item Deleted' });
      void qc.invalidateQueries({ queryKey: ['master', 'items'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Delete Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const rows = (query.data ?? [])
    .map((r, i) => ({ ...r, id: r.id ?? r.itemCode ?? r.code ?? i }))
    .filter((r) => {
      const q = search.trim().toLowerCase();
      return !q || `${r.itemCode ?? r.code ?? ''} ${r.itemName ?? r.name ?? ''} ${r.hsnCode ?? ''}`.toLowerCase().includes(q);
    });

  const columns = useMemo<ColumnDef<ItemRow & { id: number | string }>[]>(
    () => [
      { id: 'code', header: 'Item Code', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.itemCode ?? row.original.code}</span>, meta: { widthPercent: 15 } },
      { id: 'name', header: 'Item Name', cell: ({ row }) => row.original.itemName ?? row.original.name, meta: { widthPercent: 27 } },
      { accessorKey: 'hsnCode', header: 'HSN', cell: ({ row }) => <span className="erp-mono">{row.original.hsnCode ?? '—'}</span>, meta: { widthPercent: 12 } },
      { accessorKey: 'saleRate', header: 'Sale Rate', cell: ({ row }) => <span className="erp-mono erp-fg-success">{formatInr(row.original.saleRate ?? 0)}</span>, meta: { widthPercent: 13, align: 'right' } },
      { accessorKey: 'stockQty', header: 'Stock', cell: ({ row }) => <span className="erp-mono font-bold">{String(row.original.stockQty ?? 0)}</span>, meta: { widthPercent: 10, align: 'right' } },
      { id: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.active === false ? 'INACTIVE' : 'ACTIVE'} />, meta: { widthPercent: 12, align: 'center' } },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => (
          <ActionMenu items={[
            { id: 'edit', label: 'Edit Item', icon: 'edit', onSelect: () => setEditItem(row.original) },
            { id: 'del', label: 'Delete Item', icon: 'delete', dividerBefore: true, onSelect: () => delMut.mutate(String(row.original.itemCode ?? row.original.code ?? '')) },
          ]} />
        ),
        meta: { widthPercent: 11, align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  return (
    <>
      <MasterCrudTemplate
        title="Item Master"
        subtitle="Live catalog wired to /api/master/items"
        icon="item"
        actions={
          <div className="flex gap-2">
            <ErpButton roleVariant="create" size="sm" icon="create" onClick={() => setEditItem({ gstPercent: 18, active: true })}>Add Item</ErpButton>
            <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void query.refetch()}>Refresh</ErpButton>
          </div>
        }
        toolbar={<ErpInput placeholder="Search item code, name, HSN..." value={search} onChange={(e) => setSearch(e.target.value)} />}
        content={<ErpDataTable data={rows} columns={columns} selectable emptyMessage={query.isLoading ? 'Loading items...' : 'No items found.'} />}
      />

      <ModalFrame open={Boolean(editItem)} title={editItem?.id !== undefined ? 'Edit Item' : 'Add Item'} icon="item" onClose={() => setEditItem(null)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); if (editItem) saveMut.mutate(editItem); }}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Item Code" icon="tag" required htmlFor="im-code"><ErpInput id="im-code" value={editItem?.itemCode ?? editItem?.code ?? ''} onChange={(e) => setEditItem((p) => ({ ...p, itemCode: e.target.value, code: e.target.value }))} /></FormField>
            <FormField label="Item Name" icon="item" required htmlFor="im-name"><ErpInput id="im-name" value={editItem?.itemName ?? editItem?.name ?? ''} onChange={(e) => setEditItem((p) => ({ ...p, itemName: e.target.value, name: e.target.value }))} /></FormField>
            <FormField label="HSN Code" icon="folder" htmlFor="im-hsn"><ErpInput id="im-hsn" value={editItem?.hsnCode ?? ''} onChange={(e) => setEditItem((p) => ({ ...p, hsnCode: e.target.value }))} /></FormField>
            <FormField label="Unit" icon="layers" htmlFor="im-unit"><ErpInput id="im-unit" value={editItem?.unit ?? 'PCS'} onChange={(e) => setEditItem((p) => ({ ...p, unit: e.target.value }))} /></FormField>
            <FormField label="Sale Rate" icon="amount" htmlFor="im-sr"><ErpInput id="im-sr" type="number" step="0.01" value={String(editItem?.saleRate ?? 0)} onChange={(e) => setEditItem((p) => ({ ...p, saleRate: Number(e.target.value) }))} /></FormField>
            <FormField label="Purchase Rate" icon="purchase" htmlFor="im-pr"><ErpInput id="im-pr" type="number" step="0.01" value={String(editItem?.purchaseRate ?? 0)} onChange={(e) => setEditItem((p) => ({ ...p, purchaseRate: Number(e.target.value) }))} /></FormField>
          </div>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setEditItem(null)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" icon="save" disabled={saveMut.isPending}>Save Item</ErpButton>
          </div>
        </form>
      </ModalFrame>
    </>
  );
}
