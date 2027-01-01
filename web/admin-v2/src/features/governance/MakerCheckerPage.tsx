import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu } from '../../components/erp/ActionMenu';
import {
  ErpButton,
  ErpInput,
  ErpSelect,
  ErpTextarea,
  ErpToggleSwitch,
  FormField,
  StatusBadge,
} from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { ExportMenu } from '../../components/erp/ExportMenu';
import { KpiCardRow } from '../../components/erp/KpiCardRow';
import { useToast } from '../../components/erp/ToastProvider';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { PostingFlowModal } from '../sales/components/PostingFlowModal';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import { RegisterPageTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import type { MakerCheckerRequestRow, MakerCheckerSummaryDto } from '../../core/api/governanceTypes';
import { useAuth } from '../../core/auth/permissions';
import { formatBusinessDateTime, formatInr } from '../../core/clock/businessClock';
import { triggerCsvDownload, triggerXlsxDownload } from '../../core/export/exportCsv';
import { openPrintableRegisterPdf, recordDownloadTransfer } from '../../core/export/exportRegister';

type InboxTab = 'PENDING' | 'MINE' | 'HISTORY';

interface ModuleRuleDto {
  moduleKey: string;
  label: string;
  group: string;
  enabled: boolean;
  minAmount: number;
  scope: string;
  infoText?: string;
  requiredPermission?: string;
}

interface LoaderSubRuleDto {
  subKey: string;
  label: string;
  enabled: boolean;
  infoText?: string;
}

interface NotifySettingsDto {
  inAppEnabled: boolean;
  emailEnabled: boolean;
  whatsappEnabled: boolean;
  slaHours: number;
}

interface FullPolicyDto {
  masterEnabled: boolean;
  applyToAdmin: boolean;
  applyToSuperAdmin: boolean;
  blockSelfApproval: boolean;
  modules: ModuleRuleDto[];
  loaderSubModules: LoaderSubRuleDto[];
  notifications: NotifySettingsDto;
}

interface FullPolicyResponseDto {
  policy: FullPolicyDto;
  checkerCountsByModule?: Record<string, number>;
  totalEligibleCheckers?: number;
  warnings?: string[];
}

export function MakerCheckerPage() {
  const [tab, setTab] = useState<InboxTab>('PENDING');
  const [moduleFilter, setModuleFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('PENDING');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [diffRow, setDiffRow] = useState<MakerCheckerRequestRow | null>(null);
  const [reasonModal, setReasonModal] = useState<{ kind: 'reject' | 'return-revision' | 'withdraw' | 'bulk-reject' | 'bulk-return'; row?: MakerCheckerRequestRow } | null>(null);
  const [reason, setReason] = useState('');
  const [resubmitRow, setResubmitRow] = useState<MakerCheckerRequestRow | null>(null);
  const [resubmitSummary, setResubmitSummary] = useState('');
  const [resubmitAmount, setResubmitAmount] = useState('');
  const [resubmitPayload, setResubmitPayload] = useState('');
  const [policyOpen, setPolicyOpen] = useState(false);
  const [policyDraft, setPolicyDraft] = useState<FullPolicyDto | null>(null);
  const [postingDoc, setPostingDoc] = useState<{ type: string; no: string } | null>(null);

  const { session } = useAuth();
  const { pushToast } = useToast();
  const { pending, consumeForView, openDeepLink } = useDeepLink();
  const qc = useQueryClient();

  useEffect(() => {
    const dl = consumeForView('maker-checker');
    if (!dl) return;
    setTab('PENDING');
    if (dl.reference && dl.moduleKey && dl.moduleKey !== 'MAKER_CHECKER' && dl.moduleKey !== 'APPROVAL') {
      setModuleFilter(dl.moduleKey);
    }
  }, [pending, consumeForView]);

  const summaryQuery = useQuery({
    queryKey: ['maker-checker', 'summary'],
    queryFn: async ({ signal }) => (await apiRequest<MakerCheckerSummaryDto>('/api/maker-checker/summary', { signal })).data,
  });

  const effectiveStatus = tab === 'PENDING' ? 'PENDING' : tab === 'MINE' ? '' : statusFilter;
  const listQuery = useQuery({
    queryKey: ['maker-checker', 'requests', moduleFilter, effectiveStatus],
    queryFn: async ({ signal }) => {
      const qs = new URLSearchParams({ module: moduleFilter || 'ALL', status: effectiveStatus });
      const res = await apiRequest<MakerCheckerRequestRow[] | { rows?: MakerCheckerRequestRow[]; items?: MakerCheckerRequestRow[] }>(
        `/api/maker-checker/requests?${qs.toString()}`,
        { signal }
      );
      return Array.isArray(res.data) ? res.data : res.data?.rows ?? res.data?.items ?? [];
    },
  });

  const policyQuery = useQuery({
    queryKey: ['maker-checker', 'policy', 'full'],
    enabled: policyOpen,
    queryFn: async ({ signal }) => {
      const res = await apiRequest<FullPolicyResponseDto>('/api/maker-checker/policy/full', { signal });
      if (res.data?.policy) setPolicyDraft(structuredClone(res.data.policy));
      return res.data;
    },
  });

  const rows = useMemo(() => {
    const all = listQuery.data ?? [];
    if (tab !== 'MINE') return all;
    const me = (session?.username ?? '').toLowerCase();
    return all.filter((r) => (r.makerUsername ?? '').toLowerCase() === me);
  }, [listQuery.data, tab, session?.username]);

  const decisionMut = useMutation({
    mutationFn: async ({ id, action, body }: { id: number; action: 'approve' | 'reject' | 'return-revision' | 'withdraw' | 'resubmit'; body?: unknown }) =>
      apiRequest(`/api/maker-checker/requests/${id}/${action}`, { method: 'POST', body }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Maker/Checker Decision Recorded' });
      setReasonModal(null);
      setReason('');
      setDiffRow(null);
      setResubmitRow(null);
      void qc.invalidateQueries({ queryKey: ['maker-checker'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Decision Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const bulkMut = useMutation({
    mutationFn: async ({ action, rsn }: { action: 'APPROVE' | 'RETURN_REVISION' | 'REJECT'; rsn: string }) => {
      const items = rows
        .filter((r) => selectedIds.includes(r.id))
        .map((r) => ({ id: r.id, source: 'STAGED', module: r.module ?? r.moduleKey ?? '', documentRef: r.documentRef ?? '' }));
      return apiRequest<{ succeeded?: number; failed?: number }>('/api/maker-checker/bulk-decision', {
        method: 'POST',
        body: { action, reason: rsn, items },
      });
    },
    onSuccess: (res) => {
      pushToast({ tone: 'success', title: 'Bulk Decision Complete', body: `${res.data?.succeeded ?? 0} succeeded, ${res.data?.failed ?? 0} failed` });
      setSelectedIds([]);
      setReasonModal(null);
      setReason('');
      void qc.invalidateQueries({ queryKey: ['maker-checker'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Bulk Action Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const savePolicyMut = useMutation({
    mutationFn: async (policy: FullPolicyDto) =>
      apiRequest<FullPolicyResponseDto>('/api/maker-checker/policy/full', { method: 'PUT', body: policy }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Policy Matrix Saved', body: 'All 15 module rules and notification settings updated.' });
      setPolicyOpen(false);
      void qc.invalidateQueries({ queryKey: ['maker-checker'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Policy Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const toggleSelect = (id: number, checked: boolean) => {
    setSelectedIds((prev) => (checked ? Array.from(new Set([...prev, id])) : prev.filter((x) => x !== id)));
  };

  const columns = useMemo<ColumnDef<MakerCheckerRequestRow>[]>(
    () => [
      {
        id: 'sel',
        header: 'Sel',
        cell: ({ row }) => (
          <ErpToggleSwitch
            checked={selectedIds.includes(row.original.id)}
            onChange={(v) => toggleSelect(row.original.id, v)}
            label=""
          />
        ),
        meta: { align: 'center' },
      },
      { accessorKey: 'id', header: 'Req #', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">#{row.original.id}</span> },
      { accessorKey: 'module', header: 'Module', cell: ({ row }) => <StatusBadge status={row.original.module ?? row.original.moduleKey ?? 'MODULE'} tone="indigo" />, meta: { align: 'center' } },
      { accessorKey: 'documentRef', header: 'Reference', cell: ({ row }) => <span className="erp-mono font-semibold">{row.original.documentRef || '—'}</span> },
      { accessorKey: 'actionType', header: 'Action', cell: ({ row }) => <StatusBadge status={row.original.actionType ?? 'CHANGE'} tone="info" />, meta: { align: 'center' } },
      { accessorKey: 'makerUsername', header: 'Maker', cell: ({ row }) => row.original.makerUsername || '—' },
      { accessorKey: 'createdAt', header: 'Submitted', cell: ({ row }) => (row.original.createdAt ? formatBusinessDateTime(row.original.createdAt) : '—') },
      { accessorKey: 'amount', header: 'Amount', cell: ({ row }) => <span className="erp-mono erp-fg-success">{formatInr(row.original.amount ?? 0)}</span>, meta: { align: 'right' } },
      { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'PENDING'} />, meta: { align: 'center' } },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => {
          const r = row.original;
          const isPending = (r.status ?? '').toUpperCase() === 'PENDING';
          const isRev = (r.status ?? '').toUpperCase() === 'REVISION_REQUESTED';
          return (
            <ActionMenu items={[
              { id: 'diff', label: 'Old vs New Diff', icon: 'view', onSelect: () => setDiffRow(r) },
              ...(r.documentRef ? [{ id: 'flow', label: 'View GL Flow', icon: 'ledger' as const, onSelect: () => setPostingDoc({ type: r.module ?? r.moduleKey ?? 'SALE', no: r.documentRef ?? '' }) }] : []),
              ...(r.documentRef ? [{ id: 'open', label: 'Open Linked Doc', icon: 'link' as const, onSelect: () => openDeepLink({ moduleKey: r.module ?? r.moduleKey, reference: r.documentRef, source: 'Maker-Checker' }) }] : []),
              { id: 'app', label: 'Approve', icon: 'approve', disabled: !isPending, dividerBefore: true, onSelect: () => decisionMut.mutate({ id: r.id, action: 'approve' }) },
              { id: 'rev', label: 'Return for Revision', icon: 'edit', disabled: !isPending, onSelect: () => { setReason(''); setReasonModal({ kind: 'return-revision', row: r }); } },
              { id: 'rej', label: 'Reject', icon: 'reject', disabled: !isPending, onSelect: () => { setReason(''); setReasonModal({ kind: 'reject', row: r }); } },
              {
                id: 'resub',
                label: 'Resubmit',
                icon: 'send',
                disabled: !isRev,
                dividerBefore: true,
                onSelect: () => {
                  setResubmitRow(r);
                  setResubmitSummary(r.summaryText ?? '');
                  setResubmitAmount(String(r.amount ?? 0));
                  setResubmitPayload(r.payloadJson ?? '');
                },
              },
              { id: 'wd', label: 'Withdraw', icon: 'return', disabled: !isPending && !isRev, onSelect: () => { setReason(''); setReasonModal({ kind: 'withdraw', row: r }); } },
            ]} />
          );
        },
        meta: { align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedIds]
  );

  const exportQueue = (fmt: 'XLSX' | 'CSV' | 'PDF') => {
    const headers = ['ID', 'Module', 'Reference', 'Action', 'Maker', 'Amount', 'Status', 'Submitted'];
    const out = rows.map((r) => [r.id, r.module ?? r.moduleKey ?? '', r.documentRef ?? '', r.actionType ?? '', r.makerUsername ?? '', Number(r.amount ?? 0), r.status ?? '', r.createdAt ?? '']);
    if (fmt === 'XLSX') {
      triggerXlsxDownload('maker-checker-requests.xlsx', 'Maker Checker', headers, out);
      recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'XLSX', moduleName: 'MAKER_CHECKER', fileName: 'maker-checker-requests.xlsx', status: 'COMPLETED' });
    } else if (fmt === 'CSV') {
      triggerCsvDownload('maker-checker-requests.csv', headers, out);
      recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'CSV', moduleName: 'MAKER_CHECKER', fileName: 'maker-checker-requests.csv', status: 'COMPLETED' });
    } else {
      openPrintableRegisterPdf({ title: 'Maker / Checker Requests', subtitle: `${out.length} request(s)`, headers, rows: out, moduleName: 'MAKER_CHECKER' });
    }
  };

  const s = summaryQuery.data;

  return (
    <>
      <RegisterPageTemplate
        title="Universal Maker / Checker Center"
        subtitle="Approval queue, 15-module Policy Matrix, bulk actions & Old-vs-New diffing (/api/maker-checker/*)"
        icon="makerChecker"
        actions={
          <div className="flex flex-wrap gap-2">
            <ErpButton roleVariant="secondary" size="sm" icon="settings" onClick={() => setPolicyOpen(true)}>Policy Matrix</ErpButton>
            <ExportMenu onExportExcel={() => exportQueue('XLSX')} onExportCsv={() => exportQueue('CSV')} onExportPdf={() => exportQueue('PDF')} />
            <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void qc.invalidateQueries({ queryKey: ['maker-checker'] })}>Refresh</ErpButton>
          </div>
        }
        kpis={
          <KpiCardRow items={[
            { id: 'tot', label: 'Total Pending', value: String(s?.totalPending ?? 0), icon: 'makerChecker', tone: 'warning', sublabel: `My submissions: ${s?.mySubmissionsPending ?? 0}`, onClick: () => setTab('PENDING'), active: tab === 'PENDING' },
            { id: 'sp', label: 'Sales & Purchases', value: String((s?.salePending ?? 0) + (s?.purchasePending ?? 0)), icon: 'sales', tone: 'primary', sublabel: `Sales: ${s?.salePending ?? 0} • Pur: ${s?.purchasePending ?? 0}` },
            { id: 'pb', label: 'Payments & Bank', value: String((s?.paymentPending ?? 0) + (s?.bankMatchPending ?? 0)), icon: 'bank', tone: 'teal', sublabel: `Pay: ${s?.paymentPending ?? 0} • Bank: ${s?.bankMatchPending ?? 0}` },
            { id: 'rev', label: 'Revision Requested', value: String(s?.revisionRequestedCount ?? 0), icon: 'edit', tone: 'orange', sublabel: `Returns: ${s?.returnPending ?? 0} • Other: ${s?.otherPending ?? 0}` },
          ]} />
        }
        filters={
          <div className="flex flex-wrap items-center justify-between gap-2 w-full">
            <div className="flex flex-wrap items-center gap-2">
              <ErpButton size="sm" roleVariant={tab === 'PENDING' ? 'primary' : 'ghost'} onClick={() => { setTab('PENDING'); setSelectedIds([]); }}>Pending Approvals</ErpButton>
              <ErpButton size="sm" roleVariant={tab === 'MINE' ? 'primary' : 'ghost'} onClick={() => { setTab('MINE'); setSelectedIds([]); }}>My Submissions</ErpButton>
              <ErpButton size="sm" roleVariant={tab === 'HISTORY' ? 'primary' : 'ghost'} onClick={() => { setTab('HISTORY'); setSelectedIds([]); }}>All / History</ErpButton>
              <ErpSelect value={moduleFilter} onChange={(e) => setModuleFilter(e.target.value)}>
                <option value="ALL">All Modules</option>
                {['SALE', 'PURCHASE', 'RETURN', 'CREDIT_DEBIT_NOTE', 'QUOTATION', 'PAYMENT', 'BANK_MATCH', 'FINANCE_VOUCHER', 'STOCK_ADJUSTMENT', 'JOURNAL', 'GST_STATUTORY', 'ITEM_MASTER', 'PARTY_MASTER', 'DATA_LOADER'].map((m) => <option key={m} value={m}>{m}</option>)}
              </ErpSelect>
              {tab === 'HISTORY' ? (
                <ErpSelect value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                  <option value="">All Statuses</option>
                  {['PENDING', 'APPROVED', 'REJECTED', 'REVISION_REQUESTED', 'WITHDRAWN'].map((st) => <option key={st} value={st}>{st}</option>)}
                </ErpSelect>
              ) : null}
            </div>
            {selectedIds.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <StatusBadge status={`${selectedIds.length} Selected`} tone="primary" />
                <ErpButton size="sm" roleVariant="approve" icon="approve" onClick={() => bulkMut.mutate({ action: 'APPROVE', rsn: 'Bulk approved' })}>Bulk Approve</ErpButton>
                <ErpButton size="sm" roleVariant="warning" icon="edit" onClick={() => { setReason(''); setReasonModal({ kind: 'bulk-return' }); }}>Bulk Return</ErpButton>
                <ErpButton size="sm" roleVariant="reject" icon="reject" onClick={() => { setReason(''); setReasonModal({ kind: 'bulk-reject' }); }}>Bulk Reject</ErpButton>
              </div>
            ) : null}
          </div>
        }
        table={<ErpDataTable data={rows} columns={columns} isLoading={listQuery.isLoading} onRowClick={(r) => setDiffRow(r)} emptyMessage="No Maker/Checker requests." />}
      />

      {/* Diff Modal */}
      <ModalFrame open={Boolean(diffRow)} size="xl" title={`Old vs New Diff — Request #${diffRow?.id ?? ''}`} subtitle={`${diffRow?.module ?? ''} • ${diffRow?.documentRef ?? ''}`} icon="view" onClose={() => setDiffRow(null)}>
        {diffRow ? (() => {
          let beforeObj: Record<string, unknown> = {};
          let afterObj: Record<string, unknown> = {};
          try { if (diffRow.beforeSnapshotJson) beforeObj = JSON.parse(diffRow.beforeSnapshotJson) as Record<string, unknown>; } catch { /* ignore */ }
          try { if (diffRow.payloadJson) afterObj = JSON.parse(diffRow.payloadJson) as Record<string, unknown>; } catch { /* ignore */ }
          const allKeys = Array.from(new Set([...Object.keys(beforeObj), ...Object.keys(afterObj)]));
          return (
            <div className="space-y-3 text-xs">
              {allKeys.length > 0 ? (
                <ErpDataTable
                  data={allKeys.map((k, idx) => ({
                    id: idx,
                    field: k,
                    oldVal: beforeObj[k] === undefined ? '—' : String(beforeObj[k]),
                    newVal: afterObj[k] === undefined ? '—' : String(afterObj[k]),
                    changed: (beforeObj[k] === undefined ? '—' : String(beforeObj[k])) !== (afterObj[k] === undefined ? '—' : String(afterObj[k])),
                  }))}
                  columns={[
                    { accessorKey: 'field', header: 'Field', cell: ({ row }) => <span className="erp-mono font-semibold">{row.original.field}</span> },
                    { accessorKey: 'oldVal', header: 'Old Value', cell: ({ row }) => <span className="erp-mono erp-fg-danger">{row.original.oldVal}</span> },
                    { accessorKey: 'newVal', header: 'Proposed Value', cell: ({ row }) => <span className="erp-mono erp-fg-success">{row.original.newVal}</span> },
                    { accessorKey: 'changed', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.changed ? 'MODIFIED' : 'SAME'} tone={row.original.changed ? 'warning' : 'neutral'} />, meta: { align: 'center' } },
                  ]}
                />
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="erp-card p-3 space-y-2"><StatusBadge status="BEFORE (OLD)" tone="danger" /><pre className="erp-mono whitespace-pre-wrap break-all m-0">{diffRow.beforeSnapshotJson || '(No prior snapshot)'}</pre></div>
                  <div className="erp-card p-3 space-y-2"><StatusBadge status="AFTER (PROPOSED)" tone="success" /><pre className="erp-mono whitespace-pre-wrap break-all m-0">{diffRow.payloadJson || '(No payload)'}</pre></div>
                </div>
              )}
              <div className="flex justify-end gap-2">
                {(diffRow.status ?? '').toUpperCase() === 'PENDING' ? (
                  <>
                    <ErpButton size="sm" roleVariant="approve" icon="approve" onClick={() => decisionMut.mutate({ id: diffRow.id, action: 'approve' })}>Approve</ErpButton>
                    <ErpButton size="sm" roleVariant="warning" icon="edit" onClick={() => { setReason(''); setReasonModal({ kind: 'return-revision', row: diffRow }); setDiffRow(null); }}>Return for Revision</ErpButton>
                    <ErpButton size="sm" roleVariant="reject" icon="reject" onClick={() => { setReason(''); setReasonModal({ kind: 'reject', row: diffRow }); setDiffRow(null); }}>Reject</ErpButton>
                  </>
                ) : null}
                <ErpButton size="sm" roleVariant="ghost" onClick={() => setDiffRow(null)}>Close</ErpButton>
              </div>
            </div>
          );
        })() : null}
      </ModalFrame>

      {/* Reason Modal */}
      <ModalFrame open={Boolean(reasonModal)} title={reasonModal?.kind.includes('reject') ? 'Reject Request(s)' : reasonModal?.kind === 'withdraw' ? 'Withdraw Request' : 'Return for Revision'} icon={reasonModal?.kind.includes('reject') ? 'reject' : 'edit'} size="sm" onClose={() => setReasonModal(null)}>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!reasonModal) return;
            if (reasonModal.kind === 'bulk-reject') bulkMut.mutate({ action: 'REJECT', rsn: reason });
            else if (reasonModal.kind === 'bulk-return') bulkMut.mutate({ action: 'RETURN_REVISION', rsn: reason });
            else if (reasonModal.row) decisionMut.mutate({ id: reasonModal.row.id, action: reasonModal.kind, body: { reason } });
          }}
        >
          <FormField label="Reason / Comment" icon="edit" required htmlFor="mc-rsn"><ErpInput id="mc-rsn" value={reason} onChange={(e) => setReason(e.target.value)} /></FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setReasonModal(null)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant={reasonModal?.kind.includes('reject') ? 'reject' : 'warning'} disabled={decisionMut.isPending || bulkMut.isPending}>Confirm</ErpButton>
          </div>
        </form>
      </ModalFrame>

      {/* Resubmit Modal */}
      <ModalFrame open={Boolean(resubmitRow)} title={`Resubmit Request #${resubmitRow?.id ?? ''}`} icon="send" size="md" onClose={() => setResubmitRow(null)}>
        <form
          className="space-y-3 text-xs"
          onSubmit={(e) => {
            e.preventDefault();
            if (resubmitRow) {
              decisionMut.mutate({
                id: resubmitRow.id,
                action: 'resubmit',
                body: { summaryText: resubmitSummary, amount: Number(resubmitAmount || 0), payloadJson: resubmitPayload },
              });
            }
          }}
        >
          <FormField label="Summary" required htmlFor="mc-rsum"><ErpInput id="mc-rsum" value={resubmitSummary} onChange={(e) => setResubmitSummary(e.target.value)} /></FormField>
          <FormField label="Amount (₹)" htmlFor="mc-ramt"><ErpInput id="mc-ramt" type="number" step="0.01" value={resubmitAmount} onChange={(e) => setResubmitAmount(e.target.value)} /></FormField>
          <FormField label="Payload JSON" htmlFor="mc-rpay"><ErpTextarea id="mc-rpay" value={resubmitPayload} onChange={(e) => setResubmitPayload(e.target.value)} /></FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setResubmitRow(null)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" disabled={decisionMut.isPending}>Resubmit</ErpButton>
          </div>
        </form>
      </ModalFrame>

      {/* Policy Matrix Modal (GET/PUT /api/maker-checker/policy/full) */}
      <ModalFrame open={policyOpen} size="workspace" title="Maker / Checker Policy Matrix" subtitle="Settings-driven rules for all workflow modules & data loaders" icon="settings" onClose={() => setPolicyOpen(false)}>
        {policyQuery.isLoading || !policyDraft ? (
          <div className="p-4 text-xs erp-fg-neutral">Loading Maker/Checker Policy Matrix...</div>
        ) : (
          <div className="space-y-4 text-xs">
            {(policyQuery.data?.warnings ?? []).map((w, i) => (
              <div key={i} className="erp-card p-2.5 erp-tone-warning font-semibold">{w}</div>
            ))}
            <div className="erp-card p-3 flex flex-wrap gap-5 items-center">
              <ErpToggleSwitch checked={policyDraft.masterEnabled} onChange={(v) => setPolicyDraft((p) => (p ? { ...p, masterEnabled: v } : p))} label="Master Enabled" />
              <ErpToggleSwitch checked={policyDraft.blockSelfApproval} onChange={(v) => setPolicyDraft((p) => (p ? { ...p, blockSelfApproval: v } : p))} label="Four-Eyes (Block Self-Approval)" />
              <ErpToggleSwitch checked={policyDraft.applyToAdmin} onChange={(v) => setPolicyDraft((p) => (p ? { ...p, applyToAdmin: v } : p))} label="Apply to Admin" tone="warning" />
              <ErpToggleSwitch checked={policyDraft.applyToSuperAdmin} onChange={(v) => setPolicyDraft((p) => (p ? { ...p, applyToSuperAdmin: v } : p))} label="Apply to Super Admin" tone="danger" />
              <StatusBadge status={`${policyQuery.data?.totalEligibleCheckers ?? 0} Eligible Checkers`} tone="primary" />
            </div>

            <div className="space-y-2">
              <strong className="text-sm">Workflow Modules ({policyDraft.modules.length})</strong>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {policyDraft.modules.map((mod, idx) => (
                  <div key={mod.moduleKey} className="erp-card p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="font-bold">{mod.label} <span className="erp-fg-neutral font-normal">({mod.group})</span></div>
                        <div className="erp-fg-neutral">{mod.requiredPermission}</div>
                      </div>
                      <ErpToggleSwitch
                        checked={mod.enabled}
                        onChange={(v) => setPolicyDraft((p) => (p ? { ...p, modules: p.modules.map((x, i) => (i === idx ? { ...x, enabled: v } : x)) } : p))}
                        label={mod.enabled ? 'ON' : 'OFF'}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <FormField label="Min Amount (₹)" htmlFor={`pm-min-${mod.moduleKey}`}>
                        <ErpInput
                          id={`pm-min-${mod.moduleKey}`}
                          type="number"
                          value={String(mod.minAmount ?? 0)}
                          onChange={(e) => setPolicyDraft((p) => (p ? { ...p, modules: p.modules.map((x, i) => (i === idx ? { ...x, minAmount: Number(e.target.value || 0) } : x)) } : p))}
                        />
                      </FormField>
                      <FormField label="Scope" htmlFor={`pm-sc-${mod.moduleKey}`}>
                        <ErpSelect
                          id={`pm-sc-${mod.moduleKey}`}
                          value={mod.scope || 'ALL'}
                          onChange={(e) => setPolicyDraft((p) => (p ? { ...p, modules: p.modules.map((x, i) => (i === idx ? { ...x, scope: e.target.value } : x)) } : p))}
                        >
                          <option value="ALL">ALL</option>
                          <option value="MATCH_ONLY">MATCH_ONLY</option>
                        </ErpSelect>
                      </FormField>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {policyDraft.loaderSubModules.length > 0 ? (
              <div className="space-y-2">
                <strong className="text-sm">Data Loader Sub-Modules ({policyDraft.loaderSubModules.length})</strong>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {policyDraft.loaderSubModules.map((sub, idx) => (
                    <div key={sub.subKey} className="erp-card p-2.5 flex items-center justify-between gap-2">
                      <span className="font-semibold">{sub.label}</span>
                      <ErpToggleSwitch
                        checked={sub.enabled}
                        onChange={(v) => setPolicyDraft((p) => (p ? { ...p, loaderSubModules: p.loaderSubModules.map((x, i) => (i === idx ? { ...x, enabled: v } : x)) } : p))}
                        label={sub.enabled ? 'ON' : 'OFF'}
                      />
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="erp-card p-3 flex flex-wrap items-center gap-4">
              <strong className="text-xs">Notifications &amp; SLA:</strong>
              <ErpToggleSwitch checked={policyDraft.notifications.inAppEnabled} onChange={(v) => setPolicyDraft((p) => (p ? { ...p, notifications: { ...p.notifications, inAppEnabled: v } } : p))} label="In-App" />
              <ErpToggleSwitch checked={policyDraft.notifications.emailEnabled} onChange={(v) => setPolicyDraft((p) => (p ? { ...p, notifications: { ...p.notifications, emailEnabled: v } } : p))} label="Email" />
              <ErpToggleSwitch checked={policyDraft.notifications.whatsappEnabled} onChange={(v) => setPolicyDraft((p) => (p ? { ...p, notifications: { ...p.notifications, whatsappEnabled: v } } : p))} label="WhatsApp" />
              <div className="w-36">
                <FormField label="SLA Hours" htmlFor="pm-sla">
                  <ErpInput id="pm-sla" type="number" value={String(policyDraft.notifications.slaHours ?? 24)} onChange={(e) => setPolicyDraft((p) => (p ? { ...p, notifications: { ...p.notifications, slaHours: Number(e.target.value || 24) } } : p))} />
                </FormField>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <ErpButton roleVariant="ghost" onClick={() => setPolicyOpen(false)}>Cancel</ErpButton>
              <ErpButton roleVariant="save" icon="save" disabled={savePolicyMut.isPending} onClick={() => savePolicyMut.mutate(policyDraft)}>
                {savePolicyMut.isPending ? 'Saving...' : 'Save Policy Matrix'}
              </ErpButton>
            </div>
          </div>
        )}
      </ModalFrame>
      {postingDoc ? <PostingFlowModal open docType={postingDoc.type} docNo={postingDoc.no} onClose={() => setPostingDoc(null)} /> : null}
    </>
  );
}
