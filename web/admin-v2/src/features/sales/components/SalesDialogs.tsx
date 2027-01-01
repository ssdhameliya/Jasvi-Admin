import { useEffect, useMemo, useState, type DragEvent, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu, type ActionMenuItem } from '../../../components/erp/ActionMenu';
import { ErpButton, ErpDatePicker, ErpFileButton, ErpInput, ErpSelect, ErpTextarea, ErpToggleSwitch, FormField, StatusBadge } from '../../../components/erp/ErpControls';
import { ErpDataTable } from '../../../components/erp/ErpDataTable';
import { RecipientChipInput } from '../../../components/erp/RecipientChipInput';
import { useToast } from '../../../components/erp/ToastProvider';
import { ErpProgressBar, LiveOperationModal, ModalFrame } from '../../../components/erp/dialogs/ErpModals';
import { PaymentTransmissionModal } from './PaymentTransmissionModal';
import { PostingFlowModal } from './PostingFlowModal';
import { apiRequest, fetchAuthenticatedBlob, uploadBinary } from '../../../core/api/httpClient';
import {
  fetchPartyCommPrefs,
  fetchSignatureAsset,
  logCommunicationAudit,
  mergeCsvUnique,
  resolvePartyRecipients,
  validateEmailList,
  validateWhatsappList,
  type SignatureAsset,
} from '../../../core/comms/partyRecipients';
import { buildDocumentRenderUrl, downloadOfficialDocument } from '../../../core/documents/officialDocs';
import { formatBusinessDate, formatInr, todayBusinessIso } from '../../../core/clock/businessClock';
import { useAuth } from '../../../core/auth/permissions';
import { useLookupValues } from '../../../core/lookups/useLookups';
import { useDeepLink } from '../../../core/navigation/deepLinkRouter';
import { useSettings } from '../../../core/settings/settingsStore';
import {
  TEMPLATE_CATALOG,
  buildCompanyEmailBranding,
  buildExecutiveEmailHtml,
  type EmailLineItemPreview,
  emailBodyKey,
  emailSubjectKey,
  resolveEmailTemplate,
  resolveEntitySenderProfiles,
  resolveTemplateKeyForEntity,
  resolveWhatsappTemplate,
  whatsappBodyKey,
} from '../../../core/comms/templateEngine';
import type { BarcodePreviewDto, PaymentRowDto, ReturnableLineDto } from '../../../core/api/salesTypes';

