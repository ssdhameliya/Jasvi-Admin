import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ErpButton,
  ErpIcon,
  ErpInput,
  ErpToggleSwitch,
  FormField,
  StatusBadge,
} from '../../../components/erp/ErpControls';
import { useToast } from '../../../components/erp/ToastProvider';
import { apiRequest } from '../../../core/api/httpClient';
import { getVal, isBool, type SettingsPanelProps } from './types';

interface EmailSettingsDto {
  email?: string;
  appPassword?: string;
  host?: string;
  port?: number;
  passwordConfigured?: boolean;
}

interface OutboxRow {
  id: number;
  toEmail?: string;
  subject?: string;
  status?: string;
  attempts?: number;
  lastError?: string;
  createdAt?: string;
}

const DEPARTMENTS = [
  { key: 'SALES', label: 'Sales & Invoices', icon: 'sales' as const },
  { key: 'QUOTATION', label: 'Quotations & RFQ', icon: 'quotation' as const },
  { key: 'PURCHASE', label: 'Purchases', icon: 'purchase' as const },
  { key: 'RETURNS', label: 'Returns', icon: 'return' as const },
  { key: 'ACCOUNTS', label: 'Accounts', icon: 'ledger' as const },
] as const;

export function EmailPanel({ values, draft, setField, saveImmediate }: SettingsPanelProps) {
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const [emailDraft, setEmailDraft] = useState<EmailSettingsDto>({});
  const [testRecipient, setTestRecipient] = useState('');
  const [activeDept, setActiveDept] = useState<string>('SALES');
  const [showOutbox, setShowOutbox] = useState(false);

  const emailQuery = useQuery({
    queryKey: ['authority', 'email', 'settings'],
    queryFn: async ({ signal }) => (await apiRequest<EmailSettingsDto>('/api/authority/email/settings', { signal })).data ?? {},
  });

  useEffect(() => {
    if (emailQuery.data) {
      setEmailDraft(emailQuery.data);
    }
  }, [emailQuery.data]);

  const outboxQuery = useQuery({
    queryKey: ['authority', 'email', 'outbox'],
    enabled: showOutbox,
    queryFn: async ({ signal }) => (await apiRequest<OutboxRow[]>('/api/authority/email/outbox', { signal })).data ?? [],
  });

  const saveEmailMut = useMutation({
    mutationFn: async () => apiRequest('/api/authority/email/settings', { method: 'PUT', body: emailDraft }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Email SMTP Settings Saved' });
      void qc.invalidateQueries({ queryKey: ['authority', 'email', 'settings'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Email Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const testEmailMut = useMutation({
    mutationFn: async (recipient: string) => apiRequest('/api/authority/email/test', { method: 'POST', body: { recipient } }),
    onSuccess: (_, recipient) => pushToast({ tone: 'success', title: 'Test Email Dispatched', body: recipient }),
    onError: (err) => pushToast({ tone: 'danger', title: 'Test Email Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const retryOutboxMut = useMutation({
    mutationFn: async (id: number) => apiRequest(`/api/authority/email/outbox/${id}/retry`, { method: 'POST' }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Email Queued for Retry' });
      void qc.invalidateQueries({ queryKey: ['authority', 'email', 'outbox'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Retry Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const flagOn = (key: string, def = true) => isBool(getVal(values, draft, key, def ? 'true' : 'false'), def);
  const routingOn = flagOn('email.activityRouting.enabled', false);
  const deptPrefix = `email.profile.${activeDept}`;
  const activeDeptMeta = DEPARTMENTS.find((d) => d.key === activeDept) ?? DEPARTMENTS[0];

  return (
    <div className="space-y-4">
      <div className="erp-settings-section space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 font-bold text-sm">
              <ErpIcon name="email" size={16} tone="purple" />
              <span>Email Account (SMTP)</span>
            </div>
            <p className="erp-field-hint m-0">Primary outbound SMTP delivery configuration stored securely on the server.</p>
          </div>
          <StatusBadge
            status={emailQuery.data?.passwordConfigured ? 'PASSWORD SET' : 'NOT SET'}
            tone={emailQuery.data?.passwordConfigured ? 'success' : 'warning'}
          />
        </div>

        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); saveEmailMut.mutate(); }}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <FormField label="Sending Email Address" icon="email" htmlFor="em-addr">
              <ErpInput id="em-addr" type="email" value={emailDraft.email ?? ''} placeholder="name@example.com" onChange={(e) => setEmailDraft((p) => ({ ...p, email: e.target.value }))} />
            </FormField>
            <FormField label="Email App Password (leave blank to keep)" icon="lock" htmlFor="em-pass">
              <ErpInput id="em-pass" type="password" value={emailDraft.appPassword ?? ''} placeholder="Provider app password" onChange={(e) => setEmailDraft((p) => ({ ...p, appPassword: e.target.value }))} />
            </FormField>
            <FormField label="SMTP Host" icon="company" htmlFor="em-host">
              <ErpInput id="em-host" value={emailDraft.host ?? ''} placeholder="smtp.gmail.com" onChange={(e) => setEmailDraft((p) => ({ ...p, host: e.target.value }))} />
            </FormField>
            <FormField label="SMTP Port" icon="settings" htmlFor="em-port">
              <ErpInput id="em-port" type="number" value={String(emailDraft.port ?? 587)} onChange={(e) => setEmailDraft((p) => ({ ...p, port: Number(e.target.value) || 587 }))} />
            </FormField>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <ErpButton type="submit" roleVariant="save" size="sm" icon="save" disabled={saveEmailMut.isPending}>
              Save SMTP Settings
            </ErpButton>
            <div className="flex-1 min-w-52">
              <FormField label="Send Test Email To" icon="send" htmlFor="em-test">
                <ErpInput id="em-test" type="email" value={testRecipient} placeholder="test@example.com" onChange={(e) => setTestRecipient(e.target.value)} />
              </FormField>
            </div>
            <ErpButton roleVariant="comms" size="sm" icon="send" disabled={!testRecipient || testEmailMut.isPending} onClick={() => testEmailMut.mutate(testRecipient)}>
              Test Email
            </ErpButton>
          </div>
        </form>
      </div>

      <div className="erp-settings-section space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-bold text-sm">Department &amp; Activity Email Routing</div>
            <div className="erp-field-hint">Toggle dedicated department sender accounts with separate passcodes.</div>
          </div>
          <ErpToggleSwitch
            checked={routingOn}
            onChange={(v) => saveImmediate('email.activityRouting.enabled', String(v))}
            label={`Activity Routing: ${routingOn ? 'ON' : 'OFF'}`}
            tone="primary"
          />
        </div>

        {routingOn ? (
          <div className="space-y-3">
            <div className="erp-tab-strip">
              {DEPARTMENTS.map((d) => (
                <ErpButton
                  key={d.key}
                  roleVariant={activeDept === d.key ? 'primary' : 'ghost'}
                  size="sm"
                  icon={d.icon}
                  onClick={() => setActiveDept(d.key)}
                >
                  {d.label}
                </ErpButton>
              ))}
            </div>
            <div className="erp-settings-subcard space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-xs">Configuring: {activeDeptMeta.label}</span>
                <ErpToggleSwitch
                  checked={flagOn(`${deptPrefix}.enabled`, false)}
                  onChange={(v) => setField(`${deptPrefix}.enabled`, String(v))}
                  label="Use Dedicated Account for this Department"
                  tone="success"
                />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <FormField label="Sender Display Name" icon="customer" htmlFor="dp-name">
                  <ErpInput id="dp-name" value={getVal(values, draft, `${deptPrefix}.senderName`)} placeholder={`Company - ${activeDeptMeta.label}`} onChange={(e) => setField(`${deptPrefix}.senderName`, e.target.value)} />
                </FormField>
                <FormField label="Department Email Address" icon="email" htmlFor="dp-email">
                  <ErpInput id="dp-email" type="email" value={getVal(values, draft, `${deptPrefix}.email`)} placeholder="dept@company.in" onChange={(e) => setField(`${deptPrefix}.email`, e.target.value)} />
                </FormField>
                <FormField label="App Password / Passcode" icon="lock" htmlFor="dp-pass">
                  <ErpInput id="dp-pass" type="password" value={getVal(values, draft, `${deptPrefix}.password`)} placeholder="Dedicated app password" onChange={(e) => setField(`${deptPrefix}.password`, e.target.value)} />
                </FormField>
                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-2">
                    <FormField label="SMTP Host" icon="company" htmlFor="dp-host">
                      <ErpInput id="dp-host" value={getVal(values, draft, `${deptPrefix}.host`)} placeholder="smtp.gmail.com" onChange={(e) => setField(`${deptPrefix}.host`, e.target.value)} />
                    </FormField>
                  </div>
                  <FormField label="Port" icon="settings" htmlFor="dp-port">
                    <ErpInput id="dp-port" type="number" value={getVal(values, draft, `${deptPrefix}.port`, '587')} onChange={(e) => setField(`${deptPrefix}.port`, e.target.value)} />
                  </FormField>
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </div>

      <div className="erp-settings-section space-y-3">
        <div className="font-bold text-sm">Dispatch Behavior &amp; Confirmation Prompts</div>
        <div className="grid grid-cols-1 gap-3">
          <ErpToggleSwitch
            checked={flagOn('bank.paymentConfirmationEmail.enabled', true)}
            onChange={(v) => saveImmediate('bank.paymentConfirmationEmail.enabled', String(v))}
            label="Payment Receipts & Remittance Advice (Email)"
            description="Enable Email dispatch with letterhead and Live Status tracking for receipts, disbursements, and refunds."
            tone="success"
          />
          <ErpToggleSwitch
            checked={flagOn('bank.promptRemittanceOnMatch.enabled', true)}
            onChange={(v) => saveImmediate('bank.promptRemittanceOnMatch.enabled', String(v))}
            label="Prompt Advice on Bank Statement Match"
            description="Show confirmation dialog after bank match. When OFF, transactions settle silently."
            tone="info"
          />
          <ErpToggleSwitch
            checked={flagOn('settlement.promptConfirmation.enabled', true)}
            onChange={(v) => saveImmediate('settlement.promptConfirmation.enabled', String(v))}
            label="Confirm & Dispatch Advice on Multi-Bill Settlement"
            description="Enable Email & WhatsApp confirmation dispatch when posting multi-bill receipts or supplier payments."
            tone="primary"
          />
        </div>
      </div>

      <div className="erp-settings-section space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-bold text-sm">Default CC / Auto-BCC &amp; Failed-Email Auto-Retry Outbox</div>
            <div className="erp-field-hint">Automatically include finance/archive copies and retry transient SMTP failures.</div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ErpToggleSwitch
              checked={flagOn('email.outbox.enabled', true)}
              onChange={(v) => saveImmediate('email.outbox.enabled', String(v))}
              label="Auto-Retry Outbox"
              tone="teal"
            />
            <ErpButton roleVariant="secondary" size="sm" icon="view" onClick={() => setShowOutbox((p) => !p)}>
              {showOutbox ? 'Hide Outbox' : 'View Outbox & Failed Queue'}
            </ErpButton>
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <FormField label="Default CC Addresses (Optional)" icon="email" htmlFor="em-cc">
            <ErpInput id="em-cc" value={getVal(values, draft, 'email.default.cc')} placeholder="accounts@company.com; manager@company.com" onChange={(e) => setField('email.default.cc', e.target.value)} />
          </FormField>
          <FormField label="Default Auto-BCC Archive (Optional)" icon="security" htmlFor="em-bcc">
            <ErpInput id="em-bcc" value={getVal(values, draft, 'email.default.bcc')} placeholder="compliance-archive@company.com" onChange={(e) => setField('email.default.bcc', e.target.value)} />
          </FormField>
        </div>

        {showOutbox ? (
          <div className="erp-settings-subcard space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-xs">Email Outbox Queue ({outboxQuery.data?.length ?? 0})</span>
              <ErpButton roleVariant="ghost" size="sm" icon="refresh" onClick={() => void qc.invalidateQueries({ queryKey: ['authority', 'email', 'outbox'] })}>Refresh</ErpButton>
            </div>
            {(outboxQuery.data ?? []).length === 0 ? (
              <div className="erp-field-hint">Outbox queue is empty.</div>
            ) : (
              <div className="space-y-1.5">
                {(outboxQuery.data ?? []).slice(0, 30).map((row) => (
                  <div key={row.id} className="erp-card p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="min-w-0 flex-1">
                      <div className="font-bold truncate">{row.subject || '(no subject)'}</div>
                      <div className="erp-field-hint erp-mono truncate">{row.toEmail} • Attempts: {row.attempts ?? 0}</div>
                      {row.lastError ? <div className="erp-field-error">{row.lastError}</div> : null}
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={row.status ?? 'PENDING'} />
                      <ErpButton roleVariant="secondary" size="sm" icon="refresh" disabled={retryOutboxMut.isPending} onClick={() => retryOutboxMut.mutate(row.id)}>
                        Retry
                      </ErpButton>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
