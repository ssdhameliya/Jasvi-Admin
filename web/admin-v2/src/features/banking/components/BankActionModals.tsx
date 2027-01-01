import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ActionMenu } from '../../../components/erp/ActionMenu';
import {
  ErpButton,
  ErpInput,
  ErpSelect,
  ErpTextarea,
  ErpToggleSwitch,
  FormField,
  StatusBadge,
} from '../../../components/erp/ErpControls';
import { ErpDataTable } from '../../../components/erp/ErpDataTable';
import { KpiCardRow } from '../../../components/erp/KpiCardRow';
import { ModalFrame } from '../../../components/erp/dialogs/ErpModals';
import { useToast } from '../../../components/erp/ToastProvider';
import { apiRequest } from '../../../core/api/httpClient';
import type {
  BankAutoMatchPreviewDto,
  BankBatchDto,
  BankDocumentLinkageDto,
  BankGlMappingDto,
  BankRuleDto,
  BankRulePartyOptionDto,
  BankRulePreviewResult,
  BankRuleSuggestionDto,
  BankSourceDto,
  BankTransactionDto,
} from '../../../core/api/bankingTypes';
import { formatBusinessDate, formatInr } from '../../../core/clock/businessClock';
import { useLookupValues } from '../../../core/lookups/useLookups';
import { useDeepLink } from '../../../core/navigation/deepLinkRouter';
import { useSettings } from '../../../core/settings/settingsStore';

function isPendingApprovalResponse(data: unknown): boolean {
  if (!data || typeof data !== 'object') return false;
  const status = String((data as { status?: string; code?: string }).status ?? (data as { code?: string }).code ?? '').toUpperCase();
  return status === 'PENDING_APPROVAL';
}

export function SourceEvidenceModal({
  open,
  importId,
  batch,
  onClose,
}: {
  open: boolean;
  importId: string;
  batch?: BankBatchDto | null;
  onClose: () => void;
}) {
  const { pushToast } = useToast();
  const sourceQ = useQuery({
    queryKey: ['bank', 'source', importId],
    enabled: open && Boolean(importId),
    queryFn: async ({ signal }) => (await apiRequest<BankSourceDto>(`/api/bank-statements/imports/${importId}/source`, { signal })).data ?? null,
  });

  const lines = useMemo(() => (sourceQ.data?.csvContent ?? '').split(/\r?\n/).filter((l) => l.length > 0), [sourceQ.data]);

  return (
    <ModalFrame
      open={open}
      size="xl"
      title="Imported Bank Statement"
      subtitle="Review the source file and evidence of this imported statement."
      icon="folder"
      onClose={onClose}
    >
      <div className="space-y-3 text-xs">
        <div className="erp-card p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <div>
            <div className="erp-fg-neutral">Bank</div>
            <div className="font-bold">{batch?.bankName || '—'}</div>
          </div>
          <div>
            <div className="erp-fg-neutral">Account</div>
            <div className="erp-mono font-bold">{batch?.bankAccount || '—'}</div>
          </div>
          <div>
            <div className="erp-fg-neutral">Account Holder</div>
            <div className="font-bold">{batch?.accountHolder || '—'}</div>
          </div>
          <div>
            <div className="erp-fg-neutral">Statement Period</div>
            <div className="font-semibold">
              {batch?.statementFrom || batch?.statementTo
                ? `${formatBusinessDate(batch?.statementFrom)} to ${formatBusinessDate(batch?.statementTo)}`
                : '—'}
            </div>
          </div>
          <div>
            <div className="erp-fg-neutral">Source File</div>
            <div className="font-bold break-all">{sourceQ.data?.fileName || batch?.sourceFileName || '—'}</div>
          </div>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="erp-fg-neutral">SHA-256</div>
              <div className="erp-mono font-semibold break-all">{sourceQ.data?.fingerprint || '—'}</div>
            </div>
            {sourceQ.data?.fingerprint ? (
              <ErpButton
                size="sm"
                roleVariant="secondary"
                icon="duplicate"
                onClick={() => {
                  void navigator.clipboard?.writeText(sourceQ.data?.fingerprint ?? '');
                  pushToast({ tone: 'success', title: 'SHA-256 Copied' });
                }}
              >
                Copy SHA-256
              </ErpButton>
            ) : null}
          </div>
        </div>

        <div className="erp-card p-2.5 erp-tone-info">
          This is the original imported CSV evidence retained for reconciliation and audit. Bank values are never changed by ERP matching.
        </div>

        <ErpDataTable
          data={lines.map((line, i) => ({ id: i + 1, lineNo: i + 1, content: line }))}
          isLoading={sourceQ.isLoading}
          pageSize={50}
          pageSizeOptions={[25, 50, 100, 200]}
          hideCsvButton
          columns={[
            { accessorKey: 'lineNo', header: '#', cell: ({ row }) => <span className="erp-mono">{String(row.original.lineNo).padStart(4, ' ')}</span> },
            { accessorKey: 'content', header: 'Raw Source Line', cell: ({ row }) => <span className="erp-mono break-all">{row.original.content}</span> },
          ]}
          emptyMessage="No raw CSV source lines were stored for this import."
        />
      </div>
    </ModalFrame>
  );
}

