import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ErpButton, ErpIcon, StatusBadge } from '../../components/erp/ErpControls';
import { KpiCardRow, type KpiCardItem } from '../../components/erp/KpiCardRow';
import { apiRequest } from '../../core/api/httpClient';
import { formatBusinessDate, formatBusinessDateTime, formatInr } from '../../core/clock/businessClock';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import type { IconKey, SemanticTone } from '../../core/ui/iconRegistry';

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

const PERIODS = ['This Month', 'This Quarter', 'This Year', 'All Time'] as const;

const QUICK_ACTIONS: ReadonlyArray<{
  mod: string;
  label: string;
  icon: IconKey;
  colorClass: string;
}> = [
  { mod: 'SALE_EDITOR', label: 'New Sale F9', icon: 'sales', colorClass: 'erp-btn-solid-emerald' },
  { mod: 'PURCHASE_EDITOR', label: 'Create Purchase', icon: 'purchase', colorClass: 'erp-btn-solid-blue' },
  { mod: 'CUSTOMER', label: 'New Customer', icon: 'customer', colorClass: 'erp-btn-solid-sky' },
  { mod: 'QUOTATION', label: 'New Quotation F3', icon: 'quotation', colorClass: 'erp-btn-solid-amber' },
  { mod: 'ITEM', label: 'Add Item Master', icon: 'item', colorClass: 'erp-btn-solid-orange' },
  { mod: 'SUPPLIER', label: 'New Supplier', icon: 'supplier', colorClass: 'erp-btn-solid-teal' },
  { mod: 'BANK_ENTRY', label: 'Bank Entry F7', icon: 'bank', colorClass: 'erp-btn-solid-cyan' },
  { mod: 'EXPENSE_ENTRY', label: 'Expense Entry F8', icon: 'payment', colorClass: 'erp-btn-solid-rose' },
];

