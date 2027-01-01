import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu, type ActionMenuItem } from '../../components/erp/ActionMenu';
import { ExportMenu } from '../../components/erp/ExportMenu';
import {
  ErpButton,
  ErpInput,
  ErpSelect,
  StatusBadge,
} from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { KpiCardRow, type KpiCardItem } from '../../components/erp/KpiCardRow';
import { useToast } from '../../components/erp/ToastProvider';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { RegisterPageTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import type {
  GodownStockRowDto,
  GodownWarehouseDto,
  MasterItemDto,
  WarehouseSummaryDto,
} from '../../core/api/inventoryTypes';
import { useAuth } from '../../core/auth/permissions';
import { formatInr } from '../../core/clock/businessClock';
import { triggerCsvDownload, triggerXlsxDownload } from '../../core/export/exportCsv';
import { openPrintableRegisterPdf, recordDownloadTransfer } from '../../core/export/exportRegister';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import { GodownBatchBomStudioModal } from './components/GodownBatchBomStudioModal';
import { GodownInspectionModal } from './components/GodownInspectionModal';
import { ItemStockHistoryModal } from './components/ItemStockHistoryModal';
import { StockAdjustmentStudioModal } from './components/StockAdjustmentStudioModal';

type StockFilter = '' | 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';

function stockStatusOf(item: MasterItemDto): 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK' {
  const onHand = Number(item.openingStock ?? 0);
  const avail = Math.max(0, onHand - Number(item.reservedStock ?? 0));
  const min = Number(item.minimumStock ?? 0);
  if (avail <= 0) return 'OUT_OF_STOCK';
  if (avail <= min) return 'LOW_STOCK';
  return 'IN_STOCK';
}

