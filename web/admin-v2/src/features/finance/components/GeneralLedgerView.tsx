import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu } from '../../../components/erp/ActionMenu';
import {
  ErpButton,
  ErpDatePicker,
  ErpInput,
  ErpSelect,
  ErpTextarea,
  ErpToggleSwitch,
  FormField,
  StatusBadge,
} from '../../../components/erp/ErpControls';
import { ErpDataTable } from '../../../components/erp/ErpDataTable';
import { ExportMenu } from '../../../components/erp/ExportMenu';
import { QuickDatePresetsBar } from '../../../components/erp/FilterBars';
import { KpiCardRow } from '../../../components/erp/KpiCardRow';
import { useToast } from '../../../components/erp/ToastProvider';
import { ModalFrame } from '../../../components/erp/dialogs/ErpModals';
import { apiRequest } from '../../../core/api/httpClient';
import type {
  AccountDto,
  AccountLedgerResponse,
  CostCenterSummaryDto,
  DayBookResponseDto,
  DayBookRowDto,
  GlBalanceSheetResponse,
  GlProfitAndLossResponse,
  JournalEntryDto,
  PagedJournalResponse,
  PeriodLockDto,
  ReconciliationHealthCheckDto,
  TrialBalanceItemDto,
} from '../../../core/api/financeTypes';
import { formatBusinessDate, formatInr, resolveDatePreset, todayBusinessIso, type QuickDatePreset } from '../../../core/clock/businessClock';
import { triggerCsvDownload } from '../../../core/export/exportCsv';
import { openPrintableRegisterPdf } from '../../../core/export/exportRegister';
import { useSettings } from '../../../core/settings/settingsStore';

type GlTab = 'JOURNALS' | 'COA' | 'TB' | 'PNL' | 'BS' | 'DAYBOOK' | 'COST_CENTERS';

