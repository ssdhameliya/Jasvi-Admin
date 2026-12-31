import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ErpButton, ErpDatePicker, ErpSelect, StatusBadge } from '../../../components/erp/ErpControls';
import { ErpDataTable } from '../../../components/erp/ErpDataTable';
import { ExportMenu } from '../../../components/erp/ExportMenu';
import { KpiCardRow } from '../../../components/erp/KpiCardRow';
import { ModalFrame } from '../../../components/erp/dialogs/ErpModals';
import { apiRequest } from '../../../core/api/httpClient';
import type { ColumnarStatementDto, DrillDownResponseDto, ThreeTierStatementDto } from '../../../core/api/financeTypes';
import { formatBusinessDate, formatInr, resolveDatePreset, todayBusinessIso } from '../../../core/clock/businessClock';
import { triggerCsvDownload } from '../../../core/export/exportCsv';

type FsTab = 'PNL' | 'BS' | 'CASHFLOW' | 'RATIOS' | 'COLUMNAR';

export function FinancialStatementsView() {
  const [tab, setTab] = useState<FsTab>('PNL');
  const [engine, setEngine] = useState<'OPERATIONAL' | 'CANONICAL_GL'>('OPERATIONAL');
  const fy = resolveDatePreset('THIS_FY');
  const [fromDate, setFromDate] = useState(fy.from ?? '');
  const [toDate, setToDate] = useState(fy.to ?? todayBusinessIso());
  const [colStmt, setColStmt] = useState<'PNL' | 'BS'>('PNL');
  const [colGran, setColGran] = useState<'QUARTERLY' | 'MONTHLY' | 'YOY'>('QUARTERLY');
  const [drillCategory, setDrillCategory] = useState<string | null>(null);

  const threeTierQ = useQuery({
    queryKey: ['fin', 'three-tier', fromDate, toDate, engine],
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams({ engine });
      if (fromDate) p.set('fromDate', fromDate);
      if (toDate) p.set('toDate', toDate);
      return (await apiRequest<ThreeTierStatementDto>(`/api/financial/three-tier?${p.toString()}`, { signal })).data;
    },
  });

  const columnarQ = useQuery({
    queryKey: ['fin', 'columnar', colStmt, colGran, fromDate, toDate],
    enabled: tab === 'COLUMNAR',
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams({ statement: colStmt, granularity: colGran });
      if (fromDate) p.set('fromDate', fromDate);
      if (toDate) p.set('toDate', toDate);
      return (await apiRequest<ColumnarStatementDto>(`/api/financial-statements/columnar?${p.toString()}`, { signal })).data;
    },
  });

  const drillQ = useQuery({
    queryKey: ['fin', 'drill-down', drillCategory, fromDate, toDate],
    enabled: Boolean(drillCategory),
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams({ category: drillCategory ?? '' });
      if (fromDate) p.set('fromDate', fromDate);
      if (toDate) p.set('toDate', toDate);
      return (await apiRequest<DrillDownResponseDto>(`/api/financial/drill-down?${p.toString()}`, { signal })).data;
    },
  });

  const d = threeTierQ.data;
  const rev = Number(d?.pnl?.totalRevenue ?? d?.trading?.netSales ?? 0);
  const cogs = Number(d?.pnl?.costOfGoodsSold ?? d?.trading?.costOfGoodsSold ?? 0);
  const gp = Number(d?.pnl?.grossProfit ?? d?.trading?.grossProfit ?? 0);
  const np = Number(d?.pnl?.netProfit ?? 0);

  const pnlRows = useMemo(() => {
    const base = [
      { id: 't1', name: 'Gross Sales', code: 'TRADING', group: 'REVENUE', amount: Number(d?.trading?.grossSales ?? 0), cat: 'SALES' },
      { id: 't2', name: 'Less: Sales Returns', code: 'TRADING', group: 'REVENUE', amount: -Number(d?.trading?.salesReturns ?? 0), cat: 'SALES_RETURN' },
      { id: 't3', name: 'Net Operating Revenue', code: 'TRADING', group: 'TOTAL', amount: rev, cat: 'SALES' },
      { id: 't4', name: 'Opening Stock', code: 'COGS', group: 'COGS', amount: Number(d?.trading?.openingStock ?? 0), cat: 'OPENING_STOCK' },
      { id: 't5', name: 'Gross Purchases', code: 'COGS', group: 'COGS', amount: Number(d?.trading?.grossPurchases ?? 0), cat: 'PURCHASES' },
      { id: 't6', name: 'Less: Purchase Returns', code: 'COGS', group: 'COGS', amount: -Number(d?.trading?.purchaseReturns ?? 0), cat: 'PURCHASE_RETURN' },
      { id: 't7', name: 'Less: Closing Stock', code: 'COGS', group: 'COGS', amount: -Number(d?.trading?.closingStock ?? 0), cat: 'CLOSING_STOCK' },
      { id: 't8', name: 'Cost of Goods Sold (COGS)', code: 'COGS', group: 'TOTAL', amount: cogs, cat: 'COGS' },
      { id: 't9', name: 'Gross Profit C/F', code: 'TRADING', group: 'PROFIT', amount: gp, cat: '' },
      { id: 't10', name: 'Operating Overheads & Expenses', code: 'INDIRECT', group: 'EXPENSE', amount: Number(d?.pnl?.operatingExpenses ?? 0), cat: 'EXPENSES' },
      { id: 't11', name: 'NET OPERATING PROFIT / (LOSS)', code: 'FINAL', group: 'PROFIT', amount: np, cat: '' },
    ];
    return base;
  }, [d, rev, cogs, gp, np]);

  const bsRows = useMemo(() => [
    ...(d?.balanceSheet?.currentAssets ?? []).map((a, i) => ({ id: `ca-${i}`, name: a.accountName ?? '', code: a.accountCode ?? '', cat: 'CURRENT ASSET', bal: Number(a.amount ?? a.balance ?? 0), drill: 'DEBTORS' })),
    ...(d?.balanceSheet?.nonCurrentAssets ?? []).map((a, i) => ({ id: `nca-${i}`, name: a.accountName ?? '', code: a.accountCode ?? '', cat: 'FIXED ASSET', bal: Number(a.amount ?? a.balance ?? 0), drill: 'FIXED_ASSETS' })),
    ...(d?.balanceSheet?.currentLiabilities ?? []).map((a, i) => ({ id: `cl-${i}`, name: a.accountName ?? '', code: a.accountCode ?? '', cat: 'CURRENT LIABILITY', bal: Number(a.amount ?? a.balance ?? 0), drill: 'CREDITORS' })),
    ...(d?.balanceSheet?.nonCurrentLiabilities ?? []).map((a, i) => ({ id: `ncl-${i}`, name: a.accountName ?? '', code: a.accountCode ?? '', cat: 'LONG-TERM LIABILITY', bal: Number(a.amount ?? a.balance ?? 0), drill: 'BORROWINGS' })),
    ...(d?.balanceSheet?.equityAccounts ?? []).map((a, i) => ({ id: `eq-${i}`, name: a.accountName ?? '', code: a.accountCode ?? '', cat: 'EQUITY & CAPITAL', bal: Number(a.amount ?? a.balance ?? 0), drill: 'CAPITAL' })),
  ], [d]);

  const ratioRows = useMemo(() => {
    const r = d?.ratios;
    return [
      { id: '1', cls: 'Liquidity', metric: 'Current Ratio', val: (r?.currentRatio ?? 0).toFixed(2), bench: '1.50 – 2.50', status: (r?.currentRatio ?? 0) >= 1.5 ? 'HEALTHY' : 'WATCH' },
      { id: '2', cls: 'Liquidity', metric: 'Quick Ratio', val: (r?.quickRatio ?? 0).toFixed(2), bench: '>= 1.00', status: (r?.quickRatio ?? 0) >= 1 ? 'HEALTHY' : 'WATCH' },
      { id: '3', cls: 'Profitability', metric: 'Gross Margin %', val: `${(r?.grossMarginPct ?? 0).toFixed(1)}%`, bench: '>= 20%', status: (r?.grossMarginPct ?? 0) >= 20 ? 'HEALTHY' : 'WATCH' },
      { id: '4', cls: 'Profitability', metric: 'Net Margin %', val: `${(r?.netMarginPct ?? 0).toFixed(1)}%`, bench: '>= 10%', status: (r?.netMarginPct ?? 0) >= 10 ? 'HEALTHY' : 'WATCH' },
      { id: '5', cls: 'Profitability', metric: 'Return on Equity %', val: `${(r?.returnOnEquityPct ?? 0).toFixed(1)}%`, bench: '>= 15%', status: (r?.returnOnEquityPct ?? 0) >= 15 ? 'HEALTHY' : 'WATCH' },
      { id: '6', cls: 'Solvency', metric: 'Debt to Equity', val: (r?.debtToEquityRatio ?? 0).toFixed(2), bench: '<= 1.50', status: (r?.debtToEquityRatio ?? 0) <= 1.5 ? 'HEALTHY' : 'WATCH' },
      { id: '7', cls: 'Activity', metric: 'DSO (Days Sales)', val: `${(r?.dsoDays ?? 0).toFixed(0)} days`, bench: '<= 45 days', status: (r?.dsoDays ?? 0) <= 45 ? 'HEALTHY' : 'WATCH' },
      { id: '8', cls: 'Activity', metric: 'DPO (Days Payables)', val: `${(r?.dpoDays ?? 0).toFixed(0)} days`, bench: '30 – 60 days', status: 'INFO' },
      { id: '9', cls: 'Liquidity', metric: 'Working Capital', val: formatInr(r?.workingCapital ?? 0), bench: 'Positive', status: (r?.workingCapital ?? 0) >= 0 ? 'HEALTHY' : 'RISK' },
    ];
  }, [d]);

  const colLabels = useMemo(() => columnarQ.data?.periodLabels ?? [], [columnarQ.data]);
  const colCols = useMemo<ColumnDef<NonNullable<ColumnarStatementDto['rows']>[number] & { id: string }>[]>(() => [
    { accessorKey: 'accountCode', header: 'Code' },
    { accessorKey: 'accountName', header: 'Ledger Account' },
    { accessorKey: 'accountType', header: 'Type' },
    ...colLabels.map((lbl, idx) => ({
      id: `p-${idx}`,
      header: lbl,
      cell: ({ row }: { row: { original: NonNullable<ColumnarStatementDto['rows']>[number] } }) => <span className="erp-mono">{formatInr(row.original.periodValues?.[idx] ?? 0)}</span>,
      meta: { align: 'right' as const },
    })),
    { accessorKey: 'totalAmount', header: 'Total / Closing', cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(row.original.totalAmount ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'variancePct', header: 'Change %', cell: ({ row }) => <span className="erp-mono">{(row.original.variancePct ?? 0).toFixed(1)}%</span>, meta: { align: 'right' } },
  ], [colLabels]);

  const exportPnl = () => triggerCsvDownload('financial-statements-pnl.csv', ['Classification', 'Code', 'Group', 'Amount'], pnlRows.map((r) => [r.name, r.code, r.group, r.amount]));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2 items-center">
          <ErpSelect value={engine} onChange={(e) => setEngine(e.target.value as 'OPERATIONAL' | 'CANONICAL_GL')}>
            <option value="OPERATIONAL">Live Operational (Real-time)</option>
            <option value="CANONICAL_GL">Canonical General Ledger</option>
          </ErpSelect>
          <ErpDatePicker value={fromDate} onChange={setFromDate} />
          <ErpDatePicker value={toDate} onChange={setToDate} />
        </div>
        <ExportMenu onExportExcel={exportPnl} />
      </div>

      <KpiCardRow items={[
        { id: 'rev', label: 'Total Revenue', value: formatInr(rev), icon: 'sales', tone: 'success' },
        { id: 'cog', label: 'Cost of Sales / COGS', value: formatInr(cogs), icon: 'purchase', tone: 'orange' },
        { id: 'gp', label: 'Gross Profit', value: formatInr(gp), icon: 'statement', tone: 'primary', sublabel: `Margin: ${(d?.ratios?.grossMarginPct ?? 0).toFixed(1)}%` },
        { id: 'np', label: 'Net Profit / (Loss)', value: formatInr(np), icon: 'wallet', tone: 'purple', sublabel: `Net Margin: ${(d?.ratios?.netMarginPct ?? 0).toFixed(1)}%` },
      ]} />

      <div className="flex flex-wrap gap-1.5">
        {([
          ['PNL', 'Profit & Loss Statement'],
          ['BS', 'Balance Sheet'],
          ['CASHFLOW', 'Cash Flow Statement'],
          ['RATIOS', 'Executive Ratio Health'],
          ['COLUMNAR', 'Columnar Comparison'],
        ] as const).map(([k, lbl]) => (
          <ErpButton key={k} size="sm" roleVariant={tab === k ? 'primary' : 'ghost'} onClick={() => setTab(k)}>{lbl}</ErpButton>
        ))}
      </div>

      {tab === 'PNL' ? (
        <ErpDataTable
          data={pnlRows}
          columns={[
            { accessorKey: 'name', header: 'Account Name / Classification', cell: ({ row }) => <span className={row.original.group === 'TOTAL' || row.original.group === 'PROFIT' ? 'font-extrabold' : ''}>{row.original.name}</span> },
            { accessorKey: 'code', header: 'Account Code' },
            { accessorKey: 'group', header: 'Group', cell: ({ row }) => <StatusBadge status={row.original.group} tone={row.original.group === 'PROFIT' ? 'success' : 'info'} />, meta: { align: 'center' } },
            { accessorKey: 'amount', header: 'Amount (₹)', cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(row.original.amount)}</span>, meta: { align: 'right' } },
            { id: 'pct', header: 'Revenue %', cell: ({ row }) => <span className="erp-mono">{rev > 0 ? `${((row.original.amount / rev) * 100).toFixed(1)}%` : '—'}</span>, meta: { align: 'right' } },
          ]}
          onRowClick={(r) => { if (r.cat) setDrillCategory(r.cat); }}
        />
      ) : tab === 'BS' ? (
        <ErpDataTable
          data={bsRows}
          columns={[
            { accessorKey: 'name', header: 'Assets / Liabilities & Equity' },
            { accessorKey: 'code', header: 'Account Code' },
            { accessorKey: 'cat', header: 'Category', cell: ({ row }) => <StatusBadge status={row.original.cat} tone="indigo" />, meta: { align: 'center' } },
            { accessorKey: 'bal', header: 'Closing Balance (₹)', cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(row.original.bal)}</span>, meta: { align: 'right' } },
          ]}
          onRowClick={(r) => setDrillCategory(r.drill)}
        />
      ) : tab === 'CASHFLOW' ? (
        <ErpDataTable
          data={(d?.cashFlow?.lines ?? []).map((l, i) => ({
            id: i,
            classification: l.accountGroup ?? l.classification ?? '—',
            description: l.accountName ?? l.description ?? '—',
            amount: Number(l.amount ?? 0),
          }))}
          columns={[
            { accessorKey: 'classification', header: 'Classification' },
            { accessorKey: 'description', header: 'Description' },
            { accessorKey: 'amount', header: 'Amount (₹)', cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(row.original.amount)}</span>, meta: { align: 'right' } },
          ]}
        />
      ) : tab === 'RATIOS' ? (
        <ErpDataTable
          data={ratioRows}
          columns={[
            { accessorKey: 'cls', header: 'Classification' },
            { accessorKey: 'metric', header: 'Financial Metric / Ratio' },
            { accessorKey: 'val', header: 'Calculated Value', meta: { align: 'right' } },
            { accessorKey: 'bench', header: 'Industry Benchmark', meta: { align: 'center' } },
            { accessorKey: 'status', header: 'Health Assessment', cell: ({ row }) => <StatusBadge status={row.original.status} tone={row.original.status === 'HEALTHY' ? 'success' : row.original.status === 'RISK' ? 'danger' : 'warning'} />, meta: { align: 'center' } },
          ]}
        />
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <ErpSelect value={colStmt} onChange={(e) => setColStmt(e.target.value as 'PNL' | 'BS')}>
              <option value="PNL">Profit &amp; Loss</option>
              <option value="BS">Balance Sheet</option>
            </ErpSelect>
            <ErpSelect value={colGran} onChange={(e) => setColGran(e.target.value as 'QUARTERLY' | 'MONTHLY' | 'YOY')}>
              <option value="QUARTERLY">QUARTERLY</option>
              <option value="MONTHLY">MONTHLY</option>
              <option value="YOY">YOY</option>
            </ErpSelect>
          </div>
          <ErpDataTable
            data={(columnarQ.data?.rows ?? []).map((r, i) => ({ ...r, id: `${r.accountCode ?? i}-${i}` }))}
            columns={colCols}
          />
        </div>
      )}

      <ModalFrame open={Boolean(drillCategory)} size="xl" title={`Drill-Down — ${drillQ.data?.title ?? drillCategory ?? ''}`} subtitle={`${drillQ.data?.recordCount ?? 0} record(s) • Total ${formatInr(drillQ.data?.totalAmount ?? 0)}`} icon="view" onClose={() => setDrillCategory(null)}>
        <ErpDataTable
          data={(drillQ.data?.rows ?? []).map((r, i) => ({ ...r, id: r.id ?? i }))}
          columns={[
            { accessorKey: 'date', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.date) },
            { accessorKey: 'referenceNo', header: 'Voucher / Ref' },
            { accessorKey: 'partyOrAccount', header: 'Party / Account' },
            { accessorKey: 'categoryOrDescription', header: 'Description' },
            { accessorKey: 'taxableAmount', header: 'Taxable (₹)', cell: ({ row }) => formatInr(row.original.taxableAmount ?? 0), meta: { align: 'right' } },
            { accessorKey: 'taxAmount', header: 'Tax (₹)', cell: ({ row }) => formatInr(row.original.taxAmount ?? 0), meta: { align: 'right' } },
            { accessorKey: 'totalAmount', header: 'Total (₹)', cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(row.original.totalAmount ?? 0)}</span>, meta: { align: 'right' } },
          ]}
        />
      </ModalFrame>
    </div>
  );
}
