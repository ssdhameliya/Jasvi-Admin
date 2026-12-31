import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ActionMenu } from '../../../components/erp/ActionMenu';
import {
  ErpButton,
  ErpDatePicker,
  ErpInput,
  ErpSelect,
  ErpToggleSwitch,
  FormField,
  StatusBadge,
} from '../../../components/erp/ErpControls';
import { ErpDataTable } from '../../../components/erp/ErpDataTable';
import { KpiCardRow, type KpiCardItem } from '../../../components/erp/KpiCardRow';
import { ModalFrame } from '../../../components/erp/dialogs/ErpModals';
import { useToast } from '../../../components/erp/ToastProvider';
import { apiRequest } from '../../../core/api/httpClient';
import type {
  BatchRowDto,
  BomRecipeDto,
  GodownOverviewDto,
  GodownStockRowDto,
  GodownWarehouseDto,
  ItemChoiceDto,
  ManufacturingJournalDto,
  MasterItemDto,
  SyncGodownStockResult,
  WarehouseSummaryDto,
} from '../../../core/api/inventoryTypes';
import { formatBusinessDate, formatInr, todayBusinessIso } from '../../../core/clock/businessClock';
import { triggerXlsxDownload } from '../../../core/export/exportCsv';
import { recordDownloadTransfer } from '../../../core/export/exportRegister';

type StudioTab = 'GODOWNS' | 'BATCHES' | 'BOM_MFG';

interface BomCompDraft {
  componentItemId: string;
  qtyPerBatch: string;
  scrapPct: string;
}

