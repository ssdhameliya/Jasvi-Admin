import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ErpButton, ErpIcon, ErpPillTab, StatusBadge } from '../../../components/erp/ErpControls';
import { ErpDataTable } from '../../../components/erp/ErpDataTable';
import { KpiCardRow, type KpiCardItem } from '../../../components/erp/KpiCardRow';
import { ModalFrame } from '../../../components/erp/dialogs/ErpModals';
import { apiRequest } from '../../../core/api/httpClient';
import { formatBusinessDate, formatBusinessDateTime, formatInr } from '../../../core/clock/businessClock';
import { useDeepLink } from '../../../core/navigation/deepLinkRouter';

interface PostingFlowVoucherLine {
  accountCode?: string;
  accountName?: string;
  debitAmount?: number;
  creditAmount?: number;
  narration?: string;
}

interface PostingFlowInventoryLine {
  itemCode?: string;
  description?: string;
  movementType?: string;
  quantity?: number;
  unit?: string;
  unitCost?: number;
  grossRate?: number;
  discountPercent?: number;
  discountAmount?: number;
  totalValuation?: number;
  stockBefore?: number | null;
  stockAfter?: number | null;
  sellingRate?: number;
  lineRevenue?: number;
  lineProfit?: number;
  profitMarginPercent?: number;
}

interface PostingFlowGstImpact {
  returnForm?: string;
  tableSection?: string;
  taxableAmount?: number;
  cgstAmount?: number;
  sgstAmount?: number;
  igstAmount?: number;
  totalTax?: number;
  statutoryRule?: string;
}

export interface PostingFlowResponse {
  documentType?: string;
  documentNo?: string;
  documentDate?: string;
  partyName?: string;
  partyGstin?: string;
  totalAmount?: number;
  postingProfile?: string;
  summaryDescription?: string;
  journalVoucherNo?: string;
  journalLines?: PostingFlowVoucherLine[];
  totalDebit?: number;
  totalCredit?: number;
  isBalanced?: boolean;
  inventoryMovements?: PostingFlowInventoryLine[];
  gstImpact?: PostingFlowGstImpact | null;
  totalTaxableRevenue?: number;
  totalInventoryCost?: number;
  totalOrderProfit?: number;
  orderProfitMarginPercent?: number;
  totalDiscount?: number;
  postedAt?: string;
  postedBy?: string;
  triggerEvent?: string;
  referenceNo?: string;
  paymentStatus?: string;
  paidAmount?: number;
}

type FlowTab = 'GL' | 'INVENTORY' | 'GST';

/**
 * 1:1 Web port of Jasvi-Desktop PostingFlowDialog.java (3 tabs, 5-phase dynamic stepper,
 * 7 semantic KPIs, full 14-col inventory margin drill-down, Party Settlement badge & deep links).
 */
