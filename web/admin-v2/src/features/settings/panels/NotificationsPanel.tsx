import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ErpButton, ErpIcon, ErpToggleSwitch } from '../../../components/erp/ErpControls';
import { useToast } from '../../../components/erp/ToastProvider';
import { apiRequest } from '../../../core/api/httpClient';
import { useAuth } from '../../../core/auth/permissions';
import type { IconKey } from '../../../core/ui/iconRegistry';

/** Matches server NotificationPreferenceService DTO: { enabled, toasts, categories } */
interface NotificationPreferences {
  enabled: boolean;
  toasts: boolean;
  categories: Record<string, boolean>;
}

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

const DEFAULT_PREFS: NotificationPreferences = { enabled: true, toasts: true, categories: {} };

export function NotificationsPanel() {
  const { pushToast } = useToast();
  const { isAdmin, hasPermission } = useAuth();
  const qc = useQueryClient();
  const canEdit = isAdmin || hasPermission('SETTINGS.EDIT');

  const prefsQuery = useQuery({
    queryKey: ['insights', 'notification-preferences'],
    queryFn: async ({ signal }) => {
      const res = await apiRequest<Partial<NotificationPreferences>>('/api/insights/notification-preferences', { signal });
      const d = res.data;
      return {
        enabled: d?.enabled ?? true,
        toasts: d?.toasts ?? true,
        categories: d?.categories && typeof d.categories === 'object' ? { ...d.categories } : {},
      } satisfies NotificationPreferences;
    },
  });

  const saveMut = useMutation({
    mutationFn: async (next: NotificationPreferences) =>
      apiRequest<NotificationPreferences>('/api/insights/notification-preferences', {
        method: 'PUT',
        body: {
          enabled: next.enabled,
          toasts: next.toasts,
          categories: { ...next.categories, security: true },
        },
      }),
    onSuccess: (res) => {
      if (res.data) {
        qc.setQueryData(['insights', 'notification-preferences'], {
          enabled: res.data.enabled ?? true,
          toasts: res.data.toasts ?? true,
          categories: res.data.categories ?? {},
        });
      }
      pushToast({ tone: 'success', title: 'Notification Preferences Saved' });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const prefs = prefsQuery.data ?? DEFAULT_PREFS;
  const masterEnabled = prefs.enabled !== false;
  const showToasts = prefs.toasts !== false;
  const isCatOn = (key: string) => (key === 'security' ? true : (prefs.categories[key] ?? true));

  const toggleMaster = (nextVal: boolean) => saveMut.mutate({ ...prefs, enabled: nextVal });
  const toggleToasts = (nextVal: boolean) => saveMut.mutate({ ...prefs, toasts: nextVal });
  const toggleCat = (key: string, nextVal: boolean) =>
    saveMut.mutate({ ...prefs, categories: { ...prefs.categories, [key]: nextVal } });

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
          <ErpButton
            roleVariant="secondary"
            size="sm"
            icon="notification"
            onClick={() =>
              pushToast(
                showToasts && masterEnabled
                  ? { tone: 'success', title: 'Test Toast Notification', body: 'Delivery channels are enabled and working cleanly.' }
                  : { tone: 'warning', title: 'Toast Messages Disabled', body: 'Enable both application notifications and toast messages to show popup alerts.' }
              )
            }
          >
            Send Test Toast
          </ErpButton>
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
              checked={masterEnabled}
              disabled={!canEdit || saveMut.isPending}
              onChange={toggleMaster}
              label="Show application notifications"
              tone="primary"
            />
            <ErpToggleSwitch
              checked={showToasts}
              disabled={!canEdit || !masterEnabled || saveMut.isPending}
              onChange={toggleToasts}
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
              <div key={cat.key} className="erp-settings-subcard flex items-center gap-2">
                <ErpIcon name={cat.icon} size={14} />
                <ErpToggleSwitch
                  checked={cat.locked ? true : isCatOn(cat.key)}
                  disabled={!canEdit || cat.locked || !masterEnabled || saveMut.isPending}
                  onChange={(v) => toggleCat(cat.key, v)}
                  label={cat.label}
                  tone={cat.locked ? 'danger' : 'success'}
                />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