export function AutoMatchSuggestionsModal({
  open,
  baseScope,
  actor,
  batchAccountName,
  selectedTxIds,
  onClose,
  onApplied,
}: {
  open: boolean;
  baseScope: string;
  actor: string;
  batchAccountName?: string;
  selectedTxIds?: readonly number[];
  onClose: () => void;
  onApplied: () => void;
}) {
  const { pushToast } = useToast();
  const { openDeepLink } = useDeepLink();
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [searchText, setSearchText] = useState('');
  const [kindFilter, setKindFilter] = useState('ALL');
  const [confFilter, setConfFilter] = useState('ALL');
  const [initializedFor, setInitializedFor] = useState<string>('');
  const [failureSummary, setFailureSummary] = useState<string[]>([]);

  const previewQ = useQuery({
    queryKey: ['bank', 'auto-match', baseScope],
    enabled: open,
    queryFn: async ({ signal }) => (await apiRequest<BankAutoMatchPreviewDto>(`${baseScope}/auto-match/preview`, { signal })).data ?? null,
  });

  const allSuggestions = useMemo(() => {
    const raw = previewQ.data?.suggestions ?? [];
    if (selectedTxIds && selectedTxIds.length > 0) {
      const set = new Set(selectedTxIds);
      const subset = raw.filter((s) => set.has(s.tx.id));
      return subset.length > 0 ? subset : raw;
    }
    return raw;
  }, [previewQ.data, selectedTxIds]);

  useEffect(() => {
    if (!open) {
      setInitializedFor('');
      setFailureSummary([]);
      return;
    }
    if (previewQ.data && initializedFor !== baseScope) {
      setSelectedIds(allSuggestions.filter((r) => r.autoSelectable !== false).map((r) => r.tx.id));
      setInitializedFor(baseScope);
    }
  }, [open, previewQ.data, allSuggestions, baseScope, initializedFor]);

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return allSuggestions.filter((s) => {
      const kind = (s.kind ?? '').toUpperCase();
      const conf = Number(s.confidence ?? s.candidate?.confidence ?? 0);
      if (kindFilter === 'DOCUMENTS' && !['SINGLE', 'MULTI_SPLIT', 'DOCUMENT', 'MATCH'].some((k) => kind.includes(k))) return false;
      if (kindFilter === 'PRE_RECORDED' && !kind.includes('PAYMENT')) return false;
      if (kindFilter === 'RULES' && !s.ruleId && !kind.includes('RULE')) return false;
      if (kindFilter === 'CONTRA_BOUNCE' && !['CONTRA', 'BOUNCE'].includes(kind)) return false;
      if (confFilter === 'HIGH' && conf < 85) return false;
      if (confFilter === 'EXACT' && conf < 95) return false;
      if (confFilter === 'REVIEW' && conf >= 85) return false;
      if (q) {
        const hay = [
          s.tx.description,
          s.tx.reference,
          s.candidate?.documentNo,
          s.candidate?.partyName,
          s.ruleName,
          s.reasonSummary,
          s.contraAccountName,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allSuggestions, searchText, kindFilter, confFilter]);

  const selectedRows = useMemo(() => allSuggestions.filter((s) => selectedIds.includes(s.tx.id)), [allSuggestions, selectedIds]);
  const selectedTotalAmount = useMemo(
    () => selectedRows.reduce((sum, s) => sum + Number(s.tx.credit || s.tx.debit || 0), 0),
    [selectedRows]
  );
  const avgConfidence = useMemo(() => {
    if (selectedRows.length === 0) return 0;
    const sum = selectedRows.reduce((acc, s) => acc + Number(s.confidence ?? s.candidate?.confidence ?? 0), 0);
    return Math.round(sum / selectedRows.length);
  }, [selectedRows]);

  const applyMut = useMutation({
    mutationFn: async () => {
      let applied = 0;
      let staged = 0;
      const failures: string[] = [];
      for (const s of selectedRows) {
        const kind = (s.kind ?? '').toUpperCase();
        try {
          let r;
          if (s.ruleId) {
            r = await apiRequest(`/api/bank-statements/transactions/${s.tx.id}/rules/${s.ruleId}/apply?user=${encodeURIComponent(actor)}`, { method: 'POST' });
          } else if (kind === 'BOUNCE') {
            r = await apiRequest(`/api/bank-statements/transactions/${s.tx.id}/ignore`, {
              method: 'POST',
              body: { note: 'Reversal / Bounce pair confirmed', user: actor },
            });
          } else if (kind === 'CONTRA') {
            r = await apiRequest(`/api/bank-statements/transactions/${s.tx.id}/bank-entry`, {
              method: 'POST',
              body: {
                category: 'CONTRA TRANSFER',
                accountName: s.ruleTargetAccountName || batchAccountName || '',
                contraAccountName: s.contraAccountName || '',
                paymentMode: 'Bank Transfer',
                notes: s.reasonSummary || s.tx.description || '',
                user: actor,
              },
            });
          } else if (s.candidate?.splitAllocations && s.candidate.splitAllocations.length > 0) {
            r = await apiRequest(`/api/bank-statements/transactions/${s.tx.id}/match`, {
              method: 'POST',
              body: {
                user: actor,
                allocations: s.candidate.splitAllocations.map((a) => ({
                  targetType: a.targetType,
                  targetId: a.targetId,
                  amount: Number(a.amount || 0),
                })),
              },
            });
          } else if (s.candidate?.id) {
            r = await apiRequest(`/api/bank-statements/transactions/${s.tx.id}/match`, {
              method: 'POST',
              body: {
                user: actor,
                allocations: [{ targetType: s.candidate.type, targetId: s.candidate.id, amount: Number(s.tx.credit || s.tx.debit || s.candidate.outstanding || 0) }],
              },
            });
          } else {
            continue;
          }
          if (r.staged || isPendingApprovalResponse(r.data)) staged++;
          else applied++;
        } catch (err) {
          failures.push(`#${s.tx.sourceRowNumber ?? s.tx.id}: ${err instanceof Error ? err.message : 'Failed'}`);
        }
      }
      return { applied, staged, failures };
    },
    onSuccess: ({ applied, staged, failures }) => {
      setFailureSummary(failures);
      pushToast({
        tone: failures.length > 0 || staged > 0 ? 'warning' : 'success',
        title: failures.length > 0 ? 'Auto-Match Completed with Failures' : staged > 0 ? 'Auto-Match Processed (Approval Pending)' : 'Auto-Match Applied',
        body: `${applied} applied${staged > 0 ? ` • ${staged} pending approval` : ''}${failures.length > 0 ? ` • ${failures.length} failed` : ''}.`,
      });
      setSelectedIds([]);
      setInitializedFor('');
      onApplied();
      void previewQ.refetch();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Auto-Match Error', body: err instanceof Error ? err.message : 'Error' }),
  });

  const allVisiblePicked = filtered.length > 0 && filtered.every((r) => selectedIds.includes(r.tx.id));
  const toggleVisibleAll = () => {
    if (allVisiblePicked) {
      const drop = new Set(filtered.map((r) => r.tx.id));
      setSelectedIds((prev) => prev.filter((id) => !drop.has(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...filtered.map((r) => r.tx.id)])));
    }
  };
  const toggle = (id: number) => setSelectedIds((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  return (
    <ModalFrame
      open={open}
      size="xl"
      title="Auto Match & Smart Suggestions"
      subtitle={`Review unified document matches, multi-invoice splits, smart rules, and contra transfers (${allSuggestions.length} eligible)`}
      icon="reconcile"
      onClose={onClose}
    >
      <div className="space-y-3 text-xs">
        <KpiCardRow items={[
          { id: 'sc', label: 'Suggestions', value: String(filtered.length), icon: 'search', tone: 'primary' },
          { id: 'pk', label: 'Selected', value: String(selectedRows.length), icon: 'approve', tone: 'success' },
          { id: 'vl', label: 'Total Amount', value: formatInr(selectedTotalAmount), icon: 'amount', tone: 'teal' },
          { id: 'cf', label: 'Avg Confidence', value: `${avgConfidence}%`, icon: 'ai', tone: avgConfidence >= 85 ? 'success' : 'warning' },
        ]} />

        <div className="flex flex-wrap items-center gap-2">
          <div className="erp-w-search-md">
            <ErpInput placeholder="Filter by party, reference, document, rule..." value={searchText} onChange={(e) => setSearchText(e.target.value)} />
          </div>
          <ErpSelect className="erp-w-filter-md" value={kindFilter} onChange={(e) => setKindFilter(e.target.value)}>
            <option value="ALL">All Types</option>
            <option value="DOCUMENTS">Documents &amp; Splits</option>
            <option value="PRE_RECORDED">Pre-Recorded Payments</option>
            <option value="RULES">Smart Rules</option>
            <option value="CONTRA_BOUNCE">Contra &amp; Bounce Pairs</option>
          </ErpSelect>
          <ErpSelect className="erp-w-filter-md" value={confFilter} onChange={(e) => setConfFilter(e.target.value)}>
            <option value="ALL">All Eligible</option>
            <option value="HIGH">High Confidence (&gt;= 85%)</option>
            <option value="EXACT">Exact / Rules (&gt;= 95%)</option>
            <option value="REVIEW">Needs Review / Ambiguous</option>
          </ErpSelect>
          <ErpButton size="sm" roleVariant={allVisiblePicked ? 'primary' : 'secondary'} onClick={toggleVisibleAll}>
            {allVisiblePicked ? 'Unselect All' : 'Select All'}
          </ErpButton>
        </div>

        {failureSummary.length > 0 ? (
          <div className="erp-card p-2.5 erp-tone-warning space-y-1">
            <strong>Some suggestions failed to apply:</strong>
            {failureSummary.map((msg, i) => <div key={i} className="erp-mono">{msg}</div>)}
          </div>
        ) : null}

        <ErpDataTable
          data={filtered.map((r) => ({ ...r, id: r.tx.id }))}
          isLoading={previewQ.isLoading}
          hideCsvButton
          columns={[
            {
              id: 'pick',
              header: 'Select',
              cell: ({ row }) => {
                const picked = selectedIds.includes(row.original.tx.id);
                return (
                  <ErpButton size="sm" roleVariant={picked ? 'primary' : 'ghost'} onClick={() => toggle(row.original.tx.id)}>
                    {picked ? '✓' : '○'}
                  </ErpButton>
                );
              },
              meta: { align: 'center' },
            },
            { id: 'dt', header: 'Bank Date', cell: ({ row }) => formatBusinessDate(row.original.tx.transactionDate) },
            { id: 'ref', header: 'Ref / UTR', cell: ({ row }) => <span className="erp-mono">{row.original.tx.reference || '—'}</span> },
            { id: 'desc', header: 'Description / Narration', cell: ({ row }) => row.original.tx.description || '—' },
            {
              id: 'amt',
              header: 'Bank Amount',
              cell: ({ row }) => {
                const isCr = Number(row.original.tx.credit ?? 0) > 0;
                const val = Number(row.original.tx.credit || row.original.tx.debit || 0);
                return <span className={`erp-mono font-bold ${isCr ? 'erp-fg-success' : 'erp-fg-orange'}`}>{isCr ? '+' : '-'}{formatInr(val)}</span>;
              },
              meta: { align: 'right' },
            },
            {
              id: 'tgt',
              header: 'Target Match / Rule',
              cell: ({ row }) => {
                const s = row.original;
                if (s.ruleName) return <StatusBadge status={`Rule: ${s.ruleName}`} tone="indigo" />;
                if (s.candidate?.documentNo) {
                  return (
                    <ErpButton
                      size="sm"
                      roleVariant="ghost"
                      onClick={() => {
                        openDeepLink({ reference: s.candidate?.documentNo, source: 'Auto Match' });
                        onClose();
                      }}
                    >
                      <span className="erp-mono erp-fg-primary font-bold">{s.candidate.documentNo}</span>
                    </ErpButton>
                  );
                }
                return <span>{s.contraAccountName || s.kind || '—'}</span>;
              },
            },
            { id: 'pty', header: 'Party / Account', cell: ({ row }) => row.original.candidate?.partyName || row.original.ruleTargetAccountName || row.original.contraAccountName || '—' },
            {
              id: 'adj',
              header: 'Adjustment',
              cell: ({ row }) => {
                const s = row.original;
                if (s.ruleId) return 'Smart Rule';
                if ((s.kind ?? '').toUpperCase() === 'CONTRA') return 'Contra Pair';
                if ((s.kind ?? '').toUpperCase() === 'BOUNCE') return 'Reversal / Ignore';
                if (s.candidate?.splitAllocations?.length) return `${s.candidate.splitAllocations.length} Invoices`;
                if (s.candidate?.suggestedTdsAmount) return `TDS ${formatInr(s.candidate.suggestedTdsAmount)}`;
                if (s.candidate?.suggestedRounding) return `Rnd ${formatInr(s.candidate.suggestedRounding)}`;
                return 'Exact';
              },
            },
            {
              id: 'conf',
              header: 'Confidence',
              cell: ({ row }) => {
                const c = Number(row.original.confidence ?? row.original.candidate?.confidence ?? 0);
                return <StatusBadge status={`${c}%`} tone={c >= 95 ? 'success' : c >= 85 ? 'info' : 'warning'} />;
              },
              meta: { align: 'center' },
            },
            { id: 'rsn', header: 'Match Basis', cell: ({ row }) => row.original.reasonSummary || row.original.candidate?.matchReason || '—' },
          ]}
          emptyMessage="No auto-match suggestions found for the current scope."
        />

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="erp-fg-neutral">Confirming applies checked document allocations, multi-invoice splits, smart rules, and contra vouchers in one atomic pass per row.</span>
          <div className="flex gap-2">
            <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => { setInitializedFor(''); void previewQ.refetch(); }}>Refresh Suggestions</ErpButton>
            <ErpButton size="sm" roleVariant="ghost" onClick={onClose}>Cancel</ErpButton>
            <ErpButton size="sm" roleVariant="save" icon="approve" disabled={selectedRows.length === 0 || applyMut.isPending} onClick={() => applyMut.mutate()}>
              {applyMut.isPending ? 'Applying...' : `Confirm Selected (${selectedRows.length})`}
            </ErpButton>
          </div>
        </div>
      </div>
    </ModalFrame>
  );
}

export function SmartRulesManagerModal({
  open,
  selectedImportId,
  actor,
  onClose,
  onChanged,
}: {
  open: boolean;
  selectedImportId: string;
  actor: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const expCatsQ = useLookupValues('EXPENSE_CATEGORY');
  const payModesQ = useLookupValues('PAYMENT_MODE');
  const bankAcctsQ = useLookupValues('BANK_ACCOUNT');

  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<BankRuleDto | null>(null);
  const [previewResult, setPreviewResult] = useState<BankRulePreviewResult | null>(null);
  const [showDiscover, setShowDiscover] = useState(false);
  const [discoverPicks, setDiscoverPicks] = useState<number[]>([]);
  const [deleteTarget, setDeleteTarget] = useState<BankRuleDto | null>(null);
  const [confirmRunTarget, setConfirmRunTarget] = useState<{ ruleId?: number; label: string } | null>(null);

  const blankRule: BankRuleDto = {
    ruleName: '',
    matchField: 'NARRATION',
    matchOperator: 'CONTAINS',
    matchPattern: '',
    direction: 'DEBIT',
    actionType: 'EXPENSE',
    executionMode: 'SUGGEST',
    priority: 100,
    active: true,
  };

  const form = editing ?? blankRule;
  const setForm = (patch: Partial<BankRuleDto>) => setEditing({ ...form, ...patch });

  const rulesQ = useQuery({
    queryKey: ['bank', 'rules'],
    enabled: open,
    queryFn: async ({ signal }) => {
      const res = await apiRequest<BankRuleDto[]>('/api/bank-statements/rules', { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const partiesQ = useQuery({
    queryKey: ['bank', 'rule-parties'],
    enabled: open && form.actionType === 'MATCH_PARTY_FIFO',
    queryFn: async ({ signal }) => {
      const res = await apiRequest<BankRulePartyOptionDto[]>('/api/bank-statements/rules/parties', { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const discoverQ = useQuery({
    queryKey: ['bank', 'rules', 'suggestions'],
    enabled: open && showDiscover,
    queryFn: async ({ signal }) => {
      const res = await apiRequest<BankRuleSuggestionDto[]>('/api/bank-statements/rules/suggestions', { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const saveMut = useMutation({
    mutationFn: async (r: BankRuleDto) => {
      if (!r.ruleName.trim() || !r.matchPattern.trim()) throw new Error('Rule Name and Match Pattern are required.');
      if (r.actionType === 'EXPENSE' && !r.targetCategory?.trim()) throw new Error('Expense Category is required for EXPENSE rules.');
      if (r.actionType === 'MATCH_PARTY_FIFO' && !r.targetPartyId) throw new Error('Select a Party for MATCH_PARTY_FIFO rules.');
      if (r.actionType === 'CONTRA' && !r.targetContraAccount?.trim()) throw new Error('Contra Destination Account is required.');
      const normalizedMode = r.executionMode === 'AUTO' ? 'AUTO_APPLY' : r.executionMode || 'SUGGEST';
      const normalizedField = r.matchField === 'REFERENCE' ? 'REFERENCE' : 'NARRATION';
      return apiRequest(r.id ? `/api/bank-statements/rules/${r.id}` : '/api/bank-statements/rules', {
        method: r.id ? 'PUT' : 'POST',
        body: { ...r, executionMode: normalizedMode, matchField: normalizedField },
      });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: form.id ? 'Rule Updated' : 'Rule Created' });
      setEditing(null);
      void qc.invalidateQueries({ queryKey: ['bank', 'rules'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Rule Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const createDiscoveredMut = useMutation({
    mutationFn: async () => {
      const list = discoverQ.data ?? [];
      const picks = discoverPicks.map((idx) => list[idx]).filter((x): x is BankRuleSuggestionDto => Boolean(x));
      if (picks.length === 0) throw new Error('Select at least one discovered pattern.');
      let created = 0;
      for (const s of picks) {
        await apiRequest('/api/bank-statements/rules', {
          method: 'POST',
          body: {
            ruleName: s.suggestedName || s.matchPattern || 'Auto Rule',
            matchField: 'NARRATION',
            matchOperator: 'CONTAINS',
            matchPattern: s.matchPattern || '',
            direction: s.direction || 'DEBIT',
            actionType: s.actionType || 'EXPENSE',
            targetCategory: s.targetCategory,
            targetAccountName: s.targetAccountName,
            executionMode: 'SUGGEST',
            priority: 100,
            active: true,
          },
        });
        created++;
      }
      return created;
    },
    onSuccess: (created) => {
      pushToast({ tone: 'success', title: `${created} Smart Rule(s) Created` });
      setDiscoverPicks([]);
      setShowDiscover(false);
      void qc.invalidateQueries({ queryKey: ['bank', 'rules'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Bulk Create Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const toggleActiveMut = useMutation({
    mutationFn: async (r: BankRuleDto) =>
      apiRequest(`/api/bank-statements/rules/${r.id}`, { method: 'PUT', body: { ...r, active: !r.active } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['bank', 'rules'] }),
    onError: (err) => pushToast({ tone: 'danger', title: 'Toggle Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const previewMut = useMutation({
    mutationFn: async (candidate?: BankRuleDto | null) =>
      (await apiRequest<BankRulePreviewResult>(`/api/bank-statements/imports/${selectedImportId}/rules/preview`, {
        method: 'POST',
        body: candidate?.matchPattern ? { ...candidate, executionMode: candidate.executionMode === 'AUTO' ? 'AUTO_APPLY' : candidate.executionMode } : null,
      })).data ?? null,
    onSuccess: (res) => {
      setPreviewResult(res);
      pushToast({ tone: 'info', title: 'Rule Preview', body: `${res?.matchedRows ?? 0} of ${res?.totalOpenRows ?? 0} open row(s) matched.` });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Preview Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const runRuleMut = useMutation({
    mutationFn: async (ruleId?: number) => {
      const url = ruleId
        ? `/api/bank-statements/imports/${selectedImportId}/rules/${ruleId}/apply?user=${encodeURIComponent(actor)}`
        : `/api/bank-statements/imports/${selectedImportId}/rules/apply?user=${encodeURIComponent(actor)}`;
      return (await apiRequest<{ suggestedCount?: number; autoAppliedCount?: number; message?: string }>(url, { method: 'POST' })).data;
    },
    onSuccess: (res) => {
      setConfirmRunTarget(null);
      pushToast({ tone: 'success', title: 'Rules Executed', body: res?.message ?? `Suggested: ${res?.suggestedCount ?? 0} • Auto-applied: ${res?.autoAppliedCount ?? 0}` });
      onChanged();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Run Rules Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const deleteMut = useMutation({
    mutationFn: async (id: number) => apiRequest(`/api/bank-statements/rules/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      pushToast({ tone: 'info', title: 'Rule Deleted' });
      setDeleteTarget(null);
      void qc.invalidateQueries({ queryKey: ['bank', 'rules'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Delete Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const allRules = useMemo(() => rulesQ.data ?? [], [rulesQ.data]);
  const filteredRules = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allRules;
    return allRules.filter((r) =>
      [r.ruleName, r.matchPattern, r.targetCategory, r.targetAccountName, r.actionType]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [allRules, search]);

  const expCats = expCatsQ.data ?? [];
  const payModes = payModesQ.data ?? [];
  const bankAccts = bankAcctsQ.data ?? [];

  const describeCondition = (r: BankRuleDto) => {
    const bits = [`${r.matchField ?? 'NARRATION'} ${r.matchOperator ?? 'CONTAINS'} "${r.matchPattern}"`, r.direction ?? 'BOTH'];
    if (r.minAmount != null || r.maxAmount != null) bits.push(`₹${r.minAmount ?? 0}–${r.maxAmount ?? '∞'}`);
    if (r.channelFilter && r.channelFilter !== 'ALL') bits.push(r.channelFilter);
    if (r.bankAccountFilter) bits.push(r.bankAccountFilter);
    return bits.join(' • ');
  };

  const describeTarget = (r: BankRuleDto) => {
    switch (r.actionType) {
      case 'EXPENSE': return `Expense → ${r.targetCategory || '—'}`;
      case 'CONTRA': return `Contra → ${r.targetContraAccount || '—'}`;
      case 'MATCH_PARTY_FIFO': return `Auto-Settle Party FIFO (#${r.targetPartyId ?? '?'})`;
      case 'BANK_ENTRY': return `Bank Entry → ${r.targetAccountName || '—'}`;
      default: return r.actionType;
    }
  };

  return (
    <ModalFrame
      open={open}
      size="xl"
      title="Bank Statement Smart Narration Rules"
      subtitle="Automate recurring narrations (rent, UPI handles, payment gateways, bank charges) with Suggest or Auto-Apply rules."
      icon="settings"
      onClose={onClose}
    >
      <div className="space-y-3 text-xs">
        <KpiCardRow items={[
          { id: 'rt', label: 'Total Rules', value: String(allRules.length), sublabel: 'Configured patterns', icon: 'settings', tone: 'primary' },
          { id: 'ra', label: 'Active Rules', value: String(allRules.filter((r) => r.active).length), sublabel: 'Enabled on import & run', icon: 'approve', tone: 'success' },
          { id: 'rh', label: 'Transactions Matched', value: String(allRules.reduce((s, r) => s + Number(r.hitCount ?? 0), 0)), sublabel: 'Cumulative rows automated', icon: 'activity', tone: 'indigo' },
        ]} />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="erp-w-search-md">
            <ErpInput placeholder="Search rule name, narration pattern, category..." value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div className="flex flex-wrap gap-2">
            <ErpButton size="sm" roleVariant="create" icon="create" onClick={() => setEditing({ ...blankRule })}>New Rule</ErpButton>
            <ErpButton size="sm" roleVariant="secondary" icon="ai" onClick={() => setShowDiscover((p) => !p)}>
              {showDiscover ? 'Hide Discovered Patterns' : 'Discover from History'}
            </ErpButton>
            {selectedImportId ? (
              <>
                <ErpButton size="sm" roleVariant="secondary" icon="view" onClick={() => previewMut.mutate(editing?.matchPattern ? editing : null)}>Preview on Statement</ErpButton>
                <ErpButton size="sm" roleVariant="primary" icon="refresh" onClick={() => setConfirmRunTarget({ label: 'All Active Smart Rules' })}>Run Active Rules Now</ErpButton>
              </>
            ) : null}
          </div>
        </div>

        <form
          className="erp-card p-3 space-y-2"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            saveMut.mutate(form);
          }}
        >
          <div className="flex items-center justify-between">
            <strong className="erp-fg-indigo">{form.id ? `Editing Rule #${form.id}` : 'Create Bank Reconciliation Rule'}</strong>
            {editing ? <ErpButton size="sm" roleVariant="ghost" onClick={() => setEditing(null)}>Reset Form</ErpButton> : null}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            <FormField label="Rule Name" required htmlFor="sr-nm"><ErpInput id="sr-nm" value={form.ruleName} onChange={(e) => setForm({ ruleName: e.target.value })} /></FormField>
            <FormField label="Match Field" htmlFor="sr-mf">
              <ErpSelect id="sr-mf" value={form.matchField ?? 'NARRATION'} onChange={(e) => setForm({ matchField: e.target.value })}>
                <option value="NARRATION">NARRATION</option>
                <option value="REFERENCE">REFERENCE</option>
              </ErpSelect>
            </FormField>
            <FormField label="Match Operator" htmlFor="sr-mo">
              <ErpSelect id="sr-mo" value={form.matchOperator ?? 'CONTAINS'} onChange={(e) => setForm({ matchOperator: e.target.value })}>
                <option value="CONTAINS">CONTAINS</option>
                <option value="STARTS_WITH">STARTS_WITH</option>
                <option value="EXACT">EXACT</option>
                <option value="REGEX">REGEX</option>
              </ErpSelect>
            </FormField>
            <FormField label="Match Pattern" required htmlFor="sr-mp"><ErpInput id="sr-mp" value={form.matchPattern} onChange={(e) => setForm({ matchPattern: e.target.value })} /></FormField>
            <FormField label="Direction" htmlFor="sr-dr">
              <ErpSelect id="sr-dr" value={form.direction ?? 'DEBIT'} onChange={(e) => setForm({ direction: e.target.value })}>
                <option value="DEBIT">DEBIT</option>
                <option value="CREDIT">CREDIT</option>
                <option value="BOTH">BOTH</option>
              </ErpSelect>
            </FormField>
            <FormField label="Min Amount (₹)" htmlFor="sr-min"><ErpInput id="sr-min" type="number" step="0.01" value={form.minAmount ?? ''} onChange={(e) => setForm({ minAmount: e.target.value ? Number(e.target.value) : null })} /></FormField>
            <FormField label="Max Amount (₹)" htmlFor="sr-max"><ErpInput id="sr-max" type="number" step="0.01" value={form.maxAmount ?? ''} onChange={(e) => setForm({ maxAmount: e.target.value ? Number(e.target.value) : null })} /></FormField>
            <FormField label="Channel Filter" htmlFor="sr-ch">
              <ErpSelect id="sr-ch" value={form.channelFilter ?? 'ALL'} onChange={(e) => setForm({ channelFilter: e.target.value === 'ALL' ? '' : e.target.value })}>
                {['ALL', 'UPI', 'NEFT', 'IMPS', 'RTGS', 'CHQ', 'ACH', 'POS', 'CHARGES'].map((c) => <option key={c} value={c}>{c}</option>)}
              </ErpSelect>
            </FormField>
            <FormField label="Bank Account Scope" htmlFor="sr-ba">
              {bankAccts.length > 0 ? (
                <ErpSelect id="sr-ba" value={form.bankAccountFilter ?? ''} onChange={(e) => setForm({ bankAccountFilter: e.target.value })}>
                  <option value="">ALL ACCOUNTS</option>
                  {bankAccts.map((b) => <option key={b} value={b}>{b}</option>)}
                </ErpSelect>
              ) : (
                <ErpInput id="sr-ba" placeholder="ALL ACCOUNTS" value={form.bankAccountFilter ?? ''} onChange={(e) => setForm({ bankAccountFilter: e.target.value })} />
              )}
            </FormField>
            <FormField label="Target Action" htmlFor="sr-ac">
              <ErpSelect id="sr-ac" value={form.actionType} onChange={(e) => setForm({ actionType: e.target.value })}>
                <option value="EXPENSE">EXPENSE</option>
                <option value="BANK_ENTRY">BANK_ENTRY</option>
                <option value="MATCH_PARTY_FIFO">MATCH_PARTY_FIFO</option>
                <option value="CONTRA">CONTRA</option>
                <option value="IGNORE">IGNORE</option>
              </ErpSelect>
            </FormField>
            <FormField label="Execution Mode" htmlFor="sr-ex">
              <ErpSelect id="sr-ex" value={form.executionMode === 'AUTO' ? 'AUTO_APPLY' : (form.executionMode ?? 'SUGGEST')} onChange={(e) => setForm({ executionMode: e.target.value })}>
                <option value="SUGGEST">SUGGEST</option>
                <option value="AUTO_APPLY">AUTO_APPLY</option>
              </ErpSelect>
            </FormField>
            <FormField label="Priority (Low=First)" htmlFor="sr-pr"><ErpInput id="sr-pr" type="number" value={String(form.priority ?? 100)} onChange={(e) => setForm({ priority: Number(e.target.value) || 100 })} /></FormField>
            <FormField label="Expense Category" htmlFor="sr-tc">
              {expCats.length > 0 ? (
                <ErpSelect id="sr-tc" disabled={form.actionType !== 'EXPENSE'} value={form.targetCategory ?? ''} onChange={(e) => setForm({ targetCategory: e.target.value })}>
                  <option value="">Select Category...</option>
                  {expCats.map((c) => <option key={c} value={c}>{c}</option>)}
                </ErpSelect>
              ) : (
                <ErpInput id="sr-tc" disabled={form.actionType !== 'EXPENSE'} value={form.targetCategory ?? ''} onChange={(e) => setForm({ targetCategory: e.target.value })} />
              )}
            </FormField>
            <FormField label="Posting Bank Account" htmlFor="sr-ta">
              {bankAccts.length > 0 ? (
                <ErpSelect id="sr-ta" value={form.targetAccountName ?? ''} onChange={(e) => setForm({ targetAccountName: e.target.value })}>
                  <option value="">Default Bank Account</option>
                  {bankAccts.map((b) => <option key={b} value={b}>{b}</option>)}
                </ErpSelect>
              ) : (
                <ErpInput id="sr-ta" value={form.targetAccountName ?? ''} onChange={(e) => setForm({ targetAccountName: e.target.value })} />
              )}
            </FormField>
            <FormField label="Payment Mode" htmlFor="sr-pm">
              {payModes.length > 0 ? (
                <ErpSelect id="sr-pm" value={form.targetPaymentMode ?? ''} onChange={(e) => setForm({ targetPaymentMode: e.target.value })}>
                  <option value="">Auto / Default</option>
                  {payModes.map((pm) => <option key={pm} value={pm}>{pm}</option>)}
                </ErpSelect>
              ) : (
                <ErpInput id="sr-pm" value={form.targetPaymentMode ?? ''} onChange={(e) => setForm({ targetPaymentMode: e.target.value })} />
              )}
            </FormField>
            <FormField label="Default Note" htmlFor="sr-nt"><ErpInput id="sr-nt" value={form.targetNotes ?? ''} onChange={(e) => setForm({ targetNotes: e.target.value })} /></FormField>
            <FormField label="Party (FIFO Action)" htmlFor="sr-pt">
              <ErpSelect id="sr-pt" disabled={form.actionType !== 'MATCH_PARTY_FIFO'} value={String(form.targetPartyId ?? '')} onChange={(e) => setForm({ targetPartyId: e.target.value ? Number(e.target.value) : null })}>
                <option value="">Select Party...</option>
                {(partiesQ.data ?? []).map((p) => <option key={p.id} value={String(p.id)}>{p.name} ({p.partyType})</option>)}
              </ErpSelect>
            </FormField>
            <FormField label="Contra Destination Account" htmlFor="sr-ct">
              {bankAccts.length > 0 ? (
                <ErpSelect id="sr-ct" disabled={form.actionType !== 'CONTRA'} value={form.targetContraAccount ?? ''} onChange={(e) => setForm({ targetContraAccount: e.target.value })}>
                  <option value="">Select Contra Account...</option>
                  <option value="Cash in Hand">Cash in Hand</option>
                  {bankAccts.map((b) => <option key={b} value={b}>{b}</option>)}
                </ErpSelect>
              ) : (
                <ErpInput id="sr-ct" disabled={form.actionType !== 'CONTRA'} value={form.targetContraAccount ?? ''} onChange={(e) => setForm({ targetContraAccount: e.target.value })} />
              )}
            </FormField>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <ErpToggleSwitch checked={Boolean(form.active ?? true)} onChange={(v) => setForm({ active: v })} label="Rule Active" tone="success" />
            <div className="flex gap-2">
              <ErpButton size="sm" roleVariant="secondary" icon="view" disabled={!selectedImportId || !form.matchPattern.trim() || previewMut.isPending} onClick={() => previewMut.mutate(form)}>
                Test Pattern
              </ErpButton>
              <ErpButton type="submit" size="sm" roleVariant="save" icon="save" disabled={saveMut.isPending}>{form.id ? 'Update Rule' : 'Save Rule'}</ErpButton>
            </div>
          </div>
        </form>

        {showDiscover ? (
          <div className="erp-card p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="erp-fg-purple">Auto-Discovered Smart Rules from History</strong>
              <ErpButton size="sm" roleVariant="save" icon="create" disabled={discoverPicks.length === 0 || createDiscoveredMut.isPending} onClick={() => createDiscoveredMut.mutate()}>
                Create Selected Rules ({discoverPicks.length})
              </ErpButton>
            </div>
            <ErpDataTable
              data={(discoverQ.data ?? []).map((s, i) => ({ ...s, id: i }))}
              isLoading={discoverQ.isLoading}
              hideCsvButton
              columns={[
                {
                  id: 'pick',
                  header: 'Select',
                  cell: ({ row }) => {
                    const picked = discoverPicks.includes(row.original.id);
                    return (
                      <ErpButton size="sm" roleVariant={picked ? 'primary' : 'ghost'} onClick={() => setDiscoverPicks((p) => (p.includes(row.original.id) ? p.filter((x) => x !== row.original.id) : [...p, row.original.id]))}>
                        {picked ? '✓' : '○'}
                      </ErpButton>
                    );
                  },
                  meta: { align: 'center' },
                },
                { accessorKey: 'suggestedName', header: 'Suggested Rule' },
                { accessorKey: 'matchPattern', header: 'Narration Pattern' },
                { accessorKey: 'actionType', header: 'Action / Target', cell: ({ row }) => `${row.original.actionType ?? ''} ${row.original.targetCategory ? `→ ${row.original.targetCategory}` : ''}` },
                { accessorKey: 'historyCount', header: 'History Hits', meta: { align: 'center' } },
                { accessorKey: 'totalAmount', header: 'Historical Total', cell: ({ row }) => formatInr(row.original.totalAmount ?? 0), meta: { align: 'right' } },
                {
                  id: 'use',
                  header: 'Prefill',
                  cell: ({ row }) => (
                    <ErpButton size="sm" roleVariant="secondary" onClick={() => {
                      setEditing({
                        ...blankRule,
                        ruleName: row.original.suggestedName || '',
                        matchPattern: row.original.matchPattern || '',
                        direction: row.original.direction || 'DEBIT',
                        actionType: row.original.actionType || 'EXPENSE',
                        targetCategory: row.original.targetCategory,
                        targetAccountName: row.original.targetAccountName,
                      });
                    }}>Use</ErpButton>
                  ),
                },
              ]}
            />
          </div>
        ) : null}

        {previewResult ? (
          <div className="erp-card p-3 space-y-2 erp-tone-info">
            <div className="font-bold">Preview: {previewResult.matchedRows ?? 0} of {previewResult.totalOpenRows ?? 0} open row(s) matched ({formatInr(previewResult.matchedTotalAmount ?? 0)})</div>
            <ErpDataTable
              data={(previewResult.matches ?? []).map((m, i) => ({ ...m, id: m.transactionId ?? i }))}
              hideCsvButton
              columns={[
                { accessorKey: 'transactionDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.transactionDate) },
                { accessorKey: 'description', header: 'Narration' },
                { accessorKey: 'amount', header: 'Amount', cell: ({ row }) => formatInr(row.original.amount ?? 0), meta: { align: 'right' } },
                { accessorKey: 'matchedRuleName', header: 'Rule' },
                { accessorKey: 'targetSummary', header: 'Target' },
              ]}
            />
          </div>
        ) : null}

        <ErpDataTable
          data={filteredRules.map((r, i) => ({ ...r, id: r.id ?? i }))}
          isLoading={rulesQ.isLoading}
          pageSize={25}
          hideCsvButton
          columns={[
            { accessorKey: 'priority', header: 'Priority', meta: { align: 'center' } },
            { accessorKey: 'ruleName', header: 'Rule Name' },
            { id: 'cond', header: 'Match Condition', cell: ({ row }) => <span className="erp-mono">{describeCondition(row.original)}</span> },
            { id: 'actDesc', header: 'Target Action', cell: ({ row }) => describeTarget(row.original) },
            { accessorKey: 'executionMode', header: 'Mode', cell: ({ row }) => <StatusBadge status={row.original.executionMode ?? 'SUGGEST'} tone={row.original.executionMode === 'AUTO_APPLY' ? 'warning' : 'info'} />, meta: { align: 'center' } },
            { accessorKey: 'hitCount', header: 'Hits', meta: { align: 'center' } },
            { accessorKey: 'active', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.active ? 'ACTIVE' : 'INACTIVE'} tone={row.original.active ? 'success' : 'neutral'} />, meta: { align: 'center' } },
            {
              id: 'actions',
              header: 'Actions',
              cell: ({ row }) => {
                const r = row.original;
                return (
                  <ActionMenu items={[
                    { id: 'ed', label: 'Edit Rule', icon: 'edit', tone: 'primary', onSelect: () => setEditing(r) },
                    ...(selectedImportId ? [{ id: 'prv', label: 'Preview on Statement', icon: 'view' as const, tone: 'info' as const, onSelect: () => previewMut.mutate(r) }] : []),
                    ...(selectedImportId && r.id ? [{ id: 'run', label: 'Run This Rule Now', icon: 'reconcile' as const, tone: 'teal' as const, onSelect: () => setConfirmRunTarget({ ruleId: r.id, label: r.ruleName }) }] : []),
                    { id: 'tog', label: r.active ? 'Deactivate Rule' : 'Activate Rule', icon: r.active ? 'cancel' : 'approve', tone: r.active ? 'warning' : 'success', onSelect: () => toggleActiveMut.mutate(r) },
                    { id: 'del', label: 'Delete Rule', icon: 'delete', tone: 'danger', dividerBefore: true, onSelect: () => setDeleteTarget(r) },
                  ]} />
                );
              },
              meta: { align: 'center' },
            },
          ]}
        />

        <ModalFrame open={Boolean(confirmRunTarget)} size="sm" title="Confirm Rule Execution" icon="reconcile" onClose={() => setConfirmRunTarget(null)}>
          <div className="space-y-3 text-xs">
            <p className="m-0">Run <strong>{confirmRunTarget?.label}</strong> on the currently selected statement?</p>
            <div className="flex justify-end gap-2">
              <ErpButton roleVariant="ghost" onClick={() => setConfirmRunTarget(null)}>Cancel</ErpButton>
              <ErpButton roleVariant="save" disabled={runRuleMut.isPending} onClick={() => runRuleMut.mutate(confirmRunTarget?.ruleId)}>Confirm &amp; Run</ErpButton>
            </div>
          </div>
        </ModalFrame>

        <ModalFrame open={Boolean(deleteTarget)} size="sm" title="Delete Smart Rule?" icon="warning" onClose={() => setDeleteTarget(null)}>
          <div className="space-y-3 text-xs">
            <p className="m-0">Permanently delete rule <strong>{deleteTarget?.ruleName}</strong>?</p>
            <div className="flex justify-end gap-2">
              <ErpButton roleVariant="ghost" onClick={() => setDeleteTarget(null)}>Cancel</ErpButton>
              <ErpButton roleVariant="delete" disabled={deleteMut.isPending} onClick={() => { if (deleteTarget?.id) deleteMut.mutate(deleteTarget.id); }}>Confirm Delete</ErpButton>
            </div>
          </div>
        </ModalFrame>
      </div>
    </ModalFrame>
  );
}

export function QuickBankEntryModal({
  tx,
  kind,
  actor,
  batchAccountName,
  onClose,
  onSaved,
}: {
  tx: BankTransactionDto | null;
  kind: 'BANK' | 'CONTRA' | 'ADVANCE' | null;
  actor: string;
  batchAccountName?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { pushToast } = useToast();
  const { getSetting, isFlagEnabled } = useSettings();
  const payModesQ = useLookupValues('PAYMENT_MODE');
  const bankAcctsQ = useLookupValues('BANK_ACCOUNT');

  const isCredit = Number(tx?.credit ?? 0) > 0;
  const promptRuleEnabled = isFlagEnabled('module.bankRules.enabled', true) && isFlagEnabled('module.bankRules.promptSaveOnAction', true);

  const [accountName, setAccountName] = useState('');
  const [paymentMode, setPaymentMode] = useState('');
  const [entryPurpose, setEntryPurpose] = useState('General Bank Deposit/Withdrawal');
  const [contraAccountName, setContraAccountName] = useState('');
  const [partyId, setPartyId] = useState('');
  const [partySearch, setPartySearch] = useState('');
  const [notes, setNotes] = useState('');
  const [rememberRule, setRememberRule] = useState(false);

  const defaultBank = batchAccountName || bankAcctsQ.data?.[0] || getSetting('payment.bankName', '') || 'Cash / General';
  const defaultMode = payModesQ.data?.[0] || 'NEFT';

  // Reset form state on every new transaction / modal open (fixes stale React state bug)
  useEffect(() => {
    if (!tx || !kind) return;
    setAccountName(defaultBank);
    setPaymentMode(tx.channel && (payModesQ.data ?? []).includes(tx.channel) ? tx.channel : defaultMode);
    setEntryPurpose(kind === 'CONTRA' ? 'Contra Transfer' : isCredit ? 'General Bank Deposit' : 'General Bank Withdrawal');
    setContraAccountName('');
    setPartyId('');
    setPartySearch('');
    setNotes(
      kind === 'ADVANCE'
        ? `${isCredit ? 'Advance received from customer: ' : 'Advance paid to supplier: '}${tx.description ?? ''}`
        : (tx.description ?? '')
    );
    setRememberRule(false);
  }, [tx, kind, isCredit, defaultBank, defaultMode, payModesQ.data]);

  const partiesQ = useQuery({
    queryKey: ['bank', 'rule-parties'],
    enabled: Boolean(tx && kind === 'ADVANCE'),
    queryFn: async ({ signal }) => {
      const res = await apiRequest<BankRulePartyOptionDto[]>('/api/bank-statements/rules/parties', { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const filteredParties = useMemo(() => {
    const all = partiesQ.data ?? [];
    const want = isCredit ? 'CUSTOMER' : 'SUPPLIER';
    const typed = all.filter((p) => (p.partyType ?? '').toUpperCase().includes(want));
    const base = typed.length > 0 ? typed : all;
    const q = partySearch.trim().toLowerCase();
    return q ? base.filter((p) => p.name.toLowerCase().includes(q)) : base;
  }, [partiesQ.data, isCredit, partySearch]);

  // Narration auto-match for Advance party
  useEffect(() => {
    if (kind !== 'ADVANCE' || !tx || partyId || filteredParties.length === 0) return;
    const hay = `${tx.description ?? ''} ${tx.reference ?? ''}`.toUpperCase();
    const hit = filteredParties.find((p) => p.name.trim().length >= 4 && hay.includes(p.name.trim().toUpperCase()));
    if (hit) setPartyId(String(hit.id));
  }, [kind, tx, partyId, filteredParties]);

  const isContraMode = kind === 'CONTRA' || (kind === 'BANK' && entryPurpose === 'Contra Transfer');

  const mut = useMutation({
    mutationFn: async () => {
      if (!tx) throw new Error('No transaction selected');
      if (isContraMode && !contraAccountName.trim()) {
        throw new Error(`Select or enter the ${isCredit ? 'From' : 'To'} Bank / Cash account.`);
      }
      if (kind === 'ADVANCE' && !partyId) {
        throw new Error(`Select a ${isCredit ? 'Customer' : 'Supplier'} first.`);
      }
      const selectedParty = filteredParties.find((p) => String(p.id) === partyId);
      const resolvedCategory = isContraMode
        ? 'Contra Transfer'
        : kind === 'ADVANCE'
          ? (isCredit ? 'Customer Advance' : 'Supplier Advance')
          : entryPurpose;
      const finalNotes = kind === 'ADVANCE' && selectedParty
        ? `${selectedParty.name} • ${notes || tx.description || ''}`
        : (notes || tx.description || '');
      return apiRequest(`/api/bank-statements/transactions/${tx.id}/bank-entry`, {
        method: 'POST',
        body: {
          accountName: accountName || defaultBank,
          paymentMode: paymentMode || defaultMode,
          notes: finalNotes,
          user: actor,
          category: resolvedCategory,
          partyId: kind === 'ADVANCE' && partyId ? Number(partyId) : undefined,
          contraAccountName: isContraMode ? contraAccountName.trim() : undefined,
          saveRule: kind !== 'ADVANCE' && promptRuleEnabled ? rememberRule : false,
        },
      });
    },
    onSuccess: (res) => {
      const staged = Boolean(res.staged || isPendingApprovalResponse(res.data));
      pushToast({
        tone: staged ? 'warning' : 'success',
        title: staged ? 'Sent for Maker/Checker Approval' : `${isContraMode ? 'Contra Transfer' : kind === 'ADVANCE' ? (isCredit ? 'Customer Advance' : 'Supplier Advance') : 'Bank Entry'} Posted`,
      });
      onSaved();
      onClose();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Post Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  if (!tx || !kind) return null;
  const title = isContraMode ? 'Quick Contra Transfer / Bank Entry' : kind === 'ADVANCE' ? (isCredit ? 'Record Customer Advance Receipt' : 'Record Supplier Advance Payment') : 'Quick Move to Bank Entry';
  const payModes = payModesQ.data && payModesQ.data.length > 0 ? payModesQ.data : ['NEFT', 'RTGS', 'IMPS', 'UPI', 'CHQ', 'CASH'];
  const bankAccts = bankAcctsQ.data ?? [];
  const contraOptions = Array.from(new Set(['Cash in Hand', ...bankAccts.filter((b) => b !== accountName)]));

  return (
    <ModalFrame open size="md" title={title} subtitle={`#${tx.sourceRowNumber ?? tx.id} • ${formatInr(Number(tx.credit || tx.debit || 0))}`} icon="bank" onClose={onClose}>
      <form className="space-y-3 text-xs" onSubmit={(e: FormEvent) => { e.preventDefault(); mut.mutate(); }}>
        <KpiCardRow items={[
          { id: 'am', label: kind === 'ADVANCE' ? (isCredit ? 'Advance Received' : 'Advance Paid') : (isCredit ? 'Credit Deposit' : 'Debit Withdrawal'), value: formatInr(Number(tx.credit || tx.debit || 0)), icon: 'amount', tone: isCredit ? 'success' : 'danger' },
          { id: 'ch', label: 'Channel', value: tx.channel || 'BANK', icon: 'transfer', tone: 'indigo' },
          { id: 'rf', label: 'Ref / UTR', value: tx.reference || `#${tx.sourceRowNumber ?? tx.id}`, icon: 'bank', tone: 'primary' },
        ]} />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FormField label="Account Name" htmlFor="qb-ac">
            {bankAccts.length > 0 ? (
              <ErpSelect id="qb-ac" value={accountName} onChange={(e) => setAccountName(e.target.value)}>
                {Array.from(new Set([...bankAccts, accountName].filter(Boolean))).map((b) => <option key={b} value={b}>{b}</option>)}
              </ErpSelect>
            ) : (
              <ErpInput id="qb-ac" value={accountName} onChange={(e) => setAccountName(e.target.value)} />
            )}
          </FormField>
          <FormField label="Payment Mode" htmlFor="qb-md">
            <ErpSelect id="qb-md" value={paymentMode} onChange={(e) => setPaymentMode(e.target.value)}>
              {Array.from(new Set([...payModes, paymentMode].filter(Boolean))).map((m) => <option key={m} value={m}>{m}</option>)}
            </ErpSelect>
          </FormField>
          {kind === 'BANK' ? (
            <div className="sm:col-span-2">
              <FormField label="Entry Purpose" htmlFor="qb-purp">
                <ErpSelect id="qb-purp" value={entryPurpose} onChange={(e) => setEntryPurpose(e.target.value)}>
                  <option value={isCredit ? 'General Bank Deposit' : 'General Bank Withdrawal'}>{isCredit ? 'General Bank Deposit' : 'General Bank Withdrawal'}</option>
                  <option value="Contra Transfer">Internal Transfer (Contra)</option>
                  <option value="Owner Capital / Drawings">Owner Capital / Drawings</option>
                  <option value="Loan EMI / Bank Finance">Loan EMI / Bank Finance</option>
                </ErpSelect>
              </FormField>
            </div>
          ) : null}
          {isContraMode ? (
            <div className="sm:col-span-2">
              <FormField label={isCredit ? 'From Bank / Cash' : 'To Bank / Cash'} required htmlFor="qb-ct">
                {contraOptions.length > 0 ? (
                  <ErpSelect id="qb-ct" value={contraAccountName} onChange={(e) => setContraAccountName(e.target.value)}>
                    <option value="">Select Bank / Cash Account...</option>
                    {contraOptions.map((c) => <option key={c} value={c}>{c}</option>)}
                  </ErpSelect>
                ) : (
                  <ErpInput id="qb-ct" value={contraAccountName} onChange={(e) => setContraAccountName(e.target.value)} />
                )}
              </FormField>
            </div>
          ) : null}
          {kind === 'ADVANCE' ? (
            <>
              <FormField label={`Search ${isCredit ? 'Customer' : 'Supplier'}`} htmlFor="qb-ps">
                <ErpInput id="qb-ps" placeholder="Type name to filter..." value={partySearch} onChange={(e) => setPartySearch(e.target.value)} />
              </FormField>
              <FormField label={isCredit ? 'Customer' : 'Supplier'} required htmlFor="qb-pt">
                <ErpSelect id="qb-pt" value={partyId} onChange={(e) => setPartyId(e.target.value)}>
                  <option value="">Select {isCredit ? 'Customer' : 'Supplier'}...</option>
                  {filteredParties.map((p) => <option key={p.id} value={String(p.id)}>{p.name} ({p.partyType})</option>)}
                </ErpSelect>
              </FormField>
              {!partiesQ.isLoading && filteredParties.length === 0 ? (
                <div className="sm:col-span-2 erp-card p-2 erp-tone-warning">
                  No active {isCredit ? 'Customer' : 'Supplier'} found matching search.
                </div>
              ) : null}
            </>
          ) : null}
        </div>
        <FormField label="Notes" htmlFor="qb-nt"><ErpTextarea id="qb-nt" value={notes} onChange={(e) => setNotes(e.target.value)} /></FormField>
        {kind !== 'ADVANCE' && promptRuleEnabled ? (
          <ErpToggleSwitch checked={rememberRule} onChange={setRememberRule} label="Remember rule for future statements" tone="primary" />
        ) : null}
        <div className="flex justify-end gap-2">
          <ErpButton roleVariant="ghost" onClick={onClose}>Cancel</ErpButton>
          <ErpButton type="submit" roleVariant="save" disabled={mut.isPending}>
            {kind === 'ADVANCE' ? 'Save Advance & Match' : 'Save & Reconcile'}
          </ErpButton>
        </div>
      </form>
    </ModalFrame>
  );
}

export function LinkedRecordsModal({
  txId,
  financeId,
  docType,
  docId,
  docNo,
  bankRef,
  bankAmount,
  postingDate,
  entryTitle,
  reconciliationLabel,
  onClose,
}: {
  txId: number | null;
  financeId?: number | null;
  docType?: string;
  docId?: number | null;
  docNo?: string;
  bankRef?: string;
  bankAmount?: number;
  postingDate?: string;
  entryTitle?: string;
  reconciliationLabel?: string;
  onClose: () => void;
}) {
  const { openDeepLink } = useDeepLink();
  const hasTarget = Boolean(txId || financeId || docId || (docNo && docNo.trim()));
  const linkageQ = useQuery({
    queryKey: ['bank', 'linkage', txId, financeId ?? null, docType ?? '', docId ?? null, docNo ?? ''],
    enabled: hasTarget,
    queryFn: async ({ signal }) => {
      const sp = new URLSearchParams();
      if (txId) sp.set('transactionId', String(txId));
      if (financeId) sp.set('financeId', String(financeId));
      if (docType) sp.set('type', docType);
      if (docId) sp.set('id', String(docId));
      if (docNo && docNo.trim()) sp.set('docNo', docNo.trim());
      return (await apiRequest<BankDocumentLinkageDto>(`/api/bank-statements/linkage?${sp.toString()}`, { signal })).data ?? null;
    },
  });

  const rows = linkageQ.data?.linkages ?? [];
  const totalAllocated = rows.reduce((s, r) => s + Number(r.allocatedAmount ?? 0), 0);
  const diff = bankAmount !== undefined ? bankAmount - totalAllocated : 0;

  const kpiItems = entryTitle
    ? [
        { id: 'ln-ref', label: 'Voucher Ref', value: bankRef || linkageQ.data?.queryRef || `#${txId ?? financeId ?? docId ?? ''}`, icon: 'bank' as const, tone: 'indigo' as const },
        { id: 'ln-dt', label: 'Posting Date', value: postingDate ? formatBusinessDate(postingDate) : '—', icon: 'calendar' as const, tone: 'purple' as const },
        { id: 'ln-cnt', label: 'Linked Count', value: String(rows.length), icon: 'link' as const, tone: 'primary' as const },
        { id: 'ln-amt', label: 'Entry Amount', value: formatInr(bankAmount ?? totalAllocated), icon: 'amount' as const, tone: 'success' as const },
        { id: 'ln-st', label: 'Reconciliation', value: reconciliationLabel || (rows.length > 0 ? 'MATCHED' : 'UNMATCHED'), icon: 'reconcile' as const, tone: (reconciliationLabel === 'RECONCILED' || rows.length > 0 ? 'success' : 'warning') as 'success' | 'warning' },
      ]
    : [
        { id: 'ln-ref', label: 'Bank Ref', value: bankRef || linkageQ.data?.queryRef || `#${txId ?? financeId ?? docId ?? ''}`, icon: 'bank' as const, tone: 'indigo' as const },
        { id: 'ln-cnt', label: 'Linked Count', value: String(rows.length), icon: 'link' as const, tone: 'primary' as const },
        { id: 'ln-tot', label: 'Allocated Total', value: formatInr(totalAllocated), icon: 'amount' as const, tone: 'success' as const },
        { id: 'ln-df', label: 'Difference', value: formatInr(diff), icon: 'reconcile' as const, tone: (Math.abs(diff) <= 0.01 ? 'success' : 'warning') as 'success' | 'warning' },
      ];

  return (
    <ModalFrame
      open={hasTarget}
      size="xl"
      title={entryTitle ? `Linked Transactions - ${entryTitle}` : 'Linked Transactions'}
      subtitle={entryTitle ? 'View and navigate to all ERP & Finance records linked to this bank entry/expense.' : (bankRef || docNo || `Tx #${txId ?? financeId ?? ''}`)}
      icon="link"
      onClose={onClose}
    >
      <div className="space-y-3 text-xs">
        <KpiCardRow items={kpiItems} />
        {linkageQ.isError ? (
          <div className="erp-card p-3 erp-tone-danger flex items-center justify-between gap-2">
            <span>Unable to load linked records: {linkageQ.error instanceof Error ? linkageQ.error.message : 'Request failed (check BANK_EXPENSE.VIEW permission).'}</span>
            <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void linkageQ.refetch()}>Retry</ErpButton>
          </div>
        ) : null}
        <ErpDataTable
          data={rows.map((l, i) => ({ ...l, id: i }))}
          isLoading={linkageQ.isLoading}
          hideCsvButton
          columns={[
            { id: 'cat', header: 'Category', cell: ({ row }) => <StatusBadge status={row.original.financeVoucherNo ? 'Bank Voucher' : row.original.paymentReference ? 'Payment Reference' : 'ERP Document'} tone="info" /> },
            {
              id: 'doc',
              header: 'Document / Voucher No',
              cell: ({ row }) => {
                const ref = row.original.documentNo || row.original.financeVoucherNo || row.original.paymentReference;
                return ref ? (
                  <ErpButton size="sm" roleVariant="ghost" onClick={() => { openDeepLink({ moduleKey: row.original.targetType, reference: ref, source: 'Linked Transactions' }); onClose(); }}>
                    <span className="erp-mono erp-fg-primary font-bold">{ref}</span>
                  </ErpButton>
                ) : '—';
              },
            },
            { accessorKey: 'targetType', header: 'Transaction Type', cell: ({ row }) => <StatusBadge status={row.original.targetType || row.original.financeVoucherType || 'LINKED'} tone="indigo" /> },
            { accessorKey: 'allocatedAmount', header: 'Amount', cell: ({ row }) => <span className="erp-mono font-bold erp-fg-success">{formatInr(row.original.allocatedAmount ?? 0)}</span>, meta: { align: 'right' } },
            {
              id: 'act',
              header: 'Action',
              cell: ({ row }) => {
                const t = (row.original.targetType ?? '').toUpperCase();
                const ref = row.original.documentNo || row.original.financeVoucherNo || '';
                const label = t.includes('SALE') ? 'View Sale' : t.includes('PURCH') ? 'View Purchase' : t.includes('RECON') ? 'View Recon' : t.includes('EXP') ? 'View Expense' : t.includes('BANK') ? 'View Bank Entry' : 'View';
                return (
                  <ErpButton size="sm" roleVariant="secondary" icon="view" disabled={!ref} onClick={() => { openDeepLink({ moduleKey: row.original.targetType, reference: ref, source: 'Linked Transactions' }); onClose(); }}>
                    {label}
                  </ErpButton>
                );
              },
              meta: { align: 'center' },
            },
          ]}
          emptyMessage="No linked ERP records returned."
        />
        <div className="flex items-center justify-between text-xs erp-fg-neutral">
          <span>{rows.length} linked record{rows.length === 1 ? '' : 's'} found • Click View to navigate directly to the linked transaction.</span>
          <ErpButton size="sm" roleVariant="ghost" onClick={onClose}>Close</ErpButton>
        </div>
      </div>
    </ModalFrame>
  );
}

interface GlAccountRow {
  accountCode?: string;
  accountName?: string;
  accountSubtype?: string;
}

export function GlMappingModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { pushToast } = useToast();
  const [editGlMap, setEditGlMap] = useState<BankGlMappingDto | null>(null);

  const glMapsQ = useQuery({
    queryKey: ['bank', 'gl-mappings'],
    enabled: open,
    queryFn: async ({ signal }) => {
      const res = await apiRequest<BankGlMappingDto[]>('/api/bank-statements/gl-mappings', { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const glAccountsQ = useQuery({
    queryKey: ['accounting', 'accounts', 'bank-102x'],
    enabled: open,
    queryFn: async ({ signal }) => {
      const res = await apiRequest<GlAccountRow[]>('/api/accounting/accounts', { signal });
      const rows = Array.isArray(res.data) ? res.data : [];
      return rows.filter((a) => String(a.accountCode ?? '').startsWith('102') || String(a.accountSubtype ?? '').toUpperCase() === 'BANK');
    },
  });

  const saveMut = useMutation({
    mutationFn: async (g: BankGlMappingDto) =>
      apiRequest('/api/bank-statements/gl-mappings', {
        method: 'PUT',
        body: { bankAccountKey: g.bankAccountKey, glAccountCode: g.glAccountCode },
      }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'GL Mapping Updated' });
      setEditGlMap(null);
      void glMapsQ.refetch();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'GL Mapping Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const bankGlOptions = glAccountsQ.data ?? [];

  return (
    <ModalFrame
      open={open}
      size="lg"
      title="Bank Statement GL Sub-Account Mapping (102x)"
      subtitle="Each bank account resolves to an isolated 102x Bank Asset GL ledger for 3-way BRS."
      icon="ledger"
      onClose={() => { setEditGlMap(null); onClose(); }}
    >
      <div className="space-y-3 text-xs">
        <div className="flex justify-end gap-2">
          <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void glMapsQ.refetch()}>Refresh Mappings</ErpButton>
        </div>
        {editGlMap ? (
          <form className="erp-card p-3 grid grid-cols-1 sm:grid-cols-3 gap-2" onSubmit={(e: FormEvent) => { e.preventDefault(); saveMut.mutate(editGlMap); }}>
            <FormField label="Account Key" htmlFor="gm-k"><ErpInput id="gm-k" readOnly value={editGlMap.bankAccountKey} /></FormField>
            <FormField label="GL Account Code (102x / BANK)" required htmlFor="gm-c">
              {bankGlOptions.length > 0 ? (
                <ErpSelect id="gm-c" value={editGlMap.glAccountCode ?? ''} onChange={(e) => setEditGlMap({ ...editGlMap, glAccountCode: e.target.value })}>
                  <option value="">Select Bank Asset Ledger...</option>
                  {bankGlOptions.map((a) => (
                    <option key={a.accountCode} value={a.accountCode ?? ''}>{a.accountCode} — {a.accountName}</option>
                  ))}
                </ErpSelect>
              ) : (
                <ErpInput id="gm-c" value={editGlMap.glAccountCode ?? ''} onChange={(e) => setEditGlMap({ ...editGlMap, glAccountCode: e.target.value })} />
              )}
            </FormField>
            <div className="flex items-end gap-2">
              <ErpButton type="submit" size="sm" roleVariant="save" disabled={saveMut.isPending}>Save Mapping</ErpButton>
              <ErpButton type="button" size="sm" roleVariant="ghost" onClick={() => setEditGlMap(null)}>Cancel</ErpButton>
            </div>
          </form>
        ) : null}
        <ErpDataTable
          data={(glMapsQ.data ?? []).map((g, i) => ({ ...g, id: g.id ?? i }))}
          isLoading={glMapsQ.isLoading}
          hideCsvButton
          onRowClick={(g) => setEditGlMap(g)}
          columns={[
            { accessorKey: 'bankAccountKey', header: 'Account Key' },
            { accessorKey: 'bankName', header: 'Bank Name' },
            { accessorKey: 'accountNumber', header: 'Account No.' },
            { accessorKey: 'glAccountCode', header: 'GL Code' },
            { accessorKey: 'glAccountName', header: 'GL Ledger Name' },
            { accessorKey: 'currentBalance', header: 'GL Balance', cell: ({ row }) => <span className="erp-mono erp-fg-info font-bold">{formatInr(row.original.currentBalance ?? 0)}</span>, meta: { align: 'right' } },
            { id: 'ed', header: 'Action', cell: ({ row }) => <ErpButton size="sm" roleVariant="edit" onClick={() => setEditGlMap(row.original)}>Edit</ErpButton>, meta: { align: 'center' } },
          ]}
        />
      </div>
    </ModalFrame>
  );
}
