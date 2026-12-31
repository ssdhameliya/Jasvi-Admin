import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ErpButton, ErpIcon, ErpInput, ErpPillTab, StatusBadge } from './ErpControls';
import { ModalFrame } from './dialogs/ErpModals';
import { useToast } from './ToastProvider';
import { apiRequest } from '../../core/api/httpClient';
import { formatBusinessDateTime } from '../../core/clock/businessClock';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import type { IconKey, SemanticTone } from '../../core/ui/iconRegistry';

export interface NotificationItem {
  id: number;
  title?: string;
  message?: string;
  severity?: string;
  category?: string;
  read?: boolean;
  targetFxml?: string;
  referenceNo?: string;
  moduleKey?: string;
  recordId?: number | null;
  actionCode?: string;
  createdAt?: number;
}

interface ResolvedRecordDto {
  found: boolean;
  moduleKey?: string;
  recordId?: number;
  reference?: string;
  targetFxml?: string;
}

const ALL_FILTER = 'All Notifications';

/** Exact 27 base filters from Jasvi-Desktop NotificationCenterController.java */
const BASE_FILTERS: readonly string[] = [
  ALL_FILTER,
  'Unread',
  'Action Needed',
  'Approval',
  'Sales',
  'Purchases',
  'Quotations',
  'Returns',
  'Payments',
  'Inventory',
  'Banking',
  'Reports',
  'Reminders',
  'Communication',
  'GST',
  'EWay',
  'Tally',
  'Ledger',
  'CRM',
  'Barcode',
  'Imports',
  'Licensing',
  'Sync',
  'Security',
  'System',
  'Update',
  'Backup',
];

const ACTION_CODES = new Set([
  'APPROVE',
  'REVIEW',
  'RESOLVE',
  'PAY',
  'PAYMENT',
  'RECONCILE',
  'COMPLETE',
  'EXECUTE',
  'CHECK',
  'INSTALL',
]);

function displayCategory(raw: string | undefined): string {
  const c = (raw ?? '').trim().toLowerCase();
  if (!c) return 'System';
  if (c.includes('approv') || c.includes('maker')) return 'Approval';
  if (c.includes('sale') && !c.includes('return')) return 'Sales';
  if (c.includes('purch') && !c.includes('return')) return 'Purchases';
  if (c.includes('quot')) return 'Quotations';
  if (c.includes('return')) return 'Returns';
  if (c.includes('pay') || c.includes('refund')) return 'Payments';
  if (c.includes('inv') || c.includes('stock')) return 'Inventory';
  if (c.includes('bank') || c.includes('exp')) return 'Banking';
  if (c.includes('report')) return 'Reports';
  if (c.includes('remind')) return 'Reminders';
  if (c.includes('comm') || c.includes('email') || c.includes('whatsapp')) return 'Communication';
  if (c.includes('eway') || c.includes('e-way')) return 'EWay';
  if (c.includes('gst')) return 'GST';
  if (c.includes('tally')) return 'Tally';
  if (c.includes('ledger') || c.includes('gl')) return 'Ledger';
  if (c.includes('crm')) return 'CRM';
  if (c.includes('barcode')) return 'Barcode';
  if (c.includes('import')) return 'Imports';
  if (c.includes('licens')) return 'Licensing';
  if (c.includes('sync')) return 'Sync';
  if (c.includes('secur') || c.includes('auth') || c.includes('user')) return 'Security';
  if (c.includes('update')) return 'Update';
  if (c.includes('backup')) return 'Backup';
  return 'System';
}

function categoryIcon(cat: string): IconKey {
  switch (cat) {
    case 'Unread':
    case ALL_FILTER:
      return 'notification';
    case 'Action Needed':
      return 'warning';
    case 'Approval':
      return 'makerChecker';
    case 'Sales':
      return 'sales';
    case 'Purchases':
      return 'purchase';
    case 'Quotations':
      return 'quotation';
    case 'Returns':
      return 'return';
    case 'Payments':
      return 'payment';
    case 'Inventory':
      return 'inventory';
    case 'Banking':
      return 'bank';
    case 'Reports':
      return 'statement';
    case 'Reminders':
      return 'clock';
    case 'Communication':
      return 'email';
    case 'GST':
      return 'tax';
    case 'EWay':
      return 'challan';
    case 'Tally':
      return 'transfer';
    case 'Ledger':
      return 'ledger';
    case 'CRM':
      return 'customer';
    case 'Barcode':
      return 'barcode';
    case 'Imports':
      return 'import';
    case 'Licensing':
      return 'key';
    case 'Sync':
      return 'activity';
    case 'Security':
      return 'security';
    case 'Update':
      return 'refresh';
    case 'Backup':
      return 'database';
    default:
      return 'settings';
  }
}

