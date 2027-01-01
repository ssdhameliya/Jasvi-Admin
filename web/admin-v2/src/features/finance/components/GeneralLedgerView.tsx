import { useEffect, useMemo, useState, type FormEvent } from 'react';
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
import { PostingFlowModal } from '../../sales/components/PostingFlowModal';
import { apiRequest } from '../../../core/api/httpClient';
import { useAuth } from '../../../core/auth/permissions';
import { useDeepLink } from '../../../core/navigation/deepLinkRouter';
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
import { triggerCsvDownload, triggerMultiSheetXlsxDownload, triggerXlsxDownload } from '../../../core/export/exportCsv';
import { openPrintableRegisterPdf } from '../../../core/export/exportRegister';
import { useSettings } from '../../../core/settings/settingsStore';

type GlTab = 'JOURNALS' | 'COA' | 'TB' | 'PNL' | 'BS' | 'DAYBOOK' | 'COST_CENTERS';

interface CostCenterListItem {
  id?: number;
  code: string;
  name?: string;
  category?: string;
  budgetAmount?: number;
  active?: boolean;
}

const SUMMARY_CODES = new Set(['', '-', '—', '4099', '5099', 'TRADING', 'COGS', 'FINAL', 'INDIRECT']);

function isDrillableCode(code?: string | null): boolean {
  const c = (code ?? '').trim();
  return Boolean(c) && !SUMMARY_CODES.has(c.toUpperCase());
}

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
  const [jStatus, setJStatus] = useState('ACTIVE');
  const [jQuickView, setJQuickView] = useState('ALL');
  const [inspectJournal, setInspectJournal] = useState<JournalEntryDto | null>(null);
  const [reverseTarget, setReverseTarget] = useState<JournalEntryDto | null>(null);
  const [reverseDate, setReverseDate] = useState(() => todayBusinessIso());
  const [reverseReason, setReverseReason] = useState('');

  // Posting Flow
  const [postingDoc, setPostingDoc] = useState<{ type: string; no: string } | null>(null);

  // COA, TB, P&L & Ledger drill-down
  const [coaSearch, setCoaSearch] = useState('');
  const [coaType, setCoaType] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [tbSearch, setTbSearch] = useState('');
  const [plSearch, setPlSearch] = useState('');
  const [ledgerCode, setLedgerCode] = useState<string | null>(null);
  const [coaModal, setCoaModal] = useState<Partial<AccountDto> | null>(null);

  // Day Book & Cost Centres
  const [dbType, setDbType] = useState('ALL');
  const [dbCostCenter, setDbCostCenter] = useState('');
  const [dbSearch, setDbSearch] = useState('');
  const [ccModalOpen, setCcModalOpen] = useState(false);
  const [ccForm, setCcForm] = useState<{ id?: number; code: string; name: string; category: string; budgetAmount: string; active: boolean }>({
    code: '',
    name: '',
    category: 'DEPARTMENT',
    budgetAmount: '0',
    active: true,
  });

  // Period Lock / Health / Close Year / New Journal
  const [lockOpen, setLockOpen] = useState(false);
  const [lockDate, setLockDate] = useState('');
  const [healthOpen, setHealthOpen] = useState(false);
  const [closeYearOpen, setCloseYearOpen] = useState(false);
  const [fyLabel, setFyLabel] = useState('FY 2025-26');
  const [fyFrom, setFyFrom] = useState(initRange.from ?? '');
  const [fyTo, setFyTo] = useState(initRange.to ?? todayBusinessIso());
  const [fyLockPeriod, setFyLockPeriod] = useState(true);

  const [newJournalOpen, setNewJournalOpen] = useState(false);
  const [njDate, setNjDate] = useState(() => todayBusinessIso());
  const [njType, setNjType] = useState('GENERAL');
  const [njRefNo, setNjRefNo] = useState('');
  const [njNarration, setNjNarration] = useState('');
  const [njLines, setNjLines] = useState<{ accountCode: string; costCenter: string; debit: string; credit: string; memo: string }[]>([
    { accountCode: '', costCenter: '', debit: '', credit: '', memo: '' },
    { accountCode: '', costCenter: '', debit: '', credit: '', memo: '' },
  ]);

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { state: settings } = useSettings();
  const { session, isAdmin, hasPermission } = useAuth();
  const canLockPeriod = isAdmin || hasPermission('GENERAL_LEDGER.LOCK_PERIOD');
  const canCloseYear = isAdmin || hasPermission('GENERAL_LEDGER.CLOSE_YEAR');
  const canCreateJournal = isAdmin || hasPermission('GENERAL_LEDGER.CREATE_JOURNAL');
  const canGlExport = isAdmin || hasPermission('GENERAL_LEDGER.EXPORT');
  const { pending, consumeForView, openDeepLink } = useDeepLink();

  const invalidateAllGl = () => {
    void qc.invalidateQueries({ queryKey: ['acc'] });
    void qc.invalidateQueries({ queryKey: ['gl'] });
    void qc.invalidateQueries({ queryKey: ['fin'] });
  };

  // Consume deep links targeting 'finance' or 'general-ledger' (e.g. JV-0042, ACCOUNT_LEDGER)
  useEffect(() => {
    const dl = consumeForView('finance') ?? consumeForView('general-ledger');
    if (!dl) return;
    const ref = (dl.reference ?? '').trim();
    const mod = (dl.moduleKey ?? '').toUpperCase();
    if (mod === 'ACCOUNT_LEDGER' && ref) {
      setSubTab('COA');
      setLedgerCode(ref);
      return;
    }
    if (ref && (mod === 'JOURNAL' || ref.toUpperCase().startsWith('JV') || ref.toUpperCase().startsWith('JRN'))) {
      setSubTab('JOURNALS');
      setJSearch(ref);
      setJPage(1);
      setPostingDoc({ type: 'JOURNAL', no: ref });
      return;
    }
    if (ref) {
      setSubTab('JOURNALS');
      setJSearch(ref);
      setJPage(1);
    }
  }, [pending, consumeForView]);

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

  const ccListQ = useQuery({
    queryKey: ['gl', 'cost-centers-list'],
    queryFn: async ({ signal }) => {
      const res = await apiRequest<CostCenterListItem[]>('/api/gl/cost-centers', { signal });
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

  const effectiveJStatus = jQuickView === 'DRAFTS' ? 'DRAFT' : jQuickView === 'CANCELLED' ? 'CANCELLED' : jStatus;
  const effectiveJFrom = jQuickView === 'DAY_BOOK_TODAY' ? todayBusinessIso() : fromDate;
  const effectiveJTo = jQuickView === 'DAY_BOOK_TODAY' ? todayBusinessIso() : toDate;

  const journalsQ = useQuery({
    queryKey: ['acc', 'journals', jPage, jType, effectiveJStatus, jSearch, effectiveJFrom, effectiveJTo, jQuickView],
    enabled: subTab === 'JOURNALS',
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams({ page: String(jPage - 1), size: '50' });
      if (effectiveJFrom) p.set('fromDate', effectiveJFrom);
      if (effectiveJTo) p.set('toDate', effectiveJTo);
      if (jType) p.set('entryType', jType);
      if (effectiveJStatus && effectiveJStatus !== 'ALL') p.set('status', effectiveJStatus);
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
    queryKey: ['gl', 'daybook', fromDate, toDate, dbType, dbCostCenter, dbSearch],
    enabled: subTab === 'DAYBOOK',
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams();
      if (fromDate) p.set('fromDate', fromDate);
      if (toDate) p.set('toDate', toDate);
      if (dbType !== 'ALL') p.set('voucherType', dbType);
      if (dbCostCenter) p.set('costCenter', dbCostCenter);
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

  const accounts = useMemo(() => coaQ.data ?? [], [coaQ.data]);
  const accountByCode = useMemo(() => new Map(accounts.map((a) => [a.accountCode, a])), [accounts]);
  const costCenters = useMemo(() => ccListQ.data ?? [], [ccListQ.data]);

  const saveCoaMut = useMutation({
    mutationFn: async (a: Partial<AccountDto>) =>
      apiRequest(a.id ? `/api/accounting/accounts/${a.id}` : '/api/accounting/accounts', {
        method: a.id ? 'PUT' : 'POST',
        body: a.id
          ? {
              accountName: a.accountName,
              accountType: a.accountType,
              accountSubtype: a.accountSubtype ?? '',
              openingBalance: Number(a.openingBalance ?? 0),
              isActive: a.isActive !== false,
            }
          : {
              accountCode: a.accountCode,
              accountName: a.accountName,
              accountType: a.accountType,
              accountSubtype: a.accountSubtype ?? '',
              openingBalance: Number(a.openingBalance ?? 0),
              isActive: a.isActive !== false,
            },
      }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Account Saved' });
      setCoaModal(null);
      invalidateAllGl();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Account Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const saveJournalMut = useMutation({
    mutationFn: async (status: 'POSTED' | 'DRAFT') => {
      const lines = njLines
        .filter((l) => l.accountCode && (Number(l.debit) > 0 || Number(l.credit) > 0))
        .map((l) => {
          const acct = accountByCode.get(l.accountCode);
          return {
            accountId: acct?.id ?? null,
            accountCode: l.accountCode,
            debitAmount: Number(l.debit) || 0,
            creditAmount: Number(l.credit) || 0,
            lineNarration: l.memo,
            costCenter: l.costCenter || undefined,
          };
        });
      const dr = lines.reduce((s, l) => s + l.debitAmount, 0);
      const cr = lines.reduce((s, l) => s + l.creditAmount, 0);
      if (lines.length < 2 || Math.abs(dr - cr) > 0.01) {
        throw new Error('Journal must have at least 2 lines and Debit must equal Credit.');
      }
      return apiRequest('/api/accounting/journal-entries', {
        method: 'POST',
        body: {
          entryDate: njDate,
          entryType: njType,
          referenceType: 'MANUAL',
          referenceNo: njRefNo.trim() || undefined,
          narration: njNarration.trim(),
          postedBy: session?.username ?? 'admin',
          status,
          lines,
        },
      });
    },
    onSuccess: (_res, status) => {
      pushToast({ tone: 'success', title: status === 'DRAFT' ? 'Journal Saved as Draft' : 'Journal Voucher Posted' });
      setNewJournalOpen(false);
      setNjNarration('');
      setNjRefNo('');
      setNjLines([
        { accountCode: '', costCenter: '', debit: '', credit: '', memo: '' },
        { accountCode: '', costCenter: '', debit: '', credit: '', memo: '' },
      ]);
      invalidateAllGl();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Journal Post Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const postDraftMut = useMutation({
    mutationFn: async (id: number) => apiRequest(`/api/accounting/journal-entries/${id}/post`, { method: 'POST' }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Draft Journal Posted to Ledger' });
      setInspectJournal(null);
      invalidateAllGl();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Post Draft Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const reverseMut = useMutation({
    mutationFn: async () => {
      if (!reverseTarget) throw new Error('Missing journal');
      return apiRequest(`/api/accounting/journal-entries/${reverseTarget.id}/reverse`, {
        method: 'POST',
        body: {
          reversalDate: reverseDate || todayBusinessIso(),
          reason: reverseReason.trim(),
          postedBy: session?.username ?? 'admin',
        },
      });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Journal Reversed' });
      setReverseTarget(null);
      setReverseReason('');
      setInspectJournal(null);
      invalidateAllGl();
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
      invalidateAllGl();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Repair Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const closeYearMut = useMutation({
    mutationFn: async () =>
      apiRequest('/api/accounting/fiscal-year-close', {
        method: 'POST',
        body: { fyLabel: fyLabel.trim(), fromDate: fyFrom, toDate: fyTo, lockPeriod: fyLockPeriod, closedBy: session?.username ?? 'admin' },
      }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Fiscal Year Closed', body: fyLabel });
      setCloseYearOpen(false);
      invalidateAllGl();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Year Close Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const saveCcMut = useMutation({
    mutationFn: async () =>
      apiRequest('/api/gl/cost-centers', {
        method: 'POST',
        body: { id: ccForm.id, code: ccForm.code, name: ccForm.name, category: ccForm.category, budgetAmount: Number(ccForm.budgetAmount) || 0, active: ccForm.active },
      }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Cost Centre Saved' });
      setCcModalOpen(false);
      invalidateAllGl();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const njTotalDr = njLines.reduce((s, l) => s + (Number(l.debit) || 0), 0);
  const njTotalCr = njLines.reduce((s, l) => s + (Number(l.credit) || 0), 0);
  const njBalanced = Math.abs(njTotalDr - njTotalCr) <= 0.01 && njTotalDr > 0;

  const filteredAccounts = useMemo(() => {
    const q = coaSearch.trim().toLowerCase();
    return accounts.filter((a) => {
      if (coaType && a.accountType !== coaType) return false;
      if (!q) return true;
      return `${a.accountCode} ${a.accountName} ${a.accountSubtype ?? ''}`.toLowerCase().includes(q);
    });
  }, [accounts, coaSearch, coaType]);

  const displayedJournals = useMemo(() => {
    const rows = journalsQ.data?.rows ?? [];
    if (jQuickView === 'CASH_BANK') return rows.filter((r) => /RECEIPT|PAYMENT|CONTRA/.test((r.entryType ?? '').toUpperCase()));
    if (jQuickView === 'GST') return rows.filter((r) => `${r.narration ?? ''} ${r.entryType ?? ''}`.toUpperCase().includes('GST'));
    if (jQuickView === 'MANUAL_REV') return rows.filter((r) => /GENERAL|ADJUSTMENT|REVERSAL|OPENING/.test((r.entryType ?? '').toUpperCase()));
    return rows;
  }, [journalsQ.data, jQuickView]);

  const copyRef = (val: string) => {
    void navigator.clipboard?.writeText(val);
    pushToast({ tone: 'info', title: 'Copied', body: val });
  };

  const jCols = useMemo<ColumnDef<JournalEntryDto>[]>(() => [
    { accessorKey: 'entryNumber', header: 'Voucher No.', cell: ({ row }) => <span className="erp-mono font-bold erp-fg-primary">{row.original.entryNumber || `#${row.original.id}`}</span> },
    { accessorKey: 'entryDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.entryDate) },
    { accessorKey: 'entryType', header: 'Type', cell: ({ row }) => <StatusBadge status={row.original.entryType || 'GENERAL'} tone="indigo" />, meta: { align: 'center' } },
    {
      accessorKey: 'referenceNo',
      header: 'Ref Document',
      cell: ({ row }) => {
        const ref = row.original.referenceNo;
        if (!ref) return '—';
        return (
          <ErpButton
            size="sm"
            roleVariant="ghost"
            onClick={(e) => {
              e.stopPropagation();
              openDeepLink({ moduleKey: row.original.referenceType, reference: ref, source: 'General Ledger' });
            }}
          >
            <span className="erp-mono erp-fg-primary">{ref}</span>
          </ErpButton>
        );
      },
    },
    { accessorKey: 'narration', header: 'Narration', cell: ({ row }) => row.original.narration || '—' },
    { accessorKey: 'totalDebit', header: 'Debit (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-success">{formatInr(row.original.totalDebit ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'totalCredit', header: 'Credit (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-danger">{formatInr(row.original.totalCredit ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status || 'POSTED'} />, meta: { align: 'center' } },
    {
      id: 'actions',
      header: 'Actions',
      cell: ({ row }) => {
        const j = row.original;
        const st = (j.status ?? 'POSTED').toUpperCase();
        const isDraft = st === 'DRAFT';
        const isPosted = st === 'POSTED' || st === 'ACTIVE';
        return (
          <ActionMenu items={[
            { id: 'view', label: 'View Details', icon: 'view', onSelect: () => setInspectJournal(j) },
            { id: 'flow', label: 'View Posting Flow', icon: 'ledger', onSelect: () => setPostingDoc({ type: j.referenceType || 'JOURNAL', no: j.referenceNo || j.entryNumber || String(j.id) }) },
            ...(j.referenceNo ? [{ id: 'open', label: 'Open Linked Document', icon: 'link' as const, onSelect: () => openDeepLink({ moduleKey: j.referenceType, reference: j.referenceNo, source: 'General Ledger' }) }] : []),
            { id: 'copy', label: 'Copy Voucher No.', icon: 'duplicate', onSelect: () => copyRef(j.entryNumber || String(j.id)) },
            ...(isDraft ? [{ id: 'post', label: 'Post to Ledger', icon: 'approve' as const, dividerBefore: true, onSelect: () => postDraftMut.mutate(j.id) }] : []),
            {
              id: 'rev',
              label: 'Reverse Voucher',
              icon: 'return',
              dividerBefore: !isDraft,
              disabled: !isPosted,
              onSelect: () => { setReverseDate(todayBusinessIso()); setReverseTarget(j); },
            },
          ]} />
        );
      },
      meta: { align: 'center' },
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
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

  const tbRows = useMemo(() => {
    const q = tbSearch.trim().toLowerCase();
    return (tbQ.data ?? [])
      .filter((r) => !q || `${r.accountCode} ${r.accountName} ${r.accountType ?? ''}`.toLowerCase().includes(q))
      .map((r, i) => ({ ...r, id: i }));
  }, [tbQ.data, tbSearch]);
  const tbTotalDr = tbRows.reduce((s, r) => s + Number(r.debitAmount ?? 0), 0);
  const tbTotalCr = tbRows.reduce((s, r) => s + Number(r.creditAmount ?? 0), 0);
  const tbTotalOpen = tbRows.reduce((s, r) => s + Number(r.openingBalance ?? 0), 0);
  const tbTotalClose = tbRows.reduce((s, r) => s + Number(r.closingBalance ?? 0), 0);

  const tbCols = useMemo<ColumnDef<TrialBalanceItemDto & { id: number }>[]>(() => [
    { accessorKey: 'accountCode', header: 'Code', cell: ({ row }) => <span className="erp-mono font-bold erp-fg-primary">{row.original.accountCode}</span> },
    { accessorKey: 'accountName', header: 'Account Head' },
    { accessorKey: 'accountType', header: 'Type', cell: ({ row }) => <StatusBadge status={row.original.accountType ?? '—'} tone="info" />, meta: { align: 'center' } },
    { accessorKey: 'openingBalance', header: 'Opening (₹)', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.openingBalance ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'debitAmount', header: 'Debit (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-success">{formatInr(row.original.debitAmount ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'creditAmount', header: 'Credit (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-danger">{formatInr(row.original.creditAmount ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'closingBalance', header: 'Closing (₹)', cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(row.original.closingBalance ?? 0)}</span>, meta: { align: 'right' } },
  ], []);

  const pnlTableRows = useMemo(() => {
    const q = plSearch.trim().toLowerCase();
    return [
      ...(pnlQ.data?.revenueLines ?? []).map((l, i) => ({ ...l, cat: 'REVENUE', id: `r-${i}` })),
      ...(pnlQ.data?.directExpenseLines ?? []).map((l, i) => ({ ...l, cat: 'DIRECT COST', id: `d-${i}` })),
      ...(pnlQ.data?.indirectExpenseLines ?? []).map((l, i) => ({ ...l, cat: 'INDIRECT EXPENSE', id: `e-${i}` })),
    ].filter((r) => !q || `${r.accountCode} ${r.accountName} ${r.cat} ${r.subtype ?? ''}`.toLowerCase().includes(q));
  }, [pnlQ.data, plSearch]);

  const bsRightRows = useMemo(() => {
    const base = [
      ...(bsQ.data?.liabilityLines ?? []).map((l, i) => ({ ...l, kind: 'LIABILITY', id: `l-${i}` })),
      ...(bsQ.data?.equityLines ?? []).map((l, i) => ({ ...l, kind: 'EQUITY', id: `e-${i}` })),
    ];
    if (bsQ.data && bsQ.data.currentPeriodNetProfit !== undefined) {
      base.push({
        accountCode: '—',
        accountName: 'Current Period Net Profit / (Loss)',
        subtype: 'CURRENT YEAR',
        balance: Number(bsQ.data.currentPeriodNetProfit ?? 0),
        kind: 'EQUITY',
        id: 'cur-np',
      });
    }
    return base;
  }, [bsQ.data]);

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
    {
      id: 'actions',
      header: 'Actions',
      cell: ({ row }) => (
        <ActionMenu items={[
          { id: 'flow', label: 'View Posting Flow', icon: 'ledger', onSelect: () => setPostingDoc({ type: row.original.referenceType || row.original.entryType || 'JOURNAL', no: row.original.referenceNo || row.original.entryNumber || String(row.original.entryId) }) },
          ...(row.original.referenceNo ? [{ id: 'src', label: 'Open Source Document', icon: 'link' as const, onSelect: () => openDeepLink({ moduleKey: row.original.referenceType || row.original.entryType, reference: row.original.referenceNo, source: 'Day Book' }) }] : []),
        ]} />
      ),
      meta: { align: 'center' },
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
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
    {
      id: 'actions',
      header: 'Actions',
      cell: ({ row }) => (
        <ActionMenu items={[
          {
            id: 'edit',
            label: 'Edit Cost Centre',
            icon: 'edit',
            onSelect: () => {
              const found = costCenters.find((c) => c.code === row.original.costCenterCode);
              setCcForm({
                id: found?.id,
                code: row.original.costCenterCode,
                name: row.original.costCenterName ?? '',
                category: row.original.category ?? 'DEPARTMENT',
                budgetAmount: String(row.original.budgetAmount ?? 0),
                active: found?.active !== false,
              });
              setCcModalOpen(true);
            },
          },
          {
            id: 'db',
            label: 'View in Day Book',
            icon: 'ledger',
            onSelect: () => {
              setDbCostCenter(row.original.costCenterCode);
              setSubTab('DAYBOOK');
            },
          },
        ]} />
      ),
      meta: { align: 'center' },
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [costCenters]);

  const totalAssets = Number(bsQ.data?.totalAssets ?? 0);
  const totalLiab = Number(bsQ.data?.totalLiabilities ?? 0);
  const totalRev = Number(pnlQ.data?.totalRevenue ?? 0);
  const totalExp = Number(pnlQ.data?.totalDirectExpense ?? 0) + Number(pnlQ.data?.totalIndirectExpense ?? 0);
  const netProfit = Number(pnlQ.data?.netProfit ?? 0);
  const healthCritical = Number(healthQ.data?.unpostedCount ?? 0) + Number(healthQ.data?.mismatchCount ?? 0);
  const healthAdvisory = Number(healthQ.data?.unmatchedBankCount ?? 0) + Number(healthQ.data?.draftJournalCount ?? 0) + Number(healthQ.data?.pendingApprovalsCount ?? 0);

  const exportTbXlsx = () =>
    triggerXlsxDownload('trial-balance.xlsx', 'Trial Balance', ['Code', 'Account', 'Type', 'Opening', 'Debit', 'Credit', 'Closing'], tbRows.map((r) => [r.accountCode, r.accountName, r.accountType, Number(r.openingBalance ?? 0), Number(r.debitAmount ?? 0), Number(r.creditAmount ?? 0), Number(r.closingBalance ?? 0)]));
  const exportTbCsv = () =>
    triggerCsvDownload('trial-balance.csv', ['Code', 'Account', 'Type', 'Opening', 'Debit', 'Credit', 'Closing'], tbRows.map((r) => [r.accountCode, r.accountName, r.accountType, Number(r.openingBalance ?? 0), Number(r.debitAmount ?? 0), Number(r.creditAmount ?? 0), Number(r.closingBalance ?? 0)]));

  const exportJournalXlsx = () =>
    triggerXlsxDownload('journal-vouchers.xlsx', 'Journal Vouchers', ['Voucher No', 'Date', 'Type', 'Reference', 'Narration', 'Debit', 'Credit', 'Status'], displayedJournals.map((j) => [j.entryNumber, j.entryDate, j.entryType, j.referenceNo, j.narration, Number(j.totalDebit ?? 0), Number(j.totalCredit ?? 0), j.status]));
  const exportJournalCsv = () =>
    triggerCsvDownload('journal-vouchers.csv', ['Voucher No', 'Date', 'Type', 'Reference', 'Narration', 'Debit', 'Credit', 'Status'], displayedJournals.map((j) => [j.entryNumber, j.entryDate, j.entryType, j.referenceNo, j.narration, Number(j.totalDebit ?? 0), Number(j.totalCredit ?? 0), j.status]));

  const exportTbPdf = () =>
    openPrintableRegisterPdf({
      title: subTab === 'JOURNALS' ? 'Journal Vouchers Register' : 'Trial Balance',
      companyName: settings.companyName,
      subtitle: `${fromDate || 'All'} to ${toDate || 'Today'}`,
      headers: subTab === 'JOURNALS' ? ['Voucher No', 'Date', 'Type', 'Reference', 'Debit', 'Credit', 'Status'] : ['Code', 'Account Head', 'Type', 'Opening', 'Debit', 'Credit', 'Closing'],
      rows: subTab === 'JOURNALS'
        ? displayedJournals.map((j) => [j.entryNumber ?? '', formatBusinessDate(j.entryDate), j.entryType ?? '', j.referenceNo ?? '', formatInr(j.totalDebit ?? 0), formatInr(j.totalCredit ?? 0), j.status ?? 'POSTED'])
        : tbRows.map((r) => [r.accountCode, r.accountName, r.accountType ?? '', formatInr(r.openingBalance ?? 0), formatInr(r.debitAmount ?? 0), formatInr(r.creditAmount ?? 0), formatInr(r.closingBalance ?? 0)]),
      moduleName: 'GENERAL_LEDGER',
    });

  const exportGlWorkbook = () =>
    triggerMultiSheetXlsxDownload('general-ledger-pack.xlsx', [
      { sheetName: 'Journals', headers: ['Voucher No', 'Date', 'Type', 'Reference', 'Narration', 'Debit', 'Credit', 'Status'], rows: displayedJournals.map((j) => [j.entryNumber, j.entryDate, j.entryType, j.referenceNo, j.narration, j.totalDebit, j.totalCredit, j.status]) },
      { sheetName: 'Chart of Accounts', headers: ['Code', 'Name', 'Type', 'Subtype', 'Opening', 'Balance', 'Active'], rows: accounts.map((a) => [a.accountCode, a.accountName, a.accountType, a.accountSubtype ?? '', a.openingBalance ?? 0, a.currentBalance ?? 0, a.isActive === false ? 'NO' : 'YES']) },
      { sheetName: 'Trial Balance', headers: ['Code', 'Account', 'Type', 'Opening', 'Debit', 'Credit', 'Closing'], rows: tbRows.map((r) => [r.accountCode, r.accountName, r.accountType, r.openingBalance, r.debitAmount, r.creditAmount, r.closingBalance]) },
      { sheetName: 'Profit & Loss', headers: ['Category', 'Code', 'Account', 'Subtype', 'Amount'], rows: pnlTableRows.map((r) => [r.cat, r.accountCode, r.accountName, r.subtype ?? '', r.amount ?? 0]) },
      { sheetName: 'Balance Sheet', headers: ['Side', 'Code', 'Account', 'Subtype', 'Balance'], rows: [...(bsQ.data?.assetLines ?? []).map((l) => ['ASSET', l.accountCode, l.accountName, l.subtype ?? '', l.balance ?? 0]), ...bsRightRows.map((l) => [l.kind, l.accountCode, l.accountName, l.subtype ?? '', l.balance ?? 0])] },
    ]);

  const exportTallyXml = async () => {
    try {
      const res = await apiRequest<{ xml?: string; content?: string }>('/api/tally-automation/erp-vouchers/xml', {
        method: 'POST',
        body: { fromDate: fromDate || undefined, toDate: toDate || undefined, companyName: settings.companyName },
      });
      const xml = typeof res.data === 'string' ? res.data : res.data?.xml ?? res.data?.content ?? '';
      if (!xml) {
        pushToast({ tone: 'warning', title: 'Empty Tally XML', body: 'No vouchers returned for the selected period.' });
        return;
      }
      const url = URL.createObjectURL(new Blob([xml], { type: 'application/xml;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `tally-vouchers-${fromDate || 'all'}-${toDate || 'today'}.xml`;
      a.click();
      URL.revokeObjectURL(url);
      pushToast({ tone: 'success', title: 'TallyPrime XML Exported' });
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Tally XML Export Failed', body: err instanceof Error ? err.message : 'Error' });
    }
  };

  const ccSummaryRows = ccQ.data ?? [];
  const ccTotalRev = ccSummaryRows.reduce((s, c) => s + Number(c.revenue ?? 0), 0);
  const ccTotalExp = ccSummaryRows.reduce((s, c) => s + Number(c.expense ?? 0), 0);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={periodLockQ.data?.active ? `Books Locked <= ${periodLockQ.data.lockedUntil}` : 'Books Open'} tone={periodLockQ.data?.active ? 'danger' : 'success'} />
          <ErpButton size="sm" roleVariant={healthCritical > 0 ? 'warning' : 'secondary'} icon="approve" onClick={() => setHealthOpen(true)}>
            GL Health: {healthCritical > 0 ? `${healthCritical} Critical` : healthAdvisory > 0 ? `${healthAdvisory} Advisory` : 'Balanced'}
          </ErpButton>
        </div>
        <div className="flex flex-wrap gap-2">
          <ErpButton size="sm" roleVariant="secondary" icon="lock" disabled={!canLockPeriod} onClick={() => { setLockDate(periodLockQ.data?.lockedUntil ?? ''); setLockOpen(true); }}>Period Lock</ErpButton>
          <ErpButton size="sm" roleVariant="secondary" icon="calendar" disabled={!canCloseYear} onClick={() => { setFyFrom(fromDate); setFyTo(toDate); setCloseYearOpen(true); }}>Close Fiscal Year</ErpButton>
          <ErpButton size="sm" roleVariant="create" icon="create" disabled={!canCreateJournal} onClick={() => setNewJournalOpen(true)}>New Journal Voucher</ErpButton>
          {canGlExport ? (
            <>
              <ErpButton size="sm" roleVariant="export" icon="excel" onClick={exportGlWorkbook}>5-Sheet Excel</ErpButton>
              <ErpButton size="sm" roleVariant="export" icon="export" onClick={() => void exportTallyXml()}>Tally XML</ErpButton>
              <ExportMenu onExportExcel={subTab === 'JOURNALS' ? exportJournalXlsx : exportTbXlsx} onExportCsv={subTab === 'JOURNALS' ? exportJournalCsv : exportTbCsv} onExportPdf={exportTbPdf} />
            </>
          ) : null}
          <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={invalidateAllGl}>Refresh</ErpButton>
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

      <div className="flex flex-wrap items-center justify-between gap-2">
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
        <div className="flex flex-wrap gap-1.5">
          <ErpButton size="sm" roleVariant="secondary" icon="return" onClick={() => openDeepLink({ moduleKey: 'SALES_RETURN', reference: '', source: 'General Ledger' })}>Sales Returns</ErpButton>
          <ErpButton size="sm" roleVariant="secondary" icon="return" onClick={() => openDeepLink({ moduleKey: 'PURCHASE_RETURN', reference: '', source: 'General Ledger' })}>Purchase Returns</ErpButton>
          <ErpButton size="sm" roleVariant="secondary" icon="sales" onClick={() => openDeepLink({ moduleKey: 'CREDIT_NOTE', reference: '', source: 'General Ledger' })}>Credit Notes</ErpButton>
          <ErpButton size="sm" roleVariant="secondary" icon="purchase" onClick={() => openDeepLink({ moduleKey: 'DEBIT_NOTE', reference: '', source: 'General Ledger' })}>Debit Notes</ErpButton>
        </div>
      </div>

      {subTab === 'JOURNALS' ? (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <div className="flex-1 min-w-56"><ErpInput placeholder="Search voucher #, ref, narration..." value={jSearch} onChange={(e) => { setJSearch(e.target.value); setJPage(1); }} /></div>
            <ErpSelect value={jType} onChange={(e) => { setJType(e.target.value); setJPage(1); }}>
              <option value="">All Types</option>
              {['SALES', 'PURCHASE', 'RECEIPT', 'PAYMENT', 'GENERAL', 'EXPENSE', 'CONTRA', 'ADJUSTMENT', 'REVERSAL', 'CREDIT_NOTE', 'DEBIT_NOTE', 'OPENING_BALANCE'].map((t) => <option key={t} value={t}>{t}</option>)}
            </ErpSelect>
            <ErpSelect value={jStatus} onChange={(e) => { setJStatus(e.target.value); setJQuickView('ALL'); setJPage(1); }}>
              <option value="ACTIVE">Active (Posted + Draft)</option>
              <option value="POSTED">Posted Only</option>
              <option value="DRAFT">Draft Only</option>
              <option value="CANCELLED">Cancelled / Reversed</option>
              <option value="ALL">All Statuses</option>
            </ErpSelect>
            <ErpSelect value={jQuickView} onChange={(e) => { setJQuickView(e.target.value); setJPage(1); }}>
              <option value="ALL">Quick Book: All</option>
              <option value="DAY_BOOK_TODAY">Day Book (Today)</option>
              <option value="CASH_BANK">Cash &amp; Bank Book</option>
              <option value="GST">GST Ledgers</option>
              <option value="DRAFTS">Drafts Only</option>
              <option value="MANUAL_REV">Manual &amp; Reversals</option>
              <option value="CANCELLED">Cancelled / Superseded</option>
            </ErpSelect>
          </div>
          <ErpDataTable
            data={displayedJournals}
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
            <ErpButton size="sm" roleVariant="create" icon="create" onClick={() => setCoaModal({ accountCode: '', accountName: '', accountType: 'ASSET', accountSubtype: '', isActive: true, openingBalance: 0 })}>New Account</ErpButton>
          </div>
          <ErpDataTable data={filteredAccounts.map((a, i) => ({ ...a, id: a.id ?? i }))} columns={coaCols} onRowClick={(r) => setLedgerCode(r.accountCode)} />
        </div>
      ) : subTab === 'TB' ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="max-w-sm flex-1"><ErpInput placeholder="Search trial balance account..." value={tbSearch} onChange={(e) => setTbSearch(e.target.value)} /></div>
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span>Open: <strong className="erp-mono">{formatInr(tbTotalOpen)}</strong></span>
              <span>Dr: <strong className="erp-mono erp-fg-success">{formatInr(tbTotalDr)}</strong></span>
              <span>Cr: <strong className="erp-mono erp-fg-danger">{formatInr(tbTotalCr)}</strong></span>
              <span>Close: <strong className="erp-mono">{formatInr(tbTotalClose)}</strong></span>
              <StatusBadge status={Math.abs(tbTotalDr - tbTotalCr) <= 0.05 ? 'BALANCED' : `DIFF ${formatInr(tbTotalDr - tbTotalCr)}`} tone={Math.abs(tbTotalDr - tbTotalCr) <= 0.05 ? 'success' : 'danger'} />
            </div>
          </div>
          <ErpDataTable data={tbRows} columns={tbCols} hideCsvButton onExportCsv={exportTbCsv} onRowClick={(r) => { if (isDrillableCode(r.accountCode)) setLedgerCode(r.accountCode); }} />
        </div>
      ) : subTab === 'PNL' ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="max-w-sm flex-1"><ErpInput placeholder="Search P&L account..." value={plSearch} onChange={(e) => setPlSearch(e.target.value)} /></div>
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span>Revenue: <strong className="erp-mono erp-fg-success">{formatInr(pnlQ.data?.totalRevenue ?? 0)}</strong></span>
              <span>Direct: <strong className="erp-mono erp-fg-warning">{formatInr(pnlQ.data?.totalDirectExpense ?? 0)}</strong></span>
              <span>Gross Profit: <strong className="erp-mono erp-fg-primary">{formatInr(pnlQ.data?.grossProfit ?? 0)}</strong></span>
              <span>Indirect: <strong className="erp-mono erp-fg-orange">{formatInr(pnlQ.data?.totalIndirectExpense ?? 0)}</strong></span>
              <StatusBadge status={`Net: ${formatInr(pnlQ.data?.netProfit ?? 0)} (${(pnlQ.data?.netMarginPercent ?? 0).toFixed(1)}%)`} tone={(pnlQ.data?.netProfit ?? 0) >= 0 ? 'success' : 'danger'} />
            </div>
          </div>
          <ErpDataTable
            data={pnlTableRows}
            columns={[
              { accessorKey: 'cat', header: 'Category', cell: ({ row }) => <StatusBadge status={row.original.cat} tone={row.original.cat === 'REVENUE' ? 'success' : 'warning'} />, meta: { align: 'center' } },
              { accessorKey: 'accountCode', header: 'Code', cell: ({ row }) => <span className="erp-mono font-bold erp-fg-primary">{row.original.accountCode}</span> },
              { accessorKey: 'accountName', header: 'Account Head' },
              { accessorKey: 'subtype', header: 'Subtype', cell: ({ row }) => row.original.subtype || '—' },
              { accessorKey: 'amount', header: 'Amount (₹)', cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(row.original.amount ?? 0)}</span>, meta: { align: 'right' } },
            ]}
            onRowClick={(r) => { if (isDrillableCode(r.accountCode)) setLedgerCode(r.accountCode); }}
          />
        </div>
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
              onRowClick={(r) => { if (isDrillableCode(r.accountCode)) setLedgerCode(r.accountCode); }}
            />
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-xs">Liabilities &amp; Equity — {formatInr(bsQ.data?.totalLiabilitiesAndEquity ?? 0)}</span>
              <StatusBadge status={bsQ.data?.balanced ? 'TALLIED (Assets = L+E)' : `DIFF: ${formatInr(bsQ.data?.difference ?? 0)}`} tone={bsQ.data?.balanced ? 'success' : 'danger'} />
            </div>
            <ErpDataTable
              data={bsRightRows}
              columns={[
                { accessorKey: 'accountCode', header: 'Code' },
                { accessorKey: 'accountName', header: 'Account Head' },
                { accessorKey: 'kind', header: 'Type' },
                { accessorKey: 'balance', header: 'Balance (₹)', cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(row.original.balance ?? 0)}</span>, meta: { align: 'right' } },
              ]}
              onRowClick={(r) => { if (isDrillableCode(r.accountCode)) setLedgerCode(r.accountCode); }}
            />
          </div>
        </div>
      ) : subTab === 'DAYBOOK' ? (
        <div className="space-y-2">
          <KpiCardRow items={[
            { id: 'db-cnt', label: 'Total Vouchers', value: String(dayBookQ.data?.voucherCount ?? 0), icon: 'ledger', tone: 'primary' },
            { id: 'db-dr', label: 'Total Debits (Dr)', value: formatInr(dayBookQ.data?.totalDebit ?? 0), icon: 'amount', tone: 'success' },
            { id: 'db-cr', label: 'Total Credits (Cr)', value: formatInr(dayBookQ.data?.totalCredit ?? 0), icon: 'warning', tone: 'danger' },
            { id: 'db-eq', label: 'Equilibrium', value: Math.abs((dayBookQ.data?.totalDebit ?? 0) - (dayBookQ.data?.totalCredit ?? 0)) <= 0.05 ? 'BALANCED' : 'DIFF', icon: 'approve', tone: 'teal' },
          ]} />
          <div className="flex flex-wrap gap-2">
            <ErpSelect value={dbType} onChange={(e) => setDbType(e.target.value)}>
              {['ALL', 'SALE', 'PURCHASE', 'RECEIPT', 'PAYMENT', 'JOURNAL', 'CREDIT_NOTE', 'DEBIT_NOTE', 'MFG_JOURNAL'].map((t) => <option key={t} value={t}>{t}</option>)}
            </ErpSelect>
            <ErpSelect value={dbCostCenter} onChange={(e) => setDbCostCenter(e.target.value)}>
              <option value="">All Cost Centres</option>
              {costCenters.map((c) => <option key={c.code} value={c.code}>{c.code} — {c.name ?? ''}</option>)}
            </ErpSelect>
            <div className="flex-1 min-w-56"><ErpInput placeholder="Search day book..." value={dbSearch} onChange={(e) => setDbSearch(e.target.value)} /></div>
            <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void dayBookQ.refetch()}>Refresh</ErpButton>
          </div>
          <ErpDataTable data={(dayBookQ.data?.entries ?? []).map((e) => ({ ...e, id: e.entryId }))} columns={dbCols} isLoading={dayBookQ.isLoading} />
        </div>
      ) : (
        <div className="space-y-2">
          <KpiCardRow items={[
            { id: 'cc-cnt', label: 'Active Cost Centres', value: String(ccSummaryRows.length), icon: 'layers', tone: 'primary' },
            { id: 'cc-rev', label: 'Attributed Revenue', value: formatInr(ccTotalRev), icon: 'sales', tone: 'success' },
            { id: 'cc-exp', label: 'Attributed Expense', value: formatInr(ccTotalExp), icon: 'purchase', tone: 'danger' },
            { id: 'cc-net', label: 'Net Contribution', value: formatInr(ccTotalRev - ccTotalExp), icon: 'statement', tone: 'teal' },
          ]} />
          <div className="flex justify-end gap-2">
            <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void ccQ.refetch()}>Refresh</ErpButton>
            <ErpButton size="sm" roleVariant="create" icon="create" onClick={() => { setCcForm({ code: '', name: '', category: 'DEPARTMENT', budgetAmount: '0', active: true }); setCcModalOpen(true); }}>New Cost Centre</ErpButton>
          </div>
          <ErpDataTable data={ccSummaryRows.map((c) => ({ ...c, id: c.costCenterCode }))} columns={ccCols} isLoading={ccQ.isLoading} />
        </div>
      )}

      {/* Inspect Journal Modal */}
      <ModalFrame
        open={Boolean(inspectJournal)}
        size="lg"
        title={`Journal Voucher — ${inspectJournal?.entryNumber ?? ''}`}
        subtitle={inspectJournal?.narration}
        icon="ledger"
        onClose={() => setInspectJournal(null)}
        footer={inspectJournal ? (
          <div className="flex flex-wrap justify-end gap-2 w-full">
            <ErpButton size="sm" roleVariant="secondary" icon="ledger" onClick={() => setPostingDoc({ type: inspectJournal.referenceType || 'JOURNAL', no: inspectJournal.referenceNo || inspectJournal.entryNumber || String(inspectJournal.id) })}>Posting Flow</ErpButton>
            {inspectJournal.referenceNo ? (
              <ErpButton size="sm" roleVariant="secondary" icon="link" onClick={() => openDeepLink({ moduleKey: inspectJournal.referenceType, reference: inspectJournal.referenceNo, source: 'Journal Inspect' })}>Open Linked Document</ErpButton>
            ) : null}
            <ErpButton size="sm" roleVariant="secondary" icon="duplicate" onClick={() => copyRef(inspectJournal.entryNumber || String(inspectJournal.id))}>Copy Voucher #</ErpButton>
            {(inspectJournal.status ?? '').toUpperCase() === 'DRAFT' ? (
              <ErpButton size="sm" roleVariant="approve" icon="approve" onClick={() => postDraftMut.mutate(inspectJournal.id)}>Post to Ledger</ErpButton>
            ) : null}
            {['POSTED', 'ACTIVE'].includes((inspectJournal.status ?? 'POSTED').toUpperCase()) ? (
              <ErpButton size="sm" roleVariant="delete" icon="return" onClick={() => { setReverseDate(todayBusinessIso()); setReverseTarget(inspectJournal); }}>Reverse Voucher</ErpButton>
            ) : null}
            <ErpButton size="sm" roleVariant="ghost" onClick={() => setInspectJournal(null)}>Close</ErpButton>
          </div>
        ) : null}
      >
        {inspectJournal ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="erp-card p-2"><div className="erp-fg-neutral">Date</div><div className="font-bold">{formatBusinessDate(inspectJournal.entryDate)}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Type</div><div className="mt-0.5"><StatusBadge status={inspectJournal.entryType || 'GENERAL'} tone="indigo" /></div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Status</div><div className="mt-0.5"><StatusBadge status={inspectJournal.status || 'POSTED'} /></div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Posted By</div><div className="font-bold">{inspectJournal.postedBy || '—'}</div></div>
            </div>
            <ErpDataTable
              data={(inspectJournal.lines ?? []).map((l, i) => ({ ...l, id: l.id ?? i }))}
              columns={[
                { accessorKey: 'accountCode', header: 'Code' },
                { accessorKey: 'accountName', header: 'Account Name' },
                { accessorKey: 'costCenter', header: 'Cost Centre', cell: ({ row }) => row.original.costCenter || '—' },
                { accessorKey: 'debitAmount', header: 'Debit (Dr)', cell: ({ row }) => <span className="erp-mono erp-fg-success">{formatInr(row.original.debitAmount ?? 0)}</span>, meta: { align: 'right' } },
                { accessorKey: 'creditAmount', header: 'Credit (Cr)', cell: ({ row }) => <span className="erp-mono erp-fg-danger">{formatInr(row.original.creditAmount ?? 0)}</span>, meta: { align: 'right' } },
                { accessorKey: 'lineNarration', header: 'Remarks' },
              ]}
            />
          </div>
        ) : null}
      </ModalFrame>

      {/* Account Ledger Drill-down Modal */}
      <ModalFrame open={Boolean(ledgerCode)} size="xl" title={`Account Ledger — ${ledgerCode ?? ''}`} subtitle={`${ledgerQ.data?.account?.accountName ?? ''} • Closing: ${formatInr(ledgerQ.data?.closingBalance ?? 0)} ${ledgerQ.data?.closingBalanceType ?? ''}`} icon="ledger" onClose={() => setLedgerCode(null)}>
        <div className="space-y-3 text-xs">
          <KpiCardRow items={[
            { id: 'al-op', label: 'Opening Balance', value: formatInr(ledgerQ.data?.openingBalance ?? 0), icon: 'calendar', tone: 'indigo' },
            { id: 'al-dr', label: 'Total Debit', value: formatInr(ledgerQ.data?.totalDebit ?? 0), icon: 'amount', tone: 'success' },
            { id: 'al-cr', label: 'Total Credit', value: formatInr(ledgerQ.data?.totalCredit ?? 0), icon: 'warning', tone: 'danger' },
            { id: 'al-cl', label: 'Closing Balance', value: `${formatInr(ledgerQ.data?.closingBalance ?? 0)} ${ledgerQ.data?.closingBalanceType ?? ''}`, icon: 'wallet', tone: 'primary' },
          ]} />
          <div className="flex justify-end">
            <ExportMenu
              onExportExcel={() => triggerXlsxDownload(`ledger-${ledgerCode ?? 'acct'}.xlsx`, 'Account Ledger', ['Date', 'Voucher', 'Type', 'Ref', 'Narration', 'Debit', 'Credit', 'Balance'], (ledgerQ.data?.entries ?? []).map((e) => [e.entryDate, e.entryNumber, e.entryType, e.referenceNo, e.narration, Number(e.debitAmount ?? 0), Number(e.creditAmount ?? 0), Number(e.runningBalance ?? 0)]))}
              onExportCsv={() => triggerCsvDownload(`ledger-${ledgerCode ?? 'acct'}.csv`, ['Date', 'Voucher', 'Type', 'Ref', 'Narration', 'Debit', 'Credit', 'Balance'], (ledgerQ.data?.entries ?? []).map((e) => [e.entryDate, e.entryNumber, e.entryType, e.referenceNo, e.narration, Number(e.debitAmount ?? 0), Number(e.creditAmount ?? 0), Number(e.runningBalance ?? 0)]))}
              onExportPdf={() => openPrintableRegisterPdf({ title: `Account Ledger — ${ledgerCode ?? ''}`, companyName: settings.companyName, headers: ['Date', 'Voucher', 'Type', 'Ref', 'Narration', 'Debit', 'Credit', 'Balance'], rows: (ledgerQ.data?.entries ?? []).map((e) => [formatBusinessDate(e.entryDate), e.entryNumber, e.entryType, e.referenceNo, e.narration, formatInr(e.debitAmount ?? 0), formatInr(e.creditAmount ?? 0), formatInr(e.runningBalance ?? 0)]), moduleName: 'GENERAL_LEDGER' })}
            />
          </div>
          <ErpDataTable
            data={(ledgerQ.data?.entries ?? []).map((e, i) => ({ ...e, id: `${e.journalEntryId ?? i}-${i}` }))}
            isLoading={ledgerQ.isLoading}
            onRowClick={(e) => setPostingDoc({ type: e.referenceType || 'JOURNAL', no: e.referenceNo || e.entryNumber || '' })}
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
        </div>
      </ModalFrame>

      {/* New/Edit COA Account Modal */}
      <ModalFrame open={Boolean(coaModal)} title={coaModal?.id ? 'Edit Account' : 'New Account'} icon="ledger" onClose={() => setCoaModal(null)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); if (coaModal) saveCoaMut.mutate(coaModal); }}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Account Code" required htmlFor="coa-c">
              <ErpInput id="coa-c" disabled={Boolean(coaModal?.id)} value={coaModal?.accountCode ?? ''} onChange={(e) => setCoaModal((p) => ({ ...p, accountCode: e.target.value }))} />
            </FormField>
            <FormField label="Account Name" required htmlFor="coa-n">
              <ErpInput id="coa-n" value={coaModal?.accountName ?? ''} onChange={(e) => setCoaModal((p) => ({ ...p, accountName: e.target.value }))} />
            </FormField>
            <FormField label="Account Type" required htmlFor="coa-t">
              <ErpSelect id="coa-t" disabled={Boolean(coaModal?.isSystem)} value={coaModal?.accountType ?? 'ASSET'} onChange={(e) => setCoaModal((p) => ({ ...p, accountType: e.target.value }))}>
                {['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'].map((t) => <option key={t} value={t}>{t}</option>)}
              </ErpSelect>
            </FormField>
            <FormField label="Subtype" htmlFor="coa-sub">
              <ErpInput id="coa-sub" value={coaModal?.accountSubtype ?? ''} placeholder="e.g. BANK, CASH, DEBTOR, INDIRECT" onChange={(e) => setCoaModal((p) => ({ ...p, accountSubtype: e.target.value }))} />
            </FormField>
            <FormField label="Opening Balance (₹)" htmlFor="coa-ob">
              <ErpInput id="coa-ob" type="number" step="0.01" value={String(coaModal?.openingBalance ?? 0)} onChange={(e) => setCoaModal((p) => ({ ...p, openingBalance: Number(e.target.value) || 0 }))} />
            </FormField>
            <div className="flex items-end pb-1">
              <ErpToggleSwitch checked={coaModal?.isActive !== false} disabled={Boolean(coaModal?.isSystem)} onChange={(v) => setCoaModal((p) => ({ ...p, isActive: v }))} label="Active Account" tone="success" />
            </div>
          </div>
          {coaModal?.isSystem ? <div className="erp-fg-warning text-xs font-semibold">System account — category and active status are protected.</div> : null}
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setCoaModal(null)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" icon="save" disabled={saveCoaMut.isPending}>Save Account</ErpButton>
          </div>
        </form>
      </ModalFrame>

      {/* New Journal Voucher Modal */}
      <ModalFrame open={newJournalOpen} size="xl" title="New Manual Journal Voucher" icon="create" onClose={() => setNewJournalOpen(false)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); saveJournalMut.mutate('POSTED'); }}>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <FormField label="Entry Date" required htmlFor="nj-d"><ErpDatePicker value={njDate} onChange={setNjDate} /></FormField>
            <FormField label="Voucher Type" htmlFor="nj-t">
              <ErpSelect id="nj-t" value={njType} onChange={(e) => setNjType(e.target.value)}>
                {['GENERAL', 'EXPENSE', 'CONTRA', 'ADJUSTMENT', 'OPENING_BALANCE'].map((t) => <option key={t} value={t}>{t}</option>)}
              </ErpSelect>
            </FormField>
            <FormField label="Reference No." htmlFor="nj-ref"><ErpInput id="nj-ref" value={njRefNo} onChange={(e) => setNjRefNo(e.target.value)} placeholder="Optional external ref" /></FormField>
            <FormField label="Narration" required htmlFor="nj-nar"><ErpInput id="nj-nar" value={njNarration} onChange={(e) => setNjNarration(e.target.value)} /></FormField>
          </div>
          <div className="space-y-2">
            {njLines.map((ln, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                <div className="sm:col-span-4">
                  <ErpSelect value={ln.accountCode} onChange={(e) => setNjLines((p) => p.map((r, i) => (i === idx ? { ...r, accountCode: e.target.value } : r)))}>
                    <option value="">Select Account...</option>
                    {accounts.map((a) => <option key={a.accountCode} value={a.accountCode}>{a.accountCode} — {a.accountName}</option>)}
                  </ErpSelect>
                </div>
                <div className="sm:col-span-2">
                  <ErpSelect value={ln.costCenter} onChange={(e) => setNjLines((p) => p.map((r, i) => (i === idx ? { ...r, costCenter: e.target.value } : r)))}>
                    <option value="">Cost Centre</option>
                    {costCenters.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
                  </ErpSelect>
                </div>
                <div className="sm:col-span-2">
                  <ErpInput type="number" step="0.01" placeholder="Debit ₹" value={ln.debit} onChange={(e) => setNjLines((p) => p.map((r, i) => (i === idx ? { ...r, debit: e.target.value, credit: e.target.value ? '' : r.credit } : r)))} />
                </div>
                <div className="sm:col-span-2">
                  <ErpInput type="number" step="0.01" placeholder="Credit ₹" value={ln.credit} onChange={(e) => setNjLines((p) => p.map((r, i) => (i === idx ? { ...r, credit: e.target.value, debit: e.target.value ? '' : r.debit } : r)))} />
                </div>
                <div className="sm:col-span-1">
                  <ErpInput placeholder="Memo" value={ln.memo} onChange={(e) => setNjLines((p) => p.map((r, i) => (i === idx ? { ...r, memo: e.target.value } : r)))} />
                </div>
                <div className="sm:col-span-1 flex justify-end">
                  <ErpButton size="sm" roleVariant="delete" icon="delete" disabled={njLines.length <= 2} onClick={() => setNjLines((p) => p.filter((_, i) => i !== idx))} />
                </div>
              </div>
            ))}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <ErpButton size="sm" roleVariant="secondary" icon="create" onClick={() => setNjLines((p) => [...p, { accountCode: '', costCenter: '', debit: '', credit: '', memo: '' }])}>Add Line</ErpButton>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span>Dr: <strong className="erp-mono erp-fg-success">{formatInr(njTotalDr)}</strong></span>
                <span>Cr: <strong className="erp-mono erp-fg-danger">{formatInr(njTotalCr)}</strong></span>
                <StatusBadge status={njBalanced ? 'BALANCED' : `DIFF ${formatInr(Math.abs(njTotalDr - njTotalCr))}`} tone={njBalanced ? 'success' : 'danger'} />
              </div>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setNewJournalOpen(false)}>Cancel</ErpButton>
            <ErpButton roleVariant="secondary" icon="save" disabled={saveJournalMut.isPending || !njBalanced} onClick={() => saveJournalMut.mutate('DRAFT')}>Save as Draft</ErpButton>
            <ErpButton type="submit" roleVariant="save" icon="approve" disabled={saveJournalMut.isPending || !njBalanced}>Post Journal Voucher</ErpButton>
          </div>
        </form>
      </ModalFrame>

      {/* Reverse Modal */}
      <ModalFrame open={Boolean(reverseTarget)} title={`Reverse Voucher — ${reverseTarget?.entryNumber ?? ''}`} icon="return" size="sm" onClose={() => setReverseTarget(null)}>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); reverseMut.mutate(); }}>
          <FormField label="Reversal Date" required htmlFor="rev-d"><ErpDatePicker id="rev-d" value={reverseDate} onChange={setReverseDate} /></FormField>
          <FormField label="Reason for Reversal" required htmlFor="rev-r"><ErpTextarea id="rev-r" value={reverseReason} onChange={(e) => setReverseReason(e.target.value)} /></FormField>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setReverseTarget(null)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="delete">Confirm Reverse</ErpButton></div>
        </form>
      </ModalFrame>

      {/* Period Lock */}
      <ModalFrame open={lockOpen} title="Period Lock / Books Freeze" icon="lock" size="sm" onClose={() => setLockOpen(false)}>
        <div className="space-y-3">
          <FormField label="Locked Until Date (blank to unlock)" htmlFor="pl-dt"><ErpDatePicker value={lockDate} onChange={setLockDate} /></FormField>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setLockOpen(false)}>Cancel</ErpButton><ErpButton roleVariant="save" onClick={() => lockMut.mutate()}>Save Lock</ErpButton></div>
        </div>
      </ModalFrame>

      {/* GL Reconciliation Health Check — Fixed B2 DTOs & Both Tables */}
      <ModalFrame
        open={healthOpen}
        size="xl"
        title="GL Reconciliation Health Check"
        icon="approve"
        onClose={() => setHealthOpen(false)}
        footer={
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="save" size="sm" icon="refresh" disabled={repairGlMut.isPending} onClick={() => repairGlMut.mutate()}>Auto-Post Missing GL &amp; Sync</ErpButton>
            <ErpButton roleVariant="ghost" size="sm" onClick={() => setHealthOpen(false)}>Close</ErpButton>
          </div>
        }
      >
        <div className="space-y-3 text-xs">
          <KpiCardRow items={[
            { id: 'unp', label: 'Unposted Docs', value: String(healthQ.data?.unpostedCount ?? 0), icon: 'warning', tone: 'warning' },
            { id: 'mis', label: 'Mismatches', value: String(healthQ.data?.mismatchCount ?? 0), icon: 'reject', tone: 'danger' },
            { id: 'bnk', label: 'Unmatched Bank', value: String(healthQ.data?.unmatchedBankCount ?? 0), icon: 'bank', tone: 'orange' },
            { id: 'drf', label: 'Draft Journals', value: String(healthQ.data?.draftJournalCount ?? 0), icon: 'edit', tone: 'info' },
            { id: 'apr', label: 'Pending Approvals', value: String(healthQ.data?.pendingApprovalsCount ?? 0), icon: 'makerChecker', tone: 'purple' },
          ]} />
          {(healthQ.data?.controls ?? []).length > 0 ? (
            <div className="space-y-1">
              <div className="font-bold">Subledger vs GL Controls</div>
              <ErpDataTable
                data={(healthQ.data?.controls ?? []).map((c, i) => ({ ...c, id: i }))}
                hideCsvButton
                onRowClick={(c) => { if (isDrillableCode(c.accountCode)) { setHealthOpen(false); setLedgerCode(c.accountCode ?? null); } }}
                columns={[
                  { accessorKey: 'area', header: 'Control Area' },
                  { accessorKey: 'accountCode', header: 'Code' },
                  { accessorKey: 'accountName', header: 'Account Name' },
                  { accessorKey: 'glBalance', header: 'GL Balance', cell: ({ row }) => formatInr(row.original.glBalance ?? 0), meta: { align: 'right' } },
                  { accessorKey: 'subledgerBalance', header: 'Subledger', cell: ({ row }) => formatInr(row.original.subledgerBalance ?? 0), meta: { align: 'right' } },
                  { accessorKey: 'variance', header: 'Variance', cell: ({ row }) => <span className={`erp-mono font-bold ${Math.abs(row.original.variance ?? 0) > 0.01 ? 'erp-fg-danger' : 'erp-fg-success'}`}>{formatInr(row.original.variance ?? 0)}</span>, meta: { align: 'right' } },
                  { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'OK'} />, meta: { align: 'center' } },
                ]}
              />
            </div>
          ) : null}
          {(healthQ.data?.unpostedDocuments ?? []).length > 0 ? (
            <div className="space-y-1">
              <div className="font-bold">Unposted Documents</div>
              <ErpDataTable
                data={(healthQ.data?.unpostedDocuments ?? []).map((u, i) => ({ ...u, id: i }))}
                hideCsvButton
                onRowClick={(u) => {
                  setHealthOpen(false);
                  openDeepLink({ moduleKey: u.docType, reference: u.docNo, recordId: u.docId, source: 'GL Health Check' });
                }}
                columns={[
                  { accessorKey: 'docType', header: 'Type', cell: ({ row }) => <StatusBadge status={row.original.docType ?? 'DOC'} tone="indigo" /> },
                  { accessorKey: 'docNo', header: 'Document No.' },
                  { accessorKey: 'date', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.date) },
                  { accessorKey: 'amount', header: 'Amount', cell: ({ row }) => formatInr(row.original.amount ?? 0), meta: { align: 'right' } },
                  { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'UNPOSTED'} tone="warning" /> },
                ]}
              />
            </div>
          ) : null}
          {(healthQ.data?.varianceNotes ?? []).map((n, i) => <div key={i} className="erp-card p-2">{n}</div>)}
        </div>
      </ModalFrame>

      {/* Close Fiscal Year — Fixed B6 */}
      <ModalFrame open={closeYearOpen} title="Close Fiscal Year" icon="calendar" size="sm" onClose={() => setCloseYearOpen(false)}>
        <div className="space-y-3 text-xs">
          <FormField label="Fiscal Year Label" required htmlFor="fy-lbl"><ErpInput id="fy-lbl" value={fyLabel} onChange={(e) => setFyLabel(e.target.value)} /></FormField>
          <div className="grid grid-cols-2 gap-2">
            <FormField label="From Date" required htmlFor="fy-from"><ErpDatePicker id="fy-from" value={fyFrom} onChange={setFyFrom} /></FormField>
            <FormField label="To Date" required htmlFor="fy-to"><ErpDatePicker id="fy-to" value={fyTo} onChange={setFyTo} /></FormField>
          </div>
          <ErpToggleSwitch checked={fyLockPeriod} onChange={setFyLockPeriod} label="Freeze / lock period through To Date after close" tone="warning" />
          <div className="erp-card p-2 erp-tone-warning">
            Executing year close will transfer net P&amp;L balances to Retained Earnings for <strong>{fyLabel}</strong> ({formatBusinessDate(fyFrom)} – {formatBusinessDate(fyTo)}).
          </div>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setCloseYearOpen(false)}>Cancel</ErpButton>
            <ErpButton roleVariant="delete" disabled={closeYearMut.isPending || !fyLabel.trim() || !fyFrom || !fyTo} onClick={() => closeYearMut.mutate()}>Execute Year Close</ErpButton>
          </div>
        </div>
      </ModalFrame>

      {/* New / Edit Cost Centre Modal */}
      <ModalFrame open={ccModalOpen} title={ccForm.id ? 'Edit Cost Centre' : 'New Cost Centre'} icon="layers" size="sm" onClose={() => setCcModalOpen(false)}>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); saveCcMut.mutate(); }}>
          <FormField label="Code" required htmlFor="cc-c"><ErpInput id="cc-c" disabled={Boolean(ccForm.id)} value={ccForm.code} onChange={(e) => setCcForm((p) => ({ ...p, code: e.target.value }))} /></FormField>
          <FormField label="Name" required htmlFor="cc-n"><ErpInput id="cc-n" value={ccForm.name} onChange={(e) => setCcForm((p) => ({ ...p, name: e.target.value }))} /></FormField>
          <FormField label="Category" htmlFor="cc-cat">
            <ErpSelect id="cc-cat" value={ccForm.category} onChange={(e) => setCcForm((p) => ({ ...p, category: e.target.value }))}>
              {['DEPARTMENT', 'PROJECT', 'BRANCH', 'EVENT'].map((c) => <option key={c} value={c}>{c}</option>)}
            </ErpSelect>
          </FormField>
          <FormField label="Annual Budget (₹)" htmlFor="cc-b"><ErpInput id="cc-b" type="number" step="0.01" value={ccForm.budgetAmount} onChange={(e) => setCcForm((p) => ({ ...p, budgetAmount: e.target.value }))} /></FormField>
          <ErpToggleSwitch checked={ccForm.active} onChange={(v) => setCcForm((p) => ({ ...p, active: v }))} label="Active" tone="success" />
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setCcModalOpen(false)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="save">Save</ErpButton></div>
        </form>
      </ModalFrame>

      {postingDoc ? <PostingFlowModal open docType={postingDoc.type} docNo={postingDoc.no} onClose={() => setPostingDoc(null)} /> : null}
    </div>
  );
}
