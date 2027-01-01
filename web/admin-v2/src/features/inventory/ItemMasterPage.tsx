import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu, type ActionMenuItem } from '../../components/erp/ActionMenu';
import { ExportMenu } from '../../components/erp/ExportMenu';
import {
  ErpButton,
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
import { MasterCrudTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import type { MasterItemDto, StockHistoryDto } from '../../core/api/inventoryTypes';
import { useAuth } from '../../core/auth/permissions';
import { formatBusinessDate, formatInr } from '../../core/clock/businessClock';
import { triggerCsvDownload, triggerXlsxDownload } from '../../core/export/exportCsv';
import { openPrintableRegisterPdf, recordDownloadTransfer } from '../../core/export/exportRegister';
import { useLookupValues } from '../../core/lookups/useLookups';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import { RecordAuditDrawer } from '../shared/PartyAuditDrawer';

const EMPTY_ITEM: MasterItemDto = {
  itemCode: '',
  description: '',
  category: '',
  brand: '',
  material: '',
  size: '',
  unit: 'NOS',
  hsn: '',
  gst: 18,
  discountPercent: 0,
  purchasePrice: 0,
  sellingPrice: 0,
  openingStock: 0,
  minimumStock: 0,
  reservedStock: 0,
  location: '',
  remarks: '',
  active: true,
  rowVersion: 0,
};

export function ItemMasterPage() {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [selectedCodes, setSelectedCodes] = useState<string[]>([]);
  const [selectedRow, setSelectedRow] = useState<MasterItemDto | null>(null);
  const [editItem, setEditItem] = useState<MasterItemDto | null>(null);
  const [viewItem, setViewItem] = useState<MasterItemDto | null>(null);
  const [historyItem, setHistoryItem] = useState<MasterItemDto | null>(null);
  const [auditItem, setAuditItem] = useState<MasterItemDto | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<MasterItemDto | null>(null);
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const [bulkConfirmText, setBulkConfirmText] = useState('');
  const [bulkBlocked, setBulkBlocked] = useState<{ itemCode: string; usages?: string[] }[] | null>(null);

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { openDeepLink, consumeForView } = useDeepLink();
  const { hasPermission } = useAuth();

  const canCreate = hasPermission('INVENTORY.CREATE');
  const canEdit = hasPermission('INVENTORY.EDIT');
  const canDelete = hasPermission('INVENTORY.DELETE');
  const canExport = hasPermission('INVENTORY.EXPORT');
  const canImport = hasPermission('IMPORT.ITEMS');
  const canCreateSale = hasPermission('SALES.CREATE');
  const canCreatePurchase = hasPermission('PURCHASE.CREATE');

  const unitsQ = useLookupValues('UNIT');
  const categoriesQ = useLookupValues('CATEGORY');
  const brandsQ = useLookupValues('BRAND');

  const query = useQuery({
    queryKey: ['master', 'items'],
    queryFn: async ({ signal }) => (await apiRequest<MasterItemDto[]>('/api/master/items', { signal })).data ?? [],
  });

  useEffect(() => {
    const target = consumeForView('items');
    if (!target?.reference) return;
    const ref = target.reference.trim();
    if (ref.toUpperCase() === 'NEW') {
      void openCreateItem();
      return;
    }
    setSearch(ref);
    setPage(1);
    const matched = (query.data ?? []).find((it) => it.itemCode.toLowerCase() === ref.toLowerCase());
    if (matched && target.action === 'EDIT') {
      setEditItem({ ...matched });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [consumeForView, query.data]);

  const historyQ = useQuery({
    queryKey: ['operations', 'stock', 'history', historyItem?.itemCode],
    enabled: Boolean(historyItem?.itemCode),
    queryFn: async ({ signal }) =>
      (await apiRequest<StockHistoryDto[]>(
        `/api/operations/stock/history?itemCode=${encodeURIComponent(historyItem?.itemCode ?? '')}`,
        { signal }
      )).data ?? [],
  });

  const openCreateItem = async () => {
    if (!canCreate) {
      pushToast({ tone: 'warning', title: 'Permission Required', body: 'You need INVENTORY.CREATE to add items.' });
      return;
    }
    try {
      const next = await apiRequest<{ code?: string }>('/api/master/items/next-code');
      setEditItem({ ...EMPTY_ITEM, itemCode: next.data?.code ?? '' });
    } catch {
      setEditItem({ ...EMPTY_ITEM });
    }
  };

  const openEditLatest = async (it: MasterItemDto) => {
    try {
      const list = (await apiRequest<MasterItemDto[]>('/api/master/items')).data ?? [];
      const fresh = list.find((x) => x.itemCode === it.itemCode) ?? it;
      setEditItem({ ...EMPTY_ITEM, ...fresh });
    } catch {
      setEditItem({ ...EMPTY_ITEM, ...it });
    }
  };

  const saveMut = useMutation({
    mutationFn: async (item: MasterItemDto) => {
      if (!item.itemCode.trim()) throw new Error('Item Code is required.');
      if (!item.description.trim()) throw new Error('Item Name / Description is required.');
      const isEdit = item.id != null && item.id > 0;
      return apiRequest<MasterItemDto>('/api/master/items', {
        method: isEdit ? 'PUT' : 'POST',
        body: {
          id: isEdit ? item.id : null,
          itemCode: item.itemCode.trim(),
          description: item.description.trim(),
          category: (item.category ?? '').trim(),
          brand: (item.brand ?? '').trim(),
          material: (item.material ?? '').trim(),
          size: (item.size ?? '').trim(),
          unit: (item.unit ?? 'NOS').trim(),
          hsn: (item.hsn ?? '').trim(),
          gst: Number(item.gst ?? 0),
          discountPercent: Number(item.discountPercent ?? 0),
          purchasePrice: Number(item.purchasePrice ?? 0),
          sellingPrice: Number(item.sellingPrice ?? 0),
          openingStock: Number(item.openingStock ?? 0),
          minimumStock: Number(item.minimumStock ?? 0),
          reservedStock: Number(item.reservedStock ?? 0),
          location: (item.location ?? '').trim(),
          remarks: (item.remarks ?? '').trim(),
          active: item.active !== false,
          rowVersion: item.rowVersion ?? 0,
        },
      });
    },
    onSuccess: (res) => {
      pushToast({ tone: res.staged ? 'warning' : 'success', title: res.staged ? 'Staged (HTTP 202)' : 'Item Saved', body: res.data?.itemCode });
      setEditItem(null);
      void qc.invalidateQueries({ queryKey: ['master', 'items'] });
      void qc.invalidateQueries({ queryKey: ['inventory'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const delMut = useMutation({
    mutationFn: async (item: MasterItemDto) =>
      apiRequest(`/api/master/items/${encodeURIComponent(item.itemCode)}?rowVersion=${item.rowVersion ?? -1}`, { method: 'DELETE' }),
    onSuccess: (res) => {
      pushToast({ tone: res.staged ? 'warning' : 'success', title: res.staged ? 'Staged (HTTP 202)' : 'Item Deleted' });
      setSelectedRow(null);
      setConfirmDelete(null);
      void qc.invalidateQueries({ queryKey: ['master', 'items'] });
      void qc.invalidateQueries({ queryKey: ['inventory'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Delete Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const validateBulkDeleteMut = useMutation({
    mutationFn: async () => {
      if (selectedCodes.length === 0) throw new Error('Select at least one item.');
      return (
        await apiRequest<{ valid: boolean; issues?: { itemCode: string; usages?: string[] }[] }>(
          '/api/master/items/bulk-delete/validate',
          { method: 'POST', body: { itemCodes: selectedCodes } }
        )
      ).data;
    },
    onSuccess: (val) => {
      if (val && !val.valid && val.issues?.length) {
        setBulkBlocked(val.issues);
      } else {
        setBulkConfirmText('');
        setBulkConfirmOpen(true);
      }
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Validation Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const bulkDeleteMut = useMutation({
    mutationFn: async () =>
      apiRequest<{ message?: string }>('/api/master/items/bulk-delete', {
        method: 'POST',
        body: { itemCodes: selectedCodes },
      }),
    onSuccess: (res) => {
      pushToast({ tone: 'success', title: 'Bulk Delete Complete', body: res.data?.message });
      setBulkConfirmOpen(false);
      setSelectedCodes([]);
      void qc.invalidateQueries({ queryKey: ['master', 'items'] });
      void qc.invalidateQueries({ queryKey: ['inventory'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Bulk Delete Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const allItems = useMemo(() => query.data ?? [], [query.data]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allItems.filter((r) => !q || `${r.itemCode} ${r.description} ${r.category ?? ''} ${r.brand ?? ''} ${r.hsn ?? ''}`.toLowerCase().includes(q));
  }, [allItems, search]);

  const safePage = Math.min(page, Math.max(1, Math.ceil(filtered.length / pageSize)));
  const paged = useMemo(
    () => filtered.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filtered, safePage, pageSize]
  );

  const distinctCategories = useMemo(
    () => new Set(allItems.map((i) => (i.category ?? '').trim()).filter(Boolean)).size,
    [allItems]
  );
  const lowStockCount = useMemo(
    () => allItems.filter((i) => Math.max(0, Number(i.openingStock ?? 0) - Number(i.reservedStock ?? 0)) <= Number(i.minimumStock ?? 0)).length,
    [allItems]
  );
  const catalogValue = useMemo(
    () => allItems.reduce((s, i) => s + Math.max(0, Number(i.openingStock ?? 0) - Number(i.reservedStock ?? 0)) * Number(i.purchasePrice ?? 0), 0),
    [allItems]
  );

  const kpis: KpiCardItem[] = [
    { id: 'tot', label: 'Total Items', value: String(allItems.length), pill: 'All', pillTone: 'primary', icon: 'item', tone: 'primary', sublabel: 'Catalog records' },
    { id: 'cat', label: 'Categories', value: String(distinctCategories), pill: 'Groups', pillTone: 'purple', icon: 'layers', tone: 'purple', sublabel: 'Active item groups' },
    { id: 'low', label: 'Low Stock', value: String(lowStockCount), pill: 'Alert', pillTone: 'orange', icon: 'warning', tone: 'orange', sublabel: 'At or below minimum' },
    { id: 'val', label: 'Catalog Value', value: formatInr(catalogValue), pill: 'Value', pillTone: 'success', icon: 'amount', tone: 'success', sublabel: 'Available stock valuation' },
  ];

  const toggleCode = (code: string) => {
    setSelectedCodes((prev) => (prev.includes(code) ? prev.filter((x) => x !== code) : [...prev, code]));
  };
  const allPagedSelected = paged.length > 0 && paged.every((it) => selectedCodes.includes(it.itemCode));
  const toggleAllPaged = () => {
    if (allPagedSelected) {
      const pagedSet = new Set(paged.map((p) => p.itemCode));
      setSelectedCodes((prev) => prev.filter((c) => !pagedSet.has(c)));
    } else {
      setSelectedCodes((prev) => Array.from(new Set([...prev, ...paged.map((p) => p.itemCode)])));
    }
  };

  const columns = useMemo<ColumnDef<MasterItemDto & { id: number | string }>[]>(
    () => [
      {
        id: 'select',
        header: () => (
          <ErpButton size="sm" roleVariant={allPagedSelected ? 'primary' : 'ghost'} onClick={toggleAllPaged}>
            {allPagedSelected ? '✓' : '○'}
          </ErpButton>
        ),
        cell: ({ row }) => {
          const checked = selectedCodes.includes(row.original.itemCode);
          return (
            <ErpButton size="sm" roleVariant={checked ? 'primary' : 'ghost'} onClick={() => toggleCode(row.original.itemCode)}>
              {checked ? '✓' : '○'}
            </ErpButton>
          );
        },
        meta: { align: 'center' },
      },
      { accessorKey: 'itemCode', header: 'Item Code', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.itemCode}</span> },
      { accessorKey: 'description', header: 'Item Name', cell: ({ row }) => <span className="erp-fg-indigo font-semibold">{row.original.description}</span> },
      { accessorKey: 'category', header: 'Category', cell: ({ row }) => row.original.category || '—' },
      { accessorKey: 'unit', header: 'Unit', cell: ({ row }) => row.original.unit || '—' },
      { accessorKey: 'hsn', header: 'HSN/SAC', cell: ({ row }) => <span className="erp-mono">{row.original.hsn || '—'}</span> },
      { accessorKey: 'gst', header: 'GST %', cell: ({ row }) => <span className="erp-mono">{Number(row.original.gst ?? 0).toFixed(2)}</span>, meta: { align: 'right' } },
      { accessorKey: 'discountPercent', header: 'Discount %', cell: ({ row }) => <span className="erp-mono">{Number(row.original.discountPercent ?? 0).toFixed(2)}</span>, meta: { align: 'right' } },
      { accessorKey: 'purchasePrice', header: 'Purchase Price', cell: ({ row }) => <span className="erp-mono erp-fg-orange">{formatInr(row.original.purchasePrice ?? 0)}</span>, meta: { align: 'right' } },
      { accessorKey: 'sellingPrice', header: 'Selling Price', cell: ({ row }) => <span className="erp-mono erp-fg-success font-bold">{formatInr(row.original.sellingPrice ?? 0)}</span>, meta: { align: 'right' } },
      { accessorKey: 'openingStock', header: 'In Stock', cell: ({ row }) => <span className="erp-mono font-bold">{Number(row.original.openingStock ?? 0).toFixed(2)}</span>, meta: { align: 'right' } },
      { accessorKey: 'minimumStock', header: 'Min Stock', cell: ({ row }) => <span className="erp-mono">{Number(row.original.minimumStock ?? 0).toFixed(2)}</span>, meta: { align: 'right' } },
      { accessorKey: 'remarks', header: 'Remarks', cell: ({ row }) => row.original.remarks || '—' },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => {
          const it = row.original;
          const items: ActionMenuItem[] = [
            ...(canCreate ? [{ id: 'create', label: 'Create Item', icon: 'create' as const, onSelect: () => void openCreateItem() }] : []),
            { id: 'view', label: 'View Item', icon: 'view', onSelect: () => setViewItem(it) },
            ...(canEdit ? [{ id: 'edit', label: 'Edit Item', icon: 'edit' as const, onSelect: () => void openEditLatest(it) }] : []),
            { id: 'history', label: 'Transaction History', icon: 'audit', onSelect: () => setHistoryItem(it) },
            { id: 'audit', label: 'Audit Trail', icon: 'audit', onSelect: () => setAuditItem(it) },
            ...(canCreateSale ? [{ id: 'sale', label: 'Create Sale', icon: 'sales' as const, dividerBefore: true, onSelect: () => openDeepLink({ moduleKey: 'SALE_EDITOR', reference: it.itemCode, source: 'Item Master' }) }] : []),
            ...(canCreatePurchase ? [{ id: 'purchase', label: 'Create Purchase', icon: 'purchase' as const, onSelect: () => openDeepLink({ moduleKey: 'PURCHASE_EDITOR', reference: it.itemCode, source: 'Item Master' }) }] : []),
            ...(canDelete ? [{ id: 'del', label: 'Delete Item', icon: 'delete' as const, dividerBefore: true, onSelect: () => setConfirmDelete(it) }] : []),
          ];
          return <ActionMenu items={items} />;
        },
        meta: { align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedCodes, paged, allPagedSelected, canCreate, canEdit, canDelete, canCreateSale, canCreatePurchase]
  );

  const exportItems = (fmt: 'XLSX' | 'CSV' | 'PDF') => {
    if (!canExport) {
      pushToast({ tone: 'warning', title: 'Permission Required', body: 'You need INVENTORY.EXPORT to export.' });
      return;
    }
    const headers = ['Item Code', 'Item Name', 'Category', 'Brand', 'Material', 'Size', 'Unit', 'HSN/SAC', 'GST %', 'Discount %', 'Purchase Price', 'Selling Price', 'In Stock', 'Min Stock', 'Location', 'Remarks'];
    const mapped = filtered.map((r) => [r.itemCode, r.description, r.category, r.brand, r.material, r.size, r.unit, r.hsn, Number(r.gst ?? 0), Number(r.discountPercent ?? 0), Number(r.purchasePrice ?? 0), Number(r.sellingPrice ?? 0), Number(r.openingStock ?? 0), Number(r.minimumStock ?? 0), r.location, r.remarks]);
    if (fmt === 'XLSX') {
      triggerXlsxDownload('Item_Master.xlsx', 'Items', headers, mapped);
      recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'XLSX', moduleName: 'ITEM', fileName: 'Item_Master.xlsx', status: 'COMPLETED' });
    } else if (fmt === 'CSV') {
      triggerCsvDownload('Item_Master.csv', headers, mapped);
      recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'CSV', moduleName: 'ITEM', fileName: 'Item_Master.csv', status: 'COMPLETED' });
    } else {
      openPrintableRegisterPdf({
        title: 'Items Master Catalog',
        subtitle: `${filtered.length} item(s)`,
        headers: ['Item Code', 'Item Name', 'Category', 'Unit', 'HSN', 'GST %', 'Purchase ₹', 'Selling ₹', 'In Stock', 'Min Stock'],
        rows: filtered.map((r) => [r.itemCode, r.description, r.category ?? '', r.unit ?? '', r.hsn ?? '', `${Number(r.gst ?? 0)}%`, Number(r.purchasePrice ?? 0).toFixed(2), Number(r.sellingPrice ?? 0).toFixed(2), Number(r.openingStock ?? 0), Number(r.minimumStock ?? 0)]),
        moduleName: 'ITEM',
      });
    }
  };

  const marginPct = editItem && Number(editItem.purchasePrice ?? 0) > 0
    ? ((Number(editItem.sellingPrice ?? 0) - Number(editItem.purchasePrice ?? 0)) / Number(editItem.purchasePrice ?? 1)) * 100
    : null;

  return (
    <>
      <MasterCrudTemplate
        title="Items Master"
        subtitle="Manage product codes, tax, pricing and reorder settings"
        icon="item"
        actions={canCreate ? <ErpButton roleVariant="create" size="sm" icon="create" onClick={() => void openCreateItem()}>New Item</ErpButton> : undefined}
        toolbar={
          <div className="space-y-3">
            <KpiCardRow items={kpis} />
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex-1 min-w-64">
                <ErpInput placeholder="Search item code, name, category or brand..." value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
              </div>
              {canEdit ? <ErpButton roleVariant="secondary" size="sm" icon="edit" disabled={!selectedRow} onClick={() => { if (selectedRow) void openEditLatest(selectedRow); }}>Edit</ErpButton> : null}
              {canDelete ? <ErpButton roleVariant="delete" size="sm" icon="delete" disabled={!selectedRow} onClick={() => { if (selectedRow) setConfirmDelete(selectedRow); }}>Delete Item</ErpButton> : null}
              <ErpButton roleVariant="secondary" size="sm" icon="filter" onClick={() => { setSearch(''); setPage(1); }}>Reset</ErpButton>
              <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void query.refetch()}>Refresh</ErpButton>
              {canImport ? <ErpButton roleVariant="secondary" size="sm" icon="import" onClick={() => openDeepLink({ moduleKey: 'IMPORT', reference: 'items', source: 'Item Master' })}>Import Excel</ErpButton> : null}
              {canExport ? <ExportMenu onExportExcel={() => exportItems('XLSX')} onExportCsv={() => exportItems('CSV')} onExportPdf={() => exportItems('PDF')} /> : null}
            </div>
            {canDelete && selectedCodes.length > 0 ? (
              <div className="flex items-center gap-2 text-xs">
                <StatusBadge status={`${selectedCodes.length} selected`} tone="warning" />
                <ErpButton roleVariant="delete" size="sm" icon="delete" disabled={validateBulkDeleteMut.isPending} onClick={() => validateBulkDeleteMut.mutate()}>
                  {validateBulkDeleteMut.isPending ? 'Validating...' : `Delete Selected (${selectedCodes.length})`}
                </ErpButton>
                <ErpButton roleVariant="ghost" size="sm" onClick={() => setSelectedCodes([])}>Clear Selection</ErpButton>
              </div>
            ) : null}
          </div>
        }
        content={
          <ErpDataTable
            data={paged.map((r, i) => ({ ...r, id: r.id ?? i }))}
            columns={columns}
            isLoading={query.isLoading}
            page={safePage}
            pageSize={pageSize}
            pageSizeOptions={[25, 50, 100, 200]}
            totalRows={filtered.length}
            onPageChange={setPage}
            onPageSizeChange={(sz) => { setPageSize(sz); setPage(1); }}
            unitLabel="items"
            highlightedRowId={selectedRow?.id ?? null}
            onRowClick={(r) => setSelectedRow(r)}
            hideCsvButton
            onExportCsv={() => exportItems('CSV')}
            emptyMessage={query.isLoading ? 'Loading items...' : 'No items found.'}
          />
        }
      />

      <ModalFrame open={Boolean(editItem)} size="lg" title={editItem?.id ? `Edit Item — ${editItem.itemCode}` : 'New Item'} icon="item" onClose={() => setEditItem(null)}>
        {editItem ? (
          <form className="space-y-3 text-xs" onSubmit={(e: FormEvent) => { e.preventDefault(); saveMut.mutate(editItem); }}>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <FormField label="Item Code" icon="tag" required htmlFor="im-code"><ErpInput id="im-code" value={editItem.itemCode} readOnly /></FormField>
              <div className="sm:col-span-2"><FormField label="Item Name / Description" icon="item" required htmlFor="im-desc"><ErpInput id="im-desc" value={editItem.description} onChange={(e) => setEditItem((p) => (p ? { ...p, description: e.target.value } : p))} /></FormField></div>
              <FormField label="Category" icon="layers" htmlFor="im-cat">
                <ErpSelect id="im-cat" value={editItem.category ?? ''} onChange={(e) => setEditItem((p) => (p ? { ...p, category: e.target.value } : p))}>
                  <option value="">Select Category...</option>
                  {(categoriesQ.data ?? []).map((c) => <option key={c} value={c}>{c}</option>)}
                </ErpSelect>
              </FormField>
              <FormField label="Brand" icon="tag" htmlFor="im-brand">
                <ErpSelect id="im-brand" value={editItem.brand ?? ''} onChange={(e) => setEditItem((p) => (p ? { ...p, brand: e.target.value } : p))}>
                  <option value="">Select Brand...</option>
                  {(brandsQ.data ?? []).map((b) => <option key={b} value={b}>{b}</option>)}
                </ErpSelect>
              </FormField>
              <FormField label="Material" htmlFor="im-mat"><ErpInput id="im-mat" value={editItem.material ?? ''} onChange={(e) => setEditItem((p) => (p ? { ...p, material: e.target.value } : p))} /></FormField>
              <FormField label="Size" htmlFor="im-size"><ErpInput id="im-size" value={editItem.size ?? ''} onChange={(e) => setEditItem((p) => (p ? { ...p, size: e.target.value } : p))} /></FormField>
              <FormField label="Unit" icon="layers" htmlFor="im-unit">
                <ErpSelect id="im-unit" value={editItem.unit ?? 'NOS'} onChange={(e) => setEditItem((p) => (p ? { ...p, unit: e.target.value } : p))}>
                  {(unitsQ.data?.length ? unitsQ.data : ['NOS', 'PCS', 'KG', 'MTR', 'BOX', 'SET']).map((u) => <option key={u} value={u}>{u}</option>)}
                </ErpSelect>
              </FormField>
              <FormField label="HSN / SAC" icon="folder" htmlFor="im-hsn"><ErpInput id="im-hsn" value={editItem.hsn ?? ''} onChange={(e) => setEditItem((p) => (p ? { ...p, hsn: e.target.value } : p))} /></FormField>
              <FormField label="GST %" icon="tax" htmlFor="im-gst"><ErpInput id="im-gst" type="number" step="0.01" value={String(editItem.gst ?? 0)} onChange={(e) => setEditItem((p) => (p ? { ...p, gst: Number(e.target.value) } : p))} /></FormField>
              <FormField label="Discount %" htmlFor="im-disc"><ErpInput id="im-disc" type="number" step="0.01" value={String(editItem.discountPercent ?? 0)} onChange={(e) => setEditItem((p) => (p ? { ...p, discountPercent: Number(e.target.value) } : p))} /></FormField>
              <FormField label="Purchase Price" icon="purchase" htmlFor="im-pp"><ErpInput id="im-pp" type="number" step="0.01" value={String(editItem.purchasePrice ?? 0)} onChange={(e) => setEditItem((p) => (p ? { ...p, purchasePrice: Number(e.target.value) } : p))} /></FormField>
              <FormField label="Selling Price" icon="amount" htmlFor="im-sp"><ErpInput id="im-sp" type="number" step="0.01" value={String(editItem.sellingPrice ?? 0)} onChange={(e) => setEditItem((p) => (p ? { ...p, sellingPrice: Number(e.target.value) } : p))} /></FormField>
              <FormField label={editItem.id ? 'In Stock (Locked — use Stock Adjustment)' : 'Opening Stock'} htmlFor="im-os"><ErpInput id="im-os" type="number" step="0.01" readOnly={Boolean(editItem.id)} disabled={Boolean(editItem.id)} value={String(editItem.openingStock ?? 0)} onChange={(e) => setEditItem((p) => (p ? { ...p, openingStock: Number(e.target.value) } : p))} /></FormField>
              <FormField label="Min Stock" htmlFor="im-ms"><ErpInput id="im-ms" type="number" step="0.01" value={String(editItem.minimumStock ?? 0)} onChange={(e) => setEditItem((p) => (p ? { ...p, minimumStock: Number(e.target.value) } : p))} /></FormField>
              <FormField label="Location / Rack" icon="warehouse" htmlFor="im-loc"><ErpInput id="im-loc" value={editItem.location ?? ''} onChange={(e) => setEditItem((p) => (p ? { ...p, location: e.target.value } : p))} /></FormField>
            </div>
            {marginPct !== null ? (
              <div className="flex items-center gap-2">
                <StatusBadge
                  status={`Live Margin: ${marginPct.toFixed(1)}% (${formatInr(Number(editItem.sellingPrice ?? 0) - Number(editItem.purchasePrice ?? 0))})`}
                  tone={marginPct < 0 ? 'danger' : marginPct < 10 ? 'warning' : 'success'}
                />
              </div>
            ) : null}
            <FormField label="Remarks" icon="edit" htmlFor="im-rem"><ErpTextarea id="im-rem" rows={2} value={editItem.remarks ?? ''} onChange={(e) => setEditItem((p) => (p ? { ...p, remarks: e.target.value } : p))} /></FormField>
            <div className="flex justify-end gap-2">
              <ErpButton roleVariant="ghost" onClick={() => setEditItem(null)}>Cancel</ErpButton>
              <ErpButton type="submit" roleVariant="save" icon="save" disabled={saveMut.isPending}>{editItem.id ? 'Update Item' : 'Save Item'}</ErpButton>
            </div>
          </form>
        ) : null}
      </ModalFrame>

      <ModalFrame open={Boolean(viewItem)} size="lg" title={`Item Details — ${viewItem?.itemCode ?? ''}`} icon="view" onClose={() => setViewItem(null)}>
        {viewItem ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="erp-card p-3"><div className="erp-fg-neutral">Item Name</div><div className="font-bold mt-1">{viewItem.description}</div></div>
            <div className="erp-card p-3"><div className="erp-fg-neutral">Category / Brand</div><div className="font-bold mt-1">{viewItem.category || '—'} / {viewItem.brand || '—'}</div></div>
            <div className="erp-card p-3"><div className="erp-fg-neutral">HSN / GST</div><div className="font-bold erp-mono mt-1">{viewItem.hsn || '—'} • {viewItem.gst ?? 0}%</div></div>
            <div className="erp-card p-3"><div className="erp-fg-neutral">Stock / Min</div><div className="font-bold erp-mono mt-1">{viewItem.openingStock ?? 0} / {viewItem.minimumStock ?? 0} {viewItem.unit}</div></div>
            <div className="erp-card p-3"><div className="erp-fg-neutral">Purchase Price</div><div className="font-bold erp-mono erp-fg-orange mt-1">{formatInr(viewItem.purchasePrice ?? 0)}</div></div>
            <div className="erp-card p-3"><div className="erp-fg-neutral">Selling Price</div><div className="font-bold erp-mono erp-fg-success mt-1">{formatInr(viewItem.sellingPrice ?? 0)}</div></div>
            <div className="erp-card p-3"><div className="erp-fg-neutral">Material / Size</div><div className="font-bold mt-1">{viewItem.material || '—'} / {viewItem.size || '—'}</div></div>
            <div className="erp-card p-3"><div className="erp-fg-neutral">Location</div><div className="font-bold mt-1">{viewItem.location || '—'}</div></div>
            <div className="col-span-2 sm:col-span-4 flex justify-end gap-2 pt-2">
              <ErpButton size="sm" roleVariant="secondary" icon="audit" onClick={() => { const it = viewItem; setViewItem(null); setHistoryItem(it); }}>Stock History</ErpButton>
              <ErpButton size="sm" roleVariant="secondary" icon="audit" onClick={() => { const it = viewItem; setViewItem(null); setAuditItem(it); }}>Audit Trail</ErpButton>
              {canEdit ? <ErpButton size="sm" roleVariant="edit" icon="edit" onClick={() => { const it = viewItem; setViewItem(null); void openEditLatest(it); }}>Edit Item</ErpButton> : null}
            </div>
          </div>
        ) : null}
      </ModalFrame>

      <ModalFrame open={Boolean(historyItem)} size="workspace" title={`Transaction History — ${historyItem?.itemCode ?? ''} (${historyItem?.description ?? ''})`} icon="audit" onClose={() => setHistoryItem(null)}>
        <ErpDataTable
          data={(historyQ.data ?? []).map((h, i) => ({ ...h, id: i }))}
          columns={[
            { accessorKey: 'date', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.date) },
            { accessorKey: 'type', header: 'Type', cell: ({ row }) => <StatusBadge status={row.original.type || 'TXN'} tone="info" />, meta: { align: 'center' } },
            { accessorKey: 'reference', header: 'Reference', cell: ({ row }) => <span className="erp-mono erp-fg-primary">{row.original.reference || '—'}</span> },
            { accessorKey: 'partyName', header: 'Party', cell: ({ row }) => row.original.partyName || '—' },
            { accessorKey: 'warehouseName', header: 'Godown', cell: ({ row }) => row.original.warehouseName || '—' },
            { accessorKey: 'quantity', header: 'Qty', cell: ({ row }) => <span className="erp-mono font-bold">{row.original.quantity ?? 0}</span>, meta: { align: 'right' } },
            { accessorKey: 'lineTotal', header: 'Amount', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.lineTotal ?? 0)}</span>, meta: { align: 'right' } },
            { accessorKey: 'reason', header: 'Reason', cell: ({ row }) => row.original.reason || '—' },
          ]}
          emptyMessage={historyQ.isLoading ? 'Loading history...' : 'No stock movement history found.'}
        />
      </ModalFrame>

      <ModalFrame open={Boolean(confirmDelete)} title="Delete Item" icon="warning" onClose={() => setConfirmDelete(null)}>
        <div className="space-y-3 text-xs">
          <p className="m-0">Permanently delete item <strong>{confirmDelete?.itemCode} — {confirmDelete?.description}</strong>? Referenced items are blocked by the server.</p>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setConfirmDelete(null)}>Cancel</ErpButton>
            <ErpButton roleVariant="delete" disabled={delMut.isPending} onClick={() => { if (confirmDelete) delMut.mutate(confirmDelete); }}>Confirm Delete</ErpButton>
          </div>
        </div>
      </ModalFrame>

      <ModalFrame open={Boolean(bulkBlocked)} title="Bulk Delete Blocked — Referenced Items" icon="warning" onClose={() => setBulkBlocked(null)}>
        <div className="space-y-3 text-xs">
          <p className="m-0">The following items cannot be deleted because they are referenced in active records:</p>
          <div className="space-y-1.5 max-h-60 overflow-y-auto">
            {(bulkBlocked ?? []).map((b) => (
              <div key={b.itemCode} className="erp-card p-2">
                <strong className="erp-mono erp-fg-danger">{b.itemCode}</strong> — {(b.usages ?? []).join(', ') || 'In use'}
              </div>
            ))}
          </div>
          <div className="flex justify-end"><ErpButton roleVariant="primary" onClick={() => setBulkBlocked(null)}>Close</ErpButton></div>
        </div>
      </ModalFrame>

      <ModalFrame open={bulkConfirmOpen} title={`Confirm Bulk Delete (${selectedCodes.length} Items)`} icon="warning" onClose={() => setBulkConfirmOpen(false)}>
        <div className="space-y-3 text-xs">
          <p className="m-0">Validation passed. Type <strong>DELETE</strong> to permanently remove <strong>{selectedCodes.length}</strong> selected item(s):</p>
          <ErpInput value={bulkConfirmText} onChange={(e) => setBulkConfirmText(e.target.value)} placeholder="Type DELETE" />
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setBulkConfirmOpen(false)}>Cancel</ErpButton>
            <ErpButton roleVariant="delete" disabled={bulkConfirmText !== 'DELETE' || bulkDeleteMut.isPending} onClick={() => bulkDeleteMut.mutate()}>Delete Selected</ErpButton>
          </div>
        </div>
      </ModalFrame>

      <RecordAuditDrawer
        open={Boolean(auditItem)}
        entityType="ITEM"
        entityId={auditItem?.id}
        referenceLabel={auditItem?.itemCode}
        onClose={() => setAuditItem(null)}
      />
    </>
  );
}