export function DashboardPage() {
  const [period, setPeriod] = useState<(typeof PERIODS)[number]>('This Month');
  const { openDeepLink } = useDeepLink();

  const dashboardQuery = useQuery({
    queryKey: ['insights', 'dashboard', period],
    queryFn: async ({ signal }) =>
      (await apiRequest<DashboardBundleDto>(`/api/insights/dashboard?period=${encodeURIComponent(period)}`, { signal })).data,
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

  const cyclePeriod = () => {
    const idx = PERIODS.indexOf(period);
    setPeriod(PERIODS[(idx + 1) % PERIODS.length] ?? 'This Month');
  };

  const snap = dashboardQuery.data?.snapshot;
  const primaryKpis: KpiCardItem[] = [
    {
      id: 'sales',
      label: 'Active Sales',
      value: formatInr(snap?.salesValue ?? 0),
      icon: 'sales',
      tone: 'primary',
      pill: 'Active',
      pillTone: 'success',
      sublabel: `${snap?.invoices ?? 0} active sales invoices · Net of returns`,
      onClick: () => openDeepLink({ moduleKey: 'SALE', reference: '', source: 'Dashboard KPI' }),
    },
    {
      id: 'purchases',
      label: 'Active Purchases',
      value: formatInr(snap?.purchaseValue ?? 0),
      icon: 'purchase',
      tone: 'orange',
      pill: 'Active',
      pillTone: 'info',
      sublabel: `${snap?.purchases ?? 0} active purchase invoices · Net of returns`,
      onClick: () => openDeepLink({ moduleKey: 'PURCHASE', reference: '', source: 'Dashboard KPI' }),
    },
    {
      id: 'receivables',
      label: 'Receivables',
      value: formatInr(snap?.receivables ?? 0),
      icon: 'wallet',
      tone: 'purple',
      pill: 'Pending',
      pillTone: 'warning',
      sublabel: `${snap?.openReceivables ?? 0} open sales invoices · All-time net`,
      onClick: () => openDeepLink({ moduleKey: 'AGING_ANALYSIS', reference: '', source: 'Dashboard KPI' }),
    },
    {
      id: 'payables',
      label: 'Payables',
      value: formatInr(snap?.payables ?? 0),
      icon: 'bank',
      tone: 'danger',
      pill: 'Payable',
      pillTone: 'danger',
      sublabel: `${snap?.openPayables ?? 0} open purchase bill · All-time net`,
      onClick: () => openDeepLink({ moduleKey: 'AGING_ANALYSIS', reference: '', source: 'Dashboard KPI' }),
    },
    {
      id: 'cash',
      label: 'Cash Position',
      value: formatInr(snap?.cash ?? 0),
      icon: 'amount',
      tone: 'success',
      pill: 'Net Cash',
      pillTone: 'success',
      sublabel: 'Received less paid and expenses',
      onClick: () => openDeepLink({ moduleKey: 'BANK_STATEMENT', reference: '', source: 'Dashboard KPI' }),
    },
    {
      id: 'low-stock',
      label: 'Low Stock',
      value: String(snap?.lowStock ?? 0),
      icon: 'tag',
      tone: 'teal',
      pill: 'Alert',
      pillTone: 'warning',
      sublabel: (snap?.lowStock ?? 0) > 0 ? 'Reorder attention needed' : 'Stock levels healthy',
      onClick: () => openDeepLink({ moduleKey: 'INVENTORY', reference: '', source: 'Dashboard KPI' }),
    },
  ];

  const miniKpis: ReadonlyArray<{
    id: string;
    label: string;
    value: string;
    note: string;
    pill: string;
    pillTone: SemanticTone;
    tone: SemanticTone;
    icon: IconKey;
    moduleKey: string;
  }> = [
    {
      id: 'mini-customers',
      label: 'Customers',
      value: String(snap?.customers ?? 0),
      note: 'Customer directory',
      pill: 'Directory',
      pillTone: 'neutral',
      tone: 'info',
      icon: 'customer',
      moduleKey: 'CUSTOMER',
    },
    {
      id: 'mini-items',
      label: 'Catalog Items',
      value: String(snap?.products ?? 0),
      note: 'Inventory catalog',
      pill: 'Active',
      pillTone: 'success',
      tone: 'success',
      icon: 'tag',
      moduleKey: 'ITEM',
    },
    {
      id: 'mini-sales',
      label: 'Sales Invoices',
      value: String(snap?.invoices ?? 0),
      note: 'Sales register',
      pill: 'Invoices',
      pillTone: 'success',
      tone: 'purple',
      icon: 'sales',
      moduleKey: 'SALE',
    },
    {
      id: 'mini-purchases',
      label: 'Purchase Invoices',
      value: String(snap?.purchases ?? 0),
      note: 'Purchase register',
      pill: 'Bills',
      pillTone: 'warning',
      tone: 'orange',
      icon: 'purchase',
      moduleKey: 'PURCHASE',
    },
  ];

  const isLoading = dashboardQuery.isLoading;
  const errorMessage = dashboardQuery.error instanceof Error ? dashboardQuery.error.message : null;
  const recent = Array.isArray(dashboardQuery.data?.recent) ? dashboardQuery.data.recent : [];
  const topCustomers = Array.isArray(dashboardQuery.data?.topCustomers) ? dashboardQuery.data.topCustomers : [];
  const ageing = Array.isArray(dashboardQuery.data?.ageing) ? dashboardQuery.data.ageing : [];
  const notifications = notificationsQuery.data ?? [];
  const reminders = remindersQuery.data ?? [];
  const openReminderCount = snap?.openReminders ?? reminders.length;
  const overdueReminderCount = snap?.overdueReminders ?? 0;

  return (
    <div className="erp-page-fullwidth space-y-3">
      {/* Header matching DashboardHome.fxml */}
      <div className="erp-card p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="erp-kpi-icon erp-tone-primary">
            <ErpIcon name="dashboard" size={20} tone="primary" />
          </div>
          <div>
            <h1 className="text-lg font-extrabold m-0">Dashboard</h1>
            <div className="text-xs erp-fg-primary">Overview of your business at a glance</div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <ErpButton
            size="sm"
            icon="calendar"
            className="erp-btn-solid-purple"
            onClick={cyclePeriod}
            title="Click to cycle reporting period"
          >
            {period}
          </ErpButton>
          <ErpButton
            size="sm"
            icon="refresh"
            className="erp-btn-solid-emerald"
            onClick={() => {
              void dashboardQuery.refetch();
              void notificationsQuery.refetch();
              void remindersQuery.refetch();
            }}
          >
            Refresh
          </ErpButton>
        </div>
      </div>

      {errorMessage ? (
        <div className="erp-card p-4 erp-tone-danger text-sm font-semibold">
          Failed to load live dashboard: {errorMessage}
        </div>
      ) : (
        <>
          {/* Row 1: 6 Colorized KPI Cards with Trend Pills */}
          <div className="erp-dashboard-kpi6">
            {primaryKpis.map((item) => (
              <div key={item.id} className="min-w-0">
                <KpiCardRow items={[item]} />
              </div>
            ))}
          </div>

          {/* Row 2: 4 Mini Directory KPI Cards with View All -> */}
          <div className="erp-dashboard-kpi4">
            {miniKpis.map((m) => (
              <div
                key={m.id}
                role="button"
                tabIndex={0}
                onClick={() => openDeepLink({ moduleKey: m.moduleKey, reference: '', source: 'Dashboard Mini KPI' })}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDeepLink({ moduleKey: m.moduleKey, reference: '', source: 'Dashboard Mini KPI' }); } }}
                className={`erp-kpi-card erp-kpi-accent-${m.tone} erp-kpi-card-clickable`}
              >
                <div className={`erp-kpi-icon erp-tone-${m.tone}`}>
                  <ErpIcon name={m.icon} size={18} tone={m.tone} />
                </div>
                <div className="erp-kpi-body">
                  <div className="erp-kpi-head">
                    <span className={`erp-fg-${m.tone} erp-kpi-label`}>{m.label}</span>
                    <span className={`erp-badge erp-tone-${m.pillTone}`}>{m.pill}</span>
                  </div>
                  <div className={`erp-fg-${m.tone} erp-mono erp-kpi-value`}>{m.value}</div>
                  <div className="erp-kpi-sublabel">{m.note}</div>
                </div>
                <span className="text-xs font-bold erp-fg-primary whitespace-nowrap self-center">View All →</span>
              </div>
            ))}
          </div>
        </>
      )}

      {/* Middle Row: 2x4 Solid Semantic Quick Actions + Reminders Card */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
        <section className="lg:col-span-9 erp-card p-4 space-y-3">
          <div className="flex items-center gap-2 font-bold text-sm erp-fg-purple">
            <ErpIcon name="dashboard" size={16} tone="purple" />
            <span>Quick Actions</span>
          </div>
          <div className="erp-qa-grid">
            {QUICK_ACTIONS.map((qa) => (
              <ErpButton
                key={qa.mod}
                size="md"
                icon={qa.icon}
                className={`${qa.colorClass} w-full justify-center`}
                onClick={() => openDeepLink({ moduleKey: qa.mod, reference: '', source: 'Dashboard Quick Action' })}
              >
                {qa.label}
              </ErpButton>
            ))}
          </div>
        </section>

        <section className="lg:col-span-3 erp-card p-4 flex flex-col justify-between gap-2.5">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-sm erp-fg-orange">
                <ErpIcon name="clock" size={16} tone="orange" />
                <span>Reminders</span>
              </div>
              <ErpButton size="sm" roleVariant="ghost" onClick={() => openDeepLink({ moduleKey: 'REMINDER', reference: '', source: 'Dashboard Reminders' })}>
                <span className="erp-fg-primary font-bold">View All</span>
              </ErpButton>
            </div>
            <div className="text-xl font-extrabold erp-mono">{openReminderCount}</div>
            <div className="text-xs font-medium">
              {overdueReminderCount > 0 ? `${overdueReminderCount} overdue reminder(s)` : 'No overdue reminders'}
            </div>
            <div className="text-xs erp-fg-neutral">
              Open Reminder Center to review, complete or snooze business follow-ups.
            </div>
          </div>
          <ErpButton
            size="sm"
            icon="clock"
            className="erp-btn-solid-amber w-full justify-center"
            onClick={() => openDeepLink({ moduleKey: 'REMINDER', reference: '', source: 'Dashboard Reminders' })}
          >
            Open Reminder Center
          </ErpButton>
        </section>
      </div>

      {/* Bottom Row: 3-Column Analytical Cards matching DashboardHome.fxml */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 items-stretch">
        <section className="erp-card p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-sm erp-fg-info">
              <ErpIcon name="customer" size={16} tone="info" />
              <span>Top Customers</span>
            </div>
            <ErpButton size="sm" roleVariant="ghost" onClick={() => openDeepLink({ moduleKey: 'CUSTOMER', reference: '', source: 'Dashboard Top Customers' })}>
              <span className="erp-fg-primary font-bold">View All</span>
            </ErpButton>
          </div>
          {topCustomers.length === 0 ? (
            <p className="text-xs erp-fg-neutral m-0">No customer sales for this month</p>
          ) : (
            <div className="space-y-1.5">
              {topCustomers.slice(0, 6).map((c, i) => (
                <div key={`${c}-${i}`} className="erp-card p-2 text-xs font-medium">{c}</div>
              ))}
            </div>
          )}
        </section>

        <section className="erp-card p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-sm erp-fg-orange">
              <ErpIcon name="wallet" size={16} tone="orange" />
              <span>Receivables Ageing</span>
            </div>
            <ErpButton size="sm" roleVariant="ghost" onClick={() => openDeepLink({ moduleKey: 'AGING_ANALYSIS', reference: '', source: 'Dashboard Ageing' })}>
              <span className="erp-fg-primary font-bold">View Register</span>
            </ErpButton>
          </div>
          {ageing.length === 0 ? (
            <div className="space-y-1.5 text-xs">
              {['Overdue (> 30 Days)', '21 - 30 Days', '11 - 20 Days', '1 - 10 Days', 'Not Due'].map((lbl) => (
                <div key={lbl} className="erp-card px-2.5 py-2 flex items-center justify-between">
                  <span className="erp-fg-neutral">{lbl}</span>
                  <span className="erp-mono font-bold">{formatInr(0)}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-1.5">
              {ageing.slice(0, 6).map((a, i) => (
                <div key={`${a}-${i}`} className="erp-card px-2.5 py-2 text-xs erp-mono font-medium">{a}</div>
              ))}
            </div>
          )}
        </section>

        <section className="erp-card p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-sm erp-fg-indigo">
              <ErpIcon name="activity" size={16} tone="indigo" />
              <span>Recent Activities</span>
            </div>
            <StatusBadge status={isLoading ? 'LOADING' : 'Live'} tone={isLoading ? 'warning' : 'success'} />
          </div>
          {recent.length === 0 ? (
            <p className="text-xs erp-fg-neutral m-0">No recent application activity</p>
          ) : (
            <div className="space-y-1.5">
              {recent.slice(0, 6).map((a, idx) => (
                <div key={`${a.number ?? idx}`} className="erp-card px-2.5 py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <ErpButton
                      size="sm"
                      roleVariant="ghost"
                      onClick={() => openDeepLink({ moduleKey: a.type, reference: a.number, source: 'Dashboard Recent' })}
                    >
                      <span className="text-xs font-bold erp-mono erp-fg-primary">{a.number ?? a.type}</span>
                    </ErpButton>
                    <div className="text-xs erp-fg-neutral truncate">
                      {a.party ?? '—'}{a.date ? ` • ${formatBusinessDate(a.date)}` : ''}
                    </div>
                  </div>
                  <strong className="text-xs erp-mono erp-fg-success whitespace-nowrap">{formatInr(a.amount ?? 0)}</strong>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Live Alerts / System Notifications (shown only when unread/present so nothing is lost) */}
      {notifications.length > 0 ? (
        <section className="erp-card p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-xs erp-fg-warning">
              <ErpIcon name="notification" size={14} tone="warning" />
              <span>Live System Alerts</span>
            </div>
            <StatusBadge status={`${notifications.filter((n) => !n.read).length} UNREAD`} tone="warning" />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
            {notifications.slice(0, 3).map((n, idx) => (
              <div key={String(n.id ?? idx)} className="erp-card p-2.5 space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <strong className="truncate">{n.title ?? 'Notification'}</strong>
                  <div className="flex items-center gap-1 shrink-0">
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
                {n.message ? <div className="erp-fg-neutral">{n.message}</div> : null}
                {n.createdAt ? (
                  <div className="erp-fg-neutral">
                    {formatBusinessDateTime(typeof n.createdAt === 'number' ? new Date(n.createdAt) : n.createdAt)}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
