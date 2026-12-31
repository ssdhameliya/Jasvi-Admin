import { useMemo, useState, type FormEvent } from 'react';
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
import { useDeepLink } from '../../../core/navigation/deepLinkRouter';

export function SourceEvidenceModal({
  open,
  importId,
  onClose,
}: {
  open: boolean;
  importId: string;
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
    <ModalFrame open={open} size="xl" title="Imported Statement Source Evidence" subtitle={sourceQ.data?.fileName} icon="folder" onClose={onClose}>
      <div className="space-y-3 text-xs">
        <div className="erp-card p-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="erp-fg-neutral">Source File</div>
            <div className="font-bold">{sourceQ.data?.fileName || '—'}</div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div>
              <div className="erp-fg-neutral">SHA-256 Fingerprint</div>
              <div className="erp-mono font-semibold break-all">{sourceQ.data?.fingerprint || '—'}</div>
            </div>
            {sourceQ.data?.fingerprint ? (
              <ErpButton size="sm" roleVariant="secondary" icon="duplicate" onClick={() => { void navigator.clipboard?.writeText(sourceQ.data?.fingerprint ?? ''); pushToast({ tone: 'success', title: 'SHA-256 Copied' }); }}>
                Copy Hash
              </ErpButton>
            ) : null}
          </div>
        </div>
        <ErpDataTable
          data={lines.slice(0, 500).map((line, i) => ({ id: i + 1, lineNo: i + 1, content: line }))}
          isLoading={sourceQ.isLoading}
          pageSize={25}
          columns={[
            { accessorKey: 'lineNo', header: '#', cell: ({ row }) => <span className="erp-mono">{row.original.lineNo}</span> },
            { accessorKey: 'content', header: 'Raw Source Line', cell: ({ row }) => <span className="erp-mono break-all">{row.original.content}</span> },
          ]}
          emptyMessage="No source CSV evidence returned."
        />
      </div>
    </ModalFrame>
  );
}

