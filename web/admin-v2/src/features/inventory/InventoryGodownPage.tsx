import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu, type ActionMenuItem } from '../../components/erp/ActionMenu';
import { ExportMenu } from '../../components/erp/ExportMenu';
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
import { KpiCardRow, type KpiCardItem } from '../../components/erp/KpiCardRow';
import { useToast } from '../../components/erp/ToastProvider';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { RegisterPageTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import type {
  BatchRowDto,
  BomRecipeDto,
  GodownStockRowDto,
  GodownTransactionDto,
  GodownWarehouseDto,
  ManufacturingJournalDto,
  MasterItemDto,
  StockHistoryDto,
  WarehouseSummaryDto,
} from '../../core/api/inventoryTypes';
import { useAuth } from '../../core/auth/permissions';
import { formatBusinessDate, formatInr, todayBusinessIso } from '../../core/clock/businessClock';
import { triggerXlsxDownload } from '../../core/export/exportCsv';
import { recordDownloadTransfer } from '../../core/export/exportRegister';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';

type StockFilter = '' | 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';
type StudioTab = 'WAREHOUSES' | 'STOCK' | 'BATCHES' | 'BOMS' | 'MFG';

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
  const [confirmDeleteItem, setConfirmDeleteItem] = useState<MasterItemDto | null>(null);

  const [adjustItem, setAdjustItem] = useState<MasterItemDto | null>(null);
  const [adjustForm, setAdjustForm] = useState({ itemCode: '', type: 'ADD', quantity: '1', reason: '', referenceNo: '', unitCost: '', warehouseId: '' });
  const [historyItem, setHistoryItem] = useState<MasterItemDto | null>(null);
  const [viewItem, setViewItem] = useState<MasterItemDto | null>(null);

  const [studioOpen, setStudioOpen] = useState(false);
  const [studioTab, setStudioTab] = useState<StudioTab>('WAREHOUSES');
  const [whForm, setWhForm] = useState({ warehouseCode: '', warehouseName: '', location: '', isDefault: false });
  const [txWarehouse, setTxWarehouse] = useState<WarehouseSummaryDto | null>(null);
  const [transferForm, setTransferForm] = useState({ itemId: '', fromWarehouseId: '', toWarehouseId: '', quantity: '1', notes: '' });
  const [batchForm, setBatchForm] = useState({ itemId: '', warehouseId: '', batchNumber: '', mfgDate: todayBusinessIso(), expiryDate: '', quantity: '1', unitCost: '0' });
  const [rackEdit, setRackEdit] = useState<{ itemId: number; warehouseId: number; itemCode: string; rackBin: string } | null>(null);
  const [mfgForm, setMfgForm] = useState({ bomId: '', producedQty: '1', sourceWarehouseId: '', targetWarehouseId: '', mfgDate: todayBusinessIso(), batchNumber: '', notes: '' });

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { session, hasPermission } = useAuth();
  const { openDeepLink } = useDeepLink();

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
  const whSummaryQ = useQuery({
    queryKey: ['inventory', 'godowns', 'summary'],
    enabled: studioOpen && studioTab === 'WAREHOUSES',
    queryFn: async ({ signal }) => (await apiRequest<WarehouseSummaryDto[]>('/api/inventory/godowns/summary', { signal })).data ?? [],
  });
  const stockQ = useQuery({
    queryKey: ['inventory', 'godown-stock'],
    queryFn: async ({ signal }) => (await apiRequest<GodownStockRowDto[]>('/api/inventory/godown-stock', { signal })).data ?? [],
  });
  const whTxQ = useQuery({
    queryKey: ['inventory', 'godowns', txWarehouse?.warehouseId, 'transactions'],
    enabled: Boolean(txWarehouse?.warehouseId),
    queryFn: async ({ signal }) =>
      (await apiRequest<GodownTransactionDto[]>(`/api/inventory/godowns/${txWarehouse?.warehouseId}/transactions`, { signal })).data ?? [],
  });
  const batchesQ = useQuery({
    queryKey: ['inventory', 'batches'],
    enabled: studioOpen && studioTab === 'BATCHES',
    queryFn: async ({ signal }) => (await apiRequest<BatchRowDto[]>('/api/inventory/batches', { signal })).data ?? [],
  });
  const bomsQ = useQuery({
    queryKey: ['inventory', 'boms'],
    enabled: studioOpen && (studioTab === 'BOMS' || studioTab === 'MFG'),
    queryFn: async ({ signal }) => (await apiRequest<BomRecipeDto[]>('/api/inventory/boms', { signal })).data ?? [],
  });
  const mfgQ = useQuery({
    queryKey: ['inventory', 'mfg'],
    enabled: studioOpen && studioTab === 'MFG',
    queryFn: async ({ signal }) => (await apiRequest<ManufacturingJournalDto[]>('/api/inventory/manufacturing-journals', { signal })).data ?? [],
  });
  const historyQ = useQuery({
    queryKey: ['operations', 'stock', 'history', historyItem?.itemCode],
    enabled: Boolean(historyItem?.itemCode),
    queryFn: async ({ signal }) =>
      (await apiRequest<StockHistoryDto[]>(`/api/operations/stock/history?itemCode=${encodeURIComponent(historyItem?.itemCode ?? '')}`, { signal })).data ?? [],
  });

  const invalidateInv = () => {
    void qc.invalidateQueries({ queryKey: ['inventory'] });
    void qc.invalidateQueries({ queryKey: ['master', 'items'] });
  };

  const adjustMut = useMutation({
    mutationFn: async () => {
      if (!adjustForm.itemCode.trim()) throw new Error('Select an item.');
      const qty = Number(adjustForm.quantity);
      if (!Number.isFinite(qty) || qty <= 0) throw new Error('Quantity must be > 0.');
      return apiRequest('/api/operations/stock/adjust', {
        method: 'POST',
        body: {
          itemCode: adjustForm.itemCode.trim(),
          type: adjustForm.type,
          quantity: qty,
          reason: adjustForm.reason.trim(),
          referenceNo: adjustForm.referenceNo.trim(),
          createdBy: session?.username ?? 'User',
          unitCost: adjustForm.unitCost ? Number(adjustForm.unitCost) : null,
          warehouseId: adjustForm.warehouseId ? Number(adjustForm.warehouseId) : null,
        },
      });
    },
    onSuccess: (res) => {
      pushToast({ tone: res.staged ? 'warning' : 'success', title: res.staged ? 'Staged (HTTP 202)' : 'Stock Adjusted' });
      setAdjustItem(null);
      invalidateInv();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Adjustment Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const delItemMut = useMutation({
    mutationFn: async (it: MasterItemDto) =>
      apiRequest(`/api/master/items/${encodeURIComponent(it.itemCode)}?rowVersion=${it.rowVersion ?? -1}`, { method: 'DELETE' }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Item Deleted' });
      setConfirmDeleteItem(null);
      invalidateInv();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Delete Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const saveWhMut = useMutation({
    mutationFn: async () => {
      if (!whForm.warehouseCode.trim() || !whForm.warehouseName.trim()) throw new Error('Code and Name are required.');
      return apiRequest('/api/inventory/warehouses', { method: 'POST', body: { ...whForm, active: true } });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Godown Saved' });
      setWhForm({ warehouseCode: '', warehouseName: '', location: '', isDefault: false });
      invalidateInv();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const syncStockMut = useMutation({
    mutationFn: async () => apiRequest('/api/inventory/godown-stock/sync-unassigned', { method: 'POST' }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Unassigned Godown Stock Synced' });
      invalidateInv();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Sync Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const transferMut = useMutation({
    mutationFn: async () => {
      if (!transferForm.itemId || !transferForm.fromWarehouseId || !transferForm.toWarehouseId) throw new Error('Select item and both godowns.');
      return apiRequest('/api/inventory/transfers', {
        method: 'POST',
        body: {
          itemId: Number(transferForm.itemId),
          fromWarehouseId: Number(transferForm.fromWarehouseId),
          toWarehouseId: Number(transferForm.toWarehouseId),
          quantity: Number(transferForm.quantity) || 1,
          transferDate: todayBusinessIso(),
          notes: transferForm.notes.trim(),
        },
      });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Stock Transferred' });
      invalidateInv();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Transfer Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const createBatchMut = useMutation({
    mutationFn: async () => {
      if (!batchForm.itemId || !batchForm.warehouseId || !batchForm.batchNumber.trim()) throw new Error('Item, godown and batch number are required.');
      return apiRequest('/api/inventory/batches', {
        method: 'POST',
        body: {
          itemId: Number(batchForm.itemId),
          warehouseId: Number(batchForm.warehouseId),
          batchNumber: batchForm.batchNumber.trim(),
          manufacturingDate: batchForm.mfgDate,
          expiryDate: batchForm.expiryDate,
          quantity: Number(batchForm.quantity) || 1,
          unitCost: Number(batchForm.unitCost) || 0,
        },
      });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Batch Created' });
      setBatchForm((p) => ({ ...p, batchNumber: '' }));
      invalidateInv();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Batch Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const quarantineMut = useMutation({
    mutationFn: async (id: number) => apiRequest(`/api/inventory/batches/${id}/toggle-quarantine`, { method: 'POST' }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Quarantine Status Toggled' });
      void qc.invalidateQueries({ queryKey: ['inventory', 'batches'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Toggle Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const rackMut = useMutation({
    mutationFn: async () => {
      if (!rackEdit) return;
      return apiRequest('/api/inventory/godowns/update-rack-bin', {
        method: 'POST',
        body: { itemId: rackEdit.itemId, warehouseId: rackEdit.warehouseId, rackBin: rackEdit.rackBin.trim() },
      });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Rack / Bin Updated' });
      setRackEdit(null);
      void qc.invalidateQueries({ queryKey: ['inventory', 'godown-stock'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Update Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const execMfgMut = useMutation({
    mutationFn: async () => {
      if (!mfgForm.bomId || !mfgForm.sourceWarehouseId || !mfgForm.targetWarehouseId) throw new Error('Select BoM and godowns.');
      return apiRequest('/api/inventory/manufacturing-journals', {
        method: 'POST',
        body: {
          bomId: Number(mfgForm.bomId),
          producedQty: Number(mfgForm.producedQty) || 1,
          sourceWarehouseId: Number(mfgForm.sourceWarehouseId),
          targetWarehouseId: Number(mfgForm.targetWarehouseId),
          mfgDate: mfgForm.mfgDate,
          batchNumber: mfgForm.batchNumber.trim(),
          notes: mfgForm.notes.trim(),
        },
      });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Manufacturing Journal Executed' });
      invalidateInv();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Execution Failed', body: err instanceof Error ? err.message : 'Error' }),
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
    const pick = item ?? allItems[0];
    setAdjustForm({
      itemCode: pick?.itemCode ?? '',
      type: 'ADD',
      quantity: '1',
      reason: '',
      referenceNo: '',
      unitCost: pick ? String(pick.purchasePrice ?? 0) : '',
      warehouseId: warehouses.find((w) => w.isDefault)?.id ? String(warehouses.find((w) => w.isDefault)?.id) : '',
    });
    setAdjustItem(pick ?? { itemCode: '', description: '' });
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
    [allItems, warehouses, godownSummaryByCode, canEdit, canAdjust, canDelete, canCreateSale, canCreatePurchase]
  );

  const exportXlsx = () => {
    if (!canExport) {
      pushToast({ tone: 'warning', title: 'Permission Required', body: 'You need INVENTORY.EXPORT to export.' });
      return;
    }
    const fileName = 'Stock_Register.xlsx';
    triggerXlsxDownload(
      fileName,
      'Stock Register',
      ['Item Code', 'Item Name', 'Category', 'HSN/SAC', 'Unit', 'GST %', 'On Hand', 'Reserved', 'Available', 'Godown', 'Min Stock', 'Value', 'Status'],
      filtered.map((r) => {
        const onHand = Number(r.openingStock ?? 0);
        const res = Number(r.reservedStock ?? 0);
        const avail = Math.max(0, onHand - res);
        return [r.itemCode, r.description, r.category, r.hsn, r.unit, Number(r.gst ?? 0), onHand, res, avail, godownSummaryByCode.get(r.itemCode) ?? 'Unassigned', Number(r.minimumStock ?? 0), avail * Number(r.purchasePrice ?? 0), stockStatusOf(r)];
      })
    );
    recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'EXCEL', moduleName: 'INVENTORY', fileName, status: 'COMPLETED' });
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
            {canExport ? <ExportMenu onExportExcel={exportXlsx} /> : null}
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
            onExportCsv={exportXlsx}
            emptyMessage={itemsQ.isLoading ? 'Loading stock register...' : 'No stock records found.'}
          />
        }
      />

      <ModalFrame open={Boolean(adjustItem)} title="Stock Adjustment" icon="reconcile" onClose={() => setAdjustItem(null)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); adjustMut.mutate(); }}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Item" required htmlFor="sa-item">
              <ErpSelect id="sa-item" value={adjustForm.itemCode} onChange={(e) => setAdjustForm((p) => ({ ...p, itemCode: e.target.value }))}>
                {allItems.map((i) => <option key={i.itemCode} value={i.itemCode}>{i.itemCode} — {i.description}</option>)}
              </ErpSelect>
            </FormField>
            <FormField label="Type" required htmlFor="sa-type">
              <ErpSelect id="sa-type" value={adjustForm.type} onChange={(e) => setAdjustForm((p) => ({ ...p, type: e.target.value }))}>
                <option value="ADD">Add Stock (+)</option>
                <option value="REMOVE">Reduce Stock (-)</option>
                <option value="SET">Set Physical Qty (=)</option>
              </ErpSelect>
            </FormField>
            <FormField label="Quantity" required htmlFor="sa-qty"><ErpInput id="sa-qty" type="number" step="0.01" value={adjustForm.quantity} onChange={(e) => setAdjustForm((p) => ({ ...p, quantity: e.target.value }))} /></FormField>
            <FormField label="Godown" htmlFor="sa-wh">
              <ErpSelect id="sa-wh" value={adjustForm.warehouseId} onChange={(e) => setAdjustForm((p) => ({ ...p, warehouseId: e.target.value }))}>
                <option value="">Default Godown</option>
                {warehouses.map((w) => <option key={w.id} value={String(w.id)}>{w.warehouseName}</option>)}
              </ErpSelect>
            </FormField>
            <FormField label="Unit Cost (optional)" htmlFor="sa-cost"><ErpInput id="sa-cost" type="number" step="0.01" value={adjustForm.unitCost} onChange={(e) => setAdjustForm((p) => ({ ...p, unitCost: e.target.value }))} /></FormField>
            <FormField label="Reference No." htmlFor="sa-ref"><ErpInput id="sa-ref" value={adjustForm.referenceNo} onChange={(e) => setAdjustForm((p) => ({ ...p, referenceNo: e.target.value }))} /></FormField>
          </div>
          <FormField label="Reason" required htmlFor="sa-rsn"><ErpTextarea id="sa-rsn" rows={2} value={adjustForm.reason} onChange={(e) => setAdjustForm((p) => ({ ...p, reason: e.target.value }))} /></FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setAdjustItem(null)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" disabled={adjustMut.isPending}>Apply Adjustment</ErpButton>
          </div>
        </form>
      </ModalFrame>

      <ModalFrame open={Boolean(viewItem)} title={`Item Stock — ${viewItem?.itemCode ?? ''}`} icon="view" onClose={() => setViewItem(null)}>
        {viewItem ? (
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="erp-card p-3"><div className="erp-fg-neutral">Name</div><div className="font-bold mt-1">{viewItem.description}</div></div>
            <div className="erp-card p-3"><div className="erp-fg-neutral">On Hand / Reserved</div><div className="font-bold erp-mono mt-1">{viewItem.openingStock ?? 0} / {viewItem.reservedStock ?? 0}</div></div>
            <div className="erp-card p-3"><div className="erp-fg-neutral">Purchase Price</div><div className="font-bold erp-mono erp-fg-orange mt-1">{formatInr(viewItem.purchasePrice ?? 0)}</div></div>
            <div className="erp-card p-3"><div className="erp-fg-neutral">Selling Price</div><div className="font-bold erp-mono erp-fg-success mt-1">{formatInr(viewItem.sellingPrice ?? 0)}</div></div>
          </div>
        ) : null}
      </ModalFrame>

      <ModalFrame open={Boolean(historyItem)} size="workspace" title={`Stock History — ${historyItem?.itemCode ?? ''}`} icon="audit" onClose={() => setHistoryItem(null)}>
        <ErpDataTable
          data={(historyQ.data ?? []).map((h, i) => ({ ...h, id: i }))}
          columns={[
            { accessorKey: 'date', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.date) },
            { accessorKey: 'type', header: 'Type', cell: ({ row }) => <StatusBadge status={row.original.type || 'TXN'} tone="info" /> },
            { accessorKey: 'reference', header: 'Reference', cell: ({ row }) => <span className="erp-mono erp-fg-primary">{row.original.reference || '—'}</span> },
            { accessorKey: 'partyName', header: 'Party', cell: ({ row }) => row.original.partyName || '—' },
            { accessorKey: 'warehouseName', header: 'Godown', cell: ({ row }) => row.original.warehouseName || '—' },
            { accessorKey: 'quantity', header: 'Qty', cell: ({ row }) => <span className="erp-mono font-bold">{row.original.quantity ?? 0}</span>, meta: { align: 'right' } },
            { accessorKey: 'reason', header: 'Reason', cell: ({ row }) => row.original.reason || '—' },
          ]}
          emptyMessage="No stock history found."
        />
      </ModalFrame>

      <ModalFrame open={studioOpen} size="workspace" title="Godown • Batch • BoM Studio" subtitle="Multi-godown transfers, FEFO batches, Rack/Bin & manufacturing journals" icon="warehouse" onClose={() => setStudioOpen(false)}>
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {([['WAREHOUSES', 'Godowns'], ['STOCK', 'Godown Stock & Transfers'], ['BATCHES', 'Batches & Quarantine'], ['BOMS', 'Bill of Materials'], ['MFG', 'Manufacturing Journals']] as const).map(([k, lbl]) => (
              <ErpButton key={k} size="sm" roleVariant={studioTab === k ? 'primary' : 'secondary'} onClick={() => setStudioTab(k)}>{lbl}</ErpButton>
            ))}
            <ErpButton size="sm" roleVariant="save" icon="refresh" onClick={() => syncStockMut.mutate()}>Sync Unassigned</ErpButton>
          </div>

          {studioTab === 'WAREHOUSES' ? (
            <div className="space-y-3 text-xs">
              <form className="erp-card p-3 grid grid-cols-1 sm:grid-cols-4 gap-2 items-end" onSubmit={(e: FormEvent) => { e.preventDefault(); saveWhMut.mutate(); }}>
                <FormField label="Code" required htmlFor="wh-c"><ErpInput id="wh-c" value={whForm.warehouseCode} onChange={(e) => setWhForm((p) => ({ ...p, warehouseCode: e.target.value }))} /></FormField>
                <FormField label="Godown Name" required htmlFor="wh-n"><ErpInput id="wh-n" value={whForm.warehouseName} onChange={(e) => setWhForm((p) => ({ ...p, warehouseName: e.target.value }))} /></FormField>
                <FormField label="Location" htmlFor="wh-l"><ErpInput id="wh-l" value={whForm.location} onChange={(e) => setWhForm((p) => ({ ...p, location: e.target.value }))} /></FormField>
                <ErpButton type="submit" size="sm" roleVariant="create" icon="create">Add Godown</ErpButton>
              </form>
              <ErpDataTable
                data={(whSummaryQ.data ?? []).map((w) => ({ ...w, id: w.warehouseId }))}
                columns={[
                  { accessorKey: 'warehouseCode', header: 'Code', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.warehouseCode}</span> },
                  { accessorKey: 'warehouseName', header: 'Godown Name' },
                  { accessorKey: 'location', header: 'Location', cell: ({ row }) => row.original.location || '—' },
                  { accessorKey: 'itemCount', header: 'SKUs', meta: { align: 'right' } },
                  { accessorKey: 'totalQty', header: 'Qty', meta: { align: 'right' } },
                  { accessorKey: 'totalValue', header: 'Value', cell: ({ row }) => formatInr(Number(row.original.totalValue ?? 0)), meta: { align: 'right' } },
                  { id: 'act', header: 'Actions', cell: ({ row }) => <ErpButton size="sm" roleVariant="view" onClick={() => setTxWarehouse(row.original)}>Transactions</ErpButton>, meta: { align: 'center' } },
                ]}
                emptyMessage="No godowns found."
              />
            </div>
          ) : null}

          {studioTab === 'STOCK' ? (
            <div className="space-y-3 text-xs">
              <form className="erp-card p-3 grid grid-cols-1 sm:grid-cols-6 gap-2 items-end" onSubmit={(e: FormEvent) => { e.preventDefault(); transferMut.mutate(); }}>
                <FormField label="Item" required htmlFor="tr-i"><ErpSelect id="tr-i" value={transferForm.itemId} onChange={(e) => setTransferForm((p) => ({ ...p, itemId: e.target.value }))}><option value="">Item...</option>{allItems.filter((i) => i.id).map((i) => <option key={i.id} value={String(i.id)}>{i.itemCode}</option>)}</ErpSelect></FormField>
                <FormField label="From" required htmlFor="tr-f"><ErpSelect id="tr-f" value={transferForm.fromWarehouseId} onChange={(e) => setTransferForm((p) => ({ ...p, fromWarehouseId: e.target.value }))}><option value="">From...</option>{warehouses.map((w) => <option key={w.id} value={String(w.id)}>{w.warehouseName}</option>)}</ErpSelect></FormField>
                <FormField label="To" required htmlFor="tr-t"><ErpSelect id="tr-t" value={transferForm.toWarehouseId} onChange={(e) => setTransferForm((p) => ({ ...p, toWarehouseId: e.target.value }))}><option value="">To...</option>{warehouses.map((w) => <option key={w.id} value={String(w.id)}>{w.warehouseName}</option>)}</ErpSelect></FormField>
                <FormField label="Qty" required htmlFor="tr-q"><ErpInput id="tr-q" type="number" step="0.01" value={transferForm.quantity} onChange={(e) => setTransferForm((p) => ({ ...p, quantity: e.target.value }))} /></FormField>
                <FormField label="Notes" htmlFor="tr-n"><ErpInput id="tr-n" value={transferForm.notes} onChange={(e) => setTransferForm((p) => ({ ...p, notes: e.target.value }))} /></FormField>
                <ErpButton type="submit" size="sm" roleVariant="save" icon="transfer">Transfer</ErpButton>
              </form>
              <ErpDataTable
                data={(stockQ.data ?? []).map((s, i) => ({ ...s, id: `${s.itemId}-${s.warehouseId}-${i}` }))}
                columns={[
                  { accessorKey: 'itemCode', header: 'Item Code', cell: ({ row }) => <span className="erp-mono font-bold">{row.original.itemCode}</span> },
                  { accessorKey: 'itemName', header: 'Item Name' },
                  { accessorKey: 'warehouseName', header: 'Godown' },
                  { accessorKey: 'rackBin', header: 'Rack / Bin', cell: ({ row }) => row.original.rackBin || '—' },
                  { accessorKey: 'quantity', header: 'Qty', meta: { align: 'right' } },
                  { accessorKey: 'stockValue', header: 'Value', cell: ({ row }) => formatInr(Number(row.original.stockValue ?? 0)), meta: { align: 'right' } },
                  { id: 'rk', header: 'Actions', cell: ({ row }) => <ErpButton size="sm" roleVariant="edit" onClick={() => setRackEdit({ itemId: row.original.itemId, warehouseId: row.original.warehouseId, itemCode: row.original.itemCode, rackBin: row.original.rackBin ?? '' })}>Rack/Bin</ErpButton>, meta: { align: 'center' } },
                ]}
                emptyMessage="No godown stock records."
              />
            </div>
          ) : null}

          {studioTab === 'BATCHES' ? (
            <div className="space-y-3 text-xs">
              <form className="erp-card p-3 grid grid-cols-1 sm:grid-cols-6 gap-2 items-end" onSubmit={(e: FormEvent) => { e.preventDefault(); createBatchMut.mutate(); }}>
                <FormField label="Item" required htmlFor="bt-i"><ErpSelect id="bt-i" value={batchForm.itemId} onChange={(e) => setBatchForm((p) => ({ ...p, itemId: e.target.value }))}><option value="">Item...</option>{allItems.filter((i) => i.id).map((i) => <option key={i.id} value={String(i.id)}>{i.itemCode}</option>)}</ErpSelect></FormField>
                <FormField label="Godown" required htmlFor="bt-w"><ErpSelect id="bt-w" value={batchForm.warehouseId} onChange={(e) => setBatchForm((p) => ({ ...p, warehouseId: e.target.value }))}><option value="">Godown...</option>{warehouses.map((w) => <option key={w.id} value={String(w.id)}>{w.warehouseName}</option>)}</ErpSelect></FormField>
                <FormField label="Batch #" required htmlFor="bt-n"><ErpInput id="bt-n" value={batchForm.batchNumber} onChange={(e) => setBatchForm((p) => ({ ...p, batchNumber: e.target.value }))} /></FormField>
                <FormField label="Expiry" htmlFor="bt-e"><ErpDatePicker id="bt-e" value={batchForm.expiryDate} onChange={(v) => setBatchForm((p) => ({ ...p, expiryDate: v }))} /></FormField>
                <FormField label="Qty" htmlFor="bt-q"><ErpInput id="bt-q" type="number" step="0.01" value={batchForm.quantity} onChange={(e) => setBatchForm((p) => ({ ...p, quantity: e.target.value }))} /></FormField>
                <ErpButton type="submit" size="sm" roleVariant="create" icon="create">Add Batch</ErpButton>
              </form>
              <ErpDataTable
                data={batchesQ.data ?? []}
                columns={[
                  { accessorKey: 'batchNumber', header: 'Batch #', cell: ({ row }) => <span className="erp-mono font-bold">{row.original.batchNumber}</span> },
                  { accessorKey: 'itemCode', header: 'Item' },
                  { accessorKey: 'warehouseName', header: 'Godown' },
                  { accessorKey: 'expiryDate', header: 'Expiry', cell: ({ row }) => formatBusinessDate(row.original.expiryDate) },
                  { accessorKey: 'expiryStatus', header: 'FEFO', cell: ({ row }) => <StatusBadge status={row.original.expiryStatus || 'OK'} /> },
                  { accessorKey: 'quantity', header: 'Qty', meta: { align: 'right' } },
                  { id: 'q', header: 'Actions', cell: ({ row }) => <ErpButton size="sm" roleVariant={row.original.quarantine ? 'approve' : 'warning'} onClick={() => quarantineMut.mutate(row.original.id)}>{row.original.quarantine ? 'Release' : 'Quarantine'}</ErpButton>, meta: { align: 'center' } },
                ]}
                emptyMessage="No batches found."
              />
            </div>
          ) : null}

          {studioTab === 'BOMS' ? (
            <ErpDataTable
              data={bomsQ.data ?? []}
              columns={[
                { accessorKey: 'bomCode', header: 'BoM Code', cell: ({ row }) => <span className="erp-mono font-bold">{row.original.bomCode}</span> },
                { accessorKey: 'recipeName', header: 'Recipe' },
                { accessorKey: 'finishedItemCode', header: 'Finished Item' },
                { accessorKey: 'outputQty', header: 'Output Qty', meta: { align: 'right' } },
                { accessorKey: 'overheadCostPerBatch', header: 'Overhead', cell: ({ row }) => formatInr(Number(row.original.overheadCostPerBatch ?? 0)), meta: { align: 'right' } },
              ]}
              emptyMessage="No BoM recipes found."
            />
          ) : null}

          {studioTab === 'MFG' ? (
            <div className="space-y-3 text-xs">
              <form className="erp-card p-3 grid grid-cols-1 sm:grid-cols-6 gap-2 items-end" onSubmit={(e: FormEvent) => { e.preventDefault(); execMfgMut.mutate(); }}>
                <FormField label="BoM" required htmlFor="mf-b"><ErpSelect id="mf-b" value={mfgForm.bomId} onChange={(e) => setMfgForm((p) => ({ ...p, bomId: e.target.value }))}><option value="">BoM...</option>{(bomsQ.data ?? []).map((b) => <option key={b.id} value={String(b.id)}>{b.bomCode} — {b.recipeName}</option>)}</ErpSelect></FormField>
                <FormField label="From" required htmlFor="mf-s"><ErpSelect id="mf-s" value={mfgForm.sourceWarehouseId} onChange={(e) => setMfgForm((p) => ({ ...p, sourceWarehouseId: e.target.value }))}><option value="">Raw...</option>{warehouses.map((w) => <option key={w.id} value={String(w.id)}>{w.warehouseName}</option>)}</ErpSelect></FormField>
                <FormField label="To" required htmlFor="mf-t"><ErpSelect id="mf-t" value={mfgForm.targetWarehouseId} onChange={(e) => setMfgForm((p) => ({ ...p, targetWarehouseId: e.target.value }))}><option value="">FG...</option>{warehouses.map((w) => <option key={w.id} value={String(w.id)}>{w.warehouseName}</option>)}</ErpSelect></FormField>
                <FormField label="Produced Qty" htmlFor="mf-q"><ErpInput id="mf-q" type="number" step="0.01" value={mfgForm.producedQty} onChange={(e) => setMfgForm((p) => ({ ...p, producedQty: e.target.value }))} /></FormField>
                <FormField label="Batch #" htmlFor="mf-bt"><ErpInput id="mf-bt" value={mfgForm.batchNumber} onChange={(e) => setMfgForm((p) => ({ ...p, batchNumber: e.target.value }))} /></FormField>
                <ErpButton type="submit" size="sm" roleVariant="save">Execute</ErpButton>
              </form>
              <ErpDataTable
                data={mfgQ.data ?? []}
                columns={[
                  { accessorKey: 'journalNo', header: 'Journal #', cell: ({ row }) => <span className="erp-mono font-bold">{row.original.journalNo}</span> },
                  { accessorKey: 'mfgDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.mfgDate) },
                  { accessorKey: 'bomCode', header: 'BoM' },
                  { accessorKey: 'finishedItemCode', header: 'Finished Item' },
                  { accessorKey: 'producedQty', header: 'Qty', meta: { align: 'right' } },
                  { accessorKey: 'effectiveUnitCost', header: 'Unit Cost', cell: ({ row }) => formatInr(Number(row.original.effectiveUnitCost ?? 0)), meta: { align: 'right' } },
                ]}
                emptyMessage="No manufacturing journals executed."
              />
            </div>
          ) : null}
        </div>
      </ModalFrame>

      <ModalFrame open={Boolean(txWarehouse)} size="lg" title={`Godown Transactions — ${txWarehouse?.warehouseName ?? ''}`} icon="audit" onClose={() => setTxWarehouse(null)}>
        <ErpDataTable
          data={(whTxQ.data ?? []).map((t, i) => ({ ...t, id: i }))}
          columns={[
            { accessorKey: 'date', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.date) },
            { accessorKey: 'type', header: 'Type' },
            { accessorKey: 'referenceNo', header: 'Reference', cell: ({ row }) => <span className="erp-mono">{row.original.referenceNo || '—'}</span> },
            { accessorKey: 'itemCode', header: 'Item' },
            { accessorKey: 'quantity', header: 'Qty', meta: { align: 'right' } },
            { accessorKey: 'partyName', header: 'Party', cell: ({ row }) => row.original.partyName || '—' },
          ]}
          emptyMessage="No transactions for this godown."
        />
      </ModalFrame>

      <ModalFrame open={Boolean(rackEdit)} title={`Update Rack / Bin — ${rackEdit?.itemCode ?? ''}`} icon="warehouse" onClose={() => setRackEdit(null)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); rackMut.mutate(); }}>
          <FormField label="Rack / Bin" required htmlFor="rk-in"><ErpInput id="rk-in" value={rackEdit?.rackBin ?? ''} onChange={(e) => setRackEdit((p) => (p ? { ...p, rackBin: e.target.value } : null))} /></FormField>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setRackEdit(null)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="save">Save</ErpButton></div>
        </form>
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
