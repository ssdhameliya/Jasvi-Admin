import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu, type ActionMenuItem } from '../../../components/erp/ActionMenu';
import {
  ErpButton,
  ErpDatePicker,
  ErpInput,
  ErpProgressBar,
  ErpSelect,
  ErpTextarea,
  ErpToggleSwitch,
  FormField,
  StatusBadge,
} from '../../../components/erp/ErpControls';
import { ErpDataTable } from '../../../components/erp/ErpDataTable';
import { KpiCardRow } from '../../../components/erp/KpiCardRow';
import { useToast } from '../../../components/erp/ToastProvider';
import { AuditTimelineDrawer, ModalFrame } from '../../../components/erp/dialogs/ErpModals';
import { apiRequest } from '../../../core/api/httpClient';
import type {
  BankAuditDto,
  BankBatchDto,
  BankBatchPageDto,
  BankCandidateDto,
  BankMetricsDto,
  BankTransactionDto,
  BankTransactionPageDto,
  BrsSummaryDto,
} from '../../../core/api/bankingTypes';
import { useAuth } from '../../../core/auth/permissions';
import { formatBusinessDate, formatBusinessDateTime, formatInr, todayBusinessIso } from '../../../core/clock/businessClock';
import { triggerXlsxDownload } from '../../../core/export/exportCsv';
import { fetchAllFilteredPages, openPrintableRegisterPdf } from '../../../core/export/exportRegister';
import { useLookupValues } from '../../../core/lookups/useLookups';
import { useDeepLink } from '../../../core/navigation/deepLinkRouter';
import { useSettings } from '../../../core/settings/settingsStore';
import { BankImportWizardModal } from './BankImportWizardModal';
import {
  AutoMatchSuggestionsModal,
  GlMappingModal,
  LinkedRecordsModal,
  QuickBankEntryModal,
  SmartRulesManagerModal,
  SourceEvidenceModal,
} from './BankActionModals';

function isPendingApprovalPayload(data: unknown): boolean {
  if (!data || typeof data !== 'object') return false;
  const rec = data as { status?: string; code?: string };
  const s = String(rec.status ?? rec.code ?? '').toUpperCase();
  return s === 'PENDING_APPROVAL';
}

function maskAccountNo(acct?: string): string {
  const s = (acct ?? '').trim();
  if (!s) return 'General';
  if (s.length <= 4) return s;
  return `****${s.slice(-4)}`;
}

function startOfCurrentFyIso(): string {
  const today = todayBusinessIso();
  const [yStr = '2026', mStr = '04'] = today.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const fyYear = m >= 4 ? y : y - 1;
  return `${fyYear}-04-01`;
}

