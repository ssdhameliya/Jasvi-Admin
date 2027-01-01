import { useEffect, useMemo, useState } from 'react';
import { useDeepLink } from '../../../core/navigation/deepLinkRouter';
import { useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ErpButton, ErpDatePicker, ErpInput, ErpSelect, StatusBadge } from '../../../components/erp/ErpControls';
import { ErpDataTable } from '../../../components/erp/ErpDataTable';
import { ExportMenu } from '../../../components/erp/ExportMenu';
import { KpiCardRow } from '../../../components/erp/KpiCardRow';
import { ModalFrame } from '../../../components/erp/dialogs/ErpModals';
import { apiRequest } from '../../../core/api/httpClient';
import type { ColumnarStatementDto, DrillDownResponseDto, ThreeTierStatementDto } from '../../../core/api/financeTypes';
import { formatBusinessDate, formatInr, resolveDatePreset, todayBusinessIso } from '../../../core/clock/businessClock';
import { triggerCsvDownload, triggerMultiSheetXlsxDownload, triggerXlsxDownload } from '../../../core/export/exportCsv';
import { openPrintableRegisterPdf } from '../../../core/export/exportRegister';
import { useAuth } from '../../../core/auth/permissions';
import { useSettings } from '../../../core/settings/settingsStore';

type FsTab = 'PNL' | 'BS' | 'CASHFLOW' | 'RATIOS' | 'COLUMNAR';

const GL_DRILL_CATEGORIES = new Set(['GST', 'FIXED_ASSETS', 'BORROWINGS', 'CAPITAL', 'EQUITY', 'CASH_BANK', 'INVENTORY']);

function mapBsDrillCategory(accountName: string, accountCode: string, group: string): string {
  const hay = `${accountName} ${accountCode}`.toUpperCase();
  if (hay.includes('CASH') || hay.includes('BANK') || accountCode.startsWith('10')) return 'CASH_BANK';
  if (hay.includes('INVENT') || hay.includes('STOCK') || accountCode.startsWith('12')) return 'INVENTORY';
  if (hay.includes('GST') || hay.includes('CGST') || hay.includes('SGST') || hay.includes('IGST') || hay.includes('TAX')) return 'GST';
  if (group === 'CURRENT ASSET') return 'DEBTORS';
  if (group === 'FIXED ASSET') return 'FIXED_ASSETS';
  if (group === 'CURRENT LIABILITY') return 'CREDITORS';
  if (group === 'LONG-TERM LIABILITY') return 'BORROWINGS';
  return 'CAPITAL';
}