const ALLOWED_PROOF_EXT = /\.(pdf|png|jpe?g)$/i;
const MAX_PROOF_BYTES = 5 * 1024 * 1024;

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
  renderType?: 'SALE' | 'PURCHASE' | 'QUOTATION' | 'SALES_RETURN' | 'PURCHASE_RETURN' | 'CREDIT_NOTE' | 'DEBIT_NOTE' | 'PAYMENT_RECEIPT';
  partyId?: number | null;
  partyType?: 'CUSTOMER' | 'SUPPLIER';
  partyName?: string;
  totalAmount?: number;
  paidAmount?: number;
  balanceAmount?: number;
  statusBadge?: string;
  documentDate?: string;
  dueDate?: string;
  publicStatusUrl?: string;
  isResend?: boolean;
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
  partyId,
  partyType,
  partyName,
  totalAmount,
  paidAmount,
  balanceAmount,
  statusBadge,
  documentDate,
  dueDate,
  publicStatusUrl,
  isResend = false,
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
  const [includeSig, setIncludeSig] = useState(true);
  const [sigAsset, setSigAsset] = useState<SignatureAsset | null>(null);
  const [attachPdf, setAttachPdf] = useState(Boolean(renderType));
  const [modeTab, setModeTab] = useState<'EDIT' | 'PREVIEW'>('EDIT');
  const [sigPreviewOpen, setSigPreviewOpen] = useState(false);
  const [hydratedDoc, setHydratedDoc] = useState<{
    lineItems: EmailLineItemPreview[];
    partyGstin?: string;
    subtotalAmount?: string;
    taxAmount?: string;
    dueDate?: string;
  }>({ lineItems: [] });
  const [liveOp, setLiveOp] = useState<{ open: boolean; stage: 1 | 2 | 3; message: string; progress?: number; logs: string[]; failed: boolean }>({
    open: false,
    stage: 1,
    message: 'Connecting to SMTP server...',
    logs: [],
    failed: false,
  });
  const { pushToast } = useToast();
  const { session } = useAuth();
  const { state: settings, getSetting, isFlagEnabled } = useSettings();
  const activityRoutingEnabled = isFlagEnabled('email.activityRouting.enabled', true);
  const emailTemplates = TEMPLATE_CATALOG.filter((t) => t.supportsEmail);
  const senderProfiles = useMemo(
    () => (activityRoutingEnabled ? resolveEntitySenderProfiles(getSetting, settings.companyName) : []),
    [activityRoutingEnabled, getSetting, settings.companyName]
  );

  const isSupplierSide = partyType === 'SUPPLIER' || entityType === 'PURCHASE' || entityType === 'PURCHASE_RETURN' || entityType === 'DEBIT_NOTE';
  const resolvedPartyLabel = partyName?.trim() || (isSupplierSide ? 'Supplier' : 'Customer');

  const buildTokens = () => ({
    CompanyName: settings.companyName,
    DocumentNo: referenceNo,
    DocumentDate: formatBusinessDate(documentDate || todayBusinessIso()),
    DueDate: formatBusinessDate(dueDate || todayBusinessIso()),
    PartyName: resolvedPartyLabel,
    CustomerName: isSupplierSide ? '' : resolvedPartyLabel,
    SupplierName: isSupplierSide ? resolvedPartyLabel : '',
    TotalAmount: totalAmount !== undefined ? formatInr(totalAmount) : '',
    PaidAmount: paidAmount !== undefined ? formatInr(paidAmount) : '',
    BalanceAmount: balanceAmount !== undefined ? formatInr(balanceAmount) : '',
    Recipient: recipient,
    Timestamp: formatBusinessDate(todayBusinessIso()),
  });

  const applyTemplateByKey = (tplKey: string, preferDefaultProps: boolean) => {
    const resolved = resolveEmailTemplate(tplKey, getSetting, buildTokens());
    const hasCustomSub = getSetting(emailSubjectKey(tplKey), '').trim().length > 0;
    const hasCustomBody = getSetting(emailBodyKey(tplKey), '').trim().length > 0;
    setFormatMode(resolved.formatMode);
    setIncludeSig(resolved.attachSignature);
    setSenderEmail(resolved.senderEmail ?? senderProfiles[0]?.email);
    setSenderDisplayName(resolved.senderDisplayName ?? senderProfiles[0]?.displayName);
    setCc((prev) => prev || resolved.defaultCc);
    setBcc((prev) => prev || resolved.defaultBcc);
    if (resolved.defaultCc || resolved.defaultBcc) setShowCcBcc(true);
    setSubject(preferDefaultProps && !hasCustomSub ? defaultSubject : resolved.subject);
    setBody(preferDefaultProps && !hasCustomBody ? defaultBody : resolved.body);
  };

  useEffect(() => {
    if (!open) return;
    let active = true;
    const defKey = resolveTemplateKeyForEntity(entityType);
    setSelectedTpl(defKey);
    setRecipient(defaultRecipient);
    const resolved = resolveEmailTemplate(defKey, getSetting, buildTokens());
    setCc(resolved.defaultCc);
    setBcc(resolved.defaultBcc);
    setShowCcBcc(Boolean(resolved.defaultCc || resolved.defaultBcc));
    setFormatMode(resolved.formatMode);
    setIncludeSig(resolved.attachSignature);
    setSenderEmail(resolved.senderEmail ?? senderProfiles[0]?.email);
    setSenderDisplayName(resolved.senderDisplayName ?? senderProfiles[0]?.displayName);
    const hasCustomSub = getSetting(emailSubjectKey(defKey), '').trim().length > 0;
    const hasCustomBody = getSetting(emailBodyKey(defKey), '').trim().length > 0;
    setSubject(hasCustomSub ? resolved.subject : defaultSubject);
    setBody(hasCustomBody ? resolved.body : defaultBody);
    setAttachPdf(Boolean(renderType));
    setModeTab('EDIT');
    setLiveOp({ open: false, stage: 1, message: 'Connecting to SMTP server...', logs: [], failed: false });

    void resolvePartyRecipients(isSupplierSide ? 'SUPPLIER' : 'CUSTOMER', partyId, defaultRecipient, '').then((r) => {
      if (active && r.emails) setRecipient(r.emails);
    });
    void fetchPartyCommPrefs(partyName).then((prefs) => {
      if (!active || !prefs?.autoCcBccEnabled) return;
      const mergedCc = mergeCsvUnique(resolved.defaultCc, prefs.defaultCc);
      const mergedBcc = mergeCsvUnique(resolved.defaultBcc, prefs.defaultBcc);
      setCc(mergedCc);
      setBcc(mergedBcc);
      if (mergedCc || mergedBcc) setShowCcBcc(true);
    });
    void fetchSignatureAsset(defKey, getSetting).then((asset) => {
      if (active) setSigAsset(asset);
    });
    setHydratedDoc({ lineItems: [] });
    if (referenceNo && (entityType === 'SALE' || entityType === 'PURCHASE')) {
      const url = entityType === 'SALE'
        ? `/api/operations/sales/by-invoice?invoiceNo=${encodeURIComponent(referenceNo)}`
        : `/api/operations/purchases/by-invoice?invoiceNo=${encodeURIComponent(referenceNo)}`;
      void apiRequest<{
        billingGstin?: string;
        gstin?: string;
        dueDate?: string;
        subtotal?: number;
        totalTax?: number;
        gstAmount?: number;
        lines?: { itemDescription?: string; itemHsn?: string; quantity?: number; itemUnit?: string; gstPercent?: number; totalAmount?: number }[];
      }>(url)
        .then((res) => {
          if (!active || !res.data) return;
          const d = res.data;
          const mappedLines: EmailLineItemPreview[] = (d.lines ?? []).map((ln) => ({
            description: ln.itemDescription ?? '-',
            hsnSac: ln.itemHsn ?? '-',
            quantity: `${ln.quantity ?? 0}${ln.itemUnit ? ` ${ln.itemUnit}` : ''}`,
            gst: `${ln.gstPercent ?? 0}%`,
            total: formatInr(ln.totalAmount ?? 0),
          }));
          setHydratedDoc({
            lineItems: mappedLines,
            partyGstin: d.billingGstin || d.gstin || undefined,
            subtotalAmount: d.subtotal !== undefined ? formatInr(d.subtotal) : undefined,
            taxAmount: (d.totalTax ?? d.gstAmount) !== undefined ? formatInr(d.totalTax ?? d.gstAmount ?? 0) : undefined,
            dueDate: d.dueDate ? formatBusinessDate(d.dueDate) : undefined,
          });
        })
        .catch(() => undefined);
    }
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, entityType, referenceNo, defaultRecipient, defaultSubject, defaultBody, renderType, partyId, partyName]);

  const toValidation = validateEmailList(recipient, true);
  const ccValidation = validateEmailList(cc, false);
  const bccValidation = validateEmailList(bcc, false);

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
      window.setTimeout(() => URL.revokeObjectURL(res.blobUrl), 60_000);
    } catch (err) {
      pushToast({ tone: 'danger', title: 'PDF Preview Failed', body: err instanceof Error ? err.message : 'Error' });
    }
  };

  const buildCurrentEmailHtml = (targetRecipient: string, mode: 'HTML' | 'STANDARD' = formatMode) =>
    buildExecutiveEmailHtml({
      ...buildCompanyEmailBranding(getSetting, settings.companyName),
      entityType,
      referenceNo,
      recipient: targetRecipient,
      partyName: resolvedPartyLabel,
      partyGstin: hydratedDoc.partyGstin,
      subtotalAmount: hydratedDoc.subtotalAmount,
      taxAmount: hydratedDoc.taxAmount,
      dueDate: hydratedDoc.dueDate ?? (dueDate ? formatBusinessDate(dueDate) : undefined),
      lineItems: hydratedDoc.lineItems,
      subject: subject.trim(),
      body,
      formatMode: mode,
      documentDate: documentDate ? formatBusinessDate(documentDate) : undefined,
      totalAmount: totalAmount !== undefined ? formatInr(totalAmount) : undefined,
      paidAmount: paidAmount !== undefined ? formatInr(paidAmount) : undefined,
      balanceAmount: balanceAmount !== undefined ? formatInr(balanceAmount) : undefined,
      statusBadge,
      publicStatusUrl,
      signatureDataUrl: includeSig && sigAsset ? `data:${sigAsset.mimeType};base64,${sigAsset.base64}` : undefined,
    });

  const handlePreviewHtml = () => {
    const html = buildCurrentEmailHtml(recipient, formatMode);
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    window.open(url, '_blank', 'noopener');
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  const sendMut = useMutation({
    mutationFn: async () => {
      if (!toValidation.valid) throw new Error(toValidation.error ?? 'Invalid recipient email address.');
      if (!ccValidation.valid) throw new Error(ccValidation.error ?? 'Invalid CC email address.');
      if (!bccValidation.valid) throw new Error(bccValidation.error ?? 'Invalid BCC email address.');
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
      const loggedRecip = toValidation.list.join(', ');
      appendLog(1, `Step 1/3: Transmitting email to ${loggedRecip}...`, 55);
      const finalBody = formatMode === 'HTML' ? buildCurrentEmailHtml(loggedRecip, 'HTML') : body;
      const endpoint = isResend ? '/api/authority/email/resend' : '/api/authority/email';
      const resp = await apiRequest<{ success?: boolean; message?: string }>(endpoint, {
        method: 'POST',
        body: {
          recipient: loggedRecip,
          recipientCc: ccValidation.list.join(', ') || undefined,
          recipientBcc: bccValidation.list.join(', ') || undefined,
          subject: subject.trim(),
          body: finalBody,
          attachmentName,
          attachmentBase64,
          signatureImageName: includeSig && sigAsset ? sigAsset.fileName : undefined,
          signatureImageBase64: includeSig && sigAsset ? sigAsset.base64 : undefined,
          senderEmail,
          senderDisplayName,
          entityType,
          entityId,
          referenceNo,
          templateKey: selectedTpl || resolveTemplateKeyForEntity(entityType),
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
      await logCommunicationAudit({
        entityType,
        entityId,
        channel: 'EMAIL',
        recipient: loggedRecip,
        subject: subject.trim(),
        status: 'SENT',
        createdBy: session?.username,
      });
      appendLog(3, `Step 3/3: Email delivery complete — ${referenceNo} sent to ${loggedRecip}`, 100);
      return resp;
    },
    onSuccess: (res) => {
      pushToast({ tone: 'success', title: 'Email Sent', body: res.data?.message ?? `Dispatched to ${recipient}` });
      onSent?.();
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Error';
      void logCommunicationAudit({
        entityType,
        entityId,
        channel: 'EMAIL',
        recipient,
        subject: subject.trim(),
        status: 'FAILED',
        errorMessage: msg,
        createdBy: session?.username,
      });
      appendLog(3, `Delivery failed: ${msg}`, 0, true);
      pushToast({ tone: 'danger', title: 'Email Failed', body: msg });
    },
  });

  return (
    <>
      <ModalFrame open={open && !liveOp.open} size="lg" title={`Send Email — ${referenceNo}`} subtitle={`Official ${entityType} transmission • ${settings.companyName}${senderEmail ? ` • From: ${senderDisplayName || senderEmail}` : ''}`} icon="email" onClose={onClose}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); sendMut.mutate(); }}>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2 items-end">
            <div className={senderProfiles.length > 1 ? 'md:col-span-1' : 'md:col-span-2'}>
              <FormField label="Email Template (from Settings)" icon="email" htmlFor="em-tpl">
                <ErpSelect id="em-tpl" value={selectedTpl} onChange={(e) => { setSelectedTpl(e.target.value); applyTemplateByKey(e.target.value, false); }}>
                  {emailTemplates.map((t) => (
                    <option key={t.key} value={t.key}>{t.displayName}</option>
                  ))}
                </ErpSelect>
              </FormField>
            </div>
            {senderProfiles.length > 1 ? (
              <FormField label="From / Sender Mailbox" htmlFor="em-sender">
                <ErpSelect
                  id="em-sender"
                  value={senderEmail ?? ''}
                  onChange={(e) => {
                    const p = senderProfiles.find((x) => x.email === e.target.value);
                    setSenderEmail(e.target.value);
                    setSenderDisplayName(p?.displayName ?? settings.companyName);
                  }}
                >
                  {senderProfiles.map((p) => <option key={p.id} value={p.email}>{p.label}</option>)}
                </ErpSelect>
              </FormField>
            ) : null}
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
                <RecipientChipInput id="em-to" variant="EMAIL" value={recipient} onChange={setRecipient} error={recipient && !toValidation.valid ? toValidation.error : undefined} />
              </FormField>
            </div>
            <ErpButton size="sm" roleVariant="secondary" icon="edit" onClick={() => setShowCcBcc((v) => !v)}>
              {showCcBcc ? 'Hide CC/BCC' : 'CC / BCC'}
            </ErpButton>
          </div>
          {showCcBcc ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField label="CC (optional)" icon="email" htmlFor="em-cc">
                <RecipientChipInput id="em-cc" variant="EMAIL" value={cc} onChange={setCc} error={!ccValidation.valid ? ccValidation.error : undefined} />
              </FormField>
              <FormField label="BCC (optional)" icon="email" htmlFor="em-bcc">
                <RecipientChipInput id="em-bcc" variant="EMAIL" value={bcc} onChange={setBcc} error={!bccValidation.valid ? bccValidation.error : undefined} />
              </FormField>
            </div>
          ) : null}
          <FormField label="Subject" icon="edit" required htmlFor="em-sub">
            <ErpInput id="em-sub" value={subject} onChange={(e) => setSubject(e.target.value)} />
          </FormField>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-3">
              <ErpToggleSwitch checked={formatMode === 'HTML'} onChange={(v) => setFormatMode(v ? 'HTML' : 'STANDARD')} label="HTML Card View" tone="indigo" />
              <div className="flex flex-wrap gap-1.5">
                <ErpButton size="sm" roleVariant={modeTab === 'EDIT' ? 'primary' : 'ghost'} icon="edit" onClick={() => setModeTab('EDIT')}>Edit Text</ErpButton>
                <ErpButton size="sm" roleVariant={modeTab === 'PREVIEW' ? 'primary' : 'ghost'} icon="view" onClick={() => setModeTab('PREVIEW')}>Executive Preview</ErpButton>
                <ErpButton size="sm" roleVariant="secondary" icon="view" onClick={handlePreviewHtml}>Preview Real HTML</ErpButton>
              </div>
            </div>
            <StatusBadge status="EMAIL DELIVERY" tone="info" />
          </div>
          {modeTab === 'EDIT' ? (
            <FormField label="Message Body" icon="edit" required htmlFor="em-body">
              <ErpTextarea id="em-body" rows={9} value={body} onChange={(e) => setBody(e.target.value)} />
            </FormField>
          ) : (
            <iframe
              title={`Email Executive Preview — ${referenceNo}`}
              sandbox=""
              className="erp-email-preview-frame"
              srcDoc={buildCurrentEmailHtml(recipient, formatMode)}
            />
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
            <div className="erp-card p-2.5 flex flex-wrap items-center justify-between gap-2">
              <ErpToggleSwitch checked={includeSig} onChange={setIncludeSig} label="Include Signature / Stamp Image" tone="purple" />
              <div className="flex items-center gap-2">
                {sigAsset ? <img src={sigAsset.blobUrl} alt="Signature" className="max-h-9 max-w-28 object-contain" /> : null}
                {sigAsset ? (
                  <ErpButton size="sm" roleVariant="view" icon="view" onClick={() => setSigPreviewOpen(true)}>Preview Signature</ErpButton>
                ) : null}
                <StatusBadge status={sigAsset ? 'SIGNATURE' : 'TEXT ONLY'} tone={sigAsset ? 'purple' : 'neutral'} />
              </div>
            </div>
            {renderType ? (
              <div className="erp-card p-2.5 flex flex-wrap items-center justify-between gap-2">
                <ErpButton size="sm" roleVariant={attachPdf ? 'primary' : 'ghost'} icon="attachment" onClick={() => setAttachPdf((v) => !v)}>
                  {attachPdf ? `${referenceNo}.pdf` : 'Attach Official PDF'}
                </ErpButton>
                <div className="flex items-center gap-2">
                  {attachPdf ? <ErpButton size="sm" roleVariant="view" icon="pdf" onClick={() => void handlePreviewPdf()}>Preview PDF</ErpButton> : null}
                  <StatusBadge status={attachPdf ? 'ATTACHED' : 'NO PDF'} tone={attachPdf ? 'success' : 'neutral'} />
                </div>
              </div>
            ) : null}
          </div>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={onClose}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="primary" icon="send" disabled={sendMut.isPending || !toValidation.valid}>
              {sendMut.isPending ? 'Sending...' : `Send ${entityType.replace(/_/g, ' ')}`}
            </ErpButton>
          </div>
        </form>
      </ModalFrame>
      <ModalFrame open={sigPreviewOpen && Boolean(sigAsset)} title="Signature / Stamp Preview" icon="view" size="sm" onClose={() => setSigPreviewOpen(false)}>
        {sigAsset ? (
          <div className="flex flex-col items-center gap-3 p-4">
            <img src={sigAsset.blobUrl} alt="Authorized Signature" className="max-h-56 max-w-full object-contain" />
            <div className="text-xs erp-fg-neutral">{sigAsset.fileName}</div>
          </div>
        ) : null}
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
        onRetry={() => sendMut.mutate()}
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
  partyId,
  partyName,
  totalAmount,
  balanceAmount,
  documentDate,
  dueDate,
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
  partyId?: number | null;
  partyName?: string;
  totalAmount?: number;
  balanceAmount?: number;
  documentDate?: string;
  dueDate?: string;
  onSent?: () => void;
}) {
  const [phone, setPhone] = useState(defaultPhone);
  const [copyPhones, setCopyPhones] = useState('');
  const [showCopy, setShowCopy] = useState(false);
  const [selectedTpl, setSelectedTpl] = useState(() => resolveTemplateKeyForEntity(documentType));
  const [message, setMessage] = useState(defaultMessage);
  const [channelId, setChannelId] = useState('');
  const [includeSig, setIncludeSig] = useState(false);
  const [sigAsset, setSigAsset] = useState<SignatureAsset | null>(null);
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
  const isSupplierSide = documentType === 'PURCHASE' || documentType === 'PURCHASE_RETURN' || documentType === 'DEBIT_NOTE';
  const resolvedPartyLabel = partyName?.trim() || (isSupplierSide ? 'Supplier' : 'Customer');

  const buildWaTokens = () => ({
    CompanyName: settings.companyName,
    DocumentNo: documentNumber,
    DocumentDate: formatBusinessDate(documentDate || todayBusinessIso()),
    DueDate: formatBusinessDate(dueDate || todayBusinessIso()),
    PartyName: resolvedPartyLabel,
    CustomerName: isSupplierSide ? '' : resolvedPartyLabel,
    SupplierName: isSupplierSide ? resolvedPartyLabel : '',
    TotalAmount: totalAmount !== undefined ? formatInr(totalAmount) : '',
    BalanceAmount: balanceAmount !== undefined ? formatInr(balanceAmount) : '',
  });

  useEffect(() => {
    if (!open) return;
    let active = true;
    const defKey = resolveTemplateKeyForEntity(documentType);
    setSelectedTpl(defKey);
    setPhone(defaultPhone);
    const globalCopy = getSetting('whatsapp.default.copy', '').trim();
    setCopyPhones(globalCopy);
    setShowCopy(Boolean(globalCopy));
    const waResolved = resolveWhatsappTemplate(defKey, getSetting, buildWaTokens());
    setIncludeSig(waResolved.attachSignature);
    const hasCustomWa = getSetting(whatsappBodyKey(defKey), '').trim().length > 0;
    setMessage(hasCustomWa ? waResolved.message : defaultMessage);
    setWaLive({ open: false, stage: 1, message: 'Connecting to WhatsApp Business Engine...', logs: [], failed: false });

    void resolvePartyRecipients(isSupplierSide ? 'SUPPLIER' : 'CUSTOMER', partyId, '', defaultPhone).then((r) => {
      if (active && r.phones) setPhone(r.phones);
    });
    void fetchPartyCommPrefs(partyName).then((prefs) => {
      if (!active || !prefs?.autoCcBccEnabled) return;
      const merged = mergeCsvUnique(globalCopy, prefs.defaultWhatsappCopy);
      setCopyPhones(merged);
      if (merged) setShowCopy(true);
    });
    void fetchSignatureAsset(defKey, getSetting).then((asset) => {
      if (active) setSigAsset(asset);
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, documentType, documentNumber, defaultPhone, defaultMessage, partyId, partyName]);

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

  const phoneVal = validateWhatsappList(phone, true);
  const copyVal = validateWhatsappList(copyPhones, false);

  const previewPdf = async () => {
    if (documentType === 'ENQUIRY') return;
    try {
      const rType = documentType === 'PAYMENT' ? 'PAYMENT_RECEIPT' : documentType;
      const res = await fetchAuthenticatedBlob(buildDocumentRenderUrl(rType, documentNumber, 'PDF'), `${documentNumber}.pdf`);
      window.open(res.blobUrl, '_blank', 'noopener');
      window.setTimeout(() => URL.revokeObjectURL(res.blobUrl), 60_000);
    } catch (err) {
      pushToast({ tone: 'danger', title: 'PDF Preview Failed', body: err instanceof Error ? err.message : 'Error' });
    }
  };

  const sendMut = useMutation({
    mutationFn: async () => {
      if (!phoneVal.valid) throw new Error(phoneVal.error ?? 'Invalid WhatsApp phone number.');
      if (!copyVal.valid) throw new Error(copyVal.error ?? 'Invalid WhatsApp copy number.');
      const allRecipients = mergeCsvUnique(phoneVal.list.join(', '), copyVal.list.join(', '));
      const count = allRecipients.split(',').filter(Boolean).length;
      setWaLive({
        open: true,
        stage: 1,
        message: `Step 1/3: Validating ${count} recipient(s)...`,
        progress: 25,
        logs: ['Connecting to WhatsApp Business Engine...', `Step 1/3: Validating ${count} recipient(s)...`],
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
            body: { recipientPhone: allRecipients, message, channelId: channelId ? Number(channelId) : undefined, templateKey: selectedTpl || 'enquiry_client_ack', includeSignature: includeSig },
          })
        : await apiRequest<{ success?: boolean; message?: string }>('/api/authority/whatsapp/send-document', {
            method: 'POST',
            body: {
              documentType,
              documentNumber,
              documentId,
              channelId: channelId ? Number(channelId) : undefined,
              recipientPhone: allRecipients,
              customMessage: message,
              rowVersion,
              dispatchLabel: documentType.replace(/_/g, ' '),
              templateKey: selectedTpl || resolveTemplateKeyForEntity(documentType),
              includeSignature: includeSig,
            },
          });
      if (resp.data && resp.data.success === false) {
        throw new Error(resp.data.message ?? 'WhatsApp delivery rejected by server.');
      }
      setWaLive((p) => ({
        ...p,
        stage: 3,
        message: `Step 3/3: Dispatched via WhatsApp to ${count} recipient(s)`,
        progress: 100,
        logs: [...p.logs.slice(-3), `Step 3/3: Dispatched via WhatsApp to ${count} recipient(s)`],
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
          <div className="erp-card p-2.5 flex items-center justify-between text-xs">
            <span className="font-semibold">WhatsApp Business Channel</span>
            <StatusBadge status="GATEWAY READY" tone="success" />
          </div>
          <FormField label="WhatsApp Template (from Settings)" icon="whatsapp" htmlFor="wa-tpl">
            <ErpSelect id="wa-tpl" value={selectedTpl} onChange={(e) => { const k = e.target.value; setSelectedTpl(k); const res = resolveWhatsappTemplate(k, getSetting, buildWaTokens()); setMessage(res.message); setIncludeSig(res.attachSignature); }}>
              {waTemplates.map((t) => (
                <option key={t.key} value={t.key}>{t.displayName}</option>
              ))}
            </ErpSelect>
          </FormField>
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex-1 min-w-64">
              <FormField label="Recipient Phone" icon="phone" required htmlFor="wa-ph">
                <RecipientChipInput id="wa-ph" variant="WHATSAPP" value={phone} onChange={setPhone} error={phone && !phoneVal.valid ? phoneVal.error : undefined} />
              </FormField>
            </div>
            <ErpButton size="sm" roleVariant="secondary" onClick={() => setShowCopy((v) => !v)}>{showCopy ? 'Hide Copy' : '+ Copy'}</ErpButton>
          </div>
          {showCopy ? (
            <FormField label="WhatsApp Copy (CC)" icon="phone" htmlFor="wa-copy">
              <RecipientChipInput id="wa-copy" variant="WHATSAPP" value={copyPhones} onChange={setCopyPhones} error={!copyVal.valid ? copyVal.error : undefined} />
            </FormField>
          ) : null}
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
            <ErpTextarea id="wa-msg" rows={8} value={message} onChange={(e) => setMessage(e.target.value)} />
          </FormField>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
            <div className="erp-card p-2.5 flex items-center justify-between gap-2">
              <ErpToggleSwitch checked={includeSig} onChange={setIncludeSig} label="Attach Company Signature" tone="purple" />
              {sigAsset ? <img src={sigAsset.blobUrl} alt="Signature" className="max-h-9 max-w-28 object-contain" /> : <StatusBadge status="NO IMAGE" tone="neutral" />}
            </div>
            {documentType !== 'ENQUIRY' ? (
              <div className="erp-card p-2.5 flex items-center justify-between gap-2">
                <span className="font-semibold truncate">{documentNumber}.pdf</span>
                <ErpButton size="sm" roleVariant="view" icon="pdf" onClick={() => void previewPdf()}>Preview PDF</ErpButton>
              </div>
            ) : null}
          </div>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={onClose}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" icon="whatsapp" disabled={sendMut.isPending || !phoneVal.valid}>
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
        onRetry={() => sendMut.mutate()}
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
  onEmailInvoice,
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
  onEmailInvoice?: () => void;
  onRecorded?: (paymentId?: number) => void;
}) {
  const isSale = documentType === 'SALE';
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { session, hasPermission, isAdmin } = useAuth();
  const canRecordPayment = isAdmin || hasPermission(isSale ? 'SALES.EDIT' : 'PURCHASE.EDIT');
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

  const bankOptions = useMemo(
    () =>
      (bankLookupsQ.data ?? [])
        .filter((b) => b.active !== false && b.lookupValue?.trim())
        .map((b) => (b.description?.trim() ? `${b.lookupValue.trim()} - ${b.description.trim()}` : b.lookupValue.trim())),
    [bankLookupsQ.data]
  );

  const historyRows = useMemo(() => historyQ.data ?? [], [historyQ.data]);
  const livePaid = useMemo(() => {
    if (historyQ.isSuccess) {
      return historyRows.reduce((s, r) => s + Number(r.amount ?? 0), 0);
    }
    return paidAmount > 0 ? paidAmount : Math.max(0, (totalAmount > 0 ? totalAmount : dueAmount + paidAmount) - dueAmount);
  }, [historyQ.isSuccess, historyRows, paidAmount, totalAmount, dueAmount]);
  const effTotal = totalAmount > 0 ? totalAmount : dueAmount + paidAmount;
  const liveDue = Math.max(0, effTotal - livePaid);
  const paidPct = effTotal > 0 ? Math.min(100, Math.round((livePaid / effTotal) * 100)) : 0;

  const [payDate, setPayDate] = useState(() => todayBusinessIso());
  const [amount, setAmount] = useState('');
  const [paymentType, setPaymentType] = useState<'FULL' | 'PARTIAL'>('FULL');
  const [mode, setMode] = useState('');
  const [bankAccount, setBankAccount] = useState('');
  const [receivedFrom, setReceivedFrom] = useState(partyName);
  const [ref, setRef] = useState('');
  const [notes, setNotes] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [previewDocOpen, setPreviewDocOpen] = useState(false);
  const [postSavePayment, setPostSavePayment] = useState<PaymentRowDto | null>(null);
  const [postTransmitOpen, setPostTransmitOpen] = useState(false);

  const isCashMode = mode.trim().toLowerCase().includes('cash');
  const bankRequired = !isCashMode;

  const resetForm = (targetDue = liveDue) => {
    setPayDate(todayBusinessIso());
    setAmount(targetDue > 0 ? targetDue.toFixed(2) : '');
    setPaymentType('FULL');
    setReceivedFrom(partyName);
    setRef('');
    setNotes('');
    setProofFile(null);
  };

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
      setMode(modesQ.data.find((m) => m.toLowerCase().includes('bank')) ?? modesQ.data[0] ?? '');
    }
  }, [mode, modesQ.data]);

  useEffect(() => {
    if (isCashMode && bankAccount) {
      setBankAccount('');
    }
  }, [isCashMode, bankAccount]);

  const acceptProofFile = (file: File | null) => {
    if (!file) return;
    if (!ALLOWED_PROOF_EXT.test(file.name)) {
      pushToast({ tone: 'warning', title: 'Invalid File Type', body: 'Only JPG, PNG, or PDF proof files are allowed.' });
      return;
    }
    if (file.size > MAX_PROOF_BYTES) {
      pushToast({ tone: 'warning', title: 'File Too Large', body: 'Maximum proof file size is 5 MB.' });
      return;
    }
    setProofFile(file);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const f = e.dataTransfer.files?.[0] ?? null;
    acceptProofFile(f);
  };

  const payMut = useMutation({
    mutationFn: async () => {
      if (!canRecordPayment) throw new Error('You do not have permission to record payments.');
      if (!payDate.trim()) throw new Error('Select a payment date.');
      const numeric = Number(amount);
      if (!Number.isFinite(numeric) || numeric <= 0) {
        throw new Error('Payment amount must be greater than zero.');
      }
      if (liveDue > 0 && numeric > liveDue + 0.005) {
        throw new Error(`Amount cannot exceed balance due (${formatInr(liveDue)}).`);
      }
      if (!mode.trim()) {
        throw new Error('Select a payment mode from Master Lookups.');
      }
      if (!receivedFrom.trim()) {
        throw new Error(`Enter ${isSale ? 'Received From' : 'Paid To'} party name.`);
      }
      if (bankRequired && !bankAccount.trim()) {
        throw new Error('Select a bank account for non-cash payments.');
      }
      const res = await apiRequest<{ id?: number }>('/api/support/payments/with-id', {
        method: 'POST',
        body: {
          documentType,
          documentId,
          date: payDate,
          amount: numeric,
          mode: mode.trim(),
          bankAccount: isCashMode || !bankAccount.trim() ? undefined : bankAccount.trim(),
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
      return { res, createdId, numeric, makerCheckerStaged, proofWarning };
    },
    onSuccess: ({ res, createdId, numeric, makerCheckerStaged, proofWarning }) => {
      pushToast({
        tone: makerCheckerStaged || proofWarning ? 'warning' : 'success',
        title: makerCheckerStaged ? 'Payment Sent for Approval' : proofWarning ? 'Payment Recorded (Proof Warning)' : 'Payment Recorded',
        body: proofWarning
          ? proofWarning
          : makerCheckerStaged
            ? res.staged?.userMessage ?? `Maker/Checker approval request #${Math.abs(createdId)} created. Upload proof after approval.`
            : `${formatInr(numeric)} saved for ${documentNo}. History refreshed below.`,
      });
      void qc.invalidateQueries({ queryKey: ['operations', 'sales'] });
      void qc.invalidateQueries({ queryKey: ['operations', 'purchases'] });
      void qc.invalidateQueries({ queryKey: ['support', 'payments', documentType, documentId] });
      void qc.invalidateQueries({ queryKey: ['c360'] });
      void qc.invalidateQueries({ queryKey: ['supplier-360'] });
      const nextDue = Math.max(0, liveDue - numeric);
      if (!makerCheckerStaged && createdId > 0) {
        setPostSavePayment({
          id: createdId,
          date: payDate,
          amount: numeric,
          mode: mode.trim(),
          bankAccount: isCashMode || !bankAccount.trim() ? undefined : bankAccount.trim(),
          reference: ref.trim(),
          notes: notes.trim(),
          receivedFrom: receivedFrom.trim(),
          paymentReference: undefined,
        });
      }
      resetForm(nextDue);
      onRecorded?.(createdId > 0 ? createdId : undefined);
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Payment Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const modeOptions = modesQ.data ?? [];
  const balanceAfter = Math.max(0, liveDue - (Number(amount) || 0));
  const statusLabel = liveDue <= 0.009 ? 'PAID' : livePaid > 0.009 ? 'PARTIAL' : 'PENDING';

  return (
    <>
      <ModalFrame
        open={open}
        size="workspace"
        title={isSale ? 'Invoice Payment' : 'Supplier Payment'}
        subtitle={isSale ? 'Record payment • review history • manage proof documents' : 'Record supplier payment • review history • manage payment proof'}
        icon="payment"
        onClose={onClose}
      >
        <div className="space-y-3 text-xs">
          {postSavePayment ? (
            <div className="erp-card p-2.5 erp-tone-success flex flex-wrap items-center justify-between gap-2">
              <span><strong>Payment Saved ({formatInr(postSavePayment.amount ?? 0)})</strong> — Transmit official {isSale ? 'Payment Receipt' : 'Remittance Advice'} now?</span>
              <div className="flex gap-2">
                <ErpButton size="sm" roleVariant="primary" icon="send" onClick={() => setPostTransmitOpen(true)}>
                  Open Transmission Dialog
                </ErpButton>
                <ErpButton size="sm" roleVariant="ghost" onClick={() => setPostSavePayment(null)}>Dismiss</ErpButton>
              </div>
            </div>
          ) : null}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {isSale && onEmailInvoice ? (
              <ErpButton size="sm" roleVariant="comms" icon="email" onClick={onEmailInvoice}>Email Invoice</ErpButton>
            ) : null}
            <ErpButton size="sm" roleVariant="secondary" icon="print" onClick={() => setPreviewDocOpen(true)}>Print</ErpButton>
            <ErpButton size="sm" roleVariant="ghost" onClick={onClose}>Back to Register</ErpButton>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 items-start">
            <div className="lg:col-span-2 space-y-3">
              <div className="erp-card p-3 grid grid-cols-2 sm:grid-cols-5 gap-3 items-center">
                <div>
                  <div className="erp-fg-primary font-bold">{isSale ? 'Invoice No.' : 'Purchase Invoice No.'}</div>
                  <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                    <strong className="erp-mono">{documentNo}</strong>
                    <StatusBadge status={statusLabel} tone={statusLabel === 'PAID' ? 'success' : statusLabel === 'PARTIAL' ? 'warning' : 'danger'} />
                  </div>
                </div>
                <div>
                  <div className="erp-fg-purple font-bold">{isSale ? 'Customer' : 'Supplier'}</div>
                  <div className="font-semibold mt-0.5">{partyName}</div>
                  {partyPhone ? <div className="erp-fg-neutral">{partyPhone}</div> : null}
                  {partyEmail ? <div className="erp-fg-neutral">{partyEmail}</div> : null}
                </div>
                <div>
                  <div className="erp-fg-info font-bold">Invoice Date</div>
                  <div className="font-semibold mt-0.5">{formatBusinessDate(invoiceDate)}</div>
                </div>
                <div>
                  <div className="erp-fg-orange font-bold">Due Date</div>
                  <div className="font-semibold mt-0.5">{formatBusinessDate(dueDate)}</div>
                </div>
                <div>
                  <div className="erp-fg-success font-bold">Total Amount</div>
                  <div className="text-sm font-extrabold erp-mono erp-fg-success mt-0.5">{formatInr(effTotal)}</div>
                </div>
              </div>

              {liveDue > 0.009 ? (
                <form className="erp-card p-4 space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); payMut.mutate(); }}>
                  <div className="font-bold text-sm erp-fg-primary">{isSale ? 'Record New Payment' : 'Record Supplier Payment'}</div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <FormField label="Payment Date" icon="calendar" required htmlFor="pr-date">
                      <ErpDatePicker id="pr-date" value={payDate} onChange={setPayDate} />
                    </FormField>
                    <FormField label="Payment Mode" icon="payment" required htmlFor="pr-mode">
                      <ErpSelect id="pr-mode" value={mode} onChange={(e) => setMode(e.target.value)}>
                        <option value="">{modesQ.isLoading ? 'Loading modes...' : 'Select Mode...'}</option>
                        {modeOptions.map((m) => <option key={m} value={m}>{m}</option>)}
                      </ErpSelect>
                    </FormField>
                    <FormField label={isSale ? 'Reference No.' : 'Reference / UTR / Cheque No.'} icon="tag" htmlFor="pr-ref">
                      <ErpInput id="pr-ref" value={ref} onChange={(e) => setRef(e.target.value)} />
                    </FormField>
                    <FormField label={isSale ? 'Received From' : 'Paid To'} icon="customer" required htmlFor="pr-from">
                      <ErpInput id="pr-from" value={receivedFrom} onChange={(e) => setReceivedFrom(e.target.value)} />
                    </FormField>
                    <FormField label="Bank Account" icon="bank" required={bankRequired} htmlFor="pr-bank">
                      <ErpSelect id="pr-bank" value={bankAccount} disabled={isCashMode} onChange={(e) => setBankAccount(e.target.value)}>
                        <option value="">{isCashMode ? 'N/A (Cash Mode)' : bankLookupsQ.isLoading ? 'Loading accounts...' : 'Select Bank Account...'}</option>
                        {bankOptions.map((label) => <option key={label} value={label}>{label}</option>)}
                      </ErpSelect>
                    </FormField>
                    <FormField label={isSale ? 'Amount Received' : 'Amount Paid'} icon="amount" required htmlFor="pr-amt">
                      <ErpInput
                        id="pr-amt"
                        type="number"
                        step="0.01"
                        min="0.01"
                        max={liveDue > 0 ? liveDue.toFixed(2) : undefined}
                        value={amount}
                        onChange={(e) => {
                          const v = e.target.value;
                          setAmount(v);
                          setPaymentType(Number(v) >= liveDue - 0.009 && liveDue > 0 ? 'FULL' : 'PARTIAL');
                        }}
                      />
                    </FormField>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap gap-2">
                      <ErpButton
                        size="sm"
                        roleVariant={paymentType === 'FULL' ? 'primary' : 'ghost'}
                        onClick={() => {
                          setPaymentType('FULL');
                          if (liveDue > 0) setAmount(liveDue.toFixed(2));
                        }}
                      >
                        FULL PAYMENT
                      </ErpButton>
                      <ErpButton size="sm" roleVariant={paymentType === 'PARTIAL' ? 'primary' : 'ghost'} onClick={() => setPaymentType('PARTIAL')}>
                        PARTIAL PAYMENT
                      </ErpButton>
                    </div>
                    <div className="text-right">
                      <div className="erp-fg-neutral">Balance After Payment</div>
                      <strong className="erp-mono erp-fg-warning text-sm">{formatInr(balanceAfter)}</strong>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-end gap-3">
                    <div className="flex-1 min-w-56">
                      <FormField label="Notes" icon="edit" htmlFor="pr-notes">
                        <ErpTextarea id="pr-notes" rows={2} placeholder={isSale ? 'Payment notes (optional)' : 'Supplier payment notes (optional)'} value={notes} onChange={(e) => setNotes(e.target.value)} />
                      </FormField>
                    </div>
                    <div className="flex gap-2 pb-0.5">
                      <ErpButton size="sm" roleVariant="secondary" onClick={() => resetForm(liveDue)}>Reset</ErpButton>
                      <ErpButton type="submit" size="sm" roleVariant="save" icon="save" disabled={payMut.isPending || !canRecordPayment}>
                        {payMut.isPending ? 'Saving...' : 'Save Payment'}
                      </ErpButton>
                    </div>
                  </div>
                </form>
              ) : (
                <div className="erp-card p-3 erp-tone-success font-bold">
                  This {isSale ? 'invoice' : 'purchase bill'} is fully paid ({formatInr(effTotal)}).
                </div>
              )}
            </div>

            <div className="space-y-3">
              <div className="erp-card p-4 space-y-2.5">
                <div className="font-bold text-sm">{isSale ? 'Invoice Summary' : 'Purchase Summary'}</div>
                <div className="flex justify-between"><span className="erp-fg-neutral">Total Amount</span><strong className="erp-mono">{formatInr(effTotal)}</strong></div>
                <div className="flex justify-between"><span className="erp-fg-success font-semibold">Paid Amount</span><strong className="erp-mono erp-fg-success">{formatInr(livePaid)}</strong></div>
                <div className="flex justify-between"><span className="erp-fg-danger font-semibold">Balance Amount</span><strong className="erp-mono erp-fg-danger">{formatInr(liveDue)}</strong></div>
                <ErpProgressBar percent={paidPct} />
                <div className="text-center font-bold erp-fg-primary">{paidPct}% Paid</div>
                <div className="flex flex-wrap justify-center gap-1.5 pt-1">
                  <StatusBadge status={`Email: ${emailSent ? 'SENT' : 'PENDING'}`} tone={emailSent ? 'success' : 'neutral'} />
                  <StatusBadge status={`WA: ${whatsappSent ? 'SENT' : 'PENDING'}`} tone={whatsappSent ? 'success' : 'neutral'} />
                </div>
              </div>

              <div className="erp-card p-4 space-y-2">
                <div className="font-bold text-sm">{isSale ? 'Attach Receipt / Bank Proof' : 'Attach Payment / Bank Proof'}</div>
                <div
                  className={`erp-card p-3 text-center space-y-2 ${dragActive ? 'erp-tone-primary' : ''}`}
                  onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={handleDrop}
                >
                  <div className="erp-fg-neutral">Drag &amp; drop proof here</div>
                  <div className="flex flex-wrap justify-center gap-1.5">
                    <ErpFileButton
                      size="sm"
                      roleVariant="secondary"
                      icon="attachment"
                      label="Add / Replace"
                      accept=".pdf,.png,.jpg,.jpeg"
                      onFile={(file) => acceptProofFile(file)}
                    />
                    <ErpButton
                      size="sm"
                      roleVariant="secondary"
                      icon="view"
                      disabled={!proofFile}
                      onClick={() => {
                        if (!proofFile) return;
                        const url = URL.createObjectURL(proofFile);
                        window.open(url, '_blank', 'noopener');
                        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
                      }}
                    >
                      Preview
                    </ErpButton>
                    <ErpButton size="sm" roleVariant="delete" icon="delete" disabled={!proofFile} onClick={() => setProofFile(null)}>Remove</ErpButton>
                  </div>
                  <div className="font-semibold break-all">{proofFile ? proofFile.name : 'No file selected'}</div>
                  <div className="erp-fg-neutral">JPG, PNG or PDF • Maximum 5 MB</div>
                </div>
              </div>
            </div>
          </div>

          <div className="erp-card p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <strong className="text-sm">{isSale ? 'Payment History' : 'Purchase Payment History'}</strong>
                <StatusBadge status={`${historyRows.length} ${historyRows.length === 1 ? 'Payment' : 'Payments'}`} tone="info" />
              </div>
              {!isSale ? (
                <span className="erp-fg-neutral">Bank Statement matches appear here automatically and remain protected from direct editing.</span>
              ) : null}
            </div>
            <PaymentHistoryList
              payments={historyRows}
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
      {previewDocOpen ? <OfficialDocPreviewModal open type={documentType} docNumber={documentNo} onClose={() => setPreviewDocOpen(false)} /> : null}
      {postSavePayment && postTransmitOpen ? (
        <PaymentTransmissionModal
          open
          documentType={documentType}
          documentNo={documentNo}
          payment={postSavePayment}
          partyName={partyName}
          partyEmail={partyEmail}
          partyPhone={partyPhone}
          onClose={() => { setPostTransmitOpen(false); setPostSavePayment(null); }}
          onCompleted={() => { void historyQ.refetch(); }}
        />
      ) : null}
    </>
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
  const isSale = documentType === 'SALE';
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { state: settings } = useSettings();
  const { hasPermission, allowedSubSection, isAdmin } = useAuth();
  const { openDeepLink } = useDeepLink();
  const canEdit = isAdmin || hasPermission(isSale ? 'SALES.EDIT' : 'PURCHASE.EDIT');
  const canEmail = isAdmin || hasPermission(isSale ? 'SALES.EMAIL' : 'PURCHASE.EMAIL') || allowedSubSection(isSale ? 'SALES' : 'PURCHASE', 'EMAIL') || hasPermission('COMMUNICATION.CREATE');
  const canWhatsapp = isAdmin || hasPermission(isSale ? 'SALES.WHATSAPP' : 'PURCHASE.WHATSAPP') || allowedSubSection(isSale ? 'SALES' : 'PURCHASE', 'WHATSAPP') || canEmail;

  const modesQ = useLookupValues('PAYMENT_MODE');
  const bankLookupsQ = useQuery({
    queryKey: ['master', 'lookups', 'BANK_ACCOUNT'],
    queryFn: async ({ signal }) =>
      (await apiRequest<MasterLookupItem[]>('/api/master/lookups/by-category-code?code=BANK_ACCOUNT', { signal })).data ?? [],
  });
  const bankOptions = useMemo(
    () =>
      (bankLookupsQ.data ?? [])
        .filter((b) => b.active !== false && b.lookupValue?.trim())
        .map((b) => (b.description?.trim() ? `${b.lookupValue.trim()} - ${b.description.trim()}` : b.lookupValue.trim())),
    [bankLookupsQ.data]
  );

  const [editing, setEditing] = useState<PaymentRowDto | null>(null);
  const [confirmRemoveProof, setConfirmRemoveProof] = useState<PaymentRowDto | null>(null);
  const [postingDoc, setPostingDoc] = useState<{ type: string; no: string } | null>(null);
  const [transmitCtx, setTransmitCtx] = useState<{ payment: PaymentRowDto; email: boolean; wa: boolean } | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editMode, setEditMode] = useState('');
  const [editRef, setEditRef] = useState('');
  const [editBank, setEditBank] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editProofFile, setEditProofFile] = useState<File | null>(null);

  const updateMut = useMutation({
    mutationFn: async () => {
      if (!editing) return;
      const amt = Number(editAmount);
      if (!Number.isFinite(amt) || amt <= 0) throw new Error('Payment amount must be greater than 0.');
      const editIsCash = editMode.trim().toLowerCase().includes('cash');
      if (!editIsCash && !editBank.trim()) throw new Error('Select a Bank Account for non-cash payment modes.');
      const res = await apiRequest(`/api/support/payments/${editing.id}`, {
        method: 'PUT',
        body: {
          date: editDate,
          amount: amt,
          mode: editMode,
          reference: editRef.trim(),
          notes: editNotes.trim(),
          receivedFrom: editing.receivedFrom ?? '',
          expectedRowVersion: editing.rowVersion ?? 0,
          bankAccount: editBank.trim() || undefined,
        },
      });
      let proofWarn: string | undefined;
      if (editProofFile && !res?.staged) {
        try {
          await uploadBinary(`/api/support/payments/${editing.id}/attachment-file`, editProofFile, editProofFile.name, editing.rowVersion ?? 0, undefined, 'PUT');
        } catch (err) {
          proofWarn = `Payment saved, but proof upload failed: ${err instanceof Error ? err.message : 'Error'}`;
        }
      }
      return { res, proofWarn };
    },
    onSuccess: (out) => {
      const staged = out?.res?.staged;
      pushToast({
        tone: staged || out?.proofWarn ? 'warning' : 'success',
        title: staged ? 'Sent for Maker/Checker Approval' : out?.proofWarn ? 'Payment Updated (Proof Warning)' : 'Payment Updated',
        body: out?.proofWarn ?? staged?.userMessage,
      });
      setEditing(null);
      setEditProofFile(null);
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
      setConfirmRemoveProof(null);
      pushToast({ tone: res.staged ? 'warning' : 'success', title: res.staged ? 'Sent for Maker/Checker Approval' : 'Proof Removed', body: res.staged?.userMessage });
      void qc.invalidateQueries({ queryKey: ['support', 'payments'] });
      onRefresh?.();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Remove Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const openProof = async (p: PaymentRowDto) => {
    try {
      const res = await fetchAuthenticatedBlob(`/api/support/payments/${p.id}/attachment-file`, p.attachment || 'proof');
      window.open(res.blobUrl, '_blank', 'noopener');
      window.setTimeout(() => URL.revokeObjectURL(res.blobUrl), 60_000);
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Attachment Failed', body: err instanceof Error ? err.message : 'Error' });
    }
  };

  const buildEmailCopy = (p: PaymentRowDto) => {
    const subject = isSale
      ? `Payment Receipt ${p.paymentReference ?? ''} — ${settings.companyName}`
      : `Payment Remittance Advice ${p.paymentReference ?? ''} — ${settings.companyName}`;
    const body = isSale
      ? `Dear ${partyName || p.receivedFrom || 'Customer'},\n\nWe acknowledge receipt of ${formatInr(p.amount ?? 0)} on ${formatBusinessDate(p.date)} via ${p.mode ?? 'Payment'} (Ref: ${p.reference || '—'}) against ${documentNo}.\n\nRegards,\n${settings.companyName}`
      : `Dear ${partyName || p.receivedFrom || 'Supplier'},\n\nWe confirm remittance of ${formatInr(p.amount ?? 0)} on ${formatBusinessDate(p.date)} via ${p.mode ?? 'Payment'} (Ref: ${p.reference || '—'}) against Purchase Bill ${documentNo}.\n\nRegards,\n${settings.companyName}`;
    return { subject, body };
  };

  const previewPaymentEmailHtml = (p: PaymentRowDto) => {
    const { subject, body } = buildEmailCopy(p);
    const html = buildExecutiveEmailHtml({
      companyName: settings.companyName,
      entityType: isSale ? 'PAYMENT RECEIPT' : 'REMITTANCE ADVICE',
      referenceNo: p.paymentReference ?? documentNo,
      recipient: partyEmail || 'party@example.com',
      subject,
      body,
      formatMode: 'HTML',
    });
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    window.open(url, '_blank', 'noopener');
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  const columns = useMemo<ColumnDef<PaymentRowDto>[]>(
    () => [
      ...(!isSale ? [{ accessorKey: 'date', header: 'Payment Date', cell: ({ row }: { row: { original: PaymentRowDto } }) => formatBusinessDate(row.original.date) }] : []),
      { accessorKey: 'mode', header: 'Payment Mode', cell: ({ row }) => <StatusBadge status={row.original.mode || 'PAYMENT'} tone="info" /> },
      {
        accessorKey: 'reference',
        header: 'Reference No.',
        cell: ({ row }) => {
          const p = row.original;
          const refText = p.reference || p.paymentReference || `PAY-${p.id}`;
          const isBank = (p.paymentType ?? '').toUpperCase() === 'BANK_RECONCILIATION';
          return (
            <ErpButton
              size="sm"
              roleVariant="ghost"
              icon="link"
              onClick={() => {
                if (isBank && (p.statementReference || refText)) {
                  openDeepLink({ moduleKey: 'BANK_STATEMENT', reference: p.statementReference || refText, source: 'Payment History' });
                } else {
                  openDeepLink({
                    moduleKey: isSale ? 'PAYMENT_RECEIPT' : 'PURCHASE_PAYMENT',
                    reference: p.paymentReference || refText,
                    action: 'PAYMENT',
                    source: 'Payment History',
                  });
                }
              }}
            >
              <span className="erp-mono erp-fg-primary font-bold">{refText}</span>
            </ErpButton>
          );
        },
      },
      { accessorKey: 'receivedFrom', header: isSale ? 'Received From' : 'Paid To', cell: ({ row }) => row.original.receivedFrom || partyName || '—' },
      { accessorKey: 'amount', header: 'Amount (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-success font-bold">{formatInr(row.original.amount ?? 0)}</span>, meta: { align: 'right' } },
      {
        id: 'status',
        header: 'Status',
        cell: ({ row }) => {
          const isBank = (row.original.paymentType ?? '').toUpperCase() === 'BANK_RECONCILIATION';
          return <StatusBadge status={isBank ? 'BANK MATCHED' : 'RECORDED'} tone={isBank ? 'indigo' : 'success'} />;
        },
        meta: { align: 'center' },
      },
      {
        id: 'emailStatus',
        header: 'Email Status',
        cell: ({ row }) => {
          const st = (row.original.emailStatus ?? '').toUpperCase();
          return <StatusBadge status={st || 'PENDING'} tone={st === 'SENT' ? 'success' : st === 'FAILED' ? 'danger' : 'neutral'} />;
        },
        meta: { align: 'center' },
      },
      {
        id: 'whatsappStatus',
        header: 'WhatsApp Status',
        cell: ({ row }) => {
          const st = (row.original.whatsappStatus ?? '').toUpperCase();
          return <StatusBadge status={st || 'PENDING'} tone={st === 'SENT' ? 'success' : st === 'FAILED' ? 'danger' : 'neutral'} />;
        },
        meta: { align: 'center' },
      },
      { accessorKey: 'notes', header: 'Notes', cell: ({ row }) => row.original.notes || '—' },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => {
          const p = row.original;
          const noProof = !p.attachment;
          const isBank = (p.paymentType ?? '').toUpperCase() === 'BANK_RECONCILIATION';
          const emailSent = (p.emailStatus ?? '').toUpperCase() === 'SENT';
          const waSent = (p.whatsappStatus ?? '').toUpperCase() === 'SENT';
          const items: ActionMenuItem[] = [
            ...(canEdit ? [{ id: 'edit', label: 'Edit Payment', icon: 'edit' as const, disabled: isBank, onSelect: () => {
              setEditing(p);
              setEditDate(p.date ?? '');
              setEditAmount(String(p.amount ?? 0));
              setEditMode(p.mode ?? '');
              setEditRef(p.reference ?? '');
              setEditBank(p.bankAccount ?? '');
              setEditNotes(p.notes ?? '');
            } }] : []),
            { id: 'viewProof', label: 'View Proof', icon: 'attachment', disabled: noProof, onSelect: () => void openProof(p) },
            { id: 'rmProof', label: 'Remove Proof', icon: 'delete', disabled: noProof || isBank, onSelect: () => setConfirmRemoveProof(p) },
            ...(canEmail && canWhatsapp ? [{ id: 'both', label: 'Transmit Advice (Email & WhatsApp)', icon: 'send' as const, dividerBefore: true, onSelect: () => setTransmitCtx({ payment: p, email: true, wa: true }) }] : []),
            ...(canEmail ? [{ id: 'email', label: isSale ? (emailSent ? 'Resend Payment Receipt Email' : 'Send Payment Receipt Email') : (emailSent ? 'Resend Remittance Advice' : 'Send Remittance Advice'), icon: 'email' as const, onSelect: () => setTransmitCtx({ payment: p, email: true, wa: false }) }] : []),
            ...(canWhatsapp ? [{ id: 'wa', label: isSale ? (waSent ? 'Resend WhatsApp Receipt' : 'Send WhatsApp Receipt') : (waSent ? 'Resend WhatsApp Remittance' : 'Send WhatsApp Remittance'), icon: 'whatsapp' as const, onSelect: () => setTransmitCtx({ payment: p, email: false, wa: true }) }] : []),
            { id: 'previewHtml', label: 'Preview Payment Email HTML', icon: 'view', onSelect: () => previewPaymentEmailHtml(p) },
            { id: 'gl', label: 'GL Flow', icon: 'ledger', dividerBefore: true, onSelect: () => setPostingDoc({ type: isSale ? 'PAYMENT_RECEIPT' : 'PURCHASE_PAYMENT', no: p.paymentReference ?? String(p.id) }) },
          ];
          return <ActionMenu items={items} />;
        },
        meta: { align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isSale, canEdit, canEmail, canWhatsapp, partyName, partyEmail, settings.companyName]
  );

  return (
    <div className="space-y-2">
      <ErpDataTable
        data={payments}
        columns={columns}
        unitLabel="payments"
        onRowClick={(p) => {
          const refText = p.paymentReference || p.reference || `PAY-${p.id}`;
          const isBank = (p.paymentType ?? '').toUpperCase() === 'BANK_RECONCILIATION';
          if (isBank && p.statementReference) {
            openDeepLink({ moduleKey: 'BANK_STATEMENT', reference: p.statementReference, source: 'Payment History' });
          } else {
            openDeepLink({
              moduleKey: isSale ? 'PAYMENT_RECEIPT' : 'PURCHASE_PAYMENT',
              reference: refText,
              action: 'PAYMENT',
              source: 'Payment History',
            });
          }
        }}
        emptyMessage="No payments recorded yet."
      />

      <ModalFrame open={Boolean(editing)} title={`Edit Payment — ${editing?.paymentReference ?? ''}`} icon="edit" onClose={() => { setEditing(null); setEditProofFile(null); }}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); updateMut.mutate(); }}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Date" required htmlFor="ep-dt"><ErpDatePicker id="ep-dt" value={editDate} onChange={setEditDate} /></FormField>
            <FormField label="Amount (₹)" required htmlFor="ep-amt"><ErpInput id="ep-amt" type="number" step="0.01" value={editAmount} onChange={(e) => setEditAmount(e.target.value)} /></FormField>
            <FormField label="Mode" required htmlFor="ep-md">
              <ErpSelect id="ep-md" value={editMode} onChange={(e) => setEditMode(e.target.value)}>
                {(modesQ.data ?? (editMode ? [editMode] : [])).map((m) => <option key={m} value={m}>{m}</option>)}
              </ErpSelect>
            </FormField>
            <FormField label="Bank Account" htmlFor="ep-bk">
              <ErpSelect id="ep-bk" value={editBank} onChange={(e) => setEditBank(e.target.value)}>
                <option value="">Select Bank Account...</option>
                {editBank && !bankOptions.includes(editBank) ? <option value={editBank}>{editBank}</option> : null}
                {bankOptions.map((b) => <option key={b} value={b}>{b}</option>)}
              </ErpSelect>
            </FormField>
          </div>
          <FormField label="Reference / UTR" htmlFor="ep-ref"><ErpInput id="ep-ref" value={editRef} onChange={(e) => setEditRef(e.target.value)} /></FormField>
          <FormField label="Notes" htmlFor="ep-nt"><ErpTextarea id="ep-nt" rows={2} value={editNotes} onChange={(e) => setEditNotes(e.target.value)} /></FormField>
          <FormField label="Replace / Upload Proof (JPG, PNG, PDF ≤ 5 MB)" icon="attachment" htmlFor="ep-proof">
            <div className="flex flex-wrap items-center gap-2">
              <ErpInput
                id="ep-proof"
                type="file"
                accept=".pdf,.png,.jpg,.jpeg"
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  if (!f) { setEditProofFile(null); return; }
                  if (!ALLOWED_PROOF_EXT.test(f.name)) {
                    pushToast({ tone: 'warning', title: 'Invalid File Type', body: 'Only JPG, PNG, or PDF allowed.' });
                    return;
                  }
                  if (f.size > MAX_PROOF_BYTES) {
                    pushToast({ tone: 'warning', title: 'File Too Large', body: 'Maximum proof size is 5 MB.' });
                    return;
                  }
                  setEditProofFile(f);
                }}
              />
              {editProofFile ? (
                <ErpButton size="sm" roleVariant="secondary" icon="view" onClick={() => window.open(URL.createObjectURL(editProofFile), '_blank', 'noopener')}>
                  Preview
                </ErpButton>
              ) : editing?.attachment ? (
                <ErpButton size="sm" roleVariant="secondary" icon="attachment" onClick={() => { if (editing) void openProof(editing); }}>
                  Current Proof
                </ErpButton>
              ) : null}
              {editProofFile ? <ErpButton size="sm" roleVariant="delete" icon="delete" onClick={() => setEditProofFile(null)}>Clear</ErpButton> : null}
            </div>
          </FormField>
          {editing && Number.isFinite(Number(editAmount)) && Math.abs(Number(editAmount) - Number(editing.amount ?? 0)) > 0.009 ? (
            <div className="erp-card p-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
              <span>Old: <strong className="erp-mono">{formatInr(editing.amount ?? 0)}</strong></span>
              <span>New: <strong className="erp-mono erp-fg-primary">{formatInr(Number(editAmount))}</strong></span>
              <span>Diff: <strong className={`erp-mono ${Number(editAmount) - Number(editing.amount ?? 0) >= 0 ? 'erp-fg-success' : 'erp-fg-danger'}`}>{formatInr(Number(editAmount) - Number(editing.amount ?? 0))}</strong></span>
            </div>
          ) : null}
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => { setEditing(null); setEditProofFile(null); }}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" disabled={updateMut.isPending}>Save Changes</ErpButton>
          </div>
        </form>
      </ModalFrame>

      <ModalFrame open={Boolean(confirmRemoveProof)} title="Remove Payment Proof" icon="warning" onClose={() => setConfirmRemoveProof(null)}>
        <div className="space-y-3 text-xs">
          <p className="m-0">Remove attached proof document for payment <strong>{confirmRemoveProof?.paymentReference ?? `PAY-${confirmRemoveProof?.id ?? ''}`}</strong>?</p>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setConfirmRemoveProof(null)}>Cancel</ErpButton>
            <ErpButton roleVariant="delete" disabled={removeProofMut.isPending} onClick={() => { if (confirmRemoveProof) removeProofMut.mutate(confirmRemoveProof.id); }}>Remove Proof</ErpButton>
          </div>
        </div>
      </ModalFrame>

      {postingDoc ? <PostingFlowModal open docType={postingDoc.type} docNo={postingDoc.no} onClose={() => setPostingDoc(null)} /> : null}
      {transmitCtx ? (
        <PaymentTransmissionModal
          open
          documentType={documentType}
          documentNo={documentNo}
          payment={transmitCtx.payment}
          partyName={partyName}
          partyEmail={partyEmail}
          partyPhone={partyPhone}
          initialEmailEnabled={transmitCtx.email}
          initialWhatsappEnabled={transmitCtx.wa}
          onClose={() => setTransmitCtx(null)}
          onCompleted={() => {
            void qc.invalidateQueries({ queryKey: ['support', 'payments'] });
            onRefresh?.();
          }}
        />
      ) : null}
    </div>
  );
}

function isPhysicalStockReturn(reason: string): boolean {
  if (!reason.trim()) return true;
  const r = reason.trim().toUpperCase();
  if (r.includes('RATE DIFF') || r.includes('PRICE') || r.includes('OVER BILL') || r.includes('TAX RATE')) return false;
  if (r.includes('DISCOUNT') || r.includes('REBATE') || r.includes('INCENTIVE') || r.includes('GOODWILL')) return false;
  if (r.includes('COMMERCIAL')) return false;
  return true;
}

function isCommercialRebate(reason: string): boolean {
  if (!reason.trim()) return false;
  const r = reason.trim().toUpperCase();
  return r.includes('COMMERCIAL') || r.includes('DISCOUNT') || r.includes('REBATE') || r.includes('INCENTIVE') || r.includes('GOODWILL');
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

  // Desktop ReturnEditorService.java:436-455 lookup fallback chain
  const primaryReasonsQ = useLookupValues(isPurchase ? 'PURCHASE_RETURN_REASON' : 'SALES_RETURN_REASON');
  const secondaryReasonsQ = useLookupValues(isPurchase ? 'DEBIT_NOTE_REASON' : 'CREDIT_NOTE_REASON');
  const tertiaryReasonsQ = useLookupValues('RETURN_REASON');
  const reasonOptions = useMemo(() => {
    if (primaryReasonsQ.data?.length) return primaryReasonsQ.data;
    if (secondaryReasonsQ.data?.length) return secondaryReasonsQ.data;
    if (!isPurchase && tertiaryReasonsQ.data?.length) return tertiaryReasonsQ.data;
    return [];
  }, [primaryReasonsQ.data, secondaryReasonsQ.data, tertiaryReasonsQ.data, isPurchase]);

  const [returnDate, setReturnDate] = useState(() => todayBusinessIso());
  const [selectedMap, setSelectedMap] = useState<Record<number, boolean>>({});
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

  // Fetch original invoice/purchase header to derive retainedExtraCharges (Freight / Packing) automatically
  const originDocQ = useQuery({
    queryKey: ['returns', 'origin-doc', returnType, invoiceNo],
    enabled: open && Boolean(invoiceNo),
    queryFn: async ({ signal }) => {
      const path = isPurchase
        ? `/api/operations/purchases/by-invoice?invoiceNo=${encodeURIComponent(invoiceNo)}`
        : `/api/operations/sales/by-invoice?invoiceNo=${encodeURIComponent(invoiceNo)}`;
      return (await apiRequest<{ totalAmount?: number; customer?: { name?: string }; supplier?: { name?: string } }>(path, { signal })).data;
    },
  });

  useEffect(() => {
    if (!open) return;
    setSelectedMap({});
    setQtyMap({});
    setReasonMap({});
    setReturnDate(todayBusinessIso());
  }, [open, invoiceNo]);

  const lines = linesQ.data ?? [];
  const originPartyName = isPurchase ? originDocQ.data?.supplier?.name : originDocQ.data?.customer?.name;

  const lineAvail = (l: ReturnableLineDto) => Math.max(0, Number(l.quantity ?? 0) - Number(l.returnedQuantity ?? 0));
  const lineUnitAmount = (l: ReturnableLineDto) =>
    Number(l.quantity ?? 0) > 0 ? Number(l.lineTotal ?? 0) / Number(l.quantity) : Number(l.rate ?? 0);

  const retainedExtraCharges = useMemo(() => {
    const docTotal = Number(originDocQ.data?.totalAmount ?? 0);
    if (!docTotal || lines.length === 0) return 0;
    const itemsSum = lines.reduce((sum, l) => sum + Number(l.lineTotal ?? 0), 0);
    return Math.max(0, docTotal - itemsSum);
  }, [originDocQ.data?.totalAmount, lines]);

  const selectedLines = lines.filter((l) => selectedMap[l.sourceLineId]);
  const estimatedTotal = selectedLines.reduce((sum, l) => {
    const q = Number(qtyMap[l.sourceLineId] ?? '0');
    return sum + (Number.isFinite(q) && q > 0 ? q * lineUnitAmount(l) : 0);
  }, 0);

  const allAvailableIds = lines.filter((l) => lineAvail(l) > 0.0001).map((l) => l.sourceLineId);
  const allAvailableSelected = allAvailableIds.length > 0 && allAvailableIds.every((id) => selectedMap[id]);

  const toggleSelectAllAvailable = (checked: boolean) => {
    const nextSel: Record<number, boolean> = {};
    const nextQty: Record<number, string> = { ...qtyMap };
    const nextReason: Record<number, string> = { ...reasonMap };
    for (const l of lines) {
      const av = lineAvail(l);
      if (av <= 0.0001) continue;
      nextSel[l.sourceLineId] = checked;
      if (checked) {
        if (!nextQty[l.sourceLineId] || Number(nextQty[l.sourceLineId]) <= 0) {
          nextQty[l.sourceLineId] = String(av);
        }
        if (!nextReason[l.sourceLineId] && reasonOptions[0]) {
          nextReason[l.sourceLineId] = reasonOptions[0];
        }
      }
    }
    setSelectedMap(nextSel);
    setQtyMap(nextQty);
    setReasonMap(nextReason);
  };

  // Live Posting Profile strip matching ReturnEditorService.java:181-199
  const postingProfile = useMemo(() => {
    if (selectedLines.length === 0) {
      return {
        tone: 'info' as const,
        label: 'SELECT ITEMS TO PREVIEW POSTING',
        detail: 'Select items and reasons to see real-time GL double-entry, inventory movement, and GST impact.',
      };
    }
    const anyRebate = selectedLines.some((l) => isCommercialRebate(reasonMap[l.sourceLineId] ?? ''));
    const anyPhysical = selectedLines.some((l) => isPhysicalStockReturn(reasonMap[l.sourceLineId] ?? ''));
    if (anyRebate) {
      return {
        tone: 'warning' as const,
        label: 'COMMERCIAL REBATE (CGST SEC 15(3)(b))',
        detail: 'ZERO Inventory Movement (Stock unaffected) • Dr Discount Allowed / Cr Debtors • Zero GST Reversal',
      };
    }
    if (!anyPhysical) {
      return {
        tone: 'purple' as const,
        label: 'RATE DIFFERENCE / PRICE ADJUSTMENT',
        detail: `ZERO Inventory Movement (Stock unaffected) • Reverses Revenue & Output GST • Statutory ${isPurchase ? 'Debit' : 'Credit'} Note`,
      };
    }
    return {
      tone: 'success' as const,
      label: 'PHYSICAL GOODS RESTOCK PROFILE',
      detail: `Inventory ${isPurchase ? 'Outward Dispatch' : 'Inward Restock at FIFO Valuation'} • Reverses Revenue & GST • Statutory ${isPurchase ? 'Debit Note (GSTR-3B 4B(2))' : 'Credit Note (GSTR-1 Table 9B)'}`,
    };
  }, [selectedLines, reasonMap, isPurchase]);

  const createMut = useMutation({
    mutationFn: async () => {
      const payloadLines: { code: string; sourceLineId: number; quantity: number; amount: number; reason: string }[] = [];
      for (const l of selectedLines) {
        const q = Number(qtyMap[l.sourceLineId] ?? '0');
        const avail = lineAvail(l);
        if (!Number.isFinite(q) || q <= 0) {
          throw new Error(`Enter a valid return quantity > 0 for ${l.description ?? l.code}.`);
        }
        if (q > avail + 0.0001) {
          throw new Error(`Return qty for ${l.description ?? l.code} exceeds available (${avail}).`);
        }
        const reason = (reasonMap[l.sourceLineId] ?? '').trim();
        if (!reason) {
          throw new Error(`Enter a return reason for ${l.description ?? l.code}.`);
        }
        payloadLines.push({
          code: l.code ?? '',
          sourceLineId: l.sourceLineId,
          quantity: q,
          amount: Number((q * lineUnitAmount(l)).toFixed(2)),
          reason,
        });
      }
      if (payloadLines.length === 0) throw new Error('Select at least one return line and enter quantity > 0.');
      return apiRequest<{ returnNo?: string }>('/api/returns', {
        method: 'POST',
        body: { type: returnType, invoiceNo, partyId, returnDate, lines: payloadLines },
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

  // 11-column editable table matching ReturnEditorService.java 1:1
  const columns = useMemo<ColumnDef<ReturnableLineDto & { id: number }>[]>(
    () => [
      {
        id: 'select',
        header: 'Sel',
        cell: ({ row }) => {
          const l = row.original;
          const avail = lineAvail(l);
          const checked = Boolean(selectedMap[l.sourceLineId]);
          return (
            <ErpButton
              size="sm"
              roleVariant={checked ? 'primary' : 'ghost'}
              disabled={avail <= 0.0001}
              icon={checked ? 'approve' : undefined}
              onClick={() => {
                const next = !checked;
                setSelectedMap((p) => ({ ...p, [l.sourceLineId]: next }));
                if (next && (!qtyMap[l.sourceLineId] || Number(qtyMap[l.sourceLineId]) <= 0)) {
                  setQtyMap((p) => ({ ...p, [l.sourceLineId]: String(avail) }));
                }
                if (next && !reasonMap[l.sourceLineId] && reasonOptions[0]) {
                  setReasonMap((p) => ({ ...p, [l.sourceLineId]: reasonOptions[0] ?? '' }));
                }
              }}
            >
              {checked ? 'Yes' : 'No'}
            </ErpButton>
          );
        },
        meta: { align: 'center' },
      },
      { accessorKey: 'code', header: 'Item Code', cell: ({ row }) => <span className="erp-mono font-bold erp-fg-primary">{row.original.code || '—'}</span> },
      { accessorKey: 'description', header: 'Item Name', cell: ({ row }) => row.original.description || '—' },
      { accessorKey: 'quantity', header: isPurchase ? 'Billed' : 'Invoiced', cell: ({ row }) => <span className="erp-mono">{row.original.quantity ?? 0}</span>, meta: { align: 'right' } },
      { accessorKey: 'returnedQuantity', header: 'Returned', cell: ({ row }) => <span className="erp-mono erp-fg-warning">{row.original.returnedQuantity ?? 0}</span>, meta: { align: 'right' } },
      { id: 'avail', header: 'Available', cell: ({ row }) => <span className="erp-mono erp-fg-success font-bold">{lineAvail(row.original)}</span>, meta: { align: 'right' } },
      {
        id: 'returnQty',
        header: 'Return Qty',
        cell: ({ row }) => {
          const l = row.original;
          const avail = lineAvail(l);
          return (
            <ErpInput
              aria-label={`Return Qty for ${l.code ?? l.sourceLineId}`}
              type="number"
              step="0.01"
              min="0"
              max={String(avail)}
              disabled={avail <= 0.0001}
              value={qtyMap[l.sourceLineId] ?? ''}
              onChange={(e) => {
                const v = e.target.value;
                setQtyMap((p) => ({ ...p, [l.sourceLineId]: v }));
                if (Number(v) > 0 && !selectedMap[l.sourceLineId]) {
                  setSelectedMap((p) => ({ ...p, [l.sourceLineId]: true }));
                }
              }}
            />
          );
        },
      },
      { accessorKey: 'rate', header: 'Rate (₹)', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.rate ?? 0)}</span>, meta: { align: 'right' } },
      { accessorKey: 'taxPercent', header: 'Tax %', cell: ({ row }) => <span className="erp-mono">{row.original.taxPercent ?? 0}%</span>, meta: { align: 'right' } },
      {
        id: 'retAmt',
        header: 'Return Amount',
        cell: ({ row }) => {
          const l = row.original;
          const q = Number(qtyMap[l.sourceLineId] ?? '0');
          const amt = Number.isFinite(q) && q > 0 ? q * lineUnitAmount(l) : 0;
          return <span className="erp-mono font-bold erp-fg-warning">{formatInr(amt)}</span>;
        },
        meta: { align: 'right' },
      },
      {
        id: 'reason',
        header: 'Reason *',
        cell: ({ row }) => {
          const l = row.original;
          const datalistId = `ret-reasons-${l.sourceLineId}`;
          return (
            <>
              <ErpInput
                aria-label={`Return reason for ${l.code ?? l.sourceLineId}`}
                list={reasonOptions.length > 0 ? datalistId : undefined}
                value={reasonMap[l.sourceLineId] ?? ''}
                placeholder="Select or type reason..."
                onChange={(e) => setReasonMap((p) => ({ ...p, [l.sourceLineId]: e.target.value }))}
              />
              {reasonOptions.length > 0 ? (
                <datalist id={datalistId}>
                  {reasonOptions.map((rsn) => <option key={rsn} value={rsn} />)}
                </datalist>
              ) : null}
            </>
          );
        },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedMap, qtyMap, reasonMap, reasonOptions, isPurchase]
  );

  return (
    <ModalFrame
      open={open}
      size="workspace"
      title={`Create ${isPurchase ? 'Purchase' : 'Sales'} Return — ${invoiceNo}`}
      subtitle="11-column line selector • Live GL / Inventory / GST posting profile preview"
      icon="return"
      onClose={onClose}
    >
      <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); createMut.mutate(); }}>
        {/* Metric Strip (1:1 ReturnEditorService.java:160-165) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
          <div className="erp-card p-2.5"><div className="erp-fg-neutral">Invoice</div><div className="erp-mono font-bold erp-fg-primary">{invoiceNo}</div></div>
          <div className="erp-card p-2.5"><div className="erp-fg-neutral">{isPurchase ? 'Supplier' : 'Customer'}</div><div className="font-semibold">{originPartyName || `#${partyId}`}</div></div>
          <div className="erp-card p-2.5">
            <FormField label="Return Date" icon="calendar" required htmlFor="cr-dt">
              <ErpDatePicker id="cr-dt" value={returnDate} onChange={setReturnDate} />
            </FormField>
          </div>
          <div className="erp-card p-2.5"><div className="erp-fg-neutral">Estimated Total</div><div className="erp-mono font-bold text-sm erp-fg-warning">{formatInr(estimatedTotal)}</div></div>
        </div>

        {/* Select All Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <ErpToggleSwitch
            checked={allAvailableSelected}
            onChange={toggleSelectAllAvailable}
            label="Select all available items"
            tone="primary"
          />
          <StatusBadge status={`${selectedLines.length} selected`} tone={selectedLines.length > 0 ? 'primary' : 'neutral'} />
        </div>

        {linesQ.isError ? <div className="erp-card p-3 erp-tone-danger text-xs">Failed to load returnable lines.</div> : null}

        <ErpDataTable
          data={lines.map((l) => ({ ...l, id: l.sourceLineId }))}
          columns={columns}
          isLoading={linesQ.isLoading}
          hideCsvButton
          emptyMessage={`No returnable ${isPurchase ? 'purchase' : 'invoice'} lines found.`}
        />

        {/* Live Posting Profile Strip */}
        <div className="erp-card p-2.5 flex flex-wrap items-center gap-2.5 text-xs">
          <StatusBadge status={postingProfile.label} tone={postingProfile.tone} />
          <span className="erp-fg-neutral">{postingProfile.detail}</span>
        </div>

        {/* Retained Extra Charges Notice */}
        {retainedExtraCharges > 0.01 ? (
          <div className="erp-card p-2.5 text-xs erp-fg-warning font-semibold">
            Note: This invoice includes {formatInr(retainedExtraCharges)} in additional charges (e.g. Freight / Packing). Item returns cover goods only; charges remain retained unless adjusted separately.
          </div>
        ) : null}

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="text-xs erp-fg-warning">Enter a reason for every selected return item.</span>
          <div className="flex gap-2">
            <ErpButton roleVariant="ghost" onClick={onClose}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" icon="return" disabled={createMut.isPending}>Create Return</ErpButton>
          </div>
        </div>
      </form>
    </ModalFrame>
  );
}
