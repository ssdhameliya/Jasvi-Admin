import { useMemo, useState, type FormEvent } from 'react';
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
import { ExportMenu } from '../../../components/erp/ExportMenu';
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
import { formatBusinessDate, formatBusinessDateTime, formatInr } from '../../../core/clock/businessClock';
import { triggerCsvDownload } from '../../../core/export/exportCsv';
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

export function BankStatementView({ mode }: { mode: 'STATEMENT' | 'BRS' }) {
  // Scope: '' = all, 'BATCH:<id>' = single batch, 'ACCT:<account>' = per-account consolidated
  const [scopeKey, setScopeKey] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState('');
  const [dirFilter, setDirFilter] = useState('');
  const [channelFilter, setChannelFilter] = useState('');
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [exporting, setExporting] = useState(false);

  // History modal filters & pagination
  const [historyOpen, setHistoryOpen] = useState(false);
  const [histSearch, setHistSearch] = useState('');
  const [histStatus, setHistStatus] = useState('');
  const [histAccount, setHistAccount] = useState('');
  const [histFrom, setHistFrom] = useState('');
  const [histTo, setHistTo] = useState('');
  const [histPage, setHistPage] = useState(1);
  const [histPageSize, setHistPageSize] = useState(25);

  // Dialog states
  const [importOpen, setImportOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [glMapOpen, setGlMapOpen] = useState(false);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [autoMatchOpen, setAutoMatchOpen] = useState(false);
  const [linkageTxId, setLinkageTxId] = useState<number | null>(null);
  const [auditTxId, setAuditTxId] = useState<number | null>(null);

  // Manual Match modal (Desktop default: showAllCandidates = false)
  const [matchTx, setMatchTx] = useState<BankTransactionDto | null>(null);
  const [showAllCandidates, setShowAllCandidates] = useState(false);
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
  const [expGstRate, setExpGstRate] = useState('0');
  const [expInterState, setExpInterState] = useState(false);
  const [expVendorGstin, setExpVendorGstin] = useState('');

  // Styled Reason / Bulk / Confirm modals (zero window.prompt / window.confirm)
  const [reasonModal, setReasonModal] = useState<{ kind: 'REVIEW' | 'IGNORE' | 'BULK_REVIEW' | 'BULK_IGNORE'; tx?: BankTransactionDto } | null>(null);
  const [reasonText, setReasonText] = useState('');
  const [bulkExpOpen, setBulkExpOpen] = useState(false);
  const [bulkBankOpen, setBulkBankOpen] = useState(false);
  const [bulkCat, setBulkCat] = useState('');
  const [bulkAcct, setBulkAcct] = useState('');
  const [bulkMode, setBulkMode] = useState('');
  const [bulkNotes, setBulkNotes] = useState('');
  const [deleteBatchModal, setDeleteBatchModal] = useState<BankBatchDto | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [reverseConfirmTx, setReverseConfirmTx] = useState<BankTransactionDto | null>(null);

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { state: settings, isFlagEnabled, getSetting } = useSettings();
  const { session, hasPermission } = useAuth();
  const { openDeepLink } = useDeepLink();
  const actor = session?.username ?? 'Admin';

  // RBAC aligned to PermissionCatalog.java + Desktop BankStatementController
  const canEntry = hasPermission('BANK_EXPENSE.ENTRY') || hasPermission('BANK_ENTRY.CREATE') || hasPermission('BANK_STATEMENT.EDIT');
  const canExpense = hasPermission('BANK_EXPENSE.EXPENSE') || hasPermission('EXPENSE_ENTRY.CREATE') || hasPermission('BANK_STATEMENT.EDIT');
  const canReconcile = hasPermission('BANK_EXPENSE.RECONCILE') || hasPermission('BANK_STATEMENT.EDIT') || hasPermission('BANK_STATEMENT.CREATE');
  const canDelete = hasPermission('BANK_EXPENSE.DELETE') || hasPermission('BANK_STATEMENT.DELETE');

  // Settings-driven feature flags & tolerance
  const bankRulesEnabled = isFlagEnabled('module.bankRules.enabled', true);
  const matchRoundingTolerance = useMemo(() => {
    const raw = Number(getSetting('payment.bankMatchRoundingTolerance', '1.00'));
    if (!Number.isFinite(raw)) return 1.0;
    return Math.min(5, Math.max(0, raw));
  }, [getSetting]);
  const promptRemittance = isFlagEnabled('bank.promptRemittanceOnMatch.enabled', false);
  const remitEmailEnabled = isFlagEnabled('bank.paymentConfirmationEmail.enabled', false);
  const remitWaEnabled = isFlagEnabled('whatsapp.paymentConfirmation.enabled', false);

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

  const selectedImportId = scopeKey.startsWith('BATCH:') ? scopeKey.slice(6) : '';
  const selectedAccount = scopeKey.startsWith('ACCT:') ? scopeKey.slice(5) : '';
  const baseScope = selectedImportId ? `/api/bank-statements/imports/${selectedImportId}` : '/api/bank-statements/accounts';

  const batchesQ = useQuery({
    queryKey: ['bank', 'batches'],
    queryFn: async ({ signal }) => {
      const res = await apiRequest<BankBatchPageDto>('/api/bank-statements/imports/page?page=0&size=200', { signal });
      return res.data?.rows ?? [];
    },
  });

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
    for (const b of batchesQ.data ?? []) {
      const key = (b.bankAccount ?? '').trim();
      if (key && !map.has(key)) map.set(key, `${b.bankName ?? 'Bank'} (${key})`);
    }
    return Array.from(map.entries());
  }, [batchesQ.data]);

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
      setPartialConfirmOpen(false);
      setQuickExpTx(null);
      setDetailTx(null);
      setBulkExpOpen(false);
      setBulkBankOpen(false);
      setReasonModal(null);
      setReasonText('');
      setReverseConfirmTx(null);
      setSelectedIds([]);
      invalidateAll();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Action Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const deleteBatchMut = useMutation({
    mutationFn: async (batch: BankBatchDto) =>
      apiRequest(`/api/bank-statements/imports/${batch.id}?confirmation=DELETE&user=${encodeURIComponent(actor)}`, {
        method: 'DELETE',
      }),
    onSuccess: (res) => {
      const pending = Boolean(res.staged) || isPendingApprovalPayload(res.data);
      pushToast({
        tone: pending ? 'warning' : 'info',
        title: pending ? 'Delete Staged for Approval' : 'Statement Deleted',
      });
      setDeleteBatchModal(null);
      setDeleteConfirmText('');
      setScopeKey('');
      invalidateAll();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Delete Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const rows = useMemo(() => txQ.data?.rows ?? [], [txQ.data]);
  const m = metricsQ.data;
  const activeBatch = useMemo(
    () => (batchesQ.data ?? []).find((b) => String(b.id) === selectedImportId) ?? null,
    [batchesQ.data, selectedImportId]
  );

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
    setSearch('');
    setFromDate('');
    setToDate('');
    setPage(1);
    setSelectedIds([]);
  };

  const openQuickExpense = (tx: BankTransactionDto) => {
    setQuickExpTx(tx);
    setExpCategory(expCategoryOptions[0] ?? 'Bank Charges');
    setExpAccount(activeBatch?.bankName ?? bankAcctOptions[0] ?? '');
    setExpMode(payModeOptions[0] ?? 'NEFT');
    setExpNotes(tx.description ?? '');
    setExpGstRate('0');
    setExpInterState(false);
    setExpVendorGstin('');
  };

  const openBulkExpense = () => {
    setBulkCat(expCategoryOptions[0] ?? 'Bank Charges');
    setBulkAcct(activeBatch?.bankName ?? bankAcctOptions[0] ?? '');
    setBulkMode(payModeOptions[0] ?? 'NEFT');
    setBulkNotes('');
    setBulkExpOpen(true);
  };

  const openBulkBank = () => {
    setBulkAcct(activeBatch?.bankName ?? bankAcctOptions[0] ?? '');
    setBulkMode(payModeOptions[0] ?? 'NEFT');
    setBulkNotes('');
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
      const picks = rows.filter((r) => selectedIds.includes(r.id));
      let pendingCount = 0;
      try {
        for (const tx of picks) {
          const res = await apiRequest<Record<string, unknown>>(`/api/bank-statements/transactions/${tx.id}/${endpoint}`, {
            method: 'POST',
            body: endpoint === 'review' ? { note, user: actor, rowVersion: Number(tx.rowVersion ?? 0) } : { note, user: actor },
          });
          if (res.staged || isPendingApprovalPayload(res.data)) pendingCount += 1;
        }
        pushToast({
          tone: pendingCount > 0 ? 'warning' : 'success',
          title:
            pendingCount > 0
              ? `${picks.length - pendingCount} updated • ${pendingCount} pending approval`
              : `${picks.length} row(s) marked ${endpoint === 'review' ? 'for Review' : 'Ignored'}`,
        });
        setReasonModal(null);
        setReasonText('');
        setSelectedIds([]);
        invalidateAll();
      } catch (err) {
        pushToast({ tone: 'danger', title: 'Bulk Update Failed', body: err instanceof Error ? err.message : 'Error' });
      }
    }
  };

  // Manual match math (exact sum / tolerance / TDS / round-off / residual)
  const bankAmt = Number(matchTx?.credit || matchTx?.debit || 0);
  const selectedMatchList = useMemo(() => Object.values(selectedMatchMap), [selectedMatchMap]);
  const allocatedAmt = useMemo(
    () => selectedMatchList.reduce((s, a) => s + (Number(a.amount) || 0), 0),
    [selectedMatchList]
  );
  const totalTdsAmt = useMemo(
    () => selectedMatchList.reduce((s, a) => s + (Number(a.tds) || 0), 0),
    [selectedMatchList]
  );
  const totalRoundingAmt = useMemo(
    () => selectedMatchList.reduce((s, a) => s + (Number(a.rounding) || 0), 0),
    [selectedMatchList]
  );
  const residualAmt = bankAmt - allocatedAmt;

  const executeMatchPost = () => {
    if (!matchTx) return;
    const allocations = selectedMatchList
      .map((a) => ({
        targetType: a.type,
        targetId: a.id,
        amount: Number(a.amount),
      }))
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
    if (allocatedAmt > bankAmt + matchRoundingTolerance) {
      pushToast({
        tone: 'danger',
        title: 'Allocation Exceeds Bank Amount',
        body: `Allocated ${formatInr(allocatedAmt)} exceeds ${formatInr(bankAmt)} by more than tolerance (${formatInr(matchRoundingTolerance)}).`,
      });
      return;
    }
    if (bankAmt - allocatedAmt > matchRoundingTolerance) {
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
        if (allPicked) {
          return Object.fromEntries(Object.entries(prev).filter(([k]) => !splitKeys.includes(k)));
        }
        const next = { ...prev };
        for (const sa of cand.splitAllocations ?? []) {
          const k = `${sa.targetType}:${sa.targetId}`;
          next[k] = {
            type: sa.targetType,
            id: Number(sa.targetId),
            amount: String(sa.amount),
          };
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

  const exportBrsReport = async (kind: 'CSV' | 'PDF') => {
    setExporting(true);
    try {
      const p = new URLSearchParams();
      if (!selectedImportId && selectedAccount) p.set('account', selectedAccount);
      if (fromDate) p.set('fromDate', fromDate);
      if (toDate) p.set('toDate', toDate);
      const qs = p.toString();
      const b = (await apiRequest<BrsSummaryDto>(`${baseScope}/brs${qs ? `?${qs}` : ''}`)).data;
      if (kind === 'CSV') {
        const brsRows = [
          ...(b?.unclearedCredits ?? []).map((r) => ['CREDIT', r.transactionDate, r.reference, r.description, 0, r.credit]),
          ...(b?.unclearedDebits ?? []).map((r) => ['DEBIT', r.transactionDate, r.reference, r.description, r.debit, 0]),
        ];
        triggerCsvDownload('bank-brs-report.csv', ['Type', 'Date', 'Reference', 'Narration', 'Debit', 'Credit'], brsRows);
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
      await exportBrsReport('CSV');
      return;
    }
    setExporting(true);
    try {
      const all = await fetchAllStatementRows();
      triggerCsvDownload(
        'bank-statements.csv',
        ['Line Ref', 'Date', 'Reference', 'Narration', 'Debit', 'Credit', 'Balance', 'Status', 'Link'],
        all.map((r) => [r.statementReference || `#${r.sourceRowNumber ?? r.id}`, r.transactionDate, r.reference, r.description, r.debit, r.credit, r.balance, r.status, r.linkedDocumentNo ?? r.financeVoucherNo ?? ''])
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
        <span className="erp-mono erp-fg-indigo font-bold">
          {row.original.statementReference || `#${row.original.sourceRowNumber ?? row.original.id}`}
        </span>
      ),
    },
    { accessorKey: 'transactionDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.transactionDate) },
    { accessorKey: 'reference', header: 'Ref / Chq No.', cell: ({ row }) => <span className="erp-mono">{row.original.reference || '—'}</span> },
    {
      accessorKey: 'description',
      header: 'Description / Narration',
      cell: ({ row }) => {
        const ch = row.original.channel;
        return (
          <div className="flex flex-wrap items-center gap-1.5">
            {ch ? (
              <ErpButton size="sm" roleVariant="ghost" onClick={() => { setChannelFilter(ch); setPage(1); }}>
                <span className="erp-badge erp-tone-indigo">{ch}</span>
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
        const ref = tx.linkedDocumentNo || tx.financeVoucherNo || tx.matchLink;
        const extraLinks = (tx.linkedAllocations ?? []).length;
        if ((tx.status ?? '').toUpperCase() === 'PENDING_APPROVAL') {
          return (
            <ErpButton size="sm" roleVariant="ghost" onClick={() => openDeepLink({ moduleKey: 'MAKER_CHECKER', reference: '', source: 'Bank Statement' })}>
              <StatusBadge status="APPROVAL INBOX" tone="warning" />
            </ErpButton>
          );
        }
        return ref ? (
          <div className="flex items-center gap-1">
            <ErpButton size="sm" roleVariant="ghost" onClick={() => openDeepLink({ reference: ref, source: 'Bank Statement' })}>
              <span className="erp-mono erp-fg-primary font-semibold">{ref}</span>
            </ErpButton>
            {extraLinks > 1 ? (
              <ErpButton size="sm" roleVariant="ghost" onClick={() => setLinkageTxId(tx.id)}>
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
        const items: ActionMenuItem[] = [
          { id: 'view', label: 'View Transaction Details', icon: 'view', tone: 'info', onSelect: () => { setDetailTx(tx); setDetailNote(tx.notes ?? ''); } },
          { id: 'src', label: 'View Imported Statement', icon: 'folder', tone: 'indigo', disabled: !batchId, onSelect: () => { if (!selectedImportId && tx.importId) setScopeKey(`BATCH:${tx.importId}`); setSourceOpen(true); } },
          { id: 'aud', label: 'View Audit History', icon: 'audit', tone: 'purple', onSelect: () => setAuditTxId(tx.id) },
          ...(isOpen
            ? [
                { id: 'mat', label: st === 'SUGGESTED' ? 'Review Suggested Match' : 'Match Transaction', icon: 'reconcile' as const, tone: 'primary' as const, dividerBefore: true, disabled: !canReconcile, onSelect: () => { setSelectedMatchMap({}); setShowAllCandidates(false); setMatchTx(tx); } },
                ...(isDebit ? [{ id: 'exp', label: 'Quick Move to Expense', icon: 'payment' as const, tone: 'orange' as const, disabled: !canExpense, onSelect: () => openQuickExpense(tx) }] : []),
                ...(isDebit ? [{ id: 'exp-full', label: 'Open Full Expense Screen', icon: 'payment' as const, tone: 'purple' as const, onSelect: () => openDeepLink({ moduleKey: 'BANK', reference: 'EXPENSE', source: 'Bank Statement' }) }] : []),
                { id: 'bnk', label: 'Quick Bank Entry', icon: 'bank' as const, tone: 'teal' as const, disabled: !canEntry, onSelect: () => setQuickBankCtx({ tx, kind: 'BANK' }) },
                { id: 'contra', label: 'Internal Transfer (Contra)', icon: 'transfer' as const, tone: 'info' as const, disabled: !canEntry, onSelect: () => setQuickBankCtx({ tx, kind: 'CONTRA' }) },
                { id: 'adv', label: isDebit ? 'Record Supplier Advance' : 'Record Customer Advance', icon: 'wallet' as const, tone: 'success' as const, disabled: !canEntry, onSelect: () => setQuickBankCtx({ tx, kind: 'ADVANCE' }) },
                ...(st !== 'REVIEW' ? [{ id: 'rev', label: 'Mark for Review', icon: 'warning' as const, tone: 'warning' as const, dividerBefore: true, disabled: !canReconcile, onSelect: () => { setReasonModal({ kind: 'REVIEW', tx }); setReasonText(''); } }] : []),
                { id: 'ign', label: 'Mark as Ignored', icon: 'cancel' as const, tone: 'danger' as const, dividerBefore: st === 'REVIEW', disabled: !canReconcile, onSelect: () => { setReasonModal({ kind: 'IGNORE', tx }); setReasonText(''); } },
              ]
            : isPendingApproval
              ? [
                  { id: 'mc', label: 'Open Approval Inbox...', icon: 'makerChecker' as const, tone: 'warning' as const, dividerBefore: true, onSelect: () => openDeepLink({ moduleKey: 'MAKER_CHECKER', reference: '', source: 'Bank Statement' }) },
                ]
              : isIgnored
                ? [
                    { id: 'ret', label: 'Return to Unmatched', icon: 'return' as const, tone: 'info' as const, dividerBefore: true, disabled: !canReconcile, onSelect: () => setReverseConfirmTx(tx) },
                  ]
                : [
                    { id: 'lnk', label: 'View Match / Linked Record', icon: 'link' as const, tone: 'info' as const, dividerBefore: true, onSelect: () => setLinkageTxId(tx.id) },
                    ...(tx.financeEntryId ? [{ id: 'vbnk', label: st === 'EXPENSE' ? 'View Expense' : 'View Bank Entry', icon: 'bank' as const, tone: 'teal' as const, onSelect: () => openDeepLink({ moduleKey: st === 'EXPENSE' ? 'EXPENSE' : 'BANK_ENTRY', reference: tx.financeVoucherNo || '', source: 'Bank Statement' }) }] : []),
                    { id: 'unm', label: 'Unmatch / Reverse', icon: 'return' as const, tone: 'danger' as const, dividerBefore: true, disabled: !canReconcile, onSelect: () => setReverseConfirmTx(tx) },
                  ]),
          { id: 'inbox', label: 'Maker / Checker Inbox', icon: 'makerChecker', tone: 'warning', dividerBefore: true, onSelect: () => openDeepLink({ moduleKey: 'MAKER_CHECKER', reference: '', source: 'Bank Statement' }) },
        ];
        return <ActionMenu items={items} />;
      },
      meta: { align: 'center' },
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [allVisibleSelected, selectedIds, selectedImportId, canReconcile, canEntry, canExpense]);

  const scopeSelector = (
    <ErpSelect className="erp-w-batch" value={scopeKey} onChange={(e) => { setScopeKey(e.target.value); setPage(1); setSelectedIds([]); }}>
      <option value="">All Statements (Consolidated)</option>
      {uniqueAccounts.map(([acct, label]) => (
        <option key={`ACCT:${acct}`} value={`ACCT:${acct}`}>[CONSOLIDATED] {label}</option>
      ))}
      {(batchesQ.data ?? []).map((bt) => (
        <option key={`BATCH:${bt.id}`} value={`BATCH:${bt.id}`}>
          [{bt.statementReference || `#${bt.id}`}] {bt.bankName ?? 'Bank'} • {bt.bankAccount ?? ''} • {bt.status ?? 'IMPORTED'}
        </option>
      ))}
    </ErpSelect>
  );

  if (mode === 'BRS') {
    const b = brsQ.data;
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2 items-center">
            {scopeSelector}
            <ErpDatePicker value={fromDate} onChange={setFromDate} />
            <ErpDatePicker value={toDate} onChange={setToDate} />
            <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void brsQ.refetch()}>Refresh</ErpButton>
          </div>
          <ExportMenu exporting={exporting} onExportExcel={() => void exportCsv()} onExportPdf={() => void exportPdf()} />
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
            <ErpDataTable data={b?.unclearedCredits ?? []} isLoading={brsQ.isLoading} columns={[
              { accessorKey: 'transactionDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.transactionDate) },
              { accessorKey: 'reference', header: 'Reference' },
              { accessorKey: 'description', header: 'Narration' },
              { accessorKey: 'credit', header: 'Credit (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-success">{formatInr(row.original.credit ?? 0)}</span>, meta: { align: 'right' } },
            ]} />
          </div>
          <div className="space-y-2">
            <div className="font-bold text-xs">Uncleared Debits ({b?.unclearedDebits?.length ?? 0})</div>
            <ErpDataTable data={b?.unclearedDebits ?? []} isLoading={brsQ.isLoading} columns={[
              { accessorKey: 'transactionDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.transactionDate) },
              { accessorKey: 'reference', header: 'Reference' },
              { accessorKey: 'description', header: 'Narration' },
              { accessorKey: 'debit', header: 'Debit (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-danger">{formatInr(row.original.debit ?? 0)}</span>, meta: { align: 'right' } },
            ]} />
          </div>
        </div>
      </div>
    );
  }

  const totalCount = m?.total ?? 0;
  const reconciledCount = m?.reconciled ?? ((m?.matched ?? 0) + (m?.expenses ?? 0) + (m?.ignored ?? 0));
  const progressPct = totalCount > 0 ? Math.round(m?.reconciledPercent ?? (reconciledCount / totalCount) * 100) : 0;

  return (
    <div className="space-y-3">
      {/* Header matching BankStatement.fxml */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2 items-center">
          {scopeSelector}
          <ErpButton size="sm" roleVariant="secondary" icon="folder" onClick={() => setHistoryOpen(true)}>Browse Statements</ErpButton>
          {activeBatch && canDelete ? (
            <ErpButton size="sm" roleVariant="delete" icon="delete" onClick={() => { setDeleteBatchModal(activeBatch); setDeleteConfirmText(''); }}>
              Delete Statement
            </ErpButton>
          ) : null}
          {canEntry ? (
            <ErpButton size="sm" roleVariant="create" icon="import" onClick={() => setImportOpen(true)}>
              Import Statement
            </ErpButton>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <ErpButton size="sm" roleVariant="secondary" icon="pdf" disabled={exporting} onClick={() => void exportBrsReport('PDF')}>
            CA BRS Export
          </ErpButton>
          <ErpButton size="sm" roleVariant="secondary" icon="ledger" onClick={() => setGlMapOpen(true)}>GL Mapping (102x)</ErpButton>
          <ExportMenu exporting={exporting} onExportExcel={() => void exportCsv()} onExportPdf={() => void exportPdf()} />
        </div>
      </div>

      {/* Clickable KPI Cards */}
      <KpiCardRow items={[
        { id: 'tot', label: 'Total Transactions', value: String(m?.total ?? 0), icon: 'bank', tone: 'primary', sublabel: 'Click to show all', active: statusFilter === '', onClick: () => { setStatusFilter(''); setPage(1); } },
        { id: 'unm', label: 'Unmatched', value: String(m?.unmatched ?? 0), icon: 'warning', tone: 'danger', sublabel: 'Open', active: statusFilter === 'UNMATCHED', onClick: () => { setStatusFilter('UNMATCHED'); setPage(1); } },
        { id: 'sug', label: 'Suggested', value: String(m?.suggested ?? 0), icon: 'ai', tone: 'orange', sublabel: 'Hints', active: statusFilter === 'SUGGESTED', onClick: () => { setStatusFilter('SUGGESTED'); setPage(1); } },
        { id: 'mat', label: 'Matched', value: String(m?.matched ?? 0), icon: 'approve', tone: 'success', sublabel: 'Linked', active: statusFilter === 'MATCHED', onClick: () => { setStatusFilter('MATCHED'); setPage(1); } },
        { id: 'exp', label: 'Expenses', value: String(m?.expenses ?? 0), icon: 'payment', tone: 'purple', sublabel: 'Posted', active: statusFilter === 'EXPENSE', onClick: () => { setStatusFilter('EXPENSE'); setPage(1); } },
        { id: 'cr', label: 'Total Credits', value: formatInr(m?.totalCredits ?? 0), icon: 'amount', tone: 'success', sublabel: 'In' },
        { id: 'dr', label: 'Total Debits', value: formatInr(m?.totalDebits ?? 0), icon: 'wallet', tone: 'danger', sublabel: 'Out' },
      ]} />

      {/* Balance & Progress Strip */}
      <div className="erp-card p-2.5 space-y-2 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <StatusBadge status={selectedImportId ? 'Single Statement' : selectedAccount ? `Consolidated • ${selectedAccount}` : 'All Statements'} tone="indigo" />
            {activeBatch ? <StatusBadge status={activeBatch.status ?? 'IMPORTED'} tone="primary" /> : null}
            <span>Opening: <strong className="erp-mono">{formatInr(m?.openingBalance ?? 0)}</strong></span>
            <span>Calculated Closing: <strong className="erp-mono">{formatInr(m?.calculatedClosingBalance ?? 0)}</strong></span>
            <span>Bank Closing: <strong className="erp-mono">{formatInr(m?.bankClosingBalance ?? 0)}</strong></span>
          </div>
          {totalCount === 0 ? (
            <StatusBadge status="NO DATA" tone="neutral" />
          ) : (
            <StatusBadge status={m?.balanceVerified ? 'BALANCE VERIFIED' : `VARIANCE: ${formatInr(m?.balanceVariance ?? 0)}`} tone={m?.balanceVerified ? 'success' : 'warning'} />
          )}
        </div>
        <div className="flex items-center gap-3">
          <span className="erp-fg-neutral font-semibold">Batch Progress (incl. Ignored):</span>
          <div className="flex-1"><ErpProgressBar value={progressPct} tone="success" /></div>
          <span className="erp-mono font-bold">{reconciledCount} / {totalCount} ({progressPct}%)</span>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="erp-w-search-md"><ErpInput placeholder="Search narration, ref, amount..." value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} /></div>
        <ErpSelect className="erp-w-filter-md" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
          <option value="">All Status</option>
          {['UNMATCHED', 'SUGGESTED', 'PENDING_APPROVAL', 'MATCHED', 'EXPENSE', 'REVIEW', 'IGNORED'].map((s) => <option key={s} value={s}>{s}</option>)}
        </ErpSelect>
        <ErpSelect className="erp-w-filter-xs" value={dirFilter} onChange={(e) => { setDirFilter(e.target.value); setPage(1); }}>
          <option value="">All Types</option>
          <option value="CREDIT">Credit</option>
          <option value="DEBIT">Debit</option>
        </ErpSelect>
        <ErpSelect className="erp-w-filter-sm" value={channelFilter} onChange={(e) => { setChannelFilter(e.target.value); setPage(1); }}>
          <option value="">All Channels</option>
          {['UPI', 'NEFT', 'IMPS', 'RTGS', 'CHQ', 'ACH', 'POS', 'CHARGES'].map((c) => <option key={c} value={c}>{c}</option>)}
        </ErpSelect>
        <ErpDatePicker value={fromDate} onChange={(v) => { setFromDate(v); setPage(1); }} />
        <ErpDatePicker value={toDate} onChange={(v) => { setToDate(v); setPage(1); }} />
        <ErpButton size="sm" roleVariant="secondary" icon="filter" onClick={resetFilters}>Reset</ErpButton>
        <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => { void txQ.refetch(); void metricsQ.refetch(); }}>Refresh</ErpButton>
      </div>

      <ErpDataTable
        data={rows}
        columns={txCols}
        isLoading={txQ.isLoading}
        onRowClick={(tx) => { setDetailTx(tx); setDetailNote(tx.notes ?? ''); }}
        page={page}
        pageSize={pageSize}
        pageSizeOptions={[25, 50, 100]}
        onPageSizeChange={(n) => { setPageSize(n); setPage(1); }}
        totalRows={txQ.data?.totalRows ?? rows.length}
        onPageChange={setPage}
        hideCsvButton
        onExportCsv={() => void exportCsv()}
      />

      {/* Footer Bulk & Smart Rules Action Bar */}
      <div className="erp-card p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={`${selectedIds.length} Selected`} tone={selectedIds.length > 0 ? 'primary' : 'neutral'} />
          {canExpense ? (
            <ErpButton size="sm" roleVariant="secondary" icon="payment" disabled={!allSelectedOpenDebits} onClick={openBulkExpense}>
              Move to Expense
            </ErpButton>
          ) : null}
          {canEntry ? (
            <ErpButton size="sm" roleVariant="secondary" icon="bank" disabled={!allSelectedOpen} onClick={openBulkBank}>
              Move to Bank Entry
            </ErpButton>
          ) : null}
          {canReconcile ? (
            <>
              <ErpButton size="sm" roleVariant="secondary" icon="warning" disabled={!allSelectedOpen} onClick={() => { setReasonModal({ kind: 'BULK_REVIEW' }); setReasonText(''); }}>
                Reviewed
              </ErpButton>
              <ErpButton size="sm" roleVariant="delete" icon="cancel" disabled={!allSelectedOpen} onClick={() => { setReasonModal({ kind: 'BULK_IGNORE' }); setReasonText(''); }}>
                Ignore
              </ErpButton>
              <ErpButton size="sm" roleVariant="primary" icon="ai" onClick={() => setAutoMatchOpen(true)}>Auto Match Suggestions</ErpButton>
            </>
          ) : null}
          {bankRulesEnabled ? (
            <>
              <ErpButton size="sm" roleVariant="secondary" icon="settings" onClick={() => setRulesOpen(true)}>Smart Rules</ErpButton>
              {selectedImportId && canReconcile ? (
                <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => actionMut.mutate({ url: `/api/bank-statements/imports/${selectedImportId}/rules/apply?user=${encodeURIComponent(actor)}` })}>
                  Run Rules
                </ErpButton>
              ) : null}
            </>
          ) : null}
        </div>
        <span className="erp-fg-neutral">Tip: Bulk Expense requires open debit rows only. Tolerance: ±{formatInr(matchRoundingTolerance)}.</span>
      </div>

      <BankImportWizardModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={(batchId) => {
          invalidateAll();
          if (batchId) setScopeKey(`BATCH:${batchId}`);
        }}
      />

      <SourceEvidenceModal open={sourceOpen} importId={selectedImportId} onClose={() => setSourceOpen(false)} />

      <AutoMatchSuggestionsModal open={autoMatchOpen} baseScope={baseScope} actor={actor} onClose={() => setAutoMatchOpen(false)} onApplied={invalidateAll} />

      <SmartRulesManagerModal open={rulesOpen} selectedImportId={selectedImportId} actor={actor} onClose={() => setRulesOpen(false)} onChanged={invalidateAll} />

      <GlMappingModal open={glMapOpen} onClose={() => setGlMapOpen(false)} />

      <QuickBankEntryModal tx={quickBankCtx?.tx ?? null} kind={quickBankCtx?.kind ?? null} actor={actor} onClose={() => setQuickBankCtx(null)} onSaved={invalidateAll} />

      <LinkedRecordsModal txId={linkageTxId} onClose={() => setLinkageTxId(null)} />

      {/* Statement History Browser w/ Filters, Credits/Debits & Pagination */}
      <ModalFrame open={historyOpen} size="xl" title="Imported Bank Statements History" icon="folder" onClose={() => setHistoryOpen(false)}>
        <div className="space-y-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <div className="erp-w-search-md"><ErpInput placeholder="Search batch ref, bank, file..." value={histSearch} onChange={(e) => { setHistSearch(e.target.value); setHistPage(1); }} /></div>
            <ErpSelect className="erp-w-filter-md" value={histAccount} onChange={(e) => { setHistAccount(e.target.value); setHistPage(1); }}>
              <option value="">All Accounts</option>
              {uniqueAccounts.map(([acct, lbl]) => <option key={acct} value={acct}>{lbl}</option>)}
            </ErpSelect>
            <ErpSelect className="erp-w-filter-sm" value={histStatus} onChange={(e) => { setHistStatus(e.target.value); setHistPage(1); }}>
              <option value="">All Statuses</option>
              <option value="IMPORTED">IMPORTED</option>
              <option value="PARTIALLY RECONCILED">PARTIALLY RECONCILED</option>
              <option value="FULLY RECONCILED">FULLY RECONCILED</option>
            </ErpSelect>
            <ErpDatePicker value={histFrom} onChange={(v) => { setHistFrom(v); setHistPage(1); }} />
            <ErpDatePicker value={histTo} onChange={(v) => { setHistTo(v); setHistPage(1); }} />
            <ErpButton size="sm" roleVariant="secondary" icon="filter" onClick={() => { setHistSearch(''); setHistAccount(''); setHistStatus(''); setHistFrom(''); setHistTo(''); setHistPage(1); }}>Reset</ErpButton>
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
            onRowClick={(b: BankBatchDto) => { setScopeKey(`BATCH:${b.id}`); setHistoryOpen(false); }}
            columns={[
              { accessorKey: 'statementReference', header: 'Batch Ref', cell: ({ row }) => <span className="erp-mono font-bold erp-fg-primary">{row.original.statementReference || `#${row.original.id}`}</span> },
              { accessorKey: 'importedAt', header: 'Imported', cell: ({ row }) => formatBusinessDateTime(row.original.importedAt) },
              { accessorKey: 'bankName', header: 'Bank / Account', cell: ({ row }) => `${row.original.bankName ?? ''} (${row.original.bankAccount ?? ''})` },
              { id: 'period', header: 'Period', cell: ({ row }) => `${formatBusinessDate(row.original.statementFrom)} – ${formatBusinessDate(row.original.statementTo)}` },
              { accessorKey: 'totalCredit', header: 'Credits', cell: ({ row }) => <span className="erp-mono erp-fg-success">{formatInr(row.original.totalCredit ?? 0)}</span>, meta: { align: 'right' } },
              { accessorKey: 'totalDebit', header: 'Debits', cell: ({ row }) => <span className="erp-mono erp-fg-danger">{formatInr(row.original.totalDebit ?? 0)}</span>, meta: { align: 'right' } },
              { accessorKey: 'transactionCount', header: 'Rows', meta: { align: 'right' } },
              { accessorKey: 'reconciledCount', header: 'Reconciled', cell: ({ row }) => `${row.original.reconciledCount ?? 0} (${Math.round(row.original.reconciliationPercent ?? 0)}%)`, meta: { align: 'center' } },
              { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'IMPORTED'} />, meta: { align: 'center' } },
              {
                id: 'act',
                header: 'Actions',
                cell: ({ row }: { row: { original: BankBatchDto } }) => (
                  <ActionMenu items={[
                    { id: 'op', label: 'Open Statement', icon: 'view', tone: 'info', onSelect: () => { setScopeKey(`BATCH:${row.original.id}`); setHistoryOpen(false); } },
                    ...(canDelete ? [{ id: 'del', label: 'Delete Statement', icon: 'delete' as const, tone: 'danger' as const, dividerBefore: true, onSelect: () => { setHistoryOpen(false); setDeleteBatchModal(row.original); setDeleteConfirmText(''); } }] : []),
                  ]} />
                ),
                meta: { align: 'center' },
              },
            ]}
          />
        </div>
      </ModalFrame>

      {/* Transaction Details & Note Modal */}
      <ModalFrame open={Boolean(detailTx)} size="md" title={`Transaction Details — ${detailTx?.statementReference || `#${detailTx?.sourceRowNumber ?? detailTx?.id ?? ''}`}`} icon="view" onClose={() => setDetailTx(null)}>
        {detailTx ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Date</div><div className="font-bold mt-1">{formatBusinessDate(detailTx.transactionDate)}</div></div>
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Ref / Chq</div><div className="erp-mono font-bold mt-1">{detailTx.reference || '—'}</div></div>
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Status</div><div className="mt-1"><StatusBadge status={detailTx.status ?? 'UNMATCHED'} /></div></div>
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Debit</div><div className="erp-mono erp-fg-danger font-bold mt-1">{formatInr(detailTx.debit ?? 0)}</div></div>
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Credit</div><div className="erp-mono erp-fg-success font-bold mt-1">{formatInr(detailTx.credit ?? 0)}</div></div>
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Balance</div><div className="erp-mono font-bold mt-1">{formatInr(detailTx.balance ?? 0)}</div></div>
            </div>
            <div className="erp-card p-2.5"><div className="erp-fg-neutral">Narration</div><div className="mt-1">{detailTx.description || '—'}</div></div>
            <FormField label="Internal ERP Note" htmlFor="bs-note">
              <ErpTextarea id="bs-note" value={detailNote} onChange={(e) => setDetailNote(e.target.value)} maxLength={500} />
            </FormField>
            <div className="flex flex-wrap justify-end gap-2">
              <ErpButton size="sm" roleVariant="secondary" icon="audit" onClick={() => { setAuditTxId(detailTx.id); setDetailTx(null); }}>Audit History</ErpButton>
              <ErpButton size="sm" roleVariant="secondary" icon="link" onClick={() => { setLinkageTxId(detailTx.id); setDetailTx(null); }}>Linked Records</ErpButton>
              {canReconcile ? (
                <ErpButton size="sm" roleVariant="save" icon="save" onClick={() => actionMut.mutate({ url: `/api/bank-statements/transactions/${detailTx.id}/note`, body: { note: detailNote, user: actor, rowVersion: Number(detailTx.rowVersion ?? 0) } })}>Save Note</ErpButton>
              ) : null}
            </div>
          </div>
        ) : null}
      </ModalFrame>

      {/* Manual Match Split-Allocation Workspace (6 KPIs + MULTI_SPLIT + Tolerance Guard) */}
      <ModalFrame open={Boolean(matchTx)} size="xl" title={`Match Transaction — ${matchTx?.reference || matchTx?.id || ''}`} subtitle={matchTx?.description} icon="reconcile" onClose={() => { setMatchTx(null); setPartialConfirmOpen(false); }}>
        <div className="space-y-3 text-xs">
          <KpiCardRow items={[
            { id: 'ba', label: 'Bank Amount', value: formatInr(bankAmt), icon: 'bank', tone: 'primary' },
            { id: 'al', label: 'Allocated', value: formatInr(allocatedAmt), icon: 'approve', tone: 'success' },
            { id: 'td', label: 'Suggested TDS', value: formatInr(totalTdsAmt), icon: 'tax', tone: 'purple' },
            { id: 'rd', label: 'Round-off', value: formatInr(totalRoundingAmt), icon: 'amount', tone: 'indigo' },
            { id: 'rm', label: 'Residual', value: formatInr(residualAmt), icon: 'wallet', tone: Math.abs(residualAmt) <= matchRoundingTolerance ? 'success' : residualAmt < 0 ? 'danger' : 'warning' },
            { id: 'ct', label: 'Candidates', value: String((candidatesQ.data ?? []).length), icon: 'search', tone: 'teal' },
          ]} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <ErpToggleSwitch checked={showAllCandidates} onChange={setShowAllCandidates} label="Show all unpaid documents" tone="info" />
              <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void candidatesQ.refetch()}>Refresh Suggestions</ErpButton>
              <span className="erp-fg-neutral">Rounding Tolerance: ±{formatInr(matchRoundingTolerance)}</span>
            </div>
            <ErpButton size="sm" roleVariant="save" icon="approve" disabled={actionMut.isPending || selectedMatchList.length === 0} onClick={submitAllocationsMatch}>
              Post Selected Allocations
            </ErpButton>
          </div>
          {partialConfirmOpen ? (
            <div className="erp-card p-3 erp-tone-warning flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong>Partial Settlement Detected:</strong> Allocating {formatInr(allocatedAmt)} of {formatInr(bankAmt)} leaves {formatInr(residualAmt)} unallocated. Confirm to proceed?
              </span>
              <div className="flex gap-2">
                <ErpButton size="sm" roleVariant="ghost" onClick={() => setPartialConfirmOpen(false)}>Cancel</ErpButton>
                <ErpButton size="sm" roleVariant="warning" icon="approve" disabled={actionMut.isPending} onClick={executeMatchPost}>Confirm Partial Settlement</ErpButton>
              </div>
            </div>
          ) : null}
          <ErpDataTable
            data={(candidatesQ.data ?? []).map((c, i) => ({ ...c, id: c.type === 'MULTI_SPLIT' ? -(i + 1) : (c.id ?? i) }))}
            isLoading={candidatesQ.isLoading}
            columns={[
              {
                id: 'pick',
                header: 'Pick',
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
              { accessorKey: 'confidence', header: 'Score', meta: { align: 'center' } },
              { accessorKey: 'type', header: 'Type', cell: ({ row }) => <StatusBadge status={row.original.type} tone={row.original.type === 'MULTI_SPLIT' ? 'purple' : 'info'} /> },
              { accessorKey: 'documentNo', header: 'Document' },
              { accessorKey: 'partyName', header: 'Customer / Supplier' },
              { accessorKey: 'documentDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.documentDate) },
              { accessorKey: 'outstanding', header: 'Outstanding', cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(row.original.outstanding ?? 0)}</span>, meta: { align: 'right' } },
              { id: 'tds', header: 'TDS / Round', cell: ({ row }) => row.original.suggestedTdsAmount ? `${formatInr(row.original.suggestedTdsAmount)} (${row.original.suggestedTdsLabel || 'TDS'})` : (row.original.suggestedRounding ? formatInr(row.original.suggestedRounding) : '—') },
              {
                id: 'alloc',
                header: 'Allocate (₹)',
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
              { accessorKey: 'matchReason', header: 'Match Basis' },
            ]}
          />
        </div>
      </ModalFrame>

      {/* Quick Move to Expense w/ Master Lookups & GST ITC Fields */}
      <ModalFrame open={Boolean(quickExpTx)} title="Quick Move to Expense" icon="payment" size="md" onClose={() => setQuickExpTx(null)}>
        <form className="space-y-3 text-xs" onSubmit={(e: FormEvent) => {
          e.preventDefault();
          if (!quickExpTx) return;
          actionMut.mutate({
            url: `/api/bank-statements/transactions/${quickExpTx.id}/expense`,
            body: {
              category: expCategory,
              accountName: expAccount,
              paymentMode: expMode,
              notes: expNotes,
              user: actor,
              gstRate: Number(expGstRate) || 0,
              interState: expInterState,
              vendorGstin: expVendorGstin.trim() || undefined,
            },
          });
        }}>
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
            <FormField label="GST Rate (%)" htmlFor="qe-gst">
              <ErpSelect id="qe-gst" value={expGstRate} onChange={(e) => setExpGstRate(e.target.value)}>
                {['0', '5', '12', '18', '28'].map((g) => <option key={g} value={g}>{g}%</option>)}
              </ErpSelect>
            </FormField>
            <FormField label="Vendor GSTIN (for ITC)" htmlFor="qe-vg"><ErpInput id="qe-vg" value={expVendorGstin} onChange={(e) => setExpVendorGstin(e.target.value.toUpperCase())} /></FormField>
            <div className="flex items-end pb-1">
              <ErpToggleSwitch checked={expInterState} onChange={setExpInterState} label="Inter-State (IGST)" tone="indigo" />
            </div>
          </div>
          <FormField label="Notes" htmlFor="qe-n"><ErpTextarea id="qe-n" value={expNotes} onChange={(e) => setExpNotes(e.target.value)} /></FormField>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setQuickExpTx(null)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="save" disabled={actionMut.isPending}>Post Expense</ErpButton></div>
        </form>
      </ModalFrame>

      {/* Bulk Move to Expense Modal */}
      <ModalFrame open={bulkExpOpen} title={`Bulk Move to Expense (${selectedIds.length} rows)`} icon="payment" size="sm" onClose={() => setBulkExpOpen(false)}>
        <form className="space-y-3 text-xs" onSubmit={(e) => {
          e.preventDefault();
          actionMut.mutate({ url: '/api/bank-statements/transactions/bulk/expense', body: { transactionIds: selectedIds, category: bulkCat, accountName: bulkAcct, paymentMode: bulkMode, notes: bulkNotes, user: actor } });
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
          <FormField label="Notes" htmlFor="be-nt"><ErpTextarea id="be-nt" value={bulkNotes} onChange={(e) => setBulkNotes(e.target.value)} /></FormField>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setBulkExpOpen(false)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="save" disabled={actionMut.isPending}>Post Bulk Expense</ErpButton></div>
        </form>
      </ModalFrame>

      {/* Bulk Move to Bank Entry Modal (Notes optional per Desktop) */}
      <ModalFrame open={bulkBankOpen} title={`Bulk Move to Bank Entry (${selectedIds.length} rows)`} icon="bank" size="sm" onClose={() => setBulkBankOpen(false)}>
        <form className="space-y-3 text-xs" onSubmit={(e) => {
          e.preventDefault();
          actionMut.mutate({ url: '/api/bank-statements/transactions/bulk/bank-entry', body: { transactionIds: selectedIds, accountName: bulkAcct, paymentMode: bulkMode, notes: bulkNotes, user: actor } });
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
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setBulkBankOpen(false)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="save" disabled={actionMut.isPending}>Post Bulk Entry</ErpButton></div>
        </form>
      </ModalFrame>

      {/* Styled Reason Modal */}
      <ModalFrame open={Boolean(reasonModal)} title={reasonModal?.kind.includes('IGNORE') ? 'Mark as Ignored' : 'Mark for Review'} icon={reasonModal?.kind.includes('IGNORE') ? 'cancel' : 'warning'} size="sm" onClose={() => setReasonModal(null)}>
        <form className="space-y-3 text-xs" onSubmit={(e) => { e.preventDefault(); void submitReasonAction(); }}>
          <FormField label="Reason / Note" required htmlFor="rsn-txt"><ErpTextarea id="rsn-txt" value={reasonText} onChange={(e) => setReasonText(e.target.value)} /></FormField>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setReasonModal(null)}>Cancel</ErpButton><ErpButton type="submit" roleVariant={reasonModal?.kind.includes('IGNORE') ? 'delete' : 'warning'} disabled={!reasonText.trim()}>Confirm</ErpButton></div>
        </form>
      </ModalFrame>

      {/* Styled Reverse Confirmation Modal */}
      <ModalFrame open={Boolean(reverseConfirmTx)} title="Unmatch / Reverse Reconciliation" icon="return" size="sm" onClose={() => setReverseConfirmTx(null)}>
        <div className="space-y-3 text-xs">
          <p className="m-0">Reverse reconciliation for transaction <strong>{reverseConfirmTx?.statementReference || `#${reverseConfirmTx?.sourceRowNumber ?? reverseConfirmTx?.id}`}</strong>?</p>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setReverseConfirmTx(null)}>Cancel</ErpButton>
            <ErpButton roleVariant="delete" disabled={actionMut.isPending} onClick={() => { if (reverseConfirmTx) actionMut.mutate({ url: `/api/bank-statements/transactions/${reverseConfirmTx.id}/reverse?user=${encodeURIComponent(actor)}` }); }}>Confirm Reverse</ErpButton>
          </div>
        </div>
      </ModalFrame>

      {/* Typed DELETE Statement Confirmation Modal w/ live metrics pre-check */}
      <ModalFrame open={Boolean(deleteBatchModal)} title={`Delete Statement — ${deleteBatchModal?.statementReference || deleteBatchModal?.sourceFileName || ''}`} icon="warning" size="sm" onClose={() => setDeleteBatchModal(null)}>
        <div className="space-y-3 text-xs">
          {deleteMetricsQ.data ? (
            <div className="erp-card p-2.5 erp-tone-warning">
              <strong>Pre-Delete Impact:</strong> {deleteMetricsQ.data.total ?? 0} total row(s) •{' '}
              {(deleteMetricsQ.data.matched ?? 0) + (deleteMetricsQ.data.expenses ?? 0)} reconciled/expense line(s) will be affected.
            </div>
          ) : null}
          <p className="m-0">Type <strong>DELETE</strong> to permanently remove this imported bank statement and reverse unposted lines.</p>
          <ErpInput value={deleteConfirmText} onChange={(e) => setDeleteConfirmText(e.target.value)} placeholder="DELETE" />
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setDeleteBatchModal(null)}>Cancel</ErpButton>
            <ErpButton roleVariant="delete" disabled={deleteConfirmText.trim().toUpperCase() !== 'DELETE' || deleteBatchMut.isPending} onClick={() => { if (deleteBatchModal) deleteBatchMut.mutate(deleteBatchModal); }}>Confirm Delete</ErpButton>
          </div>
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
