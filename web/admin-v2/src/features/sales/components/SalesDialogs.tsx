import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ErpButton, ErpDatePicker, ErpInput, ErpSelect, ErpTextarea, FormField, StatusBadge } from '../../../components/erp/ErpControls';
import { useToast } from '../../../components/erp/ToastProvider';
import { ErpProgressBar, LiveOperationModal, ModalFrame } from '../../../components/erp/dialogs/ErpModals';
import { PostingFlowModal } from './PostingFlowModal';
import { apiRequest, fetchAuthenticatedBlob, uploadBinary } from '../../../core/api/httpClient';
import { buildDocumentRenderUrl, downloadOfficialDocument } from '../../../core/documents/officialDocs';
import { formatBusinessDate, formatInr, todayBusinessIso } from '../../../core/clock/businessClock';
import { useAuth } from '../../../core/auth/permissions';
import { useLookupValues } from '../../../core/lookups/useLookups';
import { useSettings } from '../../../core/settings/settingsStore';
import {
  TEMPLATE_CATALOG,
  buildExecutiveEmailHtml,
  emailBodyKey,
  emailSubjectKey,
  resolveEmailTemplate,
  resolveTemplateKeyForEntity,
  resolveWhatsappTemplate,
  whatsappBodyKey,
} from '../../../core/comms/templateEngine';
import type { BarcodePreviewDto, PaymentRowDto, ReturnableLineDto } from '../../../core/api/salesTypes';

const ALLOWED_PROOF_EXT = /\.(pdf|png|jpe?g)$/i;
const MAX_PROOF_BYTES = 5 * 1024 * 1024;
const EMAIL_TOKEN_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface MasterLookupItem {
  lookupValue: string;
  description?: string;
  active?: boolean;
}

export interface EmailDispatchProps {
  open: boolean;
  onClose: () => void;
  entityType: 'SALE' | 'PURCHASE' | 'QUOTATION' | 'SALES_RETURN' | 'PURCHASE_RETURN' | 'CREDIT_NOTE' | 'DEBIT_NOTE' | 'ENQUIRY' | 'PAYMENT';
  entityId: number;
  referenceNo: string;
  defaultRecipient?: string;
  defaultSubject: string;
  defaultBody: string;
  renderType?: 'SALE' | 'PURCHASE' | 'QUOTATION' | 'SALES_RETURN' | 'PURCHASE_RETURN' | 'CREDIT_NOTE' | 'DEBIT_NOTE';
  onSent?: () => void;
}