export function GeneralLedgerView() {
  const [subTab, setSubTab] = useState<GlTab>('JOURNALS');
  const [preset, setPreset] = useState<QuickDatePreset>('THIS_FY');
  const initRange = resolveDatePreset('THIS_FY');
  const [fromDate, setFromDate] = useState(initRange.from ?? '');
  const [toDate, setToDate] = useState(initRange.to ?? todayBusinessIso());

  // Journals
  const [jPage, setJPage] = useState(1);
  const [jSearch, setJSearch] = useState('');
  const [jType, setJType] = useState('');
  const [inspectJournal, setInspectJournal] = useState<JournalEntryDto | null>(null);
  const [reverseTarget, setReverseTarget] = useState<JournalEntryDto | null>(null);
  const [reverseReason, setReverseReason] = useState('');

  // COA & Ledger drill-down
  const [coaSearch, setCoaSearch] = useState('');
  const [coaType, setCoaType] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [ledgerCode, setLedgerCode] = useState<string | null>(null);
  const [coaModal, setCoaModal] = useState<Partial<AccountDto> | null>(null);

  // Day Book & Cost Centres
  const [dbType, setDbType] = useState('ALL');
  const [dbSearch, setDbSearch] = useState('');
  const [ccModalOpen, setCcModalOpen] = useState(false);
  const [ccForm, setCcForm] = useState({ code: '', name: '', category: 'DEPARTMENT', budgetAmount: '0' });

  // Period Lock / Health / Close Year / New Journal
  const [lockOpen, setLockOpen] = useState(false);
  const [lockDate, setLockDate] = useState('');
  const [healthOpen, setHealthOpen] = useState(false);
  const [closeYearOpen, setCloseYearOpen] = useState(false);
  const [fyLabel, setFyLabel] = useState('FY 2025-26');
  const [newJournalOpen, setNewJournalOpen] = useState(false);
  const [njDate, setNjDate] = useState(() => todayBusinessIso());
  const [njType, setNjType] = useState('GENERAL');
  const [njNarration, setNjNarration] = useState('');
  const [njLines, setNjLines] = useState<{ accountCode: string; debit: string; credit: string; memo: string }[]>([
    { accountCode: '', debit: '', credit: '', memo: '' },
    { accountCode: '', debit: '', credit: '', memo: '' },
  ]);

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { state: settings } = useSettings();

  const periodLockQ = useQuery({
    queryKey: ['acc', 'period-lock'],
    queryFn: async ({ signal }) => (await apiRequest<PeriodLockDto>('/api/accounting/period-lock', { signal })).data,
  });

  const healthQ = useQuery({
    queryKey: ['acc', 'health'],
    queryFn: async ({ signal }) => (await apiRequest<ReconciliationHealthCheckDto>('/api/accounting/reconciliation-health', { signal })).data,
  });

  const coaQ = useQuery({
    queryKey: ['acc', 'accounts', showInactive],
    queryFn: async ({ signal }) => {
      const res = await apiRequest<AccountDto[]>(`/api/accounting/accounts?includeInactive=${String(showInactive)}`, { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const pnlQ = useQuery({
    queryKey: ['acc', 'pnl', fromDate, toDate],
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams();
      if (fromDate) p.set('fromDate', fromDate);
      if (toDate) p.set('toDate', toDate);
      return (await apiRequest<GlProfitAndLossResponse>(`/api/accounting/profit-and-loss?${p.toString()}`, { signal })).data;
    },
  });

  const bsQ = useQuery({
    queryKey: ['acc', 'bs', toDate],
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams();
      if (toDate) p.set('asOfDate', toDate);
      return (await apiRequest<GlBalanceSheetResponse>(`/api/accounting/balance-sheet?${p.toString()}`, { signal })).data;
    },
  });

  const journalsQ = useQuery({
    queryKey: ['acc', 'journals', jPage, jType, jSearch, fromDate, toDate],
    enabled: subTab === 'JOURNALS',
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams({ page: String(jPage - 1), size: '50' });
      if (fromDate) p.set('fromDate', fromDate);
      if (toDate) p.set('toDate', toDate);
      if (jType) p.set('entryType', jType);
      if (jSearch.trim()) p.set('q', jSearch.trim());
      return (await apiRequest<PagedJournalResponse>(`/api/accounting/journal-entries/page?${p.toString()}`, { signal })).data;
    },
  });

  const tbQ = useQuery({
    queryKey: ['acc', 'tb', fromDate, toDate],
    enabled: subTab === 'TB',
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams();
      if (fromDate) p.set('fromDate', fromDate);
      if (toDate) p.set('toDate', toDate);
      const res = await apiRequest<TrialBalanceItemDto[]>(`/api/accounting/trial-balance?${p.toString()}`, { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const dayBookQ = useQuery({
    queryKey: ['gl', 'daybook', fromDate, toDate, dbType, dbSearch],
    enabled: subTab === 'DAYBOOK',
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams();
      if (fromDate) p.set('fromDate', fromDate);
      if (toDate) p.set('toDate', toDate);
      if (dbType !== 'ALL') p.set('voucherType', dbType);
      if (dbSearch.trim()) p.set('search', dbSearch.trim());
      return (await apiRequest<DayBookResponseDto>(`/api/gl/daybook?${p.toString()}`, { signal })).data;
    },
  });

  const ccQ = useQuery({
    queryKey: ['gl', 'cost-centers', fromDate, toDate],
    enabled: subTab === 'COST_CENTERS',
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams();
      if (fromDate) p.set('fromDate', fromDate);
      if (toDate) p.set('toDate', toDate);
      const res = await apiRequest<CostCenterSummaryDto[]>(`/api/gl/cost-centers/summary?${p.toString()}`, { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const ledgerQ = useQuery({
    queryKey: ['acc', 'ledger', ledgerCode, fromDate, toDate],
    enabled: Boolean(ledgerCode),
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams();
      if (fromDate) p.set('fromDate', fromDate);
      if (toDate) p.set('toDate', toDate);
      return (await apiRequest<AccountLedgerResponse>(`/api/accounting/account-ledger/${encodeURIComponent(ledgerCode ?? '')}?${p.toString()}`, { signal })).data;
    },
  });

  const saveCoaMut = useMutation({
    mutationFn: async (a: Partial<AccountDto>) =>
      apiRequest(a.id ? `/api/accounting/accounts/${a.id}` : '/api/accounting/accounts', { method: a.id ? 'PUT' : 'POST', body: a }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Account Saved' });
      setCoaModal(null);
      void qc.invalidateQueries({ queryKey: ['acc'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Account Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const saveJournalMut = useMutation({
    mutationFn: async () => {
      const lines = njLines
        .filter((l) => l.accountCode && (Number(l.debit) > 0 || Number(l.credit) > 0))
        .map((l, idx) => ({
          accountCode: l.accountCode,
          lineNumber: idx + 1,
          debitAmount: Number(l.debit) || 0,
          creditAmount: Number(l.credit) || 0,
          lineNarration: l.memo,
        }));
      const dr = lines.reduce((s, l) => s + l.debitAmount, 0);
      const cr = lines.reduce((s, l) => s + l.creditAmount, 0);
      if (lines.length < 2 || Math.abs(dr - cr) > 0.01) throw new Error('Journal must have at least 2 lines and Debit must equal Credit.');
      return apiRequest('/api/accounting/journal-entries', {
        method: 'POST',
        body: { entryDate: njDate, entryType: njType, narration: njNarration, totalDebit: dr, totalCredit: cr, lines },
      });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Journal Voucher Posted' });
      setNewJournalOpen(false);
      setNjNarration('');
      void qc.invalidateQueries({ queryKey: ['acc'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Journal Post Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const reverseMut = useMutation({
    mutationFn: async () => {
      if (!reverseTarget) throw new Error('Missing journal');
      return apiRequest(`/api/accounting/journal-entries/${reverseTarget.id}/reverse`, {
        method: 'POST',
        body: { reversalDate: todayBusinessIso(), reason: reverseReason },
      });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Journal Reversed' });
      setReverseTarget(null);
      setReverseReason('');
      void qc.invalidateQueries({ queryKey: ['acc'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Reverse Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const lockMut = useMutation({
    mutationFn: async () => apiRequest('/api/accounting/period-lock', { method: 'PUT', body: { lockedUntil: lockDate } }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Period Lock Updated', body: lockDate || 'Unlocked' });
      setLockOpen(false);
      void qc.invalidateQueries({ queryKey: ['acc', 'period-lock'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Period Lock Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const repairGlMut = useMutation({
    mutationFn: async () => apiRequest<{ repairedCount?: number }>('/api/accounting/reconcile-missing-gl', { method: 'POST' }),
    onSuccess: (res) => {
      pushToast({ tone: 'success', title: 'GL Repair Complete', body: `Repaired: ${res.data?.repairedCount ?? 0}` });
      void qc.invalidateQueries({ queryKey: ['acc'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Repair Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const closeYearMut = useMutation({
    mutationFn: async () => apiRequest('/api/accounting/fiscal-year-close', { method: 'POST', body: { fyLabel, fromDate, toDate, lockPeriod: true } }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Fiscal Year Closed', body: fyLabel });
      setCloseYearOpen(false);
      void qc.invalidateQueries({ queryKey: ['acc'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Year Close Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const saveCcMut = useMutation({
    mutationFn: async () => apiRequest('/api/gl/cost-centers', { method: 'POST', body: { ...ccForm, budgetAmount: Number(ccForm.budgetAmount) || 0, active: true } }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Cost Centre Saved' });
      setCcModalOpen(false);
      void qc.invalidateQueries({ queryKey: ['gl', 'cost-centers'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const accounts = useMemo(() => coaQ.data ?? [], [coaQ.data]);
  const filteredAccounts = useMemo(() => {
    const q = coaSearch.trim().toLowerCase();
    return accounts.filter((a) => {
      if (coaType && a.accountType !== coaType) return false;
      if (!q) return true;
      return `${a.accountCode} ${a.accountName} ${a.accountSubtype ?? ''}`.toLowerCase().includes(q);
    });
  }, [accounts, coaSearch, coaType]);

  const jCols = useMemo<ColumnDef<JournalEntryDto>[]>(() => [
    { accessorKey: 'entryNumber', header: 'Voucher No.', cell: ({ row }) => <span className="erp-mono font-bold erp-fg-primary">{row.original.entryNumber || `#${row.original.id}`}</span> },
    { accessorKey: 'entryDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.entryDate) },
    { accessorKey: 'entryType', header: 'Type', cell: ({ row }) => <StatusBadge status={row.original.entryType || 'GENERAL'} tone="indigo" />, meta: { align: 'center' } },
    { accessorKey: 'referenceNo', header: 'Ref Document', cell: ({ row }) => <span className="erp-mono">{row.original.referenceNo || '—'}</span> },
    { accessorKey: 'narration', header: 'Narration', cell: ({ row }) => row.original.narration || '—' },
    { accessorKey: 'totalDebit', header: 'Debit (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-success">{formatInr(row.original.totalDebit ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'totalCredit', header: 'Credit (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-danger">{formatInr(row.original.totalCredit ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status || 'POSTED'} />, meta: { align: 'center' } },
    {
      id: 'actions',
      header: 'Actions',
      cell: ({ row }) => (
        <ActionMenu items={[
          { id: 'view', label: 'View Details', icon: 'view', onSelect: () => setInspectJournal(row.original) },
          { id: 'rev', label: 'Reverse Voucher', icon: 'return', dividerBefore: true, onSelect: () => setReverseTarget(row.original) },
        ]} />
      ),
      meta: { align: 'center' },
    },
  ], []);

  const coaCols = useMemo<ColumnDef<AccountDto & { id: number }>[]>(() => [
    { accessorKey: 'accountCode', header: 'A/c Code', cell: ({ row }) => <span className="erp-mono font-bold erp-fg-primary">{row.original.accountCode}</span> },
    { accessorKey: 'accountName', header: 'Account Name', cell: ({ row }) => <span className="font-semibold">{row.original.accountName}</span> },
    { accessorKey: 'accountType', header: 'Category', cell: ({ row }) => <StatusBadge status={row.original.accountType} tone="info" />, meta: { align: 'center' } },
    { accessorKey: 'accountSubtype', header: 'Subtype', cell: ({ row }) => row.original.accountSubtype || '—' },
    { accessorKey: 'openingBalance', header: 'Opening (₹)', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.openingBalance ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'currentBalance', header: 'Balance (₹)', cell: ({ row }) => <span className="erp-mono font-bold erp-fg-primary">{formatInr(row.original.currentBalance ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'isActive', header: 'Active', cell: ({ row }) => <StatusBadge status={row.original.isActive === false ? 'INACTIVE' : 'ACTIVE'} tone={row.original.isActive === false ? 'danger' : 'success'} />, meta: { align: 'center' } },
    {
      id: 'actions',
      header: 'Actions',
      cell: ({ row }) => (
        <ActionMenu items={[
          { id: 'led', label: 'View Account Ledger', icon: 'ledger', onSelect: () => setLedgerCode(row.original.accountCode) },
          { id: 'edit', label: 'Edit Account', icon: 'edit', onSelect: () => setCoaModal(row.original) },
        ]} />
      ),
      meta: { align: 'center' },
    },
  ], []);

  const tbRows = useMemo(() => (tbQ.data ?? []).map((r, i) => ({ ...r, id: i })), [tbQ.data]);
  const tbCols = useMemo<ColumnDef<TrialBalanceItemDto & { id: number }>[]>(() => [
    { accessorKey: 'accountCode', header: 'Code', cell: ({ row }) => <span className="erp-mono font-bold erp-fg-primary">{row.original.accountCode}</span> },
    { accessorKey: 'accountName', header: 'Account Head' },
    { accessorKey: 'accountType', header: 'Type', cell: ({ row }) => <StatusBadge status={row.original.accountType ?? '—'} tone="info" />, meta: { align: 'center' } },
    { accessorKey: 'openingBalance', header: 'Opening (₹)', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.openingBalance ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'debitAmount', header: 'Debit (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-success">{formatInr(row.original.debitAmount ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'creditAmount', header: 'Credit (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-danger">{formatInr(row.original.creditAmount ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'closingBalance', header: 'Closing (₹)', cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(row.original.closingBalance ?? 0)}</span>, meta: { align: 'right' } },
  ], []);

  const dbCols = useMemo<ColumnDef<DayBookRowDto & { id: number }>[]>(() => [
    { accessorKey: 'entryDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.entryDate) },
    { accessorKey: 'entryNumber', header: 'Voucher No.', cell: ({ row }) => <span className="erp-mono font-bold erp-fg-primary">{row.original.entryNumber}</span> },
    { accessorKey: 'entryType', header: 'Type', cell: ({ row }) => <StatusBadge status={row.original.entryType ?? 'JV'} tone="indigo" />, meta: { align: 'center' } },
    { accessorKey: 'referenceNo', header: 'Reference', cell: ({ row }) => <span className="erp-mono">{row.original.referenceNo || '—'}</span> },
    { accessorKey: 'partyName', header: 'Party', cell: ({ row }) => row.original.partyName || '—' },
    { accessorKey: 'costCenters', header: 'Cost Centre', cell: ({ row }) => row.original.costCenters || '—' },
    { accessorKey: 'narration', header: 'Narration', cell: ({ row }) => row.original.narration || '—' },
    { accessorKey: 'totalDebit', header: 'Debit', cell: ({ row }) => <span className="erp-mono erp-fg-success">{formatInr(row.original.totalDebit ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'totalCredit', header: 'Credit', cell: ({ row }) => <span className="erp-mono erp-fg-danger">{formatInr(row.original.totalCredit ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'POSTED'} />, meta: { align: 'center' } },
  ], []);

  const ccCols = useMemo<ColumnDef<CostCenterSummaryDto & { id: string }>[]>(() => [
    { accessorKey: 'costCenterCode', header: 'Code', cell: ({ row }) => <span className="erp-mono font-bold erp-fg-primary">{row.original.costCenterCode}</span> },
    { accessorKey: 'costCenterName', header: 'Cost Centre' },
    { accessorKey: 'category', header: 'Category', cell: ({ row }) => <StatusBadge status={row.original.category ?? 'DEPT'} tone="purple" />, meta: { align: 'center' } },
    { accessorKey: 'voucherCount', header: 'Vouchers', meta: { align: 'right' } },
    { accessorKey: 'revenue', header: 'Revenue', cell: ({ row }) => <span className="erp-mono erp-fg-success">{formatInr(row.original.revenue ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'expense', header: 'Expense', cell: ({ row }) => <span className="erp-mono erp-fg-danger">{formatInr(row.original.expense ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'netProfit', header: 'Net Profit', cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(row.original.netProfit ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'budgetAmount', header: 'Budget', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.budgetAmount ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'varianceAmount', header: 'Budget Variance', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.varianceAmount ?? 0)}</span>, meta: { align: 'right' } },
  ], []);

  const totalAssets = Number(bsQ.data?.totalAssets ?? 0);
  const totalLiab = Number(bsQ.data?.totalLiabilities ?? 0);
  const totalRev = Number(pnlQ.data?.totalRevenue ?? 0);
  const totalExp = Number(pnlQ.data?.totalDirectExpense ?? 0) + Number(pnlQ.data?.totalIndirectExpense ?? 0);
  const netProfit = Number(pnlQ.data?.netProfit ?? 0);

  const exportTbCsv = () =>
    triggerCsvDownload('trial-balance.csv', ['Code', 'Account', 'Type', 'Opening', 'Debit', 'Credit', 'Closing'], tbRows.map((r) => [r.accountCode, r.accountName, r.accountType, r.openingBalance, r.debitAmount, r.creditAmount, r.closingBalance]));

  const exportTbPdf = () =>
    openPrintableRegisterPdf({
      title: 'Trial Balance',
      companyName: settings.companyName,
      subtitle: `${fromDate || 'All'} to ${toDate || 'Today'}`,
      headers: ['Code', 'Account Head', 'Type', 'Opening', 'Debit', 'Credit', 'Closing'],
      rows: tbRows.map((r) => [r.accountCode, r.accountName, r.accountType ?? '', formatInr(r.openingBalance ?? 0), formatInr(r.debitAmount ?? 0), formatInr(r.creditAmount ?? 0), formatInr(r.closingBalance ?? 0)]),
      moduleName: 'GENERAL_LEDGER',
    });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={periodLockQ.data?.active ? `Books Locked <= ${periodLockQ.data.lockedUntil}` : 'Books Open'} tone={periodLockQ.data?.active ? 'danger' : 'success'} />
          <ErpButton size="sm" roleVariant="secondary" icon="approve" onClick={() => setHealthOpen(true)}>
            GL Health: {healthQ.data?.healthy === false ? `${healthQ.data.unpostedCount ?? 0} Pending` : 'Balanced'}
          </ErpButton>
        </div>
        <div className="flex flex-wrap gap-2">
          <ErpButton size="sm" roleVariant="secondary" icon="lock" onClick={() => { setLockDate(periodLockQ.data?.lockedUntil ?? ''); setLockOpen(true); }}>Period Lock</ErpButton>
          <ErpButton size="sm" roleVariant="secondary" icon="calendar" onClick={() => setCloseYearOpen(true)}>Close Fiscal Year</ErpButton>
          <ErpButton size="sm" roleVariant="create" icon="create" onClick={() => setNewJournalOpen(true)}>New Journal Voucher</ErpButton>
          <ExportMenu onExportExcel={exportTbCsv} onExportPdf={exportTbPdf} />
          <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void qc.invalidateQueries({ queryKey: ['acc'] })}>Refresh</ErpButton>
        </div>
      </div>

      <KpiCardRow items={[
        { id: 'ast', label: 'Total Assets', value: formatInr(totalAssets), icon: 'wallet', tone: 'primary', sublabel: 'Bank + Debtors + Stock' },
        { id: 'lia', label: 'Total Liabilities', value: formatInr(totalLiab), icon: 'warning', tone: 'orange', sublabel: 'Payables + GST Due' },
        { id: 'rev', label: 'Operating Revenue', value: formatInr(totalRev), icon: 'sales', tone: 'success', sublabel: 'Net Sales Turnover' },
        { id: 'exp', label: 'Total Expenses', value: formatInr(totalExp), icon: 'purchase', tone: 'danger', sublabel: 'Purchases + Overhead' },
        { id: 'net', label: 'Net Profit / Loss', value: formatInr(netProfit), icon: 'statement', tone: 'teal', sublabel: `Margin: ${(pnlQ.data?.netMarginPercent ?? 0).toFixed(1)}%` },
      ]} />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <QuickDatePresetsBar value={preset} onChange={(p) => { const r = resolveDatePreset(p); setPreset(p); setFromDate(r.from ?? ''); setToDate(r.to ?? ''); setJPage(1); }} />
        <div className="flex gap-2">
          <ErpDatePicker value={fromDate} onChange={(v) => { setFromDate(v); setJPage(1); }} />
          <ErpDatePicker value={toDate} onChange={(v) => { setToDate(v); setJPage(1); }} />
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {([
          ['JOURNALS', 'Journal Vouchers'],
          ['COA', 'Chart of Accounts'],
          ['TB', 'Trial Balance'],
          ['PNL', 'Profit & Loss'],
          ['BS', 'Balance Sheet'],
          ['DAYBOOK', 'Unified Day Book'],
          ['COST_CENTERS', 'Cost Centres'],
        ] as const).map(([k, lbl]) => (
          <ErpButton key={k} size="sm" roleVariant={subTab === k ? 'primary' : 'ghost'} onClick={() => setSubTab(k)}>{lbl}</ErpButton>
        ))}
      </div>

      {subTab === 'JOURNALS' ? (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <div className="flex-1 min-w-56"><ErpInput placeholder="Search voucher #, ref, narration..." value={jSearch} onChange={(e) => { setJSearch(e.target.value); setJPage(1); }} /></div>
            <ErpSelect value={jType} onChange={(e) => { setJType(e.target.value); setJPage(1); }}>
              <option value="">All Types</option>
              {['SALES', 'PURCHASE', 'RECEIPT', 'PAYMENT', 'GENERAL', 'EXPENSE', 'CONTRA', 'ADJUSTMENT', 'REVERSAL', 'CREDIT_NOTE', 'DEBIT_NOTE'].map((t) => <option key={t} value={t}>{t}</option>)}
            </ErpSelect>
          </div>
          <ErpDataTable
            data={journalsQ.data?.rows ?? []}
            columns={jCols}
            page={jPage}
            pageSize={50}
            totalRows={journalsQ.data?.totalElements ?? 0}
            onPageChange={setJPage}
            onRowClick={(r) => setInspectJournal(r)}
            emptyMessage={journalsQ.isLoading ? 'Loading journal vouchers...' : 'No journal vouchers found.'}
          />
        </div>
      ) : subTab === 'COA' ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex-1 min-w-56"><ErpInput placeholder="Search account code, name, subtype..." value={coaSearch} onChange={(e) => setCoaSearch(e.target.value)} /></div>
            <ErpSelect value={coaType} onChange={(e) => setCoaType(e.target.value)}>
              <option value="">All Categories</option>
              {['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'].map((t) => <option key={t} value={t}>{t}</option>)}
            </ErpSelect>
            <ErpToggleSwitch checked={showInactive} onChange={setShowInactive} label="Show Inactive" tone="warning" />
            <ErpButton size="sm" roleVariant="create" icon="create" onClick={() => setCoaModal({ accountCode: '', accountName: '', accountType: 'ASSET', isActive: true, openingBalance: 0 })}>New Account</ErpButton>
          </div>
          <ErpDataTable data={filteredAccounts.map((a, i) => ({ ...a, id: a.id ?? i }))} columns={coaCols} onRowClick={(r) => setLedgerCode(r.accountCode)} />
        </div>
      ) : subTab === 'TB' ? (
        <ErpDataTable data={tbRows} columns={tbCols} hideCsvButton onExportCsv={exportTbCsv} onRowClick={(r) => setLedgerCode(r.accountCode)} />
      ) : subTab === 'PNL' ? (
        <ErpDataTable
          data={[
            ...(pnlQ.data?.revenueLines ?? []).map((l, i) => ({ ...l, cat: 'REVENUE', id: `r-${i}` })),
            ...(pnlQ.data?.directExpenseLines ?? []).map((l, i) => ({ ...l, cat: 'DIRECT COST', id: `d-${i}` })),
            ...(pnlQ.data?.indirectExpenseLines ?? []).map((l, i) => ({ ...l, cat: 'INDIRECT EXPENSE', id: `e-${i}` })),
          ]}
          columns={[
            { accessorKey: 'cat', header: 'Category', cell: ({ row }) => <StatusBadge status={row.original.cat} tone={row.original.cat === 'REVENUE' ? 'success' : 'warning'} />, meta: { align: 'center' } },
            { accessorKey: 'accountCode', header: 'Code', cell: ({ row }) => <span className="erp-mono font-bold erp-fg-primary">{row.original.accountCode}</span> },
            { accessorKey: 'accountName', header: 'Account Head' },
            { accessorKey: 'subtype', header: 'Subtype', cell: ({ row }) => row.original.subtype || '—' },
            { accessorKey: 'amount', header: 'Amount (₹)', cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(row.original.amount ?? 0)}</span>, meta: { align: 'right' } },
          ]}
          onRowClick={(r) => setLedgerCode(r.accountCode)}
        />
      ) : subTab === 'BS' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div className="space-y-2">
            <div className="font-bold text-xs">Assets (Application of Funds) — {formatInr(bsQ.data?.totalAssets ?? 0)}</div>
            <ErpDataTable
              data={(bsQ.data?.assetLines ?? []).map((l, i) => ({ ...l, id: i }))}
              columns={[
                { accessorKey: 'accountCode', header: 'Code' },
                { accessorKey: 'accountName', header: 'Account Head' },
                { accessorKey: 'subtype', header: 'Subtype' },
                { accessorKey: 'balance', header: 'Balance (₹)', cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(row.original.balance ?? 0)}</span>, meta: { align: 'right' } },
              ]}
              onRowClick={(r) => setLedgerCode(r.accountCode)}
            />
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-xs">Liabilities &amp; Equity — {formatInr(bsQ.data?.totalLiabilitiesAndEquity ?? 0)}</span>
              <StatusBadge status={bsQ.data?.balanced ? 'TALLIED (Assets = L+E)' : `DIFF: ${formatInr(bsQ.data?.difference ?? 0)}`} tone={bsQ.data?.balanced ? 'success' : 'danger'} />
            </div>
            <ErpDataTable
              data={[
                ...(bsQ.data?.liabilityLines ?? []).map((l, i) => ({ ...l, kind: 'LIABILITY', id: `l-${i}` })),
                ...(bsQ.data?.equityLines ?? []).map((l, i) => ({ ...l, kind: 'EQUITY', id: `e-${i}` })),
              ]}
              columns={[
                { accessorKey: 'accountCode', header: 'Code' },
                { accessorKey: 'accountName', header: 'Account Head' },
                { accessorKey: 'kind', header: 'Type' },
                { accessorKey: 'balance', header: 'Balance (₹)', cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(row.original.balance ?? 0)}</span>, meta: { align: 'right' } },
              ]}
              onRowClick={(r) => setLedgerCode(r.accountCode)}
            />
          </div>
        </div>
      ) : subTab === 'DAYBOOK' ? (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <ErpSelect value={dbType} onChange={(e) => setDbType(e.target.value)}>
              {['ALL', 'SALE', 'PURCHASE', 'RECEIPT', 'PAYMENT', 'JOURNAL', 'CREDIT_NOTE', 'DEBIT_NOTE', 'MFG_JOURNAL'].map((t) => <option key={t} value={t}>{t}</option>)}
            </ErpSelect>
            <div className="flex-1 min-w-56"><ErpInput placeholder="Search day book..." value={dbSearch} onChange={(e) => setDbSearch(e.target.value)} /></div>
          </div>
          <ErpDataTable data={(dayBookQ.data?.entries ?? []).map((e) => ({ ...e, id: e.entryId }))} columns={dbCols} />
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex justify-end"><ErpButton size="sm" roleVariant="create" icon="create" onClick={() => setCcModalOpen(true)}>New Cost Centre</ErpButton></div>
          <ErpDataTable data={(ccQ.data ?? []).map((c) => ({ ...c, id: c.costCenterCode }))} columns={ccCols} />
        </div>
      )}

      {/* Inspect Journal Modal */}
      <ModalFrame open={Boolean(inspectJournal)} size="lg" title={`Journal Voucher — ${inspectJournal?.entryNumber ?? ''}`} subtitle={inspectJournal?.narration} icon="ledger" onClose={() => setInspectJournal(null)}>
        <ErpDataTable
          data={(inspectJournal?.lines ?? []).map((l, i) => ({ ...l, id: l.id ?? i }))}
          columns={[
            { accessorKey: 'accountCode', header: 'Code' },
            { accessorKey: 'accountName', header: 'Account Name' },
            { accessorKey: 'debitAmount', header: 'Debit (Dr)', cell: ({ row }) => <span className="erp-mono erp-fg-success">{formatInr(row.original.debitAmount ?? 0)}</span>, meta: { align: 'right' } },
            { accessorKey: 'creditAmount', header: 'Credit (Cr)', cell: ({ row }) => <span className="erp-mono erp-fg-danger">{formatInr(row.original.creditAmount ?? 0)}</span>, meta: { align: 'right' } },
            { accessorKey: 'lineNarration', header: 'Remarks' },
          ]}
        />
      </ModalFrame>

      {/* Account Ledger Drill-down Modal */}
      <ModalFrame open={Boolean(ledgerCode)} size="xl" title={`Account Ledger — ${ledgerCode ?? ''}`} subtitle={`${ledgerQ.data?.account?.accountName ?? ''} • Closing: ${formatInr(ledgerQ.data?.closingBalance ?? 0)} ${ledgerQ.data?.closingBalanceType ?? ''}`} icon="ledger" onClose={() => setLedgerCode(null)}>
        <ErpDataTable
          data={(ledgerQ.data?.entries ?? []).map((e, i) => ({ ...e, id: `${e.journalEntryId ?? i}-${i}` }))}
          columns={[
            { accessorKey: 'entryDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.entryDate) },
            { accessorKey: 'entryNumber', header: 'Voucher No.' },
            { accessorKey: 'entryType', header: 'Type' },
            { accessorKey: 'referenceNo', header: 'Reference' },
            { accessorKey: 'narration', header: 'Narration' },
            { accessorKey: 'debitAmount', header: 'Debit (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-success">{formatInr(row.original.debitAmount ?? 0)}</span>, meta: { align: 'right' } },
            { accessorKey: 'creditAmount', header: 'Credit (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-danger">{formatInr(row.original.creditAmount ?? 0)}</span>, meta: { align: 'right' } },
            { accessorKey: 'runningBalance', header: 'Balance (₹)', cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(row.original.runningBalance ?? 0)} {row.original.balanceType ?? ''}</span>, meta: { align: 'right' } },
          ]}
        />
      </ModalFrame>

      {/* New/Edit COA Account Modal */}
      <ModalFrame open={Boolean(coaModal)} title={coaModal?.id ? 'Edit Account' : 'New Account'} icon="ledger" onClose={() => setCoaModal(null)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); if (coaModal) saveCoaMut.mutate(coaModal); }}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Account Code" required htmlFor="coa-c"><ErpInput id="coa-c" value={coaModal?.accountCode ?? ''} onChange={(e) => setCoaModal((p) => ({ ...p, accountCode: e.target.value }))} /></FormField>
            <FormField label="Account Name" required htmlFor="coa-n"><ErpInput id="coa-n" value={coaModal?.accountName ?? ''} onChange={(e) => setCoaModal((p) => ({ ...p, accountName: e.target.value }))} /></FormField>
            <FormField label="Account Type" required htmlFor="coa-t">
              <ErpSelect id="coa-t" value={coaModal?.accountType ?? 'ASSET'} onChange={(e) => setCoaModal((p) => ({ ...p, accountType: e.target.value }))}>
                {['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'].map((t) => <option key={t} value={t}>{t}</option>)}
              </ErpSelect>
            </FormField>
            <FormField label="Opening Balance (₹)" htmlFor="coa-ob"><ErpInput id="coa-ob" type="number" step="0.01" value={String(coaModal?.openingBalance ?? 0)} onChange={(e) => setCoaModal((p) => ({ ...p, openingBalance: Number(e.target.value) || 0 }))} /></FormField>
          </div>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setCoaModal(null)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" icon="save" disabled={saveCoaMut.isPending}>Save Account</ErpButton>
          </div>
        </form>
      </ModalFrame>

      {/* New Journal Voucher Modal */}
      <ModalFrame open={newJournalOpen} size="lg" title="New Manual Journal Voucher" icon="create" onClose={() => setNewJournalOpen(false)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); saveJournalMut.mutate(); }}>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <FormField label="Entry Date" required htmlFor="nj-d"><ErpDatePicker value={njDate} onChange={setNjDate} /></FormField>
            <FormField label="Voucher Type" htmlFor="nj-t">
              <ErpSelect id="nj-t" value={njType} onChange={(e) => setNjType(e.target.value)}>
                {['GENERAL', 'EXPENSE', 'CONTRA', 'ADJUSTMENT'].map((t) => <option key={t} value={t}>{t}</option>)}
              </ErpSelect>
            </FormField>
            <FormField label="Narration" required htmlFor="nj-nar"><ErpInput id="nj-nar" value={njNarration} onChange={(e) => setNjNarration(e.target.value)} /></FormField>
          </div>
          <div className="space-y-2">
            {njLines.map((ln, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <ErpSelect value={ln.accountCode} onChange={(e) => setNjLines((p) => p.map((r, i) => (i === idx ? { ...r, accountCode: e.target.value } : r)))}>
                  <option value="">Select Account...</option>
                  {accounts.map((a) => <option key={a.accountCode} value={a.accountCode}>{a.accountCode} — {a.accountName}</option>)}
                </ErpSelect>
                <ErpInput type="number" step="0.01" placeholder="Debit ₹" value={ln.debit} onChange={(e) => setNjLines((p) => p.map((r, i) => (i === idx ? { ...r, debit: e.target.value } : r)))} />
                <ErpInput type="number" step="0.01" placeholder="Credit ₹" value={ln.credit} onChange={(e) => setNjLines((p) => p.map((r, i) => (i === idx ? { ...r, credit: e.target.value } : r)))} />
                <ErpInput placeholder="Line memo" value={ln.memo} onChange={(e) => setNjLines((p) => p.map((r, i) => (i === idx ? { ...r, memo: e.target.value } : r)))} />
              </div>
            ))}
            <ErpButton size="sm" roleVariant="secondary" icon="create" onClick={() => setNjLines((p) => [...p, { accountCode: '', debit: '', credit: '', memo: '' }])}>Add Line</ErpButton>
          </div>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setNewJournalOpen(false)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" icon="save" disabled={saveJournalMut.isPending}>Post Journal</ErpButton>
          </div>
        </form>
      </ModalFrame>

      {/* Reverse, Period Lock, Health, Close Year, Cost Centre modals */}
      <ModalFrame open={Boolean(reverseTarget)} title={`Reverse Voucher — ${reverseTarget?.entryNumber ?? ''}`} icon="return" size="sm" onClose={() => setReverseTarget(null)}>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); reverseMut.mutate(); }}>
          <FormField label="Reason for Reversal" required htmlFor="rev-r"><ErpTextarea id="rev-r" value={reverseReason} onChange={(e) => setReverseReason(e.target.value)} /></FormField>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setReverseTarget(null)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="delete">Confirm Reverse</ErpButton></div>
        </form>
      </ModalFrame>

      <ModalFrame open={lockOpen} title="Period Lock / Books Freeze" icon="lock" size="sm" onClose={() => setLockOpen(false)}>
        <div className="space-y-3">
          <FormField label="Locked Until Date (blank to unlock)" htmlFor="pl-dt"><ErpDatePicker value={lockDate} onChange={setLockDate} /></FormField>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setLockOpen(false)}>Cancel</ErpButton><ErpButton roleVariant="save" onClick={() => lockMut.mutate()}>Save Lock</ErpButton></div>
        </div>
      </ModalFrame>

      <ModalFrame open={healthOpen} size="lg" title="GL Reconciliation Health Check" icon="approve" onClose={() => setHealthOpen(false)} footer={
        <div className="flex justify-end gap-2">
          <ErpButton roleVariant="save" size="sm" icon="refresh" disabled={repairGlMut.isPending} onClick={() => repairGlMut.mutate()}>Auto-Post Missing GL</ErpButton>
          <ErpButton roleVariant="ghost" size="sm" onClick={() => setHealthOpen(false)}>Close</ErpButton>
        </div>
      }>
        <div className="space-y-3 text-xs">
          <KpiCardRow items={[
            { id: 'unp', label: 'Unposted Docs', value: String(healthQ.data?.unpostedCount ?? 0), icon: 'warning', tone: 'warning' },
            { id: 'mis', label: 'Mismatches', value: String(healthQ.data?.mismatchCount ?? 0), icon: 'reject', tone: 'danger' },
            { id: 'bnk', label: 'Unmatched Bank', value: String(healthQ.data?.unmatchedBankCount ?? 0), icon: 'bank', tone: 'orange' },
            { id: 'drf', label: 'Draft Journals', value: String(healthQ.data?.draftJournalCount ?? 0), icon: 'edit', tone: 'info' },
          ]} />
          {(healthQ.data?.varianceNotes ?? []).map((n, i) => <div key={i} className="erp-card p-2">{n}</div>)}
        </div>
      </ModalFrame>

      <ModalFrame open={closeYearOpen} title="Close Fiscal Year" icon="calendar" size="sm" onClose={() => setCloseYearOpen(false)}>
        <div className="space-y-3">
          <FormField label="Fiscal Year Label" htmlFor="fy-lbl"><ErpInput id="fy-lbl" value={fyLabel} onChange={(e) => setFyLabel(e.target.value)} /></FormField>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setCloseYearOpen(false)}>Cancel</ErpButton><ErpButton roleVariant="delete" onClick={() => closeYearMut.mutate()}>Execute Year Close</ErpButton></div>
        </div>
      </ModalFrame>

      <ModalFrame open={ccModalOpen} title="New Cost Centre" icon="layers" size="sm" onClose={() => setCcModalOpen(false)}>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); saveCcMut.mutate(); }}>
          <FormField label="Code" required htmlFor="cc-c"><ErpInput id="cc-c" value={ccForm.code} onChange={(e) => setCcForm((p) => ({ ...p, code: e.target.value }))} /></FormField>
          <FormField label="Name" required htmlFor="cc-n"><ErpInput id="cc-n" value={ccForm.name} onChange={(e) => setCcForm((p) => ({ ...p, name: e.target.value }))} /></FormField>
          <FormField label="Category" htmlFor="cc-cat">
            <ErpSelect id="cc-cat" value={ccForm.category} onChange={(e) => setCcForm((p) => ({ ...p, category: e.target.value }))}>
              {['DEPARTMENT', 'PROJECT', 'BRANCH', 'EVENT'].map((c) => <option key={c} value={c}>{c}</option>)}
            </ErpSelect>
          </FormField>
          <FormField label="Annual Budget (₹)" htmlFor="cc-b"><ErpInput id="cc-b" type="number" step="0.01" value={ccForm.budgetAmount} onChange={(e) => setCcForm((p) => ({ ...p, budgetAmount: e.target.value }))} /></FormField>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setCcModalOpen(false)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="save">Save</ErpButton></div>
        </form>
      </ModalFrame>
    </div>
  );
}