function categoryTone(cat: string): SemanticTone {
  switch (cat) {
    case 'Unread':
    case 'Approval':
      return 'purple';
    case 'Action Needed':
    case 'Reminders':
    case 'GST':
      return 'warning';
    case 'Security':
      return 'danger';
    case 'Payments':
    case 'Communication':
      return 'success';
    case 'Purchases':
      return 'orange';
    case 'Inventory':
    case 'EWay':
    case 'Backup':
      return 'teal';
    case 'Sales':
      return 'primary';
    case 'Quotations':
    case 'Update':
      return 'indigo';
    default:
      return 'info';
  }
}

function isActionable(n: NotificationItem): boolean {
  if (displayCategory(n.category) === 'Approval') return true;
  const code = (n.actionCode ?? '').trim().toUpperCase();
  return ACTION_CODES.has(code);
}

function canOpenRecord(n: NotificationItem | null): boolean {
  if (!n) return false;
  return Boolean(n.recordId || (n.referenceNo && n.referenceNo.trim()) || (n.targetFxml && n.targetFxml.trim()));
}

function formatNotifTime(ts: number | undefined): string {
  if (!ts || !Number.isFinite(ts)) return '—';
  const ms = ts < 1_000_000_000_000 ? ts * 1000 : ts;
  return formatBusinessDateTime(new Date(ms));
}

