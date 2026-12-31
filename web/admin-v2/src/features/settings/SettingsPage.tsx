import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ErpButton, ErpIcon, ErpInput, ErpPillTab, FormField } from '../../components/erp/ErpControls';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { useToast } from '../../components/erp/ToastProvider';
import { apiRequest } from '../../core/api/httpClient';
import { useAuth } from '../../core/auth/permissions';
import { useSettings } from '../../core/settings/settingsStore';
import type { IconKey, SemanticTone } from '../../core/ui/iconRegistry';
import { CompanyPanel } from './panels/CompanyPanel';
import { EmailPanel } from './panels/EmailPanel';
import { InvoicePanel } from './panels/InvoicePanel';
import { ModulesPanel } from './panels/ModulesPanel';
import { NotificationsPanel } from './panels/NotificationsPanel';
import { PaymentPanel } from './panels/PaymentPanel';
import { SecurityPanel } from './panels/SecurityPanel';
import { ShortcutsPanel } from './panels/ShortcutsPanel';
import { UpdatesPanel } from './panels/UpdatesPanel';
import { WebsiteCatalogPanel } from './panels/WebsiteCatalogPanel';
import { WhatsappPanel } from './panels/WhatsappPanel';
import { WorkspacePanel } from './panels/WorkspacePanel';
import { TemplatesStudioModal } from './components/TemplatesStudioModal';

type PanelKey =
  | 'COMPANY'
  | 'PAYMENT'
  | 'INVOICE'
  | 'EMAIL'
  | 'WHATSAPP'
  | 'NOTIFICATIONS'
  | 'SECURITY'
  | 'WORKSPACE'
  | 'SHORTCUTS'
  | 'UPDATES'
  | 'MODULES'
  | 'SHOWCASE';

/** Exact 12-tab sequence & semantic tones from Jasvi-Desktop Settings.fxml */
const DESKTOP_TABS: readonly { key: PanelKey; label: string; icon: IconKey; tone: SemanticTone; guide: string }[] = [
  { key: 'COMPANY', label: 'Company & Profile', icon: 'company', tone: 'info', guide: 'Configure company identity, statutory IDs (GSTIN/PAN), financial year, application banner, splash mark, and screen panel background.' },
  { key: 'PAYMENT', label: 'Payment & Bank', icon: 'payment', tone: 'teal', guide: 'Maintain UPI ID, bank account details, Master Data account type, bank reconciliation round-off tolerance (₹0–₹5), and UPI payment QR.' },
  { key: 'INVOICE', label: 'Invoice & Delivery', icon: 'sales', tone: 'orange', guide: 'Set addresses, regional currency/time zone/date formatting (company.*), dispatch QR privacy PIN, invoice terms, logo, and signature.' },
  { key: 'EMAIL', label: 'Email Configuration', icon: 'email', tone: 'primary', guide: 'Configure outbound SMTP, optional 5-department sender accounts, dispatch confirmation prompts, CC/BCC archive, and failed-email outbox.' },
  { key: 'WHATSAPP', label: 'WhatsApp & WAHA', icon: 'whatsapp', tone: 'success', guide: 'Manage WAHA Docker endpoint, multi-number WhatsApp sessions & QR pairing, department channel routing, and payment receipt dispatch.' },
  { key: 'NOTIFICATIONS', label: 'Notifications', icon: 'notification', tone: 'warning', guide: 'Control notification center and toast delivery channels plus all 24 activity categories. Security & User Access alerts remain locked ON.' },
  { key: 'SECURITY', label: 'Security & Session', icon: 'security', tone: 'danger', guide: 'Monitor OCI cloud server telemetry, session timeout & MFA policies, self-registration alerts, inline 4-Core Maker/Checker controls, and reference formats.' },
  { key: 'WORKSPACE', label: 'Workspace & Storage', icon: 'folder', tone: 'teal', guide: 'Inspect live server storage usage, tune retention days, compress old logs, and preview/run safe operational cleanup.' },
  { key: 'SHORTCUTS', label: 'Shortcuts', icon: 'key', tone: 'purple', guide: 'Search, filter, customize, enable/disable, import/export, or reset keyboard shortcuts with live conflict checks.' },
  { key: 'UPDATES', label: 'Application Updates', icon: 'refresh', tone: 'indigo', guide: 'Check the update service, review release history and health status, and switch between STABLE and BETA channels.' },
  { key: 'MODULES', label: 'Module Activation', icon: 'layers', tone: 'pink', guide: 'Toggle GL, GST/TDS, smart automations, Executive Briefing, batch/serial tracking, overdue collections, bank rules, e-Invoice/GSP, and multi-godown allocation.' },
  { key: 'SHOWCASE', label: 'Website Catalog', icon: 'tag', tone: 'indigo', guide: 'Edit public showcase products, categories, Hero 3D slider, company contacts, branding/social links, and Engineering Lab reference tables.' },
];

