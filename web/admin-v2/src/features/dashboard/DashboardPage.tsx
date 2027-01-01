import { useQuery } from '@tanstack/react-query';
import { ErpButton, ErpIcon, StatusBadge } from '../../components/erp/ErpControls';
import { KpiCardRow, type KpiCardItem } from '../../components/erp/KpiCardRow';
import { Analytics360Template } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import { formatBusinessDate, formatBusinessDateTime, formatInr } from '../../core/clock/businessClock';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';

/** Exact v12.0.24 InsightDtos.DashboardBundle */
export interface DashboardSnapshotDto {
  period?: string;
  products?: number;
  customers?: number;
  invoices?: number;
  purchases?: number;
  lowStock?: number;
  salesValue?: number;
  purchaseValue?: number;
  receivables?: number;
  payables?: number;
  openReceivables?: number;
  openPayables?: number;
  cash?: number;
  openReminders?: number;
  overdueReminders?: number;
}

export interface ActivityDto {
  type?: string;
  number?: string;
  party?: string;
  date?: string;
  amount?: number;
}

export interface NotificationDto {
  id?: number | string;
  title?: string;
  message?: string;
  severity?: string;
  category?: string;
  moduleKey?: string;
  targetFxml?: string;
  recordId?: number;
  referenceNo?: string;
  read?: boolean;
  createdAt?: number | string;
}

export interface DashboardBundleDto {
  snapshot?: DashboardSnapshotDto;
  recent?: ActivityDto[];
  topCustomers?: string[];
  ageing?: string[];
  activities?: NotificationDto[];
}

interface ReminderRow {
  id?: number | string;
  title?: string;
  dueDate?: string;
  status?: string;
  priority?: string;
}