export function GodownBatchBomStudioModal({
  open,
  items,
  warehouses,
  onClose,
  onInspectWarehouse,
  onMutated,
}: {
  open: boolean;
  items: readonly MasterItemDto[];
  warehouses: readonly GodownWarehouseDto[];
  onClose: () => void;
  onInspectWarehouse: (w: WarehouseSummaryDto) => void;
  onMutated: () => void;
}) {
  const { pushToast } = useToast();
  const qc = useQueryClient();

  const [tab, setTab] = useState<StudioTab>('GODOWNS');
  const [whFilter, setWhFilter] = useState('');
  const [includeEmpty, setIncludeEmpty] = useState(true);
  const [stockSearch, setStockSearch] = useState('');
  const [whForm, setWhForm] = useState({ warehouseCode: '', warehouseName: '', location: '', isDefault: false });

  const [transferForm, setTransferForm] = useState({ itemId: '', fromWarehouseId: '', toWarehouseId: '', batchId: '', quantity: '1', transferDate: todayBusinessIso(), notes: '' });
  const [mapModalOpen, setMapModalOpen] = useState(false);
  const [mapForm, setMapForm] = useState({ itemId: '', warehouseId: '', quantity: '0', rackBin: '' });
  const [rackEdit, setRackEdit] = useState<{ itemId: number; warehouseId: number; itemCode: string; rackBin: string } | null>(null);

  const [expiryFilter, setExpiryFilter] = useState('ALL');
  const [batchForm, setBatchForm] = useState({
    itemId: '',
    warehouseId: '',
    batchNumber: '',
    mfgDate: todayBusinessIso(),
    expiryDate: '',
    quantity: '1',
    unitCost: '0',
    allocateExistingStock: false,
  });
  const [inspectBatch, setInspectBatch] = useState<BatchRowDto | null>(null);

  const [createBomOpen, setCreateBomOpen] = useState(false);
  const [bomForm, setBomForm] = useState({ bomCode: '', recipeName: '', finishedItemId: '', outputQty: '1', overheadCostPerBatch: '0', notes: '' });
  const [bomComps, setBomComps] = useState<BomCompDraft[]>([{ componentItemId: '', qtyPerBatch: '1', scrapPct: '0' }]);
  const [mfgForm, setMfgForm] = useState({ bomId: '', producedQty: '1', sourceWarehouseId: '', targetWarehouseId: '', mfgDate: todayBusinessIso(), batchNumber: '', expiryDate: '', overheadCost: '0', notes: '' });
  const [inspectMfg, setInspectMfg] = useState<ManufacturingJournalDto | null>(null);

  const overviewQ = useQuery({
    queryKey: ['inventory', 'godown-overview'],
    enabled: open,
    queryFn: async ({ signal }) => (await apiRequest<GodownOverviewDto>('/api/inventory/godown-overview', { signal })).data,
  });
  const itemsBasicQ = useQuery({
    queryKey: ['inventory', 'items-basic'],
    enabled: open,
    queryFn: async ({ signal }) => (await apiRequest<ItemChoiceDto[]>('/api/inventory/items-basic', { signal })).data ?? [],
  });
  const whSummaryQ = useQuery({
    queryKey: ['inventory', 'godowns', 'summary'],
    enabled: open && tab === 'GODOWNS',
    queryFn: async ({ signal }) => (await apiRequest<WarehouseSummaryDto[]>('/api/inventory/godowns/summary', { signal })).data ?? [],
  });
  const stockQ = useQuery({
    queryKey: ['inventory', 'godown-stock', whFilter, includeEmpty],
    enabled: open && tab === 'GODOWNS',
    queryFn: async ({ signal }) => {
      const qs = new URLSearchParams();
      if (whFilter) qs.set('warehouseId', whFilter);
      if (includeEmpty) qs.set('includeEmpty', 'true');
      return (await apiRequest<GodownStockRowDto[]>(`/api/inventory/godown-stock${qs.toString() ? `?${qs.toString()}` : ''}`, { signal })).data ?? [];
    },
  });
  const batchesQ = useQuery({
    queryKey: ['inventory', 'batches', expiryFilter],
    enabled: open && tab === 'BATCHES',
    queryFn: async ({ signal }) => {
      const qs = expiryFilter && expiryFilter !== 'ALL' ? `?status=${encodeURIComponent(expiryFilter)}` : '';
      return (await apiRequest<BatchRowDto[]>(`/api/inventory/batches${qs}`, { signal })).data ?? [];
    },
  });
  const bomsQ = useQuery({
    queryKey: ['inventory', 'boms'],
    enabled: open && tab === 'BOM_MFG',
    queryFn: async ({ signal }) => (await apiRequest<BomRecipeDto[]>('/api/inventory/boms', { signal })).data ?? [],
  });
  const mfgQ = useQuery({
    queryKey: ['inventory', 'mfg'],
    enabled: open && tab === 'BOM_MFG',
    queryFn: async ({ signal }) => (await apiRequest<ManufacturingJournalDto[]>('/api/inventory/manufacturing-journals', { signal })).data ?? [],
  });

  const refreshStudio = () => {
    void qc.invalidateQueries({ queryKey: ['inventory'] });
    onMutated();
  };

  const saveWhMut = useMutation({
    mutationFn: async () => {
      if (!whForm.warehouseCode.trim() || !whForm.warehouseName.trim()) throw new Error('Code and Name are required.');
      return apiRequest('/api/inventory/warehouses', { method: 'POST', body: { ...whForm, active: true } });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Godown Saved' });
      setWhForm({ warehouseCode: '', warehouseName: '', location: '', isDefault: false });
      refreshStudio();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const syncMut = useMutation({
    mutationFn: async () =>
      apiRequest<SyncGodownStockResult>('/api/inventory/godown-stock/sync-unassigned', {
        method: 'POST',
        body: whFilter ? { warehouseId: Number(whFilter) } : {},
      }),
    onSuccess: (res) => {
      pushToast({ tone: 'success', title: 'Godown Stock Reconciled', body: res.data?.message || 'Synced unassigned stock.' });
      refreshStudio();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Sync Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const mapItemMut = useMutation({
    mutationFn: async () => {
      if (!mapForm.itemId || !mapForm.warehouseId) throw new Error('Select item and godown.');
      return apiRequest('/api/inventory/godown-stock/sync-unassigned', {
        method: 'POST',
        body: {
          warehouseId: Number(mapForm.warehouseId),
          itemId: Number(mapForm.itemId),
          quantity: Number(mapForm.quantity) > 0 ? Number(mapForm.quantity) : undefined,
          rackBin: mapForm.rackBin.trim() || undefined,
        },
      });
    },
    onSuccess: (res) => {
      pushToast({ tone: 'success', title: 'Item Mapped to Godown', body: (res.data as SyncGodownStockResult | undefined)?.message });
      setMapModalOpen(false);
      setMapForm({ itemId: '', warehouseId: '', quantity: '0', rackBin: '' });
      refreshStudio();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Map Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const transferMut = useMutation({
    mutationFn: async () => {
      if (!transferForm.itemId || !transferForm.fromWarehouseId || !transferForm.toWarehouseId) throw new Error('Select item and both godowns.');
      if (transferForm.fromWarehouseId === transferForm.toWarehouseId) throw new Error('Source and Destination godowns must differ.');
      const qty = Number(transferForm.quantity);
      if (!Number.isFinite(qty) || qty <= 0) throw new Error('Transfer quantity must be > 0.');
      return apiRequest('/api/inventory/transfers', {
        method: 'POST',
        body: {
          itemId: Number(transferForm.itemId),
          fromWarehouseId: Number(transferForm.fromWarehouseId),
          toWarehouseId: Number(transferForm.toWarehouseId),
          batchId: transferForm.batchId ? Number(transferForm.batchId) : null,
          quantity: qty,
          transferDate: transferForm.transferDate || todayBusinessIso(),
          notes: transferForm.notes.trim(),
        },
      });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Stock Transferred' });
      setTransferForm((p) => ({ ...p, quantity: '1', notes: '', batchId: '' }));
      refreshStudio();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Transfer Failed', body: err instanceof Error ? err.message : 'Error' }),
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
      refreshStudio();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Update Failed', body: err instanceof Error ? err.message : 'Error' }),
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
          manufacturingDate: batchForm.mfgDate || '',
          expiryDate: batchForm.expiryDate || '',
          quantity: Number(batchForm.quantity) || 1,
          unitCost: Number(batchForm.unitCost) || 0,
          allocateExistingStock: batchForm.allocateExistingStock,
        },
      });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Batch Registered' });
      setBatchForm((p) => ({ ...p, batchNumber: '', allocateExistingStock: false }));
      refreshStudio();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Batch Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const quarantineMut = useMutation({
    mutationFn: async (id: number) => apiRequest(`/api/inventory/batches/${id}/toggle-quarantine`, { method: 'POST' }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Quarantine Status Updated' });
      void qc.invalidateQueries({ queryKey: ['inventory', 'batches'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Toggle Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const saveBomMut = useMutation({
    mutationFn: async () => {
      if (!bomForm.bomCode.trim() || !bomForm.recipeName.trim() || !bomForm.finishedItemId) throw new Error('BoM Code, Recipe Name, and Finished Good are required.');
      const validComps = bomComps.filter((c) => c.componentItemId && Number(c.qtyPerBatch) > 0);
      if (validComps.length === 0) throw new Error('Add at least one raw material component.');
      return apiRequest('/api/inventory/boms', {
        method: 'POST',
        body: {
          bomCode: bomForm.bomCode.trim(),
          recipeName: bomForm.recipeName.trim(),
          finishedItemId: Number(bomForm.finishedItemId),
          outputQty: Number(bomForm.outputQty) || 1,
          overheadCostPerBatch: Number(bomForm.overheadCostPerBatch) || 0,
          notes: bomForm.notes.trim(),
          components: validComps.map((c) => ({
            componentItemId: Number(c.componentItemId),
            qtyPerBatch: Number(c.qtyPerBatch),
            scrapPct: Number(c.scrapPct) || 0,
          })),
        },
      });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'BoM Recipe Saved' });
      setCreateBomOpen(false);
      setBomForm({ bomCode: '', recipeName: '', finishedItemId: '', outputQty: '1', overheadCostPerBatch: '0', notes: '' });
      setBomComps([{ componentItemId: '', qtyPerBatch: '1', scrapPct: '0' }]);
      void qc.invalidateQueries({ queryKey: ['inventory', 'boms'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save BoM Failed', body: err instanceof Error ? err.message : 'Error' }),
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
          mfgDate: mfgForm.mfgDate || todayBusinessIso(),
          batchNumber: mfgForm.batchNumber.trim(),
          expiryDate: mfgForm.expiryDate || undefined,
          overheadCost: Number(mfgForm.overheadCost) || 0,
          notes: mfgForm.notes.trim(),
        },
      });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Manufacturing Journal Executed' });
      refreshStudio();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Execution Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const itemChoices = useMemo<ItemChoiceDto[]>(() => {
    if ((itemsBasicQ.data ?? []).length > 0) return itemsBasicQ.data ?? [];
    return items.filter((i) => i.id != null).map((i) => ({ itemId: i.id as number, itemCode: i.itemCode, description: i.description, unit: i.unit, totalStock: i.openingStock, purchasePrice: i.purchasePrice, unmappedStock: 0 }));
  }, [itemsBasicQ.data, items]);

  const ov = overviewQ.data;
  const hasDrift = Number(ov?.unmappedQty ?? 0) > 0.0001 || Number(ov?.overMappedQty ?? 0) > 0.0001;
  const filteredStock = useMemo(() => {
    const q = stockSearch.trim().toLowerCase();
    return (stockQ.data ?? []).filter((s) => !q || `${s.itemCode} ${s.itemName} ${s.warehouseName} ${s.warehouseCode ?? ''} ${s.rackBin ?? ''}`.toLowerCase().includes(q));
  }, [stockQ.data, stockSearch]);

  const totalGodownUnits = (stockQ.data ?? []).reduce((s, r) => s + Number(r.quantity ?? 0), 0);
  const totalGodownVal = (stockQ.data ?? []).reduce((s, r) => s + Number(r.stockValue ?? 0), 0);
  const godownKpis: KpiCardItem[] = [
    { id: 'ag', label: 'Active Godowns', value: String(warehouses.length), pill: 'Live', pillTone: 'primary', icon: 'warehouse', tone: 'primary' },
    { id: 'gu', label: 'Godown Units', value: totalGodownUnits.toFixed(2), pill: 'Qty', pillTone: 'success', icon: 'item', tone: 'success' },
    { id: 'gv', label: 'Godown Valuation', value: formatInr(totalGodownVal), pill: 'Value', pillTone: 'purple', icon: 'amount', tone: 'purple' },
    { id: 'lr', label: 'Live Reconciliation', value: Number(ov?.overMappedQty ?? 0) > 0.0001 ? 'DRIFT' : Number(ov?.unmappedQty ?? 0) > 0.0001 ? 'UNMAPPED' : 'TALLIED', pill: hasDrift ? 'Action' : 'OK', pillTone: hasDrift ? 'warning' : 'success', icon: hasDrift ? 'warning' : 'approve', tone: hasDrift ? 'orange' : 'success' },
  ];

  const allBatches = batchesQ.data ?? [];
  const batchKpis: KpiCardItem[] = [
    { id: 'tb', label: 'Tracked Batches', value: String(allBatches.length), pill: 'All', pillTone: 'primary', icon: 'layers', tone: 'primary' },
    { id: 'e30', label: 'Expiring ≤ 30 Days', value: String(allBatches.filter((b) => Number(b.daysToExpiry ?? 999) <= 30 && Number(b.daysToExpiry ?? 999) >= 0).length), pill: 'FEFO', pillTone: 'orange', icon: 'warning', tone: 'orange' },
    { id: 'exp', label: 'Expired Lots', value: String(allBatches.filter((b) => (b.expiryStatus ?? '').toUpperCase().includes('EXPIRED')).length), pill: 'Stop', pillTone: 'danger', icon: 'reject', tone: 'danger' },
    { id: 'qtn', label: 'Quarantined Lots', value: String(allBatches.filter((b) => b.quarantine).length), pill: 'Hold', pillTone: 'purple', icon: 'lock', tone: 'purple' },
  ];

  const allBoms = bomsQ.data ?? [];
  const allMfg = mfgQ.data ?? [];
  const mfgKpis: KpiCardItem[] = [
    { id: 'bm', label: 'Active BoM Recipes', value: String(allBoms.length), pill: 'BoM', pillTone: 'primary', icon: 'layers', tone: 'primary' },
    { id: 'jp', label: 'Journals Posted', value: String(allMfg.length), pill: 'Posted', pillTone: 'indigo', icon: 'audit', tone: 'indigo' },
    { id: 'fu', label: 'Finished Units Produced', value: allMfg.reduce((s, m) => s + Number(m.producedQty ?? 0), 0).toFixed(2), pill: 'Output', pillTone: 'success', icon: 'approve', tone: 'success' },
    { id: 'pc', label: 'Total Production Cost', value: formatInr(allMfg.reduce((s, m) => s + Number(m.rawMaterialCost ?? 0) + Number(m.overheadCost ?? 0), 0)), pill: 'Cost', pillTone: 'purple', icon: 'amount', tone: 'purple' },
  ];

  const exportGodownStock = () => {
    const fileName = 'Godown_Stock.xlsx';
    triggerXlsxDownload(
      fileName,
      'Godown Stock',
      ['Godown Code', 'Godown Name', 'Item Code', 'Item Name', 'Unit', 'Rack / Bin', 'On Hand', 'Unit Cost', 'Stock Value'],
      filteredStock.map((r) => [r.warehouseCode, r.warehouseName, r.itemCode, r.itemName, r.unit, r.rackBin, r.quantity, r.unitCost, r.stockValue])
    );
    recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'EXCEL', moduleName: 'INVENTORY', fileName, status: 'COMPLETED' });
  };

  return (
    <>
      <ModalFrame
        open={open}
        size="workspace"
        title="Godown • Batch • BoM Studio"
        subtitle="Multi-godown transfers, FEFO batches, Rack/Bin & manufacturing journals"
        icon="warehouse"
        onClose={onClose}
      >
        <div className="space-y-3 text-xs">
          <div className="flex flex-wrap gap-2 border-b pb-2">
            <ErpButton size="sm" roleVariant={tab === 'GODOWNS' ? 'primary' : 'ghost'} onClick={() => setTab('GODOWNS')}>Multi-Godown &amp; Transfers</ErpButton>
            <ErpButton size="sm" roleVariant={tab === 'BATCHES' ? 'primary' : 'ghost'} onClick={() => setTab('BATCHES')}>Batch &amp; Expiry (FEFO)</ErpButton>
            <ErpButton size="sm" roleVariant={tab === 'BOM_MFG' ? 'primary' : 'ghost'} onClick={() => setTab('BOM_MFG')}>BoM &amp; Manufacturing Journal</ErpButton>
          </div>

          {tab === 'GODOWNS' ? (
            <div className="space-y-3">
              <KpiCardRow items={godownKpis} />
              <div className="erp-card p-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  Mapped: <strong>{ov?.mappedItemCount ?? 0}</strong> ({Number(ov?.mappedQty ?? 0).toFixed(2)}) •
                  Unmapped: <strong className={Number(ov?.unmappedQty ?? 0) > 0.0001 ? 'erp-fg-warning' : ''}>{ov?.unmappedItemCount ?? 0} ({Number(ov?.unmappedQty ?? 0).toFixed(2)})</strong> •
                  Over-mapped: <strong className={Number(ov?.overMappedQty ?? 0) > 0.0001 ? 'erp-fg-danger' : ''}>{ov?.overMappedItemCount ?? 0} ({Number(ov?.overMappedQty ?? 0).toFixed(2)})</strong>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <ErpButton size="sm" roleVariant="secondary" icon="create" onClick={() => setMapModalOpen(true)}>Map Item to Godown</ErpButton>
                  <ErpButton size="sm" roleVariant={hasDrift ? 'warning' : 'save'} icon="refresh" disabled={!hasDrift || syncMut.isPending} onClick={() => syncMut.mutate()}>
                    {Number(ov?.overMappedQty ?? 0) > 0.0001 ? 'Reconcile Stock ↔ Godown' : 'Sync Unassigned'}
                  </ErpButton>
                </div>
              </div>

              <form className="erp-card p-3 grid grid-cols-1 sm:grid-cols-4 gap-2 items-end" onSubmit={(e: FormEvent) => { e.preventDefault(); saveWhMut.mutate(); }}>
                <FormField label="Godown Code" required htmlFor="wh-c"><ErpInput id="wh-c" value={whForm.warehouseCode} onChange={(e) => setWhForm((p) => ({ ...p, warehouseCode: e.target.value }))} /></FormField>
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
                  { id: 'act', header: 'Actions', cell: ({ row }) => <ErpButton size="sm" roleVariant="view" onClick={() => onInspectWarehouse(row.original)}>Transactions</ErpButton>, meta: { align: 'center' } },
                ]}
                emptyMessage="No godowns found."
              />

              <form className="erp-card p-3 grid grid-cols-1 sm:grid-cols-7 gap-2 items-end" onSubmit={(e: FormEvent) => { e.preventDefault(); transferMut.mutate(); }}>
                <FormField label="Item" required htmlFor="tr-i"><ErpSelect id="tr-i" value={transferForm.itemId} onChange={(e) => setTransferForm((p) => ({ ...p, itemId: e.target.value }))}><option value="">Item...</option>{itemChoices.map((i) => <option key={i.itemId} value={String(i.itemId)}>{i.itemCode}</option>)}</ErpSelect></FormField>
                <FormField label="From" required htmlFor="tr-f"><ErpSelect id="tr-f" value={transferForm.fromWarehouseId} onChange={(e) => setTransferForm((p) => ({ ...p, fromWarehouseId: e.target.value }))}><option value="">From...</option>{warehouses.map((w) => <option key={w.id} value={String(w.id)}>{w.warehouseName}</option>)}</ErpSelect></FormField>
                <FormField label="To" required htmlFor="tr-t"><ErpSelect id="tr-t" value={transferForm.toWarehouseId} onChange={(e) => setTransferForm((p) => ({ ...p, toWarehouseId: e.target.value }))}><option value="">To...</option>{warehouses.map((w) => <option key={w.id} value={String(w.id)}>{w.warehouseName}</option>)}</ErpSelect></FormField>
                <FormField label="Qty" required htmlFor="tr-q"><ErpInput id="tr-q" type="number" step="0.01" value={transferForm.quantity} onChange={(e) => setTransferForm((p) => ({ ...p, quantity: e.target.value }))} /></FormField>
                <FormField label="Transfer Date" htmlFor="tr-d"><ErpDatePicker id="tr-d" value={transferForm.transferDate} onChange={(v) => setTransferForm((p) => ({ ...p, transferDate: v }))} /></FormField>
                <FormField label="Notes" htmlFor="tr-n"><ErpInput id="tr-n" value={transferForm.notes} onChange={(e) => setTransferForm((p) => ({ ...p, notes: e.target.value }))} /></FormField>
                <ErpButton type="submit" size="sm" roleVariant="save" icon="transfer">Transfer</ErpButton>
              </form>

              <div className="flex flex-wrap items-center gap-2">
                <ErpSelect value={whFilter} onChange={(e) => setWhFilter(e.target.value)}>
                  <option value="">All Godowns</option>
                  {warehouses.map((w) => <option key={w.id} value={String(w.id)}>{w.warehouseName}</option>)}
                </ErpSelect>
                <ErpToggleSwitch id="inc-empty" checked={includeEmpty} onChange={setIncludeEmpty} label="Include Empty Godowns" />
                <div className="flex-1 min-w-44"><ErpInput placeholder="Search stock, rack, godown..." value={stockSearch} onChange={(e) => setStockSearch(e.target.value)} /></div>
                <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={refreshStudio}>Refresh</ErpButton>
                <ErpButton size="sm" roleVariant="export" icon="export" onClick={exportGodownStock}>Export Excel</ErpButton>
              </div>

              <ErpDataTable
                data={filteredStock.map((s, i) => ({ ...s, id: `${s.itemId}-${s.warehouseId}-${i}` }))}
                columns={[
                  { accessorKey: 'warehouseCode', header: 'Godown Code', cell: ({ row }) => <span className="erp-mono">{row.original.warehouseCode || '—'}</span> },
                  { accessorKey: 'warehouseName', header: 'Godown Name' },
                  { accessorKey: 'itemCode', header: 'Item Code', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.itemCode}</span> },
                  { accessorKey: 'itemName', header: 'Item Name' },
                  { accessorKey: 'unit', header: 'Unit', cell: ({ row }) => row.original.unit || '—' },
                  { accessorKey: 'rackBin', header: 'Rack / Bin', cell: ({ row }) => row.original.rackBin || '—' },
                  { accessorKey: 'quantity', header: 'On Hand', cell: ({ row }) => <span className="erp-mono font-bold">{Number(row.original.quantity ?? 0).toFixed(2)}</span>, meta: { align: 'right' } },
                  { accessorKey: 'unitCost', header: 'Unit Cost', cell: ({ row }) => formatInr(Number(row.original.unitCost ?? 0)), meta: { align: 'right' } },
                  { accessorKey: 'stockValue', header: 'Stock Value', cell: ({ row }) => formatInr(Number(row.original.stockValue ?? 0)), meta: { align: 'right' } },
                  {
                    id: 'actions',
                    header: 'Actions',
                    cell: ({ row }) => {
                      const s = row.original;
                      return (
                        <ActionMenu items={[
                          { id: 'rk', label: 'Edit / Assign Rack & Bin', icon: 'edit', onSelect: () => setRackEdit({ itemId: s.itemId, warehouseId: s.warehouseId, itemCode: s.itemCode, rackBin: s.rackBin ?? '' }) },
                          { id: 'tr', label: 'Transfer Stock', icon: 'transfer', onSelect: () => setTransferForm((p) => ({ ...p, itemId: String(s.itemId), fromWarehouseId: String(s.warehouseId) })) },
                        ]} />
                      );
                    },
                    meta: { align: 'center' },
                  },
                ]}
                emptyMessage="No godown stock records."
              />
            </div>
          ) : null}

          {tab === 'BATCHES' ? (
            <div className="space-y-3">
              <KpiCardRow items={batchKpis} />
              <div className="flex flex-wrap items-center gap-2">
                <ErpSelect value={expiryFilter} onChange={(e) => setExpiryFilter(e.target.value)}>
                  <option value="ALL">All Lots</option>
                  <option value="EXPIRING_30D">Expiring ≤ 30 Days</option>
                  <option value="EXPIRING_90D">Expiring ≤ 90 Days</option>
                  <option value="EXPIRED">Expired</option>
                  <option value="QUARANTINED">Quarantined</option>
                  <option value="HEALTHY">Healthy</option>
                </ErpSelect>
                <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void batchesQ.refetch()}>Refresh</ErpButton>
              </div>
              <form className="erp-card p-3 space-y-2" onSubmit={(e: FormEvent) => { e.preventDefault(); createBatchMut.mutate(); }}>
                <div className="grid grid-cols-1 sm:grid-cols-4 lg:grid-cols-7 gap-2 items-end">
                  <FormField label="Item" required htmlFor="bt-i"><ErpSelect id="bt-i" value={batchForm.itemId} onChange={(e) => {
                    const id = e.target.value;
                    const match = itemChoices.find((i) => String(i.itemId) === id);
                    setBatchForm((p) => ({ ...p, itemId: id, unitCost: match ? String(match.purchasePrice ?? 0) : p.unitCost }));
                  }}><option value="">Item...</option>{itemChoices.map((i) => <option key={i.itemId} value={String(i.itemId)}>{i.itemCode}</option>)}</ErpSelect></FormField>
                  <FormField label="Godown" required htmlFor="bt-w"><ErpSelect id="bt-w" value={batchForm.warehouseId} onChange={(e) => setBatchForm((p) => ({ ...p, warehouseId: e.target.value }))}><option value="">Godown...</option>{warehouses.map((w) => <option key={w.id} value={String(w.id)}>{w.warehouseName}</option>)}</ErpSelect></FormField>
                  <FormField label="Batch #" required htmlFor="bt-n"><ErpInput id="bt-n" value={batchForm.batchNumber} onChange={(e) => setBatchForm((p) => ({ ...p, batchNumber: e.target.value }))} /></FormField>
                  <FormField label="Mfg Date" htmlFor="bt-m"><ErpDatePicker id="bt-m" value={batchForm.mfgDate} onChange={(v) => setBatchForm((p) => ({ ...p, mfgDate: v }))} /></FormField>
                  <FormField label="Expiry" htmlFor="bt-e"><ErpDatePicker id="bt-e" value={batchForm.expiryDate} onChange={(v) => setBatchForm((p) => ({ ...p, expiryDate: v }))} /></FormField>
                  <FormField label="Qty" htmlFor="bt-q"><ErpInput id="bt-q" type="number" step="0.01" value={batchForm.quantity} onChange={(e) => setBatchForm((p) => ({ ...p, quantity: e.target.value }))} /></FormField>
                  <FormField label="Unit Cost" htmlFor="bt-c"><ErpInput id="bt-c" type="number" step="0.01" value={batchForm.unitCost} onChange={(e) => setBatchForm((p) => ({ ...p, unitCost: e.target.value }))} /></FormField>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <ErpToggleSwitch id="bt-alloc" checked={batchForm.allocateExistingStock} onChange={(n) => setBatchForm((p) => ({ ...p, allocateExistingStock: n }))} label="Allocate from existing stock (no new inward)" />
                  <ErpButton type="submit" size="sm" roleVariant="create" icon="create">Register Batch / Lot</ErpButton>
                </div>
              </form>
              <ErpDataTable
                data={allBatches}
                columns={[
                  { accessorKey: 'batchNumber', header: 'Batch No.', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.batchNumber}</span> },
                  { accessorKey: 'itemCode', header: 'Item Code' },
                  { accessorKey: 'itemName', header: 'Item Name' },
                  { accessorKey: 'warehouseName', header: 'Godown' },
                  { accessorKey: 'manufacturingDate', header: 'Mfg Date', cell: ({ row }) => formatBusinessDate(row.original.manufacturingDate) },
                  { accessorKey: 'expiryDate', header: 'Expiry Date', cell: ({ row }) => formatBusinessDate(row.original.expiryDate) },
                  { accessorKey: 'quantity', header: 'Qty', meta: { align: 'right' } },
                  { accessorKey: 'unitCost', header: 'Unit Cost', cell: ({ row }) => formatInr(Number(row.original.unitCost ?? 0)), meta: { align: 'right' } },
                  { id: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.quarantine ? 'QUARANTINED' : (row.original.expiryStatus || 'OK')} tone={row.original.quarantine ? 'warning' : 'info'} /> },
                  {
                    id: 'actions',
                    header: 'Actions',
                    cell: ({ row }) => {
                      const b = row.original;
                      return (
                        <ActionMenu items={[
                          { id: 'insp', label: 'Inspect Batch Lot', icon: 'view', onSelect: () => setInspectBatch(b) },
                          { id: 'tr', label: 'Transfer Batch Stock', icon: 'transfer', onSelect: () => { setTransferForm((p) => ({ ...p, itemId: String(b.itemId), fromWarehouseId: String(b.warehouseId), batchId: String(b.id) })); setTab('GODOWNS'); } },
                          { id: 'q', label: b.quarantine ? 'Release Quarantine' : 'Toggle Quarantine', icon: 'warning', onSelect: () => quarantineMut.mutate(b.id) },
                        ]} />
                      );
                    },
                    meta: { align: 'center' },
                  },
                ]}
                emptyMessage="No batches found."
              />
            </div>
          ) : null}

          {tab === 'BOM_MFG' ? (
            <div className="space-y-3">
              <KpiCardRow items={mfgKpis} />
              <div className="flex justify-between items-center">
                <strong>BoM Recipes ({allBoms.length})</strong>
                <ErpButton size="sm" roleVariant="create" icon="create" onClick={() => setCreateBomOpen(true)}>Create BoM Recipe</ErpButton>
              </div>
              <ErpDataTable
                data={allBoms}
                columns={[
                  { accessorKey: 'bomCode', header: 'BoM Code', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.bomCode}</span> },
                  { accessorKey: 'recipeName', header: 'Recipe' },
                  { accessorKey: 'finishedItemCode', header: 'Finished Item' },
                  { accessorKey: 'outputQty', header: 'Output Qty', meta: { align: 'right' } },
                  { accessorKey: 'overheadCostPerBatch', header: 'Overhead', cell: ({ row }) => formatInr(Number(row.original.overheadCostPerBatch ?? 0)), meta: { align: 'right' } },
                ]}
                emptyMessage="No BoM recipes found."
              />
              <form className="erp-card p-3 space-y-2" onSubmit={(e: FormEvent) => { e.preventDefault(); execMfgMut.mutate(); }}>
                <strong>Execute Manufacturing Journal</strong>
                <div className="grid grid-cols-1 sm:grid-cols-4 lg:grid-cols-8 gap-2 items-end">
                  <FormField label="BoM" required htmlFor="mf-b"><ErpSelect id="mf-b" value={mfgForm.bomId} onChange={(e) => setMfgForm((p) => ({ ...p, bomId: e.target.value }))}><option value="">BoM...</option>{allBoms.map((b) => <option key={b.id} value={String(b.id)}>{b.bomCode}</option>)}</ErpSelect></FormField>
                  <FormField label="Source" required htmlFor="mf-s"><ErpSelect id="mf-s" value={mfgForm.sourceWarehouseId} onChange={(e) => setMfgForm((p) => ({ ...p, sourceWarehouseId: e.target.value }))}><option value="">Raw...</option>{warehouses.map((w) => <option key={w.id} value={String(w.id)}>{w.warehouseName}</option>)}</ErpSelect></FormField>
                  <FormField label="Target" required htmlFor="mf-t"><ErpSelect id="mf-t" value={mfgForm.targetWarehouseId} onChange={(e) => setMfgForm((p) => ({ ...p, targetWarehouseId: e.target.value }))}><option value="">FG...</option>{warehouses.map((w) => <option key={w.id} value={String(w.id)}>{w.warehouseName}</option>)}</ErpSelect></FormField>
                  <FormField label="Qty" htmlFor="mf-q"><ErpInput id="mf-q" type="number" step="0.01" value={mfgForm.producedQty} onChange={(e) => setMfgForm((p) => ({ ...p, producedQty: e.target.value }))} /></FormField>
                  <FormField label="Prod Date" htmlFor="mf-d"><ErpDatePicker id="mf-d" value={mfgForm.mfgDate} onChange={(v) => setMfgForm((p) => ({ ...p, mfgDate: v }))} /></FormField>
                  <FormField label="Overhead ₹" htmlFor="mf-oh"><ErpInput id="mf-oh" type="number" step="0.01" value={mfgForm.overheadCost} onChange={(e) => setMfgForm((p) => ({ ...p, overheadCost: e.target.value }))} /></FormField>
                  <FormField label="Batch #" htmlFor="mf-bt"><ErpInput id="mf-bt" value={mfgForm.batchNumber} onChange={(e) => setMfgForm((p) => ({ ...p, batchNumber: e.target.value }))} /></FormField>
                  <ErpButton type="submit" size="sm" roleVariant="save">Execute</ErpButton>
                </div>
                <ErpInput placeholder="Production notes (optional)" value={mfgForm.notes} onChange={(e) => setMfgForm((p) => ({ ...p, notes: e.target.value }))} />
              </form>
              <ErpDataTable
                data={allMfg}
                columns={[
                  { accessorKey: 'journalNo', header: 'Journal No.', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.journalNo}</span> },
                  { accessorKey: 'mfgDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.mfgDate) },
                  { accessorKey: 'bomCode', header: 'BoM Code' },
                  { accessorKey: 'finishedItemCode', header: 'Finished Good' },
                  { accessorKey: 'producedQty', header: 'Produced Qty', meta: { align: 'right' } },
                  { accessorKey: 'sourceWarehouseName', header: 'Source Godown', cell: ({ row }) => row.original.sourceWarehouseName || '—' },
                  { accessorKey: 'targetWarehouseName', header: 'Target Godown', cell: ({ row }) => row.original.targetWarehouseName || '—' },
                  { accessorKey: 'rawMaterialCost', header: 'Raw Material Cost', cell: ({ row }) => formatInr(Number(row.original.rawMaterialCost ?? 0)), meta: { align: 'right' } },
                  { accessorKey: 'overheadCost', header: 'Overhead', cell: ({ row }) => formatInr(Number(row.original.overheadCost ?? 0)), meta: { align: 'right' } },
                  { accessorKey: 'effectiveUnitCost', header: 'Unit Cost', cell: ({ row }) => formatInr(Number(row.original.effectiveUnitCost ?? 0)), meta: { align: 'right' } },
                  { id: 'act', header: 'Actions', cell: ({ row }) => <ErpButton size="sm" roleVariant="view" onClick={() => setInspectMfg(row.original)}>Inspect</ErpButton>, meta: { align: 'center' } },
                ]}
                emptyMessage="No manufacturing journals executed."
              />
            </div>
          ) : null}
        </div>
      </ModalFrame>

      <ModalFrame open={mapModalOpen} title="Map Item to Godown" icon="warehouse" onClose={() => setMapModalOpen(false)}>
        <form className="space-y-3 text-xs" onSubmit={(e: FormEvent) => { e.preventDefault(); mapItemMut.mutate(); }}>
          <FormField label="Item" required htmlFor="mp-i"><ErpSelect id="mp-i" value={mapForm.itemId} onChange={(e) => setMapForm((p) => ({ ...p, itemId: e.target.value }))}><option value="">Item...</option>{itemChoices.map((i) => <option key={i.itemId} value={String(i.itemId)}>{i.itemCode} — {i.description} (Unmapped: {Number(i.unmappedStock ?? 0).toFixed(2)})</option>)}</ErpSelect></FormField>
          <FormField label="Godown" required htmlFor="mp-w"><ErpSelect id="mp-w" value={mapForm.warehouseId} onChange={(e) => setMapForm((p) => ({ ...p, warehouseId: e.target.value }))}><option value="">Godown...</option>{warehouses.map((w) => <option key={w.id} value={String(w.id)}>{w.warehouseName}</option>)}</ErpSelect></FormField>
          <FormField label="Qty (0 = sync all unmapped)" htmlFor="mp-q"><ErpInput id="mp-q" type="number" step="0.01" value={mapForm.quantity} onChange={(e) => setMapForm((p) => ({ ...p, quantity: e.target.value }))} /></FormField>
          <FormField label="Rack / Bin" htmlFor="mp-r"><ErpInput id="mp-r" value={mapForm.rackBin} onChange={(e) => setMapForm((p) => ({ ...p, rackBin: e.target.value }))} /></FormField>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setMapModalOpen(false)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="save">Map Stock</ErpButton></div>
        </form>
      </ModalFrame>

      <ModalFrame open={Boolean(rackEdit)} title={`Update Rack / Bin — ${rackEdit?.itemCode ?? ''}`} icon="warehouse" onClose={() => setRackEdit(null)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); rackMut.mutate(); }}>
          <FormField label="Rack / Bin" required htmlFor="rk-in"><ErpInput id="rk-in" value={rackEdit?.rackBin ?? ''} onChange={(e) => setRackEdit((p) => (p ? { ...p, rackBin: e.target.value } : null))} /></FormField>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setRackEdit(null)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="save">Save</ErpButton></div>
        </form>
      </ModalFrame>

      <ModalFrame open={Boolean(inspectBatch)} title={`Batch Lot — ${inspectBatch?.batchNumber ?? ''}`} icon="layers" onClose={() => setInspectBatch(null)}>
        {inspectBatch ? (
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="erp-card p-2.5"><div className="erp-fg-neutral">Item</div><strong>{inspectBatch.itemCode} — {inspectBatch.itemName}</strong></div>
            <div className="erp-card p-2.5"><div className="erp-fg-neutral">Godown</div><strong>{inspectBatch.warehouseName}</strong></div>
            <div className="erp-card p-2.5"><div className="erp-fg-neutral">Mfg / Expiry</div><strong>{formatBusinessDate(inspectBatch.manufacturingDate)} → {formatBusinessDate(inspectBatch.expiryDate)}</strong></div>
            <div className="erp-card p-2.5"><div className="erp-fg-neutral">Qty / Unit Cost</div><strong className="erp-mono">{inspectBatch.quantity} @ {formatInr(Number(inspectBatch.unitCost ?? 0))}</strong></div>
          </div>
        ) : null}
      </ModalFrame>

      <ModalFrame open={Boolean(inspectMfg)} title={`Manufacturing Journal — ${inspectMfg?.journalNo ?? ''}`} icon="audit" onClose={() => setInspectMfg(null)}>
        {inspectMfg ? (
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="erp-card p-2.5"><div className="erp-fg-neutral">BoM / Finished</div><strong>{inspectMfg.bomCode} • {inspectMfg.finishedItemCode}</strong></div>
            <div className="erp-card p-2.5"><div className="erp-fg-neutral">Produced Qty</div><strong className="erp-mono">{inspectMfg.producedQty}</strong></div>
            <div className="erp-card p-2.5"><div className="erp-fg-neutral">Source → Target</div><strong>{inspectMfg.sourceWarehouseName} → {inspectMfg.targetWarehouseName}</strong></div>
            <div className="erp-card p-2.5"><div className="erp-fg-neutral">Costs (RM / OH / Unit)</div><strong className="erp-mono">{formatInr(Number(inspectMfg.rawMaterialCost ?? 0))} / {formatInr(Number(inspectMfg.overheadCost ?? 0))} / {formatInr(Number(inspectMfg.effectiveUnitCost ?? 0))}</strong></div>
          </div>
        ) : null}
      </ModalFrame>

      <ModalFrame open={createBomOpen} size="lg" title="Create BoM Recipe" icon="layers" onClose={() => setCreateBomOpen(false)}>
        <form className="space-y-3 text-xs" onSubmit={(e: FormEvent) => { e.preventDefault(); saveBomMut.mutate(); }}>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <FormField label="BoM Code" required htmlFor="bm-c"><ErpInput id="bm-c" value={bomForm.bomCode} onChange={(e) => setBomForm((p) => ({ ...p, bomCode: e.target.value }))} /></FormField>
            <FormField label="Recipe Name" required htmlFor="bm-n"><ErpInput id="bm-n" value={bomForm.recipeName} onChange={(e) => setBomForm((p) => ({ ...p, recipeName: e.target.value }))} /></FormField>
            <FormField label="Finished Good" required htmlFor="bm-f"><ErpSelect id="bm-f" value={bomForm.finishedItemId} onChange={(e) => setBomForm((p) => ({ ...p, finishedItemId: e.target.value }))}><option value="">Item...</option>{itemChoices.map((i) => <option key={i.itemId} value={String(i.itemId)}>{i.itemCode} — {i.description}</option>)}</ErpSelect></FormField>
            <FormField label="Output Qty" htmlFor="bm-q"><ErpInput id="bm-q" type="number" step="0.01" value={bomForm.outputQty} onChange={(e) => setBomForm((p) => ({ ...p, outputQty: e.target.value }))} /></FormField>
            <FormField label="Overhead / Batch ₹" htmlFor="bm-oh"><ErpInput id="bm-oh" type="number" step="0.01" value={bomForm.overheadCostPerBatch} onChange={(e) => setBomForm((p) => ({ ...p, overheadCostPerBatch: e.target.value }))} /></FormField>
            <FormField label="Notes" htmlFor="bm-nt"><ErpInput id="bm-nt" value={bomForm.notes} onChange={(e) => setBomForm((p) => ({ ...p, notes: e.target.value }))} /></FormField>
          </div>
          <div className="space-y-1.5">
            <div className="flex justify-between items-center">
              <strong>Raw Material Components</strong>
              <ErpButton size="sm" roleVariant="secondary" icon="create" onClick={() => setBomComps((p) => [...p, { componentItemId: '', qtyPerBatch: '1', scrapPct: '0' }])}>Add Component</ErpButton>
            </div>
            {bomComps.map((c, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
                <ErpSelect value={c.componentItemId} onChange={(e) => setBomComps((p) => p.map((x, i) => (i === idx ? { ...x, componentItemId: e.target.value } : x)))}>
                  <option value="">Component item...</option>
                  {itemChoices.map((it) => <option key={it.itemId} value={String(it.itemId)}>{it.itemCode} — {it.description}</option>)}
                </ErpSelect>
                <ErpInput type="number" step="0.01" placeholder="Qty/Batch" value={c.qtyPerBatch} onChange={(e) => setBomComps((p) => p.map((x, i) => (i === idx ? { ...x, qtyPerBatch: e.target.value } : x)))} />
                <ErpInput type="number" step="0.01" placeholder="Scrap %" value={c.scrapPct} onChange={(e) => setBomComps((p) => p.map((x, i) => (i === idx ? { ...x, scrapPct: e.target.value } : x)))} />
                <ErpButton size="sm" roleVariant="delete" icon="delete" disabled={bomComps.length <= 1} onClick={() => setBomComps((p) => p.filter((_, i) => i !== idx))}>Remove</ErpButton>
              </div>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setCreateBomOpen(false)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" icon="save" disabled={saveBomMut.isPending}>Save BoM Recipe</ErpButton>
          </div>
        </form>
      </ModalFrame>
    </>
  );
}
