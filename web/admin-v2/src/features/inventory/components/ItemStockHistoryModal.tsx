import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu } from '../../../components/erp/ActionMenu';
import {
  ErpButton,
  ErpDatePicker,
  ErpInput,
  ErpSelect,
  StatusBadge,
} from '../../../components/erp/ErpControls';
import { ErpDataTable } from '../../../components/erp/ErpDataTable';
import { KpiCardRow, type KpiCardItem } from '../../../components/erp/KpiCardRow';
import { ModalFrame } from '../../../components/erp/dialogs/ErpModals';
import { apiRequest } from '../../../core/api/httpClient';
import type { GodownWarehouseDto, MasterItemDto, StockHistoryDto } from '../../../core/api/inventoryTypes';
import { formatBusinessDateTime, formatInr, todayBusinessIso } from '../../../core/clock/businessClock';
import { triggerXlsxDownload } from '../../../core/export/exportCsv';
import { recordDownloadTransfer } from '../../../core/export/exportRegister';
import { useDeepLink } from '../../../core/navigation/deepLinkRouter';

type HistoryRow = StockHistoryDto & { id: string; runningBalance: number; netProfit: number };

function threeMonthsAgoIso(): string {
  const d = new Date(`${todayBusinessIso()}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 3);
  return d.toISOString().slice(0, 10);
}

export function ItemStockHistoryModal({
  item,
  warehouses,
  onClose,
  onAdjust,
}: {
  item: MasterItemDto | null;
  warehouses: readonly GodownWarehouseDto[];
  onClose: () => void;
  onAdjust?: (it: MasterItemDto) => void;
}) {
  const { openDeepLink } = useDeepLink();
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [godownFilter, setGodownFilter] = useState('');
  const [fromDate, setFromDate] = useState(threeMonthsAgoIso);
  const [toDate, setToDate] = useState(todayBusinessIso);
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const historyQ = useQuery({
    queryKey: ['operations', 'stock', 'history', item?.itemCode],
    enabled: Boolean(item?.itemCode),
    queryFn: async ({ signal }) =>
      (await apiRequest<StockHistoryDto[]>(
        `/api/operations/stock/history?itemCode=${encodeURIComponent(item?.itemCode ?? '')}`,
        { signal }
      )).data ?? [],
  });

  const rowsWithBalance: HistoryRow[] = useMemo(() => {
    const raw = [...(historyQ.data ?? [])].sort((a, b) => (a.timestamp || a.date || '').localeCompare(b.timestamp || b.date || ''));
    let bal = 0;
    const computed: HistoryRow[] = raw.map((h, idx) => {
      const qty = Number(h.quantity ?? 0);
      bal += qty;
      const isSale = (h.type ?? '').toUpperCase().includes('SALE') && !(h.type ?? '').toUpperCase().includes('RETURN');
      const taxable = Number(h.taxableAmount ?? 0);
      const cost = Number(h.unitCost ?? item?.purchasePrice ?? 0) * Math.abs(qty);
      const netProfit = isSale ? taxable - cost : 0;
      return { ...h, id: `${idx}-${h.reference ?? ''}`, runningBalance: bal, netProfit };
    });
    return computed.reverse();
  }, [historyQ.data, item?.purchasePrice]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rowsWithBalance.filter((h) => {
      if (typeFilter && !(h.type ?? '').toUpperCase().includes(typeFilter)) return false;
      if (godownFilter && (h.warehouseName ?? '') !== godownFilter) return false;
      const d = (h.date ?? '').slice(0, 10);
      if (fromDate && d && d < fromDate) return false;
      if (toDate && d && d > toDate) return false;
      return !q || `${h.reference ?? ''} ${h.partyName ?? ''} ${h.reason ?? ''} ${h.type ?? ''} ${h.warehouseName ?? ''}`.toLowerCase().includes(q);
    });
  }, [rowsWithBalance, search, typeFilter, godownFilter, fromDate, toDate]);

  const safePage = Math.min(page, Math.max(1, Math.ceil(filtered.length / pageSize)));
  const paged = useMemo(() => filtered.slice((safePage - 1) * pageSize, safePage * pageSize), [filtered, safePage]);

  const onHand = Number(item?.openingStock ?? 0);
  const avail = Math.max(0, onHand - Number(item?.reservedStock ?? 0));
  const minStock = Number(item?.minimumStock ?? 0);
  const stockStatus = avail <= 0 ? 'OUT OF STOCK' : avail <= minStock ? 'LOW STOCK' : 'IN STOCK';
  const totalIn = filtered.filter((r) => Number(r.quantity ?? 0) > 0).reduce((s, r) => s + Number(r.quantity ?? 0), 0);
  const totalOut = filtered.filter((r) => Number(r.quantity ?? 0) < 0).reduce((s, r) => s + Math.abs(Number(r.quantity ?? 0)), 0);
  const netSalesExGst = filtered.filter((r) => (r.type ?? '').toUpperCase() === 'SALE').reduce((s, r) => s + Number(r.taxableAmount ?? 0), 0);
  const totalProfit = filtered.reduce((s, r) => s + r.netProfit, 0);
  const marginPct = netSalesExGst > 0 ? (totalProfit / netSalesExGst) * 100 : 0;

  const kpis: KpiCardItem[] = [
    { id: 'oh', label: 'Current On-Hand', value: onHand.toFixed(2), pill: item?.unit || 'NOS', pillTone: 'primary', icon: 'item', tone: 'primary' },
    { id: 'in', label: 'Total Inward (+)', value: totalIn.toFixed(2), pill: 'In', pillTone: 'success', icon: 'approve', tone: 'success' },
    { id: 'out', label: 'Total Outward (-)', value: totalOut.toFixed(2), pill: 'Out', pillTone: 'danger', icon: 'reject', tone: 'danger' },
    { id: 'ns', label: 'Net Sales (ex-GST)', value: formatInr(netSalesExGst), pill: 'Sales', pillTone: 'indigo', icon: 'sales', tone: 'indigo' },
    { id: 'np', label: 'Net Realized Profit', value: formatInr(totalProfit), pill: `${marginPct.toFixed(1)}%`, pillTone: totalProfit >= 0 ? 'success' : 'danger', icon: 'amount', tone: totalProfit >= 0 ? 'success' : 'danger' },
    { id: 'val', label: 'Stock Valuation', value: formatInr(avail * Number(item?.purchasePrice ?? 0)), pill: 'Value', pillTone: 'purple', icon: 'wallet', tone: 'purple' },
  ];

  const columns = useMemo<ColumnDef<HistoryRow>[]>(
    () => [
      { id: 'idx', header: '#', cell: ({ row }) => <span className="erp-mono">{(safePage - 1) * pageSize + row.index + 1}</span> },
      { id: 'dt', header: 'Date & Time', cell: ({ row }) => formatBusinessDateTime(row.original.timestamp || row.original.date) },
      { accessorKey: 'type', header: 'Activity', cell: ({ row }) => <StatusBadge status={row.original.type || 'TXN'} tone="info" /> },
      { accessorKey: 'reference', header: 'Document #', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.reference || '—'}</span> },
      { accessorKey: 'warehouseName', header: 'Godown', cell: ({ row }) => row.original.warehouseName || '—' },
      { accessorKey: 'partyName', header: 'Customer / Supplier', cell: ({ row }) => <span>{row.original.partyName || '—'}{row.original.user ? <span className="erp-fg-neutral"> ({row.original.user})</span> : null}</span> },
      { accessorKey: 'rate', header: 'Rate (ex-GST)', cell: ({ row }) => <span className="erp-mono">{row.original.rate != null ? formatInr(row.original.rate) : '—'}</span>, meta: { align: 'right' } },
      { accessorKey: 'taxableAmount', header: 'Taxable (ex-GST)', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.taxableAmount ?? 0)}</span>, meta: { align: 'right' } },
      { id: 'gst', header: 'GST', cell: ({ row }) => <span className="erp-mono">{Number(row.original.gstPercent ?? 0).toFixed(0)}% ({formatInr(row.original.taxAmount ?? 0)})</span>, meta: { align: 'right' } },
      { accessorKey: 'lineTotal', header: 'Total (incl. GST)', cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(row.original.lineTotal ?? 0)}</span>, meta: { align: 'right' } },
      { accessorKey: 'quantity', header: 'Qty (+/-)', cell: ({ row }) => <span className={`erp-mono font-bold ${Number(row.original.quantity ?? 0) >= 0 ? 'erp-fg-success' : 'erp-fg-danger'}`}>{Number(row.original.quantity ?? 0) >= 0 ? '+' : ''}{Number(row.original.quantity ?? 0).toFixed(2)}</span>, meta: { align: 'right' } },
      { accessorKey: 'runningBalance', header: 'Balance', cell: ({ row }) => <span className="erp-mono font-bold">{row.original.runningBalance.toFixed(2)}</span>, meta: { align: 'right' } },
      { accessorKey: 'netProfit', header: 'Net Profit (ex-GST)', cell: ({ row }) => row.original.netProfit !== 0 ? <span className={`erp-mono font-bold ${row.original.netProfit >= 0 ? 'erp-fg-success' : 'erp-fg-danger'}`}>{formatInr(row.original.netProfit)}</span> : <span className="erp-fg-neutral">—</span>, meta: { align: 'right' } },
      { id: 'comms', header: 'Comms', cell: ({ row }) => Number(row.original.commCount ?? 0) > 0 ? <StatusBadge status={`${row.original.latestCommChannel || 'MSG'} (${row.original.commCount})`} tone="info" /> : <span className="erp-fg-neutral">—</span>, meta: { align: 'center' } },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => {
          const r = row.original;
          return (
            <ActionMenu items={[
              ...(r.reference ? [{ id: 'open', label: 'Go to Original Record', icon: 'link' as const, onSelect: () => openDeepLink({ moduleKey: r.entityType || r.type || 'SALE', reference: r.reference ?? '', source: 'Item Stock History' }) }] : []),
              { id: 'adj', label: 'Adjust Stock', icon: 'reconcile', onSelect: () => { if (item && onAdjust) { onClose(); onAdjust(item); } } },
            ]} />
          );
        },
        meta: { align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [safePage, item]
  );

  const exportXlsx = () => {
    const fileName = `Stock_History_${item?.itemCode ?? 'item'}.xlsx`;
    triggerXlsxDownload(
      fileName,
      'Stock History',
      ['Date', 'Activity', 'Document #', 'Godown', 'Party', 'Rate', 'Taxable', 'GST %', 'Tax Amt', 'Total', 'Qty', 'Running Balance', 'Net Profit'],
      filtered.map((r) => [r.timestamp || r.date, r.type, r.reference, r.warehouseName, r.partyName, r.rate ?? '', r.taxableAmount ?? 0, r.gstPercent ?? 0, r.taxAmount ?? 0, r.lineTotal ?? 0, r.quantity ?? 0, r.runningBalance, r.netProfit])
    );
    recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'EXCEL', moduleName: 'INVENTORY', fileName, status: 'COMPLETED' });
  };

  return (
    <ModalFrame
      open={Boolean(item)}
      size="workspace"
      title={`Stock History & P&L — ${item?.description ?? ''}`}
      subtitle={`${item?.itemCode ?? ''} • HSN ${item?.hsn || '—'} • ${item?.category || '—'} • Unit ${item?.unit || '—'} • Cost ${formatInr(item?.purchasePrice ?? 0)} • Sale ${formatInr(item?.sellingPrice ?? 0)}`}
      icon="audit"
      onClose={onClose}
    >
      <div className="space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <StatusBadge status={stockStatus} tone={stockStatus === 'IN STOCK' ? 'success' : stockStatus === 'LOW STOCK' ? 'warning' : 'danger'} />
          <div className="flex flex-wrap gap-1.5">
            {item ? <ErpButton size="sm" roleVariant="save" icon="sales" onClick={() => { onClose(); openDeepLink({ moduleKey: 'SALE_EDITOR', reference: item.itemCode, source: 'Item Stock History' }); }}>Create Sale</ErpButton> : null}
            {item ? <ErpButton size="sm" roleVariant="secondary" icon="purchase" onClick={() => { onClose(); openDeepLink({ moduleKey: 'PURCHASE_EDITOR', reference: item.itemCode, source: 'Item Stock History' }); }}>Create Purchase</ErpButton> : null}
            {item && onAdjust ? <ErpButton size="sm" roleVariant="warning" icon="reconcile" onClick={() => { onClose(); onAdjust(item); }}>Adjust Stock</ErpButton> : null}
            <ErpButton size="sm" roleVariant="export" icon="export" onClick={exportXlsx}>Export Excel</ErpButton>
          </div>
        </div>

        <KpiCardRow items={kpis} />

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex-1 min-w-48"><ErpInput placeholder="Search doc #, party, reason..." value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} /></div>
          <ErpSelect value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value); setPage(1); }}>
            <option value="">All Types</option>
            <option value="SALE">SALE</option>
            <option value="PURCHASE">PURCHASE</option>
            <option value="SALES RETURN">SALES RETURN</option>
            <option value="PURCHASE RETURN">PURCHASE RETURN</option>
            <option value="ADJUSTMENT">ADJUSTMENT</option>
            <option value="STOCK_TRANSFER">STOCK_TRANSFER</option>
          </ErpSelect>
          <ErpSelect value={godownFilter} onChange={(e) => { setGodownFilter(e.target.value); setPage(1); }}>
            <option value="">All Godowns</option>
            {warehouses.map((w) => <option key={w.id} value={w.warehouseName}>{w.warehouseName}</option>)}
          </ErpSelect>
          <ErpDatePicker value={fromDate} onChange={(v) => { setFromDate(v); setPage(1); }} />
          <ErpDatePicker value={toDate} onChange={(v) => { setToDate(v); setPage(1); }} />
          <ErpButton size="sm" roleVariant="secondary" icon="filter" onClick={() => { setSearch(''); setTypeFilter(''); setGodownFilter(''); setFromDate(threeMonthsAgoIso()); setToDate(todayBusinessIso()); setPage(1); }}>Reset</ErpButton>
          <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void historyQ.refetch()}>Refresh</ErpButton>
        </div>

        <ErpDataTable
          data={paged}
          columns={columns}
          isLoading={historyQ.isLoading}
          page={safePage}
          pageSize={pageSize}
          totalRows={filtered.length}
          onPageChange={setPage}
          unitLabel="movements"
          emptyMessage="No stock history movements match the filters."
        />
      </div>
    </ModalFrame>
  );
}
