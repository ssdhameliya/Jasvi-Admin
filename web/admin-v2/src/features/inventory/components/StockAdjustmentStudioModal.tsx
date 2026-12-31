import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu } from '../../../components/erp/ActionMenu';
import {
  ErpButton,
  ErpInput,
  ErpSelect,
  FormField,
  StatusBadge,
} from '../../../components/erp/ErpControls';
import { ErpDataTable } from '../../../components/erp/ErpDataTable';
import { KpiCardRow, type KpiCardItem } from '../../../components/erp/KpiCardRow';
import { ModalFrame } from '../../../components/erp/dialogs/ErpModals';
import { useToast } from '../../../components/erp/ToastProvider';
import { apiRequest } from '../../../core/api/httpClient';
import type {
  BatchStockAdjustmentResult,
  GodownWarehouseDto,
  MasterItemDto,
  StockAdjustmentEntryDto,
} from '../../../core/api/inventoryTypes';
import { useAuth } from '../../../core/auth/permissions';
import { formatBusinessDate, formatInr } from '../../../core/clock/businessClock';
import { triggerXlsxDownload } from '../../../core/export/exportCsv';
import { recordDownloadTransfer } from '../../../core/export/exportRegister';

const PRESET_REASONS = [
  'Physical Count Variance',
  'Opening Stock Reconciliation',
  'Damaged / Scrap Write-Off',
  'Production / Process Gain',
  'Sample / Internal Consumption',
];

interface QueueRow {
  id: string;
  itemCode: string;
  itemName: string;
  type: 'ADD' | 'REMOVE' | 'SET';
  currentQty: number;
  inputQty: number;
  projectedQty: number;
  deltaQty: number;
  unitCost: number;
  glValue: number;
  reason: string;
  referenceNo: string;
  warehouseId: string;
}

