import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ErpButton, ErpIcon, ErpInput, ErpTextarea, FormField, StatusBadge } from '../../components/erp/ErpControls';
import { useToast } from '../../components/erp/ToastProvider';
import { WorkspaceSplitTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import { CORE_MODULE_FLAGS, MAKER_CHECKER_FLAGS, useSettings } from '../../core/settings/settingsStore';

type PanelKey =
  | 'COMPANY'
  | 'INVOICE'
  | 'PAYMENT'
  | 'MODULES'
  | 'MAKER_CHECKER'
  | 'EMAIL'
  | 'WHATSAPP'
  | 'SHOWCASE'
  | 'SECURITY'
  | 'WORKSPACE'
  | 'SHORTCUTS'
  | 'UPDATES'
  | 'ALL_KEYS';

const PREFIX_GROUPS: Partial<Record<PanelKey, { label: string; prefixes: readonly string[] }>> = {
  COMPANY: { label: 'Company Profile', prefixes: ['company.'] },
  INVOICE: { label: 'Invoice & Numbering', prefixes: ['invoice.', 'document.', 'reference.'] },
  PAYMENT: { label: 'Payment Settings', prefixes: ['payment.', 'bank.', 'upi.'] },
  SECURITY: { label: 'Security & MFA', prefixes: ['security.', 'auth.', 'mfa.', 'session.'] },
  WORKSPACE: { label: 'Workspace Preferences', prefixes: ['ui.', 'workspace.'] },
  SHORTCUTS: { label: 'Shortcuts Configuration', prefixes: ['shortcut.'] },
  UPDATES: { label: 'Updates & Release Channel', prefixes: ['update.', 'app.'] },
};

interface EmailSettingsDto {
  email?: string;
  appPassword?: string;
  host?: string;
  port?: number;
  passwordConfigured?: boolean;
}

interface WahaSettingsDto {
  endpoint?: string;
  apiKey?: string;
  enabled?: boolean;
  defaultChannelId?: number;
  disconnectedMessage?: string;
}

interface WaChannelDto {
  id?: number;
  channelCode?: string;
  displayName?: string;
  phoneNumber?: string;
  sessionName?: string;
  isDefault?: boolean;
  isActive?: boolean;
}

export function SettingsPage() {
  const [panel, setPanel] = useState<PanelKey>('MODULES');
  const [search, setSearch] = useState('');
  const [draftValues, setDraftValues] = useState<Record<string, string>>({});
  const [emailDraft, setEmailDraft] = useState<EmailSettingsDto>({});
  const [testRecipient, setTestRecipient] = useState('');
  const [waDraft, setWaDraft] = useState<WahaSettingsDto>({});
  const [newChannel, setNewChannel] = useState<WaChannelDto>({ isActive: true });
  const [showcaseText, setShowcaseText] = useState('');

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

  const emailQuery = useQuery({
    queryKey: ['authority', 'email', 'settings'],
    enabled: panel === 'EMAIL',
    queryFn: async ({ signal }) => {
      const res = await apiRequest<EmailSettingsDto>('/api/authority/email/settings', { signal });
      setEmailDraft(res.data ?? {});
      return res.data;
    },
  });

  const waQuery = useQuery({
    queryKey: ['authority', 'whatsapp', 'settings'],
    enabled: panel === 'WHATSAPP',
    queryFn: async ({ signal }) => {
      const res = await apiRequest<WahaSettingsDto>('/api/authority/whatsapp/settings', { signal });
      setWaDraft(res.data ?? {});
      return res.data;
    },
  });

  const waChannelsQuery = useQuery({
    queryKey: ['authority', 'whatsapp', 'channels'],
    enabled: panel === 'WHATSAPP',
    queryFn: async ({ signal }) =>
      (await apiRequest<WaChannelDto[]>('/api/authority/whatsapp/channels', { signal })).data ?? [],
  });

  const showcaseQuery = useQuery({
    queryKey: ['admin', 'showcase'],
    enabled: panel === 'SHOWCASE',
    queryFn: async ({ signal }) => {
      const res = await apiRequest<unknown>('/api/admin/showcase', { signal });
      setShowcaseText(JSON.stringify(res.data ?? {}, null, 2));
      return res.data;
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
      void qc.invalidateQueries({ queryKey: ['support', 'settings'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const saveBatchMut = useMutation({
    mutationFn: async (batch: Record<string, string>) =>
      apiRequest('/api/support/settings', { method: 'PUT', body: { values: batch } }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Settings Batch Saved' });
      setDraftValues({});
      void qc.invalidateQueries({ queryKey: ['support', 'settings'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Batch Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const saveEmailMut = useMutation({
    mutationFn: async () =>
      apiRequest('/api/authority/email/settings', { method: 'PUT', body: emailDraft }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Email Settings Saved' });
      void qc.invalidateQueries({ queryKey: ['authority', 'email', 'settings'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Email Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const testEmailMut = useMutation({
    mutationFn: async () =>
      apiRequest('/api/authority/email/test', { method: 'POST', body: { recipient: testRecipient } }),
    onSuccess: () => pushToast({ tone: 'success', title: 'Test Email Dispatched', body: testRecipient }),
    onError: (err) => pushToast({ tone: 'danger', title: 'Test Email Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const saveWaMut = useMutation({
    mutationFn: async () =>
      apiRequest('/api/authority/whatsapp/settings', { method: 'PUT', body: waDraft }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'WhatsApp Settings Saved' });
      void qc.invalidateQueries({ queryKey: ['authority', 'whatsapp', 'settings'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'WhatsApp Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const addWaChannelMut = useMutation({
    mutationFn: async () =>
      apiRequest('/api/authority/whatsapp/channels', { method: 'POST', body: newChannel }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'WhatsApp Channel Saved' });
      setNewChannel({ isActive: true });
      void qc.invalidateQueries({ queryKey: ['authority', 'whatsapp', 'channels'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Channel Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const saveShowcaseMut = useMutation({
    mutationFn: async () =>
      apiRequest('/api/admin/showcase', { method: 'PUT', body: JSON.parse(showcaseText) }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Showcase Config Saved' });
      void qc.invalidateQueries({ queryKey: ['admin', 'showcase'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Showcase Save Failed', body: err instanceof Error ? err.message : 'Invalid JSON or server error' }),
  });

  const values = settingsQuery.data ?? {};
  const errorMsg = settingsQuery.error instanceof Error ? settingsQuery.error.message : null;
  const dirtyCount = Object.keys(draftValues).length;

  const renderToggleList = (keys: readonly string[]) => (
    <div className="space-y-2">
      {keys.map((key) => {
        const current = values[key] ?? 'false';
        const enabled = current.toLowerCase() === 'true' || current === '1';
        return (
          <div key={key} className="erp-card p-3 flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <div className="text-xs font-bold erp-mono">{key}</div>
              <div className="text-xs erp-fg-neutral">Server value: {values[key] ?? '(unset)'}</div>
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge status={enabled ? 'ENABLED' : 'DISABLED'} tone={enabled ? 'success' : 'neutral'} />
              <ErpButton
                roleVariant={enabled ? 'secondary' : 'approve'}
                size="sm"
                disabled={saveKeyMut.isPending}
                onClick={() => saveKeyMut.mutate({ key, value: enabled ? 'false' : 'true' })}
              >
                {enabled ? 'Disable' : 'Enable'}
              </ErpButton>
            </div>
          </div>
        );
      })}
    </div>
  );

  const navButtons: readonly { key: PanelKey; label: string; icon: Parameters<typeof ErpIcon>[0]['name'] }[] = [
    { key: 'COMPANY', label: 'Company', icon: 'company' },
    { key: 'INVOICE', label: 'Invoice & Numbering', icon: 'sales' },
    { key: 'PAYMENT', label: 'Payment', icon: 'payment' },
    { key: 'MODULES', label: 'Core Modules', icon: 'layers' },
    { key: 'MAKER_CHECKER', label: 'Maker / Checker', icon: 'makerChecker' },
    { key: 'EMAIL', label: 'Email (SMTP)', icon: 'email' },
    { key: 'WHATSAPP', label: 'WhatsApp (WAHA)', icon: 'whatsapp' },
    { key: 'SHOWCASE', label: 'Showcase CMS', icon: 'tag' },
    { key: 'SECURITY', label: 'Security & MFA', icon: 'security' },
    { key: 'WORKSPACE', label: 'Workspace', icon: 'dashboard' },
    { key: 'SHORTCUTS', label: 'Shortcuts', icon: 'key' },
    { key: 'UPDATES', label: 'Updates', icon: 'refresh' },
    { key: 'ALL_KEYS', label: `All Keys (${Object.keys(values).length})`, icon: 'settings' },
  ];

  const activeGroup = PREFIX_GROUPS[panel];
  const groupEntries = activeGroup
    ? Object.entries(values)
        .filter(([k]) => activeGroup.prefixes.some((p) => k.toLowerCase().startsWith(p)))
        .sort(([a], [b]) => a.localeCompare(b))
    : [];

  const filteredEntries = Object.entries(values)
    .filter(([k, v]) => {
      const q = search.trim().toLowerCase();
      return !q || k.toLowerCase().includes(q) || String(v).toLowerCase().includes(q);
    })
    .sort(([a], [b]) => a.localeCompare(b));

  return (
    <WorkspaceSplitTemplate
      title="Settings & Feature Flags"
      subtitle="All 12 panels wired live to /api/support/settings, /api/authority/email, /api/authority/whatsapp, and /api/admin/showcase"
      icon="settings"
      actions={
        <div className="flex gap-2">
          {dirtyCount > 0 ? (
            <ErpButton roleVariant="save" size="sm" icon="save" disabled={saveBatchMut.isPending} onClick={() => saveBatchMut.mutate(draftValues)}>
              Save Changes ({dirtyCount})
            </ErpButton>
          ) : null}
          <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void qc.invalidateQueries()}>
            Reload
          </ErpButton>
        </div>
      }
      listPane={
        <div className="flex flex-col gap-1">
          {navButtons.map((b) => (
            <ErpButton
              key={b.key}
              roleVariant={panel === b.key ? 'primary' : 'ghost'}
              size="sm"
              icon={b.icon}
              className="w-full justify-start"
              onClick={() => setPanel(b.key)}
            >
              {b.label}
            </ErpButton>
          ))}
        </div>
      }
      editorPane={
        errorMsg ? (
          <div className="erp-card p-4 erp-tone-danger text-sm font-semibold">Failed to load settings: {errorMsg}</div>
        ) : settingsQuery.isLoading ? (
          <p className="text-sm erp-fg-neutral m-0">Loading live server settings...</p>
        ) : panel === 'MODULES' ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2 font-bold"><ErpIcon name="layers" size={16} /><span>Core Module Feature Flags</span></div>
            {renderToggleList(CORE_MODULE_FLAGS)}
          </div>
        ) : panel === 'MAKER_CHECKER' ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2 font-bold"><ErpIcon name="makerChecker" size={16} /><span>Universal Maker / Checker Flags (V12_0_27)</span></div>
            {renderToggleList(MAKER_CHECKER_FLAGS)}
          </div>
        ) : panel === 'EMAIL' ? (
          <form className="space-y-3 max-w-xl" onSubmit={(e: FormEvent) => { e.preventDefault(); saveEmailMut.mutate(); }}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold"><ErpIcon name="email" size={16} /><span>SMTP Email Settings</span></div>
              <StatusBadge status={emailQuery.data?.passwordConfigured ? 'PASSWORD SET' : 'NOT SET'} tone={emailQuery.data?.passwordConfigured ? 'success' : 'warning'} />
            </div>
            <FormField label="SMTP Host" icon="company" htmlFor="em-host">
              <ErpInput id="em-host" value={emailDraft.host ?? ''} onChange={(e) => setEmailDraft((p) => ({ ...p, host: e.target.value }))} />
            </FormField>
            <FormField label="SMTP Port" icon="settings" htmlFor="em-port">
              <ErpInput id="em-port" type="number" value={String(emailDraft.port ?? 587)} onChange={(e) => setEmailDraft((p) => ({ ...p, port: Number(e.target.value) }))} />
            </FormField>
            <FormField label="Sender Email" icon="email" htmlFor="em-addr">
              <ErpInput id="em-addr" type="email" value={emailDraft.email ?? ''} onChange={(e) => setEmailDraft((p) => ({ ...p, email: e.target.value }))} />
            </FormField>
            <FormField label="App Password (leave blank to keep)" icon="lock" htmlFor="em-pass">
              <ErpInput id="em-pass" type="password" value={emailDraft.appPassword ?? ''} onChange={(e) => setEmailDraft((p) => ({ ...p, appPassword: e.target.value }))} />
            </FormField>
            <ErpButton type="submit" roleVariant="save" icon="save" disabled={saveEmailMut.isPending}>Save Email Settings</ErpButton>
            <div className="pt-3 border-t flex flex-wrap gap-2 items-end">
              <div className="flex-1 min-w-52">
                <FormField label="Send Test Email To" icon="send" htmlFor="em-test">
                  <ErpInput id="em-test" type="email" value={testRecipient} onChange={(e) => setTestRecipient(e.target.value)} placeholder="test@example.com" />
                </FormField>
              </div>
              <ErpButton roleVariant="comms" icon="send" disabled={!testRecipient || testEmailMut.isPending} onClick={() => testEmailMut.mutate()}>
                Send Test
              </ErpButton>
            </div>
          </form>
        ) : panel === 'WHATSAPP' ? (
          <div className="space-y-4">
            <form className="space-y-3 max-w-xl" onSubmit={(e: FormEvent) => { e.preventDefault(); saveWaMut.mutate(); }}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-bold"><ErpIcon name="whatsapp" size={16} /><span>WAHA WhatsApp Settings</span></div>
                <StatusBadge status={waQuery.data?.enabled ? 'ENABLED' : 'DISABLED'} />
              </div>
              <FormField label="WAHA Endpoint URL" icon="link" htmlFor="wa-ep">
                <ErpInput id="wa-ep" value={waDraft.endpoint ?? ''} onChange={(e) => setWaDraft((p) => ({ ...p, endpoint: e.target.value }))} />
              </FormField>
              <FormField label="API Key" icon="key" htmlFor="wa-key">
                <ErpInput id="wa-key" type="password" value={waDraft.apiKey ?? ''} onChange={(e) => setWaDraft((p) => ({ ...p, apiKey: e.target.value }))} />
              </FormField>
              <ErpButton type="submit" roleVariant="save" icon="save" disabled={saveWaMut.isPending}>Save WAHA Settings</ErpButton>
            </form>
            <div className="pt-3 border-t space-y-2">
              <div className="font-bold text-sm">Channels ({waChannelsQuery.data?.length ?? 0})</div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {(waChannelsQuery.data ?? []).map((ch, i) => (
                  <div key={String(ch.id ?? i)} className="erp-card p-3 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-bold">{ch.displayName ?? ch.channelCode}</div>
                      <div className="erp-fg-neutral erp-mono">{ch.phoneNumber} • {ch.sessionName}</div>
                    </div>
                    <StatusBadge status={ch.isActive ? 'ACTIVE' : 'INACTIVE'} />
                  </div>
                ))}
              </div>
              <form className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 pt-2" onSubmit={(e: FormEvent) => { e.preventDefault(); addWaChannelMut.mutate(); }}>
                <ErpInput placeholder="Channel Code (e.g. SALES)" value={newChannel.channelCode ?? ''} onChange={(e) => setNewChannel((p) => ({ ...p, channelCode: e.target.value }))} />
                <ErpInput placeholder="Display Name" value={newChannel.displayName ?? ''} onChange={(e) => setNewChannel((p) => ({ ...p, displayName: e.target.value }))} />
                <ErpInput placeholder="Phone Number (+91...)" value={newChannel.phoneNumber ?? ''} onChange={(e) => setNewChannel((p) => ({ ...p, phoneNumber: e.target.value }))} />
                <ErpInput placeholder="Session Name" value={newChannel.sessionName ?? ''} onChange={(e) => setNewChannel((p) => ({ ...p, sessionName: e.target.value }))} />
                <ErpButton type="submit" roleVariant="create" icon="create" disabled={addWaChannelMut.isPending}>Add Channel</ErpButton>
              </form>
            </div>
          </div>
        ) : panel === 'SHOWCASE' ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold"><ErpIcon name="tag" size={16} /><span>Showcase CMS Config (/api/admin/showcase)</span></div>
              <ErpButton roleVariant="save" size="sm" icon="save" disabled={showcaseQuery.isLoading || saveShowcaseMut.isPending} onClick={() => saveShowcaseMut.mutate()}>
                Save JSON
              </ErpButton>
            </div>
            <ErpTextarea className="erp-mono min-h-64" value={showcaseText} onChange={(e) => setShowcaseText(e.target.value)} />
          </div>
        ) : activeGroup ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="font-bold">{activeGroup.label}</div>
              <StatusBadge status={`${groupEntries.length} KEYS`} tone="indigo" />
            </div>
            {groupEntries.length === 0 ? (
              <p className="text-xs erp-fg-neutral m-0">No keys matching prefixes ({activeGroup.prefixes.join(', ')}) returned by server yet.</p>
            ) : (
              <div className="space-y-2">
                {groupEntries.map(([k, v]) => (
                  <FormField key={k} label={k} icon="settings" htmlFor={`cfg-${k}`}>
                    <ErpInput
                      id={`cfg-${k}`}
                      value={draftValues[k] ?? String(v)}
                      onChange={(e) => setDraftValues((p) => ({ ...p, [k]: e.target.value }))}
                    />
                  </FormField>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <FormField label="Filter setting keys" icon="search" htmlFor="settings-filter">
              <ErpInput id="settings-filter" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search key or value..." />
            </FormField>
            <div className="space-y-1.5">
              {filteredEntries.map(([k, v]) => (
                <div key={k} className="erp-card p-2.5 flex items-center justify-between gap-3 text-xs">
                  <span className="erp-mono font-semibold">{k}</span>
                  <span className="erp-fg-primary erp-mono">{String(v)}</span>
                </div>
              ))}
            </div>
          </div>
        )
      }
    />
  );
}
