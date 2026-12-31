import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu } from '../../../components/erp/ActionMenu';
import {
  ErpButton,
  ErpDatePicker,
  ErpInput,
  ErpSelect,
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
import { formatBusinessDate, formatBusinessDateTime, formatInr } from '../../../core/clock/businessClock';
import { triggerCsvDownload } from '../../../core/export/exportCsv';
import { openPrintableRegisterPdf } from '../../../core/export/exportRegister';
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

  const [historyOpen, setHistoryOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [glMapOpen, setGlMapOpen] = useState(false);
  const [matchTx, setMatchTx] = useState<BankTransactionDto | null>(null);
  const [quickExpTx, setQuickExpTx] = useState<BankTransactionDto | null>(null);
  const [expCategory, setExpCategory] = useState('Bank Charges');
  const [expNotes, setExpNotes] = useState('');
  const [auditTxId, setAuditTxId] = useState<number | null>(null);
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

  const batchesQ = useQuery({
    queryKey: ['bank', 'batches'],
    queryFn: async ({ signal }) => {
      const res = await apiRequest<BankBatchPageDto>('/api/bank-statements/imports/page?page=0&size=100', { signal });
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
    queryKey: ['bank', 'tx', selectedImportId, page, statusFilter, dirFilter, channelFilter, fromDate, toDate, search],
    enabled: mode === 'STATEMENT',
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams({ page: String(page - 1), size: '50' });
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
    mutationFn: async ({ url, body }: { url: string; body?: unknown }) => apiRequest(url, { method: 'POST', body }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Reconciliation Updated' });
      setMatchTx(null);
      setQuickExpTx(null);
      void qc.invalidateQueries({ queryKey: ['bank'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Action Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const saveRuleMut = useMutation({
    mutationFn: async () => apiRequest('/api/bank-statements/rules', { method: 'POST', body: newRule }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Smart Rule Saved' });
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

  const rows = useMemo(() => txQ.data?.rows ?? [], [txQ.data]);
  const m = metricsQ.data;

  const txCols = useMemo<ColumnDef<BankTransactionDto>[]>(() => [
    { accessorKey: 'sourceRowNumber', header: 'Line Ref', cell: ({ row }) => <span className="erp-mono">#{row.original.sourceRowNumber ?? row.original.id}</span> },
    { accessorKey: 'transactionDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.transactionDate) },
    { accessorKey: 'reference', header: 'Ref / Chq No.', cell: ({ row }) => <span className="erp-mono">{row.original.reference || '—'}</span> },
    { accessorKey: 'description', header: 'Description / Narration', cell: ({ row }) => row.original.description || '—' },
    { accessorKey: 'debit', header: 'Debit', cell: ({ row }) => <span className="erp-mono erp-fg-danger">{Number(row.original.debit ?? 0) > 0 ? formatInr(row.original.debit ?? 0) : '—'}</span>, meta: { align: 'right' } },
    { accessorKey: 'credit', header: 'Credit', cell: ({ row }) => <span className="erp-mono erp-fg-success">{Number(row.original.credit ?? 0) > 0 ? formatInr(row.original.credit ?? 0) : '—'}</span>, meta: { align: 'right' } },
    { accessorKey: 'balance', header: 'Balance', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.balance ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'UNMATCHED'} />, meta: { align: 'center' } },
    { accessorKey: 'linkedDocumentNo', header: 'Match / Link', cell: ({ row }) => <span className="erp-mono erp-fg-primary">{row.original.linkedDocumentNo || row.original.financeVoucherNo || row.original.matchLink || '—'}</span> },
    {
      id: 'actions',
      header: 'Actions',
      cell: ({ row }) => {
        const tx = row.original;
        const st = (tx.status ?? '').toUpperCase();
        return (
          <ActionMenu items={[
            { id: 'aud', label: 'View Audit History', icon: 'audit', onSelect: () => setAuditTxId(tx.id) },
            ...(st === 'UNMATCHED' || st === 'SUGGESTED' || st === 'REVIEW'
              ? [
                  { id: 'mat', label: 'Match Transaction', icon: 'reconcile' as const, dividerBefore: true, onSelect: () => setMatchTx(tx) },
                  { id: 'exp', label: 'Quick Move to Expense', icon: 'payment' as const, onSelect: () => { setQuickExpTx(tx); setExpNotes(tx.description ?? ''); } },
                  { id: 'rev', label: 'Mark for Review', icon: 'warning' as const, onSelect: () => actionMut.mutate({ url: `/api/bank-statements/transactions/${tx.id}/review`, body: { note: 'Marked for review' } }) },
                  { id: 'ign', label: 'Mark as Ignored', icon: 'cancel' as const, onSelect: () => actionMut.mutate({ url: `/api/bank-statements/transactions/${tx.id}/ignore`, body: { reason: 'Ignored' } }) },
                ]
              : [
                  { id: 'unm', label: 'Unmatch / Reverse', icon: 'return' as const, dividerBefore: true, onSelect: () => actionMut.mutate({ url: `/api/bank-statements/transactions/${tx.id}/reverse` }) },
                ]),
          ]} />
        );
      },
      meta: { align: 'center' },
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], []);

  const exportCsv = () =>
    triggerCsvDownload('bank-statements.csv', ['Line Ref', 'Date', 'Reference', 'Narration', 'Debit', 'Credit', 'Balance', 'Status', 'Link'], rows.map((r) => [r.sourceRowNumber ?? r.id, r.transactionDate, r.reference, r.description, r.debit, r.credit, r.balance, r.status, r.linkedDocumentNo ?? '']));

  const exportPdf = () =>
    openPrintableRegisterPdf({
      title: mode === 'BRS' ? 'Bank Reconciliation Statement (BRS)' : 'Bank Statement Transactions',
      companyName: settings.companyName,
      subtitle: `${rows.length} row(s)`,
      headers: ['Date', 'Ref', 'Narration', 'Debit', 'Credit', 'Balance', 'Status'],
      rows: rows.map((r) => [formatBusinessDate(r.transactionDate), r.reference ?? '', r.description ?? '', formatInr(r.debit ?? 0), formatInr(r.credit ?? 0), formatInr(r.balance ?? 0), r.status ?? '']),
      moduleName: 'BANK_STATEMENT',
    });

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
            <ErpDataTable data={b?.unclearedCredits ?? []} columns={[
              { accessorKey: 'transactionDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.transactionDate) },
              { accessorKey: 'reference', header: 'Reference' },
              { accessorKey: 'description', header: 'Narration' },
              { accessorKey: 'credit', header: 'Credit (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-success">{formatInr(row.original.credit ?? 0)}</span>, meta: { align: 'right' } },
            ]} />
          </div>
          <div className="space-y-2">
            <div className="font-bold text-xs">Uncleared Debits ({b?.unclearedDebits?.length ?? 0})</div>
            <ErpDataTable data={b?.unclearedDebits ?? []} columns={[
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

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2 items-center">
          <ErpSelect value={selectedImportId} onChange={(e) => { setSelectedImportId(e.target.value); setPage(1); }}>
            <option value="">All Statements (Consolidated)</option>
            {(batchesQ.data ?? []).map((bt) => <option key={bt.id} value={String(bt.id)}>{bt.statementReference || bt.sourceFileName} — {bt.bankName}</option>)}
          </ErpSelect>
          <ErpButton size="sm" roleVariant="secondary" icon="folder" onClick={() => setHistoryOpen(true)}>Browse Statements</ErpButton>
          <ErpButton size="sm" roleVariant="secondary" icon="settings" onClick={() => setRulesOpen(true)}>Smart Rules</ErpButton>
          <ErpButton size="sm" roleVariant="secondary" icon="ledger" onClick={() => setGlMapOpen(true)}>GL Mapping (102x)</ErpButton>
        </div>
        <ExportMenu onExportExcel={exportCsv} onExportPdf={exportPdf} />
      </div>

      <KpiCardRow items={[
        { id: 'tot', label: 'Total Rows', value: String(m?.total ?? 0), icon: 'bank', tone: 'primary' },
        { id: 'unm', label: 'Unmatched', value: String(m?.unmatched ?? 0), icon: 'warning', tone: 'danger' },
        { id: 'sug', label: 'Suggested', value: String(m?.suggested ?? 0), icon: 'ai', tone: 'orange' },
        { id: 'mat', label: 'Matched', value: String(m?.matched ?? 0), icon: 'approve', tone: 'success' },
        { id: 'exp', label: 'Expenses', value: String(m?.expenses ?? 0), icon: 'payment', tone: 'purple' },
        { id: 'cr', label: 'Total Credits', value: formatInr(m?.totalCredits ?? 0), icon: 'amount', tone: 'success' },
        { id: 'dr', label: 'Total Debits', value: formatInr(m?.totalDebits ?? 0), icon: 'wallet', tone: 'danger' },
      ]} />

      <div className="erp-card p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap gap-3">
          <span>Opening: <strong className="erp-mono">{formatInr(m?.openingBalance ?? 0)}</strong></span>
          <span>Calculated Closing: <strong className="erp-mono">{formatInr(m?.calculatedClosingBalance ?? 0)}</strong></span>
          <span>Bank Closing: <strong className="erp-mono">{formatInr(m?.bankClosingBalance ?? 0)}</strong></span>
        </div>
        <StatusBadge status={m?.balanceVerified ? 'BALANCE VERIFIED' : `VARIANCE: ${formatInr(m?.balanceVariance ?? 0)}`} tone={m?.balanceVerified ? 'success' : 'warning'} />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2">
        <ErpInput placeholder="Search narration, ref, amount..." value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        <ErpSelect value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
          <option value="">All Status</option>
          {['UNMATCHED', 'SUGGESTED', 'PENDING_APPROVAL', 'MATCHED', 'EXPENSE', 'REVIEW', 'IGNORED'].map((s) => <option key={s} value={s}>{s}</option>)}
        </ErpSelect>
        <ErpSelect value={dirFilter} onChange={(e) => { setDirFilter(e.target.value); setPage(1); }}>
          <option value="">All Types</option>
          <option value="CREDIT">Credit</option>
          <option value="DEBIT">Debit</option>
        </ErpSelect>
        <ErpSelect value={channelFilter} onChange={(e) => { setChannelFilter(e.target.value); setPage(1); }}>
          <option value="">All Channels</option>
          {['UPI', 'NEFT', 'IMPS', 'RTGS', 'CHQ', 'ACH', 'POS', 'CHARGES'].map((c) => <option key={c} value={c}>{c}</option>)}
        </ErpSelect>
        <ErpDatePicker value={fromDate} onChange={(v) => { setFromDate(v); setPage(1); }} />
        <ErpDatePicker value={toDate} onChange={(v) => { setToDate(v); setPage(1); }} />
      </div>

      <ErpDataTable
        data={rows}
        columns={txCols}
        page={page}
        pageSize={50}
        totalRows={txQ.data?.totalRows ?? rows.length}
        onPageChange={setPage}
        hideCsvButton
        onExportCsv={exportCsv}
      />

      {/* History Drawer */}
      <ModalFrame open={historyOpen} size="xl" title="Imported Bank Statements History" icon="folder" onClose={() => setHistoryOpen(false)}>
        <ErpDataTable
          data={batchesQ.data ?? []}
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
      </ModalFrame>

      {/* Manual Match Candidates Modal */}
      <ModalFrame open={Boolean(matchTx)} size="xl" title={`Match Transaction — ${matchTx?.reference || matchTx?.id || ''}`} subtitle={matchTx?.description} icon="reconcile" onClose={() => setMatchTx(null)}>
        <ErpDataTable
          data={(candidatesQ.data ?? []).map((c, i) => ({ ...c, id: c.id ?? i }))}
          columns={[
            { accessorKey: 'confidence', header: 'Score', meta: { align: 'center' } },
            { accessorKey: 'type', header: 'Type' },
            { accessorKey: 'documentNo', header: 'Document' },
            { accessorKey: 'partyName', header: 'Customer / Supplier' },
            { accessorKey: 'documentDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.documentDate) },
            { accessorKey: 'totalAmount', header: 'Total', cell: ({ row }) => formatInr(row.original.totalAmount ?? 0), meta: { align: 'right' } },
            { accessorKey: 'outstanding', header: 'Outstanding', cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(row.original.outstanding ?? 0)}</span>, meta: { align: 'right' } },
            { accessorKey: 'matchReason', header: 'Match Basis' },
            {
              id: 'pick',
              header: 'Action',
              cell: ({ row }) => (
                <ErpButton size="sm" roleVariant="save" onClick={() => {
                  if (!matchTx) return;
                  actionMut.mutate({
                    url: `/api/bank-statements/transactions/${matchTx.id}/match`,
                    body: { targetType: row.original.type, targetId: row.original.id, allocatedAmount: Number(matchTx.credit || matchTx.debit || row.original.outstanding || 0) },
                  });
                }}>Match</ErpButton>
              ),
              meta: { align: 'center' },
            },
          ]}
        />
      </ModalFrame>

      {/* Quick Expense Modal */}
      <ModalFrame open={Boolean(quickExpTx)} title="Quick Move to Expense" icon="payment" size="sm" onClose={() => setQuickExpTx(null)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => {
          e.preventDefault();
          if (!quickExpTx) return;
          actionMut.mutate({ url: `/api/bank-statements/transactions/${quickExpTx.id}/expense`, body: { category: expCategory, notes: expNotes } });
        }}>
          <FormField label="Expense Category" required htmlFor="qe-cat"><ErpInput id="qe-cat" value={expCategory} onChange={(e) => setExpCategory(e.target.value)} /></FormField>
          <FormField label="Notes" htmlFor="qe-n"><ErpInput id="qe-n" value={expNotes} onChange={(e) => setExpNotes(e.target.value)} /></FormField>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setQuickExpTx(null)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="save">Post Expense</ErpButton></div>
        </form>
      </ModalFrame>

      {/* Smart Rules Modal */}
      <ModalFrame open={rulesOpen} size="xl" title="Smart Narration Auto-Rules Manager" icon="settings" onClose={() => setRulesOpen(false)}>
        <div className="space-y-3">
          <form className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2" onSubmit={(e: FormEvent) => { e.preventDefault(); saveRuleMut.mutate(); }}>
            <ErpInput placeholder="Rule Name" value={newRule.ruleName} onChange={(e) => setNewRule((p) => ({ ...p, ruleName: e.target.value }))} />
            <ErpInput placeholder="Match Pattern" value={newRule.matchPattern} onChange={(e) => setNewRule((p) => ({ ...p, matchPattern: e.target.value }))} />
            <ErpSelect value={newRule.actionType} onChange={(e) => setNewRule((p) => ({ ...p, actionType: e.target.value }))}>
              {['EXPENSE', 'BANK_ENTRY', 'MATCH_PARTY_FIFO', 'CONTRA', 'IGNORE'].map((a) => <option key={a} value={a}>{a}</option>)}
            </ErpSelect>
            <ErpToggleSwitch checked={newRule.active !== false} onChange={(v) => setNewRule((p) => ({ ...p, active: v }))} label="Active" tone="success" />
            <ErpButton type="submit" roleVariant="create" size="sm" icon="create">Add Rule</ErpButton>
          </form>
          <ErpDataTable
            data={(rulesQ.data ?? []).map((r, i) => ({ ...r, id: r.id ?? i }))}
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
                cell: ({ row }) => row.original.id ? <ErpButton size="sm" roleVariant="delete" icon="delete" onClick={() => deleteRuleMut.mutate(row.original.id as number)}>Delete</ErpButton> : null,
                meta: { align: 'center' },
              },
            ]}
          />
        </div>
      </ModalFrame>

      {/* Bank GL Mapping (102x) */}
      <ModalFrame open={glMapOpen} size="lg" title="Bank GL Sub-Account Mapping (102x)" icon="ledger" onClose={() => setGlMapOpen(false)}>
        <ErpDataTable
          data={(glMapsQ.data ?? []).map((g, i) => ({ ...g, id: g.id ?? i }))}
          columns={[
            { accessorKey: 'bankAccountKey', header: 'Account Key' },
            { accessorKey: 'bankName', header: 'Bank Name' },
            { accessorKey: 'accountNumber', header: 'Account No.' },
            { accessorKey: 'glAccountCode', header: 'GL Code' },
            { accessorKey: 'glAccountName', header: 'GL Ledger Name' },
            { accessorKey: 'currentBalance', header: 'GL Balance', cell: ({ row }) => formatInr(row.original.currentBalance ?? 0), meta: { align: 'right' } },
          ]}
        />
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