export function AutoMatchSuggestionsModal({
  open,
  baseScope,
  actor,
  onClose,
  onApplied,
}: {
  open: boolean;
  baseScope: string;
  actor: string;
  onClose: () => void;
  onApplied: () => void;
}) {
  const { pushToast } = useToast();
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  const previewQ = useQuery({
    queryKey: ['bank', 'auto-match', baseScope],
    enabled: open,
    queryFn: async ({ signal }) => (await apiRequest<BankAutoMatchPreviewDto>(`${baseScope}/auto-match/preview`, { signal })).data ?? null,
  });

  const rows = useMemo(() => previewQ.data?.suggestions ?? [], [previewQ.data]);

  const applyMut = useMutation({
    mutationFn: async () => {
      const picks = rows.filter((s) => selectedIds.includes(s.tx.id));
      let applied = 0;
      for (const s of picks) {
        if (s.ruleId) {
          await apiRequest(`/api/bank-statements/transactions/${s.tx.id}/rules/${s.ruleId}/apply?user=${encodeURIComponent(actor)}`, { method: 'POST' });
          applied++;
        } else if (s.candidate?.id) {
          await apiRequest(`/api/bank-statements/transactions/${s.tx.id}/match`, {
            method: 'POST',
            body: {
              user: actor,
              allocations: [{ targetType: s.candidate.type, targetId: s.candidate.id, amount: Number(s.tx.credit || s.tx.debit || s.candidate.outstanding || 0) }],
            },
          });
          applied++;
        }
      }
      return applied;
    },
    onSuccess: (count) => {
      pushToast({ tone: 'success', title: 'Auto-Match Applied', body: `${count} suggestion(s) reconciled.` });
      setSelectedIds([]);
      onApplied();
      void previewQ.refetch();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Auto-Match Error', body: err instanceof Error ? err.message : 'Error' }),
  });

  const toggle = (id: number) => setSelectedIds((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const selectAllEligible = () => setSelectedIds(rows.filter((r) => r.autoSelectable !== false).map((r) => r.tx.id));

  return (
    <ModalFrame open={open} size="xl" title="Auto Match & Smart Suggestions" icon="ai" onClose={onClose}>
      <div className="space-y-3 text-xs">
        <KpiCardRow items={[
          { id: 'sc', label: 'Scanned Open', value: String(previewQ.data?.scannedOpenCount ?? 0), icon: 'search', tone: 'primary' },
          { id: 'el', label: 'Eligible Matches', value: String(previewQ.data?.eligibleCount ?? 0), icon: 'approve', tone: 'success' },
          { id: 'vl', label: 'Eligible Amount', value: formatInr(previewQ.data?.eligibleTotalAmount ?? 0), icon: 'amount', tone: 'teal' },
          { id: 'pk', label: 'Selected', value: String(selectedIds.length), icon: 'reconcile', tone: 'purple' },
        ]} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-2">
            <ErpButton size="sm" roleVariant="secondary" onClick={selectAllEligible}>Select Eligible</ErpButton>
            <ErpButton size="sm" roleVariant="ghost" onClick={() => setSelectedIds([])}>Clear</ErpButton>
            <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void previewQ.refetch()}>Rescan</ErpButton>
          </div>
          <ErpButton size="sm" roleVariant="save" icon="approve" disabled={selectedIds.length === 0 || applyMut.isPending} onClick={() => applyMut.mutate()}>
            Apply Selected ({selectedIds.length})
          </ErpButton>
        </div>
        <ErpDataTable
          data={rows.map((r) => ({ ...r, id: r.tx.id }))}
          isLoading={previewQ.isLoading}
          columns={[
            {
              id: 'pick',
              header: 'Pick',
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
            { id: 'date', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.tx.transactionDate) },
            { id: 'desc', header: 'Bank Narration', cell: ({ row }) => row.original.tx.description || '—' },
            { id: 'amt', header: 'Amount', cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(Number(row.original.tx.credit || row.original.tx.debit || 0))}</span>, meta: { align: 'right' } },
            { accessorKey: 'kind', header: 'Kind', cell: ({ row }) => <StatusBadge status={row.original.kind ?? 'MATCH'} tone="indigo" />, meta: { align: 'center' } },
            { id: 'target', header: 'Suggested Target', cell: ({ row }) => row.original.ruleName || row.original.candidate?.documentNo || row.original.contraAccountName || '—' },
            { accessorKey: 'confidence', header: 'Confidence', cell: ({ row }) => <span className="erp-mono font-bold">{Math.round(Number(row.original.confidence ?? 0))}%</span>, meta: { align: 'center' } },
            { accessorKey: 'reasonSummary', header: 'Reason' },
          ]}
          emptyMessage="No auto-match suggestions available for the current scope."
        />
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
  const [editing, setEditing] = useState<BankRuleDto | null>(null);
  const [previewResult, setPreviewResult] = useState<BankRulePreviewResult | null>(null);
  const [showDiscover, setShowDiscover] = useState(false);

  const blankRule: BankRuleDto = {
    ruleName: '',
    matchField: 'NARRATION',
    matchOperator: 'CONTAINS',
    matchPattern: '',
    direction: 'BOTH',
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

  const discoverQ = useQuery({
    queryKey: ['bank', 'rules', 'suggestions'],
    enabled: open && showDiscover,
    queryFn: async ({ signal }) => {
      const res = await apiRequest<BankRuleSuggestionDto[]>('/api/bank-statements/rules/suggestions', { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const saveMut = useMutation({
    mutationFn: async (r: BankRuleDto) =>
      apiRequest(r.id ? `/api/bank-statements/rules/${r.id}` : '/api/bank-statements/rules', {
        method: r.id ? 'PUT' : 'POST',
        body: r,
      }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: form.id ? 'Rule Updated' : 'Rule Created' });
      setEditing(null);
      void qc.invalidateQueries({ queryKey: ['bank', 'rules'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Rule Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const previewMut = useMutation({
    mutationFn: async () =>
      (await apiRequest<BankRulePreviewResult>(`/api/bank-statements/imports/${selectedImportId}/rules/preview`, {
        method: 'POST',
        body: editing?.matchPattern ? editing : null,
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
      pushToast({ tone: 'success', title: 'Rules Executed', body: res?.message ?? `Suggested: ${res?.suggestedCount ?? 0} • Auto-applied: ${res?.autoAppliedCount ?? 0}` });
      onChanged();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Run Rules Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const deleteMut = useMutation({
    mutationFn: async (id: number) => apiRequest(`/api/bank-statements/rules/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      pushToast({ tone: 'info', title: 'Rule Deleted' });
      void qc.invalidateQueries({ queryKey: ['bank', 'rules'] });
    },
  });

  const rules = rulesQ.data ?? [];

  return (
    <ModalFrame open={open} size="xl" title="Smart Narration Auto-Rules Manager" icon="settings" onClose={onClose}>
      <div className="space-y-3 text-xs">
        <KpiCardRow items={[
          { id: 'rt', label: 'Total Rules', value: String(rules.length), icon: 'settings', tone: 'primary' },
          { id: 'ra', label: 'Active', value: String(rules.filter((r) => r.active).length), icon: 'approve', tone: 'success' },
          { id: 'rh', label: 'Total Hits', value: String(rules.reduce((s, r) => s + Number(r.hitCount ?? 0), 0)), icon: 'activity', tone: 'indigo' },
        ]} />

        <div className="flex flex-wrap gap-2 justify-end">
          <ErpButton size="sm" roleVariant="secondary" icon="ai" onClick={() => setShowDiscover((p) => !p)}>
            {showDiscover ? 'Hide Discovered Patterns' : 'Discover from History'}
          </ErpButton>
          {selectedImportId ? (
            <>
              <ErpButton size="sm" roleVariant="secondary" icon="view" onClick={() => previewMut.mutate()}>Preview on Statement</ErpButton>
              <ErpButton size="sm" roleVariant="primary" icon="refresh" onClick={() => runRuleMut.mutate(undefined)}>Run All Active Rules</ErpButton>
            </>
          ) : null}
        </div>

        <form className="erp-card p-3 space-y-2" onSubmit={(e: FormEvent) => { e.preventDefault(); saveMut.mutate(form); }}>
          <div className="font-bold erp-fg-indigo">{form.id ? `Editing Rule #${form.id}` : 'Create New Smart Rule'}</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            <FormField label="Rule Name" required htmlFor="sr-n"><ErpInput id="sr-n" value={form.ruleName} onChange={(e) => setForm({ ruleName: e.target.value })} /></FormField>
            <FormField label="Match Field" htmlFor="sr-f">
              <ErpSelect id="sr-f" value={form.matchField ?? 'NARRATION'} onChange={(e) => setForm({ matchField: e.target.value })}>
                <option value="NARRATION">NARRATION</option>
                <option value="REFERENCE">REFERENCE</option>
                <option value="BOTH">BOTH</option>
              </ErpSelect>
            </FormField>
            <FormField label="Operator" htmlFor="sr-o">
              <ErpSelect id="sr-o" value={form.matchOperator ?? 'CONTAINS'} onChange={(e) => setForm({ matchOperator: e.target.value })}>
                <option value="CONTAINS">CONTAINS</option>
                <option value="STARTS_WITH">STARTS_WITH</option>
                <option value="EXACT">EXACT</option>
                <option value="REGEX">REGEX</option>
              </ErpSelect>
            </FormField>
            <FormField label="Match Pattern" required htmlFor="sr-p"><ErpInput id="sr-p" value={form.matchPattern} onChange={(e) => setForm({ matchPattern: e.target.value })} /></FormField>
            <FormField label="Direction" htmlFor="sr-d">
              <ErpSelect id="sr-d" value={form.direction ?? 'BOTH'} onChange={(e) => setForm({ direction: e.target.value })}>
                <option value="BOTH">BOTH</option>
                <option value="DEBIT">DEBIT</option>
                <option value="CREDIT">CREDIT</option>
              </ErpSelect>
            </FormField>
            <FormField label="Action Type" htmlFor="sr-a">
              <ErpSelect id="sr-a" value={form.actionType} onChange={(e) => setForm({ actionType: e.target.value })}>
                {['EXPENSE', 'BANK_ENTRY', 'MATCH_PARTY_FIFO', 'CONTRA', 'IGNORE'].map((a) => <option key={a} value={a}>{a}</option>)}
              </ErpSelect>
            </FormField>
            <FormField label="Execution Mode" htmlFor="sr-m">
              <ErpSelect id="sr-m" value={form.executionMode ?? 'SUGGEST'} onChange={(e) => setForm({ executionMode: e.target.value })}>
                <option value="SUGGEST">SUGGEST</option>
                <option value="AUTO">AUTO</option>
              </ErpSelect>
            </FormField>
            <FormField label="Priority" htmlFor="sr-pr"><ErpInput id="sr-pr" type="number" value={String(form.priority ?? 100)} onChange={(e) => setForm({ priority: Number(e.target.value) || 100 })} /></FormField>
            <FormField label="Target Category" htmlFor="sr-tc"><ErpInput id="sr-tc" value={form.targetCategory ?? ''} onChange={(e) => setForm({ targetCategory: e.target.value })} /></FormField>
            <FormField label="Target Account" htmlFor="sr-ta"><ErpInput id="sr-ta" value={form.targetAccountName ?? ''} onChange={(e) => setForm({ targetAccountName: e.target.value })} /></FormField>
            <FormField label="Payment Mode" htmlFor="sr-pm"><ErpInput id="sr-pm" value={form.targetPaymentMode ?? ''} onChange={(e) => setForm({ targetPaymentMode: e.target.value })} /></FormField>
            <FormField label="Channel Filter" htmlFor="sr-cf"><ErpInput id="sr-cf" placeholder="UPI / NEFT / IMPS..." value={form.channelFilter ?? ''} onChange={(e) => setForm({ channelFilter: e.target.value })} /></FormField>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <ErpToggleSwitch checked={form.active !== false} onChange={(v) => setForm({ active: v })} label="Rule Active" tone="success" />
            <div className="flex gap-2">
              {editing ? <ErpButton type="button" size="sm" roleVariant="ghost" onClick={() => setEditing(null)}>Cancel Edit</ErpButton> : null}
              <ErpButton type="submit" size="sm" roleVariant="save" icon="save">{form.id ? 'Update Rule' : 'Add Rule'}</ErpButton>
            </div>
          </div>
        </form>

        {showDiscover ? (
          <ErpDataTable
            data={(discoverQ.data ?? []).map((s, i) => ({ ...s, id: i }))}
            isLoading={discoverQ.isLoading}
            columns={[
              { accessorKey: 'suggestedName', header: 'Suggested Rule' },
              { accessorKey: 'matchPattern', header: 'Pattern' },
              { accessorKey: 'actionType', header: 'Action' },
              { accessorKey: 'historyCount', header: 'Hits', meta: { align: 'right' } },
              {
                id: 'add',
                header: 'Action',
                cell: ({ row }) => (
                  <ErpButton size="sm" roleVariant="create" onClick={() => {
                    setEditing({
                      ruleName: row.original.suggestedName ?? '',
                      matchPattern: row.original.matchPattern ?? '',
                      direction: row.original.direction ?? 'BOTH',
                      actionType: row.original.actionType ?? 'EXPENSE',
                      targetCategory: row.original.targetCategory ?? '',
                      targetAccountName: row.original.targetAccountName ?? '',
                      executionMode: 'SUGGEST',
                      priority: 100,
                      active: true,
                    });
                    setShowDiscover(false);
                  }}>Use Pattern</ErpButton>
                ),
                meta: { align: 'center' },
              },
            ]}
            emptyMessage="No repeated patterns discovered yet."
          />
        ) : null}

        {previewResult ? (
          <div className="erp-card p-3 space-y-2">
            <div className="font-bold">Preview: {previewResult.matchedRows ?? 0} / {previewResult.totalOpenRows ?? 0} matched ({formatInr(previewResult.matchedTotalAmount ?? 0)})</div>
            <ErpDataTable
              data={(previewResult.matches ?? []).map((m, i) => ({ ...m, id: m.transactionId ?? i }))}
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
          data={rules.map((r, i) => ({ ...r, id: r.id ?? i }))}
          isLoading={rulesQ.isLoading}
          onRowClick={(r) => setEditing(r)}
          columns={[
            { accessorKey: 'priority', header: 'Priority' },
            { accessorKey: 'ruleName', header: 'Rule Name' },
            { accessorKey: 'matchPattern', header: 'Condition' },
            { accessorKey: 'actionType', header: 'Action' },
            { accessorKey: 'executionMode', header: 'Mode' },
            { accessorKey: 'hitCount', header: 'Hits', meta: { align: 'right' } },
            { accessorKey: 'active', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.active ? 'ACTIVE' : 'OFF'} tone={row.original.active ? 'success' : 'neutral'} />, meta: { align: 'center' } },
            {
              id: 'actions',
              header: 'Actions',
              cell: ({ row }) => (
                <ActionMenu items={[
                  { id: 'ed', label: 'Edit Rule', icon: 'edit', tone: 'orange', onSelect: () => setEditing(row.original) },
                  ...(selectedImportId && row.original.id ? [{ id: 'run', label: 'Run This Rule Now', icon: 'refresh' as const, tone: 'info' as const, onSelect: () => runRuleMut.mutate(row.original.id as number) }] : []),
                  ...(row.original.id ? [{ id: 'del', label: 'Delete Rule', icon: 'delete' as const, tone: 'danger' as const, dividerBefore: true, onSelect: () => deleteMut.mutate(row.original.id as number) }] : []),
                ]} />
              ),
              meta: { align: 'center' },
            },
          ]}
        />
      </div>
    </ModalFrame>
  );
}

export function QuickBankEntryModal({
  tx,
  kind,
  actor,
  onClose,
  onSaved,
}: {
  tx: BankTransactionDto | null;
  kind: 'BANK' | 'CONTRA' | 'ADVANCE' | null;
  actor: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { pushToast } = useToast();
  const [accountName, setAccountName] = useState('');
  const [paymentMode, setPaymentMode] = useState('NEFT');
  const [category, setCategory] = useState('');
  const [contraAccountName, setContraAccountName] = useState('');
  const [partyId, setPartyId] = useState('');
  const [notes, setNotes] = useState('');

  const partiesQ = useQuery({
    queryKey: ['bank', 'rule-parties'],
    enabled: Boolean(tx && kind === 'ADVANCE'),
    queryFn: async ({ signal }) => {
      const res = await apiRequest<BankRulePartyOptionDto[]>('/api/bank-statements/rules/parties', { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const mut = useMutation({
    mutationFn: async () => {
      if (!tx) throw new Error('No transaction selected');
      return apiRequest(`/api/bank-statements/transactions/${tx.id}/bank-entry`, {
        method: 'POST',
        body: {
          accountName,
          paymentMode,
          notes: notes || tx.description || '',
          user: actor,
          category: kind === 'CONTRA' ? 'Internal Transfer' : kind === 'ADVANCE' ? 'Advance' : category || undefined,
          partyId: kind === 'ADVANCE' && partyId ? Number(partyId) : undefined,
          contraAccountName: kind === 'CONTRA' ? contraAccountName : undefined,
        },
      });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: `${kind === 'CONTRA' ? 'Contra Transfer' : kind === 'ADVANCE' ? 'Advance' : 'Bank Entry'} Posted` });
      onSaved();
      onClose();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Post Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  if (!tx || !kind) return null;
  const title = kind === 'CONTRA' ? 'Internal Transfer (Contra)' : kind === 'ADVANCE' ? 'Record Customer / Supplier Advance' : 'Quick Bank Entry';

  return (
    <ModalFrame open size="md" title={title} subtitle={`#${tx.sourceRowNumber ?? tx.id} • ${formatInr(Number(tx.credit || tx.debit || 0))}`} icon="bank" onClose={onClose}>
      <form className="space-y-3 text-xs" onSubmit={(e: FormEvent) => { e.preventDefault(); mut.mutate(); }}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FormField label="Account Name" htmlFor="qb-ac"><ErpInput id="qb-ac" value={accountName} onChange={(e) => setAccountName(e.target.value)} /></FormField>
          <FormField label="Payment Mode" htmlFor="qb-md"><ErpInput id="qb-md" value={paymentMode} onChange={(e) => setPaymentMode(e.target.value)} /></FormField>
          {kind === 'BANK' ? <FormField label="Category" htmlFor="qb-cat"><ErpInput id="qb-cat" value={category} onChange={(e) => setCategory(e.target.value)} /></FormField> : null}
          {kind === 'CONTRA' ? <FormField label="Contra Bank Account" required htmlFor="qb-ct"><ErpInput id="qb-ct" value={contraAccountName} onChange={(e) => setContraAccountName(e.target.value)} /></FormField> : null}
          {kind === 'ADVANCE' ? (
            <FormField label="Customer / Supplier" required htmlFor="qb-pt">
              <ErpSelect id="qb-pt" value={partyId} onChange={(e) => setPartyId(e.target.value)}>
                <option value="">Select Party...</option>
                {(partiesQ.data ?? []).map((p) => <option key={p.id} value={String(p.id)}>{p.name} ({p.partyType})</option>)}
              </ErpSelect>
            </FormField>
          ) : null}
        </div>
        <FormField label="Notes" htmlFor="qb-nt"><ErpTextarea id="qb-nt" value={notes} placeholder={tx.description} onChange={(e) => setNotes(e.target.value)} /></FormField>
        <div className="flex justify-end gap-2">
          <ErpButton roleVariant="ghost" onClick={onClose}>Cancel</ErpButton>
          <ErpButton type="submit" roleVariant="save" disabled={mut.isPending}>Post Entry</ErpButton>
        </div>
      </form>
    </ModalFrame>
  );
}

export function LinkedRecordsModal({
  txId,
  onClose,
}: {
  txId: number | null;
  onClose: () => void;
}) {
  const { openDeepLink } = useDeepLink();
  const linkageQ = useQuery({
    queryKey: ['bank', 'linkage', txId],
    enabled: Boolean(txId),
    queryFn: async ({ signal }) => (await apiRequest<BankDocumentLinkageDto>(`/api/bank-statements/linkage?transactionId=${txId}`, { signal })).data ?? null,
  });

  return (
    <ModalFrame open={Boolean(txId)} size="lg" title={`Linked ERP Records — Tx #${txId ?? ''}`} icon="link" onClose={onClose}>
      <ErpDataTable
        data={(linkageQ.data?.linkages ?? []).map((l, i) => ({ ...l, id: i }))}
        isLoading={linkageQ.isLoading}
        columns={[
          { accessorKey: 'targetType', header: 'Type' },
          {
            accessorKey: 'documentNo',
            header: 'Document',
            cell: ({ row }) => row.original.documentNo ? (
              <ErpButton size="sm" roleVariant="ghost" onClick={() => { openDeepLink({ reference: row.original.documentNo, source: 'Bank Statement' }); onClose(); }}>
                <span className="erp-mono erp-fg-primary font-bold">{row.original.documentNo}</span>
              </ErpButton>
            ) : '—',
          },
          { accessorKey: 'financeVoucherNo', header: 'Finance Voucher' },
          { accessorKey: 'paymentReference', header: 'Payment Ref' },
          { accessorKey: 'allocatedAmount', header: 'Allocated', cell: ({ row }) => formatInr(row.original.allocatedAmount ?? 0), meta: { align: 'right' } },
          { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'LINKED'} />, meta: { align: 'center' } },
        ]}
        emptyMessage="No linked ERP records returned."
      />
    </ModalFrame>
  );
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

  const saveMut = useMutation({
    mutationFn: async (g: BankGlMappingDto) =>
      apiRequest('/api/bank-statements/gl-mappings', {
        method: 'PUT',
        body: { bankAccountKey: g.bankAccountKey, glAccountCode: g.glAccountCode },
      }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'GL Mapping Saved' });
      setEditGlMap(null);
      void glMapsQ.refetch();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'GL Mapping Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  return (
    <ModalFrame open={open} size="lg" title="Bank GL Sub-Account Mapping (102x)" icon="ledger" onClose={() => { setEditGlMap(null); onClose(); }}>
      <div className="space-y-3 text-xs">
        <div className="flex justify-end">
          <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void glMapsQ.refetch()}>Refresh</ErpButton>
        </div>
        {editGlMap ? (
          <form className="erp-card p-3 grid grid-cols-1 sm:grid-cols-3 gap-2" onSubmit={(e: FormEvent) => { e.preventDefault(); saveMut.mutate(editGlMap); }}>
            <FormField label="Account Key" htmlFor="gm-k"><ErpInput id="gm-k" readOnly value={editGlMap.bankAccountKey} /></FormField>
            <FormField label="GL Account Code (102x)" required htmlFor="gm-c"><ErpInput id="gm-c" value={editGlMap.glAccountCode ?? ''} onChange={(e) => setEditGlMap({ ...editGlMap, glAccountCode: e.target.value })} /></FormField>
            <div className="flex items-end gap-2">
              <ErpButton type="submit" size="sm" roleVariant="save">Save</ErpButton>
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
            { id: 'ed', header: 'Action', cell: ({ row }) => <ErpButton size="sm" roleVariant="edit" onClick={() => setEditGlMap(row.original)}>Edit</ErpButton>, meta: { align: 'center' } },
          ]}
        />
      </div>
    </ModalFrame>
  );
}
