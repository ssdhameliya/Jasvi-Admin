import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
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
import { PostingFlowModal } from '../../sales/components/PostingFlowModal';
import { apiRequest } from '../../../core/api/httpClient';
import type { GodownTransactionDto, WarehouseSummaryDto } from '../../../core/api/inventoryTypes';
import { formatBusinessDateTime, formatInr } from '../../../core/clock/businessClock';
import { triggerXlsxDownload } from '../../../core/export/exportCsv';
import { recordDownloadTransfer } from '../../../core/export/exportRegister';
import { useDeepLink } from '../../../core/navigation/deepLinkRouter';

export function GodownInspectionModal({
  warehouse,
  onClose,
}: {
  warehouse: WarehouseSummaryDto | null;
  onClose: () => void;
}) {
  const { openDeepLink } = useDeepLink();
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [postingDoc, setPostingDoc] = useState<{ type: string; no: string } | null>(null);

  const txQ = useQuery({
    queryKey: ['inventory', 'godowns', warehouse?.warehouseId, 'transactions', fromDate, toDate],
    enabled: Boolean(warehouse?.warehouseId),
    queryFn: async ({ signal }) => {
      const qs = new URLSearchParams();
      if (fromDate) qs.set('from', fromDate);
      if (toDate) qs.set('to', toDate);
      const url = `/api/inventory/godowns/${warehouse?.warehouseId}/transactions${qs.toString() ? `?${qs.toString()}` : ''}`;
      return (await apiRequest<GodownTransactionDto[]>(url, { signal })).data ?? [];
    },
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (txQ.data ?? []).filter((t) => {
      if (typeFilter && (t.type ?? '').toUpperCase() !== typeFilter) return false;
      return !q || `${t.referenceNo ?? ''} ${t.itemCode ?? ''} ${t.itemName ?? ''} ${t.partyName ?? ''} ${t.partyGstin ?? ''}`.toLowerCase().includes(q);
    });
  }, [txQ.data, search, typeFilter]);

  const netFlow = filtered.reduce((s, t) => s + Number(t.quantity ?? 0), 0);
  const kpis: KpiCardItem[] = [
    { id: 'oh', label: 'On-Hand Stock', value: Number(warehouse?.totalQty ?? 0).toFixed(2), pill: `${warehouse?.itemCount ?? 0} SKUs`, pillTone: 'primary', icon: 'warehouse', tone: 'primary' },
    { id: 'val', label: 'Stock Valuation', value: formatInr(Number(warehouse?.totalValue ?? 0)), pill: 'Value', pillTone: 'purple', icon: 'amount', tone: 'purple' },
    { id: 'tx', label: 'Godown Transactions', value: String(filtered.length), pill: 'Txns', pillTone: 'indigo', icon: 'audit', tone: 'indigo' },
    { id: 'nf', label: 'Net Flow', value: `${netFlow >= 0 ? '+' : ''}${netFlow.toFixed(2)}`, pill: 'Flow', pillTone: netFlow >= 0 ? 'success' : 'danger', icon: 'refresh', tone: netFlow >= 0 ? 'success' : 'danger' },
    { id: 'la', label: 'Last Activity', value: warehouse?.lastActivity ? formatBusinessDateTime(warehouse.lastActivity) : '—', pill: 'Latest', pillTone: 'orange', icon: 'calendar', tone: 'orange' },
  ];

  const exportXlsx = () => {
    const fileName = `Godown_Transactions_${warehouse?.warehouseCode ?? 'WH'}.xlsx`;
    triggerXlsxDownload(
      fileName,
      'Transactions',
      ['Date & Time', 'Type', 'Doc / Ref #', 'Item Code', 'Item Name', 'Party', 'GSTIN', 'Qty', 'Rate', 'Total', 'User', 'Status'],
      filtered.map((t) => [t.timestamp || t.date, t.type, t.referenceNo, t.itemCode, t.itemName, t.partyName, t.partyGstin, t.quantity, t.rate, t.lineTotal, t.userName, t.status])
    );
    recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'EXCEL', moduleName: 'INVENTORY', fileName, status: 'COMPLETED' });
  };

  return (
    <ModalFrame
      open={Boolean(warehouse)}
      size="workspace"
      title={`Godown Inspection — ${warehouse?.warehouseName ?? ''}`}
      subtitle={`${warehouse?.warehouseCode ?? ''} • ${warehouse?.location || 'Location not specified'}`}
      icon="warehouse"
      onClose={onClose}
    >
      <div className="space-y-3 text-xs">
        <KpiCardRow items={kpis} />
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex-1 min-w-48"><ErpInput placeholder="Search ref #, item, party, GSTIN..." value={search} onChange={(e) => setSearch(e.target.value)} /></div>
          <ErpSelect value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
            <option value="">All Types</option>
            <option value="SALE">SALE</option>
            <option value="PURCHASE">PURCHASE</option>
            <option value="SALES_RETURN">SALES_RETURN</option>
            <option value="PURCHASE_RETURN">PURCHASE_RETURN</option>
            <option value="STOCK_TRANSFER">STOCK_TRANSFER</option>
            <option value="ADJUSTMENT">ADJUSTMENT</option>
            <option value="MFG_JOURNAL">MFG_JOURNAL</option>
          </ErpSelect>
          <ErpDatePicker value={fromDate} onChange={setFromDate} />
          <ErpDatePicker value={toDate} onChange={setToDate} />
          <ErpButton size="sm" roleVariant="secondary" icon="filter" onClick={() => { setSearch(''); setTypeFilter(''); setFromDate(''); setToDate(''); }}>Reset</ErpButton>
          <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void txQ.refetch()}>Refresh</ErpButton>
          <ErpButton size="sm" roleVariant="export" icon="export" onClick={exportXlsx}>Export Excel</ErpButton>
        </div>

        <ErpDataTable
          data={filtered.map((t, i) => ({ ...t, id: i }))}
          isLoading={txQ.isLoading}
          columns={[
            { id: 'dt', header: 'Date & Time', cell: ({ row }) => formatBusinessDateTime(row.original.timestamp || row.original.date) },
            { accessorKey: 'type', header: 'Type', cell: ({ row }) => <StatusBadge status={row.original.type || 'TXN'} tone="info" /> },
            { accessorKey: 'referenceNo', header: 'Doc / Ref #', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.referenceNo || '—'}</span> },
            { id: 'item', header: 'Item & Unit', cell: ({ row }) => <span>{row.original.itemCode} {row.original.itemName ? `• ${row.original.itemName}` : ''} {row.original.unit ? `(${row.original.unit})` : ''}</span> },
            { accessorKey: 'partyName', header: 'Customer / Supplier', cell: ({ row }) => row.original.partyName || '—' },
            { accessorKey: 'partyGstin', header: 'GSTIN', cell: ({ row }) => <span className="erp-mono">{row.original.partyGstin || '—'}</span> },
            { accessorKey: 'quantity', header: 'Qty (+/-)', cell: ({ row }) => <span className={`erp-mono font-bold ${Number(row.original.quantity ?? 0) >= 0 ? 'erp-fg-success' : 'erp-fg-danger'}`}>{Number(row.original.quantity ?? 0) >= 0 ? '+' : ''}{Number(row.original.quantity ?? 0).toFixed(2)}</span>, meta: { align: 'right' } },
            { accessorKey: 'rate', header: 'Rate (Ex-GST)', cell: ({ row }) => row.original.rate != null ? formatInr(row.original.rate) : '—', meta: { align: 'right' } },
            { accessorKey: 'lineTotal', header: 'Total (₹)', cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(Number(row.original.lineTotal ?? 0))}</span>, meta: { align: 'right' } },
            { accessorKey: 'userName', header: 'User', cell: ({ row }) => row.original.userName || '—' },
            { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status || 'POSTED'} tone="success" /> },
            {
              id: 'actions',
              header: 'Actions',
              cell: ({ row }) => {
                const t = row.original;
                return (
                  <ActionMenu items={[
                    ...(t.referenceNo ? [{ id: 'flow', label: 'View Posting Flow', icon: 'ledger' as const, onSelect: () => setPostingDoc({ type: t.entityType || t.type || 'SALE', no: t.referenceNo ?? '' }) }] : []),
                    ...(t.referenceNo ? [{ id: 'open', label: 'Open Original Document', icon: 'link' as const, onSelect: () => { onClose(); openDeepLink({ moduleKey: t.entityType || t.type || 'SALE', reference: t.referenceNo ?? '', source: 'Godown Inspection' }); } }] : []),
                  ]} />
                );
              },
              meta: { align: 'center' },
            },
          ]}
          emptyMessage="No transactions for this godown."
        />
      </div>
      {postingDoc ? <PostingFlowModal open docType={postingDoc.type} docNo={postingDoc.no} onClose={() => setPostingDoc(null)} /> : null}
    </ModalFrame>
  );
}