export function PostingFlowModal({
  open,
  docType,
  docNo,
  onClose,
}: {
  open: boolean;
  docType: string;
  docNo: string;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<FlowTab>('GL');
  const { openDeepLink } = useDeepLink();

  const flowQ = useQuery({
    queryKey: ['accounting', 'posting-flow', docType, docNo],
    enabled: open && Boolean(docNo),
    queryFn: async ({ signal }) =>
      (
        await apiRequest<PostingFlowResponse>(
          `/api/accounting/posting-flow?docType=${encodeURIComponent(docType)}&docNo=${encodeURIComponent(docNo)}`,
          { signal }
        )
      ).data,
  });

  const data = flowQ.data;
  const journalRows = (data?.journalLines ?? []).map((l, idx) => ({ ...l, id: `${l.accountCode ?? idx}-${idx}` }));
  const invRows = (data?.inventoryMovements ?? []).map((l, idx) => ({ ...l, id: `${l.itemCode ?? idx}-${idx}` }));

  const totalAmt = Number(data?.totalAmount ?? 0);
  const paidAmt = Number(data?.paidAmount ?? 0);
  const dueAmt = Math.max(0, totalAmt - paidAmt);
  const psUpper = (data?.paymentStatus ?? '').toUpperCase();
  const settledLabel = psUpper.includes('PAID') && dueAmt <= 0.01
    ? 'Settled'
    : paidAmt > 0.01
    ? `Partial (Due ${formatInr(dueAmt)})`
    : dueAmt > 0.01
    ? `Unpaid (Due ${formatInr(dueAmt)})`
    : data?.paymentStatus || '—';
  const settledTone = psUpper.includes('PAID') && dueAmt <= 0.01 ? 'success' : paidAmt > 0.01 ? 'warning' : 'danger';

  const kpis: KpiCardItem[] = [
    { id: 'tot', label: 'Document Total', value: formatInr(totalAmt), icon: 'amount', tone: 'primary' },
    { id: 'rev', label: 'Taxable Revenue', value: formatInr(data?.totalTaxableRevenue ?? 0), icon: 'sales', tone: 'purple' },
    { id: 'cogs', label: 'Total Cost (COGS)', value: formatInr(data?.totalInventoryCost ?? 0), icon: 'item', tone: 'orange' },
    { id: 'disc', label: 'Order Discount', value: formatInr(data?.totalDiscount ?? 0), icon: 'tag', tone: 'warning' },
    { id: 'prof', label: 'Total Order Profit', value: formatInr(data?.totalOrderProfit ?? 0), icon: 'statement', tone: Number(data?.totalOrderProfit ?? 0) >= 0 ? 'success' : 'danger' },
    { id: 'marg', label: 'Gross Margin', value: `${Number(data?.orderProfitMarginPercent ?? 0).toFixed(1)}%`, icon: 'tax', tone: 'info' },
    { id: 'bal', label: 'Ledger Integrity', value: data ? (data.isBalanced ? 'BALANCED' : 'UNBALANCED') : '—', icon: 'approve', tone: data?.isBalanced ? 'success' : 'danger' },
  ];

  const journalCols: ColumnDef<PostingFlowVoucherLine & { id: string }>[] = [
    {
      accessorKey: 'accountCode',
      header: 'Code',
      cell: ({ row }) => {
        const code = row.original.accountCode;
        return code ? (
          <ErpButton
            size="sm"
            roleVariant="ghost"
            onClick={() => { openDeepLink({ moduleKey: 'ACCOUNT_LEDGER', reference: code, source: 'Posting Flow' }); onClose(); }}
          >
            <span className="erp-mono erp-fg-primary font-bold">{code}</span>
          </ErpButton>
        ) : '—';
      },
    },
    { accessorKey: 'accountName', header: 'Account Name', cell: ({ row }) => <span className="font-semibold">{row.original.accountName || '—'}</span> },
    { accessorKey: 'debitAmount', header: 'Debit (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-primary">{Number(row.original.debitAmount ?? 0) > 0 ? formatInr(row.original.debitAmount ?? 0) : '—'}</span>, meta: { align: 'right' } },
    { accessorKey: 'creditAmount', header: 'Credit (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-success">{Number(row.original.creditAmount ?? 0) > 0 ? formatInr(row.original.creditAmount ?? 0) : '—'}</span>, meta: { align: 'right' } },
    { accessorKey: 'narration', header: 'Narration', cell: ({ row }) => <span className="text-xs erp-fg-neutral">{row.original.narration || '—'}</span> },
  ];

  const invCols: ColumnDef<PostingFlowInventoryLine & { id: string }>[] = [
    { accessorKey: 'itemCode', header: 'Item Code', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.itemCode}</span> },
    { accessorKey: 'description', header: 'Description' },
    {
      accessorKey: 'movementType',
      header: 'Direction',
      cell: ({ row }) => {
        const mt = (row.original.movementType || 'OUT').toUpperCase();
        return <StatusBadge status={mt} tone={mt.includes('IN') ? 'success' : 'warning'} />;
      },
      meta: { align: 'center' },
    },
    { accessorKey: 'stockBefore', header: 'Before', cell: ({ row }) => <span className="erp-mono">{row.original.stockBefore !== null && row.original.stockBefore !== undefined ? `${row.original.stockBefore} ${row.original.unit ?? ''}`.trim() : '—'}</span>, meta: { align: 'right' } },
    {
      accessorKey: 'quantity',
      header: 'Order Qty',
      cell: ({ row }) => {
        const mt = (row.original.movementType || 'OUT').toUpperCase();
        const sign = mt.includes('IN') ? '+' : '-';
        return <span className="erp-mono font-semibold">{sign}{row.original.quantity ?? 0} {row.original.unit ?? ''}</span>;
      },
      meta: { align: 'right' },
    },
    { accessorKey: 'stockAfter', header: 'After', cell: ({ row }) => <span className="erp-mono">{row.original.stockAfter !== null && row.original.stockAfter !== undefined ? `${row.original.stockAfter} ${row.original.unit ?? ''}`.trim() : '—'}</span>, meta: { align: 'right' } },
    { accessorKey: 'unitCost', header: 'Unit Cost', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.unitCost ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'grossRate', header: 'List Rate', cell: ({ row }) => <span className="erp-mono">{row.original.grossRate !== undefined ? formatInr(row.original.grossRate) : '—'}</span>, meta: { align: 'right' } },
    {
      id: 'discount',
      header: 'Discount',
      cell: ({ row }) => {
        const pct = Number(row.original.discountPercent ?? 0);
        const amt = Number(row.original.discountAmount ?? 0);
        return <span className="erp-mono">{amt > 0 ? `${formatInr(amt)}${pct > 0 ? ` (${pct.toFixed(1)}%)` : ''}` : pct > 0 ? `${pct.toFixed(1)}%` : '—'}</span>;
      },
      meta: { align: 'right' },
    },
    { accessorKey: 'sellingRate', header: 'Net Rate', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.sellingRate ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'totalValuation', header: 'Cost Delta', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.totalValuation ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'lineRevenue', header: 'Line Revenue', cell: ({ row }) => <span className="erp-mono erp-fg-primary">{formatInr(row.original.lineRevenue ?? 0)}</span>, meta: { align: 'right' } },
    {
      accessorKey: 'lineProfit',
      header: 'Item Profit',
      cell: ({ row }) => {
        const prof = Number(row.original.lineProfit ?? 0);
        return <span className={`erp-mono font-bold ${prof < 0 ? 'erp-fg-danger' : prof > 0 ? 'erp-fg-success' : 'erp-fg-info'}`}>{formatInr(prof)}</span>;
      },
      meta: { align: 'right' },
    },
    { accessorKey: 'profitMarginPercent', header: 'Margin (%)', cell: ({ row }) => <span className="erp-mono">{Number(row.original.profitMarginPercent ?? 0).toFixed(1)}%</span>, meta: { align: 'right' } },
  ];

  const gst = data?.gstImpact;

  return (
    <ModalFrame
      open={open}
      size="workspace"
      icon="ledger"
      title={`Posting Flow & Accounting Drill-Down — ${docNo}`}
      subtitle={data ? `${data.documentType ?? docType} • ${data.partyName ?? '—'} ${data.partyGstin ? `(${data.partyGstin})` : ''} • ${formatBusinessDate(data.documentDate)}` : `${docType} • Loading live ledger state...`}
      onClose={onClose}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2 w-full">
          <div className="flex flex-wrap items-center gap-2 text-xs erp-fg-neutral">
            {data?.postedAt ? <span>Posted {formatBusinessDateTime(data.postedAt)} by {data.postedBy ?? 'SYSTEM'}</span> : null}
            {data?.postingProfile ? <StatusBadge status={data.postingProfile} tone="purple" /> : null}
          </div>
          <div className="flex flex-wrap gap-2">
            {data?.referenceNo ? (
              <ErpButton roleVariant="secondary" size="sm" icon="link" onClick={() => { openDeepLink({ reference: data.referenceNo, source: 'Posting Flow' }); onClose(); }}>
                Open Ref ({data.referenceNo})
              </ErpButton>
            ) : null}
            {data?.journalVoucherNo ? (
              <ErpButton roleVariant="secondary" size="sm" icon="ledger" onClick={() => { openDeepLink({ moduleKey: 'JOURNAL', reference: data.journalVoucherNo, source: 'Posting Flow' }); onClose(); }}>
                Open JV ({data.journalVoucherNo})
              </ErpButton>
            ) : null}
            <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void flowQ.refetch()}>Refresh</ErpButton>
            <ErpButton roleVariant="ghost" size="sm" onClick={onClose}>Close</ErpButton>
          </div>
        </div>
      }
    >
      {flowQ.isLoading ? <p className="text-xs erp-fg-neutral m-0">Loading live posting flow from General Ledger...</p> : null}
      {flowQ.isError ? <div className="erp-card p-3 erp-tone-danger text-xs font-semibold">Failed to load posting flow: {flowQ.error instanceof Error ? flowQ.error.message : 'Error'}</div> : null}

      {data ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 text-xs">
            <div className="erp-card p-2.5 space-y-1">
              <div className="erp-fg-info font-bold">1. Deal Origin</div>
              <div className="erp-mono font-semibold">{data.referenceNo || data.triggerEvent || 'Direct'}</div>
            </div>
            <div className="erp-card p-2.5 space-y-1">
              <div className="erp-fg-primary font-bold">2. Document</div>
              <div className="erp-mono font-semibold">{data.documentNo}</div>
            </div>
            <div className="erp-card p-2.5 space-y-1">
              <div className="erp-fg-warning font-bold">3. Inventory</div>
              <div className="font-semibold">{invRows.length} movement(s)</div>
            </div>
            <div className="erp-card p-2.5 space-y-1">
              <div className={`erp-fg-${settledTone} font-bold`}>4. Settlement</div>
              <div className="font-semibold">{settledLabel}</div>
            </div>
            <div className="erp-card p-2.5 space-y-1">
              <div className="erp-fg-purple font-bold">5. GL &amp; GST</div>
              <div className="erp-mono font-semibold">{data.journalVoucherNo || 'No JV'}</div>
            </div>
          </div>

          <KpiCardRow items={kpis} />

          {data.summaryDescription ? <div className="erp-card p-3 text-xs erp-fg-neutral">{data.summaryDescription}</div> : null}

          <div className="flex flex-wrap gap-2" role="tablist">
            <ErpPillTab active={tab === 'GL'} tone="primary" icon="ledger" onClick={() => setTab('GL')}>
              Double-Entry Journal ({journalRows.length})
            </ErpPillTab>
            <ErpPillTab active={tab === 'INVENTORY'} tone="warning" icon="inventory" onClick={() => setTab('INVENTORY')}>
              Inventory Movement &amp; Margin ({invRows.length})
            </ErpPillTab>
            <ErpPillTab active={tab === 'GST'} tone="purple" icon="tax" onClick={() => setTab('GST')}>
              Statutory GST Impact
            </ErpPillTab>
          </div>

          {tab === 'GL' ? (
            <section className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-sm"><ErpIcon name="ledger" size={15} /> Double-Entry General Ledger Voucher</div>
                <div className="flex flex-wrap gap-1.5 items-center">
                  {data.journalVoucherNo ? <StatusBadge status={data.journalVoucherNo} tone="indigo" /> : null}
                  <StatusBadge status={data.isBalanced ? 'BALANCED' : 'UNBALANCED'} tone={data.isBalanced ? 'success' : 'danger'} />
                  <StatusBadge status={`Party Settlement: ${settledLabel}`} tone={settledTone} />
                </div>
              </div>
              <ErpDataTable
                data={journalRows}
                columns={journalCols}
                footerTotals={{
                  accountName: 'Totals',
                  debitAmount: <span className="erp-mono erp-fg-primary">{formatInr(data.totalDebit ?? 0)}</span>,
                  creditAmount: <span className="erp-mono erp-fg-success">{formatInr(data.totalCredit ?? 0)}</span>,
                }}
                emptyMessage="No journal voucher lines posted for this document."
              />
            </section>
          ) : tab === 'INVENTORY' ? (
            <section className="space-y-2">
              <div className="flex items-center gap-2 font-bold text-sm"><ErpIcon name="inventory" size={15} /> Inventory &amp; Stock Movements</div>
              <ErpDataTable data={invRows} columns={invCols} emptyMessage="No inventory movements recorded for this document." />
            </section>
          ) : gst ? (
            <section className="erp-card p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-sm flex items-center gap-1.5"><ErpIcon name="tax" size={15} /> Statutory GST Impact</span>
                <StatusBadge status={`${gst.returnForm ?? 'GST'} • ${gst.tableSection ?? ''}`} tone="warning" />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div className="erp-card p-2.5"><div className="erp-fg-neutral">Taxable</div><strong className="erp-mono">{formatInr(gst.taxableAmount ?? 0)}</strong></div>
                <div className="erp-card p-2.5"><div className="erp-fg-neutral">CGST</div><strong className="erp-mono">{formatInr(gst.cgstAmount ?? 0)}</strong></div>
                <div className="erp-card p-2.5"><div className="erp-fg-neutral">SGST</div><strong className="erp-mono">{formatInr(gst.sgstAmount ?? 0)}</strong></div>
                <div className="erp-card p-2.5"><div className="erp-fg-neutral">IGST</div><strong className="erp-mono">{formatInr(gst.igstAmount ?? 0)}</strong></div>
                <div className="erp-card p-2.5"><div className="erp-fg-neutral">Total Tax</div><strong className="erp-mono erp-fg-warning">{formatInr(gst.totalTax ?? 0)}</strong></div>
              </div>
              {gst.statutoryRule ? <div className="erp-fg-neutral pt-1">{gst.statutoryRule}</div> : null}
            </section>
          ) : (
            <div className="erp-card p-4 text-xs erp-fg-neutral">No statutory GST impact recorded for this document.</div>
          )}
        </div>
      ) : null}
    </ModalFrame>
  );
}
