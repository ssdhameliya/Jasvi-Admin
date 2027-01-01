import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu } from '../../components/erp/ActionMenu';
import {
  ErpButton,
  ErpInput,
  ErpSelect,
  ErpToggleSwitch,
  FormField,
  StatusBadge,
} from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { ExportMenu } from '../../components/erp/ExportMenu';
import { KpiCardRow } from '../../components/erp/KpiCardRow';
import { useToast } from '../../components/erp/ToastProvider';
import { AuditTimelineDrawer, ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { apiRequest, downloadAuthenticatedFile, uploadBinary } from '../../core/api/httpClient';
import type {
  AuditEventRow,
  AuditGlobalPage,
  AutomationRuleDto,
  BackupFileDto,
  BackupMetricsDto,
  DiagnosticsErrorSummaryDto,
  ReorderSuggestionDto,
  ServerLogEntryDto,
  ThreeWayMatchDto,
} from '../../core/api/governanceTypes';
import { formatBusinessDateTime, formatInr } from '../../core/clock/businessClock';
import { triggerCsvDownload, triggerXlsxDownload } from '../../core/export/exportCsv';
import { openPrintableRegisterPdf, recordDownloadTransfer } from '../../core/export/exportRegister';
import { useAuth } from '../../core/auth/permissions';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import { useSettings } from '../../core/settings/settingsStore';
import { AiDiagnosisModal } from '../collab/AiDiagnosisModal';

type GovTab = 'AUDIT' | 'AUTOMATION' | 'BACKUPS' | 'DIAGNOSTICS' | 'DOWNLOADS';
type AutoSubTab = 'MATCHES' | 'REORDERS' | 'RULES';

interface FlattenedAuditRow {
  id: string;
  eventId: number;
  entityType: string;
  entityId: number | null;
  createdAt: string;
  referenceNo: string;
  action: string;
  category: string;
  fieldName: string;
  oldValue: string;
  newValue: string;
  createdBy: string;
  source: string;
}

const AUDIT_MODULES = [
  'SALE', 'PURCHASE', 'QUOTATION', 'SALES_RETURN', 'PURCHASE_RETURN',
  'CREDIT_NOTE', 'DEBIT_NOTE', 'PAYMENT', 'BANK_STATEMENT', 'FINANCE',
  'JOURNAL', 'GST_COMPLIANCE', 'STOCK_ADJUSTMENT', 'PARTY', 'ITEM',
  'MASTER_LOOKUP', 'MASTER_CATEGORY', 'DATA_LOADER', 'MAKER_CHECKER_POLICY',
  'PURCHASE_RECON', 'EXPENSE', 'LICENSE', 'COMMUNICATION',
];

const AUDIT_ACTIONS = [
  'CREATED', 'UPDATED', 'APPROVED', 'REJECTED', 'DELETED', 'CANCELLED',
  'MC_SUBMITTED', 'MC_APPROVED', 'MC_REJECTED', 'MC_RETURNED_FOR_REVISION',
  'MC_WITHDRAWN', 'MC_RESUBMITTED', 'MC_POLICY_BYPASSED', 'MC_POLICY_UPDATED',
  'PAYMENT_RECORDED', 'PAYMENT_EDITED', 'REFUND_RECORDED', 'EMAIL_SENT',
  'EMAIL_FAILED', 'PDF_VIEWED', 'EXCEL_VIEWED', 'ATTACHMENT_ADDED', 'CONVERTED',
];

function fmtBytes(bytes?: number): string {
  const b = Number(bytes ?? 0);
  if (b <= 0) return '—';
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
  return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function GovernancePage({ initialTab = 'AUDIT' }: { initialTab?: GovTab }) {
  const tab = initialTab;
  const [autoTab, setAutoTab] = useState<AutoSubTab>('MATCHES');

  // Audit filters
  const [auditPage, setAuditPage] = useState(1);
  const [auditModule, setAuditModule] = useState('');
  const [auditAction, setAuditAction] = useState('');
  const [auditUser, setAuditUser] = useState('');
  const [auditRef, setAuditRef] = useState('');
  const [auditSearch, setAuditSearch] = useState('');
  const [timelineTarget, setTimelineTarget] = useState<{ type: string; id: number; ref: string } | null>(null);

  // Automation filters & modals
  const [matchSearch, setMatchSearch] = useState('');
  const [matchStatus, setMatchStatus] = useState('');
  const [reorderSearch, setReorderSearch] = useState('');
  const [inspectMatch, setInspectMatch] = useState<ThreeWayMatchDto | null>(null);

  // Backup modals & schedule
  const [restoreTarget, setRestoreTarget] = useState<BackupFileDto | null>(null);
  const [restoreText, setRestoreText] = useState('');
  const [aiDiagContext, setAiDiagContext] = useState<string | null>(null);
  const [backupFreq, setBackupFreq] = useState('DAILY');
  const [backupKeep, setBackupKeep] = useState('14');

  // Diagnostics filters & modal
  const [diagSearch, setDiagSearch] = useState('');
  const [diagLevel, setDiagLevel] = useState('ALL');
  const [inspectDiag, setInspectDiag] = useState<{ title: string; level: string; component: string; message: string; guidance?: string; trace?: string } | null>(null);

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { pending, consumeForView, openDeepLink } = useDeepLink();

  useEffect(() => {
    const dl =
      consumeForView('audit-trail') ??
      consumeForView('governance') ??
      consumeForView('automation') ??
      consumeForView('backup-restore') ??
      consumeForView('diagnostics');
    if (!dl?.reference) return;
    if (tab === 'AUDIT') {
      setAuditRef(dl.reference);
      setAuditSearch(dl.reference);
      setAuditPage(1);
    } else if (tab === 'AUTOMATION') {
      setMatchSearch(dl.reference);
    } else if (tab === 'DIAGNOSTICS') {
      setDiagSearch(dl.reference);
    }
  }, [pending, consumeForView, tab]);
  const { isAdmin, hasPermission } = useAuth();
  const canBackupCreate = isAdmin || hasPermission('BACKUP.CREATE');
  const canBackupRestore = isAdmin || hasPermission('BACKUP.RESTORE');
  const canBackupDelete = isAdmin || hasPermission('BACKUP.DELETE');
  const { state: settings } = useSettings();

  // ---- AUDIT ----
  const auditQ = useQuery({
    queryKey: ['audit', 'global', auditPage, auditModule, auditAction, auditUser, auditRef, auditSearch],
    enabled: tab === 'AUDIT',
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams({ page: String(auditPage - 1), size: '100' });
      if (auditModule) p.set('module', auditModule);
      if (auditAction) p.set('action', auditAction);
      if (auditUser) p.set('user', auditUser);
      if (auditRef.trim()) p.set('reference', auditRef.trim());
      if (auditSearch.trim()) p.set('q', auditSearch.trim());
      const res = await apiRequest<AuditGlobalPage>(`/api/audit/global?${p.toString()}`, { signal });
      return res.data ?? { rows: [], total: 0, page: 0, size: 100, totalPages: 0, businessChanges: 0, financialEvents: 0, documentEvents: 0, communications: 0 };
    },
  });

  const timelineQ = useQuery({
    queryKey: ['audit', 'record', timelineTarget?.type, timelineTarget?.id],
    enabled: Boolean(timelineTarget && timelineTarget.id > 0),
    queryFn: async ({ signal }) => {
      const res = await apiRequest<AuditEventRow[]>(
        `/api/audit/record?type=${encodeURIComponent(timelineTarget?.type ?? '')}&id=${timelineTarget?.id ?? 0}`,
        { signal }
      );
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const flattenedAuditRows = useMemo<FlattenedAuditRow[]>(() => {
    const events = Array.isArray(auditQ.data?.rows) ? auditQ.data.rows : [];
    const out: FlattenedAuditRow[] = [];
    for (const ev of events) {
      const changes = Array.isArray(ev.changes) && ev.changes.length > 0 ? ev.changes : [{ fieldName: '—', oldValue: '—', newValue: ev.detail || '—' }];
      changes.forEach((ch, idx) => {
        out.push({
          id: `${ev.id}-${idx}`,
          eventId: ev.id,
          entityType: ev.entityType ?? '',
          entityId: ev.entityId ?? null,
          createdAt: ev.createdAt ?? '',
          referenceNo: ev.referenceNo ?? '—',
          action: ev.action ?? 'LOG',
          category: ev.category ?? 'SYSTEM',
          fieldName: ch.fieldName ?? '—',
          oldValue: ch.oldValue ?? '—',
          newValue: ch.newValue ?? '—',
          createdBy: ev.createdBy ?? 'SYSTEM',
          source: ev.legacySource ? `LEGACY / ${ev.legacySource}` : (ev.source ?? 'SERVER'),
        });
      });
    }
    return out;
  }, [auditQ.data]);

  const auditCols = useMemo<ColumnDef<FlattenedAuditRow>[]>(
    () => [
      { accessorKey: 'createdAt', header: 'Date / Time', cell: ({ row }) => formatBusinessDateTime(row.original.createdAt) },
      { accessorKey: 'entityType', header: 'Module', cell: ({ row }) => <StatusBadge status={row.original.entityType || 'SYSTEM'} tone="indigo" />, meta: { align: 'center' } },
      { accessorKey: 'referenceNo', header: 'Reference', cell: ({ row }) => <span className="erp-mono font-bold erp-fg-primary">{row.original.referenceNo}</span> },
      { accessorKey: 'action', header: 'Action', cell: ({ row }) => <StatusBadge status={row.original.action} tone="info" />, meta: { align: 'center' } },
      { accessorKey: 'category', header: 'Category', cell: ({ row }) => <StatusBadge status={row.original.category} tone="neutral" />, meta: { align: 'center' } },
      { accessorKey: 'fieldName', header: 'Changed Field', cell: ({ row }) => <span className="font-semibold">{row.original.fieldName}</span> },
      { accessorKey: 'oldValue', header: 'Old Value', cell: ({ row }) => <span className="erp-fg-danger erp-mono">{row.original.oldValue}</span> },
      { accessorKey: 'newValue', header: 'New Value', cell: ({ row }) => <span className="erp-fg-success erp-mono">{row.original.newValue}</span> },
      { accessorKey: 'createdBy', header: 'User' },
      { accessorKey: 'source', header: 'Source' },
      {
        id: 'actions',
        header: 'View',
        cell: ({ row }) => (
          <ErpButton
            roleVariant="view"
            size="sm"
            icon="view"
            onClick={() => {
              if (row.original.entityId) {
                setTimelineTarget({ type: row.original.entityType, id: row.original.entityId, ref: row.original.referenceNo });
              } else {
                pushToast({ tone: 'info', title: row.original.referenceNo, body: row.original.newValue });
              }
            }}
          >
            View
          </ErpButton>
        ),
        meta: { align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  // ---- AUTOMATION ----
  const matchesQ = useQuery({
    queryKey: ['automation', 'match-logs'],
    enabled: tab === 'AUTOMATION',
    queryFn: async ({ signal }) => {
      const res = await apiRequest<ThreeWayMatchDto[]>('/api/automation/match-logs', { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const reordersQ = useQuery({
    queryKey: ['automation', 'reorders'],
    enabled: tab === 'AUTOMATION',
    queryFn: async ({ signal }) => {
      const res = await apiRequest<ReorderSuggestionDto[]>('/api/automation/reorder-suggestions', { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const rulesQ = useQuery({
    queryKey: ['automation', 'rules'],
    enabled: tab === 'AUTOMATION',
    queryFn: async ({ signal }) => {
      const res = await apiRequest<AutomationRuleDto[]>('/api/automation/rules', { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const scanReorderMut = useMutation({
    mutationFn: async () => apiRequest<ReorderSuggestionDto[]>('/api/automation/reorder-suggestions/scan', { method: 'POST' }),
    onSuccess: (res) => {
      pushToast({ tone: 'success', title: 'Reorder Scan Complete', body: `${Array.isArray(res.data) ? res.data.length : 0} suggestion(s) generated` });
      void qc.invalidateQueries({ queryKey: ['automation'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Scan Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const toggleRuleMut = useMutation({
    mutationFn: async ({ code, enabled }: { code: string; enabled: boolean }) =>
      apiRequest(`/api/automation/rules/${encodeURIComponent(code)}/toggle?enabled=${String(enabled)}`, { method: 'POST' }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Automation Rule Updated' });
      void qc.invalidateQueries({ queryKey: ['automation', 'rules'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Rule Update Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const matchRows = useMemo(() => {
    const q = matchSearch.trim().toLowerCase();
    return (matchesQ.data ?? []).filter((r) => {
      if (matchStatus && (r.matchStatus ?? '').toUpperCase() !== matchStatus) return false;
      if (!q) return true;
      return `${r.billNumber ?? ''} ${r.poNumber ?? ''} ${r.supplierName ?? ''}`.toLowerCase().includes(q);
    });
  }, [matchesQ.data, matchSearch, matchStatus]);

  const reorderRows = useMemo(() => {
    const q = reorderSearch.trim().toLowerCase();
    return (reordersQ.data ?? []).filter((r) => !q || `${r.itemCode ?? ''} ${r.itemName ?? ''} ${r.primarySupplierName ?? ''}`.toLowerCase().includes(q));
  }, [reordersQ.data, reorderSearch]);

  const matchCols = useMemo<ColumnDef<ThreeWayMatchDto>[]>(
    () => [
      { accessorKey: 'billNumber', header: 'Vendor Bill No.', cell: ({ row }) => <span className="erp-mono font-bold erp-fg-primary">{row.original.billNumber || '—'}</span> },
      { accessorKey: 'poNumber', header: 'PO Number', cell: ({ row }) => <span className="erp-mono">{row.original.poNumber || '—'}</span> },
      { accessorKey: 'supplierName', header: 'Supplier Name', cell: ({ row }) => row.original.supplierName || '—' },
      { accessorKey: 'poAmount', header: 'PO Value (₹)', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.poAmount ?? 0)}</span>, meta: { align: 'right' } },
      { accessorKey: 'grnReceivedAmount', header: 'GRN Received (₹)', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.grnReceivedAmount ?? 0)}</span>, meta: { align: 'right' } },
      { accessorKey: 'billAmount', header: 'Billed Value (₹)', cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(row.original.billAmount ?? 0)}</span>, meta: { align: 'right' } },
      { accessorKey: 'varianceAmount', header: 'Variance (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-danger">{formatInr(row.original.varianceAmount ?? 0)}</span>, meta: { align: 'right' } },
      { accessorKey: 'matchStatus', header: 'Match Status', cell: ({ row }) => <StatusBadge status={row.original.matchStatus ?? 'MATCHED'} />, meta: { align: 'center' } },
      { accessorKey: 'matchedAt', header: 'Matched Date', cell: ({ row }) => formatBusinessDateTime(row.original.matchedAt) },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => (
          <ActionMenu items={[
            { id: 'view', label: 'View Details', icon: 'view', onSelect: () => setInspectMatch(row.original) },
            ...(row.original.billNumber ? [{ id: 'bill', label: 'Open Purchase Bill', icon: 'purchase' as const, onSelect: () => { openDeepLink({ moduleKey: 'PURCHASE', reference: row.original.billNumber, source: 'Automation Center' }); } }] : []),
          ]} />
        ),
        meta: { align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const reorderCols = useMemo<ColumnDef<ReorderSuggestionDto>[]>(
    () => [
      { accessorKey: 'itemCode', header: 'Item Code', cell: ({ row }) => <span className="erp-mono font-bold erp-fg-primary">{row.original.itemCode || '—'}</span> },
      { accessorKey: 'itemName', header: 'Item Description', cell: ({ row }) => row.original.itemName || '—' },
      { accessorKey: 'currentStock', header: 'Current Stock', meta: { align: 'right' } },
      { accessorKey: 'reorderLevel', header: 'Min Stock', meta: { align: 'right' } },
      { accessorKey: 'suggestedQty', header: 'Suggested Qty', cell: ({ row }) => <span className="font-bold erp-fg-warning">{row.original.suggestedQty ?? 0}</span>, meta: { align: 'right' } },
      { accessorKey: 'primarySupplierName', header: 'Preferred Supplier', cell: ({ row }) => row.original.primarySupplierName || '—' },
      { accessorKey: 'estimatedCost', header: 'Estimated Cost (₹)', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.estimatedCost ?? 0)}</span>, meta: { align: 'right' } },
      { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'PENDING'} />, meta: { align: 'center' } },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => (
          <ErpButton size="sm" roleVariant="save" icon="purchase" onClick={() => openDeepLink({ moduleKey: 'PURCHASE', reference: '', source: `Reorder ${row.original.itemCode ?? ''}` })}>
            Create PO
          </ErpButton>
        ),
        meta: { align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const ruleCols = useMemo<ColumnDef<AutomationRuleDto>[]>(
    () => [
      { accessorKey: 'ruleCode', header: 'Rule ID', cell: ({ row }) => <span className="erp-mono font-bold erp-fg-primary">{row.original.ruleCode}</span> },
      { accessorKey: 'ruleName', header: 'Automation Feature', cell: ({ row }) => row.original.ruleName || row.original.ruleCode },
      { accessorKey: 'category', header: 'Category', cell: ({ row }) => <StatusBadge status={row.original.category ?? 'CORE'} tone="info" />, meta: { align: 'center' } },
      { accessorKey: 'executionCount', header: 'Executions', meta: { align: 'right' } },
      { accessorKey: 'lastExecutedAt', header: 'Last Run', cell: ({ row }) => formatBusinessDateTime(row.original.lastExecutedAt) },
      {
        id: 'state',
        header: 'Enabled',
        cell: ({ row }) => (
          <ErpToggleSwitch
            checked={Boolean(row.original.isEnabled)}
            onChange={(v) => toggleRuleMut.mutate({ code: row.original.ruleCode, enabled: v })}
            label={row.original.isEnabled ? 'ON' : 'OFF'}
            tone="success"
          />
        ),
        meta: { align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  // ---- BACKUPS ----
  const backupsQ = useQuery({
    queryKey: ['backups', 'list'],
    enabled: tab === 'BACKUPS',
    queryFn: async ({ signal }) => {
      const res = await apiRequest<BackupFileDto[]>('/api/authority/backups', { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const backupMetricsQ = useQuery({
    queryKey: ['backups', 'metrics'],
    enabled: tab === 'BACKUPS',
    queryFn: async ({ signal }) => (await apiRequest<BackupMetricsDto>('/api/authority/backups/metrics', { signal })).data,
  });

  const backupSettingsQ = useQuery({
    queryKey: ['backups', 'settings'],
    enabled: tab === 'BACKUPS',
    queryFn: async ({ signal }) => {
      const res = await apiRequest<Record<string, string>>('/api/support/settings?prefix=backup.', { signal });
      return res.data ?? {};
    },
  });

  useEffect(() => {
    const s = backupSettingsQ.data;
    if (!s) return;
    if (s['backup.schedule']) setBackupFreq(s['backup.schedule'].toUpperCase());
    if (s['backup.retention']) setBackupKeep(String(s['backup.retention']));
  }, [backupSettingsQ.data]);

  const createBackupMut = useMutation({
    mutationFn: async () => apiRequest('/api/authority/backups', { method: 'POST' }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Backup Created' });
      void qc.invalidateQueries({ queryKey: ['backups'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Backup Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const validateBackupMut = useMutation({
    mutationFn: async (name: string) => apiRequest<{ valid?: boolean; message?: string }>(`/api/authority/backups/${encodeURIComponent(name)}/validate`, { method: 'POST' }),
    onSuccess: (res, name) => pushToast({ tone: res.data?.valid ? 'success' : 'danger', title: `${name}: ${res.data?.valid ? 'VERIFIED' : 'INVALID'}`, body: res.data?.message }),
    onError: (err) => pushToast({ tone: 'danger', title: 'Validation Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const stageRestoreMut = useMutation({
    mutationFn: async (name: string) => apiRequest<{ message?: string }>(`/api/authority/backups/${encodeURIComponent(name)}/restore/stage`, { method: 'POST' }),
    onSuccess: (res) => {
      pushToast({ tone: 'success', title: 'Restore Staged', body: res.data?.message });
      setRestoreTarget(null);
      setRestoreText('');
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Restore Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const deleteBackupMut = useMutation({
    mutationFn: async (name: string) => apiRequest(`/api/authority/backups/${encodeURIComponent(name)}`, { method: 'DELETE' }),
    onSuccess: () => {
      pushToast({ tone: 'info', title: 'Backup Deleted' });
      void qc.invalidateQueries({ queryKey: ['backups'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Delete Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const saveScheduleMut = useMutation({
    mutationFn: async () =>
      apiRequest('/api/support/settings', { method: 'PUT', body: { values: { 'backup.schedule': backupFreq, 'backup.retention': backupKeep } } }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Backup Schedule Saved', body: `${backupFreq} • Keep ${backupKeep}` });
      void qc.invalidateQueries({ queryKey: ['backups', 'settings'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Schedule Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const handleImportPgBackup = async (file: File | undefined) => {
    if (!file) return;
    try {
      await uploadBinary(`/api/authority/backups/import?filename=${encodeURIComponent(file.name)}`, file, 'file');
      pushToast({ tone: 'success', title: 'Backup Imported', body: file.name });
      void qc.invalidateQueries({ queryKey: ['backups'] });
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Import Failed', body: err instanceof Error ? err.message : 'Error' });
    }
  };

  const backupCols = useMemo<ColumnDef<BackupFileDto & { id: string }>[]>(
    () => [
      { accessorKey: 'name', header: 'Backup Name', cell: ({ row }) => <span className="erp-mono font-bold erp-fg-primary">{row.original.name}</span> },
      { accessorKey: 'createdAt', header: 'Date & Time', cell: ({ row }) => formatBusinessDateTime(row.original.createdAt) },
      { accessorKey: 'size', header: 'Size', cell: ({ row }) => <span className="erp-mono">{fmtBytes(row.original.size)}</span>, meta: { align: 'right' } },
      { accessorKey: 'source', header: 'Source', cell: ({ row }) => <StatusBadge status={row.original.source || 'SERVER'} tone="indigo" />, meta: { align: 'center' } },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => (
          <ActionMenu items={[
            { id: 'val', label: 'Validate Backup', icon: 'approve', onSelect: () => validateBackupMut.mutate(row.original.name) },
            { id: 'dl', label: 'Download Backup', icon: 'export', onSelect: () => { void downloadAuthenticatedFile(`/api/authority/backups/${encodeURIComponent(row.original.name)}`, row.original.name); } },
            { id: 'rst', label: 'Stage Restore', icon: 'return', disabled: !canBackupRestore, dividerBefore: true, onSelect: () => { setRestoreTarget(row.original); setRestoreText(''); } },
            { id: 'del', label: 'Delete Backup', icon: 'delete', disabled: !canBackupDelete, dividerBefore: true, onSelect: () => deleteBackupMut.mutate(row.original.name) },
          ]} />
        ),
        meta: { align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  // ---- DIAGNOSTICS ----
  const diagSummaryQ = useQuery({
    queryKey: ['diagnostics', 'error-summary'],
    enabled: tab === 'DIAGNOSTICS',
    retry: false,
    queryFn: async ({ signal }) => (await apiRequest<DiagnosticsErrorSummaryDto>('/api/diagnostics/error-summary?limit=50', { signal })).data,
  });

  const diagLogsQ = useQuery({
    queryKey: ['diagnostics', 'server-logs'],
    enabled: tab === 'DIAGNOSTICS',
    retry: false,
    queryFn: async ({ signal }) => {
      const res = await apiRequest<ServerLogEntryDto[]>('/api/admin/diagnostics/server-logs?limit=300', { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const clearLogsMut = useMutation({
    mutationFn: async () => apiRequest('/api/admin/diagnostics/clear', { method: 'POST' }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Server Logs Cleared' });
      void qc.invalidateQueries({ queryKey: ['diagnostics'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Clear Logs Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const diagRows = useMemo(() => {
    const q = diagSearch.trim().toLowerCase();
    const useSummary = diagLogsQ.isError || (diagLogsQ.data ?? []).length === 0;
    const base = useSummary
      ? (diagSummaryQ.data?.items ?? []).map((item, i) => ({
          id: i,
          time: item.timeRaw ?? '',
          level: (item.level ?? 'INFO').toUpperCase(),
          source: item.source ?? 'SERVER',
          component: item.component ?? item.category ?? '—',
          message: item.sanitizedMessage ?? '—',
          guidance: item.probableRootCause ? `${item.probableRootCause} • ${item.realisticSolution ?? ''}` : '',
          trace: '',
        }))
      : (diagLogsQ.data ?? []).map((l, i) => ({
          id: i,
          time: l.time ?? '',
          level: (l.level ?? 'INFO').toUpperCase(),
          source: 'SERVER',
          component: l.logger ?? l.thread ?? '—',
          message: l.message ?? '—',
          guidance: '',
          trace: l.stackTrace ?? '',
        }));
    return base.filter((r) => {
      if (diagLevel !== 'ALL' && r.level !== diagLevel) return false;
      if (!q) return true;
      return `${r.component} ${r.message} ${r.guidance}`.toLowerCase().includes(q);
    });
  }, [diagLogsQ.data, diagLogsQ.isError, diagSummaryQ.data, diagSearch, diagLevel]);

  const diagCols = useMemo<ColumnDef<(typeof diagRows)[number]>[]>(
    () => [
      { accessorKey: 'time', header: 'Timestamp', cell: ({ row }) => formatBusinessDateTime(row.original.time) },
      { accessorKey: 'level', header: 'Level', cell: ({ row }) => <StatusBadge status={row.original.level} tone={row.original.level === 'ERROR' ? 'danger' : row.original.level === 'WARN' ? 'warning' : 'info'} />, meta: { align: 'center' } },
      { accessorKey: 'source', header: 'Source', cell: ({ row }) => <StatusBadge status={row.original.source} tone="purple" />, meta: { align: 'center' } },
      { accessorKey: 'component', header: 'Component / Scope' },
      { accessorKey: 'message', header: 'Event Summary' },
      { accessorKey: 'guidance', header: 'Explanation & Guidance', cell: ({ row }) => row.original.guidance || '—' },
      {
        id: 'inspect',
        header: 'Diagnostic',
        cell: ({ row }) => (
          <ErpButton
            size="sm"
            roleVariant="view"
            icon="view"
            onClick={() => setInspectDiag({
              title: String(row.original.message ?? '').slice(0, 80),
              level: row.original.level,
              component: row.original.component,
              message: row.original.message,
              guidance: row.original.guidance,
              trace: row.original.trace,
            })}
          >
            Inspect
          </ErpButton>
        ),
        meta: { align: 'center' },
      },
    ],
    []
  );

  const exportAuditXlsx = () => {
    triggerXlsxDownload(
      'global-audit-trail.xlsx',
      'Audit Trail',
      ['Date / Time', 'Module', 'Reference', 'Action', 'Category', 'Changed Field', 'Old Value', 'New Value', 'User', 'Source'],
      flattenedAuditRows.map((r) => [formatBusinessDateTime(r.createdAt), r.entityType, r.referenceNo, r.action, r.category, r.fieldName, r.oldValue, r.newValue, r.createdBy, r.source])
    );
    recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'XLSX', moduleName: 'AUDIT', fileName: 'global-audit-trail.xlsx', status: 'COMPLETED' });
  };

  const exportAuditCsv = () => {
    triggerCsvDownload(
      'global-audit-trail.csv',
      ['Date / Time', 'Module', 'Reference', 'Action', 'Category', 'Changed Field', 'Old Value', 'New Value', 'User', 'Source'],
      flattenedAuditRows.map((r) => [formatBusinessDateTime(r.createdAt), r.entityType, r.referenceNo, r.action, r.category, r.fieldName, r.oldValue, r.newValue, r.createdBy, r.source])
    );
    recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'CSV', moduleName: 'AUDIT', fileName: 'global-audit-trail.csv', status: 'COMPLETED' });
  };

  const exportAuditPdf = () =>
    openPrintableRegisterPdf({
      title: 'Global Audit Trail',
      companyName: settings.companyName,
      subtitle: `${flattenedAuditRows.length} event change row(s)`,
      headers: ['Date', 'Module', 'Reference', 'Action', 'Field', 'Old', 'New', 'User'],
      rows: flattenedAuditRows.map((r) => [formatBusinessDateTime(r.createdAt), r.entityType, r.referenceNo, r.action, r.fieldName, r.oldValue, r.newValue, r.createdBy]),
      moduleName: 'AUDIT',
    });

  const backups = backupsQ.data ?? [];
  const totalMatches = (matchesQ.data ?? []).length;
  const discrepantMatches = (matchesQ.data ?? []).filter((m) => (m.matchStatus ?? '').toUpperCase() !== 'MATCHED').length;
  const matchRate = totalMatches > 0 ? Math.round(((totalMatches - discrepantMatches) / totalMatches) * 100) : 100;
  const activeRulesCount = (rulesQ.data ?? []).filter((r) => r.isEnabled).length;
  const replenishmentVal = (reordersQ.data ?? []).reduce((s, r) => s + Number(r.estimatedCost ?? 0), 0);

  return (
    <>
      <div className="erp-page-fullwidth">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="m-0 text-lg font-extrabold">
              {tab === 'AUDIT' ? 'Global Audit Trail' : tab === 'AUTOMATION' ? 'Smart Operations & Automation Center' : tab === 'BACKUPS' ? 'Backup & Restore' : tab === 'DIAGNOSTICS' ? 'System Diagnostics' : 'Downloads Center'}
            </h1>
            <div className="text-xs erp-fg-neutral">1:1 Jasvi-Desktop {tab === 'AUDIT' ? 'GlobalAudit' : tab === 'AUTOMATION' ? 'AutomationCenter' : tab === 'BACKUPS' ? 'BackupRestore' : tab === 'DIAGNOSTICS' ? 'SystemDiagnostics' : 'Downloads'} workspace</div>
          </div>
          <div className="flex flex-wrap gap-2">
            {tab === 'AUDIT' ? <ExportMenu onExportExcel={exportAuditXlsx} onExportCsv={exportAuditCsv} onExportPdf={exportAuditPdf} /> : null}
            {tab === 'BACKUPS' ? (
              <>
                <ErpButton roleVariant="secondary" size="sm" icon="export" onClick={() => { void downloadAuthenticatedFile('/api/authority/backups/recovery-package', 'jasvi-recovery-package.zip'); }}>
                  Export Recovery Package
                </ErpButton>
                <ErpButton roleVariant="create" size="sm" icon="database" disabled={createBackupMut.isPending} onClick={() => createBackupMut.mutate()}>
                  Create Backup Now
                </ErpButton>
              </>
            ) : null}
            {tab === 'AUTOMATION' ? (
              <ErpButton roleVariant="primary" size="sm" icon="activity" disabled={scanReorderMut.isPending} onClick={() => scanReorderMut.mutate()}>
                Scan Inventory Reorder
              </ErpButton>
            ) : null}
            {tab === 'DIAGNOSTICS' ? (
              <ErpButton roleVariant="delete" size="sm" icon="delete" disabled={clearLogsMut.isPending} onClick={() => clearLogsMut.mutate()}>
                Clear Logs
              </ErpButton>
            ) : null}
            <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void qc.invalidateQueries()}>Refresh</ErpButton>
          </div>
        </div>

        <section className="erp-card p-4">
          {tab === 'AUDIT' ? (
            <div className="space-y-3">
              <KpiCardRow items={[
                { id: 'tot', label: 'Business Events', value: String(auditQ.data?.total ?? 0), icon: 'audit', tone: 'primary', sublabel: 'All normalized events' },
                { id: 'chg', label: 'Record Changes', value: String(auditQ.data?.businessChanges ?? 0), icon: 'edit', tone: 'info', sublabel: 'Create / update / lifecycle' },
                { id: 'fin', label: 'Financial Events', value: String(auditQ.data?.financialEvents ?? 0), icon: 'ledger', tone: 'success', sublabel: 'Payments / refunds / recon' },
                { id: 'doc', label: 'Document Events', value: String(auditQ.data?.documentEvents ?? 0), icon: 'pdf', tone: 'purple', sublabel: 'PDF / Excel / attachments' },
                { id: 'com', label: 'Communications', value: String(auditQ.data?.communications ?? 0), icon: 'email', tone: 'teal', sublabel: 'Email / WhatsApp' },
              ]} />
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2">
                <ErpSelect value={auditModule} onChange={(e) => { setAuditModule(e.target.value); setAuditPage(1); }}>
                  <option value="">All Modules</option>
                  {AUDIT_MODULES.map((m) => <option key={m} value={m}>{m}</option>)}
                </ErpSelect>
                <ErpSelect value={auditAction} onChange={(e) => { setAuditAction(e.target.value); setAuditPage(1); }}>
                  <option value="">All Actions</option>
                  {AUDIT_ACTIONS.map((a) => <option key={a} value={a}>{a}</option>)}
                </ErpSelect>
                <ErpInput placeholder="User..." value={auditUser} onChange={(e) => { setAuditUser(e.target.value); setAuditPage(1); }} />
                <ErpInput placeholder="Reference..." value={auditRef} onChange={(e) => { setAuditRef(e.target.value); setAuditPage(1); }} />
                <ErpInput placeholder="Search field, detail..." value={auditSearch} onChange={(e) => { setAuditSearch(e.target.value); setAuditPage(1); }} />
                <ErpButton roleVariant="ghost" size="sm" icon="filter" onClick={() => { setAuditModule(''); setAuditAction(''); setAuditUser(''); setAuditRef(''); setAuditSearch(''); setAuditPage(1); }}>Clear</ErpButton>
              </div>
              {auditQ.error instanceof Error ? <div className="erp-card p-3 erp-tone-danger text-xs font-semibold">{auditQ.error.message}</div> : null}
              <ErpDataTable
                data={flattenedAuditRows}
                columns={auditCols}
                isLoading={auditQ.isLoading}
                onRowClick={(r) => setTimelineTarget({ type: r.entityType ?? 'AUDIT', id: Number(r.entityId ?? r.eventId ?? 0), ref: r.referenceNo ?? String(r.id) })}
                page={auditPage}
                pageSize={100}
                totalRows={auditQ.data?.total ?? flattenedAuditRows.length}
                onPageChange={setAuditPage}
                hideCsvButton
                onExportCsv={exportAuditCsv}
                emptyMessage="No audit events match filters."
              />
            </div>
          ) : tab === 'AUTOMATION' ? (
            <div className="space-y-3">
              <KpiCardRow items={[
                { id: 'rules', label: 'Active Rules', value: String(activeRulesCount), icon: 'settings', tone: 'primary', sublabel: 'Automations Enabled' },
                { id: 'rate', label: '3-Way Match Rate', value: `${matchRate}%`, icon: 'approve', tone: 'success', sublabel: 'PO vs GRN vs Bill' },
                { id: 'disc', label: 'Discrepant Bills', value: String(discrepantMatches), icon: 'warning', tone: 'danger', sublabel: 'Pending Approval' },
                { id: 'reo', label: 'Reorder Alerts', value: String((reordersQ.data ?? []).length), icon: 'item', tone: 'orange', sublabel: 'Below Minimum Stock' },
                { id: 'val', label: 'Replenishment', value: formatInr(replenishmentVal), icon: 'wallet', tone: 'teal', sublabel: 'Suggested Value' },
              ]} />
              <div className="flex flex-wrap gap-2">
                <ErpButton size="sm" roleVariant={autoTab === 'MATCHES' ? 'primary' : 'ghost'} onClick={() => setAutoTab('MATCHES')}>Smart 3-Way Match Verification</ErpButton>
                <ErpButton size="sm" roleVariant={autoTab === 'REORDERS' ? 'primary' : 'ghost'} onClick={() => setAutoTab('REORDERS')}>Dynamic Stock Reorder Alerts</ErpButton>
                <ErpButton size="sm" roleVariant={autoTab === 'RULES' ? 'primary' : 'ghost'} onClick={() => setAutoTab('RULES')}>Configured Automation Rules</ErpButton>
              </div>
              {autoTab === 'MATCHES' ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-2">
                    <div className="flex-1 min-w-52"><ErpInput placeholder="Search vendor bill, supplier, PO..." value={matchSearch} onChange={(e) => setMatchSearch(e.target.value)} /></div>
                    <ErpSelect value={matchStatus} onChange={(e) => setMatchStatus(e.target.value)}>
                      <option value="">All Statuses</option>
                      <option value="MATCHED">MATCHED</option>
                      <option value="REVIEW_REQUIRED">REVIEW_REQUIRED</option>
                      <option value="SHORT_SHIPMENT">SHORT_SHIPMENT</option>
                    </ErpSelect>
                  </div>
                  <ErpDataTable data={matchRows} columns={matchCols} onRowClick={(r) => setInspectMatch(r)} emptyMessage="No 3-way match logs yet." />
                </div>
              ) : autoTab === 'REORDERS' ? (
                <div className="space-y-2">
                  <ErpInput placeholder="Search item code, description, supplier..." value={reorderSearch} onChange={(e) => setReorderSearch(e.target.value)} />
                  <ErpDataTable data={reorderRows} columns={reorderCols} emptyMessage="No reorder alerts. Click Scan Inventory Reorder." />
                </div>
              ) : (
                <ErpDataTable data={rulesQ.data ?? []} columns={ruleCols} emptyMessage="No automation rules found." />
              )}
            </div>
          ) : tab === 'BACKUPS' ? (
            <div className="space-y-3">
              <KpiCardRow items={[
                { id: 'db', label: 'Database Size', value: fmtBytes(backupMetricsQ.data?.sizeBytes), icon: 'database', tone: 'primary', sublabel: backupMetricsQ.data?.databaseName ?? 'Company Server' },
                { id: 'cnt', label: 'Available Backups', value: String(backups.length), icon: 'folder', tone: 'purple', sublabel: 'Stored on server' },
                { id: 'last', label: 'Latest Backup', value: backups[0]?.createdAt ? formatBusinessDateTime(backups[0].createdAt) : '—', icon: 'approve', tone: 'success', sublabel: backups[0]?.name ?? '' },
                { id: 'ret', label: 'Retention Policy', value: `${backupKeep} copies`, icon: 'clock', tone: 'orange', sublabel: backupFreq },
              ]} />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="erp-card p-3 space-y-2">
                  <div className="font-bold text-xs">Backup Schedule</div>
                  <div className="grid grid-cols-2 gap-2">
                    <ErpSelect value={backupFreq} onChange={(e) => setBackupFreq(e.target.value)}>
                      <option value="MANUAL">MANUAL</option>
                      <option value="DAILY">DAILY</option>
                      <option value="WEEKLY">WEEKLY</option>
                      <option value="MONTHLY">MONTHLY</option>
                    </ErpSelect>
                    <ErpInput type="number" min="1" max="50" value={backupKeep} onChange={(e) => setBackupKeep(e.target.value)} />
                  </div>
                  <ErpButton size="sm" roleVariant="save" icon="save" disabled={!canBackupCreate || saveScheduleMut.isPending} onClick={() => saveScheduleMut.mutate()}>Save Schedule</ErpButton>
                </div>
                <div className="erp-card p-3 space-y-2">
                  <div className="font-bold text-xs">Import `.pgbackup` File</div>
                  <ErpInput type="file" accept=".pgbackup" disabled={!canBackupRestore} onChange={(e) => { void handleImportPgBackup(e.target.files?.[0]); }} />
                  <div className="text-xs erp-fg-neutral">Uploaded backup is verified and added to server restore list.</div>
                </div>
              </div>
              <ErpDataTable
                data={backups.map((b) => ({ ...b, id: b.name }))}
                columns={backupCols}
                emptyMessage={backupsQ.isLoading ? 'Loading backups...' : 'No backups available.'}
              />
              <div className="erp-card p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-xs">Safe Rollback &amp; Recovery</div>
                    <div className="text-xs erp-fg-neutral">Restore the company database to a verified server backup snapshot. Workstation binary rollbacks (SafeRollback.fxml) remain local to Jasvi-Desktop.</div>
                  </div>
                  <StatusBadge status={backups.length > 0 ? `${backups.length} snapshots ready` : 'No snapshots'} tone={backups.length > 0 ? 'success' : 'warning'} />
                </div>
                {backups.slice(0, 3).map((b) => (
                  <div key={`rb-${b.name}`} className="erp-card p-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="erp-mono font-semibold">{b.name}</span>
                      <span className="erp-fg-neutral"> • {formatBusinessDateTime(b.createdAt)} • {fmtBytes(b.size)}</span>
                    </div>
                    <div className="flex gap-2">
                      <ErpButton size="sm" roleVariant="secondary" icon="approve" onClick={() => validateBackupMut.mutate(b.name)}>Validate</ErpButton>
                      <ErpButton size="sm" roleVariant="warning" icon="return" disabled={!canBackupRestore} onClick={() => { setRestoreTarget(b); setRestoreText(''); }}>Stage Restore</ErpButton>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : tab === 'DIAGNOSTICS' ? (
            <div className="space-y-3">
              <KpiCardRow items={[
                { id: 'all', label: 'Total Events', value: String(diagRows.length), icon: 'diagnostic', tone: 'primary', sublabel: 'Click filter below' },
                { id: 'err', label: 'Critical & Errors', value: String(diagRows.filter((r) => r.level === 'ERROR').length), icon: 'warning', tone: 'danger' },
                { id: 'wrn', label: 'Warnings', value: String(diagRows.filter((r) => r.level === 'WARN').length), icon: 'warning', tone: 'orange' },
                { id: 'inf', label: 'Info / Operational', value: String(diagRows.filter((r) => r.level === 'INFO').length), icon: 'activity', tone: 'teal' },
                { id: 'src', label: 'Mode', value: diagLogsQ.isError ? 'SUMMARY' : 'RAW STREAM', icon: 'security', tone: 'purple', sublabel: diagLogsQ.isError ? 'SYSTEM.VIEW summary' : 'SUPER_ADMIN logs' },
              ]} />
              <div className="flex flex-wrap gap-2">
                <div className="flex-1 min-w-56"><ErpInput placeholder="Search error messages, components..." value={diagSearch} onChange={(e) => setDiagSearch(e.target.value)} /></div>
                <ErpSelect value={diagLevel} onChange={(e) => setDiagLevel(e.target.value)}>
                  <option value="ALL">All Levels</option>
                  <option value="ERROR">ERROR Only</option>
                  <option value="WARN">WARN Only</option>
                  <option value="INFO">INFO Only</option>
                </ErpSelect>
              </div>
              <ErpDataTable data={diagRows} columns={diagCols} onRowClick={(r) => setInspectDiag({ title: String(r.message ?? '').slice(0, 80), level: r.level, component: r.component, message: r.message, guidance: r.guidance, trace: r.trace })} emptyMessage="No diagnostic events found." />
            </div>
          ) : (
            <div className="erp-card p-6 space-y-3 text-xs">
              <div className="font-bold text-sm">Downloads &amp; Transfer Center</div>
              <p className="m-0 erp-fg-neutral">All exports, imports, templates, Email PDFs/Excels, and WhatsApp copies are managed in the full dedicated Downloads &amp; Transfer Center.</p>
              <ErpButton roleVariant="primary" size="sm" icon="export" onClick={() => openDeepLink({ moduleKey: 'DOWNLOAD', reference: '', source: 'Governance' })}>
                Open Downloads &amp; Transfer Center
              </ErpButton>
            </div>
          )}
        </section>
      </div>

      <AuditTimelineDrawer
        open={Boolean(timelineTarget)}
        title={`Audit Trail — ${timelineTarget?.ref ?? ''}`}
        entries={(timelineQ.data ?? []).map((ev) => ({
          id: String(ev.id),
          action: ev.action ?? 'LOG',
          actor: ev.createdBy ?? 'SYSTEM',
          timestamp: formatBusinessDateTime(ev.createdAt),
          changes: (ev.changes ?? []).length > 0
            ? (ev.changes ?? []).map((c) => ({ field: c.fieldName ?? 'field', before: c.oldValue ?? '—', after: c.newValue ?? '—' }))
            : [{ field: 'detail', before: '—', after: ev.detail ?? '—' }],
        }))}
        onClose={() => setTimelineTarget(null)}
      />

      <ModalFrame open={Boolean(inspectMatch)} title={`3-Way Match — ${inspectMatch?.billNumber ?? ''}`} icon="reconcile" onClose={() => setInspectMatch(null)}>
        {inspectMatch ? (
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div><span className="erp-fg-neutral">Supplier:</span> <strong>{inspectMatch.supplierName}</strong></div>
            <div><span className="erp-fg-neutral">PO Number:</span> <strong className="erp-mono">{inspectMatch.poNumber}</strong></div>
            <div><span className="erp-fg-neutral">PO Amount:</span> <strong className="erp-mono">{formatInr(inspectMatch.poAmount ?? 0)}</strong></div>
            <div><span className="erp-fg-neutral">GRN Value:</span> <strong className="erp-mono">{formatInr(inspectMatch.grnReceivedAmount ?? 0)}</strong></div>
            <div><span className="erp-fg-neutral">Billed Value:</span> <strong className="erp-mono">{formatInr(inspectMatch.billAmount ?? 0)}</strong></div>
            <div><span className="erp-fg-neutral">Variance:</span> <strong className="erp-mono erp-fg-danger">{formatInr(inspectMatch.varianceAmount ?? 0)}</strong></div>
          </div>
        ) : null}
      </ModalFrame>

      <ModalFrame
        open={Boolean(restoreTarget)}
        title={`Stage Restore — ${restoreTarget?.name ?? ''}`}
        subtitle="Type RESTORE to confirm staging this backup"
        icon="warning"
        size="sm"
        onClose={() => setRestoreTarget(null)}
        footer={
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" size="sm" onClick={() => setRestoreTarget(null)}>Cancel</ErpButton>
            <ErpButton
              roleVariant="delete"
              size="sm"
              disabled={restoreText.trim().toUpperCase() !== 'RESTORE' || stageRestoreMut.isPending}
              onClick={() => { if (restoreTarget) stageRestoreMut.mutate(restoreTarget.name); }}
            >
              Stage Restore
            </ErpButton>
          </div>
        }
      >
        <FormField label="Type RESTORE to confirm" htmlFor="bk-rst-confirm">
          <ErpInput id="bk-rst-confirm" value={restoreText} onChange={(e) => setRestoreText(e.target.value)} placeholder="RESTORE" />
        </FormField>
      </ModalFrame>

      <ModalFrame open={Boolean(inspectDiag)} size="lg" title={`Diagnostic Inspection — ${inspectDiag?.level ?? ''}`} subtitle={inspectDiag?.component} icon="diagnostic" onClose={() => setInspectDiag(null)}>
        {inspectDiag ? (
          <div className="space-y-3 text-xs">
            <div className="erp-card p-3"><div className="font-bold pb-1">What Happened</div><div>{inspectDiag.message}</div></div>
            {inspectDiag.guidance ? <div className="erp-card p-3"><div className="font-bold pb-1">Explanation &amp; Recommended Action</div><div>{inspectDiag.guidance}</div></div> : null}
            {inspectDiag.trace ? <pre className="erp-card p-3 erp-mono whitespace-pre-wrap break-all m-0 max-h-72 overflow-y-auto">{inspectDiag.trace}</pre> : null}
            <div className="flex justify-end">
              <ErpButton
                size="sm"
                roleVariant="primary"
                icon="ai"
                onClick={() => setAiDiagContext(`[${inspectDiag.level}] ${inspectDiag.component ?? ''}\n${inspectDiag.message}\n\n${inspectDiag.trace ?? ''}`)}
              >
                Analyze with AI
              </ErpButton>
            </div>
          </div>
        ) : null}
      </ModalFrame>
      <AiDiagnosisModal
        open={aiDiagContext !== null}
        initialContext={aiDiagContext ?? ''}
        onClose={() => setAiDiagContext(null)}
      />
    </>
  );
}
