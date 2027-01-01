import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu } from '../../components/erp/ActionMenu';
import {
  ErpButton,
  ErpDatePicker,
  ErpInput,
  ErpSelect,
  StatusBadge,
} from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { ExportMenu } from '../../components/erp/ExportMenu';
import { QuickDatePresetsBar } from '../../components/erp/FilterBars';
import { KpiCardRow, type KpiCardItem } from '../../components/erp/KpiCardRow';
import { useToast } from '../../components/erp/ToastProvider';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { RegisterPageTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import { useAuth } from '../../core/auth/permissions';
import {
  formatBusinessDateTime,
  resolveDatePreset,
  type QuickDatePreset,
} from '../../core/clock/businessClock';
import { triggerCsvDownload, triggerXlsxDownload } from '../../core/export/exportCsv';
import { openPrintableRegisterPdf, recordDownloadTransfer } from '../../core/export/exportRegister';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import { useSettings } from '../../core/settings/settingsStore';
import { EmailOutboxModal } from '../governance/components/EmailOutboxModal';

interface CommunicationRowDto {
  id: number;
  entityType?: string;
  entityId?: number;
  documentLabel?: string;
  channel?: string;
  recipient?: string;
  subject?: string;
  status?: string;
  errorMessage?: string;
  createdBy?: string;
  createdAt?: string;
}

function moduleKeyForEntity(entityType?: string): string | null {
  const t = (entityType ?? '').trim().toUpperCase();
  if (t.includes('SALE') && t.includes('RETURN')) return 'SALES_RETURN';
  if (t.includes('PURCHASE') && t.includes('RETURN')) return 'PURCHASE_RETURN';
  if (t.includes('CREDIT')) return 'CREDIT_NOTE';
  if (t.includes('DEBIT')) return 'DEBIT_NOTE';
  if (t.includes('QUOT')) return 'QUOTATION';
  if (t.includes('ENQUIR') || t.includes('FEEDBACK')) return 'ENQUIRY';
  if (t.includes('PURCHASE')) return 'PURCHASE';
  if (t.includes('SALE') || t.includes('INVOICE')) return 'SALE';
  return null;
}

function isoDatePart(ts?: string): string {
  if (!ts) return '';
  return ts.slice(0, 10);
}

export function CommunicationCenterPage() {
  const [search, setSearch] = useState('');
  const [channelFilter, setChannelFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [preset, setPreset] = useState<QuickDatePreset>('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [inspected, setInspected] = useState<CommunicationRowDto | null>(null);
  const [outboxOpen, setOutboxOpen] = useState(false);

  const { pushToast } = useToast();
  const { isAdmin, hasPermission } = useAuth();
  const { state: settings } = useSettings();
  const { pending, consumeForView, openDeepLink } = useDeepLink();

  const canExport = isAdmin || hasPermission('COMMUNICATION.EXPORT');

  useEffect(() => {
    const dl = consumeForView('communications');
    if (!dl?.reference) return;
    const ref = dl.reference.trim();
    const upper = ref.toUpperCase();
    if (upper === 'EMAIL' || upper === 'WHATSAPP') setChannelFilter(upper);
    else setSearch(ref);
  }, [pending, consumeForView]);

  const commsQ = useQuery({
    queryKey: ['support', 'communications'],
    queryFn: async ({ signal }) => {
      const res = await apiRequest<CommunicationRowDto[]>('/api/support/communications', { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const allRows = useMemo(() => commsQ.data ?? [], [commsQ.data]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allRows.filter((r) => {
      const ch = (r.channel ?? '').toUpperCase();
      const st = (r.status ?? '').toUpperCase();
      if (channelFilter !== 'ALL' && ch !== channelFilter) return false;
      if (statusFilter === 'SENT' && st !== 'SENT' && st !== 'DELIVERED') return false;
      if (statusFilter === 'FAILED' && st !== 'FAILED' && st !== 'ERROR') return false;
      if (statusFilter === 'PENDING' && (st === 'SENT' || st === 'DELIVERED' || st === 'FAILED' || st === 'ERROR')) return false;
      const d = isoDatePart(r.createdAt);
      if (fromDate && d && d < fromDate) return false;
      if (toDate && d && d > toDate) return false;
      if (!q) return true;
      return `${r.documentLabel ?? ''} ${r.entityType ?? ''} ${r.recipient ?? ''} ${r.subject ?? ''} ${r.createdBy ?? ''} ${r.errorMessage ?? ''}`.toLowerCase().includes(q);
    });
  }, [allRows, search, channelFilter, statusFilter, fromDate, toDate]);

  const sentCount = allRows.filter((r) => {
    const st = (r.status ?? '').toUpperCase();
    return st === 'SENT' || st === 'DELIVERED';
  }).length;
  const failedCount = allRows.filter((r) => {
    const st = (r.status ?? '').toUpperCase();
    return st === 'FAILED' || st === 'ERROR';
  }).length;
  const emailCount = allRows.filter((r) => (r.channel ?? '').toUpperCase() === 'EMAIL').length;
  const waCount = allRows.filter((r) => (r.channel ?? '').toUpperCase() === 'WHATSAPP').length;
  const deliveryRate = allRows.length > 0 ? ((sentCount / allRows.length) * 100).toFixed(1) : '0.0';

  const uniqueEmailRecipients = useMemo(() => {
    const set = new Set<string>();
    for (const r of allRows) {
      if ((r.channel ?? '').toUpperCase() !== 'EMAIL') continue;
      for (const tok of (r.recipient ?? '').split(/[;,]/)) {
        const clean = tok.trim().toLowerCase();
        if (clean) set.add(clean);
      }
    }
    return set.size;
  }, [allRows]);

  const kpis: KpiCardItem[] = [
    {
      id: 'all',
      label: 'Logged Activity',
      value: String(allRows.length),
      icon: 'email',
      tone: 'primary',
      pill: 'All',
      pillTone: 'neutral',
      sublabel: 'All communication events',
      onClick: () => { setChannelFilter('ALL'); setStatusFilter('ALL'); },
    },
    {
      id: 'ok',
      label: 'Delivered',
      value: String(sentCount),
      icon: 'approve',
      tone: 'success',
      pill: `${deliveryRate}%`,
      pillTone: 'success',
      sublabel: 'Delivered successfully',
      onClick: () => setStatusFilter('SENT'),
    },
    {
      id: 'fail',
      label: 'Failed',
      value: String(failedCount),
      icon: 'warning',
      tone: 'danger',
      pill: 'Filter',
      pillTone: 'danger',
      sublabel: 'Needs retry / attention',
      onClick: () => setStatusFilter('FAILED'),
    },
    {
      id: 'email',
      label: 'Email Dispatches',
      value: String(emailCount),
      icon: 'email',
      tone: 'purple',
      pill: 'SMTP',
      pillTone: 'info',
      sublabel: `${uniqueEmailRecipients} recipients reached`,
      onClick: () => setChannelFilter('EMAIL'),
    },
    {
      id: 'wa',
      label: 'WhatsApp',
      value: String(waCount),
      icon: 'whatsapp',
      tone: 'teal',
      pill: 'WAHA',
      pillTone: 'success',
      sublabel: 'Direct & document sends',
      onClick: () => setChannelFilter('WHATSAPP'),
    },
  ];

  const handleOpenLinked = (row: CommunicationRowDto) => {
    const mk = moduleKeyForEntity(row.entityType);
    if (!mk) {
      pushToast({ tone: 'info', title: 'No Linked View', body: `Entity type "${row.entityType || 'GENERAL'}" has no register deep link.` });
      return;
    }
    openDeepLink({
      moduleKey: mk,
      reference: row.documentLabel ?? '',
      recordId: row.entityId ?? null,
      source: 'Communication Center',
    });
  };

  const columns = useMemo<ColumnDef<CommunicationRowDto>[]>(
    () => [
      {
        accessorKey: 'createdAt',
        header: 'Date & Time',
        cell: ({ row }) => (row.original.createdAt ? formatBusinessDateTime(row.original.createdAt) : '—'),
      },
      {
        accessorKey: 'documentLabel',
        header: 'Document',
        cell: ({ row }) => {
          const label = row.original.documentLabel || `${row.original.entityType ?? 'DOC'} #${row.original.entityId ?? ''}`;
          const mk = moduleKeyForEntity(row.original.entityType);
          return mk ? (
            <ErpButton size="sm" roleVariant="ghost" icon="link" onClick={() => handleOpenLinked(row.original)}>
              <span className="erp-mono font-bold erp-fg-primary">{label}</span>
            </ErpButton>
          ) : (
            <span className="erp-mono font-bold">{label}</span>
          );
        },
      },
      {
        accessorKey: 'channel',
        header: 'Channel',
        cell: ({ row }) => {
          const ch = (row.original.channel ?? 'EMAIL').toUpperCase();
          return <StatusBadge status={ch} tone={ch === 'WHATSAPP' ? 'success' : 'indigo'} />;
        },
        meta: { align: 'center' },
      },
      {
        accessorKey: 'recipient',
        header: 'Recipients',
        cell: ({ row }) => row.original.recipient || '—',
      },
      {
        accessorKey: 'subject',
        header: 'Subject',
        cell: ({ row }) => row.original.subject || '—',
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => {
          const st = (row.original.status ?? 'PENDING').toUpperCase();
          const tone = st === 'SENT' || st === 'DELIVERED' ? 'success' : st === 'FAILED' || st === 'ERROR' ? 'danger' : 'warning';
          return <StatusBadge status={st} tone={tone} />;
        },
        meta: { align: 'center' },
      },
      {
        id: 'attempt',
        header: 'Attempt',
        meta: { align: 'center' },
        cell: ({ row }) => {
          const raw = (row.original as { attemptCount?: number; retryCount?: number }).attemptCount ?? (row.original as { retryCount?: number }).retryCount ?? 1;
          return <span className="erp-mono">{raw}</span>;
        },
      },
      {
        accessorKey: 'errorMessage',
        header: 'Result / Error',
        cell: ({ row }) => row.original.errorMessage ? <span className="erp-fg-danger text-xs">{row.original.errorMessage}</span> : <span className="erp-fg-success text-xs">OK</span>,
      },
      {
        accessorKey: 'createdBy',
        header: 'Created By',
        cell: ({ row }) => row.original.createdBy || 'System',
      },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => {
          const r = row.original;
          const mk = moduleKeyForEntity(r.entityType);
          return (
            <ActionMenu items={[
              { id: 'view', label: 'Inspect Transmission', icon: 'view', onSelect: () => setInspected(r) },
              ...(mk ? [{ id: 'open', label: 'Open Linked Document', icon: 'link' as const, onSelect: () => handleOpenLinked(r) }] : []),
              {
                id: 'copy',
                label: 'Copy Recipient(s)',
                icon: 'duplicate',
                disabled: !r.recipient,
                onSelect: () => {
                  void navigator.clipboard?.writeText(r.recipient ?? '');
                  pushToast({ tone: 'info', title: 'Copied Recipients', body: r.recipient });
                },
              },
            ]} />
          );
        },
        meta: { align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const exportExcel = () => {
    triggerXlsxDownload(
      'communication-center.xlsx',
      'Communications',
      ['ID', 'Timestamp', 'Channel', 'Document', 'Entity Type', 'Recipient', 'Subject', 'Status', 'Sent By', 'Error'],
      filtered.map((r) => [r.id, r.createdAt ?? '', r.channel ?? '', r.documentLabel ?? '', r.entityType ?? '', r.recipient ?? '', r.subject ?? '', r.status ?? '', r.createdBy ?? '', r.errorMessage ?? ''])
    );
    recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'XLSX', moduleName: 'COMMUNICATION', fileName: 'communication-center.xlsx', status: 'COMPLETED' });
  };

  const exportCsv = () => {
    triggerCsvDownload(
      'communication-center.csv',
      ['ID', 'Timestamp', 'Channel', 'Document', 'Entity Type', 'Recipient', 'Subject', 'Status', 'Sent By', 'Error'],
      filtered.map((r) => [r.id, r.createdAt ?? '', r.channel ?? '', r.documentLabel ?? '', r.entityType ?? '', r.recipient ?? '', r.subject ?? '', r.status ?? '', r.createdBy ?? '', r.errorMessage ?? ''])
    );
    recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'CSV', moduleName: 'COMMUNICATION', fileName: 'communication-center.csv', status: 'COMPLETED' });
  };

  const exportPdf = () =>
    openPrintableRegisterPdf({
      title: 'Communication Center Log',
      companyName: settings.companyName,
      subtitle: `${filtered.length} record(s) • Delivery Rate ${deliveryRate}%`,
      headers: ['Timestamp', 'Channel', 'Document', 'Recipient', 'Status', 'Sent By'],
      rows: filtered.map((r) => [formatBusinessDateTime(r.createdAt), r.channel ?? '', r.documentLabel ?? '', r.recipient ?? '', r.status ?? '', r.createdBy ?? 'System']),
      moduleName: 'COMMUNICATION',
    });

  return (
    <>
      <RegisterPageTemplate
        title="Communication Center"
        subtitle="Audit log for all outbound Email & WhatsApp transmissions (/api/support/communications)"
        icon="email"
        actions={
          <div className="flex flex-wrap gap-2">
            <ErpButton size="sm" roleVariant="secondary" icon="settings" onClick={() => openDeepLink({ moduleKey: 'SETTINGS', reference: '', source: 'Communication Center' })}>
              Email Settings
            </ErpButton>
            <ErpButton size="sm" roleVariant="secondary" icon="email" onClick={() => setOutboxOpen(true)}>
              Email Outbox
            </ErpButton>
            {canExport ? <ExportMenu onExportExcel={exportExcel} onExportCsv={exportCsv} onExportPdf={exportPdf} /> : null}
            <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void commsQ.refetch()}>
              Refresh
            </ErpButton>
          </div>
        }
        kpis={<KpiCardRow items={kpis} />}
        filters={
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex-1 min-w-56">
                <ErpInput
                  placeholder="Search document #, recipient, subject, error or user..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <ErpSelect value={channelFilter} onChange={(e) => setChannelFilter(e.target.value)}>
                <option value="ALL">All Channels</option>
                <option value="EMAIL">EMAIL</option>
                <option value="WHATSAPP">WHATSAPP</option>
              </ErpSelect>
              <ErpSelect value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="ALL">All Statuses</option>
                <option value="SENT">Delivered / Sent</option>
                <option value="FAILED">Failed / Error</option>
                <option value="PENDING">Pending / Other</option>
              </ErpSelect>
              <span className="text-xs font-semibold erp-fg-neutral">From</span>
              <ErpDatePicker value={fromDate} onChange={setFromDate} />
              <span className="text-xs font-semibold erp-fg-neutral">To</span>
              <ErpDatePicker value={toDate} onChange={setToDate} />
              <ErpButton
                size="sm"
                roleVariant="secondary"
                icon="filter"
                onClick={() => {
                  setSearch('');
                  setChannelFilter('ALL');
                  setStatusFilter('ALL');
                  setPreset('ALL');
                  setFromDate('');
                  setToDate('');
                }}
              >
                Reset
              </ErpButton>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <QuickDatePresetsBar
                value={preset}
                onChange={(p) => {
                  const r = resolveDatePreset(p);
                  setPreset(p);
                  setFromDate(r.from ?? '');
                  setToDate(r.to ?? '');
                }}
              />
              {canExport ? (
                <div className="flex flex-wrap gap-2">
                  <ErpButton size="sm" roleVariant="export" icon="excel" onClick={exportExcel}>Export Excel</ErpButton>
                  <ErpButton size="sm" roleVariant="secondary" icon="pdf" onClick={exportPdf}>Export PDF</ErpButton>
                </div>
              ) : null}
            </div>
          </div>
        }
        table={
          <ErpDataTable
            data={filtered}
            columns={columns}
            isLoading={commsQ.isLoading}
            onRowClick={(r) => setInspected(r)}
            emptyMessage="No communication logs match the current filters."
          />
        }
      />

      <ModalFrame
        open={Boolean(inspected)}
        size="lg"
        icon={inspected?.channel?.toUpperCase() === 'WHATSAPP' ? 'whatsapp' : 'email'}
        title={`Transmission Details — ${inspected?.documentLabel || `#${inspected?.id ?? ''}`}`}
        subtitle={inspected?.createdAt ? formatBusinessDateTime(inspected.createdAt) : undefined}
        onClose={() => setInspected(null)}
      >
        {inspected ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="erp-card p-2.5">
                <div className="erp-fg-neutral">Channel</div>
                <StatusBadge status={(inspected.channel ?? 'EMAIL').toUpperCase()} tone={inspected.channel?.toUpperCase() === 'WHATSAPP' ? 'success' : 'indigo'} />
              </div>
              <div className="erp-card p-2.5">
                <div className="erp-fg-neutral">Status</div>
                <StatusBadge status={(inspected.status ?? 'PENDING').toUpperCase()} tone={inspected.status?.toUpperCase() === 'FAILED' ? 'danger' : 'success'} />
              </div>
              <div className="erp-card p-2.5">
                <div className="erp-fg-neutral">Entity Type</div>
                <strong>{inspected.entityType || '—'}</strong>
              </div>
              <div className="erp-card p-2.5">
                <div className="erp-fg-neutral">Sent By</div>
                <strong>{inspected.createdBy || 'System'}</strong>
              </div>
            </div>
            <div className="erp-card p-3 space-y-1.5">
              <div><span className="erp-fg-neutral">Recipient(s): </span><strong className="erp-mono">{inspected.recipient || '—'}</strong></div>
              <div><span className="erp-fg-neutral">Subject / Summary: </span><strong>{inspected.subject || '—'}</strong></div>
            </div>
            {inspected.errorMessage ? (
              <div className="erp-card p-3 erp-tone-danger">
                <div className="font-bold">Error Details</div>
                <div className="erp-mono mt-1">{inspected.errorMessage}</div>
              </div>
            ) : null}
            <div className="flex flex-wrap justify-end gap-2">
              {moduleKeyForEntity(inspected.entityType) ? (
                <ErpButton size="sm" roleVariant="primary" icon="link" onClick={() => { handleOpenLinked(inspected); setInspected(null); }}>
                  Open Linked Document
                </ErpButton>
              ) : null}
              <ErpButton
                size="sm"
                roleVariant="secondary"
                icon="duplicate"
                disabled={!inspected.recipient}
                onClick={() => {
                  void navigator.clipboard?.writeText(inspected.recipient ?? '');
                  pushToast({ tone: 'info', title: 'Copied Recipients' });
                }}
              >
                Copy Recipients
              </ErpButton>
              <ErpButton size="sm" roleVariant="ghost" onClick={() => setInspected(null)}>Close</ErpButton>
            </div>
          </div>
        ) : null}
      </ModalFrame>
      <EmailOutboxModal open={outboxOpen} onClose={() => setOutboxOpen(false)} />
    </>
  );
}