const SAVE_LABELS: Record<PanelKey, string> = {
  COMPANY: 'Save Company',
  PAYMENT: 'Save Payment',
  INVOICE: 'Save Invoice',
  EMAIL: 'Save Email',
  WHATSAPP: 'Save WhatsApp',
  NOTIFICATIONS: 'Save Notifications',
  SECURITY: 'Save Security',
  WORKSPACE: 'Save Workspace',
  SHORTCUTS: 'Save Shortcuts',
  UPDATES: 'Save Updates',
  MODULES: 'Save Modules',
  SHOWCASE: 'Publish Website',
};

export function SettingsPage({ initialPanel = 'COMPANY' }: { initialPanel?: PanelKey }) {
  const { pushToast } = useToast();
  const { applySnapshot } = useSettings();
  const { isAdmin, hasPermission } = useAuth();
  const qc = useQueryClient();

  const allowedTabs = DESKTOP_TABS.filter((t) =>
    isAdmin || hasPermission(`SETTINGS.${t.key === 'SHOWCASE' ? 'WEBSITE_CATALOG' : t.key}`) || hasPermission('SETTINGS.VIEW')
  );
  const visibleTabs = allowedTabs.length > 0 ? allowedTabs : DESKTOP_TABS;

  const [panel, setPanel] = useState<PanelKey>(() =>
    visibleTabs.some((t) => t.key === initialPanel) ? initialPanel : (visibleTabs[0]?.key ?? 'COMPANY')
  );
  const [draftValues, setDraftValues] = useState<Record<string, string>>({});
  const [guideOpen, setGuideOpen] = useState(false);
  const [testEmailOpen, setTestEmailOpen] = useState(false);
  const [testRecipient, setTestRecipient] = useState('');
  const [studioChannel, setStudioChannel] = useState<'EMAIL' | 'WHATSAPP' | null>(null);
  const [pendingTab, setPendingTab] = useState<PanelKey | null>(null);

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

  const testEmailMut = useMutation({
    mutationFn: async (recipient: string) =>
      apiRequest('/api/authority/email/test', { method: 'POST', body: { recipient } }),
    onSuccess: (_, recipient) => {
      pushToast({ tone: 'success', title: 'Test Email Dispatched', body: recipient });
      setTestEmailOpen(false);
      setTestRecipient('');
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Test Email Failed', body: err instanceof Error ? err.message : 'Error' }),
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
  const activeMeta = DESKTOP_TABS.find((t) => t.key === panel) ?? DESKTOP_TABS[0];
  const saveLabel = SAVE_LABELS[panel];

  const handleSelectTab = (next: PanelKey) => {
    if (next === panel) return;
    if (dirtyCount > 0) {
      setPendingTab(next);
      return;
    }
    setPanel(next);
  };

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
    }
  };

  return (
    <div className="settings-shell">
      {/* Header matching Jasvi-Desktop Settings.fxml (hidden on Shortcuts tab which has its own header) */}
      {panel !== 'SHORTCUTS' ? (
        <header className="settings-page-header">
          <div className="settings-page-icon-box">
            <ErpIcon name="settings" size={21} tone="primary" />
          </div>
          <div className="flex-1 min-w-48">
            <h1 className="m-0 text-lg font-extrabold">Settings</h1>
            <p className="erp-field-hint m-0">
              Company configuration, payments, invoices, communication delivery and system administration
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ErpButton roleVariant="secondary" size="sm" icon="view" onClick={() => setGuideOpen(true)}>
              Guide
            </ErpButton>
            {panel === 'EMAIL' ? (
              <ErpButton roleVariant="secondary" size="sm" icon="email" onClick={() => setStudioChannel('EMAIL')}>
                Email Templates Studio
              </ErpButton>
            ) : null}
            {panel === 'WHATSAPP' ? (
              <ErpButton roleVariant="secondary" size="sm" icon="whatsapp" onClick={() => setStudioChannel('WHATSAPP')}>
                WhatsApp Templates Studio
              </ErpButton>
            ) : null}
            {panel === 'EMAIL' ? (
              <ErpButton roleVariant="comms" size="sm" icon="email" onClick={() => setTestEmailOpen(true)}>
                Test Email
              </ErpButton>
            ) : null}
            <ErpButton
              roleVariant="save"
              size="sm"
              icon="save"
              disabled={dirtyCount === 0 || saving}
              onClick={() => saveBatch(draftValues)}
            >
              {dirtyCount > 0 ? `${saveLabel} (${dirtyCount})` : saveLabel}
            </ErpButton>
          </div>
        </header>
      ) : null}

      {/* Horizontal Scrollable 12-Tab Semantic Pill Strip matching Settings.fxml */}
      <nav className="settings-category-scroll" aria-label="Settings Categories">
        <div className="settings-category-strip" role="tablist">
          {visibleTabs.map((item) => (
            <ErpPillTab
              key={item.key}
              id={`settings-tab-${item.key.toLowerCase()}`}
              active={panel === item.key}
              tone={item.tone}
              icon={item.icon}
              onClick={() => handleSelectTab(item.key)}
            >
              {item.label}
            </ErpPillTab>
          ))}
        </div>
      </nav>

      {/* Active Settings Panel Host */}
      <main className="settings-panel-host">
        {errorMsg ? (
          <div className="erp-card p-4 erp-tone-danger text-sm font-semibold">Failed to load settings: {errorMsg}</div>
        ) : settingsQuery.isLoading ? (
          <p className="text-sm erp-fg-neutral m-0">Loading live server settings...</p>
        ) : (
          renderPanel()
        )}
      </main>

      <ModalFrame
        open={guideOpen && activeMeta !== undefined}
        title={`Settings Guide — ${activeMeta?.label ?? 'Settings'}`}
        subtitle="Section guidance synced with Jasvi-Desktop v12.0.24"
        icon={activeMeta?.icon ?? 'settings'}
        size="sm"
        onClose={() => setGuideOpen(false)}
      >
        <p className="text-sm m-0">{activeMeta?.guide ?? ''}</p>
      </ModalFrame>

      <ModalFrame
        open={testEmailOpen}
        title="Send Test Email"
        subtitle="Verify outbound SMTP delivery using saved server email settings"
        icon="email"
        size="sm"
        onClose={() => setTestEmailOpen(false)}
        footer={
          <>
            <ErpButton roleVariant="secondary" size="sm" onClick={() => setTestEmailOpen(false)}>Cancel</ErpButton>
            <ErpButton
              roleVariant="comms"
              size="sm"
              icon="send"
              disabled={!testRecipient.trim() || testEmailMut.isPending}
              onClick={() => testEmailMut.mutate(testRecipient.trim())}
            >
              {testEmailMut.isPending ? 'Sending...' : 'Send Test Email'}
            </ErpButton>
          </>
        }
      >
        <FormField label="Recipient Email Address" icon="email" htmlFor="hdr-test-email">
          <ErpInput
            id="hdr-test-email"
            type="email"
            value={testRecipient}
            placeholder="name@example.com"
            onChange={(e) => setTestRecipient(e.target.value)}
          />
        </FormField>
      </ModalFrame>

      <ModalFrame
        open={Boolean(pendingTab)}
        title="Unsaved Settings Changes"
        subtitle={`You have ${dirtyCount} unsaved change(s) on ${activeMeta?.label ?? 'this tab'}.`}
        icon="warning"
        size="sm"
        onClose={() => setPendingTab(null)}
        footer={
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" size="sm" onClick={() => setPendingTab(null)}>Stay Here</ErpButton>
            <ErpButton
              roleVariant="delete"
              size="sm"
              onClick={() => {
                setDraftValues({});
                if (pendingTab) setPanel(pendingTab);
                setPendingTab(null);
              }}
            >
              Discard &amp; Switch
            </ErpButton>
            <ErpButton
              roleVariant="save"
              size="sm"
              icon="save"
              disabled={saving}
              onClick={() => {
                saveBatch(draftValues);
                if (pendingTab) setPanel(pendingTab);
                setPendingTab(null);
              }}
            >
              Save &amp; Switch
            </ErpButton>
          </div>
        }
      >
        <p className="text-xs m-0">Would you like to save or discard your pending changes before switching tabs?</p>
      </ModalFrame>

      {studioChannel ? (
        <TemplatesStudioModal
          open
          channel={studioChannel}
          onClose={() => setStudioChannel(null)}
          values={values}
          draft={draftValues}
          setField={setField}
          saveImmediate={saveImmediate}
        />
      ) : null}
    </div>
  );
}
