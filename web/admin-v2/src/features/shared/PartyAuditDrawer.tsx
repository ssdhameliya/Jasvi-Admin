import { useQuery } from '@tanstack/react-query';
import { AuditTimelineDrawer, type AuditDiffEntry } from '../../components/erp/dialogs/ErpModals';
import { apiRequest } from '../../core/api/httpClient';
import { formatBusinessDateTime } from '../../core/clock/businessClock';

interface AuditChangeRow {
  id: number;
  fieldName?: string;
  oldValue?: string;
  newValue?: string;
}

interface AuditEventRow {
  id: number;
  entityType?: string;
  entityId?: number;
  referenceNo?: string;
  action?: string;
  category?: string;
  detail?: string;
  createdBy?: string;
  createdAt?: string;
  changes?: AuditChangeRow[];
}

export function RecordAuditDrawer({
  open,
  entityType,
  entityId,
  referenceLabel,
  onClose,
}: {
  open: boolean;
  entityType: 'CUSTOMER' | 'SUPPLIER' | 'ITEM';
  entityId?: number | null;
  referenceLabel?: string;
  onClose: () => void;
}) {
  const q = useQuery({
    queryKey: ['audit', 'record', entityType, entityId],
    enabled: open && entityId != null && entityId > 0,
    queryFn: async ({ signal }) =>
      (await apiRequest<AuditEventRow[]>(`/api/audit/record?type=${encodeURIComponent(entityType)}&id=${entityId}`, { signal })).data ?? [],
  });

  const entries: AuditDiffEntry[] = (q.data ?? []).map((ev) => ({
    id: String(ev.id),
    action: ev.action ?? ev.category ?? 'EVENT',
    actor: ev.createdBy ?? 'System',
    timestamp: ev.createdAt ? formatBusinessDateTime(ev.createdAt) : '',
    correlationId: ev.referenceNo || undefined,
    changes:
      ev.changes && ev.changes.length > 0
        ? ev.changes.map((c) => ({
            field: c.fieldName ?? 'Field',
            before: c.oldValue ?? '—',
            after: c.newValue ?? '—',
          }))
        : ev.detail
          ? [{ field: 'Detail', before: '—', after: ev.detail }]
          : [],
  }));

  return (
    <AuditTimelineDrawer
      open={open}
      title={`Audit Trail — ${referenceLabel || entityType}`}
      entries={entries}
      onClose={onClose}
    />
  );
}
