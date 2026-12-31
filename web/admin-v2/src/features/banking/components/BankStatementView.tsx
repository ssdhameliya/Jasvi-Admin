import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu, type ActionMenuItem } from '../../../components/erp/ActionMenu';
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
import { KpiCardRow } from '../../../components/erp/KpiCardRow';
import { useToast } from '../../../components/erp/ToastProvider';
import { AuditTimelineDrawer, ModalFrame } from '../../../components/erp/dialogs/ErpModals';
import { apiRequest } from '../../../core/api/httpClient';
import type {
  BankAuditDto,
  BankBatchDto,
  BankBatchPageDto,
  BankCandidateDto,
  BankGlMappingDto,
  BankMetricsDto,
  BankRuleDto,
  BankTransactionDto,
  BankTransactionPageDto,
  BrsSummaryDto,
} from '../../../core/api/bankingTypes';
import { useAuth } from '../../../core/auth/permissions';
import { formatBusinessDate, formatBusinessDateTime, formatInr } from '../../../core/clock/businessClock';
import { triggerCsvDownload } from '../../../core/export/exportCsv';
import { openPrintableRegisterPdf } from '../../../core/export/exportRegister';
import { useDeepLink } from '../../../core/navigation/deepLinkRouter';
import { useSettings } from '../../../core/settings/settingsStore';

