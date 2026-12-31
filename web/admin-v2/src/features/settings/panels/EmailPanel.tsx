import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ErpButton,
  ErpIcon,
  ErpInput,
  ErpSelect,
  ErpTextarea,
  ErpToggleSwitch,
  FormField,
  StatusBadge,
} from '../../../components/erp/ErpControls';
import { ModalFrame } from '../../../components/erp/dialogs/ErpModals';
import { useToast } from '../../../components/erp/ToastProvider';
import { apiRequest } from '../../../core/api/httpClient';
import { EMAIL_FORMAT_MODE_KEY } from '../../../core/comms/templateEngine';
import { TemplatesStudioModal } from '../components/TemplatesStudioModal';
import { AssetCard } from './AssetCard';
import { getVal, isBool, type SettingsPanelProps } from './types';

interface EmailSettingsDto {
  email?: string;
  appPassword?: string;
  host?: string;
  port?: number;
  passwordConfigured?: boolean;
}

interface OutboxItemDto {
  id: number;
  channel?: string;
  recipientTo?: string;
  recipientCc?: string;
  subject?: string;
  status?: string;
  attemptCount?: number;
  maxAttempts?: number;
  lastError?: string;
  referenceNo?: string;
  createdBy?: string;
  createdAt?: string;
  sentAt?: string;
}

interface OutboxSummary {
  total: number;
  sent: number;
  retrying: number;
  pending: number;
  failed: number;
}

