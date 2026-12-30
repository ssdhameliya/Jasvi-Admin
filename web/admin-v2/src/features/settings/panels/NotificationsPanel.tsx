import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ErpButton, ErpIcon, ErpToggleSwitch, StatusBadge } from '../../../components/erp/ErpControls';
import { useToast } from '../../../components/erp/ToastProvider';
import { apiRequest } from '../../../core/api/httpClient';
import type { IconKey } from '../../../core/ui/iconRegistry';

type NotificationPreferences = Record<string, boolean>;

const ACTIVITY_CATEGORIES: readonly { key: string; label: string; icon: IconKey; locked?: boolean }[] = [
  { key: 'sales', label: 'Sales and invoices', icon: 'sales' },
  { key: 'purchases', label: 'Purchases and supplier invoices', icon: 'purchase' },
  { key: 'quotations', label: 'Quotations and follow-ups', icon: 'quotation' },
  { key: 'returns', label: 'Sales and purchase returns', icon: 'return' },
  { key: 'payments', label: 'Payments and refunds', icon: 'payment' },
  { key: 'inventory', label: 'Inventory and low stock', icon: 'inventory' },
  { key: 'banking', label: 'Bank, expenses and reconciliation', icon: 'bank' },
  { key: 'reports', label: 'Reports and scheduled reports', icon: 'statement' },
  { key: 'gst', label: 'GST & Statutory Compliance', icon: 'tax' },
  { key: 'eway', label: 'E-Way Bill & Logistics', icon: 'challan' },
  { key: 'tally', label: 'Tally Prime & Accounting Sync', icon: 'transfer' },
  { key: 'ledger', label: 'General Ledger & Financial Books', icon: 'ledger' },
  { key: 'crm', label: 'Customer & Supplier 360 Insights', icon: 'customer' },
  { key: 'barcode', label: 'Barcode & Label Studio', icon: 'barcode' },
  { key: 'reminders', label: 'Reminders', icon: 'clock' },
  { key: 'communication', label: 'Email & WhatsApp activity', icon: 'email' },
  { key: 'approval', label: 'Approvals', icon: 'makerChecker' },
  { key: 'imports', label: 'Data imports', icon: 'import' },
  { key: 'licensing', label: 'Licensing & Terminal Registry', icon: 'key' },
  { key: 'sync', label: 'Workstation Telemetry & Offline Sync', icon: 'activity' },
  { key: 'backup', label: 'Backup, restore & safe rollback', icon: 'database' },
  { key: 'update', label: 'Application updates', icon: 'refresh' },
  { key: 'system', label: 'Other system activity', icon: 'settings' },
  { key: 'security', label: 'Security & User Access (mandatory)', icon: 'security', locked: true },
];

export function NotificationsPanel() {
  const { pushToast } = useToast();
  const qc = useQueryClient();

  const prefsQuery = useQuery({
    queryKey: ['insights', 'notification-preferences'],
    queryFn: async ({ signal }) => {
      const res = await apiRequest<NotificationPreferences>('/api/insights/notification-preferences', { signal });
      return res.data ?? {};
    },
  });

  const saveMut = useMutation({
    mutationFn: async (next: NotificationPreferences) =>
      apiRequest<NotificationPreferences>('/api/insights/notification-preferences', {
        method: 'PUT',
        body: next,
      }),
    onSuccess: (res) => {
      qc.setQueryData(['insights', 'notification-preferences'], res.data ?? {});
      pushToast({ tone: 'success', title: 'Notification Preferences Saved' });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const prefs = prefsQuery.data ?? {};
  const isOn = (key: string) => prefs[key] ?? true;

  const toggle = (key: string, nextVal: boolean) => {
    saveMut.mutate({ ...prefs, [key]: nextVal });
  };

  return (
    <div className="space-y-4">
      <div className="erp-settings-section space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 font-bold text-sm">
              <ErpIcon name="notification" size={16} tone="warning" />
              <span>Notifications</span>
            </div>
            <p className="erp-field-hint m-0">
              Manage notification-centre and toast preferences for your signed-in user (/api/insights/notification-preferences).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <StatusBadge status={`${ACTIVITY_CATEGORIES.length} CATEGORIES`} tone="indigo" />
            <ErpButton
              roleVariant="secondary"
              size="sm"
              icon="notification"
              onClick={() => pushToast({ tone: 'info', title: 'Test Toast Notification', body: 'Delivery channels are working cleanly.' })}
            >
              Send Test Toast
            </ErpButton>
          </div>
        </div>

        {prefsQuery.error ? (
          <div className="erp-settings-impact erp-tone-warning">
            Could not load preferences from server: {prefsQuery.error instanceof Error ? prefsQuery.error.message : 'Error'}
          </div>
        ) : null}

        <div className="erp-settings-subcard space-y-3">
          <div className="font-semibold text-xs">Master Delivery Channels</div>
          <div className="flex flex-wrap gap-6">
            <ErpToggleSwitch
              checked={isOn('enabled')}
              disabled={saveMut.isPending}
              onChange={(v) => toggle('enabled', v)}
              label="Show application notifications"
              tone="primary"
            />
            <ErpToggleSwitch
              checked={isOn('toastsEnabled')}
              disabled={saveMut.isPending}
              onChange={(v) => toggle('toastsEnabled', v)}
              label="Show desktop / browser toast messages"
              tone="info"
            />
          </div>
        </div>

        <div className="erp-settings-subcard space-y-3">
          <div>
            <div className="font-semibold text-xs">Activity Categories</div>
            <div className="erp-field-hint">
              Critical errors and Security &amp; User Access records always remain in Notification Center.
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {ACTIVITY_CATEGORIES.map((cat) => (
              <div key={cat.key} className="erp-card p-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <ErpIcon name={cat.icon} size={14} />
                  <ErpToggleSwitch
                    checked={cat.locked ? true : isOn(cat.key)}
                    disabled={cat.locked || saveMut.isPending}
                    onChange={(v) => toggle(cat.key, v)}
                    label={cat.label}
                    tone={cat.locked ? 'danger' : 'success'}
                  />
                </div>
                {cat.locked ? <StatusBadge status="LOCKED" tone="danger" /> : null}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