export function FinancialStatementsView() {
  const [tab, setTab] = useState<FsTab>('PNL');
  const [engine, setEngine] = useState<'OPERATIONAL' | 'CANONICAL_GL'>('OPERATIONAL');
  const fy = resolveDatePreset('THIS_FY');
  const [fromDate, setFromDate] = useState(fy.from ?? '');
  const [toDate, setToDate] = useState(fy.to ?? todayBusinessIso());
  const [comparePrior, setComparePrior] = useState(false);
  const [pnlSearch, setPnlSearch] = useState('');
  const [bsSearch, setBsSearch] = useState('');
  const [colStmt, setColStmt] = useState<'PNL' | 'BS'>('PNL');
  const [colGran, setColGran] = useState<'QUARTERLY' | 'MONTHLY' | 'YOY'>('QUARTERLY');
  const [drillCategory, setDrillCategory] = useState<string | null>(null);
  const { state: settings } = useSettings();
  const { isAdmin, hasPermission } = useAuth();
  const { pending, consumeForView } = useDeepLink();
  const canExport = isAdmin || hasPermission('FINANCIAL_STATEMENTS.EXPORT');

  useEffect(() => {
    const dl = consumeForView('financial-statements');
    if (!dl?.reference) return;
    setPnlSearch(dl.reference);
    setBsSearch(dl.reference);
  }, [pending, consumeForView]);

  const threeTierQ = useQuery({
    queryKey: ['fin', 'three-tier', fromDate, toDate, engine, comparePrior],
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams({ engine });
      if (fromDate) p.set('fromDate', fromDate);
      if (toDate) p.set('toDate', toDate);
      if (comparePrior) p.set('compare', 'true');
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
    const revAccts = (d?.pnl?.revenueAccounts ?? []).map((a, i) => ({
      id: `ra-${i}`,
      name: `  ↳ ${a.accountName ?? ''}`,
      code: a.accountCode ?? '',
      group: 'REVENUE',
      amount: Number(a.amount ?? 0),
      cat: 'SALES',
    }));
    const cogsAccts = (d?.pnl?.cogsAccounts ?? []).map((a, i) => ({
      id: `ca-${i}`,
      name: `  ↳ ${a.accountName ?? ''}`,
      code: a.accountCode ?? '',
      group: 'COGS',
      amount: Number(a.amount ?? 0),
      cat: 'COGS',
    }));
    const expAccts = (d?.pnl?.expenseAccounts ?? []).map((a, i) => ({
      id: `ea-${i}`,
      name: `  ↳ ${a.accountName ?? ''}`,
      code: a.accountCode ?? '',
      group: 'EXPENSE',
      amount: Number(a.amount ?? 0),
      cat: 'EXPENSES',
    }));

    const base = [
      { id: 't1', name: 'Gross Sales', code: 'TRADING', group: 'REVENUE', amount: Number(d?.trading?.grossSales ?? 0), cat: 'SALES' },
      { id: 't2', name: 'Less: Sales Returns', code: 'TRADING', group: 'REVENUE', amount: -Number(d?.trading?.salesReturns ?? 0), cat: 'SALES_RETURN' },
      ...revAccts,
      { id: 't3', name: 'Net Operating Revenue', code: 'TRADING', group: 'TOTAL', amount: rev, cat: 'SALES' },
      { id: 't4', name: 'Opening Stock', code: 'COGS', group: 'COGS', amount: Number(d?.trading?.openingStock ?? 0), cat: 'OPENING_STOCK' },
      { id: 't5', name: 'Gross Purchases', code: 'COGS', group: 'COGS', amount: Number(d?.trading?.grossPurchases ?? 0), cat: 'PURCHASES' },
      { id: 't6', name: 'Less: Purchase Returns', code: 'COGS', group: 'COGS', amount: -Number(d?.trading?.purchaseReturns ?? 0), cat: 'PURCHASE_RETURN' },
      { id: 't7', name: 'Less: Closing Stock', code: 'COGS', group: 'COGS', amount: -Number(d?.trading?.closingStock ?? 0), cat: 'CLOSING_STOCK' },
      ...cogsAccts,
      { id: 't8', name: 'Cost of Goods Sold (COGS)', code: 'COGS', group: 'TOTAL', amount: cogs, cat: 'COGS' },
      { id: 't9', name: 'Gross Profit C/F', code: 'TRADING', group: 'PROFIT', amount: gp, cat: '' },
      ...expAccts,
      { id: 't10', name: 'Operating Overheads & Expenses', code: 'INDIRECT', group: 'TOTAL', amount: Number(d?.pnl?.operatingExpenses ?? 0), cat: 'EXPENSES' },
      { id: 't11', name: 'NET OPERATING PROFIT / (LOSS)', code: 'FINAL', group: 'PROFIT', amount: np, cat: '' },
    ];
    const q = pnlSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter((r) => `${r.name} ${r.code} ${r.group}`.toLowerCase().includes(q));
  }, [d, rev, cogs, gp, np, pnlSearch]);

  const bsRows = useMemo(() => {
    const all = [
      ...(d?.balanceSheet?.currentAssets ?? []).map((a, i) => ({ id: `ca-${i}`, name: a.accountName ?? '', code: a.accountCode ?? '', cat: 'CURRENT ASSET', bal: Number(a.amount ?? a.balance ?? 0), drill: mapBsDrillCategory(a.accountName ?? '', a.accountCode ?? '', 'CURRENT ASSET') })),
      ...(d?.balanceSheet?.nonCurrentAssets ?? []).map((a, i) => ({ id: `nca-${i}`, name: a.accountName ?? '', code: a.accountCode ?? '', cat: 'FIXED ASSET', bal: Number(a.amount ?? a.balance ?? 0), drill: mapBsDrillCategory(a.accountName ?? '', a.accountCode ?? '', 'FIXED ASSET') })),
      ...(d?.balanceSheet?.currentLiabilities ?? []).map((a, i) => ({ id: `cl-${i}`, name: a.accountName ?? '', code: a.accountCode ?? '', cat: 'CURRENT LIABILITY', bal: Number(a.amount ?? a.balance ?? 0), drill: mapBsDrillCategory(a.accountName ?? '', a.accountCode ?? '', 'CURRENT LIABILITY') })),
      ...(d?.balanceSheet?.nonCurrentLiabilities ?? []).map((a, i) => ({ id: `ncl-${i}`, name: a.accountName ?? '', code: a.accountCode ?? '', cat: 'LONG-TERM LIABILITY', bal: Number(a.amount ?? a.balance ?? 0), drill: mapBsDrillCategory(a.accountName ?? '', a.accountCode ?? '', 'LONG-TERM LIABILITY') })),
      ...(d?.balanceSheet?.equityAccounts ?? []).map((a, i) => ({ id: `eq-${i}`, name: a.accountName ?? '', code: a.accountCode ?? '', cat: 'EQUITY & CAPITAL', bal: Number(a.amount ?? a.balance ?? 0), drill: 'CAPITAL' })),
    ];
    const q = bsSearch.trim().toLowerCase();
    if (!q) return all;
    return all.filter((r) => `${r.name} ${r.code} ${r.cat}`.toLowerCase().includes(q));
  }, [d, bsSearch]);

  const cashFlowRows = useMemo(() => {
    const cf = d?.cashFlow;
    if (!cf) return [];
    return [
      { id: 'cf-open', classification: 'OPENING', description: 'Opening Cash & Bank Balance', amount: Number(cf.openingCash ?? 0), isSummary: true },
      ...(cf.lines ?? []).map((l, i) => ({
        id: `cf-${i}`,
        classification: l.accountGroup ?? l.classification ?? 'OPERATING',
        description: l.accountName ?? l.description ?? '—',
        amount: Number(l.amount ?? 0),
        isSummary: false,
      })),
      { id: 'cf-net', classification: 'SUMMARY', description: 'Net Increase / (Decrease) in Cash', amount: Number(cf.netCashChange ?? 0), isSummary: true },
      { id: 'cf-close', classification: 'CLOSING', description: 'Closing Cash & Bank Balance', amount: Number(cf.closingCash ?? 0), isSummary: true },
    ];
  }, [d]);

  const ratioRows = useMemo(() => {
    const r = d?.ratios;
    const totalCurrLiab = (d?.balanceSheet?.currentLiabilities ?? []).reduce((s, a) => s + Math.abs(Number(a.amount ?? a.balance ?? 0)), 0);
    const totalEquity = Number(d?.balanceSheet?.totalEquity ?? 0);
    const liabZero = totalCurrLiab <= 0.009;
    const eqNonPos = totalEquity <= 0.009;
    return [
      { id: '1', cls: 'Liquidity', metric: 'Current Ratio', val: liabZero ? 'N/A (No Curr Liab)' : (r?.currentRatio ?? 0).toFixed(2), bench: '1.50 – 2.50', status: liabZero ? 'INFO' : (r?.currentRatio ?? 0) >= 1.5 ? 'HEALTHY' : 'WATCH' },
      { id: '2', cls: 'Liquidity', metric: 'Quick Ratio', val: liabZero ? 'N/A (No Curr Liab)' : (r?.quickRatio ?? 0).toFixed(2), bench: '>= 1.00', status: liabZero ? 'INFO' : (r?.quickRatio ?? 0) >= 1 ? 'HEALTHY' : 'WATCH' },
      { id: '3', cls: 'Profitability', metric: 'Gross Margin %', val: `${(r?.grossMarginPct ?? 0).toFixed(1)}%`, bench: '>= 20%', status: (r?.grossMarginPct ?? 0) >= 20 ? 'HEALTHY' : 'WATCH' },
      { id: '4', cls: 'Profitability', metric: 'Net Margin %', val: `${(r?.netMarginPct ?? 0).toFixed(1)}%`, bench: '>= 10%', status: (r?.netMarginPct ?? 0) >= 10 ? 'HEALTHY' : 'WATCH' },
      { id: '5', cls: 'Profitability', metric: 'Return on Equity %', val: eqNonPos ? 'N/A (Equity <= 0)' : `${(r?.returnOnEquityPct ?? 0).toFixed(1)}%`, bench: '>= 15%', status: eqNonPos ? 'RISK' : (r?.returnOnEquityPct ?? 0) >= 15 ? 'HEALTHY' : 'WATCH' },
      { id: '6', cls: 'Solvency', metric: 'Debt to Equity', val: eqNonPos ? 'N/A (Equity <= 0)' : (r?.debtToEquityRatio ?? 0).toFixed(2), bench: '<= 1.50', status: eqNonPos ? 'RISK' : (r?.debtToEquityRatio ?? 0) <= 1.5 ? 'HEALTHY' : 'WATCH' },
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

  const isGlDrill = drillCategory ? GL_DRILL_CATEGORIES.has(drillCategory) : false;

  const exportPnl = () => triggerXlsxDownload('financial-statements-pnl.xlsx', 'Profit & Loss', ['Classification', 'Code', 'Group', 'Amount'], pnlRows.map((r) => [r.name, r.code, r.group, Number(r.amount ?? 0)]));
  const exportPnlCsv = () => triggerCsvDownload('financial-statements-pnl.csv', ['Classification', 'Code', 'Group', 'Amount'], pnlRows.map((r) => [r.name, r.code, r.group, Number(r.amount ?? 0)]));
  const exportWorkbookXlsx = () =>
    triggerMultiSheetXlsxDownload('financial-statements-pack.xlsx', [
      { sheetName: 'Profit & Loss', headers: ['Classification', 'Code', 'Group', 'Amount'], rows: pnlRows.map((r) => [r.name, r.code, r.group, r.amount]) },
      { sheetName: 'Balance Sheet', headers: ['Account', 'Code', 'Category', 'Balance'], rows: bsRows.map((r) => [r.name, r.code, r.cat, r.bal]) },
      { sheetName: 'Cash Flow', headers: ['Classification', 'Description', 'Amount'], rows: cashFlowRows.map((r) => [r.classification, r.description, r.amount]) },
      { sheetName: 'Ratios', headers: ['Classification', 'Metric', 'Value', 'Benchmark', 'Status'], rows: ratioRows.map((r) => [r.cls, r.metric, r.val, r.bench, r.status]) },
    ]);
  const exportPdf = () =>
    openPrintableRegisterPdf({
      title: `Financial Statements — ${tab}`,
      companyName: settings.companyName,
      subtitle: `${engine} • ${fromDate || 'All'} to ${toDate || 'Today'}`,
      headers: tab === 'BS' ? ['Account', 'Code', 'Category', 'Balance'] : ['Classification', 'Code', 'Group', 'Amount'],
      rows: tab === 'BS'
        ? bsRows.map((r) => [r.name, r.code, r.cat, formatInr(r.bal)])
        : pnlRows.map((r) => [r.name, r.code, r.group, formatInr(r.amount)]),
      moduleName: 'FINANCIAL_STATEMENTS',
    });

  const bsAssets = Number(d?.balanceSheet?.totalAssets ?? 0);
  const bsLiabEq = Number(d?.balanceSheet?.totalLiabilities ?? 0) + Number(d?.balanceSheet?.totalEquity ?? 0);
  const bsBalanced = Math.abs(bsAssets - bsLiabEq) <= 1;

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
          <ErpButton size="sm" roleVariant={comparePrior ? 'primary' : 'secondary'} icon="reconcile" onClick={() => setComparePrior((p) => !p)}>
            {comparePrior ? 'Comparing Prior Period' : 'Compare Prior Period'}
          </ErpButton>
        </div>
        <div className="flex flex-wrap gap-2">
          {canExport ? (
            <>
              <ErpButton size="sm" roleVariant="export" icon="excel" onClick={exportWorkbookXlsx}>4-Sheet Excel</ErpButton>
              <ExportMenu onExportExcel={exportPnl} onExportCsv={exportPnlCsv} onExportPdf={exportPdf} />
            </>
          ) : null}
        </div>
      </div>

      {d?.comparison ? (
        <div className="erp-card p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold">
            Prior Period ({formatBusinessDate(d.comparison.priorFromDate)} to {formatBusinessDate(d.comparison.priorToDate)})
          </span>
          <div className="flex flex-wrap gap-3">
            <span>Prior Rev: <strong className="erp-mono">{formatInr(d.comparison.priorRevenue ?? 0)}</strong> ({(d.comparison.revenueVariancePct ?? 0).toFixed(1)}%)</span>
            <span>Prior GP: <strong className="erp-mono">{formatInr(d.comparison.priorGrossProfit ?? 0)}</strong></span>
            <span>Prior NP: <strong className="erp-mono">{formatInr(d.comparison.priorNetProfit ?? 0)}</strong> ({(d.comparison.netProfitVariancePct ?? 0).toFixed(1)}%)</span>
          </div>
        </div>
      ) : null}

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
        <div className="space-y-2">
          <div className="max-w-sm"><ErpInput placeholder="Search P&L account or group..." value={pnlSearch} onChange={(e) => setPnlSearch(e.target.value)} /></div>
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
        </div>
      ) : tab === 'BS' ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="max-w-sm flex-1"><ErpInput placeholder="Search balance sheet account..." value={bsSearch} onChange={(e) => setBsSearch(e.target.value)} /></div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span>Assets: <strong className="erp-mono erp-fg-primary">{formatInr(bsAssets)}</strong></span>
              <span>Liab + Equity: <strong className="erp-mono erp-fg-indigo">{formatInr(bsLiabEq)}</strong></span>
              <StatusBadge status={bsBalanced ? 'BALANCED' : `DIFF ${formatInr(bsAssets - bsLiabEq)}`} tone={bsBalanced ? 'success' : 'danger'} />
            </div>
          </div>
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
        </div>
      ) : tab === 'CASHFLOW' ? (
        <div className="space-y-2">
          <KpiCardRow items={[
            { id: 'cfo', label: 'Operating Cash', value: formatInr(d?.cashFlow?.operatingCashFlow ?? 0), icon: 'sales', tone: 'success' },
            { id: 'cfi', label: 'Investing Cash', value: formatInr(d?.cashFlow?.investingCashFlow ?? 0), icon: 'inventory', tone: 'orange' },
            { id: 'cff', label: 'Financing Cash', value: formatInr(d?.cashFlow?.financingCashFlow ?? 0), icon: 'bank', tone: 'purple' },
            { id: 'cfc', label: 'Closing Cash', value: formatInr(d?.cashFlow?.closingCash ?? 0), icon: 'wallet', tone: 'primary', sublabel: `Net Change: ${formatInr(d?.cashFlow?.netCashChange ?? 0)}` },
          ]} />
          <ErpDataTable
            data={cashFlowRows}
            columns={[
              { accessorKey: 'classification', header: 'Classification', cell: ({ row }) => <StatusBadge status={row.original.classification} tone={row.original.isSummary ? 'primary' : 'info'} />, meta: { align: 'center' } },
              { accessorKey: 'description', header: 'Description', cell: ({ row }) => <span className={row.original.isSummary ? 'font-extrabold' : ''}>{row.original.description}</span> },
              { accessorKey: 'amount', header: 'Amount (₹)', cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(row.original.amount)}</span>, meta: { align: 'right' } },
            ]}
          />
        </div>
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
          <div className="flex flex-wrap gap-2 items-center justify-between">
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
            <ExportMenu
              onExportExcel={() =>
                triggerXlsxDownload(
                  `columnar-${colStmt.toLowerCase()}-${colGran.toLowerCase()}.xlsx`,
                  'Columnar Statement',
                  ['Code', 'Account', 'Type', ...colLabels, 'Total', 'Change %'],
                  (columnarQ.data?.rows ?? []).map((r) => [r.accountCode, r.accountName, r.accountType, ...(r.periodValues ?? []), r.totalAmount, r.variancePct])
                )
              }
              onExportCsv={() =>
                triggerCsvDownload(
                  `columnar-${colStmt.toLowerCase()}-${colGran.toLowerCase()}.csv`,
                  ['Code', 'Account', 'Type', ...colLabels, 'Total', 'Change %'],
                  (columnarQ.data?.rows ?? []).map((r) => [r.accountCode, r.accountName, r.accountType, ...(r.periodValues ?? []), r.totalAmount, r.variancePct])
                )
              }
              onExportPdf={() =>
                openPrintableRegisterPdf({
                  title: `Columnar ${colStmt} (${colGran})`,
                  companyName: settings.companyName,
                  headers: ['Code', 'Account', 'Type', ...colLabels, 'Total', 'Change %'],
                  rows: (columnarQ.data?.rows ?? []).map((r) => [r.accountCode, r.accountName, r.accountType, ...(r.periodValues ?? []), r.totalAmount, r.variancePct]),
                  moduleName: 'FINANCIAL_STATEMENTS',
                })
              }
            />
          </div>
          <ErpDataTable
            data={(columnarQ.data?.rows ?? []).map((r, i) => ({ ...r, id: `${r.accountCode ?? i}-${i}` }))}
            columns={colCols}
          />
        </div>
      )}

      <ModalFrame
        open={Boolean(drillCategory)}
        size="xl"
        title={`Drill-Down — ${drillQ.data?.title ?? drillCategory ?? ''}`}
        subtitle={`${drillQ.data?.recordCount ?? 0} record(s) • Total ${formatInr(drillQ.data?.totalAmount ?? 0)}`}
        icon="view"
        onClose={() => setDrillCategory(null)}
      >
        <div className="space-y-2">
          <div className="flex justify-end">
            <ErpButton
              size="sm"
              roleVariant="export"
              icon="excel"
              onClick={() =>
                triggerXlsxDownload(
                  `drilldown-${(drillCategory ?? 'rows').toLowerCase()}.xlsx`,
                  'Drill Down',
                  ['Date', 'Voucher', 'Party / Account', 'Description', isGlDrill ? 'Debit' : 'Taxable', isGlDrill ? 'Credit' : 'Tax', isGlDrill ? 'Balance' : 'Total'],
                  (drillQ.data?.rows ?? []).map((r) => [r.date, r.referenceNo, r.partyOrAccount, r.categoryOrDescription, r.taxableAmount, r.taxAmount, r.totalAmount])
                )
              }
            >
              Export CSV
            </ErpButton>
          </div>
          <ErpDataTable
            data={(drillQ.data?.rows ?? []).map((r, i) => ({ ...r, id: r.id ?? i }))}
            isLoading={drillQ.isLoading}
            columns={[
              { accessorKey: 'date', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.date) },
              { accessorKey: 'referenceNo', header: 'Voucher / Ref' },
              { accessorKey: 'partyOrAccount', header: 'Party / Account' },
              { accessorKey: 'categoryOrDescription', header: 'Description' },
              { accessorKey: 'taxableAmount', header: isGlDrill ? 'Debit (₹)' : 'Taxable (₹)', cell: ({ row }) => formatInr(row.original.taxableAmount ?? 0), meta: { align: 'right' } },
              { accessorKey: 'taxAmount', header: isGlDrill ? 'Credit (₹)' : 'Tax (₹)', cell: ({ row }) => formatInr(row.original.taxAmount ?? 0), meta: { align: 'right' } },
              { accessorKey: 'totalAmount', header: isGlDrill ? 'Balance (₹)' : 'Total (₹)', cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(row.original.totalAmount ?? 0)}</span>, meta: { align: 'right' } },
            ]}
          />
        </div>
      </ModalFrame>
    </div>
  );
}