export function EmailDispatchModal({
  open,
  onClose,
  entityType,
  entityId,
  referenceNo,
  defaultRecipient = '',
  defaultSubject,
  defaultBody,
  renderType,
  onSent,
}: EmailDispatchProps) {
  const [recipient, setRecipient] = useState(defaultRecipient);
  const [cc, setCc] = useState('');
  const [bcc, setBcc] = useState('');
  const [showCcBcc, setShowCcBcc] = useState(false);
  const [selectedTpl, setSelectedTpl] = useState(() => resolveTemplateKeyForEntity(entityType));
  const [subject, setSubject] = useState(defaultSubject);
  const [body, setBody] = useState(defaultBody);
  const [formatMode, setFormatMode] = useState<'HTML' | 'STANDARD'>('HTML');
  const [senderEmail, setSenderEmail] = useState<string | undefined>(undefined);
  const [senderDisplayName, setSenderDisplayName] = useState<string | undefined>(undefined);
  const [attachPdf, setAttachPdf] = useState(Boolean(renderType));
  const [modeTab, setModeTab] = useState<'EDIT' | 'PREVIEW'>('EDIT');
  const [liveOp, setLiveOp] = useState<{ open: boolean; stage: 1 | 2 | 3; message: string; progress?: number; logs: string[]; failed: boolean }>({
    open: false,
    stage: 1,
    message: 'Connecting to SMTP server...',
    logs: [],
    failed: false,
  });
  const { pushToast } = useToast();
  const { state: settings, getSetting } = useSettings();
  const emailTemplates = TEMPLATE_CATALOG.filter((t) => t.supportsEmail);

  const buildTokens = () => ({
    CompanyName: settings.companyName,
    DocumentNo: referenceNo,
    DocumentDate: formatBusinessDate(todayBusinessIso()),
    DueDate: formatBusinessDate(todayBusinessIso()),
    PartyName: entityType === 'PURCHASE' || entityType === 'PURCHASE_RETURN' || entityType === 'DEBIT_NOTE' ? 'Supplier' : 'Customer',
    CustomerName: 'Customer',
    SupplierName: 'Supplier',
    TotalAmount: '',
    PaidAmount: '',
    BalanceAmount: '',
    Recipient: recipient,
    Timestamp: formatBusinessDate(todayBusinessIso()),
  });

  const applyTemplateByKey = (tplKey: string, preferDefaultProps: boolean) => {
    const resolved = resolveEmailTemplate(tplKey, getSetting, buildTokens());
    const hasCustomSub = getSetting(emailSubjectKey(tplKey), '').trim().length > 0;
    const hasCustomBody = getSetting(emailBodyKey(tplKey), '').trim().length > 0;
    setFormatMode(resolved.formatMode);
    setSenderEmail(resolved.senderEmail);
    setSenderDisplayName(resolved.senderDisplayName);
    setCc((prev) => prev || resolved.defaultCc);
    setBcc((prev) => prev || resolved.defaultBcc);
    if (resolved.defaultCc || resolved.defaultBcc) setShowCcBcc(true);
    setSubject(preferDefaultProps && !hasCustomSub ? defaultSubject : resolved.subject);
    setBody(preferDefaultProps && !hasCustomBody ? defaultBody : resolved.body);
  };

  useEffect(() => {
    if (open) {
      const defKey = resolveTemplateKeyForEntity(entityType);
      setSelectedTpl(defKey);
      setRecipient(defaultRecipient);
      const resolved = resolveEmailTemplate(defKey, getSetting, buildTokens());
      setCc(resolved.defaultCc);
      setBcc(resolved.defaultBcc);
      setShowCcBcc(Boolean(resolved.defaultCc || resolved.defaultBcc));
      setFormatMode(resolved.formatMode);
      setSenderEmail(resolved.senderEmail);
      setSenderDisplayName(resolved.senderDisplayName);
      const hasCustomSub = getSetting(emailSubjectKey(defKey), '').trim().length > 0;
      const hasCustomBody = getSetting(emailBodyKey(defKey), '').trim().length > 0;
      setSubject(hasCustomSub ? resolved.subject : defaultSubject);
      setBody(hasCustomBody ? resolved.body : defaultBody);
      setAttachPdf(Boolean(renderType));
      setModeTab('EDIT');
      setLiveOp({ open: false, stage: 1, message: 'Connecting to SMTP server...', logs: [], failed: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, entityType, referenceNo, defaultRecipient, defaultSubject, defaultBody, renderType]);

  const appendLog = (stage: 1 | 2 | 3, message: string, progress?: number, failed = false) => {
    setLiveOp((prev) => ({
      open: true,
      stage,
      message,
      progress,
      logs: [...prev.logs.slice(-3), message],
      failed,
    }));
  };

  const handlePreviewPdf = async () => {
    if (!renderType) return;
    try {
      const res = await fetchAuthenticatedBlob(buildDocumentRenderUrl(renderType, referenceNo, 'PDF'), `${referenceNo}.pdf`);
      window.open(res.blobUrl, '_blank', 'noopener');
    } catch (err) {
      pushToast({ tone: 'danger', title: 'PDF Preview Failed', body: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handlePreviewHtml = () => {
    const html = buildExecutiveEmailHtml({
      companyName: settings.companyName,
      entityType,
      referenceNo,
      recipient,
      subject,
      body,
      formatMode,
    });
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    window.open(url, '_blank', 'noopener');
  };

  const sendMut = useMutation({
    mutationFn: async () => {
      const recipients = recipient.split(/[;,]/).map((s) => s.trim()).filter(Boolean);
      if (recipients.length === 0 || recipients.some((r) => !EMAIL_TOKEN_RE.test(r))) {
        throw new Error('Enter one or more valid email addresses separated by ; or ,');
      }
      if (!subject.trim()) throw new Error('Email subject is required.');
      setLiveOp({ open: true, stage: 1, message: 'Connecting to SMTP server...', progress: 18, logs: ['Connecting to SMTP server...'], failed: false });
      let attachmentName: string | undefined;
      let attachmentBase64: string | undefined;
      if (attachPdf && renderType) {
        appendLog(1, `Step 1/3: Generating official PDF attachment (${referenceNo}.pdf)...`, 32);
        const res = await fetchAuthenticatedBlob(buildDocumentRenderUrl(renderType, referenceNo, 'PDF'), `${referenceNo}.pdf`);
        const bytes = new Uint8Array(await res.blob.arrayBuffer());
        let binary = '';
        for (let i = 0; i < bytes.length; i += 1) {
          binary += String.fromCharCode(bytes[i] ?? 0);
        }
        attachmentName = res.filename;
        attachmentBase64 = btoa(binary);
        URL.revokeObjectURL(res.blobUrl);
      }
      const loggedRecip = recipients.join(', ');
      appendLog(1, `Step 1/3: Transmitting email to ${loggedRecip}...`, 55);
      const templateKey =
        entityType === 'SALE'
          ? 'sale'
          : entityType === 'PURCHASE'
            ? 'purchase'
            : entityType === 'QUOTATION'
              ? 'quote'
              : entityType === 'SALES_RETURN'
                ? 'sales_return'
                : entityType === 'PURCHASE_RETURN'
                  ? 'purchase_return'
                  : undefined;
      const resp = await apiRequest<{ success?: boolean; message?: string }>('/api/authority/email', {
        method: 'POST',
        body: {
          recipient: loggedRecip,
          recipientCc: cc.trim() || undefined,
          recipientBcc: bcc.trim() || undefined,
          subject: subject.trim(),
          body,
          attachmentName,
          attachmentBase64,
          senderEmail,
          senderDisplayName,
          entityType,
          entityId,
          referenceNo,
          templateKey: selectedTpl || templateKey,
        },
      });
      if (resp.data && resp.data.success === false) {
        throw new Error(resp.data.message ?? 'Email delivery rejected by server.');
      }
      appendLog(2, 'Step 2/3: Recording communication status in audit register...', 82);
      if (entityType === 'SALE' && entityId > 0) {
        await apiRequest(`/api/operations/sales/email-sent/${entityId}`, { method: 'POST' }).catch(() => undefined);
      } else if (entityType === 'PURCHASE' && entityId > 0) {
        await apiRequest(`/api/operations/purchases/email-sent/${entityId}`, { method: 'POST' }).catch(() => undefined);
      }
      appendLog(3, `Step 3/3: Email delivery complete — ${referenceNo} sent to ${loggedRecip}`, 100);
      return resp;
    },
    onSuccess: (res) => {
      pushToast({ tone: 'success', title: 'Email Sent', body: res.data?.message ?? `Dispatched to ${recipient}` });
      onSent?.();
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Error';
      appendLog(3, `Delivery failed: ${msg}`, 0, true);
      pushToast({ tone: 'danger', title: 'Email Failed', body: msg });
    },
  });

  return (
    <>
      <ModalFrame open={open && !liveOp.open} size="lg" title={`Send Email — ${referenceNo}`} subtitle={`Official ${entityType} transmission • ${settings.companyName}${senderEmail ? ` • From: ${senderDisplayName || senderEmail}` : ''}`} icon="email" onClose={onClose}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); sendMut.mutate(); }}>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2 items-end">
            <div className="md:col-span-2">
              <FormField label="Email Template (from Settings)" icon="email" htmlFor="em-tpl">
                <ErpSelect id="em-tpl" value={selectedTpl} onChange={(e) => { setSelectedTpl(e.target.value); applyTemplateByKey(e.target.value, false); }}>
                  {emailTemplates.map((t) => (
                    <option key={t.key} value={t.key}>{t.displayName}</option>
                  ))}
                </ErpSelect>
              </FormField>
            </div>
            <div className="flex flex-wrap items-center gap-2 pb-1">
              <StatusBadge status={formatMode === 'HTML' ? 'HTML CARD' : 'PLAIN TEXT'} tone={formatMode === 'HTML' ? 'indigo' : 'neutral'} />
              <ErpButton size="sm" roleVariant="secondary" icon="edit" onClick={() => setFormatMode((m) => (m === 'HTML' ? 'STANDARD' : 'HTML'))}>
                Switch Mode
              </ErpButton>
            </div>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex-1 min-w-64">
              <FormField label="Recipient Email(s)" icon="email" required htmlFor="em-to">
                <ErpInput id="em-to" value={recipient} placeholder="name@company.com; copy@company.com" onChange={(e) => setRecipient(e.target.value)} />
              </FormField>
            </div>
            <ErpButton size="sm" roleVariant="secondary" icon="edit" onClick={() => setShowCcBcc((v) => !v)}>
              {showCcBcc ? 'Hide CC/BCC' : 'CC / BCC'}
            </ErpButton>
          </div>
          {showCcBcc ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField label="CC (optional)" icon="email" htmlFor="em-cc">
                <ErpInput id="em-cc" value={cc} onChange={(e) => setCc(e.target.value)} />
              </FormField>
              <FormField label="BCC (optional)" icon="email" htmlFor="em-bcc">
                <ErpInput id="em-bcc" value={bcc} onChange={(e) => setBcc(e.target.value)} />
              </FormField>
            </div>
          ) : null}
          <FormField label="Subject" icon="edit" required htmlFor="em-sub">
            <ErpInput id="em-sub" value={subject} onChange={(e) => setSubject(e.target.value)} />
          </FormField>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              <ErpButton size="sm" roleVariant={modeTab === 'EDIT' ? 'primary' : 'ghost'} icon="edit" onClick={() => setModeTab('EDIT')}>Edit Text</ErpButton>
              <ErpButton size="sm" roleVariant={modeTab === 'PREVIEW' ? 'primary' : 'ghost'} icon="view" onClick={() => setModeTab('PREVIEW')}>Executive Preview</ErpButton>
            </div>
            <ErpButton size="sm" roleVariant="secondary" icon="view" onClick={handlePreviewHtml}>Preview HTML in Browser</ErpButton>
          </div>
          {modeTab === 'EDIT' ? (
            <FormField label="Message Body" icon="edit" required htmlFor="em-body">
              <ErpTextarea id="em-body" rows={10} value={body} onChange={(e) => setBody(e.target.value)} />
            </FormField>
          ) : (
            <div className="erp-card p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-base font-extrabold">{settings.companyName}</div>
                  <div className="text-xs erp-fg-neutral">To: {recipient || '—'} {cc ? `• CC: ${cc}` : ''}</div>
                </div>
                <StatusBadge status={`${entityType} • ${referenceNo}`} tone="indigo" />
              </div>
              <div className="text-sm font-bold">{subject || '—'}</div>
              <div className="text-xs whitespace-pre-wrap leading-relaxed">{body || '—'}</div>
            </div>
          )}
          {renderType ? (
            <div className="flex flex-wrap items-center gap-2">
              <ErpButton
                size="sm"
                roleVariant={attachPdf ? 'primary' : 'ghost'}
                icon="attachment"
                onClick={() => setAttachPdf((v) => !v)}
              >
                {attachPdf ? `Attached: ${referenceNo}.pdf` : 'Attach Official PDF'}
              </ErpButton>
              {attachPdf ? (
                <ErpButton size="sm" roleVariant="view" icon="pdf" onClick={() => void handlePreviewPdf()}>
                  Preview PDF
                </ErpButton>
              ) : null}
            </div>
          ) : null}
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={onClose}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="primary" icon="send" disabled={sendMut.isPending || !recipient.trim()}>
              {sendMut.isPending ? 'Sending...' : 'Send Email'}
            </ErpButton>
          </div>
        </form>
      </ModalFrame>
      <LiveOperationModal
        open={liveOp.open}
        title={`Sending ${entityType} Email`}
        stage={liveOp.stage}
        stageLabels={['1. SMTP & PDF', '2. Audit Register', '3. Complete']}
        statusMessage={liveOp.message}
        progressPercent={liveOp.progress}
        logs={liveOp.logs}
        failed={liveOp.failed}
        onClose={() => {
          const failed = liveOp.failed;
          setLiveOp((p) => ({ ...p, open: false }));
          if (!failed && liveOp.stage === 3) onClose();
        }}
      />
    </>
  );
}

interface WaChannelDto {
  id: number;
  displayName?: string;
  channelCode?: string;
  phoneNumber?: string;
  isDefault?: boolean;
  isActive?: boolean;
}

export function WhatsappDispatchModal({
  open,
  onClose,
  documentType,
  documentNumber,
  documentId,
  defaultPhone = '',
  defaultMessage,
  rowVersion = 0,
  onSent,
}: {
  open: boolean;
  onClose: () => void;
  documentType: 'SALE' | 'PURCHASE' | 'QUOTATION' | 'SALES_RETURN' | 'PURCHASE_RETURN' | 'CREDIT_NOTE' | 'DEBIT_NOTE' | 'PAYMENT' | 'ENQUIRY';
  documentNumber: string;
  documentId: number;
  defaultPhone?: string;
  defaultMessage: string;
  rowVersion?: number;
  onSent?: () => void;
}) {
  const [phone, setPhone] = useState(defaultPhone);
  const [selectedTpl, setSelectedTpl] = useState(() => resolveTemplateKeyForEntity(documentType));
  const [message, setMessage] = useState(defaultMessage);
  const [channelId, setChannelId] = useState('');
  const [waLive, setWaLive] = useState<{ open: boolean; stage: 1 | 2 | 3; message: string; progress?: number; logs: string[]; failed: boolean }>({
    open: false,
    stage: 1,
    message: 'Connecting to WhatsApp Business Engine...',
    logs: [],
    failed: false,
  });
  const { pushToast } = useToast();
  const { isAdmin } = useAuth();
  const { state: settings, getSetting } = useSettings();
  const waTemplates = TEMPLATE_CATALOG.filter((t) => t.supportsWhatsapp);

  const buildWaTokens = () => ({
    CompanyName: settings.companyName,
    DocumentNo: documentNumber,
    DocumentDate: formatBusinessDate(todayBusinessIso()),
    DueDate: formatBusinessDate(todayBusinessIso()),
    PartyName: documentType === 'PURCHASE' || documentType === 'PURCHASE_RETURN' || documentType === 'DEBIT_NOTE' ? 'Supplier' : 'Customer',
    CustomerName: 'Customer',
    SupplierName: 'Supplier',
    TotalAmount: '',
    BalanceAmount: '',
  });

  useEffect(() => {
    if (open) {
      const defKey = resolveTemplateKeyForEntity(documentType);
      setSelectedTpl(defKey);
      setPhone(defaultPhone);
      const hasCustomWa = getSetting(whatsappBodyKey(defKey), '').trim().length > 0;
      setMessage(hasCustomWa ? resolveWhatsappTemplate(defKey, getSetting, buildWaTokens()).message : defaultMessage);
      setWaLive({ open: false, stage: 1, message: 'Connecting to WhatsApp Business Engine...', logs: [], failed: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, documentType, documentNumber, defaultPhone, defaultMessage]);

  const channelsQ = useQuery({
    queryKey: ['authority', 'whatsapp', 'channels'],
    enabled: open && isAdmin,
    retry: false,
    queryFn: async ({ signal }) => (await apiRequest<WaChannelDto[]>('/api/authority/whatsapp/channels', { signal })).data ?? [],
  });

  useEffect(() => {
    if (!channelId && channelsQ.data?.length) {
      const def = channelsQ.data.find((c) => c.isDefault) ?? channelsQ.data[0];
      if (def) setChannelId(String(def.id));
    }
  }, [channelsQ.data, channelId]);

  const sendMut = useMutation({
    mutationFn: async () => {
      const phones = phone.split(/[;,]/).map((s) => s.trim()).filter(Boolean);
      if (phones.length === 0) throw new Error('Enter at least one recipient phone number.');
      setWaLive({
        open: true,
        stage: 1,
        message: `Step 1/3: Validating ${phones.length} recipient(s)...`,
        progress: 25,
        logs: ['Connecting to WhatsApp Business Engine...', `Step 1/3: Validating ${phones.length} recipient(s)...`],
        failed: false,
      });
      setWaLive((p) => ({
        ...p,
        stage: 2,
        message: `Step 2/3: Transmitting ${documentType} ${documentNumber} to WhatsApp...`,
        progress: 65,
        logs: [...p.logs.slice(-3), `Step 2/3: Transmitting ${documentType} ${documentNumber} to WhatsApp...`],
      }));
      const resp = documentType === 'ENQUIRY'
        ? await apiRequest<{ success?: boolean; message?: string }>('/api/authority/whatsapp/send-text', {
            method: 'POST',
            body: { recipientPhone: phones.join(', '), message, channelId: channelId ? Number(channelId) : undefined, templateKey: selectedTpl || 'enquiry_client_ack', includeSignature: false },
          })
        : await apiRequest<{ success?: boolean; message?: string }>('/api/authority/whatsapp/send-document', {
            method: 'POST',
            body: {
              documentType,
              documentNumber,
              documentId,
              channelId: channelId ? Number(channelId) : undefined,
              recipientPhone: phones.join(', '),
              customMessage: message,
              rowVersion,
              templateKey: selectedTpl || resolveTemplateKeyForEntity(documentType),
              includeSignature: false,
            },
          });
      if (resp.data && resp.data.success === false) {
        throw new Error(resp.data.message ?? 'WhatsApp delivery rejected by server.');
      }
      setWaLive((p) => ({
        ...p,
        stage: 3,
        message: `Step 3/3: Dispatched via WhatsApp to ${phones.length} recipient(s)`,
        progress: 100,
        logs: [...p.logs.slice(-3), `Step 3/3: Dispatched via WhatsApp to ${phones.length} recipient(s)`],
      }));
      return resp;
    },
    onSuccess: (res) => {
      pushToast({ tone: 'success', title: 'WhatsApp Sent', body: res.data?.message ?? documentNumber });
      onSent?.();
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Error';
      setWaLive((p) => ({
        open: true,
        stage: 3,
        message: `WhatsApp failed: ${msg}`,
        progress: 0,
        failed: true,
        logs: [...p.logs.slice(-3), `WhatsApp failed: ${msg}`],
      }));
      pushToast({ tone: 'danger', title: 'WhatsApp Failed', body: msg });
    },
  });

  return (
    <>
      <ModalFrame open={open && !waLive.open} size="lg" title={`Send WhatsApp — ${documentNumber}`} subtitle="Direct delivery via WhatsApp Business Engine" icon="whatsapp" onClose={onClose}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); sendMut.mutate(); }}>
          <FormField label="WhatsApp Template (from Settings)" icon="whatsapp" htmlFor="wa-tpl">
            <ErpSelect id="wa-tpl" value={selectedTpl} onChange={(e) => { const k = e.target.value; setSelectedTpl(k); setMessage(resolveWhatsappTemplate(k, getSetting, buildWaTokens()).message); }}>
              {waTemplates.map((t) => (
                <option key={t.key} value={t.key}>{t.displayName}</option>
              ))}
            </ErpSelect>
          </FormField>
          <FormField label="Recipient Phone" icon="phone" required htmlFor="wa-ph">
            <ErpInput id="wa-ph" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+9198XXXXXXXX" />
          </FormField>
          <FormField label="WhatsApp Channel" icon="whatsapp" htmlFor="wa-ch">
            <ErpSelect id="wa-ch" value={channelId} onChange={(e) => setChannelId(e.target.value)}>
              <option value="">Default Channel</option>
              {(channelsQ.data ?? []).map((ch) => (
                <option key={ch.id} value={String(ch.id)}>
                  {ch.displayName ?? ch.channelCode} ({ch.phoneNumber ?? '—'})
                </option>
              ))}
            </ErpSelect>
          </FormField>
          <FormField label="Message" icon="chat" required htmlFor="wa-msg">
            <ErpTextarea id="wa-msg" rows={9} value={message} onChange={(e) => setMessage(e.target.value)} />
          </FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={onClose}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" icon="whatsapp" disabled={sendMut.isPending || !phone.trim()}>
              {sendMut.isPending ? 'Sending...' : 'Send WhatsApp'}
            </ErpButton>
          </div>
        </form>
      </ModalFrame>
      <LiveOperationModal
        open={waLive.open}
        title={`Sending WhatsApp — ${documentNumber}`}
        stage={waLive.stage}
        stageLabels={['1. Validate', '2. Transmit WAHA', '3. Complete']}
        statusMessage={waLive.message}
        progressPercent={waLive.progress}
        logs={waLive.logs}
        failed={waLive.failed}
        onClose={() => {
          const failed = waLive.failed;
          setWaLive((p) => ({ ...p, open: false }));
          if (!failed && waLive.stage === 3) onClose();
        }}
      />
    </>
  );
}

export function OfficialDocPreviewModal({
  open,
  onClose,
  type,
  docNumber,
}: {
  open: boolean;
  onClose: () => void;
  type: 'SALE' | 'PURCHASE' | 'QUOTATION' | 'SALES_RETURN' | 'PURCHASE_RETURN' | 'CREDIT_NOTE' | 'DEBIT_NOTE' | 'PAYMENT_RECEIPT';
  docNumber: string;
}) {
  const { pushToast } = useToast();
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !docNumber) return;
    let active = true;
    let created: string | null = null;
    setLoading(true);
    setError(null);
    setBlobUrl(null);
    fetchAuthenticatedBlob(buildDocumentRenderUrl(type, docNumber, 'PDF'), `${docNumber}.pdf`)
      .then((res) => {
        created = res.blobUrl;
        if (active) setBlobUrl(res.blobUrl);
        else URL.revokeObjectURL(res.blobUrl);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to render PDF');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [open, type, docNumber]);

  const handleDownload = async (format: 'PDF' | 'XLSX') => {
    try {
      await downloadOfficialDocument(type, docNumber, format);
      pushToast({ tone: 'success', title: `${format} Downloaded`, body: docNumber });
    } catch (err) {
      pushToast({ tone: 'danger', title: `${format} Download Failed`, body: err instanceof Error ? err.message : 'Error' });
    }
  };

  return (
    <ModalFrame
      open={open}
      size="xl"
      title={`Document Preview — ${docNumber}`}
      icon="pdf"
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <ErpButton roleVariant="export" size="sm" icon="pdf" onClick={() => void handleDownload('PDF')}>Download PDF</ErpButton>
          <ErpButton roleVariant="export" size="sm" icon="excel" onClick={() => void handleDownload('XLSX')}>Download Excel</ErpButton>
          <ErpButton roleVariant="ghost" size="sm" onClick={onClose}>Close</ErpButton>
        </div>
      }
    >
      {loading ? <p className="text-xs erp-fg-neutral m-0">Rendering authenticated official PDF...</p> : null}
      {error ? <div className="erp-card p-3 erp-tone-danger text-xs font-semibold">{error}</div> : null}
      {blobUrl ? <iframe title={docNumber} src={blobUrl} className="w-full h-[76vh] border rounded" /> : null}
    </ModalFrame>
  );
}

export function DispatchBarcodeModal({
  open,
  onClose,
  docNumber,
  partyName,
}: {
  open: boolean;
  onClose: () => void;
  docNumber: string;
  partyName?: string;
}) {
  const { pushToast } = useToast();
  const { state: settings } = useSettings();
  const [copies, setCopies] = useState('1');

  const previewQ = useQuery({
    queryKey: ['barcode', 'preview', docNumber],
    enabled: open && Boolean(docNumber),
    queryFn: async ({ signal }) =>
      (await apiRequest<BarcodePreviewDto>(`/api/barcode/preview?text=${encodeURIComponent(docNumber)}`, { signal })).data,
  });

  const logPrintMut = useMutation({
    mutationFn: async () => {
      const res = await apiRequest<boolean>(`/api/barcode/log-print?count=${Math.max(1, Number(copies) || 1)}`, { method: 'POST' });
      if (res.data === false) throw new Error('Barcode print logging failed on server.');
      return res;
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Print Logged', body: `${copies} dispatch label(s) for ${docNumber}` });
      window.print();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Print Log Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const imgB64 = previewQ.data?.base64Png ?? null;

  return (
    <ModalFrame open={open} title={`Dispatch Barcode — ${docNumber}`} subtitle={partyName} icon="barcode" onClose={onClose}>
      <div className="space-y-3">
        {previewQ.isLoading ? <p className="text-xs erp-fg-neutral m-0">Generating barcode...</p> : null}
        {previewQ.isError ? <div className="erp-card p-3 erp-tone-danger text-xs">Failed to generate barcode preview.</div> : null}
        <div className="erp-card p-4 text-center space-y-2">
          <div className="font-extrabold text-sm">{partyName || settings.companyName}</div>
          <div className="erp-mono font-bold erp-fg-primary text-base">{docNumber}</div>
          {imgB64 ? (
            <img alt={docNumber} src={`data:image/png;base64,${imgB64}`} className="mx-auto max-h-32" />
          ) : (
            <div className="text-xs erp-fg-neutral">Payload: {previewQ.data?.text ?? docNumber}</div>
          )}
        </div>
        <div className="flex items-end justify-between gap-3">
          <FormField label="Label Copies" icon="print" htmlFor="bc-copies">
            <ErpInput id="bc-copies" type="number" min="1" value={copies} onChange={(e) => setCopies(e.target.value)} />
          </FormField>
          <div className="flex gap-2">
            <ErpButton roleVariant="ghost" onClick={onClose}>Close</ErpButton>
            <ErpButton roleVariant="export" icon="print" disabled={logPrintMut.isPending} onClick={() => logPrintMut.mutate()}>Print Label</ErpButton>
          </div>
        </div>
      </div>
    </ModalFrame>
  );
}

export function LiveStatusLinkModal({
  open,
  onClose,
  invoiceNo,
  totalAmount,
}: {
  open: boolean;
  onClose: () => void;
  invoiceNo: string;
  totalAmount: number;
}) {
  const { pushToast } = useToast();
  const tokenQ = useQuery({
    queryKey: ['payment-status-token', invoiceNo, totalAmount],
    enabled: open && Boolean(invoiceNo),
    queryFn: async ({ signal }) =>
      (
        await apiRequest<{ value?: string }>(
          `/api/support/payment-status-token?invoiceNo=${encodeURIComponent(invoiceNo)}&totalAmount=${encodeURIComponent(String(totalAmount))}`,
          { signal }
        )
      ).data,
  });

  const liveUrl = tokenQ.data?.value
    ? `${window.location.origin}/payment-status?inv=${encodeURIComponent(invoiceNo)}&token=${encodeURIComponent(tokenQ.data.value)}`
    : '';

  return (
    <ModalFrame open={open} title={`Live Bill Status — ${invoiceNo}`} icon="link" onClose={onClose}>
      <div className="space-y-3 text-xs">
        {tokenQ.isLoading ? <p className="erp-fg-neutral m-0">Generating signed live status link...</p> : null}
        {tokenQ.isError ? <div className="erp-card p-3 erp-tone-danger font-semibold">Failed to generate signed token.</div> : null}
        {liveUrl ? (
          <>
            <div className="erp-card p-3 erp-mono break-all">{liveUrl}</div>
            <div className="flex justify-end gap-2">
              <ErpButton roleVariant="ghost" onClick={onClose}>Close</ErpButton>
              <ErpButton roleVariant="secondary" icon="view" onClick={() => window.open(liveUrl, '_blank', 'noopener')}>Open Live Status</ErpButton>
              <ErpButton
                roleVariant="primary"
                icon="duplicate"
                onClick={() => {
                  void navigator.clipboard?.writeText(liveUrl);
                  pushToast({ tone: 'success', title: 'Link Copied', body: invoiceNo });
                }}
              >
                Copy Status Link
              </ErpButton>
            </div>
          </>
        ) : null}
      </div>
    </ModalFrame>
  );
}

export function PaymentRecordModal({
  open,
  onClose,
  documentType = 'SALE',
  documentId,
  documentNo,
  partyName,
  partyEmail = '',
  partyPhone = '',
  invoiceDate,
  dueDate,
  totalAmount = 0,
  paidAmount = 0,
  dueAmount,
  emailSent = false,
  whatsappSent = false,
  onRecorded,
}: {
  open: boolean;
  onClose: () => void;
  documentType?: 'SALE' | 'PURCHASE';
  documentId: number;
  documentNo: string;
  partyName: string;
  partyEmail?: string;
  partyPhone?: string;
  invoiceDate?: string;
  dueDate?: string;
  totalAmount?: number;
  paidAmount?: number;
  dueAmount: number;
  emailSent?: boolean;
  whatsappSent?: boolean;
  onRecorded?: (paymentId?: number) => void;
}) {
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { session, hasPermission, isAdmin } = useAuth();
  const canRecordPayment = isAdmin || hasPermission(documentType === 'SALE' ? 'SALES.EDIT' : 'PURCHASE.EDIT');
  const modesQ = useLookupValues('PAYMENT_MODE');
  const bankLookupsQ = useQuery({
    queryKey: ['master', 'lookups', 'BANK_ACCOUNT'],
    enabled: open,
    queryFn: async ({ signal }) =>
      (await apiRequest<MasterLookupItem[]>('/api/master/lookups/by-category-code?code=BANK_ACCOUNT', { signal })).data ?? [],
  });
  const historyQ = useQuery({
    queryKey: ['support', 'payments', documentType, documentId],
    enabled: open && documentId > 0,
    queryFn: async ({ signal }) =>
      (await apiRequest<PaymentRowDto[]>(`/api/support/payments?type=${encodeURIComponent(documentType)}&id=${documentId}`, { signal })).data ?? [],
  });

  const [payDate, setPayDate] = useState(() => todayBusinessIso());
  const [amount, setAmount] = useState('');
  const [paymentType, setPaymentType] = useState<'FULL' | 'PARTIAL'>('FULL');
  const [mode, setMode] = useState('');
  const [bankAccount, setBankAccount] = useState('');
  const [receivedFrom, setReceivedFrom] = useState(partyName);
  const [ref, setRef] = useState('');
  const [notes, setNotes] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);

  const isCashMode = mode.trim().toLowerCase().includes('cash');

  useEffect(() => {
    if (open) {
      setPayDate(todayBusinessIso());
      setAmount(dueAmount > 0 ? dueAmount.toFixed(2) : '');
      setPaymentType('FULL');
      setReceivedFrom(partyName);
      setRef('');
      setNotes('');
      setProofFile(null);
    }
  }, [open, dueAmount, documentId, partyName]);

  useEffect(() => {
    if (!mode && modesQ.data?.length) {
      setMode(modesQ.data[0] ?? '');
    }
  }, [mode, modesQ.data]);

  useEffect(() => {
    if (isCashMode && bankAccount) {
      setBankAccount('');
    }
  }, [isCashMode, bankAccount]);

  const payMut = useMutation({
    mutationFn: async () => {
      if (!canRecordPayment) throw new Error('You do not have permission to record payments.');
      if (!payDate.trim()) throw new Error('Select a payment date.');
      const numeric = Number(amount);
      if (!Number.isFinite(numeric) || numeric <= 0) {
        throw new Error('Payment amount must be greater than zero.');
      }
      if (dueAmount > 0 && numeric > dueAmount + 0.005) {
        throw new Error(`Amount cannot exceed balance due (${formatInr(dueAmount)}).`);
      }
      if (!mode.trim()) {
        throw new Error('Select a payment mode from Master Lookups.');
      }
      if (!receivedFrom.trim()) {
        throw new Error('Enter Received From / Paid To party name.');
      }
      if (!isCashMode && !bankAccount.trim()) {
        throw new Error('Select a bank account for non-cash payments.');
      }
      if (proofFile) {
        if (!ALLOWED_PROOF_EXT.test(proofFile.name)) {
          throw new Error('Only PDF, PNG, JPG, or JPEG proof files are allowed.');
        }
        if (proofFile.size > MAX_PROOF_BYTES) {
          throw new Error('Proof file exceeds the 5 MB limit.');
        }
      }
      const res = await apiRequest<{ id?: number }>('/api/support/payments/with-id', {
        method: 'POST',
        body: {
          documentType,
          documentId,
          date: payDate,
          amount: numeric,
          mode: mode.trim(),
          bankAccount: isCashMode ? undefined : bankAccount.trim(),
          reference: ref.trim(),
          notes: notes.trim(),
          receivedFrom: receivedFrom.trim(),
          paymentType,
          createdBy: session?.username ?? 'User',
        },
      });
      const createdId = res.data?.id ?? 0;
      const makerCheckerStaged = Boolean(res.staged) || createdId < 0;
      let proofWarning: string | undefined;
      if (proofFile && createdId > 0 && !makerCheckerStaged) {
        try {
          await uploadBinary(`/api/support/payments/${createdId}/attachment-file`, proofFile, proofFile.name);
        } catch (uploadErr) {
          proofWarning = `Payment saved, but proof upload failed: ${uploadErr instanceof Error ? uploadErr.message : 'Error'}`;
        }
      }
      return { res, createdId, makerCheckerStaged, proofWarning };
    },
    onSuccess: ({ res, createdId, makerCheckerStaged, proofWarning }) => {
      pushToast({
        tone: makerCheckerStaged || proofWarning ? 'warning' : 'success',
        title: makerCheckerStaged ? 'Payment Sent for Approval' : proofWarning ? 'Payment Recorded (Proof Warning)' : 'Payment Recorded',
        body: proofWarning
          ? proofWarning
          : makerCheckerStaged
            ? res.staged?.userMessage ?? `Maker/Checker approval request #${Math.abs(createdId)} created. Upload proof after approval.`
            : `${formatInr(amount)} for ${documentNo}`,
      });
      void qc.invalidateQueries({ queryKey: ['operations', 'sales'] });
      void qc.invalidateQueries({ queryKey: ['operations', 'purchases'] });
      void qc.invalidateQueries({ queryKey: ['support', 'payments', documentType, documentId] });
      void qc.invalidateQueries({ queryKey: ['c360'] });
      void qc.invalidateQueries({ queryKey: ['supplier-360'] });
      onRecorded?.(createdId > 0 ? createdId : undefined);
      onClose();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Payment Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const modeOptions = modesQ.data ?? [];
  const bankOptions = (bankLookupsQ.data ?? [])
    .filter((b) => b.active !== false && b.lookupValue?.trim())
    .map((b) => (b.description?.trim() ? `${b.lookupValue.trim()} - ${b.description.trim()}` : b.lookupValue.trim()));
  const balanceAfter = Math.max(0, dueAmount - (Number(amount) || 0));

  const effTotal = totalAmount > 0 ? totalAmount : dueAmount + paidAmount;
  const effPaid = paidAmount > 0 ? paidAmount : Math.max(0, effTotal - dueAmount);
  const paidPct = effTotal > 0 ? Math.min(100, Math.round((effPaid / effTotal) * 100)) : 0;

  return (
    <ModalFrame open={open} size="workspace" title={`View / Record Payments — ${documentNo}`} subtitle={`${partyName}${partyPhone ? ` • ${partyPhone}` : ''}${partyEmail ? ` • ${partyEmail}` : ''}`} icon="payment" onClose={onClose}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
          <div className="erp-card p-2.5"><div className="erp-fg-info font-bold">1. Created</div><div>{formatBusinessDate(invoiceDate)}</div></div>
          <div className="erp-card p-2.5"><div className="erp-fg-purple font-bold">2. Email</div><StatusBadge status={emailSent ? 'SENT' : 'PENDING'} tone={emailSent ? 'success' : 'neutral'} /></div>
          <div className="erp-card p-2.5"><div className="erp-fg-success font-bold">3. WhatsApp</div><StatusBadge status={whatsappSent ? 'SENT' : 'PENDING'} tone={whatsappSent ? 'success' : 'neutral'} /></div>
          <div className="erp-card p-2.5"><div className="erp-fg-warning font-bold">4. Paid</div><strong className="erp-mono">{formatInr(effPaid)} ({paidPct}%)</strong></div>
          <div className="erp-card p-2.5"><div className="erp-fg-danger font-bold">5. Balance Due</div><strong className="erp-mono">{formatInr(dueAmount)}</strong></div>
        </div>

        <ErpProgressBar percent={paidPct} />

        {dueAmount > 0.009 ? (
      <form className="erp-card p-4 space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); payMut.mutate(); }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <strong className="text-sm">Record New Payment</strong>
            <ErpButton
              size="sm"
              roleVariant={paymentType === 'FULL' ? 'primary' : 'ghost'}
              onClick={() => {
                setPaymentType('FULL');
                if (dueAmount > 0) setAmount(dueAmount.toFixed(2));
              }}
            >
              Full Payment
            </ErpButton>
            <ErpButton size="sm" roleVariant={paymentType === 'PARTIAL' ? 'primary' : 'ghost'} onClick={() => setPaymentType('PARTIAL')}>
              Partial Payment
            </ErpButton>
          </div>
          <span className="text-xs erp-mono erp-fg-warning font-bold">Balance After: {formatInr(balanceAfter)} • Due Date: {formatBusinessDate(dueDate)}</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FormField label="Date" icon="calendar" required htmlFor="pr-date">
            <ErpDatePicker id="pr-date" value={payDate} onChange={setPayDate} />
          </FormField>
          <FormField label="Amount (₹)" icon="amount" required htmlFor="pr-amt">
            <ErpInput
              id="pr-amt"
              type="number"
              step="0.01"
              min="0.01"
              max={dueAmount > 0 ? dueAmount.toFixed(2) : undefined}
              value={amount}
              onChange={(e) => {
                const v = e.target.value;
                setAmount(v);
                setPaymentType(Number(v) >= dueAmount - 0.009 && dueAmount > 0 ? 'FULL' : 'PARTIAL');
              }}
            />
          </FormField>
          <FormField label="Payment Mode" icon="payment" required htmlFor="pr-mode">
            <ErpSelect id="pr-mode" value={mode} onChange={(e) => setMode(e.target.value)}>
              <option value="">{modesQ.isLoading ? 'Loading modes...' : 'Select Mode...'}</option>
              {modeOptions.map((m) => <option key={m} value={m}>{m}</option>)}
            </ErpSelect>
          </FormField>
          <FormField label="Bank Account" icon="bank" required={!isCashMode} htmlFor="pr-bank">
            <ErpSelect id="pr-bank" value={bankAccount} disabled={isCashMode} onChange={(e) => setBankAccount(e.target.value)}>
              <option value="">{isCashMode ? 'N/A (Cash Mode)' : bankLookupsQ.isLoading ? 'Loading accounts...' : 'Select Bank Account...'}</option>
              {bankOptions.map((label) => <option key={label} value={label}>{label}</option>)}
            </ErpSelect>
          </FormField>
        </div>
        <FormField label={documentType === 'SALE' ? 'Received From' : 'Paid To'} icon="customer" required htmlFor="pr-from">
          <ErpInput id="pr-from" value={receivedFrom} onChange={(e) => setReceivedFrom(e.target.value)} />
        </FormField>
        <FormField label="Reference / UTR" icon="tag" htmlFor="pr-ref">
          <ErpInput id="pr-ref" value={ref} onChange={(e) => setRef(e.target.value)} />
        </FormField>
        <FormField label="Notes" icon="edit" htmlFor="pr-notes">
          <ErpTextarea id="pr-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </FormField>
        <FormField label="Payment Proof (JPG, PNG or PDF • Maximum 5 MB)" icon="attachment" htmlFor="pr-proof">
          <ErpInput
            id="pr-proof"
            type="file"
            accept=".pdf,.png,.jpg,.jpeg"
            onChange={(e) => setProofFile(e.target.files?.[0] ?? null)}
          />
        </FormField>
        <div className="flex justify-end gap-2">
          <ErpButton roleVariant="ghost" onClick={onClose}>Cancel</ErpButton>
          <ErpButton type="submit" roleVariant="save" icon="save" disabled={payMut.isPending || !canRecordPayment}>
            {payMut.isPending ? 'Recording...' : 'Record Payment'}
          </ErpButton>
        </div>
      </form>
        ) : (
          <div className="erp-card p-3 erp-tone-success text-xs font-bold">This invoice is fully paid ({formatInr(effTotal)}).</div>
        )}

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <strong className="text-sm">Payment History ({historyQ.data?.length ?? 0})</strong>
          </div>
          <PaymentHistoryList
            payments={historyQ.data ?? []}
            documentType={documentType}
            documentNo={documentNo}
            partyName={partyName}
            partyEmail={partyEmail}
            partyPhone={partyPhone}
            onRefresh={() => void historyQ.refetch()}
          />
        </div>
      </div>
    </ModalFrame>
  );
}

export function PaymentHistoryList({
  payments,
  documentType = 'SALE',
  documentNo = '',
  partyName = '',
  partyEmail = '',
  partyPhone = '',
  onRefresh,
}: {
  payments: PaymentRowDto[];
  documentType?: 'SALE' | 'PURCHASE';
  documentNo?: string;
  partyName?: string;
  partyEmail?: string;
  partyPhone?: string;
  onRefresh?: () => void;
}) {
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { state: settings } = useSettings();
  const modesQ = useLookupValues('PAYMENT_MODE');
  const [filterMode, setFilterMode] = useState('');
  const [editing, setEditing] = useState<PaymentRowDto | null>(null);
  const [postingDoc, setPostingDoc] = useState<{ type: string; no: string } | null>(null);
  const [emailPay, setEmailPay] = useState<PaymentRowDto | null>(null);
  const [waPay, setWaPay] = useState<PaymentRowDto | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editMode, setEditMode] = useState('');
  const [editRef, setEditRef] = useState('');
  const [editBank, setEditBank] = useState('');
  const [editNotes, setEditNotes] = useState('');

  const updateMut = useMutation({
    mutationFn: async () => {
      if (!editing) return;
      return apiRequest(`/api/support/payments/${editing.id}`, {
        method: 'PUT',
        body: {
          date: editDate,
          amount: Number(editAmount),
          mode: editMode,
          reference: editRef.trim(),
          notes: editNotes.trim(),
          receivedFrom: editing.receivedFrom ?? '',
          expectedRowVersion: editing.rowVersion ?? 0,
          bankAccount: editBank.trim() || undefined,
        },
      });
    },
    onSuccess: (res) => {
      pushToast({ tone: res?.staged ? 'warning' : 'success', title: res?.staged ? 'Sent for Maker/Checker Approval' : 'Payment Updated', body: res?.staged?.userMessage });
      setEditing(null);
      void qc.invalidateQueries({ queryKey: ['support', 'payments'] });
      void qc.invalidateQueries({ queryKey: ['operations', 'sales'] });
      void qc.invalidateQueries({ queryKey: ['operations', 'purchases'] });
      onRefresh?.();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Update Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const removeProofMut = useMutation({
    mutationFn: async (paymentId: number) => apiRequest(`/api/support/payments/${paymentId}/attachment-file`, { method: 'DELETE' }),
    onSuccess: (res) => {
      pushToast({ tone: res.staged ? 'warning' : 'success', title: res.staged ? 'Sent for Maker/Checker Approval' : 'Proof Removed', body: res.staged?.userMessage });
      void qc.invalidateQueries({ queryKey: ['support', 'payments'] });
      onRefresh?.();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Remove Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  if (payments.length === 0) {
    return <p className="text-xs erp-fg-neutral m-0">No payments recorded yet.</p>;
  }
  const distinctModes = Array.from(new Set(payments.map((p) => p.mode ?? '').filter(Boolean)));
  const visible = filterMode ? payments.filter((p) => (p.mode ?? '') === filterMode) : payments;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ErpSelect value={filterMode} onChange={(e) => setFilterMode(e.target.value)}>
          <option value="">All Modes ({payments.length})</option>
          {distinctModes.map((m) => <option key={m} value={m}>{m}</option>)}
        </ErpSelect>
        {onRefresh ? <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={onRefresh}>Refresh</ErpButton> : null}
      </div>
      {visible.map((p) => (
        <div key={p.id} className="erp-card p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <strong className="erp-mono erp-fg-primary">{p.paymentReference ?? `PAY-${p.id}`}</strong>
              <StatusBadge status={p.mode ?? 'PAYMENT'} tone="info" />
              {p.financeVoucherNo ? (
                <ErpButton
                  size="sm"
                  roleVariant="ghost"
                  icon="ledger"
                  onClick={() => setPostingDoc({ type: 'JOURNAL', no: p.financeVoucherNo ?? '' })}
                >
                  <span className="erp-mono erp-fg-indigo">{p.financeVoucherNo}</span>
                </ErpButton>
              ) : null}
              <StatusBadge status={`Email: ${p.emailStatus ?? 'PENDING'}`} tone={(p.emailStatus ?? '').toUpperCase() === 'SENT' ? 'success' : 'neutral'} />
              <StatusBadge status={`WA: ${p.whatsappStatus ?? 'PENDING'}`} tone={(p.whatsappStatus ?? '').toUpperCase() === 'SENT' ? 'success' : 'neutral'} />
            </div>
            <div className="erp-fg-neutral">
              {formatBusinessDate(p.date)} • Ref: {p.reference || '—'} • Bank: {p.bankAccount || '—'} {p.statementReference ? `• Bank Stmt: ${p.statementReference}` : ''}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <strong className="erp-mono erp-fg-success text-sm">{formatInr(p.amount ?? 0)}</strong>
            <ErpButton
              size="sm"
              roleVariant="secondary"
              icon="ledger"
              onClick={() => setPostingDoc({ type: 'PAYMENT_RECEIPT', no: p.paymentReference ?? String(p.id) })}
            >
              GL Flow
            </ErpButton>
            <ErpButton size="sm" roleVariant="comms" icon="email" onClick={() => setEmailPay(p)}>
              Email Receipt
            </ErpButton>
            <ErpButton size="sm" roleVariant="save" icon="whatsapp" onClick={() => setWaPay(p)}>
              WA Receipt
            </ErpButton>
            <ErpButton
              size="sm"
              roleVariant="edit"
              icon="edit"
              disabled={(p.paymentType ?? '').toUpperCase() === 'BANK_RECONCILIATION'}
              title={(p.paymentType ?? '').toUpperCase() === 'BANK_RECONCILIATION' ? 'Reverse bank match in Bank Statement to edit' : undefined}
              onClick={() => {
                setEditing(p);
                setEditDate(p.date ?? '');
                setEditAmount(String(p.amount ?? 0));
                setEditMode(p.mode ?? '');
                setEditRef(p.reference ?? '');
                setEditBank(p.bankAccount ?? '');
                setEditNotes(p.notes ?? '');
              }}
            >
              Edit
            </ErpButton>
            {p.attachment ? (
              <>
                <ErpButton
                  size="sm"
                  roleVariant="secondary"
                  icon="attachment"
                  onClick={async () => {
                    try {
                      const res = await fetchAuthenticatedBlob(`/api/support/payments/${p.id}/attachment-file`, p.attachment || 'proof');
                      window.open(res.blobUrl, '_blank', 'noopener');
                    } catch (err) {
                      pushToast({ tone: 'danger', title: 'Attachment Failed', body: err instanceof Error ? err.message : 'Error' });
                    }
                  }}
                >
                  Proof
                </ErpButton>
                <ErpButton
                  size="sm"
                  roleVariant="delete"
                  icon="delete"
                  disabled={(p.paymentType ?? '').toUpperCase() === 'BANK_RECONCILIATION'}
                  title={(p.paymentType ?? '').toUpperCase() === 'BANK_RECONCILIATION' ? 'Reverse bank match in Bank Statement to modify proof' : undefined}
                  onClick={() => removeProofMut.mutate(p.id)}
                >
                  Remove Proof
                </ErpButton>
              </>
            ) : null}
          </div>
        </div>
      ))}

      <ModalFrame open={Boolean(editing)} title={`Edit Payment — ${editing?.paymentReference ?? ''}`} icon="edit" onClose={() => setEditing(null)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); updateMut.mutate(); }}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Date" required htmlFor="ep-dt"><ErpDatePicker id="ep-dt" value={editDate} onChange={setEditDate} /></FormField>
            <FormField label="Amount (₹)" required htmlFor="ep-amt"><ErpInput id="ep-amt" type="number" step="0.01" value={editAmount} onChange={(e) => setEditAmount(e.target.value)} /></FormField>
            <FormField label="Mode" required htmlFor="ep-md">
              <ErpSelect id="ep-md" value={editMode} onChange={(e) => setEditMode(e.target.value)}>
                {(modesQ.data ?? (editMode ? [editMode] : [])).map((m) => <option key={m} value={m}>{m}</option>)}
              </ErpSelect>
            </FormField>
            <FormField label="Bank Account" htmlFor="ep-bk"><ErpInput id="ep-bk" value={editBank} onChange={(e) => setEditBank(e.target.value)} /></FormField>
          </div>
          <FormField label="Reference / UTR" htmlFor="ep-ref"><ErpInput id="ep-ref" value={editRef} onChange={(e) => setEditRef(e.target.value)} /></FormField>
          <FormField label="Notes" htmlFor="ep-nt"><ErpTextarea id="ep-nt" rows={2} value={editNotes} onChange={(e) => setEditNotes(e.target.value)} /></FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setEditing(null)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" disabled={updateMut.isPending}>Save Changes</ErpButton>
          </div>
        </form>
      </ModalFrame>
      {postingDoc ? <PostingFlowModal open docType={postingDoc.type} docNo={postingDoc.no} onClose={() => setPostingDoc(null)} /> : null}
      {emailPay ? (
        <EmailDispatchModal
          open
          onClose={() => setEmailPay(null)}
          entityType="PAYMENT"
          entityId={emailPay.id}
          referenceNo={emailPay.paymentReference ?? documentNo}
          defaultRecipient={partyEmail}
          defaultSubject={`Payment ${documentType === 'PURCHASE' ? 'Advice' : 'Receipt'} ${emailPay.paymentReference ?? ''} — ${settings.companyName}`}
          defaultBody={`Dear ${partyName || emailPay.receivedFrom || (documentType === 'PURCHASE' ? 'Supplier' : 'Customer')},\n\nWe ${documentType === 'PURCHASE' ? 'confirm payment' : 'acknowledge receipt'} of ${formatInr(emailPay.amount ?? 0)} on ${formatBusinessDate(emailPay.date)} via ${emailPay.mode ?? 'Payment'} (Ref: ${emailPay.reference || '—'}) against ${documentNo}.\n\nRegards,\n${settings.companyName}`}
          onSent={() => {
            void apiRequest(`/api/support/payments/${emailPay.id}/email-status?status=SENT`, { method: 'PUT' }).catch(() => undefined);
            void qc.invalidateQueries({ queryKey: ['support', 'payments'] });
            onRefresh?.();
          }}
        />
      ) : null}
      {waPay ? (
        <WhatsappDispatchModal
          open
          onClose={() => setWaPay(null)}
          documentType="PAYMENT"
          documentNumber={waPay.paymentReference ?? documentNo}
          documentId={waPay.id}
          defaultPhone={partyPhone}
          defaultMessage={`Payment Receipt from ${settings.companyName}: Received ${formatInr(waPay.amount ?? 0)} on ${formatBusinessDate(waPay.date)} via ${waPay.mode ?? 'Payment'} (Ref: ${waPay.reference || '—'}) for ${documentNo}.`}
          rowVersion={waPay.rowVersion ?? 0}
          onSent={() => {
            void apiRequest(`/api/support/payments/${waPay.id}/whatsapp-status?status=SENT`, { method: 'PUT' }).catch(() => undefined);
            void qc.invalidateQueries({ queryKey: ['support', 'payments'] });
            onRefresh?.();
          }}
        />
      ) : null}
    </div>
  );
}

export function CreateSalesReturnModal({
  open,
  onClose,
  invoiceNo,
  partyId,
  returnType = 'SALES RETURN',
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  invoiceNo: string;
  partyId: number;
  returnType?: 'SALES RETURN' | 'PURCHASE RETURN';
  onCreated?: (returnNo?: string) => void;
}) {
  const isPurchase = returnType === 'PURCHASE RETURN';
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const reasonsQ = useLookupValues(isPurchase ? 'PURCHASE_RETURN_REASON' : 'SALES_RETURN_REASON');
  const [returnDate, setReturnDate] = useState(() => todayBusinessIso());
  const [qtyMap, setQtyMap] = useState<Record<number, string>>({});
  const [reasonMap, setReasonMap] = useState<Record<number, string>>({});

  const linesQ = useQuery({
    queryKey: ['returns', 'returnable-lines', returnType, invoiceNo],
    enabled: open && Boolean(invoiceNo),
    queryFn: async ({ signal }) =>
      (
        await apiRequest<ReturnableLineDto[]>(
          `/api/returns/returnable-lines?type=${encodeURIComponent(returnType)}&invoice=${encodeURIComponent(invoiceNo)}`,
          { signal }
        )
      ).data ?? [],
  });

  const createMut = useMutation({
    mutationFn: async () => {
      const selected: { code: string; sourceLineId: number; quantity: number; amount: number; reason: string }[] = [];
      for (const l of linesQ.data ?? []) {
        const q = Number(qtyMap[l.sourceLineId] ?? '0');
        if (!Number.isFinite(q) || q <= 0) continue;
        const avail = Math.max(0, Number(l.quantity ?? 0) - Number(l.returnedQuantity ?? 0));
        if (q > avail + 0.0001) {
          throw new Error(`Return qty for ${l.description ?? l.code} exceeds available (${avail}).`);
        }
        const reason = (reasonMap[l.sourceLineId] ?? '').trim();
        if (!reason) {
          throw new Error(`Enter a return reason for ${l.description ?? l.code}.`);
        }
        const unitAmount = Number(l.quantity ?? 0) > 0 ? Number(l.lineTotal ?? 0) / Number(l.quantity) : Number(l.rate ?? 0);
        selected.push({
          code: l.code ?? '',
          sourceLineId: l.sourceLineId,
          quantity: q,
          amount: Number((q * unitAmount).toFixed(2)),
          reason,
        });
      }
      if (selected.length === 0) throw new Error('Enter a return quantity > 0 for at least one line.');
      return apiRequest<{ returnNo?: string }>('/api/returns', {
        method: 'POST',
        body: { type: returnType, invoiceNo, partyId, returnDate, lines: selected },
      });
    },
    onSuccess: (res) => {
      pushToast({
        tone: res.staged ? 'warning' : 'success',
        title: res.staged ? 'Return Staged (HTTP 202)' : `${isPurchase ? 'Purchase' : 'Sales'} Return Created: ${res.data?.returnNo ?? ''}`,
        body: res.staged?.userMessage,
      });
      void qc.invalidateQueries({ queryKey: ['returns'] });
      void qc.invalidateQueries({ queryKey: ['operations', isPurchase ? 'purchases' : 'sales'] });
      onCreated?.(res.data?.returnNo);
      onClose();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Return Create Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  return (
    <ModalFrame open={open} size="lg" title={`Create ${isPurchase ? 'Purchase' : 'Sales'} Return — ${invoiceNo}`} icon="return" onClose={onClose}>
      <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); createMut.mutate(); }}>
        <FormField label="Return Date" icon="calendar" required htmlFor="cr-dt">
          <ErpDatePicker id="cr-dt" value={returnDate} onChange={setReturnDate} />
        </FormField>
        {linesQ.isLoading ? <p className="text-xs erp-fg-neutral m-0">Loading returnable {isPurchase ? 'purchase' : 'invoice'} lines...</p> : null}
        {linesQ.isError ? <div className="erp-card p-3 erp-tone-danger text-xs">Failed to load returnable lines.</div> : null}
        <div className="space-y-2 max-h-80 overflow-y-auto">
          {(linesQ.data ?? []).map((l) => {
            const avail = Math.max(0, Number(l.quantity ?? 0) - Number(l.returnedQuantity ?? 0));
            return (
              <div key={l.sourceLineId} className="erp-card p-2.5 grid grid-cols-1 sm:grid-cols-4 gap-2 items-end text-xs">
                <div className="sm:col-span-2">
                  <div className="font-bold">{l.description ?? l.code}</div>
                  <div className="erp-fg-neutral erp-mono">{isPurchase ? 'Purchased' : 'Sold'}: {l.quantity} • Returned: {l.returnedQuantity ?? 0} • Avail: {avail}</div>
                </div>
                <FormField label="Return Qty" htmlFor={`rq-${l.sourceLineId}`}>
                  <ErpInput
                    id={`rq-${l.sourceLineId}`}
                    type="number"
                    step="0.01"
                    min="0"
                    max={String(avail)}
                    value={qtyMap[l.sourceLineId] ?? ''}
                    onChange={(e) => setQtyMap((p) => ({ ...p, [l.sourceLineId]: e.target.value }))}
                  />
                </FormField>
                <FormField label="Reason" required htmlFor={`rr-${l.sourceLineId}`}>
                  {(reasonsQ.data ?? []).length > 0 ? (
                    <ErpSelect
                      id={`rr-${l.sourceLineId}`}
                      value={reasonMap[l.sourceLineId] ?? ''}
                      onChange={(e) => setReasonMap((p) => ({ ...p, [l.sourceLineId]: e.target.value }))}
                    >
                      <option value="">Select Reason...</option>
                      {(reasonsQ.data ?? []).map((rsn) => <option key={rsn} value={rsn}>{rsn}</option>)}
                    </ErpSelect>
                  ) : (
                    <ErpInput
                      id={`rr-${l.sourceLineId}`}
                      value={reasonMap[l.sourceLineId] ?? ''}
                      placeholder="Enter reason"
                      onChange={(e) => setReasonMap((p) => ({ ...p, [l.sourceLineId]: e.target.value }))}
                    />
                  )}
                </FormField>
              </div>
            );
          })}
        </div>
        <div className="flex justify-end gap-2">
          <ErpButton roleVariant="ghost" onClick={onClose}>Cancel</ErpButton>
          <ErpButton type="submit" roleVariant="save" icon="return" disabled={createMut.isPending}>Submit Return</ErpButton>
        </div>
      </form>
    </ModalFrame>
  );
}