export function NotificationCenterModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const { pushToast } = useToast();
  const { openDeepLink } = useDeepLink();

  const [category, setCategory] = useState<string>(ALL_FILTER);
  const [searchInput, setSearchInput] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [dismissTarget, setDismissTarget] = useState<NotificationItem | null>(null);
  const [resolving, setResolving] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearchTerm(searchInput.trim().toLowerCase()), 180);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const notifQuery = useQuery({
    queryKey: ['insights', 'notifications', 'center'],
    enabled: open,
    queryFn: async ({ signal }) =>
      (await apiRequest<NotificationItem[]>('/api/insights/notifications?limit=500', { signal })).data ?? [],
  });

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ['insights', 'notifications', 'center'] });
    void qc.invalidateQueries({ queryKey: ['insights', 'shell-counts'] });
  };

  const markAllReadMut = useMutation({
    mutationFn: async () => apiRequest('/api/insights/notifications/read-all', { method: 'POST' }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'All notifications marked read' });
      invalidateAll();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Notification Error', body: err instanceof Error ? err.message : 'Error' }),
  });

  const toggleReadMut = useMutation({
    mutationFn: async ({ id, markAsRead }: { id: number; markAsRead: boolean }) =>
      apiRequest(`/api/insights/notifications/${id}/${markAsRead ? 'read' : 'unread'}`, { method: 'POST' }),
    onSuccess: (_, vars) => {
      pushToast({ tone: 'success', title: vars.markAsRead ? 'Marked read' : 'Marked unread' });
      invalidateAll();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Notification Error', body: err instanceof Error ? err.message : 'Error' }),
  });

  const deleteMut = useMutation({
    mutationFn: async (id: number) => apiRequest(`/api/insights/notifications/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setDismissTarget(null);
      pushToast({ tone: 'success', title: 'Notification dismissed' });
      invalidateAll();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Dismiss Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const clearHistoryMut = useMutation({
    mutationFn: async () => apiRequest('/api/insights/notifications', { method: 'DELETE' }),
    onSuccess: () => {
      setClearConfirmOpen(false);
      setSelectedId(null);
      pushToast({ tone: 'success', title: 'Notifications cleared', body: 'Your notification history was cleared.' });
      invalidateAll();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Clear Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const allItems = useMemo(() => notifQuery.data ?? [], [notifQuery.data]);

  const counts = useMemo(() => {
    let unread = 0;
    let action = 0;
    const byCat = new Map<string, number>();
    for (const item of allItems) {
      if (!item.read) unread += 1;
      if (isActionable(item)) action += 1;
      const cat = displayCategory(item.category);
      byCat.set(cat, (byCat.get(cat) ?? 0) + 1);
    }
    return { total: allItems.length, unread, action, byCat };
  }, [allItems]);

  const categoryOptions = useMemo(() => {
    const out: { name: string; count: number }[] = BASE_FILTERS.map((name) => ({
      name,
      count:
        name === ALL_FILTER
          ? counts.total
          : name === 'Unread'
            ? counts.unread
            : name === 'Action Needed'
              ? counts.action
              : (counts.byCat.get(name) ?? 0),
    }));
    for (const [k, v] of counts.byCat.entries()) {
      if (!BASE_FILTERS.includes(k)) out.push({ name: k, count: v });
    }
    return out;
  }, [counts]);

  const visibleItems = useMemo(() => {
    return allItems.filter((item) => {
      const cat = displayCategory(item.category);
      if (category === 'Unread' && item.read) return false;
      if (category === 'Action Needed' && !isActionable(item)) return false;
      if (category !== ALL_FILTER && category !== 'Unread' && category !== 'Action Needed' && cat !== category) return false;
      if (!searchTerm) return true;
      const hay = `${item.title ?? ''} ${item.message ?? ''} ${item.referenceNo ?? ''} ${item.category ?? ''} ${item.moduleKey ?? ''}`.toLowerCase();
      return hay.includes(searchTerm);
    });
  }, [allItems, category, searchTerm]);

  const selectedItem = useMemo(() => {
    if (selectedId !== null) {
      const match = visibleItems.find((i) => i.id === selectedId);
      if (match) return match;
    }
    return visibleItems[0] ?? null;
  }, [visibleItems, selectedId]);

  const handleOpenRecord = async (item: NotificationItem) => {
    // Auto mark-read on open matching NotificationCenterController.java:154
    if (!item.read) {
      void apiRequest(`/api/insights/notifications/${item.id}/read`, { method: 'POST' })
        .then(() => invalidateAll())
        .catch(() => {
          // Ignore silent mark-read failure
        });
    }

    let moduleKey = item.moduleKey ?? item.category;
    let targetFxml = item.targetFxml;
    let recordId = item.recordId ?? undefined;
    let reference = item.referenceNo;

    // Exact-record fallback resolver matching NotificationService.resolveExact
    if (!recordId && reference && reference.trim()) {
      setResolving(true);
      try {
        const res = await apiRequest<ResolvedRecordDto>(
          `/api/support/resolve-record?moduleKey=${encodeURIComponent(moduleKey ?? '')}&reference=${encodeURIComponent(reference.trim())}`
        );
        if (res.data?.found) {
          moduleKey = res.data.moduleKey ?? moduleKey;
          targetFxml = res.data.targetFxml ?? targetFxml;
          recordId = res.data.recordId ?? recordId;
          reference = res.data.reference ?? reference;
        }
      } catch {
        // Proceed with raw link payload
      } finally {
        setResolving(false);
      }
    }

    const ok = openDeepLink({
      moduleKey,
      targetFxml,
      reference,
      recordId,
      source: `Notification #${item.id}`,
    });
    if (ok) {
      onClose();
    } else {
      pushToast({ tone: 'warning', title: 'No Deep Link Target', body: item.referenceNo ?? item.title ?? 'Informational alert.' });
    }
  };

  return (
    <ModalFrame
      open={open}
      size="workspace"
      title="Notification Center"
      subtitle="Review alerts, take action and travel directly to the exact related ERP record."
      icon="notification"
      onClose={onClose}
    >
      <div className="nc-shell">
        <div className="flex flex-wrap items-center justify-end gap-2">
          <ErpButton
            roleVariant="approve"
            size="sm"
            icon="approve"
            disabled={allItems.length === 0 || markAllReadMut.isPending}
            onClick={() => markAllReadMut.mutate()}
          >
            Mark All Read
          </ErpButton>
          <ErpButton
            roleVariant="secondary"
            size="sm"
            icon="refresh"
            disabled={notifQuery.isFetching}
            onClick={() => void notifQuery.refetch()}
          >
            Refresh
          </ErpButton>
          <ErpButton
            roleVariant="delete"
            size="sm"
            icon="delete"
            disabled={allItems.length === 0 || clearHistoryMut.isPending}
            onClick={() => setClearConfirmOpen(true)}
          >
            Clear History
          </ErpButton>
        </div>

        <div className="nc-search-bar">
          <ErpIcon name="search" size={16} tone="primary" />
          <ErpInput
            value={searchInput}
            placeholder="Search notification, reference, module or message…"
            onChange={(e) => setSearchInput(e.target.value)}
          />
          <StatusBadge
            status={notifQuery.isFetching ? 'Loading…' : `${visibleItems.length} shown • ${counts.unread} unread`}
            tone="info"
          />
        </div>

        <div className="nc-kpi-row">
          <div className="nc-kpi-card nc-kpi-all">
            <div className="nc-kpi-icon"><ErpIcon name="folder" size={18} tone="info" /></div>
            <div>
              <div className="text-xs font-bold erp-fg-info">All</div>
              <div className="text-xl font-extrabold erp-fg-info">{counts.total}</div>
            </div>
          </div>
          <div className="nc-kpi-card nc-kpi-unread">
            <div className="nc-kpi-icon"><ErpIcon name="notification" size={18} tone="purple" /></div>
            <div>
              <div className="text-xs font-bold erp-fg-purple">Unread</div>
              <div className="text-xl font-extrabold erp-fg-purple">{counts.unread}</div>
            </div>
          </div>
          <div className="nc-kpi-card nc-kpi-action">
            <div className="nc-kpi-icon"><ErpIcon name="warning" size={18} tone="warning" /></div>
            <div>
              <div className="text-xs font-bold erp-fg-warning">Action Needed</div>
              <div className="text-xl font-extrabold erp-fg-warning">{counts.action}</div>
            </div>
          </div>
        </div>

        <div className="nc-body">
          <aside className="nc-rail">
            <div className="erp-field-hint font-bold uppercase tracking-wider">FILTERS</div>
            <div className="font-bold text-sm">Categories</div>
            <div className="nc-rail-list">
              {categoryOptions.map((opt) => (
                <ErpPillTab
                  key={opt.name}
                  active={category === opt.name}
                  tone={categoryTone(opt.name)}
                  icon={categoryIcon(opt.name)}
                  onClick={() => setCategory(opt.name)}
                >
                  {`${opt.name} (${opt.count})`}
                </ErpPillTab>
              ))}
            </div>
          </aside>

          <section className="nc-list-shell min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <span className="font-bold text-sm">Notifications</span>
              <span className="erp-field-hint">Double-click to open linked record</span>
            </div>
            <div className="nc-list-scroll">
              {notifQuery.error ? (
                <div className="erp-settings-subcard erp-tone-danger text-xs font-semibold">
                  Failed to load notifications: {notifQuery.error instanceof Error ? notifQuery.error.message : 'Error'}
                </div>
              ) : notifQuery.isLoading ? (
                <div className="erp-field-hint p-3">Loading notifications…</div>
              ) : visibleItems.length === 0 ? (
                <div className="erp-field-hint p-3">No notifications match this filter.</div>
              ) : (
                visibleItems.map((item) => {
                  const cat = displayCategory(item.category);
                  const unread = !item.read;
                  const act = isActionable(item);
                  const isSelected = selectedItem?.id === item.id;
                  return (
                    <div
                      key={item.id}
                      className={`nc-row ${unread ? 'nc-row-unread' : ''} ${isSelected ? 'nc-row-selected' : ''}`.trim()}
                      onClick={() => setSelectedId(item.id)}
                      onDoubleClick={() => void handleOpenRecord(item)}
                    >
                      <div className="nc-icon-well">
                        <ErpIcon name={categoryIcon(cat)} size={15} tone={categoryTone(cat)} />
                      </div>
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-xs erp-fg-primary">{item.title || 'Notification'}</span>
                          <StatusBadge status={cat} tone={categoryTone(cat)} />
                          {unread ? <StatusBadge status="NEW" tone="purple" /> : null}
                          {act ? <StatusBadge status="ACTION" tone="warning" /> : null}
                        </div>
                        {item.message ? <div className="text-xs erp-fg-secondary line-clamp-2">{item.message}</div> : null}
                        <div className="flex flex-wrap items-center justify-between gap-2 erp-field-hint">
                          <span>{cat}{item.referenceNo ? ` • ${item.referenceNo}` : ''}</span>
                          <span className="erp-mono">{formatNotifTime(item.createdAt)}</span>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          <aside className="nc-detail-shell">
            <div className="flex items-center gap-2">
              <div className="nc-icon-well">
                <ErpIcon
                  name={selectedItem ? categoryIcon(displayCategory(selectedItem.category)) : 'notification'}
                  size={16}
                  tone={selectedItem ? categoryTone(displayCategory(selectedItem.category)) : 'info'}
                />
              </div>
              <span className="font-bold text-sm">Notification Details</span>
            </div>

            <div className="nc-detail-card">
              {selectedItem ? (
                <>
                  <div className="font-bold text-sm erp-fg-primary">{selectedItem.title || 'Notification'}</div>
                  <div className="text-xs erp-fg-secondary whitespace-pre-wrap">
                    {selectedItem.message || 'No additional detail provided.'}
                  </div>
                  <div className="border-t pt-2 space-y-1 erp-field-hint">
                    <div><strong>Category:</strong> {displayCategory(selectedItem.category)}</div>
                    <div><strong>Severity:</strong> {selectedItem.severity || 'INFO'}</div>
                    <div><strong>Status:</strong> {selectedItem.read ? 'Read' : 'Unread'}</div>
                    <div><strong>Time:</strong> <span className="erp-mono">{formatNotifTime(selectedItem.createdAt)}</span></div>
                    <div><strong>Reference:</strong> <span className="erp-mono">{selectedItem.referenceNo || 'Informational (no linked record)'}</span></div>
                  </div>
                </>
              ) : (
                <>
                  <div className="font-bold text-sm">Select a notification</div>
                  <div className="erp-field-hint">Choose an item from the list to see its details and available actions.</div>
                </>
              )}
            </div>

            <div className="space-y-2">
              <ErpButton
                roleVariant="primary"
                size="sm"
                icon="view"
                className="w-full justify-center"
                disabled={!canOpenRecord(selectedItem) || resolving}
                onClick={() => { if (selectedItem) void handleOpenRecord(selectedItem); }}
              >
                {resolving ? 'Resolving…' : 'Open Record'}
              </ErpButton>
              <div className="grid grid-cols-2 gap-2">
                <ErpButton
                  roleVariant="secondary"
                  size="sm"
                  icon="approve"
                  disabled={!selectedItem || toggleReadMut.isPending}
                  onClick={() => {
                    if (selectedItem) toggleReadMut.mutate({ id: selectedItem.id, markAsRead: !selectedItem.read });
                  }}
                >
                  {selectedItem?.read ? 'Mark Unread' : 'Mark Read'}
                </ErpButton>
                <ErpButton
                  roleVariant="delete"
                  size="sm"
                  icon="delete"
                  disabled={!selectedItem || deleteMut.isPending}
                  onClick={() => { if (selectedItem) setDismissTarget(selectedItem); }}
                >
                  Dismiss
                </ErpButton>
              </div>
            </div>
          </aside>
        </div>
      </div>

      <ModalFrame
        open={clearConfirmOpen}
        size="sm"
        title="Clear My Notification History?"
        subtitle="This clears notification history only for your signed-in user. Other users are not affected."
        icon="warning"
        onClose={() => setClearConfirmOpen(false)}
        footer={
          <>
            <ErpButton roleVariant="secondary" size="sm" onClick={() => setClearConfirmOpen(false)}>Cancel</ErpButton>
            <ErpButton roleVariant="delete" size="sm" icon="delete" disabled={clearHistoryMut.isPending} onClick={() => clearHistoryMut.mutate()}>
              Clear History
            </ErpButton>
          </>
        }
      >
        <p className="text-sm m-0">Remove all {counts.total} notifications from your history?</p>
      </ModalFrame>

      <ModalFrame
        open={dismissTarget !== null}
        size="sm"
        title="Dismiss Notification"
        subtitle="This notification will be permanently removed from your history."
        icon="delete"
        onClose={() => setDismissTarget(null)}
        footer={
          <>
            <ErpButton roleVariant="secondary" size="sm" onClick={() => setDismissTarget(null)}>Cancel</ErpButton>
            <ErpButton
              roleVariant="delete"
              size="sm"
              icon="delete"
              disabled={deleteMut.isPending}
              onClick={() => { if (dismissTarget) deleteMut.mutate(dismissTarget.id); }}
            >
              Dismiss
            </ErpButton>
          </>
        }
      >
        <p className="text-sm m-0">Dismiss notification &ldquo;{dismissTarget?.title ?? ''}&rdquo;?</p>
      </ModalFrame>
    </ModalFrame>
  );
}