export function BankStatementView({ mode }: { mode: 'STATEMENT' | 'BRS' }) {
  const [selectedImportId, setSelectedImportId] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState('');
  const [dirFilter, setDirFilter] = useState('');
  const [channelFilter, setChannelFilter] = useState('');
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  const [historyOpen, setHistoryOpen] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [rulesOpen, setRulesOpen] = useState(false);
  const [glMapOpen, setGlMapOpen] = useState(false);
  const [editGlMap, setEditGlMap] = useState<BankGlMappingDto | null>(null);
  const [matchTx, setMatchTx] = useState<BankTransactionDto | null>(null);
  const [selectedMatchMap, setSelectedMatchMap] = useState<Record<string, { type: string; id: number; amount: string }>>({});
  const [detailTx, setDetailTx] = useState<BankTransactionDto | null>(null);
  const [detailNote, setDetailNote] = useState('');
  const [sourceOpen, setSourceOpen] = useState(false);
  const [autoMatchOpen, setAutoMatchOpen] = useState(false);
  const [quickExpTx, setQuickExpTx] = useState<BankTransactionDto | null>(null);
  const [expCategory, setExpCategory] = useState('Bank Charges');
  const [expMode, setExpMode] = useState('NEFT');
  const [expAccount, setExpAccount] = useState('');
  const [expNotes, setExpNotes] = useState('');
  const [auditTxId, setAuditTxId] = useState<number | null>(null);
  const [editingRule, setEditingRule] = useState<BankRuleDto | null>(null);
  const [newRule, setNewRule] = useState<BankRuleDto>({
    ruleName: '',
    matchField: 'NARRATION',
    matchOperator: 'CONTAINS',
    matchPattern: '',
    direction: 'BOTH',
    actionType: 'EXPENSE',
    executionMode: 'SUGGEST',
    priority: 100,
    active: true,
  });

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { state: settings } = useSettings();
  const { session } = useAuth();
  const { openDeepLink } = useDeepLink();
  const actor = session?.username ?? 'Admin';

  const batchesQ = useQuery({
    queryKey: ['bank', 'batches'],
    queryFn: async ({ signal }) => {
      const res = await apiRequest<BankBatchPageDto>('/api/bank-statements/imports/page?page=0&size=200', { signal });
      return res.data?.rows ?? [];
    },
  });

  const baseScope = selectedImportId ? `/api/bank-statements/imports/${selectedImportId}` : '/api/bank-statements/accounts';

  const metricsQ = useQuery({
    queryKey: ['bank', 'metrics', selectedImportId, fromDate, toDate],
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams();
      if (fromDate) p.set('fromDate', fromDate);
      if (toDate) p.set('toDate', toDate);
      const qs = p.toString();
      return (await apiRequest<BankMetricsDto>(`${baseScope}/metrics${qs ? `?${qs}` : ''}`, { signal })).data;
    },
  });

  const txQ = useQuery({
    queryKey: ['bank', 'tx', selectedImportId, page, pageSize, statusFilter, dirFilter, channelFilter, fromDate, toDate, search],
    enabled: mode === 'STATEMENT',
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams({ page: String(page - 1), size: String(pageSize) });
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
    queryKey: ['bank', 'brs', selectedImportId, fromDate, toDate],
    enabled: mode === 'BRS',
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams();
      if (fromDate) p.set('fromDate', fromDate);
      if (toDate) p.set('toDate', toDate);
      const qs = p.toString();
      return (await apiRequest<BrsSummaryDto>(`${baseScope}/brs${qs ? `?${qs}` : ''}`, { signal })).data;
    },
  });

  const sourceQ = useQuery({
    queryKey: ['bank', 'source', selectedImportId],
    enabled: sourceOpen && Boolean(selectedImportId),
    queryFn: async ({ signal }) =>
      (await apiRequest<Record<string, unknown>>(`/api/bank-statements/imports/${selectedImportId}/source`, { signal })).data ?? null,
  });

  const autoMatchQ = useQuery({
    queryKey: ['bank', 'auto-match', selectedImportId],
    enabled: autoMatchOpen,
    queryFn: async ({ signal }) =>
      (await apiRequest<Record<string, unknown>>(`${baseScope}/auto-match/preview`, { signal })).data ?? null,
  });

  const rulesQ = useQuery({
    queryKey: ['bank', 'rules'],
    enabled: rulesOpen,
    queryFn: async ({ signal }) => {
      const res = await apiRequest<BankRuleDto[]>('/api/bank-statements/rules', { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const glMapsQ = useQuery({
    queryKey: ['bank', 'gl-mappings'],
    enabled: glMapOpen,
    queryFn: async ({ signal }) => {
      const res = await apiRequest<BankGlMappingDto[]>('/api/bank-statements/gl-mappings', { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const candidatesQ = useQuery({
    queryKey: ['bank', 'candidates', matchTx?.id],
    enabled: Boolean(matchTx),
    queryFn: async ({ signal }) => {
      const res = await apiRequest<BankCandidateDto[]>(`/api/bank-statements/transactions/${matchTx?.id ?? 0}/candidates?includeAll=true`, { signal });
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

  const actionMut = useMutation({
    mutationFn: async ({ url, method = 'POST', body }: { url: string; method?: 'POST' | 'PUT' | 'DELETE'; body?: unknown }) =>
      apiRequest(url, { method, body }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Reconciliation Updated' });
      setMatchTx(null);
      setSelectedMatchMap({});
      setQuickExpTx(null);
      setDetailTx(null);
      setSelectedIds([]);
      void qc.invalidateQueries({ queryKey: ['bank'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Action Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const saveRuleMut = useMutation({
    mutationFn: async (r: BankRuleDto) =>
      apiRequest(r.id ? `/api/bank-statements/rules/${r.id}` : '/api/bank-statements/rules', {
        method: r.id ? 'PUT' : 'POST',
        body: r,
      }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: editingRule ? 'Smart Rule Updated' : 'Smart Rule Saved' });
      setEditingRule(null);
      setNewRule({ ...newRule, ruleName: '', matchPattern: '' });
      void qc.invalidateQueries({ queryKey: ['bank', 'rules'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Rule Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const deleteRuleMut = useMutation({
    mutationFn: async (id: number) => apiRequest(`/api/bank-statements/rules/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      pushToast({ tone: 'info', title: 'Rule Deleted' });
      void qc.invalidateQueries({ queryKey: ['bank', 'rules'] });
    },
  });

  const saveGlMapMut = useMutation({
    mutationFn: async (g: BankGlMappingDto) =>
      apiRequest('/api/bank-statements/gl-mappings', { method: 'PUT', body: g }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'GL Mapping Saved' });
      setEditGlMap(null);
      void qc.invalidateQueries({ queryKey: ['bank', 'gl-mappings'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'GL Mapping Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const rows = useMemo(() => txQ.data?.rows ?? [], [txQ.data]);
  const m = metricsQ.data;
  const activeBatch = useMemo(
    () => (batchesQ.data ?? []).find((b) => String(b.id) === selectedImportId) ?? null,
    [batchesQ.data, selectedImportId]
  );

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };
  const allVisibleSelected = rows.length > 0 && rows.every((r) => selectedIds.includes(r.id));
  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(rows.map((r) => r.id));
    }
  };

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

  const promptReview = (tx: BankTransactionDto) => {
    const note = window.prompt('Enter reason for marking this transaction for Review:', 'Needs verification');
    if (!note || !note.trim()) return;
    actionMut.mutate({
      url: `/api/bank-statements/transactions/${tx.id}/review`,
      body: { note: note.trim(), user: actor, rowVersion: Number(tx.rowVersion ?? 0) },
    });
  };

  const promptIgnore = (tx: BankTransactionDto) => {
    const note = window.prompt('Enter reason for ignoring this transaction:', 'Duplicate / non-business');
    if (!note || !note.trim()) return;
    actionMut.mutate({
      url: `/api/bank-statements/transactions/${tx.id}/ignore`,
      body: { note: note.trim(), user: actor },
    });
  };

  const confirmReverse = (tx: BankTransactionDto) => {
    if (!window.confirm(`Unmatch / reverse reconciliation for transaction #${tx.sourceRowNumber ?? tx.id}?`)) return;
    actionMut.mutate({
      url: `/api/bank-statements/transactions/${tx.id}/reverse?user=${encodeURIComponent(actor)}`,
    });
  };

  const deleteSelectedStatement = () => {
    if (!selectedImportId || !activeBatch) return;
    const typed = window.prompt(`Type DELETE to permanently remove statement "${activeBatch.statementReference || activeBatch.sourceFileName}":`);
    if (typed !== 'DELETE') return;
    actionMut.mutate({
      url: `/api/bank-statements/imports/${selectedImportId}?user=${encodeURIComponent(actor)}`,
      method: 'DELETE',
    });
    setSelectedImportId('');
  };

  const submitAllocationsMatch = () => {
    if (!matchTx) return;
    const allocations = Object.values(selectedMatchMap)
      .map((a) => ({ targetType: a.type, targetId: a.id, amount: Number(a.amount) }))
      .filter((a) => Number.isFinite(a.amount) && a.amount > 0);
    if (allocations.length === 0) {
      pushToast({ tone: 'warning', title: 'Select at least one document with amount > 0.' });
      return;
    }
    actionMut.mutate({
      url: `/api/bank-statements/transactions/${matchTx.id}/match`,
      body: { user: actor, allocations },
    });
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
    { accessorKey: 'sourceRowNumber', header: 'Line Ref', cell: ({ row }) => <span className="erp-mono erp-fg-indigo font-bold">#{row.original.sourceRowNumber ?? row.original.id}</span> },
    { accessorKey: 'transactionDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.transactionDate) },
    {
      accessorKey: 'reference',
      header: 'Ref / Chq No.',
      cell: ({ row }) => (
        <span className="erp-mono">{row.original.reference || '—'}</span>
      ),
    },
    {
      accessorKey: 'description',
      header: 'Description / Narration',
      cell: ({ row }) => {
        const ch = row.original.channel;
        return (
          <div className="flex flex-wrap items-center gap-1.5">
            {ch ? (
              <ErpButton
                size="sm"
                roleVariant="ghost"
                onClick={() => { setChannelFilter(ch); setPage(1); }}
              >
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
        const ref = row.original.linkedDocumentNo || row.original.financeVoucherNo || row.original.matchLink;
        if ((row.original.status ?? '').toUpperCase() === 'PENDING_APPROVAL') {
          return (
            <ErpButton size="sm" roleVariant="ghost" onClick={() => openDeepLink({ moduleKey: 'MAKER_CHECKER', reference: '', source: 'Bank Statement' })}>
              <StatusBadge status="APPROVAL INBOX" tone="warning" />
            </ErpButton>
          );
        }
        return ref ? (
          <ErpButton size="sm" roleVariant="ghost" onClick={() => openDeepLink({ reference: ref, source: 'Bank Statement' })}>
            <span className="erp-mono erp-fg-primary font-semibold">{ref}</span>
          </ErpButton>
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
        const items: ActionMenuItem[] = [
          { id: 'view', label: 'View Transaction Details', icon: 'view', onSelect: () => { setDetailTx(tx); setDetailNote(tx.notes ?? ''); } },
          ...(selectedImportId ? [{ id: 'src', label: 'View Imported Statement', icon: 'folder' as const, onSelect: () => setSourceOpen(true) }] : []),
          { id: 'aud', label: 'View Audit History', icon: 'audit', onSelect: () => setAuditTxId(tx.id) },
          ...(isOpen
            ? [
                { id: 'mat', label: st === 'SUGGESTED' ? 'Review Suggested Match' : 'Match Transaction', icon: 'reconcile' as const, dividerBefore: true, onSelect: () => { setSelectedMatchMap({}); setMatchTx(tx); } },
                ...(isDebit ? [{ id: 'exp', label: 'Quick Move to Expense', icon: 'payment' as const, onSelect: () => { setQuickExpTx(tx); setExpNotes(tx.description ?? ''); } }] : []),
                { id: 'exp-full', label: 'Open Full Expense Screen', icon: 'payment' as const, onSelect: () => openDeepLink({ moduleKey: 'BANK', reference: 'EXPENSE', source: 'Bank Statement' }) },
                { id: 'bnk-entry', label: 'Quick Bank Entry', icon: 'bank' as const, onSelect: () => openDeepLink({ moduleKey: 'BANK', reference: '', source: 'Bank Statement' }) },
                { id: 'rev', label: 'Mark for Review', icon: 'warning' as const, dividerBefore: true, onSelect: () => promptReview(tx) },
                { id: 'ign', label: 'Mark as Ignored', icon: 'cancel' as const, onSelect: () => promptIgnore(tx) },
              ]
            : isPendingApproval
              ? [
                  { id: 'mc', label: 'Open Approval Inbox...', icon: 'makerChecker' as const, dividerBefore: true, onSelect: () => openDeepLink({ moduleKey: 'MAKER_CHECKER', reference: '', source: 'Bank Statement' }) },
                ]
              : isIgnored
                ? [
                    { id: 'ret', label: 'Return to Unmatched', icon: 'return' as const, dividerBefore: true, onSelect: () => confirmReverse(tx) },
                  ]
                : [
                    ...(tx.linkedDocumentNo ? [{ id: 'lnk', label: 'View Match / Linked Record', icon: 'link' as const, dividerBefore: true, onSelect: () => openDeepLink({ reference: tx.linkedDocumentNo, source: 'Bank Statement' }) }] : []),
                    ...(st === 'EXPENSE' ? [{ id: 'vexp', label: 'View Expense', icon: 'payment' as const, onSelect: () => openDeepLink({ moduleKey: 'BANK', reference: 'EXPENSE', source: 'Bank Statement' }) }] : []),
                    { id: 'unm', label: 'Unmatch / Reverse', icon: 'return' as const, dividerBefore: true, onSelect: () => confirmReverse(tx) },
                  ]),
          { id: 'inbox', label: 'Maker / Checker Inbox', icon: 'makerChecker', dividerBefore: true, onSelect: () => openDeepLink({ moduleKey: 'MAKER_CHECKER', reference: '', source: 'Bank Statement' }) },
        ];
        return <ActionMenu items={items} />;
      },
      meta: { align: 'center' },
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [allVisibleSelected, selectedIds, selectedImportId]);

  const exportCsv = () => {
    if (mode === 'BRS') {
      const b = brsQ.data;
      const brsRows = [
        ...(b?.unclearedCredits ?? []).map((r) => ['CREDIT', r.transactionDate, r.reference, r.description, 0, r.credit]),
        ...(b?.unclearedDebits ?? []).map((r) => ['DEBIT', r.transactionDate, r.reference, r.description, r.debit, 0]),
      ];
      triggerCsvDownload('bank-brs-report.csv', ['Type', 'Date', 'Reference', 'Narration', 'Debit', 'Credit'], brsRows);
      return;
    }
    triggerCsvDownload('bank-statements.csv', ['Line Ref', 'Date', 'Reference', 'Narration', 'Debit', 'Credit', 'Balance', 'Status', 'Link'], rows.map((r) => [r.sourceRowNumber ?? r.id, r.transactionDate, r.reference, r.description, r.debit, r.credit, r.balance, r.status, r.linkedDocumentNo ?? '']));
  };

  const exportPdf = () => {
    if (mode === 'BRS') {
      const b = brsQ.data;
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
      return;
    }
    openPrintableRegisterPdf({
      title: 'Bank Statement Transactions',
      companyName: settings.companyName,
      subtitle: `${rows.length} row(s)`,
      headers: ['Date', 'Ref', 'Narration', 'Debit', 'Credit', 'Balance', 'Status'],
      rows: rows.map((r) => [formatBusinessDate(r.transactionDate), r.reference ?? '', r.description ?? '', formatInr(r.debit ?? 0), formatInr(r.credit ?? 0), formatInr(r.balance ?? 0), r.status ?? '']),
      moduleName: 'BANK_STATEMENT',
    });
  };

  if (mode === 'BRS') {
    const b = brsQ.data;
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2 items-center">
            <ErpSelect value={selectedImportId} onChange={(e) => setSelectedImportId(e.target.value)}>
              <option value="">All Statements (Consolidated)</option>
              {(batchesQ.data ?? []).map((bt) => <option key={bt.id} value={String(bt.id)}>{bt.statementReference || bt.sourceFileName} — {bt.bankName}</option>)}
            </ErpSelect>
            <ErpDatePicker value={fromDate} onChange={setFromDate} />
            <ErpDatePicker value={toDate} onChange={setToDate} />
            <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void brsQ.refetch()}>Refresh</ErpButton>
          </div>
          <ExportMenu onExportExcel={exportCsv} onExportPdf={exportPdf} />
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
  const reconciledCount = (m?.matched ?? 0) + (m?.expenses ?? 0);
  const progressPct = totalCount > 0 ? Math.round((reconciledCount / totalCount) * 100) : 0;

  return (
    <div className="space-y-3">
      {/* Header matching BankStatement.fxml */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2 items-center">
          <ErpSelect className="erp-w-batch" value={selectedImportId} onChange={(e) => { setSelectedImportId(e.target.value); setPage(1); setSelectedIds([]); }}>
            <option value="">All Statements (Consolidated)</option>
            {(batchesQ.data ?? []).map((bt) => (
              <option key={bt.id} value={String(bt.id)}>
                [{bt.statementReference || `#${bt.id}`}] {bt.bankName ?? 'Bank'} • {bt.bankAccount ?? ''} • {bt.status ?? 'IMPORTED'}
              </option>
            ))}
          </ErpSelect>
          <ErpButton size="sm" roleVariant="secondary" icon="folder" onClick={() => setHistoryOpen(true)}>Browse Statements</ErpButton>
          {selectedImportId ? (
            <ErpButton size="sm" roleVariant="delete" icon="delete" onClick={deleteSelectedStatement}>Delete Statement</ErpButton>
          ) : null}
          <ErpButton size="sm" roleVariant="create" icon="import" onClick={() => openDeepLink({ moduleKey: 'IMPORT', reference: 'bank_statement', source: 'Bank Statement' })}>Import Statement</ErpButton>
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <ErpButton size="sm" roleVariant="secondary" icon="ledger" onClick={() => setGlMapOpen(true)}>GL Mapping (102x)</ErpButton>
          <ExportMenu onExportExcel={exportCsv} onExportPdf={exportPdf} />
        </div>
      </div>

      {/* KPIs matching Desktop labels */}
      <KpiCardRow items={[
        { id: 'tot', label: 'Total Transactions', value: String(m?.total ?? 0), icon: 'bank', tone: 'primary', sublabel: 'Click Status filter below' },
        { id: 'unm', label: 'Unmatched', value: String(m?.unmatched ?? 0), icon: 'warning', tone: 'danger', sublabel: 'Open' },
        { id: 'sug', label: 'Suggested', value: String(m?.suggested ?? 0), icon: 'ai', tone: 'orange', sublabel: 'Hints' },
        { id: 'mat', label: 'Matched', value: String(m?.matched ?? 0), icon: 'approve', tone: 'success', sublabel: 'Linked' },
        { id: 'exp', label: 'Expenses', value: String(m?.expenses ?? 0), icon: 'payment', tone: 'purple', sublabel: 'Posted' },
        { id: 'cr', label: 'Total Credits', value: formatInr(m?.totalCredits ?? 0), icon: 'amount', tone: 'success', sublabel: 'In' },
        { id: 'dr', label: 'Total Debits', value: formatInr(m?.totalDebits ?? 0), icon: 'wallet', tone: 'danger', sublabel: 'Out' },
      ]} />

      <div className="erp-card p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <StatusBadge status={selectedImportId ? 'Single Statement' : 'Consolidated'} tone="indigo" />
          {activeBatch ? <StatusBadge status={activeBatch.status ?? 'IMPORTED'} tone="primary" /> : null}
          <span>Opening: <strong className="erp-mono">{formatInr(m?.openingBalance ?? 0)}</strong></span>
          <span>Calculated Closing: <strong className="erp-mono">{formatInr(m?.calculatedClosingBalance ?? 0)}</strong></span>
          <span>Bank Closing: <strong className="erp-mono">{formatInr(m?.bankClosingBalance ?? 0)}</strong></span>
          <span>Progress: <strong className="erp-mono">{reconciledCount} / {totalCount} ({progressPct}%)</strong></span>
        </div>
        <StatusBadge status={m?.balanceVerified ? 'BALANCE VERIFIED' : `VARIANCE: ${formatInr(m?.balanceVariance ?? 0)}`} tone={m?.balanceVerified ? 'success' : 'warning'} />
      </div>

      {/* Filters — Desktop BankStatement.fxml compact single-row sizing */}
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
        onExportCsv={exportCsv}
      />

      {/* Footer Bulk & Smart Rules Action Bar (matching BankStatement.fxml:120-136) */}
      <div className="erp-card p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={`${selectedIds.length} Selected`} tone={selectedIds.length > 0 ? 'primary' : 'neutral'} />
          <ErpButton
            size="sm"
            roleVariant="secondary"
            icon="payment"
            disabled={selectedIds.length === 0}
            onClick={() => {
              const cat = window.prompt('Expense category for selected rows:', 'Bank Charges');
              if (!cat) return;
              actionMut.mutate({ url: '/api/bank-statements/transactions/bulk/expense', body: { transactionIds: selectedIds, category: cat, user: actor } });
            }}
          >
            Move to Expense
          </ErpButton>
          <ErpButton
            size="sm"
            roleVariant="secondary"
            icon="bank"
            disabled={selectedIds.length === 0}
            onClick={() => {
              const notes = window.prompt('Notes for bulk Bank Entry:', 'Bulk bank entry');
              if (!notes) return;
              actionMut.mutate({ url: '/api/bank-statements/transactions/bulk/bank-entry', body: { transactionIds: selectedIds, notes, user: actor } });
            }}
          >
            Move to Bank Entry
          </ErpButton>
          <ErpButton size="sm" roleVariant="primary" icon="ai" onClick={() => setAutoMatchOpen(true)}>Auto Match Suggestions</ErpButton>
          <ErpButton size="sm" roleVariant="secondary" icon="settings" onClick={() => setRulesOpen(true)}>Smart Rules</ErpButton>
          {selectedImportId ? (
            <ErpButton
              size="sm"
              roleVariant="secondary"
              icon="refresh"
              onClick={() => actionMut.mutate({ url: `/api/bank-statements/imports/${selectedImportId}/rules/apply?user=${encodeURIComponent(actor)}` })}
            >
              Run Rules
            </ErpButton>
          ) : null}
        </div>
        <span className="erp-fg-neutral">Tip: Click any row for Details &amp; Internal Note.</span>
      </div>

      {/* Transaction Details & Internal Note Modal */}
      <ModalFrame open={Boolean(detailTx)} size="md" title={`Transaction Details — #${detailTx?.sourceRowNumber ?? detailTx?.id ?? ''}`} icon="view" onClose={() => setDetailTx(null)}>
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
            <div className="flex justify-end gap-2">
              <ErpButton size="sm" roleVariant="secondary" icon="audit" onClick={() => { setAuditTxId(detailTx.id); setDetailTx(null); }}>Audit History</ErpButton>
              <ErpButton size="sm" roleVariant="save" icon="save" onClick={() => actionMut.mutate({ url: `/api/bank-statements/transactions/${detailTx.id}/note`, body: { note: detailNote, user: actor, rowVersion: Number(detailTx.rowVersion ?? 0) } })}>Save Note</ErpButton>
            </div>
          </div>
        ) : null}
      </ModalFrame>

      {/* Imported Statement Source Evidence Modal */}
      <ModalFrame open={sourceOpen} size="lg" title="Imported Statement Source Evidence" icon="folder" onClose={() => setSourceOpen(false)}>
        <pre className="text-xs erp-mono whitespace-pre-wrap max-h-96 overflow-auto erp-card p-3 m-0">
          {sourceQ.isLoading ? 'Loading source evidence...' : JSON.stringify(sourceQ.data ?? {}, null, 2)}
        </pre>
      </ModalFrame>

      {/* Auto Match Suggestions Modal */}
      <ModalFrame open={autoMatchOpen} size="lg" title="Auto Match & Smart Suggestions Preview" icon="ai" onClose={() => setAutoMatchOpen(false)}>
        <pre className="text-xs erp-mono whitespace-pre-wrap max-h-96 overflow-auto erp-card p-3 m-0">
          {autoMatchQ.isLoading ? 'Scanning matches...' : JSON.stringify(autoMatchQ.data ?? {}, null, 2)}
        </pre>
      </ModalFrame>

      {/* History Modal with Search & Single-Click Open */}
      <ModalFrame open={historyOpen} size="xl" title="Imported Bank Statements History" icon="folder" onClose={() => setHistoryOpen(false)}>
        <div className="space-y-3">
          <ErpInput placeholder="Search batch ref, bank name, account, file..." value={historySearch} onChange={(e) => setHistorySearch(e.target.value)} />
          <ErpDataTable
            data={(batchesQ.data ?? []).filter((b) => !historySearch.trim() || `${b.statementReference} ${b.bankName} ${b.bankAccount} ${b.sourceFileName}`.toLowerCase().includes(historySearch.trim().toLowerCase()))}
            onRowClick={(b: BankBatchDto) => { setSelectedImportId(String(b.id)); setHistoryOpen(false); }}
            columns={[
              { accessorKey: 'statementReference', header: 'Batch Ref' },
              { accessorKey: 'importedAt', header: 'Imported', cell: ({ row }) => formatBusinessDateTime(row.original.importedAt) },
              { accessorKey: 'bankName', header: 'Bank / Account', cell: ({ row }) => `${row.original.bankName ?? ''} (${row.original.bankAccount ?? ''})` },
              { accessorKey: 'sourceFileName', header: 'Source File' },
              { accessorKey: 'transactionCount', header: 'Rows', meta: { align: 'right' } },
              { accessorKey: 'totalCredit', header: 'Credits', cell: ({ row }) => formatInr(row.original.totalCredit ?? 0), meta: { align: 'right' } },
              { accessorKey: 'totalDebit', header: 'Debits', cell: ({ row }) => formatInr(row.original.totalDebit ?? 0), meta: { align: 'right' } },
              { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'IMPORTED'} />, meta: { align: 'center' } },
              {
                id: 'open',
                header: 'Action',
                cell: ({ row }: { row: { original: BankBatchDto } }) => (
                  <ErpButton size="sm" roleVariant="primary" onClick={() => { setSelectedImportId(String(row.original.id)); setHistoryOpen(false); }}>Open</ErpButton>
                ),
                meta: { align: 'center' },
              },
            ]}
          />
        </div>
      </ModalFrame>

      {/* Manual Match Split-Allocation Modal (Fixed Payload Contract!) */}
      <ModalFrame open={Boolean(matchTx)} size="xl" title={`Match Transaction — ${matchTx?.reference || matchTx?.id || ''}`} subtitle={matchTx?.description} icon="reconcile" onClose={() => setMatchTx(null)}>
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span>Bank Amount: <strong className="erp-mono">{formatInr(Number(matchTx?.credit || matchTx?.debit || 0))}</strong></span>
            <span>Allocated: <strong className="erp-mono erp-fg-success">{formatInr(Object.values(selectedMatchMap).reduce((s, a) => s + (Number(a.amount) || 0), 0))}</strong></span>
            <ErpButton size="sm" roleVariant="save" icon="approve" disabled={actionMut.isPending} onClick={submitAllocationsMatch}>
              Post Selected Allocations
            </ErpButton>
          </div>
          <ErpDataTable
            data={(candidatesQ.data ?? []).map((c, i) => ({ ...c, id: c.id ?? i }))}
            isLoading={candidatesQ.isLoading}
            columns={[
              {
                id: 'pick',
                header: 'Pick',
                cell: ({ row }) => {
                  const key = `${row.original.type}:${row.original.id}`;
                  const checked = Boolean(selectedMatchMap[key]);
                  return (
                    <ErpButton
                      size="sm"
                      roleVariant={checked ? 'primary' : 'ghost'}
                      aria-label={`Select candidate ${row.original.documentNo ?? key}`}
                      onClick={() => {
                        setSelectedMatchMap((prev) => {
                          if (Object.prototype.hasOwnProperty.call(prev, key)) {
                            return Object.fromEntries(Object.entries(prev).filter(([k]) => k !== key));
                          }
                          return {
                            ...prev,
                            [key]: {
                              type: row.original.type ?? 'SALE',
                              id: Number(row.original.id),
                              amount: String(row.original.outstanding ?? Number(matchTx?.credit || matchTx?.debit || 0)),
                            },
                          };
                        });
                      }}
                    >
                      {checked ? '✓' : '○'}
                    </ErpButton>
                  );
                },
                meta: { align: 'center' },
              },
              { accessorKey: 'confidence', header: 'Score', meta: { align: 'center' } },
              { accessorKey: 'type', header: 'Type' },
              { accessorKey: 'documentNo', header: 'Document' },
              { accessorKey: 'partyName', header: 'Customer / Supplier' },
              { accessorKey: 'documentDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.documentDate) },
              { accessorKey: 'outstanding', header: 'Outstanding', cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(row.original.outstanding ?? 0)}</span>, meta: { align: 'right' } },
              {
                id: 'alloc',
                header: 'Allocate (₹)',
                cell: ({ row }) => {
                  const key = `${row.original.type}:${row.original.id}`;
                  const cur = selectedMatchMap[key];
                  return cur ? (
                    <ErpInput
                      type="number"
                      step="0.01"
                      value={cur.amount}
                      onChange={(e) => setSelectedMatchMap((p) => ({ ...p, [key]: { ...cur, amount: e.target.value } }))}
                    />
                  ) : <span>—</span>;
                },
              },
              { accessorKey: 'matchReason', header: 'Match Basis' },
            ]}
          />
        </div>
      </ModalFrame>

      {/* Quick Expense Modal (Expanded Payload!) */}
      <ModalFrame open={Boolean(quickExpTx)} title="Quick Move to Expense" icon="payment" size="sm" onClose={() => setQuickExpTx(null)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => {
          e.preventDefault();
          if (!quickExpTx) return;
          actionMut.mutate({
            url: `/api/bank-statements/transactions/${quickExpTx.id}/expense`,
            body: { category: expCategory, accountName: expAccount, paymentMode: expMode, notes: expNotes, user: actor },
          });
        }}>
          <FormField label="Expense Category" required htmlFor="qe-cat"><ErpInput id="qe-cat" value={expCategory} onChange={(e) => setExpCategory(e.target.value)} /></FormField>
          <FormField label="Account Name" htmlFor="qe-acc"><ErpInput id="qe-acc" value={expAccount} onChange={(e) => setExpAccount(e.target.value)} /></FormField>
          <FormField label="Payment Mode" htmlFor="qe-mod"><ErpInput id="qe-mod" value={expMode} onChange={(e) => setExpMode(e.target.value)} /></FormField>
          <FormField label="Notes" htmlFor="qe-n"><ErpInput id="qe-n" value={expNotes} onChange={(e) => setExpNotes(e.target.value)} /></FormField>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setQuickExpTx(null)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="save">Post Expense</ErpButton></div>
        </form>
      </ModalFrame>

      {/* Smart Rules Modal (Add + Edit + Delete) */}
      <ModalFrame open={rulesOpen} size="xl" title="Smart Narration Auto-Rules Manager" icon="settings" onClose={() => { setRulesOpen(false); setEditingRule(null); }}>
        <div className="space-y-3">
          <form
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              saveRuleMut.mutate(editingRule ?? newRule);
            }}
          >
            <ErpInput placeholder="Rule Name" value={(editingRule ?? newRule).ruleName} onChange={(e) => (editingRule ? setEditingRule({ ...editingRule, ruleName: e.target.value }) : setNewRule((p) => ({ ...p, ruleName: e.target.value })))} />
            <ErpInput placeholder="Match Pattern" value={(editingRule ?? newRule).matchPattern} onChange={(e) => (editingRule ? setEditingRule({ ...editingRule, matchPattern: e.target.value }) : setNewRule((p) => ({ ...p, matchPattern: e.target.value })))} />
            <ErpSelect value={(editingRule ?? newRule).actionType} onChange={(e) => (editingRule ? setEditingRule({ ...editingRule, actionType: e.target.value }) : setNewRule((p) => ({ ...p, actionType: e.target.value })))}>
              {['EXPENSE', 'BANK_ENTRY', 'MATCH_PARTY_FIFO', 'CONTRA', 'IGNORE'].map((a) => <option key={a} value={a}>{a}</option>)}
            </ErpSelect>
            <ErpSelect value={(editingRule ?? newRule).executionMode ?? 'SUGGEST'} onChange={(e) => (editingRule ? setEditingRule({ ...editingRule, executionMode: e.target.value }) : setNewRule((p) => ({ ...p, executionMode: e.target.value })))}>
              <option value="SUGGEST">SUGGEST</option>
              <option value="AUTO">AUTO</option>
            </ErpSelect>
            <ErpToggleSwitch checked={(editingRule ?? newRule).active !== false} onChange={(v) => (editingRule ? setEditingRule({ ...editingRule, active: v }) : setNewRule((p) => ({ ...p, active: v })))} label="Active" tone="success" />
            <ErpButton type="submit" roleVariant="save" size="sm" icon={editingRule ? 'save' : 'create'}>{editingRule ? 'Update Rule' : 'Add Rule'}</ErpButton>
          </form>
          <ErpDataTable
            data={(rulesQ.data ?? []).map((r, i) => ({ ...r, id: r.id ?? i }))}
            isLoading={rulesQ.isLoading}
            onRowClick={(r) => setEditingRule(r)}
            columns={[
              { accessorKey: 'priority', header: 'Priority' },
              { accessorKey: 'ruleName', header: 'Rule Name' },
              { accessorKey: 'matchPattern', header: 'Match Condition' },
              { accessorKey: 'actionType', header: 'Target Action' },
              { accessorKey: 'executionMode', header: 'Mode' },
              { accessorKey: 'hitCount', header: 'Hits', meta: { align: 'right' } },
              { accessorKey: 'active', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.active ? 'ACTIVE' : 'OFF'} />, meta: { align: 'center' } },
              {
                id: 'del',
                header: 'Actions',
                cell: ({ row }) => row.original.id ? (
                  <ActionMenu items={[
                    { id: 'ed', label: 'Edit Rule', icon: 'edit', onSelect: () => setEditingRule(row.original) },
                    { id: 'del', label: 'Delete', icon: 'delete', dividerBefore: true, onSelect: () => { if (window.confirm(`Delete rule "${row.original.ruleName}"?`)) deleteRuleMut.mutate(row.original.id as number); } },
                  ]} />
                ) : null,
                meta: { align: 'center' },
              },
            ]}
          />
        </div>
      </ModalFrame>

      {/* Bank GL Mapping (102x) Editable */}
      <ModalFrame open={glMapOpen} size="lg" title="Bank GL Sub-Account Mapping (102x)" icon="ledger" onClose={() => { setGlMapOpen(false); setEditGlMap(null); }}>
        <div className="space-y-3">
          {editGlMap ? (
            <form className="erp-card p-3 grid grid-cols-1 sm:grid-cols-3 gap-2" onSubmit={(e: FormEvent) => { e.preventDefault(); saveGlMapMut.mutate(editGlMap); }}>
              <FormField label="GL Code" required htmlFor="gl-cd"><ErpInput id="gl-cd" value={editGlMap.glAccountCode ?? ''} onChange={(e) => setEditGlMap({ ...editGlMap, glAccountCode: e.target.value })} /></FormField>
              <FormField label="GL Ledger Name" htmlFor="gl-nm"><ErpInput id="gl-nm" value={editGlMap.glAccountName ?? ''} onChange={(e) => setEditGlMap({ ...editGlMap, glAccountName: e.target.value })} /></FormField>
              <div className="flex items-end gap-2">
                <ErpButton type="submit" size="sm" roleVariant="save">Save Mapping</ErpButton>
                <ErpButton type="button" size="sm" roleVariant="ghost" onClick={() => setEditGlMap(null)}>Cancel</ErpButton>
              </div>
            </form>
          ) : null}
          <ErpDataTable
            data={(glMapsQ.data ?? []).map((g, i) => ({ ...g, id: g.id ?? i }))}
            isLoading={glMapsQ.isLoading}
            onRowClick={(g) => setEditGlMap(g)}
            columns={[
              { accessorKey: 'bankAccountKey', header: 'Account Key' },
              { accessorKey: 'bankName', header: 'Bank Name' },
              { accessorKey: 'accountNumber', header: 'Account No.' },
              { accessorKey: 'glAccountCode', header: 'GL Code' },
              { accessorKey: 'glAccountName', header: 'GL Ledger Name' },
              { accessorKey: 'currentBalance', header: 'GL Balance', cell: ({ row }) => formatInr(row.original.currentBalance ?? 0), meta: { align: 'right' } },
              { id: 'ed', header: 'Actions', cell: ({ row }) => <ErpButton size="sm" roleVariant="edit" onClick={() => setEditGlMap(row.original)}>Edit</ErpButton>, meta: { align: 'center' } },
            ]}
          />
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