export function StockAdjustmentStudioModal({
  open,
  initialItem,
  items,
  warehouses,
  onClose,
  onOpenHistory,
  onMutated,
}: {
  open: boolean;
  initialItem?: MasterItemDto | null;
  items: readonly MasterItemDto[];
  warehouses: readonly GodownWarehouseDto[];
  onClose: () => void;
  onOpenHistory?: (item: MasterItemDto) => void;
  onMutated: () => void;
}) {
  const { pushToast } = useToast();
  const { session } = useAuth();
  const qc = useQueryClient();

  const defaultWhId = String(warehouses.find((w) => w.isDefault)?.id ?? warehouses[0]?.id ?? '');
  const pickInit = initialItem?.itemCode ? initialItem : items[0];

  const [tab, setTab] = useState<'COMPOSER' | 'LOG'>('COMPOSER');
  const [itemCode, setItemCode] = useState(pickInit?.itemCode ?? '');
  const [adjType, setAdjType] = useState<'ADD' | 'REMOVE' | 'SET'>('ADD');
  const [qtyStr, setQtyStr] = useState('1');
  const [unitCostStr, setUnitCostStr] = useState(pickInit ? String(pickInit.purchasePrice ?? 0) : '0');
  const [warehouseId, setWarehouseId] = useState(defaultWhId);
  const [reason, setReason] = useState(PRESET_REASONS[0] ?? 'Physical Count Variance');
  const [referenceNo, setReferenceNo] = useState('');
  const [queue, setQueue] = useState<QueueRow[]>([]);

  const [logSearch, setLogSearch] = useState('');
  const [logTypeFilter, setLogTypeFilter] = useState('');

  const logQ = useQuery({
    queryKey: ['operations', 'stock', 'adjustments'],
    enabled: open,
    queryFn: async ({ signal }) =>
      (await apiRequest<StockAdjustmentEntryDto[]>('/api/operations/stock/adjustments', { signal })).data ?? [],
  });

  const selectedItem = useMemo(
    () => items.find((i) => i.itemCode === (itemCode || pickInit?.itemCode)),
    [items, itemCode, pickInit]
  );

  const currentQty = Number(selectedItem?.openingStock ?? 0);
  const inputQty = Number(qtyStr);
  const unitCost = unitCostStr === '' ? Number(selectedItem?.purchasePrice ?? 0) : Number(unitCostStr);
  const deltaQty = Number.isFinite(inputQty)
    ? adjType === 'ADD'
      ? inputQty
      : adjType === 'REMOVE'
        ? -inputQty
        : inputQty - currentQty
    : 0;
  const projectedQty = currentQty + deltaQty;
  const estGlValue = Math.abs(deltaQty) * (Number.isFinite(unitCost) ? unitCost : 0);

  const addToQueue = (e?: FormEvent) => {
    e?.preventDefault();
    if (!selectedItem) {
      pushToast({ tone: 'warning', title: 'Select Item', body: 'Choose an item first.' });
      return;
    }
    if (!Number.isFinite(inputQty) || (adjType === 'SET' ? inputQty < 0 : inputQty <= 0)) {
      pushToast({ tone: 'warning', title: 'Invalid Quantity', body: adjType === 'SET' ? 'SET quantity must be >= 0.' : 'Quantity must be > 0.' });
      return;
    }
    if (projectedQty < -0.0001) {
      pushToast({ tone: 'danger', title: 'Negative Stock Blocked', body: `Projected stock (${projectedQty.toFixed(2)}) cannot go below zero.` });
      return;
    }
    if (!reason.trim()) {
      pushToast({ tone: 'warning', title: 'Reason Required', body: 'Select or enter an adjustment reason.' });
      return;
    }
    setQueue((prev) => [
      ...prev,
      {
        id: `${selectedItem.itemCode}-${Date.now()}-${prev.length}`,
        itemCode: selectedItem.itemCode,
        itemName: selectedItem.description,
        type: adjType,
        currentQty,
        inputQty,
        projectedQty,
        deltaQty,
        unitCost: Number.isFinite(unitCost) ? unitCost : 0,
        glValue: estGlValue,
        reason: reason.trim(),
        referenceNo: referenceNo.trim(),
        warehouseId: warehouseId || defaultWhId,
      },
    ]);
    setQtyStr('1');
    setReferenceNo('');
  };

  const postBatchMut = useMutation({
    mutationFn: async () => {
      const batch = queue.length > 0 ? queue : [];
      if (batch.length === 0) throw new Error('Add at least one row to the batch queue.');
      return apiRequest<BatchStockAdjustmentResult>('/api/operations/stock/adjust/batch', {
        method: 'POST',
        body: {
          items: batch.map((r) => ({
            itemCode: r.itemCode,
            type: r.type,
            quantity: r.inputQty,
            reason: r.reason,
            referenceNo: r.referenceNo,
            createdBy: session?.username ?? 'User',
            unitCost: r.unitCost,
            warehouseId: r.warehouseId ? Number(r.warehouseId) : null,
          })),
        },
      });
    },
    onSuccess: (res) => {
      pushToast({
        tone: res.staged ? 'warning' : 'success',
        title: res.staged ? 'Staged (HTTP 202)' : 'Adjustments Posted & GL Synced',
        body: res.data?.message || `${queue.length} adjustment(s) posted.`,
      });
      setQueue([]);
      void qc.invalidateQueries({ queryKey: ['operations', 'stock', 'adjustments'] });
      onMutated();
      setTab('LOG');
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Posting Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const logs = useMemo(() => logQ.data ?? [], [logQ.data]);
  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return logs.filter((l) => {
      if (logTypeFilter && (l.adjustmentType ?? '').toUpperCase() !== logTypeFilter) return false;
      return !q || `${l.itemCode} ${l.itemDescription ?? ''} ${l.reason ?? ''} ${l.referenceNo ?? ''} ${l.journalVoucherNo ?? ''}`.toLowerCase().includes(q);
    });
  }, [logs, logSearch, logTypeFilter]);

  const totalIn = logs.filter((l) => Number(l.quantityDelta ?? 0) > 0).reduce((s, l) => s + Number(l.quantityDelta ?? 0), 0);
  const totalOut = logs.filter((l) => Number(l.quantityDelta ?? 0) < 0).reduce((s, l) => s + Math.abs(Number(l.quantityDelta ?? 0)), 0);
  const totalGl = logs.reduce((s, l) => s + Number(l.glValue ?? 0), 0);

  const kpis: KpiCardItem[] = [
    { id: 'cnt', label: 'Logged Adjustments', value: String(logs.length), pill: 'Total', pillTone: 'primary', icon: 'audit', tone: 'primary' },
    { id: 'in', label: 'Total Inward (+)', value: totalIn.toFixed(2), pill: 'In', pillTone: 'success', icon: 'approve', tone: 'success' },
    { id: 'out', label: 'Total Outward (-)', value: totalOut.toFixed(2), pill: 'Out', pillTone: 'danger', icon: 'reject', tone: 'danger' },
    { id: 'gl', label: 'GL Posted Value', value: formatInr(totalGl), pill: 'GL', pillTone: 'purple', icon: 'ledger', tone: 'purple' },
  ];

  const queueCols = useMemo<ColumnDef<QueueRow>[]>(
    () => [
      { accessorKey: 'itemCode', header: 'Item Code', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.itemCode}</span> },
      { accessorKey: 'itemName', header: 'Item Name' },
      { accessorKey: 'type', header: 'Type', cell: ({ row }) => <StatusBadge status={row.original.type} tone={row.original.type === 'ADD' ? 'success' : row.original.type === 'REMOVE' ? 'danger' : 'info'} /> },
      { accessorKey: 'currentQty', header: 'Current', cell: ({ row }) => <span className="erp-mono">{row.original.currentQty.toFixed(2)}</span>, meta: { align: 'right' } },
      { accessorKey: 'inputQty', header: 'Input Qty', cell: ({ row }) => <span className="erp-mono">{row.original.inputQty.toFixed(2)}</span>, meta: { align: 'right' } },
      { accessorKey: 'projectedQty', header: 'Projected', cell: ({ row }) => <span className="erp-mono font-bold">{row.original.projectedQty.toFixed(2)}</span>, meta: { align: 'right' } },
      { accessorKey: 'unitCost', header: 'Unit Cost', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.unitCost)}</span>, meta: { align: 'right' } },
      { accessorKey: 'glValue', header: 'Est. GL Value', cell: ({ row }) => <span className="erp-mono erp-fg-purple">{formatInr(row.original.glValue)}</span>, meta: { align: 'right' } },
      { accessorKey: 'reason', header: 'Reason' },
      { id: 'act', header: 'Actions', cell: ({ row }) => <ErpButton size="sm" roleVariant="delete" icon="delete" onClick={() => setQueue((p) => p.filter((x) => x.id !== row.original.id))}>Remove</ErpButton>, meta: { align: 'center' } },
    ],
    []
  );

  const exportLogXlsx = () => {
    const fileName = 'Stock_Adjustments_Log.xlsx';
    triggerXlsxDownload(
      fileName,
      'Adjustments',
      ['Adj ID', 'Date', 'Item Code', 'Item Name', 'Type', 'Qty Delta', 'Unit Cost', 'GL Value', 'Reason', 'Ref No.', 'GL Voucher', 'GL Status', 'Created By'],
      filteredLogs.map((l) => [l.id, l.adjustmentDate, l.itemCode, l.itemDescription, l.adjustmentType, l.quantityDelta, l.unitCost, l.glValue, l.reason, l.referenceNo, l.journalVoucherNo, l.glStatus, l.createdBy])
    );
    recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'EXCEL', moduleName: 'INVENTORY', fileName, status: 'COMPLETED' });
  };

  return (
    <ModalFrame
      open={open}
      size="workspace"
      title="Stock Adjustment & GL Valuation Studio"
      subtitle="Batch compose physical stock adjustments with live double-entry GL preview & historical audit log"
      icon="reconcile"
      onClose={onClose}
    >
      <div className="space-y-3 text-xs">
        <KpiCardRow items={kpis} />
        <div className="flex flex-wrap gap-2 border-b pb-2">
          <ErpButton size="sm" roleVariant={tab === 'COMPOSER' ? 'primary' : 'ghost'} onClick={() => setTab('COMPOSER')}>
            Item-Wise &amp; Batch Composer ({queue.length})
          </ErpButton>
          <ErpButton size="sm" roleVariant={tab === 'LOG' ? 'primary' : 'ghost'} onClick={() => setTab('LOG')}>
            Open &amp; Historical Adjustments Log ({logs.length})
          </ErpButton>
        </div>

        {tab === 'COMPOSER' ? (
          <div className="space-y-3">
            <form className="erp-card p-3 space-y-3" onSubmit={addToQueue}>
              <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 items-end">
                <div className="sm:col-span-2">
                  <FormField label="Item" required htmlFor="sas-item">
                    <ErpSelect
                      id="sas-item"
                      value={itemCode || pickInit?.itemCode || ''}
                      onChange={(e) => {
                        const code = e.target.value;
                        setItemCode(code);
                        const match = items.find((i) => i.itemCode === code);
                        if (match) setUnitCostStr(String(match.purchasePrice ?? 0));
                      }}
                    >
                      {items.map((i) => (
                        <option key={i.itemCode} value={i.itemCode}>{i.itemCode} — {i.description}</option>
                      ))}
                    </ErpSelect>
                  </FormField>
                </div>
                <FormField label="Type" required htmlFor="sas-type">
                  <ErpSelect id="sas-type" value={adjType} onChange={(e) => setAdjType(e.target.value as 'ADD' | 'REMOVE' | 'SET')}>
                    <option value="ADD">ADD (+)</option>
                    <option value="REMOVE">REMOVE (-)</option>
                    <option value="SET">SET (=)</option>
                  </ErpSelect>
                </FormField>
                <FormField label="Quantity" required htmlFor="sas-qty">
                  <ErpInput id="sas-qty" type="number" step="0.01" value={qtyStr} onChange={(e) => setQtyStr(e.target.value)} />
                </FormField>
                <FormField label="Unit Cost (₹)" htmlFor="sas-cost">
                  <ErpInput id="sas-cost" type="number" step="0.01" value={unitCostStr} onChange={(e) => setUnitCostStr(e.target.value)} />
                </FormField>
                <FormField label="Godown" htmlFor="sas-wh">
                  <ErpSelect id="sas-wh" value={warehouseId || defaultWhId} onChange={(e) => setWarehouseId(e.target.value)}>
                    {warehouses.map((w) => <option key={w.id} value={String(w.id)}>{w.warehouseName}</option>)}
                  </ErpSelect>
                </FormField>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
                <FormField label="Reason Preset" htmlFor="sas-rp">
                  <ErpSelect id="sas-rp" value={PRESET_REASONS.includes(reason) ? reason : ''} onChange={(e) => { if (e.target.value) setReason(e.target.value); }}>
                    <option value="">Custom reason...</option>
                    {PRESET_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
                  </ErpSelect>
                </FormField>
                <FormField label="Reason Detail" required htmlFor="sas-rsn">
                  <ErpInput id="sas-rsn" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Adjustment reason" />
                </FormField>
                <FormField label="Reference No." htmlFor="sas-ref">
                  <ErpInput id="sas-ref" value={referenceNo} onChange={(e) => setReferenceNo(e.target.value)} placeholder="Optional ref / count sheet" />
                </FormField>
              </div>

              <div className="erp-card p-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-3">
                  <span>Stock Preview: <strong className="erp-mono">{currentQty.toFixed(2)} → {projectedQty.toFixed(2)} (Δ {deltaQty >= 0 ? '+' : ''}{deltaQty.toFixed(2)})</strong></span>
                  <span>GL Preview: <strong className="erp-fg-purple">{deltaQty >= 0 ? 'Dr 1060 Stock-in-Trade ↔ Cr 4098 Inventory Gain' : 'Dr 5098 Stock Shrinkage ↔ Cr 1060 Stock-in-Trade'} ({formatInr(estGlValue)})</strong></span>
                </div>
                <ErpButton type="submit" size="sm" roleVariant="primary" icon="create">Add to Batch Queue</ErpButton>
              </div>
            </form>

            <ErpDataTable data={queue} columns={queueCols} emptyMessage="Batch queue is empty — add items above to post together." />

            <div className="flex flex-wrap justify-between gap-2">
              <ErpButton size="sm" roleVariant="ghost" disabled={queue.length === 0} onClick={() => setQueue([])}>Clear Queue</ErpButton>
              <div className="flex gap-2">
                <ErpButton size="sm" roleVariant="ghost" onClick={onClose}>Close</ErpButton>
                <ErpButton size="sm" roleVariant="save" icon="save" disabled={queue.length === 0 || postBatchMut.isPending} onClick={() => postBatchMut.mutate()}>
                  {postBatchMut.isPending ? 'Posting...' : `Post Adjustment & Sync GL (${queue.length})`}
                </ErpButton>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex-1 min-w-52"><ErpInput placeholder="Search item, reason, ref, JV..." value={logSearch} onChange={(e) => setLogSearch(e.target.value)} /></div>
              <ErpSelect value={logTypeFilter} onChange={(e) => setLogTypeFilter(e.target.value)}>
                <option value="">All Types</option>
                <option value="ADD">ADD</option>
                <option value="REMOVE">REMOVE</option>
                <option value="SET">SET</option>
              </ErpSelect>
              <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void logQ.refetch()}>Refresh Log</ErpButton>
              <ErpButton size="sm" roleVariant="export" icon="export" onClick={exportLogXlsx}>Export Excel</ErpButton>
            </div>
            <ErpDataTable
              data={filteredLogs}
              isLoading={logQ.isLoading}
              columns={[
                { accessorKey: 'id', header: 'Adj ID', cell: ({ row }) => <span className="erp-mono">#{row.original.id}</span> },
                { accessorKey: 'adjustmentDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.adjustmentDate) },
                { accessorKey: 'itemCode', header: 'Item Code', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.itemCode}</span> },
                { accessorKey: 'itemDescription', header: 'Item Name' },
                { accessorKey: 'adjustmentType', header: 'Type', cell: ({ row }) => <StatusBadge status={row.original.adjustmentType || 'ADJ'} tone={row.original.adjustmentType === 'ADD' ? 'success' : row.original.adjustmentType === 'REMOVE' ? 'danger' : 'info'} /> },
                { accessorKey: 'quantityDelta', header: 'Qty Delta', cell: ({ row }) => <span className={`erp-mono font-bold ${Number(row.original.quantityDelta ?? 0) >= 0 ? 'erp-fg-success' : 'erp-fg-danger'}`}>{Number(row.original.quantityDelta ?? 0) >= 0 ? '+' : ''}{Number(row.original.quantityDelta ?? 0).toFixed(2)}</span>, meta: { align: 'right' } },
                { accessorKey: 'unitCost', header: 'Unit Cost', cell: ({ row }) => formatInr(row.original.unitCost ?? 0), meta: { align: 'right' } },
                { accessorKey: 'glValue', header: 'GL Value', cell: ({ row }) => <span className="erp-mono erp-fg-purple">{formatInr(row.original.glValue ?? 0)}</span>, meta: { align: 'right' } },
                { accessorKey: 'reason', header: 'Reason' },
                { accessorKey: 'referenceNo', header: 'Ref No.', cell: ({ row }) => row.original.referenceNo || '—' },
                { accessorKey: 'journalVoucherNo', header: 'GL Voucher', cell: ({ row }) => <span className="erp-mono">{row.original.journalVoucherNo || '—'}</span> },
                { accessorKey: 'glStatus', header: 'GL Status', cell: ({ row }) => <StatusBadge status={row.original.glStatus || 'POSTED'} tone="success" /> },
                { accessorKey: 'createdBy', header: 'Created By', cell: ({ row }) => row.original.createdBy || '—' },
                {
                  id: 'actions',
                  header: 'Actions',
                  cell: ({ row }) => {
                    const l = row.original;
                    const it = items.find((i) => i.itemCode === l.itemCode);
                    return (
                      <ActionMenu items={[
                        ...(it && onOpenHistory ? [{ id: 'hist', label: 'View Item Stock History', icon: 'audit' as const, onSelect: () => onOpenHistory(it) }] : []),
                        {
                          id: 'rev',
                          label: 'Reverse / Counter-Adjust',
                          icon: 'refresh',
                          onSelect: () => {
                            const delta = Number(l.quantityDelta ?? 0);
                            setItemCode(l.itemCode);
                            setAdjType(delta >= 0 ? 'REMOVE' : 'ADD');
                            setQtyStr(String(Math.abs(delta)));
                            setUnitCostStr(String(l.unitCost ?? 0));
                            setReason(`Reversal of Adj #${l.id}`);
                            setReferenceNo(l.referenceNo || `REV-${l.id}`);
                            setTab('COMPOSER');
                          },
                        },
                      ]} />
                    );
                  },
                  meta: { align: 'center' },
                },
              ]}
              emptyMessage="No stock adjustments logged yet."
            />
          </div>
        )}
      </div>
    </ModalFrame>
  );
}