export function InventoryGodownPage() {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [godownFilter, setGodownFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<StockFilter>('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjustItem, setAdjustItem] = useState<MasterItemDto | null>(null);
  const [historyItem, setHistoryItem] = useState<MasterItemDto | null>(null);
  const [viewItem, setViewItem] = useState<MasterItemDto | null>(null);
  const [confirmDeleteItem, setConfirmDeleteItem] = useState<MasterItemDto | null>(null);
  const [studioOpen, setStudioOpen] = useState(false);
  const [txWarehouse, setTxWarehouse] = useState<WarehouseSummaryDto | null>(null);

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { hasPermission } = useAuth();
  const { pending, consumeForView, openDeepLink } = useDeepLink();

  useEffect(() => {
    const dl = consumeForView('inventory');
    if (!dl?.reference) return;
    setSearch(dl.reference);
    setDebouncedSearch(dl.reference);
    setPage(1);
  }, [pending, consumeForView]);

  const canCreate = hasPermission('INVENTORY.CREATE');
  const canEdit = hasPermission('INVENTORY.EDIT');
  const canAdjust = hasPermission('INVENTORY.ADJUST');
  const canDelete = hasPermission('INVENTORY.DELETE');
  const canExport = hasPermission('INVENTORY.EXPORT');
  const canCreateSale = hasPermission('SALES.CREATE');
  const canCreatePurchase = hasPermission('PURCHASE.CREATE');

  useEffect(() => {
    const t = window.setTimeout(() => { setDebouncedSearch(search); setPage(1); }, 220);
    return () => window.clearTimeout(t);
  }, [search]);

  const itemsQ = useQuery({
    queryKey: ['master', 'items'],
    queryFn: async ({ signal }) => (await apiRequest<MasterItemDto[]>('/api/master/items', { signal })).data ?? [],
  });
  const whQ = useQuery({
    queryKey: ['inventory', 'warehouses'],
    queryFn: async ({ signal }) => (await apiRequest<GodownWarehouseDto[]>('/api/inventory/warehouses', { signal })).data ?? [],
  });
  const stockQ = useQuery({
    queryKey: ['inventory', 'godown-stock'],
    queryFn: async ({ signal }) => (await apiRequest<GodownStockRowDto[]>('/api/inventory/godown-stock', { signal })).data ?? [],
  });

  const invalidateInv = () => {
    void qc.invalidateQueries({ queryKey: ['inventory'] });
    void qc.invalidateQueries({ queryKey: ['master', 'items'] });
  };

  const delItemMut = useMutation({
    mutationFn: async (it: MasterItemDto) =>
      apiRequest(`/api/master/items/${encodeURIComponent(it.itemCode)}?rowVersion=${it.rowVersion ?? -1}`, { method: 'DELETE' }),
    onSuccess: (res) => {
      pushToast({ tone: res.staged ? 'warning' : 'success', title: res.staged ? 'Staged (HTTP 202)' : 'Item Deleted' });
      setConfirmDeleteItem(null);
      invalidateInv();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Delete Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const allItems = useMemo(() => itemsQ.data ?? [], [itemsQ.data]);
  const warehouses = useMemo(
    () => (whQ.data ?? []).filter((w) => w.active !== false).sort((a, b) => (a.warehouseName ?? '').localeCompare(b.warehouseName ?? '')),
    [whQ.data]
  );
  const categories = useMemo(
    () => Array.from(new Set(allItems.map((i) => (i.category ?? '').trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b)),
    [allItems]
  );

  const godownSummaryByCode = useMemo(() => {
    const map = new Map<string, string>();
    const grouped = new Map<string, string[]>();
    for (const s of stockQ.data ?? []) {
      const qty = Number(s.quantity ?? 0);
      if (qty <= 0.0001) continue;
      const arr = grouped.get(s.itemCode) ?? [];
      arr.push(`${s.warehouseCode || s.warehouseName}: ${qty.toFixed(2)}`);
      grouped.set(s.itemCode, arr);
    }
    for (const [code, parts] of grouped.entries()) {
      map.set(code, parts.join(' | '));
    }
    return map;
  }, [stockQ.data]);

  const stockByGodownCode = useMemo(() => {
    if (!godownFilter) return null;
    const map = new Map<string, GodownStockRowDto>();
    for (const s of stockQ.data ?? []) {
      if (String(s.warehouseId) === godownFilter && Number(s.quantity ?? 0) > 0.0001) map.set(s.itemCode, s);
    }
    return map;
  }, [godownFilter, stockQ.data]);

  const filtered = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return allItems.filter((it) => {
      if (categoryFilter && (it.category ?? '') !== categoryFilter) return false;
      if (stockByGodownCode && !stockByGodownCode.has(it.itemCode)) return false;
      if (statusFilter && stockStatusOf(it) !== statusFilter) return false;
      const gdSummary = godownSummaryByCode.get(it.itemCode) ?? 'Unassigned';
      return !q || `${it.itemCode} ${it.description} ${it.category ?? ''} ${it.hsn ?? ''} ${it.unit ?? ''} ${it.gst ?? ''} ${it.location ?? ''} ${gdSummary}`.toLowerCase().includes(q);
    });
  }, [allItems, debouncedSearch, categoryFilter, stockByGodownCode, statusFilter, godownSummaryByCode]);

  const safePage = Math.min(page, Math.max(1, Math.ceil(filtered.length / pageSize)));
  const paged = useMemo(
    () => filtered.slice((safePage - 1) * pageSize, safePage * pageSize).map((r, i) => ({ ...r, id: r.id ?? i })),
    [filtered, safePage, pageSize]
  );

  const inStockCnt = allItems.filter((i) => stockStatusOf(i) === 'IN_STOCK').length;
  const lowCnt = allItems.filter((i) => stockStatusOf(i) === 'LOW_STOCK').length;
  const outCnt = allItems.filter((i) => stockStatusOf(i) === 'OUT_OF_STOCK').length;
  const stockVal = allItems.reduce((s, i) => {
    const avail = Math.max(0, Number(i.openingStock ?? 0) - Number(i.reservedStock ?? 0));
    return s + avail * Number(i.purchasePrice ?? 0);
  }, 0);

  const kpis: KpiCardItem[] = [
    { id: 'all', label: 'Total Items', value: String(allItems.length), pill: 'Catalog', pillTone: 'primary', icon: 'item', tone: 'primary', sublabel: 'Click to show all', active: statusFilter === '', onClick: () => { setStatusFilter(''); setPage(1); } },
    { id: 'in', label: 'In Stock', value: String(inStockCnt), pill: 'Healthy', pillTone: 'success', icon: 'approve', tone: 'success', sublabel: 'Click to filter healthy', active: statusFilter === 'IN_STOCK', onClick: () => { setStatusFilter('IN_STOCK'); setPage(1); } },
    { id: 'low', label: 'Low Stock', value: String(lowCnt), pill: 'Warning', pillTone: 'orange', icon: 'warning', tone: 'orange', sublabel: 'Click to filter low', active: statusFilter === 'LOW_STOCK', onClick: () => { setStatusFilter('LOW_STOCK'); setPage(1); } },
    { id: 'out', label: 'Out of Stock', value: String(outCnt), pill: 'Depleted', pillTone: 'danger', icon: 'reject', tone: 'danger', sublabel: 'Click to filter depleted', active: statusFilter === 'OUT_OF_STOCK', onClick: () => { setStatusFilter('OUT_OF_STOCK'); setPage(1); } },
    { id: 'val', label: 'Stock Value', value: formatInr(stockVal), pill: 'Valuation', pillTone: 'purple', icon: 'amount', tone: 'purple', sublabel: 'Current purchase valuation' },
  ];

  const openAdjust = (item?: MasterItemDto) => {
    setAdjustItem(item ?? allItems[0] ?? null);
    setAdjustOpen(true);
  };

  const columns = useMemo<ColumnDef<MasterItemDto & { id: number | string }>[]>(
    () => [
      { accessorKey: 'itemCode', header: 'Item Code', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.itemCode}</span> },
      { accessorKey: 'description', header: 'Item Name' },
      { accessorKey: 'category', header: 'Category', cell: ({ row }) => row.original.category || '—' },
      { accessorKey: 'hsn', header: 'HSN/SAC', cell: ({ row }) => <span className="erp-mono">{row.original.hsn || '—'}</span> },
      { accessorKey: 'unit', header: 'Unit', cell: ({ row }) => row.original.unit || '—' },
      { accessorKey: 'gst', header: 'GST %', cell: ({ row }) => <span className="erp-mono">{Number(row.original.gst ?? 0).toFixed(2)}</span>, meta: { align: 'right' } },
      { accessorKey: 'openingStock', header: 'On Hand', cell: ({ row }) => <span className="erp-mono font-bold">{Number(row.original.openingStock ?? 0).toFixed(2)}</span>, meta: { align: 'right' } },
      { accessorKey: 'reservedStock', header: 'Reserved', cell: ({ row }) => <span className="erp-mono erp-fg-warning">{Number(row.original.reservedStock ?? 0).toFixed(2)}</span>, meta: { align: 'right' } },
      {
        id: 'available',
        header: 'Available',
        cell: ({ row }) => <span className="erp-mono erp-fg-success font-bold">{Math.max(0, Number(row.original.openingStock ?? 0) - Number(row.original.reservedStock ?? 0)).toFixed(2)}</span>,
        meta: { align: 'right' },
      },
      {
        id: 'godown',
        header: 'Godown',
        cell: ({ row }) => {
          const sum = godownSummaryByCode.get(row.original.itemCode);
          return <span className={sum ? 'erp-fg-teal font-semibold' : 'erp-fg-neutral'}>{sum ?? 'Unassigned'}</span>;
        },
      },
      { accessorKey: 'minimumStock', header: 'Min Stock', cell: ({ row }) => <span className="erp-mono">{Number(row.original.minimumStock ?? 0).toFixed(2)}</span>, meta: { align: 'right' } },
      {
        id: 'value',
        header: 'Value',
        cell: ({ row }) => {
          const avail = Math.max(0, Number(row.original.openingStock ?? 0) - Number(row.original.reservedStock ?? 0));
          return <span className="erp-mono erp-fg-purple">{formatInr(avail * Number(row.original.purchasePrice ?? 0))}</span>;
        },
        meta: { align: 'right' },
      },
      {
        id: 'status',
        header: 'Status',
        cell: ({ row }) => {
          const st = stockStatusOf(row.original);
          return <StatusBadge status={st.replace(/_/g, ' ')} tone={st === 'IN_STOCK' ? 'success' : st === 'LOW_STOCK' ? 'warning' : 'danger'} />;
        },
        meta: { align: 'center' },
      },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => {
          const it = row.original;
          const items: ActionMenuItem[] = [
            { id: 'view', label: 'View Item', icon: 'view', onSelect: () => setViewItem(it) },
            ...(canEdit ? [{ id: 'edit', label: 'Edit Item', icon: 'edit' as const, onSelect: () => openDeepLink({ moduleKey: 'ITEM', reference: it.itemCode, source: 'Stock Register' }) }] : []),
            ...(canCreateSale ? [{ id: 'sale', label: 'Create Sale', icon: 'sales' as const, dividerBefore: true, onSelect: () => openDeepLink({ moduleKey: 'SALE_EDITOR', reference: it.itemCode, source: 'Stock Register' }) }] : []),
            ...(canCreatePurchase ? [{ id: 'purchase', label: 'Create Purchase', icon: 'purchase' as const, onSelect: () => openDeepLink({ moduleKey: 'PURCHASE_EDITOR', reference: it.itemCode, source: 'Stock Register' }) }] : []),
            ...(canAdjust ? [{ id: 'adjust', label: 'Adjust Stock', icon: 'reconcile' as const, dividerBefore: true, onSelect: () => openAdjust(it) }] : []),
            { id: 'history', label: 'View History', icon: 'audit', onSelect: () => setHistoryItem(it) },
            ...(canDelete ? [{ id: 'del', label: 'Delete Item', icon: 'delete' as const, dividerBefore: true, onSelect: () => setConfirmDeleteItem(it) }] : []),
          ];
          return <ActionMenu items={items} />;
        },
        meta: { align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [godownSummaryByCode, canEdit, canAdjust, canDelete, canCreateSale, canCreatePurchase]
  );

  const exportStock = (fmt: 'XLSX' | 'CSV' | 'PDF') => {
    if (!canExport) {
      pushToast({ tone: 'warning', title: 'Permission Required', body: 'You need INVENTORY.EXPORT to export.' });
      return;
    }
    const headers = ['Item Code', 'Item Name', 'Category', 'HSN/SAC', 'Unit', 'GST %', 'On Hand', 'Reserved', 'Available', 'Godown', 'Min Stock', 'Value', 'Status'];
    const mapped = filtered.map((r) => {
      const onHand = Number(r.openingStock ?? 0);
      const res = Number(r.reservedStock ?? 0);
      const avail = Math.max(0, onHand - res);
      return [r.itemCode, r.description, r.category, r.hsn, r.unit, Number(r.gst ?? 0), onHand, res, avail, godownSummaryByCode.get(r.itemCode) ?? 'Unassigned', Number(r.minimumStock ?? 0), avail * Number(r.purchasePrice ?? 0), stockStatusOf(r)];
    });
    if (fmt === 'XLSX') {
      triggerXlsxDownload('Stock_Register.xlsx', 'Stock Register', headers, mapped);
      recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'XLSX', moduleName: 'INVENTORY', fileName: 'Stock_Register.xlsx', status: 'COMPLETED' });
    } else if (fmt === 'CSV') {
      triggerCsvDownload('Stock_Register.csv', headers, mapped);
      recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'CSV', moduleName: 'INVENTORY', fileName: 'Stock_Register.csv', status: 'COMPLETED' });
    } else {
      openPrintableRegisterPdf({
        title: 'Stock & Godown Register',
        subtitle: `${filtered.length} item(s)`,
        headers,
        rows: mapped,
        moduleName: 'INVENTORY',
      });
    }
  };

  return (
    <>
      <RegisterPageTemplate
        title="Stock Register"
        subtitle="Track inventory levels, reservations, valuation and stock movement"
        icon="warehouse"
        actions={
          <div className="flex flex-wrap gap-2">
            {canCreate ? <ErpButton roleVariant="secondary" size="sm" icon="create" onClick={() => openDeepLink({ moduleKey: 'ITEM', reference: '', source: 'Stock Register' })}>New Item</ErpButton> : null}
            <ErpButton roleVariant="secondary" size="sm" icon="warehouse" onClick={() => setStudioOpen(true)}>Godown • Batch • BoM</ErpButton>
            {canAdjust ? <ErpButton roleVariant="create" size="sm" icon="reconcile" onClick={() => openAdjust()}>Stock Adjustment</ErpButton> : null}
          </div>
        }
        kpis={<KpiCardRow items={kpis} />}
        filters={
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex-1 min-w-64">
              <ErpInput placeholder="Search item code, name, HSN or location..." value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <ErpSelect value={categoryFilter} onChange={(e) => { setCategoryFilter(e.target.value); setPage(1); }}>
              <option value="">All Categories</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </ErpSelect>
            <ErpSelect value={godownFilter} onChange={(e) => { setGodownFilter(e.target.value); setPage(1); }}>
              <option value="">All Godowns</option>
              {warehouses.map((w) => <option key={w.id} value={String(w.id)}>{w.warehouseName}</option>)}
            </ErpSelect>
            <ErpSelect value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value as StockFilter); setPage(1); }}>
              <option value="">All Status</option>
              <option value="IN_STOCK">In Stock</option>
              <option value="LOW_STOCK">Low Stock</option>
              <option value="OUT_OF_STOCK">Out of Stock</option>
            </ErpSelect>
            <ErpButton size="sm" roleVariant="secondary" icon="filter" onClick={() => { setSearch(''); setCategoryFilter(''); setGodownFilter(''); setStatusFilter(''); setPage(1); }}>Reset</ErpButton>
            <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={invalidateInv}>Refresh</ErpButton>
            {canExport ? <ExportMenu onExportExcel={() => exportStock('XLSX')} onExportCsv={() => exportStock('CSV')} onExportPdf={() => exportStock('PDF')} /> : null}
          </div>
        }
        table={
          <ErpDataTable
            data={paged}
            columns={columns}
            isLoading={itemsQ.isLoading}
            page={safePage}
            pageSize={pageSize}
            pageSizeOptions={[25, 50, 100, 200]}
            totalRows={filtered.length}
            onPageChange={setPage}
            onPageSizeChange={(sz) => { setPageSize(sz); setPage(1); }}
            unitLabel="Records"
            onRowClick={(row) => setHistoryItem(row)}
            hideCsvButton
            onExportCsv={() => exportStock('CSV')}
            emptyMessage={itemsQ.isLoading ? 'Loading stock register...' : 'No stock records found.'}
          />
        }
      />

      <StockAdjustmentStudioModal
        open={adjustOpen}
        initialItem={adjustItem}
        items={allItems}
        warehouses={warehouses}
        onClose={() => setAdjustOpen(false)}
        onOpenHistory={(it) => { setAdjustOpen(false); setHistoryItem(it); }}
        onMutated={invalidateInv}
      />

      <ItemStockHistoryModal
        item={historyItem}
        warehouses={warehouses}
        onClose={() => setHistoryItem(null)}
        onAdjust={canAdjust ? (it) => openAdjust(it) : undefined}
      />

      <GodownBatchBomStudioModal
        open={studioOpen}
        items={allItems}
        warehouses={warehouses}
        onClose={() => setStudioOpen(false)}
        onInspectWarehouse={(w) => setTxWarehouse(w)}
        onMutated={invalidateInv}
      />

      <GodownInspectionModal
        warehouse={txWarehouse}
        onClose={() => setTxWarehouse(null)}
      />

      <ModalFrame open={Boolean(viewItem)} size="lg" title={`Item Specification — ${viewItem?.itemCode ?? ''}`} icon="view" onClose={() => setViewItem(null)}>
        {viewItem ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="erp-card p-3"><div className="erp-fg-neutral">Item Name</div><div className="font-bold mt-1">{viewItem.description}</div></div>
              <div className="erp-card p-3"><div className="erp-fg-neutral">Category / Unit</div><div className="font-bold mt-1">{viewItem.category || '—'} / {viewItem.unit || '—'}</div></div>
              <div className="erp-card p-3"><div className="erp-fg-neutral">HSN / GST</div><div className="font-bold erp-mono mt-1">{viewItem.hsn || '—'} • {Number(viewItem.gst ?? 0).toFixed(2)}%</div></div>
              <div className="erp-card p-3"><div className="erp-fg-neutral">Discount %</div><div className="font-bold erp-mono mt-1">{Number(viewItem.discountPercent ?? 0).toFixed(2)}%</div></div>
              <div className="erp-card p-3"><div className="erp-fg-neutral">On Hand / Reserved</div><div className="font-bold erp-mono mt-1">{Number(viewItem.openingStock ?? 0).toFixed(2)} / {Number(viewItem.reservedStock ?? 0).toFixed(2)}</div></div>
              <div className="erp-card p-3"><div className="erp-fg-neutral">Min Stock</div><div className="font-bold erp-mono mt-1">{Number(viewItem.minimumStock ?? 0).toFixed(2)}</div></div>
              <div className="erp-card p-3"><div className="erp-fg-neutral">Purchase Price</div><div className="font-bold erp-mono erp-fg-orange mt-1">{formatInr(viewItem.purchasePrice ?? 0)}</div></div>
              <div className="erp-card p-3"><div className="erp-fg-neutral">Selling Price</div><div className="font-bold erp-mono erp-fg-success mt-1">{formatInr(viewItem.sellingPrice ?? 0)}</div></div>
              <div className="erp-card p-3 sm:col-span-2"><div className="erp-fg-neutral">Godown Distribution</div><div className="font-bold erp-fg-teal mt-1">{godownSummaryByCode.get(viewItem.itemCode) ?? 'Unassigned'}</div></div>
              <div className="erp-card p-3 sm:col-span-2"><div className="erp-fg-neutral">Remarks</div><div className="mt-1">{viewItem.remarks || '—'}</div></div>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <ErpButton size="sm" roleVariant="secondary" icon="audit" onClick={() => { const it = viewItem; setViewItem(null); setHistoryItem(it); }}>Stock History</ErpButton>
              {canAdjust ? <ErpButton size="sm" roleVariant="warning" icon="reconcile" onClick={() => { const it = viewItem; setViewItem(null); openAdjust(it); }}>Adjust Stock</ErpButton> : null}
              {canEdit ? <ErpButton size="sm" roleVariant="edit" icon="edit" onClick={() => { const it = viewItem; setViewItem(null); openDeepLink({ moduleKey: 'ITEM', reference: it.itemCode, source: 'Stock Register' }); }}>Edit in Item Master</ErpButton> : null}
            </div>
          </div>
        ) : null}
      </ModalFrame>

      <ModalFrame open={Boolean(confirmDeleteItem)} title="Delete Item" icon="warning" onClose={() => setConfirmDeleteItem(null)}>
        <div className="space-y-3 text-xs">
          <p className="m-0">Permanently delete item <strong>{confirmDeleteItem?.itemCode} — {confirmDeleteItem?.description}</strong>? Referenced items are blocked by the server.</p>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setConfirmDeleteItem(null)}>Cancel</ErpButton>
            <ErpButton roleVariant="delete" disabled={delItemMut.isPending} onClick={() => { if (confirmDeleteItem) delItemMut.mutate(confirmDeleteItem); }}>Confirm Delete</ErpButton>
          </div>
        </div>
      </ModalFrame>
    </>
  );
}
