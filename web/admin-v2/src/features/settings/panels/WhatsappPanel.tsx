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
import { useLookupValues } from '../../../core/lookups/useLookups';
import { TemplatesStudioModal } from '../components/TemplatesStudioModal';
import { getVal, isBool, type SettingsPanelProps } from './types';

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
  connectionStatus?: string;
  isDefault?: boolean;
  isActive?: boolean;
}

interface WaHealthDto {
  connected?: boolean;
  message?: string;
  serverVersion?: string;
  sessions?: number;
}

interface WaQrDto {
  qrImageBase64?: string;
  session?: string;
  status?: string;
  message?: string;
  qr?: string;
  dataUrl?: string;
  image?: string;
}

interface WaRoutingDto {
  salesChannelId?: number | null;
  purchaseChannelId?: number | null;
  quotationChannelId?: number | null;
}

export function WhatsappPanel({ values, draft, setField, saveImmediate }: SettingsPanelProps) {
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const [waDraft, setWaDraft] = useState<WahaSettingsDto>({});
  const [newChannel, setNewChannel] = useState<WaChannelDto>({ isActive: true });
  const [routing, setRouting] = useState<WaRoutingDto>({});
  const [channelsModalOpen, setChannelsModalOpen] = useState(false);
  const [qrImage, setQrImage] = useState<string | null>(null);
  const [qrStatus, setQrStatus] = useState<string | null>(null);
  const [qrSession, setQrSession] = useState<string | undefined>(undefined);
  const [studioOpen, setStudioOpen] = useState(false);
  const [testWaOpen, setTestWaOpen] = useState(false);
  const [testPhone, setTestPhone] = useState('');
  const [testMessage, setTestMessage] = useState('Jasvi ERP WhatsApp diagnostic test message.');

  const sendersQuery = useLookupValues('WHATSAPP_SENDER');

  const waQuery = useQuery({
    queryKey: ['authority', 'whatsapp', 'settings'],
    queryFn: async ({ signal }) => (await apiRequest<WahaSettingsDto>('/api/authority/whatsapp/settings', { signal })).data ?? {},
  });

  const waChannelsQuery = useQuery({
    queryKey: ['authority', 'whatsapp', 'channels'],
    queryFn: async ({ signal }) => (await apiRequest<WaChannelDto[]>('/api/authority/whatsapp/channels', { signal })).data ?? [],
  });

  const routingQuery = useQuery({
    queryKey: ['authority', 'whatsapp', 'routing'],
    queryFn: async ({ signal }) => (await apiRequest<WaRoutingDto>('/api/authority/whatsapp/routing', { signal })).data ?? {},
  });

  useEffect(() => {
    if (waQuery.data) setWaDraft(waQuery.data);
  }, [waQuery.data]);

  useEffect(() => {
    if (routingQuery.data) setRouting(routingQuery.data);
  }, [routingQuery.data]);

  const saveWaMut = useMutation({
    mutationFn: async () => {
      await apiRequest('/api/authority/whatsapp/settings', { method: 'PUT', body: waDraft });
      await apiRequest('/api/authority/whatsapp/routing', { method: 'PUT', body: routing });
      // Mirror canonical keys to application_setting (Desktop parity)
      const mirror: Record<string, string> = {
        'whatsapp.waha.endpoint': waDraft.endpoint ?? '',
        'whatsapp.waha.enabled': String(Boolean(waDraft.enabled)),
        'whatsapp.waha.disconnected_message': waDraft.disconnectedMessage ?? '',
      };
      const chList = waChannelsQuery.data ?? [];
      const chLabel = (id?: number | null) => {
        const found = chList.find((c) => c.id === id);
        return found ? (found.displayName || found.channelCode || '') : '';
      };
      mirror['whatsapp.channel.sales_name'] = chLabel(routing.salesChannelId);
      mirror['whatsapp.channel.purchase_name'] = chLabel(routing.purchaseChannelId);
      mirror['whatsapp.channel.quotation_name'] = chLabel(routing.quotationChannelId);
      await apiRequest('/api/support/settings', { method: 'PUT', body: { values: mirror } });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'WhatsApp Settings Saved' });
      void qc.invalidateQueries({ queryKey: ['authority', 'whatsapp', 'settings'] });
      void qc.invalidateQueries({ queryKey: ['authority', 'whatsapp', 'routing'] });
      void qc.invalidateQueries({ queryKey: ['support', 'settings'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'WhatsApp Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const testMut = useMutation({
    mutationFn: async () => apiRequest<WaHealthDto>('/api/authority/whatsapp/test', { method: 'POST' }),
    onSuccess: (res) => {
      const ver = res.data?.serverVersion ? ` (v${res.data.serverVersion})` : '';
      pushToast({
        tone: res.data?.connected ? 'success' : 'warning',
        title: res.data?.connected ? `WAHA Connected${ver}` : `WAHA Offline${ver}`,
        body: res.data?.message ?? '',
      });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Status Check Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const sendTestWaMut = useMutation({
    mutationFn: async () =>
      apiRequest<{ success?: boolean; message?: string }>('/api/authority/whatsapp/send-text', {
        method: 'POST',
        body: { recipientPhone: testPhone.trim(), message: testMessage.trim(), includeSignature: false },
      }),
    onSuccess: (res) => {
      pushToast({ tone: res.data?.success === false ? 'warning' : 'success', title: 'Test WhatsApp Dispatched', body: res.data?.message ?? testPhone });
      if (res.data?.success !== false) setTestWaOpen(false);
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Test WhatsApp Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const startDockerMut = useMutation({
    mutationFn: async () => apiRequest<{ message?: string }>('/api/authority/whatsapp/server/start-docker', { method: 'POST' }),
    onSuccess: (res) => pushToast({ tone: 'info', title: 'WAHA Engine Start Requested', body: res.data?.message ?? '' }),
    onError: (err) => pushToast({ tone: 'danger', title: 'Engine Start Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const addChannelMut = useMutation({
    mutationFn: async () => apiRequest('/api/authority/whatsapp/channels', { method: 'POST', body: newChannel }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'WhatsApp Channel Saved' });
      setNewChannel({ isActive: true });
      void qc.invalidateQueries({ queryKey: ['authority', 'whatsapp', 'channels'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Channel Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const deleteChannelMut = useMutation({
    mutationFn: async (id: number) => apiRequest(`/api/authority/whatsapp/channels/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      pushToast({ tone: 'info', title: 'Channel Deleted' });
      void qc.invalidateQueries({ queryKey: ['authority', 'whatsapp', 'channels'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Delete Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const defaultChannelMut = useMutation({
    mutationFn: async (id: number) => apiRequest(`/api/authority/whatsapp/channels/${id}/default`, { method: 'PUT' }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Default Channel Updated' });
      void qc.invalidateQueries({ queryKey: ['authority', 'whatsapp', 'channels'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Update Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const loadQr = async (session?: string, silent = false) => {
    try {
      const url = session ? `/api/authority/whatsapp/qr/${encodeURIComponent(session)}` : '/api/authority/whatsapp/qr';
      const res = await apiRequest<WaQrDto>(url);
      const d = res.data ?? {};
      const img = d.qrImageBase64 ?? d.dataUrl ?? d.qr ?? d.image ?? null;
      setQrSession(session);
      setQrStatus(d.status ? `${d.status}${d.message ? ` — ${d.message}` : ''}` : (d.message ?? null));
      setQrImage(img);
      if (!img && !silent) {
        pushToast({ tone: d.status === 'WORKING' || d.status === 'CONNECTED' ? 'success' : 'info', title: d.status || 'No QR returned', body: d.message || 'Session may already be connected or WAHA is offline.' });
      }
    } catch (err) {
      if (!silent) pushToast({ tone: 'danger', title: 'QR Fetch Failed', body: err instanceof Error ? err.message : 'Error' });
    }
  };

  // Auto-poll QR pairing status every 2.5s while QR panel is visible (Desktop parity)
  useEffect(() => {
    if (!channelsModalOpen || !qrImage) return;
    const timer = window.setInterval(() => {
      void loadQr(qrSession, true);
    }, 2500);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channelsModalOpen, qrImage, qrSession]);

  const channels = waChannelsQuery.data ?? [];
  const payWaOn = isBool(getVal(values, draft, 'whatsapp.paymentConfirmation.enabled', 'true'), true);

  return (
    <div className="space-y-4">
      <div className="erp-settings-section space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 font-bold text-sm">
              <ErpIcon name="whatsapp" size={16} tone="success" />
              <span>WAHA Docker Engine &amp; Server Connection</span>
            </div>
            <p className="erp-field-hint m-0">Automated document dispatch, multi-number WAHA engine, department channel routing, and instant client notifications.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ErpButton roleVariant="secondary" size="sm" icon="edit" onClick={() => setStudioOpen(true)}>
              WhatsApp Templates Studio
            </ErpButton>
            <ErpButton roleVariant="secondary" size="sm" icon="activity" disabled={startDockerMut.isPending} onClick={() => startDockerMut.mutate()}>
              Start WAHA Engine
            </ErpButton>
            <ErpButton roleVariant="secondary" size="sm" icon="whatsapp" onClick={() => setTestWaOpen(true)}>
              Send Test WhatsApp
            </ErpButton>
            <ErpButton roleVariant="comms" size="sm" icon="refresh" disabled={testMut.isPending} onClick={() => testMut.mutate()}>
              Check Status
            </ErpButton>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <FormField label="WAHA Docker Endpoint" icon="link" htmlFor="wa-ep" hint="Default local endpoint is http://localhost:3000 or your remote company server URL.">
            <ErpInput id="wa-ep" value={waDraft.endpoint ?? ''} placeholder="http://localhost:3000" onChange={(e) => setWaDraft((p) => ({ ...p, endpoint: e.target.value }))} />
          </FormField>
          <FormField label="Active WhatsApp Sender Number (from Master Lookup)" icon="phone" htmlFor="wa-sender" hint="Primary phone number used for outgoing system alerts and default messages.">
            <ErpSelect id="wa-sender" value={getVal(values, draft, 'whatsapp.active_sender_number')} onChange={(e) => setField('whatsapp.active_sender_number', e.target.value)}>
              <option value="">Default Primary Sender</option>
              {(sendersQuery.data ?? []).map((s) => <option key={s} value={s}>{s}</option>)}
            </ErpSelect>
          </FormField>
          <div className="md:col-span-2">
            <FormField label="WAHA API Key (Optional)" icon="key" htmlFor="wa-key" hint="API key configured in your WAHA container env file (stored encrypted on the server).">
              <ErpInput id="wa-key" type="password" value={waDraft.apiKey ?? ''} placeholder="Leave blank to keep existing API key" onChange={(e) => setWaDraft((p) => ({ ...p, apiKey: e.target.value }))} />
            </FormField>
          </div>
        </div>

        <div className="erp-settings-subcard flex flex-wrap items-center justify-between gap-2">
          <ErpToggleSwitch
            checked={Boolean(waDraft.enabled)}
            onChange={(v) => setWaDraft((p) => ({ ...p, enabled: v }))}
            label="Enable Server Automated WhatsApp Dispatch"
            tone="success"
          />
          <ErpButton roleVariant="primary" size="sm" icon="qr" onClick={() => setChannelsModalOpen(true)}>
            Manage Channels &amp; Scan QR
          </ErpButton>
        </div>

        <FormField label="Custom Disconnected Error Message (Optional)" icon="warning" htmlFor="wa-disc" hint="Custom error displayed to users when WhatsApp engine is disconnected or requires pairing.">
          <ErpInput id="wa-disc" value={waDraft.disconnectedMessage ?? ''} placeholder="e.g. WhatsApp is currently disconnected. Please scan QR in Settings > WhatsApp." onChange={(e) => setWaDraft((p) => ({ ...p, disconnectedMessage: e.target.value }))} />
        </FormField>
      </div>

      <div className="erp-settings-section space-y-3">
        <div>
          <div className="font-bold text-sm">Department Channel Routing</div>
          <div className="erp-field-hint">Route different business document types through specialized WhatsApp sender numbers.</div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <FormField label="Sales Invoices & Challans" icon="sales" htmlFor="wa-rt-sales">
            <ErpSelect id="wa-rt-sales" value={String(routing.salesChannelId ?? '')} onChange={(e) => setRouting((p) => ({ ...p, salesChannelId: e.target.value ? Number(e.target.value) : null }))}>
              <option value="">Default (Same as Primary Company)</option>
              {channels.map((ch) => <option key={String(ch.id)} value={String(ch.id ?? '')}>{ch.displayName || ch.channelCode}</option>)}
            </ErpSelect>
          </FormField>
          <FormField label="Purchase Orders & RFQs" icon="purchase" htmlFor="wa-rt-pur">
            <ErpSelect id="wa-rt-pur" value={String(routing.purchaseChannelId ?? '')} onChange={(e) => setRouting((p) => ({ ...p, purchaseChannelId: e.target.value ? Number(e.target.value) : null }))}>
              <option value="">Default (Same as Primary Company)</option>
              {channels.map((ch) => <option key={String(ch.id)} value={String(ch.id ?? '')}>{ch.displayName || ch.channelCode}</option>)}
            </ErpSelect>
          </FormField>
          <FormField label="Quotations & Estimates" icon="quotation" htmlFor="wa-rt-qtn">
            <ErpSelect id="wa-rt-qtn" value={String(routing.quotationChannelId ?? '')} onChange={(e) => setRouting((p) => ({ ...p, quotationChannelId: e.target.value ? Number(e.target.value) : null }))}>
              <option value="">Default (Same as Sales Channel)</option>
              {channels.map((ch) => <option key={String(ch.id)} value={String(ch.id ?? '')}>{ch.displayName || ch.channelCode}</option>)}
            </ErpSelect>
          </FormField>
          <div className="erp-settings-subcard self-end text-xs">
            <div className="font-semibold">Generic Dispatches &amp; Fallback:</div>
            <div className="erp-field-hint">Payment receipts, briefing &amp; direct chat route via Active Primary Sender.</div>
          </div>
        </div>
      </div>

      <div className="erp-settings-section space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-bold text-sm">WhatsApp Global Signature &amp; Payment Receipts</div>
            <div className="erp-field-hint">Enable WhatsApp signature footer and automated payment receipt dispatch.</div>
          </div>
          <div className="flex flex-wrap gap-3">
            <ErpToggleSwitch
              checked={isBool(getVal(values, draft, 'email.signature.attachToWhatsapp', 'false'), false)}
              onChange={(v) => saveImmediate('email.signature.attachToWhatsapp', String(v))}
              label={`Signature: ${isBool(getVal(values, draft, 'email.signature.attachToWhatsapp', 'false'), false) ? 'ON' : 'OFF'}`}
              tone="primary"
            />
            <ErpToggleSwitch
              checked={payWaOn}
              onChange={(v) => saveImmediate('whatsapp.paymentConfirmation.enabled', String(v))}
              label={`Payment Receipts: ${payWaOn ? 'ON' : 'OFF'}`}
              tone="success"
            />
          </div>
        </div>
        <FormField label="Default WhatsApp Signature Text" icon="edit" htmlFor="wa-sig-text">
          <ErpTextarea
            id="wa-sig-text"
            rows={2}
            value={getVal(values, draft, 'email.signature')}
            placeholder="Sent via Jasvi Industries ERP"
            onChange={(e) => setField('email.signature', e.target.value)}
          />
        </FormField>
      </div>

      <div className="settings-panel-footer">
        <ErpButton roleVariant="secondary" size="sm" icon="refresh" disabled={testMut.isPending} onClick={() => testMut.mutate()}>
          Check Engine Status
        </ErpButton>
        <ErpButton roleVariant="save" size="sm" icon="save" disabled={saveWaMut.isPending} onClick={() => saveWaMut.mutate()}>
          Save WhatsApp Settings
        </ErpButton>
      </div>

      <ModalFrame
        open={channelsModalOpen}
        title="Manage WhatsApp Channels & Scan QR"
        subtitle="Pair multi-number WAHA sessions, switch default sender, or remove channels"
        icon="whatsapp"
        size="lg"
        onClose={() => { setChannelsModalOpen(false); setQrImage(null); }}
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold text-sm">Connected Channels ({channels.length})</div>
            <ErpButton roleVariant="secondary" size="sm" icon="qr" onClick={() => void loadQr()}>Scan Default QR</ErpButton>
          </div>

          {qrImage || qrStatus ? (
            <div className="erp-settings-subcard flex flex-col items-center gap-2">
              <div className="font-bold text-xs">Scan with WhatsApp Linked Devices</div>
              {qrStatus ? <StatusBadge status={qrStatus} tone={qrStatus.includes('WORKING') || qrStatus.includes('CONNECTED') ? 'success' : 'info'} /> : null}
              {qrImage ? <img src={qrImage.startsWith('data:') ? qrImage : `data:image/png;base64,${qrImage}`} alt="WhatsApp Pairing QR" className="max-h-56" /> : null}
              <ErpButton roleVariant="ghost" size="sm" onClick={() => { setQrImage(null); setQrStatus(null); }}>Close QR</ErpButton>
            </div>
          ) : null}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {channels.map((ch, i) => (
              <div key={String(ch.id ?? i)} className="erp-settings-subcard flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-bold flex items-center gap-2">
                    <span>{ch.displayName || ch.channelCode}</span>
                    {ch.isDefault ? <StatusBadge status="PRIMARY" tone="primary" /> : null}
                  </div>
                  <div className="erp-field-hint erp-mono">{ch.phoneNumber} • {ch.sessionName}</div>
                </div>
                <div className="flex items-center gap-1.5">
                  <StatusBadge status={ch.connectionStatus || (ch.isActive ? 'ACTIVE' : 'INACTIVE')} tone={(ch.connectionStatus ?? '').toUpperCase().includes('WORK') || (ch.connectionStatus ?? '').toUpperCase().includes('CONNECT') ? 'success' : undefined} />
                  <ErpButton roleVariant="secondary" size="sm" icon="edit" onClick={() => setNewChannel({ ...ch })}>Edit</ErpButton>
                  {ch.sessionName ? <ErpButton roleVariant="secondary" size="sm" icon="qr" onClick={() => void loadQr(ch.sessionName)}>QR</ErpButton> : null}
                  {ch.id !== undefined && !ch.isDefault ? (
                    <ErpButton roleVariant="ghost" size="sm" onClick={() => { if (ch.id !== undefined) defaultChannelMut.mutate(ch.id); }}>Set Default</ErpButton>
                  ) : null}
                  {ch.id !== undefined ? (
                    <ErpButton roleVariant="delete" size="sm" icon="delete" onClick={() => { if (ch.id !== undefined) deleteChannelMut.mutate(ch.id); }}>Delete</ErpButton>
                  ) : null}
                </div>
              </div>
            ))}
          </div>

          <form className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 pt-2 border-t" onSubmit={(e: FormEvent) => { e.preventDefault(); addChannelMut.mutate(); }}>
            <ErpInput placeholder="Code (e.g. SALES)" value={newChannel.channelCode ?? ''} onChange={(e) => setNewChannel((p) => ({ ...p, channelCode: e.target.value }))} />
            <ErpInput placeholder="Display Name" value={newChannel.displayName ?? ''} onChange={(e) => setNewChannel((p) => ({ ...p, displayName: e.target.value }))} />
            <ErpInput placeholder="Phone (+91...)" value={newChannel.phoneNumber ?? ''} onChange={(e) => setNewChannel((p) => ({ ...p, phoneNumber: e.target.value }))} />
            <ErpInput placeholder="Session Name" value={newChannel.sessionName ?? ''} onChange={(e) => setNewChannel((p) => ({ ...p, sessionName: e.target.value }))} />
            <ErpButton type="submit" roleVariant="create" size="sm" icon="create" disabled={addChannelMut.isPending}>{newChannel.id ? 'Update Channel' : 'Add Channel'}</ErpButton>
          </form>
        </div>
      </ModalFrame>

      <ModalFrame
        open={testWaOpen}
        title="Send Test WhatsApp"
        subtitle="Verify live WAHA text delivery to a test mobile number"
        icon="whatsapp"
        size="sm"
        onClose={() => setTestWaOpen(false)}
        footer={
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" size="sm" onClick={() => setTestWaOpen(false)}>Cancel</ErpButton>
            <ErpButton roleVariant="primary" size="sm" icon="send" disabled={!testPhone.trim() || !testMessage.trim() || sendTestWaMut.isPending} onClick={() => sendTestWaMut.mutate()}>
              {sendTestWaMut.isPending ? 'Sending...' : 'Send Test WhatsApp'}
            </ErpButton>
          </div>
        }
      >
        <div className="space-y-3">
          <FormField label="Recipient Mobile (+91...)" icon="phone" required htmlFor="wa-test-ph">
            <ErpInput id="wa-test-ph" value={testPhone} placeholder="+9198XXXXXXXX" onChange={(e) => setTestPhone(e.target.value)} />
          </FormField>
          <FormField label="Test Message" icon="chat" required htmlFor="wa-test-msg">
            <ErpTextarea id="wa-test-msg" rows={3} value={testMessage} onChange={(e) => setTestMessage(e.target.value)} />
          </FormField>
        </div>
      </ModalFrame>

      <TemplatesStudioModal
        open={studioOpen}
        channel="WHATSAPP"
        onClose={() => setStudioOpen(false)}
        values={values}
        draft={draft}
        setField={setField}
        saveImmediate={saveImmediate}
      />
    </div>
  );
}