interface OutboxPage {
  rows?: OutboxItemDto[];
  summary?: OutboxSummary;
  page?: number;
  size?: number;
  totalRows?: number;
  totalPages?: number;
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
  const [activeDept, setActiveDept] = useState<string>('SALES');
  const [outboxOpen, setOutboxOpen] = useState(false);
  const [outboxStatus, setOutboxStatus] = useState('ALL');
  const [outboxSearch, setOutboxSearch] = useState('');
  const [studioOpen, setStudioOpen] = useState(false);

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
    queryKey: ['authority', 'email', 'outbox', outboxStatus, outboxSearch],
    enabled: outboxOpen,
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams({ status: outboxStatus, q: outboxSearch.trim(), page: '0', size: '50' });
      return (await apiRequest<OutboxPage>(`/api/authority/email/outbox?${p.toString()}`, { signal })).data ?? { rows: [] };
    },
  });

  const saveEmailMut = useMutation({
    mutationFn: async () => apiRequest('/api/authority/email/settings', { method: 'PUT', body: emailDraft }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Email SMTP Settings Saved' });
      void qc.invalidateQueries({ queryKey: ['authority', 'email', 'settings'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Email Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const testDeptMut = useMutation({
    mutationFn: async (recipient: string) => apiRequest('/api/authority/email/test', { method: 'POST', body: { recipient } }),
    onSuccess: (_, recipient) => pushToast({ tone: 'success', title: 'Department Connection Test Sent', body: recipient }),
    onError: (err) => pushToast({ tone: 'danger', title: 'Connection Test Failed', body: err instanceof Error ? err.message : 'Error' }),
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
  const deptEmail = getVal(values, draft, `${deptPrefix}.email`).trim();

  return (
    <div className="space-y-4">
      <div className="erp-settings-section space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 font-bold text-sm">
              <ErpIcon name="email" size={16} tone="purple" />
              <span>Email Account (SMTP)</span>
            </div>
            <p className="erp-field-hint m-0">Configuration is stored securely in your workspace. Use the top Test Email button to verify delivery.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <ErpButton roleVariant="secondary" size="sm" icon="edit" onClick={() => setStudioOpen(true)}>
              Email Templates Studio
            </ErpButton>
            <ErpButton roleVariant="save" size="sm" icon="save" disabled={saveEmailMut.isPending} onClick={() => saveEmailMut.mutate()}>
              Save SMTP Settings
            </ErpButton>
          </div>
        </div>

        <form className="grid grid-cols-1 md:grid-cols-2 gap-3" onSubmit={(e: FormEvent) => { e.preventDefault(); saveEmailMut.mutate(); }}>
          <FormField label="Sending Email Address" icon="email" htmlFor="em-addr">
            <ErpInput id="em-addr" type="email" value={emailDraft.email ?? ''} placeholder="name@example.com" onChange={(e) => setEmailDraft((p) => ({ ...p, email: e.target.value }))} />
          </FormField>
          <FormField label="Email App Password" icon="lock" htmlFor="em-pass" hint={emailQuery.data?.passwordConfigured ? 'Leave blank to keep existing password' : 'Provider app password'}>
            <ErpInput id="em-pass" type="password" value={emailDraft.appPassword ?? ''} placeholder="Provider app password" onChange={(e) => setEmailDraft((p) => ({ ...p, appPassword: e.target.value }))} />
          </FormField>
          <FormField label="SMTP Host" icon="company" htmlFor="em-host">
            <ErpInput id="em-host" value={emailDraft.host ?? ''} placeholder="smtp.gmail.com" onChange={(e) => setEmailDraft((p) => ({ ...p, host: e.target.value }))} />
          </FormField>
          <FormField label="SMTP Port" icon="settings" htmlFor="em-port">
            <ErpInput id="em-port" type="number" value={String(emailDraft.port ?? 587)} onChange={(e) => setEmailDraft((p) => ({ ...p, port: Number(e.target.value) || 587 }))} />
          </FormField>
        </form>
      </div>

      <div className="erp-settings-section space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-bold text-sm">Global Email Format &amp; Signature</div>
            <div className="erp-field-hint">Applies across all 20 templates unless overridden per template in Email Templates Studio.</div>
          </div>
          <ErpToggleSwitch
            checked={flagOn('email.signature.attachToEmail', true)}
            onChange={(v) => saveImmediate('email.signature.attachToEmail', String(v))}
            label={`Email Signature: ${flagOn('email.signature.attachToEmail', true) ? 'ON' : 'OFF'}`}
            tone="primary"
          />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <FormField label="Company Default Format Mode" icon="email" htmlFor="em-fmt-mode">
            <ErpSelect
              id="em-fmt-mode"
              value={getVal(values, draft, EMAIL_FORMAT_MODE_KEY, 'HTML')}
              onChange={(e) => saveImmediate(EMAIL_FORMAT_MODE_KEY, e.target.value)}
            >
              <option value="HTML">HTML Card View (Executive)</option>
              <option value="STANDARD">Standard Plain Text</option>
            </ErpSelect>
          </FormField>
          <div className="md:col-span-2">
            <FormField label="Default Email Signature Text" icon="edit" htmlFor="em-sig-text">
              <ErpTextarea
                id="em-sig-text"
                rows={2}
                value={getVal(values, draft, 'email.signature')}
                placeholder="Warm regards,\nSales Team — Jasvi Industries"
                onChange={(e) => setField('email.signature', e.target.value)}
              />
            </FormField>
          </div>
        </div>
        <div className="max-w-md">
          <AssetCard
            title="Email Signature Banner / Image"
            purpose="Optional image embedded below outgoing email signature • PNG/JPG"
            resourceKey="email.signature.image"
            configuredPath={values['email.signature.image']}
            emptyText="No signature image selected"
            onUploaded={(key) => saveImmediate('email.signature.image', key)}
            onRemoved={() => saveImmediate('email.signature.image', '')}
          />
        </div>
      </div>

      <div className="erp-settings-section space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-bold text-sm">Department &amp; Activity Email Routing</div>
            <div className="erp-field-hint">Toggle between single master email and dedicated department accounts with separate passcodes.</div>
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
            <div className="erp-tab-strip items-center">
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
              <div className="ml-auto flex flex-wrap gap-2">
                <ErpButton
                  roleVariant="save"
                  size="sm"
                  icon="save"
                  onClick={() => {
                    for (const suffix of ['enabled', 'name', 'email', 'password', 'host', 'port']) {
                      const k = `${deptPrefix}.${suffix}`;
                      if (k in draft) saveImmediate(k, draft[k] ?? '');
                    }
                    pushToast({ tone: 'success', title: `${activeDeptMeta.label} Saved` });
                  }}
                >
                  Save Department
                </ErpButton>
                <ErpButton
                  roleVariant="secondary"
                  size="sm"
                  icon="send"
                  disabled={!deptEmail || testDeptMut.isPending}
                  onClick={() => testDeptMut.mutate(deptEmail)}
                >
                  Test Connection
                </ErpButton>
              </div>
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
                  <ErpInput id="dp-name" value={getVal(values, draft, `${deptPrefix}.name`)} placeholder={`Company - ${activeDeptMeta.label}`} onChange={(e) => setField(`${deptPrefix}.name`, e.target.value)} />
                </FormField>
                <FormField label="Department Email Address" icon="email" htmlFor="dp-email">
                  <ErpInput id="dp-email" type="email" value={getVal(values, draft, `${deptPrefix}.email`)} placeholder="dept@company.in" onChange={(e) => setField(`${deptPrefix}.email`, e.target.value)} />
                </FormField>
                <FormField label="Email App Password / Passcode" icon="lock" htmlFor="dp-pass">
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
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-bold text-sm">Payment Receipts &amp; Remittance Advice (Email)</div>
            <div className="erp-field-hint">Enable Email dispatch with letterhead and Live Status tracking for receipts, disbursements, and refunds.</div>
          </div>
          <ErpToggleSwitch
            checked={flagOn('bank.paymentConfirmationEmail.enabled', true)}
            onChange={(v) => saveImmediate('bank.paymentConfirmationEmail.enabled', String(v))}
            label={`Payment Receipts: ${flagOn('bank.paymentConfirmationEmail.enabled', true) ? 'ON' : 'OFF'}`}
            tone="success"
          />
        </div>
      </div>

      <div className="erp-settings-section flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="font-bold text-sm">Prompt Advice on Bank Statement Match</div>
          <div className="erp-field-hint">Show confirmation dialog after bank statement match. When turned OFF, transactions settle silently.</div>
        </div>
        <ErpToggleSwitch
          checked={flagOn('bank.promptRemittanceOnMatch.enabled', true)}
          onChange={(v) => saveImmediate('bank.promptRemittanceOnMatch.enabled', String(v))}
          label={`Bank Match Prompt: ${flagOn('bank.promptRemittanceOnMatch.enabled', true) ? 'ON' : 'OFF'}`}
          tone="info"
        />
      </div>

      <div className="erp-settings-section flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="font-bold text-sm">Confirm &amp; Dispatch Advice on Multi-Bill Settlement</div>
          <div className="erp-field-hint">Enable Email &amp; WhatsApp confirmation dispatch when posting Multi-Bill receipts, supplier payments, and advance adjustments.</div>
        </div>
        <ErpToggleSwitch
          checked={flagOn('settlement.promptConfirmation.enabled', true)}
          onChange={(v) => saveImmediate('settlement.promptConfirmation.enabled', String(v))}
          label={`Multi-Bill Confirmation: ${flagOn('settlement.promptConfirmation.enabled', true) ? 'ON' : 'OFF'}`}
          tone="primary"
        />
      </div>

      <div className="erp-settings-section space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-bold text-sm">Default CC / Auto-BCC &amp; Failed-Email Auto-Retry Outbox</div>
            <div className="erp-field-hint">Automatically include finance/archive copies on outgoing business emails and retry transient SMTP failures.</div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ErpToggleSwitch
              checked={flagOn('email.outbox.enabled', true)}
              onChange={(v) => saveImmediate('email.outbox.enabled', String(v))}
              label={`Auto-Retry Outbox: ${flagOn('email.outbox.enabled', true) ? 'ON' : 'OFF'}`}
              tone="teal"
            />
            <ErpButton roleVariant="secondary" size="sm" icon="view" onClick={() => setOutboxOpen(true)}>
              View Outbox &amp; Failed Queue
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
      </div>

      <ModalFrame
        open={outboxOpen}
        title="Email Outbox & Failed Queue"
        subtitle="Inspect queued or failed outbound emails and trigger manual retries"
        icon="email"
        size="lg"
        onClose={() => setOutboxOpen(false)}
        footer={
          <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void qc.invalidateQueries({ queryKey: ['authority', 'email', 'outbox'] })}>
            Refresh Queue
          </ErpButton>
        }
      >
        <div className="space-y-3">
          {outboxQuery.data?.summary ? (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
              <div className="erp-settings-subcard"><div className="erp-fg-neutral">Total</div><div className="font-extrabold text-sm">{outboxQuery.data.summary.total}</div></div>
              <div className="erp-settings-subcard"><div className="erp-fg-success">Sent</div><div className="font-extrabold text-sm erp-fg-success">{outboxQuery.data.summary.sent}</div></div>
              <div className="erp-settings-subcard"><div className="erp-fg-warning">Retrying</div><div className="font-extrabold text-sm erp-fg-warning">{outboxQuery.data.summary.retrying}</div></div>
              <div className="erp-settings-subcard"><div className="erp-fg-info">Pending</div><div className="font-extrabold text-sm erp-fg-info">{outboxQuery.data.summary.pending}</div></div>
              <div className="erp-settings-subcard"><div className="erp-fg-danger">Failed</div><div className="font-extrabold text-sm erp-fg-danger">{outboxQuery.data.summary.failed}</div></div>
            </div>
          ) : null}

          <div className="flex flex-wrap gap-2 items-center">
            <div className="flex-1 min-w-52">
              <ErpInput placeholder="Search recipient, subject, ref # or error..." value={outboxSearch} onChange={(e) => setOutboxSearch(e.target.value)} />
            </div>
            <ErpSelect value={outboxStatus} onChange={(e) => setOutboxStatus(e.target.value)}>
              <option value="ALL">All Statuses</option>
              <option value="SENT">SENT</option>
              <option value="RETRYING">RETRYING</option>
              <option value="PENDING">PENDING</option>
              <option value="FAILED">FAILED</option>
            </ErpSelect>
          </div>

          {outboxQuery.isLoading ? (
            <div className="erp-field-hint">Loading outbox queue...</div>
          ) : (outboxQuery.data?.rows ?? []).length === 0 ? (
            <div className="erp-field-hint">Outbox queue is empty for the current filter.</div>
          ) : (
            (outboxQuery.data?.rows ?? []).map((row) => (
              <div key={row.id} className="erp-settings-subcard flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="min-w-0 flex-1">
                  <div className="font-bold truncate">{row.subject || '(no subject)'}</div>
                  <div className="erp-field-hint erp-mono truncate">
                    To: {row.recipientTo || '—'}{row.referenceNo ? ` • Ref: ${row.referenceNo}` : ''} • Attempts: {row.attemptCount ?? 0}/{row.maxAttempts ?? 3}
                  </div>
                  {row.lastError ? <div className="erp-field-error">{row.lastError}</div> : null}
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={row.status ?? 'PENDING'} />
                  <ErpButton roleVariant="secondary" size="sm" icon="refresh" disabled={retryOutboxMut.isPending} onClick={() => retryOutboxMut.mutate(row.id)}>
                    Retry
                  </ErpButton>
                </div>
              </div>
            ))
          )}
        </div>
      </ModalFrame>

      <TemplatesStudioModal
        open={studioOpen}
        channel="EMAIL"
        onClose={() => setStudioOpen(false)}
        values={values}
        draft={draft}
        setField={setField}
        saveImmediate={saveImmediate}
      />
    </div>
  );
}
