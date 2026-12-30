import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ErpButton, ErpIcon, ErpInput, FormField, StatusBadge } from '../../components/erp/ErpControls';
import { useToast } from '../../components/erp/ToastProvider';
import { WorkspaceSplitTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import { useSettings } from '../../core/settings/settingsStore';
import type { IconKey } from '../../core/ui/iconRegistry';
import { CompanyPanel } from './panels/CompanyPanel';
import { EmailPanel } from './panels/EmailPanel';
import { InvoicePanel } from './panels/InvoicePanel';
import { MakerCheckerPanel } from './panels/MakerCheckerPanel';
import { ModulesPanel } from './panels/ModulesPanel';
import { NotificationsPanel } from './panels/NotificationsPanel';
import { PaymentPanel } from './panels/PaymentPanel';
import { SecurityPanel } from './panels/SecurityPanel';
import { ShortcutsPanel } from './panels/ShortcutsPanel';
import { UpdatesPanel } from './panels/UpdatesPanel';
import { WebsiteCatalogPanel } from './panels/WebsiteCatalogPanel';
import { WhatsappPanel } from './panels/WhatsappPanel';
import { WorkspacePanel } from './panels/WorkspacePanel';

type PanelKey =
  | 'COMPANY'
  | 'PAYMENT'
  | 'INVOICE'
  | 'EMAIL'
  | 'WHATSAPP'
  | 'NOTIFICATIONS'
  | 'SECURITY'
  | 'MAKER_CHECKER'
  | 'WORKSPACE'
  | 'SHORTCUTS'
  | 'UPDATES'
  | 'MODULES'
  | 'SHOWCASE'
  | 'ALL_KEYS';

const NAV_ITEMS: readonly { key: PanelKey; label: string; icon: IconKey }[] = [
  { key: 'COMPANY', label: 'Company & Profile', icon: 'company' },
  { key: 'PAYMENT', label: 'Payment & Bank', icon: 'bank' },
  { key: 'INVOICE', label: 'Invoice & Delivery', icon: 'sales' },
  { key: 'EMAIL', label: 'Email Configuration', icon: 'email' },
  { key: 'WHATSAPP', label: 'WhatsApp & WAHA', icon: 'whatsapp' },
  { key: 'NOTIFICATIONS', label: 'Notifications', icon: 'notification' },
  { key: 'SECURITY', label: 'Security & Session', icon: 'security' },
  { key: 'MAKER_CHECKER', label: 'Maker / Checker', icon: 'makerChecker' },
  { key: 'WORKSPACE', label: 'Workspace & Storage', icon: 'folder' },
  { key: 'SHORTCUTS', label: 'Shortcuts', icon: 'key' },
  { key: 'UPDATES', label: 'Application Updates', icon: 'refresh' },
  { key: 'MODULES', label: 'Module Activation', icon: 'layers' },
  { key: 'SHOWCASE', label: 'Website Catalog', icon: 'tag' },
];

export function SettingsPage() {
  const [panel, setPanel] = useState<PanelKey>('COMPANY');
  const [search, setSearch] = useState('');
  const [draftValues, setDraftValues] = useState<Record<string, string>>({});

  const { pushToast } = useToast();
  const { applySnapshot } = useSettings();
  const qc = useQueryClient();

  const settingsQuery = useQuery({
    queryKey: ['support', 'settings'],
    queryFn: async ({ signal }) => {
      const res = await apiRequest<Record<string, string>>('/api/support/settings', { signal });
      const data = res.data ?? {};
      applySnapshot(data);
      return data;
    },
  });

  const saveKeyMut = useMutation({
    mutationFn: async ({ key, value }: { key: string; value: string }) =>
      apiRequest(`/api/support/settings/${encodeURIComponent(key)}`, { method: 'PUT', body: { value } }),
    onSuccess: (res, vars) => {
      pushToast({
        tone: res.staged ? 'warning' : 'success',
        title: res.staged ? 'Maker/Checker Staged' : 'Setting Updated',
        body: res.staged?.userMessage ?? `${vars.key} = ${vars.value}`,
      });
      setDraftValues((prev) => {
        if (!(vars.key in prev)) return prev;
        return Object.fromEntries(Object.entries(prev).filter(([k]) => k !== vars.key));
      });
      void qc.invalidateQueries({ queryKey: ['support', 'settings'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const saveBatchMut = useMutation({
    mutationFn: async (batch: Record<string, string>) =>
      apiRequest('/api/support/settings', { method: 'PUT', body: { values: batch } }),
    onSuccess: (res) => {
      pushToast({
        tone: res.staged ? 'warning' : 'success',
        title: res.staged ? 'Maker/Checker Staged' : 'Settings Saved',
        body: res.staged?.userMessage ?? 'All changes persisted to server.',
      });
      setDraftValues({});
      void qc.invalidateQueries({ queryKey: ['support', 'settings'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Batch Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const values = settingsQuery.data ?? {};
  const errorMsg = settingsQuery.error instanceof Error ? settingsQuery.error.message : null;
  const dirtyCount = Object.keys(draftValues).length;
  const saving = saveKeyMut.isPending || saveBatchMut.isPending;

  const setField = (key: string, value: string) => {
    setDraftValues((prev) => ({ ...prev, [key]: value }));
  };

  const saveImmediate = (key: string, value: string) => {
    saveKeyMut.mutate({ key, value });
  };

  const saveBatch = (batch: Record<string, string>) => {
    if (Object.keys(batch).length === 0) return;
    saveBatchMut.mutate(batch);
  };

  const sharedProps = { values, draft: draftValues, setField, saveImmediate, saveBatch, saving };

  const filteredEntries = Object.entries(values)
    .filter(([k, v]) => {
      const q = search.trim().toLowerCase();
      return !q || k.toLowerCase().includes(q) || String(v).toLowerCase().includes(q);
    })
    .sort(([a], [b]) => a.localeCompare(b));

  const renderPanel = () => {
    switch (panel) {
      case 'COMPANY':
        return <CompanyPanel {...sharedProps} />;
      case 'PAYMENT':
        return <PaymentPanel {...sharedProps} />;
      case 'INVOICE':
        return <InvoicePanel {...sharedProps} />;
      case 'EMAIL':
        return <EmailPanel {...sharedProps} />;
      case 'WHATSAPP':
        return <WhatsappPanel {...sharedProps} />;
      case 'NOTIFICATIONS':
        return <NotificationsPanel />;
      case 'SECURITY':
        return <SecurityPanel {...sharedProps} />;
      case 'MAKER_CHECKER':
        return <MakerCheckerPanel />;
      case 'WORKSPACE':
        return <WorkspacePanel {...sharedProps} />;
      case 'SHORTCUTS':
        return <ShortcutsPanel />;
      case 'UPDATES':
        return <UpdatesPanel {...sharedProps} />;
      case 'MODULES':
        return <ModulesPanel {...sharedProps} />;
      case 'SHOWCASE':
        return <WebsiteCatalogPanel />;
      case 'ALL_KEYS':
        return (
          <div className="erp-settings-section space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-sm">
                <ErpIcon name="settings" size={16} tone="neutral" />
                <span>All Server Setting Keys</span>
              </div>
              <StatusBadge status={`${filteredEntries.length} KEYS`} tone="indigo" />
            </div>
            <FormField label="Filter setting keys" icon="search" htmlFor="settings-filter">
              <ErpInput
                id="settings-filter"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search key or value..."
              />
            </FormField>
            <div className="space-y-1.5">
              {filteredEntries.map(([k, v]) => (
                <div key={k} className="erp-settings-subcard flex flex-wrap items-center justify-between gap-3 text-xs">
                  <span className="erp-mono font-semibold">{k}</span>
                  <span className="erp-fg-primary erp-mono break-all">{String(v)}</span>
                </div>
              ))}
            </div>
          </div>
        );
    }
  };

  return (
    <WorkspaceSplitTemplate
      title="Settings & Administration"
      subtitle="Full Desktop parity across all 12 Settings panels, Maker / Checker Policy Matrix, Website Catalog Studio, and Raw Key Inspector"
      icon="settings"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <ErpButton roleVariant="comms" size="sm" icon="send" onClick={() => setPanel('EMAIL')}>
            Test Email
          </ErpButton>
          <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void qc.invalidateQueries()}>
            Reload
          </ErpButton>
          <ErpButton
            roleVariant="save"
            size="sm"
            icon="save"
            disabled={dirtyCount === 0 || saving}
            onClick={() => saveBatch(draftValues)}
          >
            {dirtyCount > 0 ? `Save Settings (${dirtyCount})` : 'Save Settings'}
          </ErpButton>
        </div>
      }
      listPane={
        <div className="flex flex-col gap-1">
          {NAV_ITEMS.map((item) => (
            <ErpButton
              key={item.key}
              roleVariant={panel === item.key ? 'primary' : 'ghost'}
              size="sm"
              icon={item.icon}
              className="w-full justify-start"
              onClick={() => setPanel(item.key)}
            >
              {item.label}
            </ErpButton>
          ))}
          <ErpButton
            roleVariant={panel === 'ALL_KEYS' ? 'primary' : 'ghost'}
            size="sm"
            icon="settings"
            className="w-full justify-start"
            onClick={() => setPanel('ALL_KEYS')}
          >
            {`All Keys (${Object.keys(values).length})`}
          </ErpButton>
        </div>
      }
      editorPane={
        errorMsg ? (
          <div className="erp-card p-4 erp-tone-danger text-sm font-semibold">Failed to load settings: {errorMsg}</div>
        ) : settingsQuery.isLoading ? (
          <p className="text-sm erp-fg-neutral m-0">Loading live server settings...</p>
        ) : (
          renderPanel()
        )
      }
    />
  );
}