export function BankStatementView({ mode }: { mode: 'STATEMENT' | 'BRS' }) {
  // Scope: '' = all consolidated, 'BATCH:<id>' = single batch, 'ACCT:<account>' = per-account consolidated
  const [scopeKey, setScopeKey] = useState<string>('');
  const [scopeInitialized, setScopeInitialized] = useState(false);
  const [statusFilter, setStatusFilter] = useState('');
  const [dirFilter, setDirFilter] = useState('');
  const [channelFilter, setChannelFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [exporting, setExporting] = useState(false);

  // History modal (Desktop BankStatementHistory drawer parity)
  const [historyOpen, setHistoryOpen] = useState(false);
  const [histSearchInput, setHistSearchInput] = useState('');
  const [histSearch, setHistSearch] = useState('');
  const [histStatus, setHistStatus] = useState('');
  const [histAccount, setHistAccount] = useState('');
  const [histFrom, setHistFrom] = useState(() => startOfCurrentFyIso());
  const [histTo, setHistTo] = useState(() => todayBusinessIso());
  const [histPage, setHistPage] = useState(1);
  const [histPageSize, setHistPageSize] = useState(50);
  const [histSelected, setHistSelected] = useState<BankBatchDto | null>(null);

  // Dialog states
  const [importOpen, setImportOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [glMapOpen, setGlMapOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [sourceCtx, setSourceCtx] = useState<{ importId: string; batch?: BankBatchDto | null } | null>(null);
  const [autoMatchOpen, setAutoMatchOpen] = useState(false);
  const [linkageCtx, setLinkageCtx] = useState<{ txId: number; bankRef?: string; bankAmount?: number } | null>(null);
  const [auditTxId, setAuditTxId] = useState<number | null>(null);
  const [confirmRunRulesOpen, setConfirmRunRulesOpen] = useState(false);

  // Manual Match + No-Match Fallback modal
  const [matchTx, setMatchTx] = useState<BankTransactionDto | null>(null);
  const [noMatchTx, setNoMatchTx] = useState<BankTransactionDto | null>(null);
  const [showAllCandidates, setShowAllCandidates] = useState(false);
  const [autoSelectedForTx, setAutoSelectedForTx] = useState<number | null>(null);
  const [selectedMatchMap, setSelectedMatchMap] = useState<Record<string, { type: string; id: number; amount: string; tds?: number; rounding?: number }>>({});
  const [partialConfirmOpen, setPartialConfirmOpen] = useState(false);

  // Detail + Quick Entries
  const [detailTx, setDetailTx] = useState<BankTransactionDto | null>(null);
  const [detailNote, setDetailNote] = useState('');
  const [quickBankCtx, setQuickBankCtx] = useState<{ tx: BankTransactionDto; kind: 'BANK' | 'CONTRA' | 'ADVANCE' } | null>(null);
  const [quickExpTx, setQuickExpTx] = useState<BankTransactionDto | null>(null);
  const [expCategory, setExpCategory] = useState('');
  const [expAccount, setExpAccount] = useState('');
  const [expMode, setExpMode] = useState('');
  const [expNotes, setExpNotes] = useState('');
  const [expClaimGst, setExpClaimGst] = useState(false);
  const [expGstRate, setExpGstRate] = useState('18');
  const [expInterState, setExpInterState] = useState(false);
  const [expVendorGstin, setExpVendorGstin] = useState('');
  const [expRememberRule, setExpRememberRule] = useState(false);

  // Styled Reason / Bulk / Confirm modals
  const [reasonModal, setReasonModal] = useState<{ kind: 'REVIEW' | 'IGNORE' | 'BULK_REVIEW' | 'BULK_IGNORE'; tx?: BankTransactionDto } | null>(null);
  const [reasonText, setReasonText] = useState('');
  const [bulkRememberIgnore, setBulkRememberIgnore] = useState(false);
  const [bulkExpOpen, setBulkExpOpen] = useState(false);
  const [bulkBankOpen, setBulkBankOpen] = useState(false);
  const [bulkCat, setBulkCat] = useState('');
  const [bulkAcct, setBulkAcct] = useState('');
  const [bulkMode, setBulkMode] = useState('');
  const [bulkNotes, setBulkNotes] = useState('');
  const [bulkRememberRule, setBulkRememberRule] = useState(false);
  const [deleteBatchModal, setDeleteBatchModal] = useState<BankBatchDto | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [reverseConfirmTx, setReverseConfirmTx] = useState<BankTransactionDto | null>(null);

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { state: settings, isFlagEnabled, getSetting } = useSettings();
  const { session, hasPermission } = useAuth();
  const { pending, consumeForView, openDeepLink } = useDeepLink();
  useEffect(() => {
    const dl = consumeForView('bank-statement') ?? consumeForView('bank-brs');
    if (dl?.reference) {
      setSearchInput(dl.reference);
      setSearch(dl.reference);
    }
  }, [pending, consumeForView]);
  const actor = session?.username ?? 'Admin';

  // RBAC aligned to Desktop BankStatementController + PermissionCatalog.java
  const canEntry = hasPermission('BANK_EXPENSE.ENTRY') || hasPermission('BANK_ENTRY.CREATE') || hasPermission('BANK_STATEMENT.EDIT');
  const canExpense = hasPermission('BANK_EXPENSE.EXPENSE') || hasPermission('EXPENSE_ENTRY.CREATE') || hasPermission('BANK_STATEMENT.EDIT');
  const canReconcile = hasPermission('BANK_EXPENSE.RECONCILE') || hasPermission('BANK_STATEMENT.EDIT') || hasPermission('BANK_STATEMENT.CREATE');
  const canDelete = hasPermission('BANK_EXPENSE.DELETE') || hasPermission('BANK_STATEMENT.DELETE');

  // Settings flags
  const bankRulesEnabled = isFlagEnabled('module.bankRules.enabled', true);
  const promptRuleEnabled = bankRulesEnabled && isFlagEnabled('module.bankRules.promptSaveOnAction', true);
  const matchRoundingTolerance = useMemo(() => {
    const raw = Number(getSetting('payment.bankMatchRoundingTolerance', '1.00'));
    if (!Number.isFinite(raw)) return 1.0;
    return Math.min(5, Math.max(0, raw));
  }, [getSetting]);
  const promptRemittance = isFlagEnabled('bank.promptRemittanceOnMatch.enabled', true);
  const remitEmailEnabled = isFlagEnabled('bank.paymentConfirmationEmail.enabled', true);
  const remitWaEnabled = isFlagEnabled('whatsapp.paymentConfirmation.enabled', true);

  // Authentic Master Lookups
  const expCatsQ = useLookupValues('EXPENSE_CATEGORY');
  const payModesQ = useLookupValues('PAYMENT_MODE');
  const bankAcctsQ = useLookupValues('BANK_ACCOUNT');

  const expCategoryOptions = expCatsQ.data ?? [];
  const payModeOptions = payModesQ.data ?? [];
  const bankAcctOptions = useMemo(() => {
    const list = [...(bankAcctsQ.data ?? [])];
    const fallback = getSetting('payment.bankName', '').trim();
    if (fallback && !list.includes(fallback)) list.push(fallback);
    return list;
  }, [bankAcctsQ.data, getSetting]);

  // Debounce search (Desktop RealtimeSearchSupport parity)
  useEffect(() => {
    const t = window.setTimeout(() => {
      setSearch(searchInput);
      setPage(1);
    }, 250);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setHistSearch(histSearchInput);
      setHistPage(1);
    }, 250);
    return () => window.clearTimeout(t);
  }, [histSearchInput]);

  const batchesQ = useQuery({
    queryKey: ['bank', 'batches'],
    queryFn: async ({ signal }) => {
      const res = await apiRequest<BankBatchPageDto>('/api/bank-statements/imports/page?page=0&size=200', { signal });
      return res.data?.rows ?? [];
    },
  });

  // Desktop default: select first real batch and apply its statement period
  useEffect(() => {
    if (scopeInitialized || !batchesQ.data) return;
    setScopeInitialized(true);
    const first = batchesQ.data[0];
    if (first?.id) {
      setScopeKey(`BATCH:${first.id}`);
      if (first.statementFrom) setFromDate(first.statementFrom);
      if (first.statementTo) setToDate(first.statementTo);
    }
  }, [scopeInitialized, batchesQ.data]);

  const selectedImportId = scopeKey.startsWith('BATCH:') ? scopeKey.slice(6) : '';
  const selectedAccount = scopeKey.startsWith('ACCT:') ? scopeKey.slice(5) : '';
  const baseScope = selectedImportId ? `/api/bank-statements/imports/${selectedImportId}` : '/api/bank-statements/accounts';

  const activeBatch = useMemo(
    () => (batchesQ.data ?? []).find((b) => String(b.id) === selectedImportId) ?? null,
    [batchesQ.data, selectedImportId]
  );

  const applyScopeChange = (nextKey: string) => {
    setScopeKey(nextKey);
    setPage(1);
    setSelectedIds([]);
    if (nextKey.startsWith('BATCH:')) {
      const id = nextKey.slice(6);
      const found = (batchesQ.data ?? []).find((b) => String(b.id) === id);
      setFromDate(found?.statementFrom ?? '');
      setToDate(found?.statementTo ?? '');
    } else {
      setFromDate('');
      setToDate('');
    }
  };

  const histQ = useQuery({
    queryKey: ['bank', 'batches', 'history', histSearch, histStatus, histAccount, histFrom, histTo, histPage, histPageSize],
    enabled: historyOpen,
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams({ page: String(histPage - 1), size: String(histPageSize) });
      if (histSearch.trim()) p.set('q', histSearch.trim());
      if (histStatus) p.set('status', histStatus);
      if (histAccount) p.set('account', histAccount);
      if (histFrom) p.set('fromDate', histFrom);
      if (histTo) p.set('toDate', histTo);
      const res = await apiRequest<BankBatchPageDto>(`/api/bank-statements/imports/page?${p.toString()}`, { signal });
      return res.data ?? null;
    },
  });

  const deleteMetricsQ = useQuery({
    queryKey: ['bank', 'delete-metrics', deleteBatchModal?.id],
    enabled: Boolean(deleteBatchModal),
    queryFn: async ({ signal }) =>
      (await apiRequest<BankMetricsDto>(`/api/bank-statements/imports/${deleteBatchModal?.id ?? 0}/metrics`, { signal })).data ?? null,
  });

  const uniqueAccounts = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of bankAcctsQ.data ?? []) {
      const key = a.trim();
      if (key && !map.has(key)) map.set(key, key);
    }
    for (const b of batchesQ.data ?? []) {
      const key = (b.bankAccount ?? '').trim();
      if (key && !map.has(key)) map.set(key, `${b.bankName ?? 'Bank'} • ${maskAccountNo(key)}`);
    }
    return Array.from(map.entries());
  }, [batchesQ.data, bankAcctsQ.data]);

  const metricsQ = useQuery({
    queryKey: ['bank', 'metrics', scopeKey, fromDate, toDate],
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams();
      if (!selectedImportId && selectedAccount) p.set('account', selectedAccount);
      if (fromDate) p.set('fromDate', fromDate);
      if (toDate) p.set('toDate', toDate);
      const qs = p.toString();
      return (await apiRequest<BankMetricsDto>(`${baseScope}/metrics${qs ? `?${qs}` : ''}`, { signal })).data;
    },
  });

  const txQ = useQuery({
    queryKey: ['bank', 'tx', scopeKey, page, pageSize, statusFilter, dirFilter, channelFilter, fromDate, toDate, search],
    enabled: mode === 'STATEMENT',
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams({ page: String(page - 1), size: String(pageSize) });
      if (!selectedImportId && selectedAccount) p.set('account', selectedAccount);
      if (statusFilter) p.set('status', statusFilter);
      if (dirFilter) p.set('direction', dirFilter);
      if (channelFilter) p.set('channel', channelFilter);
      if (fromDate) p.set('fromDate', fromDate);
      if (toDate) p.set('toDate', toDate);
      if (search.trim()) p.set('q', search.trim());
      return (await apiRequest<BankTransactionPageDto>(`${baseScope}/page?${p.toString()}`, { signal })).data;
    },
  });

  const brsQ = useQuery({
    queryKey: ['bank', 'brs', scopeKey, fromDate, toDate],
    enabled: mode === 'BRS',
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams();
      if (!selectedImportId && selectedAccount) p.set('account', selectedAccount);
      if (fromDate) p.set('fromDate', fromDate);
      if (toDate) p.set('toDate', toDate);
      const qs = p.toString();
      return (await apiRequest<BrsSummaryDto>(`${baseScope}/brs${qs ? `?${qs}` : ''}`, { signal })).data;
    },
  });

  const candidatesQ = useQuery({
    queryKey: ['bank', 'candidates', matchTx?.id, showAllCandidates],
    enabled: Boolean(matchTx),
    queryFn: async ({ signal }) => {
      const res = await apiRequest<BankCandidateDto[]>(
        `/api/bank-statements/transactions/${matchTx?.id ?? 0}/candidates?includeAll=${String(showAllCandidates)}`,
        { signal }
      );
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  // Auto-select first >=75% exact match OR open No-Match Fallback dialog when 0 strict candidates
  useEffect(() => {
    if (!matchTx || candidatesQ.isLoading || !candidatesQ.data) return;
    if (candidatesQ.data.length === 0 && !showAllCandidates) {
      setNoMatchTx(matchTx);
      setMatchTx(null);
      return;
    }
    if (autoSelectedForTx !== matchTx.id && candidatesQ.data.length > 0) {
      const best = candidatesQ.data.find((c) => Number(c.confidence ?? 0) >= 75 && c.type !== 'MULTI_SPLIT');
      if (best) {
        const key = `${best.type}:${best.id}`;
        const bankAmtLocal = Number(matchTx.credit || matchTx.debit || 0);
        setSelectedMatchMap({
          [key]: {
            type: best.type ?? 'SALE',
            id: Number(best.id),
            amount: String(Math.min(Number(best.outstanding ?? bankAmtLocal), bankAmtLocal)),
            tds: Number(best.suggestedTdsAmount ?? 0),
            rounding: Number(best.suggestedRounding ?? 0),
          },
        });
      }
      setAutoSelectedForTx(matchTx.id);
    }
  }, [matchTx, candidatesQ.isLoading, candidatesQ.data, showAllCandidates, autoSelectedForTx]);

  const auditQ = useQuery({
    queryKey: ['bank', 'audit', auditTxId],
    enabled: Boolean(auditTxId),
    queryFn: async ({ signal }) => {
      const res = await apiRequest<BankAuditDto[]>(`/api/bank-statements/transactions/${auditTxId ?? 0}/audit`, { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const invalidateAll = () => { void qc.invalidateQueries({ queryKey: ['bank'] }); };

  const actionMut = useMutation({
    mutationFn: async ({
      url,
      method = 'POST',
      body,
    }: {
      url: string;
      method?: 'POST' | 'PUT' | 'DELETE';
      body?: unknown;
      isMatch?: boolean;
    }) => apiRequest<Record<string, unknown>>(url, { method, body }),
    onSuccess: (res, vars) => {
      const pending = Boolean(res.staged) || isPendingApprovalPayload(res.data);
      if (pending) {
        pushToast({
          tone: 'warning',
          title: 'Sent for Maker/Checker Approval',
          body: res.staged?.userMessage || String(res.data?.message ?? 'Action staged with PENDING_APPROVAL status.'),
        });
      } else {
        pushToast({
          tone: 'success',
          title: String(res.data?.message ?? 'Reconciliation Updated'),
          body:
            vars.isMatch && promptRemittance && (remitEmailEnabled || remitWaEnabled)
              ? `Remittance confirmation available (${[remitEmailEnabled ? 'Email' : '', remitWaEnabled ? 'WhatsApp' : ''].filter(Boolean).join(' / ')}) — open Linked Record to dispatch.`
              : undefined,
        });
      }
      setMatchTx(null);
      setSelectedMatchMap({});
      setAutoSelectedForTx(null);
      setPartialConfirmOpen(false);
      setQuickExpTx(null);
      setDetailTx(null);
      setBulkExpOpen(false);
      setBulkBankOpen(false);
      setReasonModal(null);
      setReasonText('');
      setReverseConfirmTx(null);
      setConfirmRunRulesOpen(false);
      setSelectedIds([]);
      invalidateAll();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Action Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const deleteBatchMut = useMutation({
    mutationFn: async (batch: BankBatchDto) =>
      apiRequest<Record<string, unknown>>(`/api/bank-statements/imports/${batch.id}?confirmation=DELETE&user=${encodeURIComponent(actor)}`, {
        method: 'DELETE',
      }),
    onSuccess: (res) => {
      const pending = Boolean(res.staged) || isPendingApprovalPayload(res.data);
      const removed = res.data?.deletedTransactions ?? res.data?.removedRows;
      pushToast({
        tone: pending ? 'warning' : 'info',
        title: pending ? 'Delete Staged for Approval' : 'Statement Deleted',
        body: removed !== undefined ? `Transactions removed: ${String(removed)}` : undefined,
      });
      setDeleteBatchModal(null);
      setDeleteConfirmText('');
      setHistSelected(null);
      setScopeKey('');
      setScopeInitialized(false);
      invalidateAll();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Delete Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const rows = useMemo(() => txQ.data?.rows ?? [], [txQ.data]);
  const m = metricsQ.data;

  const selectedRows = useMemo(() => rows.filter((r) => selectedIds.includes(r.id)), [rows, selectedIds]);
  const allSelectedOpen = useMemo(
    () => selectedRows.length > 0 && selectedRows.every((r) => ['UNMATCHED', 'SUGGESTED', 'REVIEW'].includes((r.status ?? '').toUpperCase())),
    [selectedRows]
  );
  const allSelectedOpenDebits = useMemo(
    () => allSelectedOpen && selectedRows.every((r) => Number(r.debit ?? 0) > 0),
    [allSelectedOpen, selectedRows]
  );

  const toggleSelect = (id: number) => setSelectedIds((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const allVisibleSelected = rows.length > 0 && rows.every((r) => selectedIds.includes(r.id));
  const toggleSelectAll = () => setSelectedIds(allVisibleSelected ? [] : rows.map((r) => r.id));

  const resetFilters = () => {
    setStatusFilter('');
    setDirFilter('');
    setChannelFilter('');
    setSearchInput('');
    setSearch('');
    setFromDate(activeBatch?.statementFrom ?? '');
    setToDate(activeBatch?.statementTo ?? '');
    setPage(1);
    setSelectedIds([]);
  };

  const openQuickExpense = (tx: BankTransactionDto) => {
    setQuickExpTx(tx);
    const ch = (tx.channel ?? '').toUpperCase();
    const autoChargeCat = ch === 'CHARGES' ? expCategoryOptions.find((c) => c.toLowerCase().includes('bank') || c.toLowerCase().includes('charge')) : undefined;
    setExpCategory(autoChargeCat ?? expCategoryOptions[0] ?? 'Bank Charges');
    setExpAccount(activeBatch?.bankName ?? bankAcctOptions[0] ?? '');
    setExpMode(tx.channel && payModeOptions.includes(tx.channel) ? tx.channel : (payModeOptions[0] ?? 'NEFT'));
    setExpNotes(tx.description ?? '');
    setExpClaimGst(false);
    setExpGstRate('18');
    setExpInterState(false);
    setExpVendorGstin('');
    setExpRememberRule(false);
  };

  const openBulkExpense = () => {
    setBulkCat(expCategoryOptions[0] ?? 'Bank Charges');
    setBulkAcct(activeBatch?.bankName ?? bankAcctOptions[0] ?? '');
    setBulkMode(payModeOptions[0] ?? 'NEFT');
    setBulkNotes('');
    setBulkRememberRule(false);
    setBulkExpOpen(true);
  };

  const openBulkBank = () => {
    setBulkAcct(activeBatch?.bankName ?? bankAcctOptions[0] ?? '');
    setBulkMode(payModeOptions[0] ?? 'NEFT');
    setBulkNotes('');
    setBulkRememberRule(false);
    setBulkBankOpen(true);
  };

  const submitReasonAction = async () => {
    if (!reasonModal || !reasonText.trim()) return;
    const note = reasonText.trim();
    if (reasonModal.kind === 'REVIEW' && reasonModal.tx) {
      actionMut.mutate({
        url: `/api/bank-statements/transactions/${reasonModal.tx.id}/review`,
        body: { note, user: actor, rowVersion: Number(reasonModal.tx.rowVersion ?? 0) },
      });
    } else if (reasonModal.kind === 'IGNORE' && reasonModal.tx) {
      actionMut.mutate({
        url: `/api/bank-statements/transactions/${reasonModal.tx.id}/ignore`,
        body: { note, user: actor },
      });
    } else if (reasonModal.kind === 'BULK_REVIEW' || reasonModal.kind === 'BULK_IGNORE') {
      const endpoint = reasonModal.kind === 'BULK_REVIEW' ? 'review' : 'ignore';
      const picks = rows.filter((r) => selectedIds.includes(r.id) && ['UNMATCHED', 'SUGGESTED', 'REVIEW'].includes((r.status ?? '').toUpperCase()));
      let updated = 0;
      let pendingCount = 0;
      let failed = 0;
      for (const tx of picks) {
        try {
          const res = await apiRequest<Record<string, unknown>>(`/api/bank-statements/transactions/${tx.id}/${endpoint}`, {
            method: 'POST',
            body: endpoint === 'review' ? { note, user: actor, rowVersion: Number(tx.rowVersion ?? 0) } : { note, user: actor },
          });
          if (res.staged || isPendingApprovalPayload(res.data)) pendingCount += 1;
          else updated += 1;
        } catch {
          failed += 1;
        }
      }
      if (reasonModal.kind === 'BULK_IGNORE' && bulkRememberIgnore && picks[0]) {
        const pattern = (picks[0].description ?? '').slice(0, 32).trim();
        if (pattern) {
          void apiRequest('/api/bank-statements/rules', {
            method: 'POST',
            body: {
              ruleName: `Auto-Ignore: ${pattern}`,
              matchField: 'NARRATION',
              matchOperator: 'CONTAINS',
              matchPattern: pattern,
              direction: 'BOTH',
              actionType: 'IGNORE',
              targetNotes: note,
              executionMode: 'SUGGEST',
              priority: 100,
              active: true,
            },
          }).catch(() => undefined);
        }
      }
      pushToast({
        tone: failed > 0 || pendingCount > 0 ? 'warning' : 'success',
        title: `Bulk ${endpoint === 'review' ? 'Review' : 'Ignore'} Complete`,
        body: `Updated: ${updated} • Skipped: ${selectedRows.length - picks.length}${pendingCount > 0 ? ` • Pending: ${pendingCount}` : ''}${failed > 0 ? ` • Failed: ${failed}` : ''}`,
      });
      setReasonModal(null);
      setReasonText('');
      setBulkRememberIgnore(false);
      setSelectedIds([]);
      invalidateAll();
    }
  };

  // Manual match math (6 exact Desktop KPIs incl. Document Residual & Settlement Status)
  const bankAmt = Number(matchTx?.credit || matchTx?.debit || 0);
  const selectedMatchList = useMemo(() => Object.values(selectedMatchMap), [selectedMatchMap]);
  const allocatedAmt = useMemo(() => selectedMatchList.reduce((s, a) => s + (Number(a.amount) || 0), 0), [selectedMatchList]);
  const totalTdsAmt = useMemo(() => selectedMatchList.reduce((s, a) => s + (Number(a.tds) || 0), 0), [selectedMatchList]);
  const totalRoundingAmt = useMemo(() => selectedMatchList.reduce((s, a) => s + (Number(a.rounding) || 0), 0), [selectedMatchList]);
  const bankRemaining = bankAmt - allocatedAmt;
  const docOutstandingSum = useMemo(() => {
    const cands = candidatesQ.data ?? [];
    return selectedMatchList.reduce((s, a) => {
      const c = cands.find((x) => x.type === a.type && Number(x.id) === a.id);
      return s + Number(c?.outstanding ?? 0);
    }, 0);
  }, [candidatesQ.data, selectedMatchList]);
  const documentResidual = Math.max(0, docOutstandingSum - allocatedAmt - totalTdsAmt - totalRoundingAmt);
  const settlementStatus =
    selectedMatchList.length === 0
      ? 'Select Document'
      : Math.abs(bankRemaining) > matchRoundingTolerance
        ? (bankRemaining > 0 ? 'Bank Not Fully Allocated' : 'Over-Allocated')
        : totalTdsAmt > 0
          ? 'Full Match + TDS'
          : totalRoundingAmt > 0
            ? 'Full Match + Round-off'
            : documentResidual > 0.01
              ? 'Document Remains Partial'
              : 'Full Match';

  const executeMatchPost = () => {
    if (!matchTx) return;
    const allocations = selectedMatchList
      .map((a) => ({ targetType: a.type, targetId: a.id, amount: Number(a.amount) }))
      .filter((a) => Number.isFinite(a.amount) && a.amount > 0);
    if (allocations.length === 0) {
      pushToast({ tone: 'warning', title: 'Select at least one document with amount > 0.' });
      return;
    }
    actionMut.mutate({
      url: `/api/bank-statements/transactions/${matchTx.id}/match`,
      body: { user: actor, allocations },
      isMatch: true,
    });
  };

  const submitAllocationsMatch = () => {
    if (!matchTx) return;
    const allocations = selectedMatchList.filter((a) => Number.isFinite(Number(a.amount)) && Number(a.amount) > 0);
    if (allocations.length === 0) {
      pushToast({ tone: 'warning', title: 'Select at least one document with amount > 0.' });
      return;
    }
    const cands = candidatesQ.data ?? [];
    for (const a of allocations) {
      const c = cands.find((x) => x.type === a.type && Number(x.id) === a.id);
      if (c && Number(a.amount) > Number(c.outstanding ?? 0) + matchRoundingTolerance) {
        pushToast({
          tone: 'danger',
          title: 'Row Overpayment Blocked',
          body: `${c.documentNo ?? a.id}: Allocation ${formatInr(Number(a.amount))} exceeds outstanding ${formatInr(Number(c.outstanding ?? 0))}.`,
        });
        return;
      }
    }
    if (allocatedAmt > bankAmt + matchRoundingTolerance) {
      pushToast({
        tone: 'danger',
        title: 'Allocation Exceeds Bank Amount',
        body: `Allocated ${formatInr(allocatedAmt)} exceeds ${formatInr(bankAmt)} by more than tolerance (${formatInr(matchRoundingTolerance)}).`,
      });
      return;
    }
    if (documentResidual > 0.01) {
      setPartialConfirmOpen(true);
      return;
    }
    executeMatchPost();
  };

  const toggleCandidatePick = (cand: BankCandidateDto) => {
    if (cand.type === 'MULTI_SPLIT' && Array.isArray(cand.splitAllocations) && cand.splitAllocations.length > 0) {
      const splitKeys = cand.splitAllocations.map((sa) => `${sa.targetType}:${sa.targetId}`);
      setSelectedMatchMap((prev) => {
        const allPicked = splitKeys.every((k) => Object.prototype.hasOwnProperty.call(prev, k));
        if (allPicked) return Object.fromEntries(Object.entries(prev).filter(([k]) => !splitKeys.includes(k)));
        const next = { ...prev };
        for (const sa of cand.splitAllocations ?? []) {
          next[`${sa.targetType}:${sa.targetId}`] = { type: sa.targetType, id: Number(sa.targetId), amount: String(sa.amount) };
        }
        return next;
      });
      return;
    }
    const key = `${cand.type}:${cand.id}`;
    setSelectedMatchMap((prev) => {
      if (Object.prototype.hasOwnProperty.call(prev, key)) {
        return Object.fromEntries(Object.entries(prev).filter(([k]) => k !== key));
      }
      return {
        ...prev,
        [key]: {
          type: cand.type ?? 'SALE',
          id: Number(cand.id),
          amount: String(Math.min(Number(cand.outstanding ?? bankAmt), Math.max(0, bankAmt - allocatedAmt) || bankAmt)),
          tds: Number(cand.suggestedTdsAmount ?? 0),
          rounding: Number(cand.suggestedRounding ?? 0),
        },
      };
    });
  };

  const fetchAllStatementRows = async (): Promise<BankTransactionDto[]> => {
    return fetchAllFilteredPages<BankTransactionDto>((pIdx, size) => {
      const p = new URLSearchParams({ page: String(pIdx), size: String(size) });
      if (!selectedImportId && selectedAccount) p.set('account', selectedAccount);
      if (statusFilter) p.set('status', statusFilter);
      if (dirFilter) p.set('direction', dirFilter);
      if (channelFilter) p.set('channel', channelFilter);
      if (fromDate) p.set('fromDate', fromDate);
      if (toDate) p.set('toDate', toDate);
      if (search.trim()) p.set('q', search.trim());
      return `${baseScope}/page?${p.toString()}`;
    });
  };

  const exportBrsReport = async (kind: 'EXCEL' | 'PDF') => {
    setExporting(true);
    try {
      const p = new URLSearchParams();
      if (!selectedImportId && selectedAccount) p.set('account', selectedAccount);
      if (fromDate) p.set('fromDate', fromDate);
      if (toDate) p.set('toDate', toDate);
      const qs = p.toString();
      const b = (await apiRequest<BrsSummaryDto>(`${baseScope}/brs${qs ? `?${qs}` : ''}`)).data;
      if (kind === 'EXCEL') {
        const brsRows = [
          ['Opening Balance', '', '', '', '', b?.openingBalance ?? 0],
          ['Statement Closing Balance', '', '', '', '', b?.statementClosingBalance ?? 0],
          ['Implied Books Balance', '', '', '', '', b?.impliedBooksBalance ?? 0],
          ['GL Ledger Balance', b?.glAccountCode ?? '102x', '', '', '', b?.glLedgerBalance ?? 0],
          ['Recon Difference', '', '', '', '', b?.netReconciliationDiff ?? 0],
          ...(b?.unclearedCredits ?? []).map((r) => ['UNCLEARED CREDIT', r.transactionDate, r.reference, r.description, 0, r.credit]),
          ...(b?.unclearedDebits ?? []).map((r) => ['UNCLEARED DEBIT', r.transactionDate, r.reference, r.description, r.debit, 0]),
        ];
        triggerXlsxDownload('bank-brs-workbook.xlsx', 'BRS Reconciliation', ['Type', 'Date', 'Reference', 'Narration', 'Debit', 'Credit / Value'], brsRows);
        pushToast({ tone: 'success', title: 'CA BRS Workbook Exported' });
      } else {
        const brsRows = [
          ...(b?.unclearedCredits ?? []).map((r) => ['CREDIT', formatBusinessDate(r.transactionDate), r.reference ?? '', r.description ?? '', '—', formatInr(r.credit ?? 0)]),
          ...(b?.unclearedDebits ?? []).map((r) => ['DEBIT', formatBusinessDate(r.transactionDate), r.reference ?? '', r.description ?? '', formatInr(r.debit ?? 0), '—']),
        ];
        openPrintableRegisterPdf({
          title: 'CA BRS Reconciliation Report',
          companyName: settings.companyName,
          subtitle: `Opening: ${formatInr(b?.openingBalance ?? 0)} • Closing: ${formatInr(b?.statementClosingBalance ?? 0)} • Diff: ${formatInr(b?.netReconciliationDiff ?? 0)}`,
          headers: ['Type', 'Date', 'Ref', 'Narration', 'Debit', 'Credit'],
          rows: brsRows,
          moduleName: 'BANK_BRS',
        });
      }
    } catch (err) {
      pushToast({ tone: 'danger', title: 'BRS Export Failed', body: err instanceof Error ? err.message : 'Error' });
    } finally {
      setExporting(false);
    }
  };

  const exportCsv = async () => {
    if (mode === 'BRS') {
      await exportBrsReport('EXCEL');
      return;
    }
    setExporting(true);
    try {
      const all = await fetchAllStatementRows();
      triggerXlsxDownload(
        'bank-statements.xlsx',
        'Bank Statements',
        ['Line Ref', 'Date', 'Reference', 'Narration', 'Debit', 'Credit', 'Balance', 'Status', 'Link'],
        all.map((r) => [r.statementReference || `#${r.sourceRowNumber ?? r.id}`, r.transactionDate, r.reference, r.description, Number(r.debit ?? 0), Number(r.credit ?? 0), Number(r.balance ?? 0), r.status, r.linkedDocumentNo ?? r.financeVoucherNo ?? ''])
      );
      pushToast({ tone: 'success', title: `Exported ${all.length} row(s)` });
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Export Failed', body: err instanceof Error ? err.message : 'Error' });
    } finally {
      setExporting(false);
    }
  };

  const exportPdf = async () => {
    if (mode === 'BRS') {
      await exportBrsReport('PDF');
      return;
    }
    setExporting(true);
    try {
      const all = await fetchAllStatementRows();
      openPrintableRegisterPdf({
        title: 'Bank Statement Transactions',
        companyName: settings.companyName,
        subtitle: `${all.length} filtered row(s)`,
        headers: ['Line Ref', 'Date', 'Ref', 'Narration', 'Debit', 'Credit', 'Balance', 'Status', 'Link'],
        rows: all.map((r) => [r.statementReference || `#${r.sourceRowNumber ?? r.id}`, formatBusinessDate(r.transactionDate), r.reference ?? '', r.description ?? '', formatInr(r.debit ?? 0), formatInr(r.credit ?? 0), formatInr(r.balance ?? 0), r.status ?? '', r.linkedDocumentNo ?? r.financeVoucherNo ?? '']),
        moduleName: 'BANK_STATEMENT',
      });
    } catch (err) {
      pushToast({ tone: 'danger', title: 'PDF Export Failed', body: err instanceof Error ? err.message : 'Error' });
    } finally {
      setExporting(false);
    }
  };

  const txCols = useMemo<ColumnDef<BankTransactionDto>[]>(() => [
    {
      id: 'select',
      header: () => (
        <ErpButton size="sm" roleVariant={allVisibleSelected ? 'primary' : 'ghost'} aria-label="Select all visible rows" onClick={toggleSelectAll}>
          {allVisibleSelected ? '✓' : '○'}
        </ErpButton>
      ),
      cell: ({ row }) => {
        const picked = selectedIds.includes(row.original.id);
        return (
          <ErpButton size="sm" roleVariant={picked ? 'primary' : 'ghost'} aria-label={`Select line ${row.original.id}`} onClick={() => toggleSelect(row.original.id)}>
            {picked ? '✓' : '○'}
          </ErpButton>
        );
      },
      meta: { widthPercent: 3, align: 'center' },
    },
    {
      accessorKey: 'statementReference',
      header: 'Line Ref',
      cell: ({ row }) => (
        <StatusBadge
          status={row.original.statementReference || `#${row.original.sourceRowNumber ?? row.original.id}`}
          tone="indigo"
        />
      ),
    },
    { accessorKey: 'transactionDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.transactionDate) },
    {
      accessorKey: 'reference',
      header: 'Ref / Chq No.',
      cell: ({ row }) => {
        const ref = row.original.reference;
        if (!ref) return <span>—</span>;
        return (
          <div className="flex items-center gap-1">
            <span className="erp-mono">{ref}</span>
            <ErpButton
              size="sm"
              roleVariant="ghost"
              icon="duplicate"
              aria-label={`Copy ${ref}`}
              onClick={() => {
                void navigator.clipboard?.writeText(ref);
                pushToast({ tone: 'info', title: 'Reference Copied', body: ref });
              }}
            />
          </div>
        );
      },
    },
    {
      accessorKey: 'description',
      header: 'Description / Narration',
      cell: ({ row }) => {
        const ch = row.original.channel;
        return (
          <div className="flex flex-wrap items-center gap-1.5">
            {ch ? (
              <ErpButton size="sm" roleVariant="ghost" onClick={() => { setChannelFilter(ch); setPage(1); }}>
                <StatusBadge status={ch} tone={ch === 'UPI' ? 'teal' : ch === 'CHARGES' ? 'danger' : 'indigo'} />
              </ErpButton>
            ) : null}
            <span>{row.original.description || '—'}</span>
          </div>
        );
      },
    },
    { accessorKey: 'debit', header: 'Debit', cell: ({ row }) => <span className="erp-mono erp-fg-danger">{Number(row.original.debit ?? 0) > 0 ? formatInr(row.original.debit ?? 0) : '—'}</span>, meta: { align: 'right' } },
    { accessorKey: 'credit', header: 'Credit', cell: ({ row }) => <span className="erp-mono erp-fg-success">{Number(row.original.credit ?? 0) > 0 ? formatInr(row.original.credit ?? 0) : '—'}</span>, meta: { align: 'right' } },
    { accessorKey: 'balance', header: 'Balance', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.balance ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'UNMATCHED'} />, meta: { align: 'center' } },
    {
      accessorKey: 'linkedDocumentNo',
      header: 'Match / Link',
      cell: ({ row }) => {
        const tx = row.original;
        const st = (tx.status ?? '').toUpperCase();
        if (tx.suggestedMatchType?.startsWith('RULE:') && (st === 'UNMATCHED' || st === 'SUGGESTED')) {
          return <StatusBadge status={`Rule: ${tx.suggestedMatchType.slice(5)}`} tone="purple" />;
        }
        if (st === 'PENDING_APPROVAL') {
          return (
            <ErpButton size="sm" roleVariant="ghost" onClick={() => openDeepLink({ moduleKey: 'MAKER_CHECKER', reference: '', source: 'Bank Statement' })}>
              <StatusBadge status="APPROVAL INBOX" tone="warning" />
            </ErpButton>
          );
        }
        const ref = tx.linkedDocumentNo || tx.financeVoucherNo || tx.matchLink;
        const extraLinks = (tx.linkedAllocations ?? []).length;
        return ref ? (
          <div className="flex items-center gap-1">
            <ErpButton
              size="sm"
              roleVariant="ghost"
              onClick={() => openDeepLink({
                moduleKey: tx.linkedTargetType || (tx.financeVoucherNo ? 'BANK_ENTRY' : undefined),
                reference: ref,
                source: 'Bank Statement',
              })}
            >
              <span className="erp-mono erp-fg-primary font-semibold">{ref}</span>
            </ErpButton>
            {extraLinks > 1 ? (
              <ErpButton size="sm" roleVariant="ghost" onClick={() => setLinkageCtx({ txId: tx.id, bankRef: tx.statementReference || tx.reference, bankAmount: Number(tx.credit || tx.debit || 0) })}>
                <StatusBadge status={`+${extraLinks - 1}`} tone="indigo" />
              </ErpButton>
            ) : null}
          </div>
        ) : <span>—</span>;
      },
    },
    {
      id: 'actions',
      header: 'Actions',
      cell: ({ row }) => {
        const tx = row.original;
        const st = (tx.status ?? '').toUpperCase();
        const isOpen = st === 'UNMATCHED' || st === 'SUGGESTED' || st === 'REVIEW';
        const isPendingApproval = st === 'PENDING_APPROVAL';
        const isIgnored = st === 'IGNORED';
        const isDebit = Number(tx.debit ?? 0) > 0;
        const batchId = selectedImportId || (tx.importId ? String(tx.importId) : '');
        const batchMeta = (batchesQ.data ?? []).find((b) => String(b.id) === batchId) ?? activeBatch;
        const items: ActionMenuItem[] = [
          { id: 'view', sectionLabel: 'VIEW', label: 'View Transaction Details', icon: 'view', tone: 'info', onSelect: () => { setDetailTx(tx); setDetailNote(tx.notes ?? ''); } },
          { id: 'src', label: 'View Imported Statement', icon: 'folder', tone: 'indigo', onSelect: () => { if (!batchId) { pushToast({ tone: 'info', title: 'No Batch Linked', body: 'This line has no associated statement import batch.' }); return; } setSourceCtx({ importId: batchId, batch: batchMeta }); } },
          { id: 'aud', label: 'View Audit History', icon: 'audit', tone: 'purple', onSelect: () => setAuditTxId(tx.id) },
          ...(isOpen
            ? [
                ...(canReconcile ? [{ id: 'mat', sectionLabel: 'RECONCILIATION', dividerBefore: true, label: st === 'SUGGESTED' ? 'Review Suggested Match' : 'Match Transaction', icon: 'link' as const, tone: 'primary' as const, onSelect: () => { setSelectedMatchMap({}); setAutoSelectedForTx(null); setShowAllCandidates(false); setMatchTx(tx); } }] : []),
                ...(isDebit && canExpense ? [{ id: 'exp', label: 'Quick Move to Expense', icon: 'wallet' as const, tone: 'orange' as const, onSelect: () => openQuickExpense(tx) }] : []),
                ...(isDebit && canExpense ? [{ id: 'exp-full', label: 'Open Full Expense Screen', icon: 'payment' as const, tone: 'purple' as const, onSelect: () => openDeepLink({ moduleKey: 'BANK', reference: 'EXPENSE', source: 'Bank Statement' }) }] : []),
                ...(canEntry ? [{ id: 'bnk', label: 'Quick Bank Entry', icon: 'bank' as const, tone: 'teal' as const, onSelect: () => setQuickBankCtx({ tx, kind: 'BANK' }) }] : []),
                ...(canEntry ? [{ id: 'contra', label: 'Internal Transfer (Contra)', icon: 'reconcile' as const, tone: 'info' as const, onSelect: () => setQuickBankCtx({ tx, kind: 'CONTRA' }) }] : []),
                ...(canReconcile || canEntry ? [{ id: 'adv', label: isDebit ? 'Record Supplier Advance' : 'Record Customer Advance', icon: 'customer' as const, tone: 'success' as const, onSelect: () => setQuickBankCtx({ tx, kind: 'ADVANCE' }) }] : []),
                ...(st !== 'REVIEW' ? [{ id: 'rev', sectionLabel: 'STATUS', dividerBefore: true, label: 'Mark for Review', icon: 'warning' as const, tone: 'warning' as const, onSelect: () => { setReasonModal({ kind: 'REVIEW', tx }); setReasonText(''); } }] : []),
                { id: 'ign', sectionLabel: st === 'REVIEW' ? 'STATUS' : undefined, dividerBefore: st === 'REVIEW', label: 'Mark as Ignored', icon: 'cancel' as const, tone: 'danger' as const, onSelect: () => { setReasonModal({ kind: 'IGNORE', tx }); setReasonText(''); } },
              ]
            : isPendingApproval
              ? [
                  { id: 'mc', sectionLabel: 'MAKER / CHECKER', dividerBefore: true, label: 'Open Approval Inbox...', icon: 'makerChecker' as const, tone: 'warning' as const, onSelect: () => openDeepLink({ moduleKey: 'MAKER_CHECKER', reference: '', source: 'Bank Statement' }) },
                ]
              : isIgnored
                ? (canReconcile ? [{ id: 'ret', sectionLabel: 'STATUS', dividerBefore: true, label: 'Return to Unmatched', icon: 'return' as const, tone: 'info' as const, onSelect: () => setReverseConfirmTx(tx) }] : [])
                : st === 'EXPENSE'
                  ? [
                      ...(canExpense ? [{ id: 'vexp', sectionLabel: 'RECONCILIATION', dividerBefore: true, label: 'View Expense', icon: 'payment' as const, tone: 'purple' as const, onSelect: () => openDeepLink({ moduleKey: 'EXPENSE', reference: tx.financeVoucherNo || '', source: 'Bank Statement' }) }] : []),
                      ...(canReconcile ? [{ id: 'unm', sectionLabel: 'REVERSAL', dividerBefore: true, label: 'Unmatch / Reverse', icon: 'return' as const, tone: 'danger' as const, onSelect: () => setReverseConfirmTx(tx) }] : []),
                    ]
                  : [
                      { id: 'lnk', sectionLabel: 'RECONCILIATION', dividerBefore: true, label: 'View Match / Linked Record', icon: 'link' as const, tone: 'info' as const, onSelect: () => setLinkageCtx({ txId: tx.id, bankRef: tx.statementReference || tx.reference, bankAmount: Number(tx.credit || tx.debit || 0) }) },
                      ...((tx.financeEntryId || tx.linkedTargetType === 'BANK_ENTRY') && canEntry ? [{ id: 'vbnk', label: 'View Bank Entry', icon: 'bank' as const, tone: 'teal' as const, onSelect: () => openDeepLink({ moduleKey: 'BANK_ENTRY', reference: tx.financeVoucherNo || '', source: 'Bank Statement' }) }] : []),
                      ...(canReconcile ? [{ id: 'unm', sectionLabel: 'REVERSAL', dividerBefore: true, label: 'Unmatch / Reverse', icon: 'return' as const, tone: 'danger' as const, onSelect: () => setReverseConfirmTx(tx) }] : []),
                    ]),
          { id: 'inbox', sectionLabel: 'APPROVALS', dividerBefore: true, label: 'Maker / Checker Inbox', icon: 'makerChecker', tone: 'warning', onSelect: () => openDeepLink({ moduleKey: 'MAKER_CHECKER', reference: '', source: 'Bank Statement' }) },
          { id: 'sr-reg', sectionLabel: 'RETURNS', dividerBefore: true, label: 'Open Sales Returns', icon: 'return', tone: 'info', onSelect: () => openDeepLink({ moduleKey: 'SALES_RETURN', reference: '', source: 'Bank Statement' }) },
          { id: 'pr-reg', label: 'Open Purchase Returns', icon: 'return', tone: 'orange', onSelect: () => openDeepLink({ moduleKey: 'PURCHASE_RETURN', reference: '', source: 'Bank Statement' }) },
        ];
        return <ActionMenu items={items} />;
      },
      meta: { align: 'center' },
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [allVisibleSelected, selectedIds, selectedImportId, canReconcile, canEntry, canExpense, batchesQ.data, activeBatch]);

  const scopeSelector = (
    <ErpSelect className="erp-w-batch" value={scopeKey} onChange={(e) => applyScopeChange(e.target.value)}>
      <option value="">All Statements (Consolidated)</option>
      {(batchesQ.data ?? []).map((bt) => (
        <option key={`BATCH:${bt.id}`} value={`BATCH:${bt.id}`}>
          [{bt.statementReference || `#${bt.id}`}] {bt.bankName ?? 'Bank'} • {maskAccountNo(bt.bankAccount)} • {formatBusinessDate(bt.statementFrom)} to {formatBusinessDate(bt.statementTo)} • {bt.status ?? 'IMPORTED'}
        </option>
      ))}
      {uniqueAccounts.map(([acct, label]) => (
        <option key={`ACCT:${acct}`} value={`ACCT:${acct}`}>[ALL DATES / CONSOLIDATED] {label}</option>
      ))}
    </ErpSelect>
  );

  // Exact Desktop Export MenuButton (5 items + 2 separators — ZERO extra GL/BRS top buttons!)
  const exportMenuButton = (
    <ActionMenu
      label="Export"
      items={[
        { id: 'ex-xl', label: exporting ? 'Exporting...' : 'Export Filtered Excel', icon: 'excel', tone: 'success', disabled: exporting, onSelect: () => void exportCsv() },
        { id: 'ex-pdf', label: exporting ? 'Generating...' : 'Export Filtered PDF', icon: 'pdf', tone: 'danger', disabled: exporting, onSelect: () => void exportPdf() },
        { id: 'brs-pdf', dividerBefore: true, label: 'Export CA BRS Report (PDF)', icon: 'reconcile', tone: 'indigo', disabled: exporting, onSelect: () => void exportBrsReport('PDF') },
        { id: 'brs-xl', label: 'Export CA BRS Workbook (Excel)', icon: 'excel', tone: 'teal', disabled: exporting, onSelect: () => void exportBrsReport('EXCEL') },
        { id: 'gl-map', dividerBefore: true, label: 'Bank GL Sub-Accounts (102x)', icon: 'settings', tone: 'purple', onSelect: () => setGlMapOpen(true) },
      ]}
    />
  );

  if (mode === 'BRS') {
    const b = brsQ.data;
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="flex flex-wrap gap-2 items-end">
            <FormField label="Statement / Bank Account" htmlFor="brs-scope">{scopeSelector}</FormField>
            <FormField label="From Date" htmlFor="brs-fd"><ErpDatePicker value={fromDate} onChange={setFromDate} /></FormField>
            <FormField label="To Date" htmlFor="brs-td"><ErpDatePicker value={toDate} onChange={setToDate} /></FormField>
            <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void brsQ.refetch()}>Refresh</ErpButton>
          </div>
          {exportMenuButton}
        </div>
        <KpiCardRow items={[
          { id: 'op', label: 'Opening Balance', value: formatInr(b?.openingBalance ?? 0), icon: 'wallet', tone: 'primary' },
          { id: 'st', label: 'Statement Closing', value: formatInr(b?.statementClosingBalance ?? 0), icon: 'bank', tone: 'indigo' },
          { id: 'bk', label: 'Implied Books Bal', value: formatInr(b?.impliedBooksBalance ?? 0), icon: 'ledger', tone: 'teal' },
          { id: 'gl', label: `GL (${b?.glAccountCode || '102x'})`, value: formatInr(b?.glLedgerBalance ?? 0), icon: 'statement', tone: 'purple' },
          { id: 'df', label: 'Recon Difference', value: formatInr(b?.netReconciliationDiff ?? 0), icon: 'reconcile', tone: Math.abs(b?.netReconciliationDiff ?? 0) < 0.01 ? 'success' : 'danger' },
        ]} />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div className="space-y-2">
            <div className="font-bold text-xs">Uncleared Credits ({b?.unclearedCredits?.length ?? 0})</div>
            <ErpDataTable data={b?.unclearedCredits ?? []} isLoading={brsQ.isLoading} hideCsvButton columns={[
              { accessorKey: 'transactionDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.transactionDate) },
              { accessorKey: 'reference', header: 'Reference' },
              { accessorKey: 'description', header: 'Narration' },
              { accessorKey: 'credit', header: 'Credit (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-success">{formatInr(row.original.credit ?? 0)}</span>, meta: { align: 'right' } },
            ]} />
          </div>
          <div className="space-y-2">
            <div className="font-bold text-xs">Uncleared Debits ({b?.unclearedDebits?.length ?? 0})</div>
            <ErpDataTable data={b?.unclearedDebits ?? []} isLoading={brsQ.isLoading} hideCsvButton columns={[
              { accessorKey: 'transactionDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.transactionDate) },
              { accessorKey: 'reference', header: 'Reference' },
              { accessorKey: 'description', header: 'Narration' },
              { accessorKey: 'debit', header: 'Debit (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-danger">{formatInr(row.original.debit ?? 0)}</span>, meta: { align: 'right' } },
            ]} />
          </div>
        </div>
        <GlMappingModal open={glMapOpen} onClose={() => setGlMapOpen(false)} />
      </div>
    );
  }

  const totalCount = m?.total ?? 0;
  const reconciledCount = m?.reconciled ?? ((m?.matched ?? 0) + (m?.expenses ?? 0) + (m?.ignored ?? 0));
  const progressPct = totalCount > 0 ? Math.round(m?.reconciledPercent ?? (reconciledCount / totalCount) * 100) : 0;
  const batchStatusText = activeBatch ? (activeBatch.status ?? 'IMPORTED') : (totalCount > 0 ? 'CONSOLIDATED' : 'No statement selected');
  const batchStatusTone = batchStatusText.toUpperCase().includes('FULL') ? 'success' : batchStatusText.toUpperCase().includes('PART') ? 'warning' : 'info';
  const openBal = Number(m?.openingBalance ?? 0);
  const bankClosing = Number(m?.bankClosingBalance ?? 0);
  const calcClosing = Number(m?.calculatedClosingBalance ?? 0);
  const balanceStatusLabel =
    totalCount === 0 && Math.abs(bankClosing) < 0.005
      ? 'No statement loaded'
      : m?.balanceVerified
        ? 'Balanced • 0.00 Variance'
        : Math.abs(openBal) < 0.005 && Math.abs(bankClosing) < 0.005
          ? `Net Movement: ${formatInr(calcClosing)}`
          : `Variance: ${formatInr(m?.balanceVariance ?? 0)}`;
  const balanceStatusTone =
    m?.balanceVerified ? 'success' : (totalCount === 0 && Math.abs(bankClosing) < 0.005) || (Math.abs(openBal) < 0.005 && Math.abs(bankClosing) < 0.005) ? 'neutral' : 'warning';

  const expBase = Number(quickExpTx?.debit ?? 0);
  const expRateNum = Number(expGstRate) || 0;
  const expBaseTaxable = expClaimGst && expRateNum > 0 ? expBase / (1 + expRateNum / 100) : expBase;
  const expTaxAmt = expBase - expBaseTaxable;
  const deleteBlockedByMatched = Number(deleteMetricsQ.data?.matched ?? 0) > 0;

  return (
    <div className="space-y-3">
      {/* 1. EXACT Desktop BankStatement.fxml Top Header Toolbar */}
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="flex flex-wrap items-end gap-2">
          <FormField label="Statement / Bank Account" htmlFor="bs-scope">
            {scopeSelector}
          </FormField>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ErpButton size="sm" roleVariant="secondary" icon="audit" onClick={() => setHistoryOpen(true)}>Browse Statements</ErpButton>
          {exportMenuButton}
          {canDelete ? (
            <ErpButton
              size="sm"
              roleVariant="delete"
              icon="delete"
              disabled={!activeBatch}
              onClick={() => { if (activeBatch) { setDeleteBatchModal(activeBatch); setDeleteConfirmText(''); } }}
            >
              Delete Statement
            </ErpButton>
          ) : null}
          {canEntry ? (
            <ErpButton size="sm" roleVariant="primary" icon="import" onClick={() => setImportOpen(true)}>
              Import Statement
            </ErpButton>
          ) : null}
          <ErpButton size="sm" roleVariant="secondary" icon="ledger" aria-label="Bank Statement Reconciliation Guide" onClick={() => setGuideOpen(true)} />
        </div>
      </div>

      {/* 2. EXACT 7 Desktop Clickable KPI Cards */}
      <KpiCardRow items={[
        { id: 'tot', label: 'Total Transactions', value: String(m?.total ?? 0), icon: 'ledger', tone: 'primary', sublabel: 'Rows', active: statusFilter === '', onClick: () => { setStatusFilter(''); setPage(1); } },
        { id: 'unm', label: 'Unmatched', value: String(m?.unmatched ?? 0), icon: 'warning', tone: 'danger', sublabel: 'Open', active: statusFilter === 'UNMATCHED', onClick: () => { setStatusFilter('UNMATCHED'); setPage(1); } },
        { id: 'sug', label: 'Suggested', value: String(m?.suggested ?? 0), icon: 'link', tone: 'orange', sublabel: 'Hints', active: statusFilter === 'SUGGESTED', onClick: () => { setStatusFilter('SUGGESTED'); setPage(1); } },
        { id: 'mat', label: 'Matched', value: String(m?.matched ?? 0), icon: 'approve', tone: 'success', sublabel: 'Linked', active: statusFilter === 'MATCHED', onClick: () => { setStatusFilter('MATCHED'); setPage(1); } },
        { id: 'exp', label: 'Expenses', value: String(m?.expenses ?? 0), icon: 'payment', tone: 'purple', sublabel: 'Posted', active: statusFilter === 'EXPENSE', onClick: () => { setStatusFilter('EXPENSE'); setPage(1); } },
        { id: 'cr', label: 'Total Credits', value: formatInr(m?.totalCredits ?? 0), icon: 'payment', tone: 'success', sublabel: 'In' },
        { id: 'dr', label: 'Total Debits', value: formatInr(m?.totalDebits ?? 0), icon: 'payment', tone: 'danger', sublabel: 'Out' },
      ]} />

      {/* 3. EXACT Desktop Balance Verification Strip (no progress bar here) */}
      <div className="erp-card p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <StatusBadge
            status={
              activeBatch
                ? `${activeBatch.statementReference || `#${activeBatch.id}`} • Single Batch`
                : selectedAccount
                  ? `Consolidated • ${maskAccountNo(selectedAccount)}`
                  : 'All Statements'
            }
            tone="neutral"
          />
          <span>Opening: <strong className="erp-mono">{formatInr(openBal)}</strong></span>
          <span>Calculated Closing: <strong className="erp-mono">{formatInr(calcClosing)}</strong></span>
          <span>Bank Closing: <strong className="erp-mono">{formatInr(bankClosing)}</strong></span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={batchStatusText} tone={batchStatusTone} />
          <StatusBadge status={balanceStatusLabel} tone={balanceStatusTone} />
        </div>
      </div>

      {/* 4. EXACT Desktop Labeled Filter Row + Inline Batch Progress Bar */}
      <div className="erp-card p-2.5 flex flex-wrap items-end gap-2 text-xs">
        <div className="erp-w-search-md">
          <FormField label="Search" htmlFor="bs-q">
            <ErpInput id="bs-q" placeholder="Search narration, reference, amount..." value={searchInput} onChange={(e) => setSearchInput(e.target.value)} />
          </FormField>
        </div>
        <FormField label="From Date" htmlFor="bs-fd">
          <ErpDatePicker value={fromDate} onChange={(v) => { setFromDate(v); setPage(1); }} />
        </FormField>
        <FormField label="To Date" htmlFor="bs-td">
          <ErpDatePicker value={toDate} onChange={(v) => { setToDate(v); setPage(1); }} />
        </FormField>
        <FormField label="Reconciliation Status" htmlFor="bs-st">
          <ErpSelect id="bs-st" className="erp-w-filter-md" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
            <option value="">All Status</option>
            {['UNMATCHED', 'SUGGESTED', 'PENDING_APPROVAL', 'MATCHED', 'EXPENSE', 'REVIEW', 'IGNORED'].map((s) => <option key={s} value={s}>{s}</option>)}
          </ErpSelect>
        </FormField>
        <FormField label="Transaction Type" htmlFor="bs-dir">
          <ErpSelect id="bs-dir" className="erp-w-filter-xs" value={dirFilter} onChange={(e) => { setDirFilter(e.target.value); setPage(1); }}>
            <option value="">All</option>
            <option value="CREDIT">Credit</option>
            <option value="DEBIT">Debit</option>
          </ErpSelect>
        </FormField>
        <FormField label="Channel" htmlFor="bs-ch">
          <ErpSelect id="bs-ch" className="erp-w-filter-sm" value={channelFilter} onChange={(e) => { setChannelFilter(e.target.value); setPage(1); }}>
            <option value="">All Channels</option>
            {['UPI', 'NEFT', 'IMPS', 'RTGS', 'CHQ', 'ACH', 'POS', 'CHARGES'].map((c) => <option key={c} value={c}>{c}</option>)}
          </ErpSelect>
        </FormField>
        <div className="flex-1 min-w-40 space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold erp-fg-neutral">Batch Progress</span>
            <span className="erp-mono font-bold">{reconciledCount} / {totalCount}</span>
          </div>
          <ErpProgressBar value={progressPct} tone="success" />
        </div>
        <div className="flex items-center gap-1.5">
          <ErpButton size="sm" roleVariant="secondary" icon="return" onClick={resetFilters}>Reset</ErpButton>
          <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => { void batchesQ.refetch(); void txQ.refetch(); void metricsQ.refetch(); }}>Refresh</ErpButton>
        </div>
      </div>

      {/* 5. Main Table (Desktop: selection only — open details via Actions menu) */}
      <ErpDataTable
        data={rows}
        columns={txCols}
        isLoading={txQ.isLoading}
        page={page}
        pageSize={pageSize}
        pageSizeOptions={[25, 50, 100]}
        onPageSizeChange={(n) => { setPageSize(n); setPage(1); }}
        totalRows={txQ.data?.totalRows ?? rows.length}
        onPageChange={setPage}
        hideCsvButton
        emptyMessage="No bank statement transactions to display"
      />

      {/* 6. EXACT Desktop Footer Bulk & Smart Rules Action Bar */}
      <div className="erp-card p-2.5 flex flex-wrap items-center gap-2 text-xs">
        <StatusBadge status={`${selectedIds.length} Selected`} tone={selectedIds.length > 0 ? 'primary' : 'neutral'} />
        <ErpButton size="sm" roleVariant="secondary" icon="payment" disabled={!canExpense || !allSelectedOpenDebits} onClick={openBulkExpense}>Move to Expense</ErpButton>
        <ErpButton size="sm" roleVariant="secondary" icon="bank" disabled={!canEntry || !allSelectedOpen} onClick={openBulkBank}>Move to Bank Entry</ErpButton>
        <ErpButton size="sm" roleVariant="secondary" icon="warning" disabled={!canReconcile || selectedIds.length === 0} onClick={() => { setReasonModal({ kind: 'BULK_REVIEW' }); setReasonText(''); }}>Reviewed</ErpButton>
        <ErpButton size="sm" roleVariant="secondary" icon="cancel" disabled={!canReconcile || selectedIds.length === 0} onClick={() => { setReasonModal({ kind: 'BULK_IGNORE' }); setReasonText(''); setBulkRememberIgnore(false); }}>Ignore</ErpButton>
        <ErpButton size="sm" roleVariant="primary" icon="link" disabled={!canReconcile} onClick={() => setAutoMatchOpen(true)}>Auto Match Suggestions</ErpButton>
        {bankRulesEnabled ? (
          <>
            <ErpButton size="sm" roleVariant="secondary" icon="settings" onClick={() => setRulesOpen(true)}>Rules</ErpButton>
            <ErpButton size="sm" roleVariant="secondary" icon="reconcile" disabled={!canReconcile} onClick={() => setConfirmRunRulesOpen(true)}>Run Rules</ErpButton>
          </>
        ) : null}
      </div>

      {/* Modals */}
      <BankImportWizardModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onOpenGuide={() => setGuideOpen(true)}
        onImported={(batchId) => {
          invalidateAll();
          if (batchId) {
            setScopeKey(`BATCH:${batchId}`);
            setScopeInitialized(true);
          }
        }}
      />

      <SourceEvidenceModal
        open={Boolean(sourceCtx)}
        importId={sourceCtx?.importId ?? ''}
        batch={sourceCtx?.batch}
        onClose={() => setSourceCtx(null)}
      />

      <AutoMatchSuggestionsModal
        open={autoMatchOpen}
        baseScope={baseScope}
        actor={actor}
        batchAccountName={activeBatch?.bankName}
        selectedTxIds={selectedIds}
        onClose={() => setAutoMatchOpen(false)}
        onApplied={invalidateAll}
      />

      <SmartRulesManagerModal open={rulesOpen} selectedImportId={selectedImportId} actor={actor} onClose={() => setRulesOpen(false)} onChanged={invalidateAll} />

      <GlMappingModal open={glMapOpen} onClose={() => setGlMapOpen(false)} />

      <QuickBankEntryModal
        tx={quickBankCtx?.tx ?? null}
        kind={quickBankCtx?.kind ?? null}
        actor={actor}
        batchAccountName={activeBatch?.bankName}
        onClose={() => setQuickBankCtx(null)}
        onSaved={invalidateAll}
      />

      <LinkedRecordsModal
        txId={linkageCtx?.txId ?? null}
        bankRef={linkageCtx?.bankRef}
        bankAmount={linkageCtx?.bankAmount}
        onClose={() => setLinkageCtx(null)}
      />

      {/* EXACT Desktop Bank Statement History Popup */}
      <ModalFrame
        open={historyOpen}
        size="xl"
        title="Bank Statement History"
        subtitle="Search and open any previous import without loading the full history into the selector."
        icon="audit"
        onClose={() => setHistoryOpen(false)}
      >
        <div className="space-y-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex-1 min-w-56">
              <ErpInput
                placeholder="Search bank, account, filename or imported by..."
                value={histSearchInput}
                onChange={(e) => setHistSearchInput(e.target.value)}
              />
            </div>
            <ErpButton
              size="sm"
              roleVariant="secondary"
              icon="return"
              onClick={() => {
                setHistSearchInput('');
                setHistSearch('');
                setHistAccount('');
                setHistStatus('');
                setHistFrom(startOfCurrentFyIso());
                setHistTo(todayBusinessIso());
                setHistPage(1);
                setHistSelected(null);
              }}
            >
              Reset
            </ErpButton>
            <ErpButton size="sm" roleVariant="primary" icon="search" onClick={() => { setHistSearch(histSearchInput); setHistPage(1); void histQ.refetch(); }}>
              Search
            </ErpButton>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            <FormField label="Bank / Account" htmlFor="hist-acc">
              <ErpSelect id="hist-acc" value={histAccount} onChange={(e) => { setHistAccount(e.target.value); setHistPage(1); }}>
                <option value="">All Bank Accounts</option>
                {uniqueAccounts.map(([acct, lbl]) => <option key={acct} value={acct}>{lbl}</option>)}
              </ErpSelect>
            </FormField>
            <FormField label="Status" htmlFor="hist-st">
              <ErpSelect id="hist-st" value={histStatus} onChange={(e) => { setHistStatus(e.target.value); setHistPage(1); }}>
                <option value="">All Status</option>
                <option value="IMPORTED">IMPORTED</option>
                <option value="PARTIALLY RECONCILED">PARTIALLY RECONCILED</option>
                <option value="FULLY RECONCILED">FULLY RECONCILED</option>
              </ErpSelect>
            </FormField>
            <FormField label="Statement From" htmlFor="hist-fd">
              <ErpDatePicker value={histFrom} onChange={(v) => { setHistFrom(v); setHistPage(1); }} />
            </FormField>
            <FormField label="Statement To" htmlFor="hist-td">
              <ErpDatePicker value={histTo} onChange={(v) => { setHistTo(v); setHistPage(1); }} />
            </FormField>
          </div>

          <ErpDataTable
            data={histQ.data?.rows ?? []}
            isLoading={histQ.isLoading}
            page={histPage}
            pageSize={histPageSize}
            pageSizeOptions={[25, 50, 100]}
            onPageSizeChange={(n) => { setHistPageSize(n); setHistPage(1); }}
            totalRows={histQ.data?.totalRows ?? 0}
            onPageChange={setHistPage}
            hideCsvButton
            highlightedRowId={histSelected?.id ?? null}
            onRowClick={(b: BankBatchDto) => setHistSelected(b)}
            columns={[
              { accessorKey: 'statementReference', header: 'Batch Ref', cell: ({ row }) => <span className="erp-mono font-bold erp-fg-primary">{row.original.statementReference || `#${row.original.id}`}</span> },
              { accessorKey: 'importedAt', header: 'Imported', cell: ({ row }) => formatBusinessDateTime(row.original.importedAt) },
              { accessorKey: 'bankName', header: 'Bank / Account', cell: ({ row }) => `${row.original.bankName ?? ''} (${maskAccountNo(row.original.bankAccount)})` },
              { id: 'period', header: 'Statement Period', cell: ({ row }) => `${formatBusinessDate(row.original.statementFrom)} to ${formatBusinessDate(row.original.statementTo)}` },
              { accessorKey: 'transactionCount', header: 'Rows', meta: { align: 'right' } },
              { accessorKey: 'totalCredit', header: 'Total Credits', cell: ({ row }) => <span className="erp-mono erp-fg-success">{formatInr(row.original.totalCredit ?? 0)}</span>, meta: { align: 'right' } },
              { accessorKey: 'totalDebit', header: 'Total Debits', cell: ({ row }) => <span className="erp-mono erp-fg-danger">{formatInr(row.original.totalDebit ?? 0)}</span>, meta: { align: 'right' } },
              { accessorKey: 'reconciledCount', header: 'Reconciled', cell: ({ row }) => `${row.original.reconciledCount ?? 0} / ${row.original.transactionCount ?? 0} (${Math.round(row.original.reconciliationPercent ?? 0)}%)`, meta: { align: 'center' } },
              { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'IMPORTED'} />, meta: { align: 'center' } },
            ]}
            emptyMessage="No bank statements match your filters."
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
            <ErpButton
              size="sm"
              roleVariant="delete"
              icon="delete"
              disabled={!canDelete || !histSelected}
              onClick={() => { if (histSelected) { setHistoryOpen(false); setDeleteBatchModal(histSelected); setDeleteConfirmText(''); } }}
            >
              Delete Statement
            </ErpButton>
            <ErpButton
              size="sm"
              roleVariant="primary"
              icon="view"
              disabled={!histSelected}
              onClick={() => { if (histSelected) { applyScopeChange(`BATCH:${histSelected.id}`); setHistoryOpen(false); } }}
            >
              Open Statement
            </ErpButton>
          </div>
        </div>
      </ModalFrame>

      {/* Screen Guide Modal */}
      <ModalFrame open={guideOpen} size="md" title="Bank Statement Reconciliation Guide" icon="ledger" onClose={() => setGuideOpen(false)}>
        <div className="space-y-2.5 text-xs">
          <div className="erp-card p-3"><strong>1. Import Statement:</strong> Upload .xlsx, .xls, or .csv bank statements. PDF statements require Desktop PdfTableExtractor.</div>
          <div className="erp-card p-3"><strong>2. Auto Match &amp; Rules:</strong> Use <em>Auto Match Suggestions</em> or <em>Rules</em> inside the footer to auto-categorize recurring narrations.</div>
          <div className="erp-card p-3"><strong>3. Manual Reconciliation:</strong> Open row <em>Actions</em> to match invoices, split multiple bills, record advances, post expenses, or reverse links.</div>
          <div className="erp-card p-3"><strong>4. Export &amp; GL (102x):</strong> Use the single <em>Export</em> dropdown to export Excel/PDF, CA BRS reports, and configure Bank GL Sub-Accounts (102x).</div>
          <div className="erp-card p-3"><strong>5. Delete Protection:</strong> Statements with matched ERP transactions cannot be deleted until matches are reversed individually.</div>
        </div>
      </ModalFrame>

      {/* Transaction Details & Note Modal (Desktop 3 KPIs + 9 rows + X/500 counter) */}
      <ModalFrame open={Boolean(detailTx)} size="md" title="Bank Transaction" subtitle="Detailed information of the imported bank transaction." icon="view" onClose={() => setDetailTx(null)}>
        {detailTx ? (
          <div className="space-y-3 text-xs">
            <KpiCardRow items={[
              { id: 'ba', label: Number(detailTx.credit ?? 0) > 0 ? 'Bank Credit' : 'Bank Debit', value: formatInr(Number(detailTx.credit || detailTx.debit || 0)), icon: 'amount', tone: Number(detailTx.credit ?? 0) > 0 ? 'success' : 'danger' },
              { id: 'bl', label: 'Account Balance', value: formatInr(detailTx.balance ?? 0), icon: 'bank', tone: 'primary' },
              { id: 'st', label: 'Reconciliation Status', value: detailTx.status ?? 'UNMATCHED', icon: 'reconcile', tone: 'indigo' },
            ]} />
            <div className="erp-card p-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div><div className="erp-fg-neutral">Statement Ref</div><div className="erp-mono font-bold">{detailTx.statementReference || `#${detailTx.sourceRowNumber ?? detailTx.id}`}</div></div>
              <div><div className="erp-fg-neutral">Transaction Date</div><div className="font-bold">{formatBusinessDate(detailTx.transactionDate)}</div></div>
              <div><div className="erp-fg-neutral">Reference / Cheque</div><div className="erp-mono font-bold">{detailTx.reference || '—'}</div></div>
              <div><div className="erp-fg-neutral">Match / Link</div><div className="erp-mono">{detailTx.linkedDocumentNo || detailTx.financeVoucherNo || 'Not linked yet'}</div></div>
              <div className="sm:col-span-2"><div className="erp-fg-neutral">Description / Narration</div><div>{detailTx.description || '—'}</div></div>
            </div>
            <div className="erp-card p-2 erp-tone-info">Original imported bank values are preserved and cannot be overwritten. Add only an ERP note below.</div>
            <FormField label={`ERP Note (Internal) — ${detailNote.length} / 500`} htmlFor="bs-note">
              <ErpTextarea id="bs-note" value={detailNote} onChange={(e) => setDetailNote(e.target.value.slice(0, 500))} maxLength={500} />
            </FormField>
            <div className="flex flex-wrap justify-end gap-2">
              <ErpButton size="sm" roleVariant="ghost" onClick={() => setDetailTx(null)}>Close</ErpButton>
              <ErpButton size="sm" roleVariant="save" icon="save" disabled={actionMut.isPending} onClick={() => actionMut.mutate({ url: `/api/bank-statements/transactions/${detailTx.id}/note`, body: { note: detailNote, user: actor, rowVersion: Number(detailTx.rowVersion ?? 0) } })}>Save Note</ErpButton>
            </div>
          </div>
        ) : null}
      </ModalFrame>

      {/* No-Match Fallback Dialog (Desktop BankStatementQuickEntryDialog parity) */}
      <ModalFrame open={Boolean(noMatchTx)} size="md" title="No Matching Invoice Found" subtitle={noMatchTx?.description} icon="search" onClose={() => setNoMatchTx(null)}>
        {noMatchTx ? (() => {
          const isCr = Number(noMatchTx.credit ?? 0) > 0;
          return (
            <div className="space-y-3 text-xs">
              <KpiCardRow items={[
                { id: 'amt', label: isCr ? 'Money Received' : 'Money Paid', value: formatInr(Number(noMatchTx.credit || noMatchTx.debit || 0)), icon: 'amount', tone: isCr ? 'success' : 'danger' },
                { id: 'ch', label: 'Channel', value: noMatchTx.channel || 'BANK', icon: 'transfer', tone: 'indigo' },
                { id: 'rf', label: 'Line Ref', value: noMatchTx.statementReference || `#${noMatchTx.sourceRowNumber ?? noMatchTx.id}`, icon: 'bank', tone: 'primary' },
              ]} />
              <div className="erp-card p-2.5">{noMatchTx.description || '—'}</div>
              <div className="flex flex-col gap-2">
                <ErpButton size="sm" roleVariant="primary" icon="customer" onClick={() => { const t = noMatchTx; setNoMatchTx(null); setQuickBankCtx({ tx: t, kind: 'ADVANCE' }); }}>
                  {isCr ? 'Record as Customer Advance Receipt' : 'Record as Supplier Advance Payment'}
                </ErpButton>
                <ErpButton size="sm" roleVariant="secondary" icon="bank" onClick={() => { const t = noMatchTx; setNoMatchTx(null); setQuickBankCtx({ tx: t, kind: 'CONTRA' }); }}>
                  Record as Internal Transfer (Contra) / Bank Entry
                </ErpButton>
                {!isCr ? (
                  <ErpButton size="sm" roleVariant="secondary" icon="wallet" onClick={() => { const t = noMatchTx; setNoMatchTx(null); openQuickExpense(t); }}>
                    Move to Expense (Bank Charges, Rent, Electricity...)
                  </ErpButton>
                ) : null}
                <ErpButton size="sm" roleVariant="secondary" icon="search" onClick={() => { const t = noMatchTx; setNoMatchTx(null); setShowAllCandidates(true); setSelectedMatchMap({}); setAutoSelectedForTx(t.id); setMatchTx(t); }}>
                  {isCr ? 'Browse All Unpaid Sales / Return Invoices Manually (Include 0%)' : 'Browse All Unpaid Purchase Bills / Refunds Manually (Include 0%)'}
                </ErpButton>
              </div>
            </div>
          );
        })() : null}
      </ModalFrame>

      {/* Manual Match Split-Allocation Workspace (6 EXACT Desktop KPIs + 12 cols w/ Doc Total & Paid) */}
      <ModalFrame open={Boolean(matchTx)} size="xl" title="Match Transaction" subtitle={matchTx ? `${formatBusinessDate(matchTx.transactionDate)} • ${matchTx.reference || '—'} • ${matchTx.description ?? ''}` : undefined} icon="reconcile" onClose={() => { setMatchTx(null); setPartialConfirmOpen(false); }}>
        <div className="space-y-3 text-xs">
          <KpiCardRow items={[
            { id: 'ba', label: 'Bank Amount', value: formatInr(bankAmt), icon: 'bank', tone: 'primary' },
            { id: 'al', label: 'Allocated', value: formatInr(allocatedAmt), icon: 'approve', tone: 'success' },
            { id: 'tr', label: 'Round-off / TDS', value: `${formatInr(totalRoundingAmt)} / ${formatInr(totalTdsAmt)}`, icon: 'tax', tone: 'purple' },
            { id: 'rm', label: 'Bank Remaining', value: formatInr(bankRemaining), icon: 'wallet', tone: Math.abs(bankRemaining) <= matchRoundingTolerance ? 'success' : 'warning' },
            { id: 'dr', label: 'Document Residual', value: formatInr(documentResidual), icon: 'statement', tone: documentResidual <= 0.01 ? 'success' : 'orange' },
            { id: 'ss', label: 'Settlement Status', value: settlementStatus, icon: 'reconcile', tone: settlementStatus.startsWith('Full') ? 'success' : 'warning' },
          ]} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-3">
              <ErpToggleSwitch checked={showAllCandidates} onChange={setShowAllCandidates} label="Show all unpaid documents (include 0% manual pick)" tone="info" />
              <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void candidatesQ.refetch()}>Refresh Suggestions</ErpButton>
              <span className="erp-fg-neutral">Tolerance: ±{formatInr(matchRoundingTolerance)}</span>
            </div>
            <div className="flex gap-2">
              <ErpButton size="sm" roleVariant="ghost" onClick={() => setMatchTx(null)}>Cancel</ErpButton>
              <ErpButton size="sm" roleVariant="save" icon="approve" disabled={actionMut.isPending || selectedMatchList.length === 0} onClick={submitAllocationsMatch}>
                Confirm Match
              </ErpButton>
            </div>
          </div>
          {partialConfirmOpen ? (
            <div className="erp-card p-3 erp-tone-warning flex flex-wrap items-center justify-between gap-2">
              <span><strong>Partial Document Settlement:</strong> Document residual of {formatInr(documentResidual)} will remain open after posting. Confirm?</span>
              <div className="flex gap-2">
                <ErpButton size="sm" roleVariant="ghost" onClick={() => setPartialConfirmOpen(false)}>Cancel</ErpButton>
                <ErpButton size="sm" roleVariant="warning" icon="approve" disabled={actionMut.isPending} onClick={executeMatchPost}>Confirm Partial Settlement</ErpButton>
              </div>
            </div>
          ) : null}
          <ErpDataTable
            data={(candidatesQ.data ?? []).map((c, i) => ({ ...c, id: c.type === 'MULTI_SPLIT' ? -(i + 1) : (c.id ?? i) }))}
            isLoading={candidatesQ.isLoading}
            hideCsvButton
            columns={[
              {
                id: 'pick',
                header: 'Select',
                cell: ({ row }) => {
                  const orig = row.original;
                  const checked =
                    orig.type === 'MULTI_SPLIT' && Array.isArray(orig.splitAllocations) && orig.splitAllocations.length > 0
                      ? orig.splitAllocations.every((sa) => Object.prototype.hasOwnProperty.call(selectedMatchMap, `${sa.targetType}:${sa.targetId}`))
                      : Object.prototype.hasOwnProperty.call(selectedMatchMap, `${orig.type}:${orig.id}`);
                  return (
                    <ErpButton size="sm" roleVariant={checked ? 'primary' : 'ghost'} onClick={() => toggleCandidatePick(orig)}>
                      {checked ? '✓' : '○'}
                    </ErpButton>
                  );
                },
                meta: { align: 'center' },
              },
              { accessorKey: 'confidence', header: 'Score', cell: ({ row }) => <StatusBadge status={`${row.original.confidence ?? 0}%`} tone={(row.original.confidence ?? 0) >= 85 ? 'success' : (row.original.confidence ?? 0) >= 50 ? 'warning' : 'neutral'} />, meta: { align: 'center' } },
              { accessorKey: 'matchReason', header: 'Match Basis' },
              { accessorKey: 'type', header: 'Type', cell: ({ row }) => <StatusBadge status={row.original.type} tone={row.original.type === 'MULTI_SPLIT' ? 'purple' : 'info'} /> },
              { accessorKey: 'documentNo', header: 'Document' },
              { accessorKey: 'partyName', header: 'Customer / Supplier' },
              { accessorKey: 'documentDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.documentDate) },
              { accessorKey: 'totalAmount', header: 'Document Total', cell: ({ row }) => formatInr(row.original.totalAmount ?? 0), meta: { align: 'right' } },
              { accessorKey: 'paidAmount', header: 'Paid / Refunded', cell: ({ row }) => formatInr(row.original.paidAmount ?? 0), meta: { align: 'right' } },
              { accessorKey: 'outstanding', header: 'Outstanding', cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(row.original.outstanding ?? 0)}</span>, meta: { align: 'right' } },
              {
                id: 'alloc',
                header: 'Allocation',
                cell: ({ row }) => {
                  const orig = row.original;
                  if (orig.type === 'MULTI_SPLIT' && Array.isArray(orig.splitAllocations)) {
                    return <span className="erp-mono font-semibold erp-fg-purple">{orig.splitAllocations.length} split bill(s)</span>;
                  }
                  const key = `${orig.type}:${orig.id}`;
                  const cur = selectedMatchMap[key];
                  return cur ? <ErpInput type="number" step="0.01" value={cur.amount} onChange={(e) => setSelectedMatchMap((p) => ({ ...p, [key]: { ...cur, amount: e.target.value } }))} /> : <span>—</span>;
                },
              },
            ]}
          />
        </div>
      </ModalFrame>

      {/* Quick Move to Expense Modal (3 KPIs + GST Master Toggle + Live Preview + Remember Rule) */}
      <ModalFrame open={Boolean(quickExpTx)} title="Quick Move to Expense" subtitle={quickExpTx ? `Post ${formatInr(Number(quickExpTx.debit ?? 0))} from Bank Statement` : undefined} icon="payment" size="md" onClose={() => setQuickExpTx(null)}>
        {quickExpTx ? (
          <form className="space-y-3 text-xs" onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (!expCategory.trim()) {
              pushToast({ tone: 'warning', title: 'Expense Category Required' });
              return;
            }
            actionMut.mutate({
              url: `/api/bank-statements/transactions/${quickExpTx.id}/expense`,
              body: {
                category: expCategory,
                accountName: expAccount,
                paymentMode: expMode,
                notes: expNotes,
                user: actor,
                gstRate: expClaimGst ? expRateNum : 0,
                interState: expClaimGst ? expInterState : false,
                vendorGstin: expClaimGst ? (expVendorGstin.trim() || undefined) : undefined,
                saveRule: promptRuleEnabled ? expRememberRule : false,
              },
            });
          }}>
            <KpiCardRow items={[
              { id: 'dr', label: 'Debit Amount', value: formatInr(Number(quickExpTx.debit ?? 0)), icon: 'amount', tone: 'danger' },
              { id: 'ac', label: 'Bank Account', value: expAccount || activeBatch?.bankName || 'Bank', icon: 'bank', tone: 'primary' },
              { id: 'rf', label: 'Ref / UTR', value: quickExpTx.reference || `#${quickExpTx.sourceRowNumber ?? quickExpTx.id}`, icon: 'transfer', tone: 'indigo' },
            ]} />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField label="Expense Category" required htmlFor="qe-cat">
                {expCategoryOptions.length > 0 ? (
                  <ErpSelect id="qe-cat" value={expCategory} onChange={(e) => setExpCategory(e.target.value)}>
                    {expCategoryOptions.map((c) => <option key={c} value={c}>{c}</option>)}
                  </ErpSelect>
                ) : (
                  <ErpInput id="qe-cat" value={expCategory} onChange={(e) => setExpCategory(e.target.value)} />
                )}
              </FormField>
              <FormField label="Bank / Account Name" htmlFor="qe-acc">
                {bankAcctOptions.length > 0 ? (
                  <ErpSelect id="qe-acc" value={expAccount} onChange={(e) => setExpAccount(e.target.value)}>
                    <option value="">Select Account...</option>
                    {bankAcctOptions.map((a) => <option key={a} value={a}>{a}</option>)}
                  </ErpSelect>
                ) : (
                  <ErpInput id="qe-acc" value={expAccount} onChange={(e) => setExpAccount(e.target.value)} />
                )}
              </FormField>
              <FormField label="Payment Mode" htmlFor="qe-mod">
                {payModeOptions.length > 0 ? (
                  <ErpSelect id="qe-mod" value={expMode} onChange={(e) => setExpMode(e.target.value)}>
                    {payModeOptions.map((pm) => <option key={pm} value={pm}>{pm}</option>)}
                  </ErpSelect>
                ) : (
                  <ErpInput id="qe-mod" value={expMode} onChange={(e) => setExpMode(e.target.value)} />
                )}
              </FormField>
            </div>
            <FormField label="Description / Notes" htmlFor="qe-n"><ErpTextarea id="qe-n" value={expNotes} onChange={(e) => setExpNotes(e.target.value)} /></FormField>
            <ErpToggleSwitch checked={expClaimGst} onChange={setExpClaimGst} label="Claim GST Input Credit on Bank Fee / Expense" tone="purple" />
            {expClaimGst ? (
              <div className="erp-card p-2.5 space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <FormField label="GST Rate (%)" htmlFor="qe-gst">
                    <ErpSelect id="qe-gst" value={expGstRate} onChange={(e) => setExpGstRate(e.target.value)}>
                      {['5', '12', '18', '28'].map((g) => <option key={g} value={g}>{g}%</option>)}
                    </ErpSelect>
                  </FormField>
                  <FormField label="Supply Type" htmlFor="qe-st">
                    <ErpSelect id="qe-st" value={expInterState ? 'INTER' : 'INTRA'} onChange={(e) => setExpInterState(e.target.value === 'INTER')}>
                      <option value="INTRA">Intra-State (CGST+SGST)</option>
                      <option value="INTER">Inter-State (IGST)</option>
                    </ErpSelect>
                  </FormField>
                  <FormField label="Bank / Vendor GSTIN" htmlFor="qe-vg"><ErpInput id="qe-vg" value={expVendorGstin} onChange={(e) => setExpVendorGstin(e.target.value.toUpperCase())} /></FormField>
                </div>
                <div className="erp-mono erp-fg-purple font-semibold">
                  Base Expense: {formatInr(expBaseTaxable)} + {expInterState ? 'IGST' : 'CGST+SGST'} {expRateNum}%: {formatInr(expTaxAmt)} = Total {formatInr(expBase)}
                </div>
              </div>
            ) : null}
            {promptRuleEnabled ? (
              <ErpToggleSwitch checked={expRememberRule} onChange={setExpRememberRule} label="Remember rule for future statements" tone="primary" />
            ) : null}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <ErpButton size="sm" roleVariant="ghost" icon="payment" onClick={() => { setQuickExpTx(null); openDeepLink({ moduleKey: 'BANK', reference: 'EXPENSE', source: 'Bank Statement' }); }}>
                Open full Expense screen
              </ErpButton>
              <div className="flex gap-2">
                <ErpButton roleVariant="ghost" onClick={() => setQuickExpTx(null)}>Cancel</ErpButton>
                <ErpButton type="submit" roleVariant="save" disabled={actionMut.isPending}>Save Expense &amp; Reconcile</ErpButton>
              </div>
            </div>
          </form>
        ) : null}
      </ModalFrame>

      {/* Bulk Move to Expense Modal */}
      <ModalFrame open={bulkExpOpen} title={`Bulk Move to Expense (${selectedIds.length} rows)`} icon="payment" size="sm" onClose={() => setBulkExpOpen(false)}>
        <form className="space-y-3 text-xs" onSubmit={(e) => {
          e.preventDefault();
          actionMut.mutate({ url: '/api/bank-statements/transactions/bulk/expense', body: { transactionIds: selectedIds, category: bulkCat, accountName: bulkAcct, paymentMode: bulkMode, notes: bulkNotes, saveRule: promptRuleEnabled ? bulkRememberRule : false, user: actor } });
        }}>
          <FormField label="Category" required htmlFor="be-cat">
            {expCategoryOptions.length > 0 ? (
              <ErpSelect id="be-cat" value={bulkCat} onChange={(e) => setBulkCat(e.target.value)}>
                {expCategoryOptions.map((c) => <option key={c} value={c}>{c}</option>)}
              </ErpSelect>
            ) : (
              <ErpInput id="be-cat" value={bulkCat} onChange={(e) => setBulkCat(e.target.value)} />
            )}
          </FormField>
          <FormField label="Account Name" htmlFor="be-ac">
            {bankAcctOptions.length > 0 ? (
              <ErpSelect id="be-ac" value={bulkAcct} onChange={(e) => setBulkAcct(e.target.value)}>
                <option value="">Select Account...</option>
                {bankAcctOptions.map((a) => <option key={a} value={a}>{a}</option>)}
              </ErpSelect>
            ) : (
              <ErpInput id="be-ac" value={bulkAcct} onChange={(e) => setBulkAcct(e.target.value)} />
            )}
          </FormField>
          <FormField label="Payment Mode" htmlFor="be-md">
            {payModeOptions.length > 0 ? (
              <ErpSelect id="be-md" value={bulkMode} onChange={(e) => setBulkMode(e.target.value)}>
                {payModeOptions.map((pm) => <option key={pm} value={pm}>{pm}</option>)}
              </ErpSelect>
            ) : (
              <ErpInput id="be-md" value={bulkMode} onChange={(e) => setBulkMode(e.target.value)} />
            )}
          </FormField>
          <FormField label="Common Note" htmlFor="be-nt"><ErpTextarea id="be-nt" value={bulkNotes} onChange={(e) => setBulkNotes(e.target.value)} /></FormField>
          {promptRuleEnabled ? <ErpToggleSwitch checked={bulkRememberRule} onChange={setBulkRememberRule} label="Remember rule for future statements" tone="primary" /> : null}
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setBulkExpOpen(false)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="save" disabled={actionMut.isPending}>Post Bulk Expense</ErpButton></div>
        </form>
      </ModalFrame>

      {/* Bulk Move to Bank Entry Modal */}
      <ModalFrame open={bulkBankOpen} title={`Bulk Move to Bank Entry (${selectedIds.length} rows)`} icon="bank" size="sm" onClose={() => setBulkBankOpen(false)}>
        <form className="space-y-3 text-xs" onSubmit={(e) => {
          e.preventDefault();
          actionMut.mutate({ url: '/api/bank-statements/transactions/bulk/bank-entry', body: { transactionIds: selectedIds, accountName: bulkAcct, paymentMode: bulkMode, notes: bulkNotes, saveRule: promptRuleEnabled ? bulkRememberRule : false, user: actor } });
        }}>
          <FormField label="Account Name" htmlFor="bb-ac">
            {bankAcctOptions.length > 0 ? (
              <ErpSelect id="bb-ac" value={bulkAcct} onChange={(e) => setBulkAcct(e.target.value)}>
                <option value="">Select Account...</option>
                {bankAcctOptions.map((a) => <option key={a} value={a}>{a}</option>)}
              </ErpSelect>
            ) : (
              <ErpInput id="bb-ac" value={bulkAcct} onChange={(e) => setBulkAcct(e.target.value)} />
            )}
          </FormField>
          <FormField label="Payment Mode" htmlFor="bb-md">
            {payModeOptions.length > 0 ? (
              <ErpSelect id="bb-md" value={bulkMode} onChange={(e) => setBulkMode(e.target.value)}>
                {payModeOptions.map((pm) => <option key={pm} value={pm}>{pm}</option>)}
              </ErpSelect>
            ) : (
              <ErpInput id="bb-md" value={bulkMode} onChange={(e) => setBulkMode(e.target.value)} />
            )}
          </FormField>
          <FormField label="Notes (optional)" htmlFor="bb-nt"><ErpTextarea id="bb-nt" value={bulkNotes} onChange={(e) => setBulkNotes(e.target.value)} /></FormField>
          {promptRuleEnabled ? <ErpToggleSwitch checked={bulkRememberRule} onChange={setBulkRememberRule} label="Remember rule for future statements" tone="primary" /> : null}
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setBulkBankOpen(false)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="save" disabled={actionMut.isPending}>Post Bulk Entry</ErpButton></div>
        </form>
      </ModalFrame>

      {/* Styled Reason Modal w/ Selected/Eligible/Skipped summary & Remember Ignore Rule */}
      <ModalFrame open={Boolean(reasonModal)} title={reasonModal?.kind.includes('IGNORE') ? 'Ignore Bank Transaction' : 'Mark for Review'} icon={reasonModal?.kind.includes('IGNORE') ? 'cancel' : 'warning'} size="sm" onClose={() => setReasonModal(null)}>
        <form className="space-y-3 text-xs" onSubmit={(e) => { e.preventDefault(); void submitReasonAction(); }}>
          {reasonModal?.kind.startsWith('BULK_') ? (() => {
            const elig = selectedRows.filter((r) => ['UNMATCHED', 'SUGGESTED', 'REVIEW'].includes((r.status ?? '').toUpperCase())).length;
            return (
              <div className="erp-card p-2.5 erp-tone-info">
                Selected: <strong>{selectedRows.length}</strong> • Eligible: <strong>{elig}</strong> • Skipped: <strong>{selectedRows.length - elig}</strong>
              </div>
            );
          })() : null}
          {reasonModal?.kind.includes('IGNORE') ? (
            <div className="erp-card p-2 erp-tone-warning">Ignored transactions are excluded from open matching but preserved for audit history.</div>
          ) : null}
          <FormField label="Required reason" required htmlFor="rsn-txt"><ErpTextarea id="rsn-txt" value={reasonText} onChange={(e) => setReasonText(e.target.value)} /></FormField>
          {reasonModal?.kind === 'BULK_IGNORE' && promptRuleEnabled ? (
            <ErpToggleSwitch checked={bulkRememberIgnore} onChange={setBulkRememberIgnore} label="Remember ignore rule for future statements" tone="primary" />
          ) : null}
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setReasonModal(null)}>Cancel</ErpButton><ErpButton type="submit" roleVariant={reasonModal?.kind.includes('IGNORE') ? 'delete' : 'warning'} disabled={!reasonText.trim()}>Confirm</ErpButton></div>
        </form>
      </ModalFrame>

      {/* Run Rules Confirmation Modal */}
      <ModalFrame open={confirmRunRulesOpen} size="sm" title="Run Active Smart Rules" icon="reconcile" onClose={() => setConfirmRunRulesOpen(false)}>
        <div className="space-y-3 text-xs">
          {selectedImportId ? (
            <p className="m-0">Evaluate and apply all active Smart Bank Rules on <strong>{activeBatch ? (activeBatch.statementReference || `#${activeBatch.id}`) : `Batch #${selectedImportId}`}</strong>?</p>
          ) : (
            <p className="m-0 erp-fg-warning font-semibold">Select a specific imported statement batch first — the server runs Smart Rules per statement batch.</p>
          )}
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setConfirmRunRulesOpen(false)}>Cancel</ErpButton>
            <ErpButton
              roleVariant="primary"
              icon="reconcile"
              disabled={actionMut.isPending || !selectedImportId}
              onClick={() => {
                if (!selectedImportId) return;
                actionMut.mutate({ url: `/api/bank-statements/imports/${selectedImportId}/rules/apply?user=${encodeURIComponent(actor)}` });
              }}
            >
              Confirm &amp; Run Rules
            </ErpButton>
          </div>
        </div>
      </ModalFrame>

      {/* Styled Reverse Confirmation Modal */}
      <ModalFrame open={Boolean(reverseConfirmTx)} title="Unmatch / Reverse Reconciliation" icon="return" size="sm" onClose={() => setReverseConfirmTx(null)}>
        <div className="space-y-3 text-xs">
          <p className="m-0">Reverse this reconciliation for <strong>{reverseConfirmTx?.statementReference || `#${reverseConfirmTx?.sourceRowNumber ?? reverseConfirmTx?.id}`}</strong>? Linked payment/finance records will be safely reversed and the bank transaction will return to UNMATCHED.</p>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setReverseConfirmTx(null)}>Cancel</ErpButton>
            <ErpButton roleVariant="delete" disabled={actionMut.isPending} onClick={() => { if (reverseConfirmTx) actionMut.mutate({ url: `/api/bank-statements/transactions/${reverseConfirmTx.id}/reverse?user=${encodeURIComponent(actor)}` }); }}>Confirm Reverse</ErpButton>
          </div>
        </div>
      </ModalFrame>

      {/* CRITICAL SAFETY: Hard-blocks Delete Statement when matched > 0 + case-sensitive DELETE */}
      <ModalFrame open={Boolean(deleteBatchModal)} title={deleteBlockedByMatched ? 'Statement Deletion Blocked' : `Delete Statement — ${deleteBatchModal?.statementReference || deleteBatchModal?.sourceFileName || ''}`} icon="warning" size="sm" onClose={() => setDeleteBatchModal(null)}>
        <div className="space-y-3 text-xs">
          {deleteMetricsQ.data ? (
            <div className={`erp-card p-2.5 ${deleteBlockedByMatched ? 'erp-tone-danger' : 'erp-tone-warning'}`}>
              <strong>Impact Summary:</strong> Transactions: {deleteMetricsQ.data.total ?? 0} • Matched ERP: {deleteMetricsQ.data.matched ?? 0} • Expense entries: {deleteMetricsQ.data.expenses ?? 0} • Ignored: {deleteMetricsQ.data.ignored ?? 0}
            </div>
          ) : null}
          {deleteBlockedByMatched ? (
            <>
              <p className="m-0 erp-fg-danger font-semibold">Statement contains matched ERP transactions. Reverse those matches individually before deleting this statement.</p>
              <div className="flex justify-end"><ErpButton roleVariant="secondary" onClick={() => setDeleteBatchModal(null)}>Close</ErpButton></div>
            </>
          ) : (
            <>
              <p className="m-0">Type <strong>DELETE</strong> (exact uppercase) to confirm permanent removal:</p>
              <ErpInput value={deleteConfirmText} onChange={(e) => setDeleteConfirmText(e.target.value)} placeholder="DELETE" />
              <div className="flex justify-end gap-2">
                <ErpButton roleVariant="ghost" onClick={() => setDeleteBatchModal(null)}>Cancel</ErpButton>
                <ErpButton roleVariant="delete" disabled={deleteConfirmText.trim() !== 'DELETE' || deleteBatchMut.isPending} onClick={() => { if (deleteBatchModal) deleteBatchMut.mutate(deleteBatchModal); }}>Confirm Delete</ErpButton>
              </div>
            </>
          )}
        </div>
      </ModalFrame>

      <AuditTimelineDrawer
        open={Boolean(auditTxId)}
        title={`Bank Tx Audit — #${auditTxId ?? ''}`}
        entries={(auditQ.data ?? []).map((a) => ({
          id: String(a.id),
          action: a.eventType ?? 'EVENT',
          actor: a.performedBy ?? 'SYSTEM',
          timestamp: formatBusinessDateTime(a.createdAt),
          changes: [{ field: 'status', before: a.previousStatus ?? '—', after: `${a.newStatus ?? '—'} ${a.detail ?? ''}`.trim() }],
        }))}
        onClose={() => setAuditTxId(null)}
      />
    </div>
  );
}