export function DashboardPage() {
  const { openDeepLink } = useDeepLink();
  const dashboardQuery = useQuery({
    queryKey: ['insights', 'dashboard'],
    queryFn: async ({ signal }) =>
      (await apiRequest<DashboardBundleDto>('/api/insights/dashboard', { signal })).data,
  });

  const notificationsQuery = useQuery({
    queryKey: ['insights', 'notifications'],
    queryFn: async ({ signal }) => {
      const res = await apiRequest<NotificationDto[]>('/api/insights/notifications', { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const remindersQuery = useQuery({
    queryKey: ['insights', 'reminders'],
    queryFn: async ({ signal }) => {
      const res = await apiRequest<ReminderRow[]>('/api/insights/reminders', { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const snap = dashboardQuery.data?.snapshot;
  const kpis: KpiCardItem[] = [
    {
      id: 'sales',
      label: 'Sales Value',
      value: formatInr(snap?.salesValue ?? 0),
      icon: 'sales',
      tone: 'success',
      sublabel: `${snap?.invoices ?? 0} invoices`,
      onClick: () => openDeepLink({ moduleKey: 'SALE', reference: '', source: 'Dashboard KPI' }),
    },
    {
      id: 'purchases',
      label: 'Purchase Value',
      value: formatInr(snap?.purchaseValue ?? 0),
      icon: 'purchase',
      tone: 'orange',
      sublabel: `${snap?.purchases ?? 0} bills`,
      onClick: () => openDeepLink({ moduleKey: 'PURCHASE', reference: '', source: 'Dashboard KPI' }),
    },
    {
      id: 'receivables',
      label: 'Receivables',
      value: formatInr(snap?.receivables ?? 0),
      icon: 'wallet',
      tone: 'primary',
      sublabel: `${snap?.openReceivables ?? 0} open`,
      onClick: () => openDeepLink({ moduleKey: 'AGING_ANALYSIS', reference: '', source: 'Dashboard KPI' }),
    },
    {
      id: 'payables',
      label: 'Payables',
      value: formatInr(snap?.payables ?? 0),
      icon: 'bank',
      tone: 'danger',
      sublabel: `${snap?.openPayables ?? 0} open`,
      onClick: () => openDeepLink({ moduleKey: 'AGING_ANALYSIS', reference: '', source: 'Dashboard KPI' }),
    },
    {
      id: 'cash',
      label: 'Cash & Low Stock',
      value: formatInr(snap?.cash ?? 0),
      icon: 'amount',
      tone: 'purple',
      sublabel: `${snap?.customers ?? 0} customers • ${snap?.lowStock ?? 0} low stock`,
      onClick: () => openDeepLink({ moduleKey: 'INVENTORY', reference: '', source: 'Dashboard KPI' }),
    },
  ];

  const isLoading = dashboardQuery.isLoading;
  const errorMessage = dashboardQuery.error instanceof Error ? dashboardQuery.error.message : null;
  const recent = Array.isArray(dashboardQuery.data?.recent) ? dashboardQuery.data.recent : [];
  const notifications = notificationsQuery.data ?? [];
  const reminders = remindersQuery.data ?? [];

  return (
    <Analytics360Template
      title="Executive Dashboard"
      subtitle={`Live v12.0.24 insights${snap?.period ? ` • ${snap.period}` : ''}`}
      icon="dashboard"
      actions={
        <ErpButton
          roleVariant="secondary"
          size="sm"
          icon="refresh"
          onClick={() => {
            void dashboardQuery.refetch();
            void notificationsQuery.refetch();
            void remindersQuery.refetch();
          }}
        >
          Refresh
        </ErpButton>
      }
      kpis={
        errorMessage ? (
          <div className="erp-card p-4 erp-tone-danger text-sm font-semibold">
            Failed to load live dashboard: {errorMessage}
          </div>
        ) : (
          <KpiCardRow items={kpis} />
        )
      }
      sections={
        <>
          <section className="erp-card p-4 space-y-2.5 lg:col-span-2">
            <div className="flex items-center gap-2 font-bold">
              <ErpIcon name="dashboard" size={16} />
              <span>Quick Actions</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {([
                ['SALE_EDITOR', 'Create Sale', 'create'],
                ['PURCHASE_EDITOR', 'Create Purchase', 'purchase'],
                ['QUOTATION', 'Quotations', 'quotation'],
                ['BANK_STATEMENT', 'Bank Statement', 'reconcile'],
                ['FINANCE', 'General Ledger', 'ledger'],
                ['GST', 'GST Compliance', 'tax'],
                ['ITEM', 'Item Master', 'item'],
                ['REMINDER', 'Reminders', 'clock'],
              ] as const).map(([mod, label, icon]) => (
                <ErpButton key={mod} size="sm" roleVariant="secondary" icon={icon} onClick={() => openDeepLink({ moduleKey: mod, reference: '', source: 'Dashboard Quick Action' })}>
                  {label}
                </ErpButton>
              ))}
            </div>
          </section>

          <section className="erp-card p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold">
                <ErpIcon name="activity" size={16} />
                <span>Recent Activity</span>
              </div>
              <StatusBadge status={isLoading ? 'LOADING' : `${recent.length} ITEMS`} tone={isLoading ? 'warning' : 'success'} />
            </div>
            {recent.length === 0 ? (
              <p className="text-xs erp-fg-neutral m-0">No recent transactions returned by backend.</p>
            ) : (
              <div className="space-y-2">
                {recent.slice(0, 8).map((a, idx) => (
                  <div key={`${a.number ?? idx}`} className="erp-card p-3 flex items-center justify-between gap-2">
                    <div>
                      <ErpButton
                        size="sm"
                        roleVariant="ghost"
                        onClick={() => openDeepLink({ moduleKey: a.type, reference: a.number, source: 'Dashboard Recent' })}
                      >
                        <span className="text-xs font-bold erp-mono erp-fg-primary">{a.number ?? a.type}</span>
                      </ErpButton>
                      <div className="text-xs erp-fg-neutral">{a.party ?? '—'} {a.date ? `• ${formatBusinessDate(a.date)}` : ''}</div>
                    </div>
                    <strong className="text-xs erp-mono erp-fg-success">{formatInr(a.amount ?? 0)}</strong>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="erp-card p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold">
                <ErpIcon name="notification" size={16} />
                <span>Notifications</span>
              </div>
              <StatusBadge status={`${notifications.filter((n) => !n.read).length} UNREAD`} tone="warning" />
            </div>
            {notifications.length === 0 ? (
              <p className="text-xs erp-fg-neutral m-0">No notifications returned by backend.</p>
            ) : (
              <div className="space-y-2">
                {notifications.slice(0, 6).map((n, idx) => (
                  <div key={String(n.id ?? idx)} className="erp-card p-3 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <strong className="text-xs">{n.title ?? 'Notification'}</strong>
                      <div className="flex items-center gap-1.5">
                        <StatusBadge status={n.severity ?? (n.read ? 'READ' : 'UNREAD')} />
                        {n.referenceNo || n.targetFxml || n.moduleKey ? (
                          <ErpButton
                            size="sm"
                            roleVariant="view"
                            icon="link"
                            onClick={() => openDeepLink({ moduleKey: n.moduleKey ?? n.category, targetFxml: n.targetFxml, reference: n.referenceNo, recordId: n.recordId, source: `Dashboard Notification #${n.id ?? ''}` })}
                          >
                            Open
                          </ErpButton>
                        ) : null}
                      </div>
                    </div>
                    {n.message ? <div className="text-xs erp-fg-neutral">{n.message}</div> : null}
                    {n.createdAt ? (
                      <div className="text-xs erp-fg-neutral">
                        {formatBusinessDateTime(typeof n.createdAt === 'number' ? new Date(n.createdAt) : n.createdAt)}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="erp-card p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold">
                <ErpIcon name="clock" size={16} />
                <span>Reminders</span>
              </div>
              <StatusBadge status={`${snap?.openReminders ?? reminders.length} OPEN`} tone="indigo" />
            </div>
            {remindersQuery.isError ? (
              <p className="text-xs erp-fg-warning m-0">Reminders unavailable (requires REMINDERS.VIEW permission).</p>
            ) : reminders.length === 0 ? (
              <p className="text-xs erp-fg-neutral m-0">No reminders returned by backend.</p>
            ) : (
              <div className="space-y-2">
                {reminders.slice(0, 6).map((r, idx) => (
                  <div key={String(r.id ?? idx)} className="erp-card p-3 flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold">{r.title ?? 'Reminder'}</div>
                      {r.dueDate ? <div className="text-xs erp-fg-neutral">{r.dueDate}</div> : null}
                    </div>
                    <StatusBadge status={r.status ?? 'OPEN'} />
                  </div>
                ))}
              </div>
            )}
          </section>

          {((dashboardQuery.data?.topCustomers?.length ?? 0) > 0 || (dashboardQuery.data?.ageing?.length ?? 0) > 0) ? (
            <section className="erp-card p-4 grid grid-cols-1 md:grid-cols-2 gap-4 lg:col-span-2">
              <div className="space-y-2">
                <div className="font-bold text-sm">Top Customers</div>
                {(dashboardQuery.data?.topCustomers ?? []).length === 0 ? (
                  <p className="text-xs erp-fg-neutral m-0">No data returned.</p>
                ) : (
                  (dashboardQuery.data?.topCustomers ?? []).slice(0, 6).map((c, i) => (
                    <div key={`${c}-${i}`} className="erp-card p-2 text-xs">{c}</div>
                  ))
                )}
              </div>
              <div className="space-y-2">
                <div className="font-bold text-sm">Receivables Aging Summary</div>
                {(dashboardQuery.data?.ageing ?? []).length === 0 ? (
                  <p className="text-xs erp-fg-neutral m-0">No data returned.</p>
                ) : (
                  (dashboardQuery.data?.ageing ?? []).slice(0, 6).map((a, i) => (
                    <div key={`${a}-${i}`} className="erp-card p-2 text-xs">{a}</div>
                  ))
                )}
              </div>
            </section>
          ) : null}
        </>
      }
    />
  );
}
