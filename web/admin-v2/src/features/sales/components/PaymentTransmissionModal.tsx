import { useEffect, useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { ErpButton, ErpInput, ErpPillTab, ErpSelect, ErpTextarea, ErpToggleSwitch, FormField, StatusBadge } from '../../../components/erp/ErpControls';
import { RecipientChipInput } from '../../../components/erp/RecipientChipInput';
import { useToast } from '../../../components/erp/ToastProvider';
import { LiveOperationModal, ModalFrame } from '../../../components/erp/dialogs/ErpModals';
import { apiRequest, fetchAuthenticatedBlob } from '../../../core/api/httpClient';
import { useAuth } from '../../../core/auth/permissions';
import {
  fetchPartyCommPrefs,
  fetchSignatureAsset,
  logCommunicationAudit,
  mergeCsvUnique,
  validateEmailList,
  validateWhatsappList,
  type SignatureAsset,
} from '../../../core/comms/partyRecipients';
import {
  buildCompanyEmailBranding,
  buildExecutiveEmailHtml,
  resolveEmailTemplate,
  resolveEntitySenderProfiles,
  resolveWhatsappTemplate,
} from '../../../core/comms/templateEngine';
import { formatBusinessDate, formatInr } from '../../../core/clock/businessClock';
import { buildDocumentRenderUrl } from '../../../core/documents/officialDocs';
import { useSettings } from '../../../core/settings/settingsStore';
import type { PaymentRowDto } from '../../../core/api/salesTypes';

type TxTab = 'EMAIL' | 'WHATSAPP' | 'ATTACHMENT' | 'SIGNATURE';

/**
 * 1:1 Web port of Jasvi-Desktop PaymentTransmissionDialog.fxml + .java:
 * Unified dual-channel Email + WhatsApp payment confirmation / remittance advice dialog
 * with side-by-side channel cards, 4 dynamic tabs, live WhatsApp bubble preview,
 * signature card, PDF receipt preview, and proper SENT/FAILED status updates.
 */
export function PaymentTransmissionModal({
  open,
  documentType,
  documentNo,
  payment,
  partyName,
  partyEmail = '',
  partyPhone = '',
  initialEmailEnabled = true,
  initialWhatsappEnabled = true,
  onClose,
  onCompleted,
}: {
  open: boolean;
  documentType: 'SALE' | 'PURCHASE';
  documentNo: string;
  payment: PaymentRowDto;
  partyName: string;
  partyEmail?: string;
  partyPhone?: string;
  initialEmailEnabled?: boolean;
  initialWhatsappEnabled?: boolean;
  onClose: () => void;
  onCompleted?: () => void;
}) {
  const isSale = documentType === 'SALE';
  const tplKey = isSale ? 'payment' : 'purchase_remittance';
  const refNo = payment.paymentReference || documentNo;
  const { state: settings, getSetting, isFlagEnabled } = useSettings();
  const { session } = useAuth();
  const { pushToast } = useToast();
  const activityRoutingEnabled = isFlagEnabled('email.activityRouting.enabled', true);
  const emailFlagEnabled = isFlagEnabled('bank.paymentConfirmationEmail.enabled', true);
  const waFlagEnabled = isFlagEnabled('whatsapp.paymentConfirmation.enabled', true);

  const [sendEmail, setSendEmail] = useState(initialEmailEnabled && emailFlagEnabled);
  const [sendWa, setSendWa] = useState(initialWhatsappEnabled && waFlagEnabled);
  const [tab, setTab] = useState<TxTab>((initialEmailEnabled && emailFlagEnabled) ? 'EMAIL' : 'WHATSAPP');
  const [emailTo, setEmailTo] = useState(partyEmail);
  const [emailCc, setEmailCc] = useState('');
  const [emailBcc, setEmailBcc] = useState('');
  const [showCcBcc, setShowCcBcc] = useState(false);
  const [waTo, setWaTo] = useState(partyPhone);
  const [waCopy, setWaCopy] = useState('');
  const [showWaCopy, setShowWaCopy] = useState(false);
  const [senderEmail, setSenderEmail] = useState('');
  const [senderName, setSenderName] = useState('');
  const [subject, setSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');
  const [formatMode, setFormatMode] = useState<'HTML' | 'STANDARD'>('HTML');
  const [emailMode, setEmailMode] = useState<'EDIT' | 'PREVIEW'>('EDIT');
  const [waMessage, setWaMessage] = useState('');
  const [includeSig, setIncludeSig] = useState(true);
  const [sigAsset, setSigAsset] = useState<SignatureAsset | null>(null);
  const [liveOp, setLiveOp] = useState<{ open: boolean; stage: 1 | 2 | 3; message: string; progress?: number; logs: string[]; failed: boolean }>({
    open: false,
    stage: 1,
    message: 'Preparing transmission...',
    logs: [],
    failed: false,
  });

  const senderProfiles = useMemo(
    () => (activityRoutingEnabled ? resolveEntitySenderProfiles(getSetting, settings.companyName) : []),
    [activityRoutingEnabled, getSetting, settings.companyName]
  );

  useEffect(() => {
    if (!open) return;
    let active = true;
    const effEmail = initialEmailEnabled && emailFlagEnabled && Boolean(partyEmail.trim());
    const effWa = initialWhatsappEnabled && waFlagEnabled && Boolean(partyPhone.trim());
    setSendEmail(effEmail || (!effWa && initialEmailEnabled && emailFlagEnabled));
    setSendWa(effWa || (!effEmail && initialWhatsappEnabled && waFlagEnabled));
    setTab(effEmail || (!effWa && emailFlagEnabled) ? 'EMAIL' : 'WHATSAPP');
    setEmailTo(partyEmail);
    setWaTo(partyPhone);
    const tokens = {
      CompanyName: settings.companyName,
      DocumentNo: refNo,
      InvoiceNo: documentNo,
      DocumentDate: formatBusinessDate(payment.date),
      PartyName: partyName,
      CustomerName: isSale ? partyName : '',
      SupplierName: !isSale ? partyName : '',
      TotalAmount: formatInr(payment.amount ?? 0),
      PaidAmount: formatInr(payment.amount ?? 0),
      PaymentMode: payment.mode ?? '',
      PaymentReference: payment.reference ?? refNo,
    };
    const eRes = resolveEmailTemplate(tplKey, getSetting, tokens);
    const wRes = resolveWhatsappTemplate(tplKey, getSetting, tokens);
    setFormatMode(eRes.formatMode);
    setIncludeSig(eRes.attachSignature);
    setSubject(eRes.subject || `${isSale ? 'Payment Receipt' : 'Remittance Advice'} ${refNo} — ${settings.companyName}`);
    setEmailBody(eRes.body);
    setWaMessage(wRes.message);
    setSenderEmail(eRes.senderEmail ?? senderProfiles[0]?.email ?? '');
    setSenderName(eRes.senderDisplayName ?? senderProfiles[0]?.displayName ?? settings.companyName);
    const globalCc = eRes.defaultCc;
    const globalBcc = eRes.defaultBcc;
    const globalWaCopy = getSetting('whatsapp.default.copy', '').trim();
    setEmailCc(globalCc);
    setEmailBcc(globalBcc);
    setWaCopy(globalWaCopy);
    setShowCcBcc(Boolean(globalCc || globalBcc));
    setShowWaCopy(Boolean(globalWaCopy));
    setLiveOp({ open: false, stage: 1, message: 'Preparing transmission...', logs: [], failed: false });

    void fetchPartyCommPrefs(partyName).then((prefs) => {
      if (!active || !prefs?.autoCcBccEnabled) return;
      const mergedCc = mergeCsvUnique(globalCc, prefs.defaultCc);
      const mergedBcc = mergeCsvUnique(globalBcc, prefs.defaultBcc);
      const mergedWaCopy = mergeCsvUnique(globalWaCopy, prefs.defaultWhatsappCopy);
      setEmailCc(mergedCc);
      setEmailBcc(mergedBcc);
      setWaCopy(mergedWaCopy);
      if (mergedCc || mergedBcc) setShowCcBcc(true);
      if (mergedWaCopy) setShowWaCopy(true);
    });

    void fetchSignatureAsset(tplKey, getSetting).then((asset) => {
      if (!active) return;
      setSigAsset(asset);
    });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, payment.id, documentType, documentNo, partyName, partyEmail, partyPhone]);

  const emailToVal = validateEmailList(emailTo, sendEmail);
  const emailCcVal = validateEmailList(emailCc, false);
  const emailBccVal = validateEmailList(emailBcc, false);
  const waToVal = validateWhatsappList(waTo, sendWa);
  const waCopyVal = validateWhatsappList(waCopy, false);

  const previewHtml = () => {
    const html = buildExecutiveEmailHtml({
      ...buildCompanyEmailBranding(getSetting, settings.companyName),
      entityType: isSale ? 'PAYMENT RECEIPT' : 'REMITTANCE ADVICE',
      referenceNo: refNo,
      recipient: emailTo,
      partyName,
      paymentMode: payment.mode ?? undefined,
      paymentReference: payment.reference ?? payment.paymentReference ?? undefined,
      hasDualBank: true,
      subject,
      body: emailBody,
      formatMode,
      documentDate: formatBusinessDate(payment.date),
      paidAmount: formatInr(payment.amount ?? 0),
      statusBadge: isSale ? 'RECEIVED' : 'PAID',
      signatureDataUrl: includeSig && sigAsset ? `data:${sigAsset.mimeType};base64,${sigAsset.base64}` : undefined,
    });
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    window.open(url, '_blank', 'noopener');
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  const previewPdf = async () => {
    try {
      const res = await fetchAuthenticatedBlob(buildDocumentRenderUrl('PAYMENT_RECEIPT', refNo, 'PDF'), `${refNo}.pdf`);
      window.open(res.blobUrl, '_blank', 'noopener');
      window.setTimeout(() => URL.revokeObjectURL(res.blobUrl), 60_000);
    } catch (err) {
      pushToast({ tone: 'danger', title: 'PDF Preview Failed', body: err instanceof Error ? err.message : 'Error' });
    }
  };

  const transmitMut = useMutation({
    mutationFn: async () => {
      if (!sendEmail && !sendWa) throw new Error('Enable at least one delivery channel (Email or WhatsApp).');
      if (sendEmail && (!emailToVal.valid || !emailCcVal.valid || !emailBccVal.valid)) {
        throw new Error(emailToVal.error || emailCcVal.error || emailBccVal.error || 'Invalid email recipient.');
      }
      if (sendEmail && !subject.trim()) throw new Error('Email subject is required.');
      if (sendWa && (!waToVal.valid || !waCopyVal.valid)) {
        throw new Error(waToVal.error || waCopyVal.error || 'Invalid WhatsApp phone number.');
      }

      const logs: string[] = [];
      const pushLog = (stage: 1 | 2 | 3, message: string, progress: number, failed = false) => {
        logs.push(message);
        setLiveOp({ open: true, stage, message, progress, logs: logs.slice(-4), failed });
      };

      pushLog(1, 'Step 1/3: Generating official payment receipt PDF...', 20);
      let attachmentName: string | undefined;
      let attachmentBase64: string | undefined;
      if (sendEmail) {
        const res = await fetchAuthenticatedBlob(buildDocumentRenderUrl('PAYMENT_RECEIPT', refNo, 'PDF'), `${refNo}.pdf`);
        const bytes = new Uint8Array(await res.blob.arrayBuffer());
        let binary = '';
        for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i] ?? 0);
        attachmentName = res.filename;
        attachmentBase64 = btoa(binary);
        URL.revokeObjectURL(res.blobUrl);
      }

      const errors: string[] = [];
      if (sendEmail) {
        pushLog(2, `Step 2/3: Sending Email to ${emailToVal.list.join(', ')}...`, 48);
        try {
          const finalBody = formatMode === 'HTML'
            ? buildExecutiveEmailHtml({
                ...buildCompanyEmailBranding(getSetting, settings.companyName),
                entityType: isSale ? 'PAYMENT RECEIPT' : 'REMITTANCE ADVICE',
                referenceNo: refNo,
                recipient: emailToVal.list.join(', '),
                partyName,
                paymentMode: payment.mode ?? undefined,
                paymentReference: payment.reference ?? payment.paymentReference ?? undefined,
                hasDualBank: true,
                subject: subject.trim(),
                body: emailBody,
                formatMode: 'HTML',
                documentDate: formatBusinessDate(payment.date),
                paidAmount: formatInr(payment.amount ?? 0),
                statusBadge: isSale ? 'RECEIVED' : 'PAID',
                signatureDataUrl: includeSig && sigAsset ? `data:${sigAsset.mimeType};base64,${sigAsset.base64}` : undefined,
              })
            : emailBody;
          const resp = await apiRequest<{ success?: boolean; message?: string }>('/api/authority/email', {
            method: 'POST',
            body: {
              recipient: emailToVal.list.join(', '),
              recipientCc: emailCcVal.list.join(', ') || undefined,
              recipientBcc: emailBccVal.list.join(', ') || undefined,
              subject: subject.trim(),
              body: finalBody,
              attachmentName,
              attachmentBase64,
              signatureImageName: includeSig && sigAsset ? sigAsset.fileName : undefined,
              signatureImageBase64: includeSig && sigAsset ? sigAsset.base64 : undefined,
              senderEmail: senderEmail || undefined,
              senderDisplayName: senderName || undefined,
              entityType: 'PAYMENT',
              entityId: payment.id,
              referenceNo: refNo,
              templateKey: tplKey,
            },
          });
          if (resp.data && resp.data.success === false) throw new Error(resp.data.message ?? 'Email rejected.');
          await apiRequest(`/api/support/payments/${payment.id}/email-status?status=SENT`, { method: 'PUT' }).catch(() => undefined);
          await logCommunicationAudit({
            entityType: 'PAYMENT',
            entityId: payment.id,
            channel: 'EMAIL',
            recipient: emailToVal.list.join(', '),
            subject: subject.trim(),
            status: 'SENT',
            createdBy: session?.username,
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Email failed';
          errors.push(`Email: ${msg}`);
          await apiRequest(`/api/support/payments/${payment.id}/email-status?status=FAILED`, { method: 'PUT' }).catch(() => undefined);
          await logCommunicationAudit({
            entityType: 'PAYMENT',
            entityId: payment.id,
            channel: 'EMAIL',
            recipient: emailToVal.list.join(', '),
            subject: subject.trim(),
            status: 'FAILED',
            errorMessage: msg,
            createdBy: session?.username,
          });
        }
      }

      if (sendWa) {
        const allPhones = mergeCsvUnique(waToVal.list.join(', '), waCopyVal.list.join(', '));
        pushLog(2, `Step 2/3: Sending WhatsApp to ${allPhones}...`, 78);
        try {
          const resp = await apiRequest<{ success?: boolean; message?: string }>('/api/authority/whatsapp/send-document', {
            method: 'POST',
            body: {
              documentType: isSale ? 'PAYMENT' : 'PURCHASE_REMITTANCE',
              documentNumber: refNo,
              documentId: payment.id,
              recipientPhone: allPhones,
              customMessage: waMessage,
              rowVersion: payment.rowVersion ?? 0,
              dispatchLabel: isSale ? 'Payment Receipt' : 'Remittance Advice',
              templateKey: tplKey,
              includeSignature: includeSig,
            },
          });
          if (resp.data && resp.data.success === false) throw new Error(resp.data.message ?? 'WhatsApp rejected.');
          await apiRequest(`/api/support/payments/${payment.id}/whatsapp-status?status=SENT`, { method: 'PUT' }).catch(() => undefined);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'WhatsApp failed';
          errors.push(`WhatsApp: ${msg}`);
          await apiRequest(`/api/support/payments/${payment.id}/whatsapp-status?status=FAILED`, { method: 'PUT' }).catch(() => undefined);
        }
      }

      if (errors.length > 0) {
        pushLog(3, `Transmission completed with errors: ${errors.join(' | ')}`, 100, true);
        throw new Error(errors.join(' | '));
      }
      pushLog(3, 'Step 3/3: All selected channels transmitted successfully.', 100, false);
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Transmission Complete', body: refNo });
      onCompleted?.();
    },
    onError: (err) => {
      pushToast({ tone: 'danger', title: 'Transmission Issue', body: err instanceof Error ? err.message : 'Error' });
      onCompleted?.();
    },
  });

  const actionLabel = sendEmail && sendWa
    ? 'Transmit Email & WhatsApp'
    : sendEmail
    ? 'Transmit Email Only'
    : sendWa
    ? 'Transmit WhatsApp Only'
    : 'Select a Channel';

  return (
    <>
      <ModalFrame
        open={open && !liveOp.open}
        size="workspace"
        icon="send"
        title={`${isSale ? 'Payment Receipt' : 'Remittance Advice'} Transmission — ${refNo}`}
        subtitle={`${partyName} • ${formatInr(payment.amount ?? 0)} • ${formatBusinessDate(payment.date)} • ${payment.mode ?? ''}`}
        onClose={onClose}
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2 w-full">
            <span className="text-xs erp-fg-neutral">Official electronic transmission logged to commercial audit register.</span>
            <div className="flex gap-2">
              <ErpButton roleVariant="ghost" onClick={onClose}>Cancel</ErpButton>
              <ErpButton roleVariant="primary" icon="send" disabled={transmitMut.isPending || (!sendEmail && !sendWa)} onClick={() => transmitMut.mutate()}>
                {actionLabel}
              </ErpButton>
            </div>
          </div>
        }
      >
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div className="erp-card p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <ErpToggleSwitch checked={sendEmail} onChange={(v) => { setSendEmail(v); if (!v && tab === 'EMAIL') setTab(sendWa ? 'WHATSAPP' : 'ATTACHMENT'); }} label="Email Channel" tone="primary" />
                <StatusBadge status="SMTP READY" tone="info" />
              </div>
              <RecipientChipInput id="ptx-em" variant="EMAIL" value={emailTo} onChange={setEmailTo} disabled={!sendEmail} error={sendEmail && !emailToVal.valid ? emailToVal.error : undefined} />
              <div className="flex justify-end">
                <ErpButton size="sm" roleVariant="ghost" onClick={() => setShowCcBcc((v) => !v)}>{showCcBcc ? 'Hide CC/BCC' : '+ CC / BCC'}</ErpButton>
              </div>
              {showCcBcc ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <FormField label="CC"><RecipientChipInput variant="EMAIL" value={emailCc} onChange={setEmailCc} disabled={!sendEmail} error={!emailCcVal.valid ? emailCcVal.error : undefined} /></FormField>
                  <FormField label="BCC"><RecipientChipInput variant="EMAIL" value={emailBcc} onChange={setEmailBcc} disabled={!sendEmail} error={!emailBccVal.valid ? emailBccVal.error : undefined} /></FormField>
                </div>
              ) : null}
            </div>

            <div className="erp-card p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <ErpToggleSwitch checked={sendWa} onChange={(v) => { setSendWa(v); if (!v && tab === 'WHATSAPP') setTab(sendEmail ? 'EMAIL' : 'ATTACHMENT'); }} label="WhatsApp Channel" tone="success" />
                <StatusBadge status="GATEWAY ACTIVE" tone="success" />
              </div>
              <RecipientChipInput id="ptx-wa" variant="WHATSAPP" value={waTo} onChange={setWaTo} disabled={!sendWa} error={sendWa && !waToVal.valid ? waToVal.error : undefined} />
              <div className="flex justify-end">
                <ErpButton size="sm" roleVariant="ghost" onClick={() => setShowWaCopy((v) => !v)}>{showWaCopy ? 'Hide Copy' : '+ Copy'}</ErpButton>
              </div>
              {showWaCopy ? (
                <FormField label="WhatsApp Copy"><RecipientChipInput variant="WHATSAPP" value={waCopy} onChange={setWaCopy} disabled={!sendWa} error={!waCopyVal.valid ? waCopyVal.error : undefined} /></FormField>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap gap-2" role="tablist">
            {sendEmail ? <ErpPillTab active={tab === 'EMAIL'} tone="primary" icon="email" onClick={() => setTab('EMAIL')}>Email Dispatch &amp; Letterhead</ErpPillTab> : null}
            {sendWa ? <ErpPillTab active={tab === 'WHATSAPP'} tone="success" icon="whatsapp" onClick={() => setTab('WHATSAPP')}>WhatsApp Chat Dispatch</ErpPillTab> : null}
            <ErpPillTab active={tab === 'ATTACHMENT'} tone="teal" icon="pdf" onClick={() => setTab('ATTACHMENT')}>Attached PDF Receipt</ErpPillTab>
            <ErpPillTab active={tab === 'SIGNATURE'} tone="purple" icon="edit" onClick={() => setTab('SIGNATURE')}>Company Signature &amp; Stamp</ErpPillTab>
          </div>

          {tab === 'EMAIL' && sendEmail ? (
            <div className="space-y-2">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2 items-end">
                {senderProfiles.length > 0 ? (
                  <FormField label="From / Sender Mailbox" htmlFor="ptx-sender">
                    <ErpSelect
                      id="ptx-sender"
                      value={senderEmail}
                      onChange={(e) => {
                        const p = senderProfiles.find((x) => x.email === e.target.value);
                        setSenderEmail(e.target.value);
                        setSenderName(p?.displayName ?? settings.companyName);
                      }}
                    >
                      {senderProfiles.map((p) => <option key={p.id} value={p.email}>{p.label}</option>)}
                    </ErpSelect>
                  </FormField>
                ) : null}
                <div className={senderProfiles.length > 0 ? 'md:col-span-2' : 'md:col-span-3'}>
                  <FormField label="Subject" required htmlFor="ptx-sub"><ErpInput id="ptx-sub" value={subject} onChange={(e) => setSubject(e.target.value)} /></FormField>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                  <ErpButton size="sm" roleVariant={emailMode === 'EDIT' ? 'primary' : 'ghost'} icon="edit" onClick={() => setEmailMode('EDIT')}>Edit Text</ErpButton>
                  <ErpButton size="sm" roleVariant={emailMode === 'PREVIEW' ? 'primary' : 'ghost'} icon="view" onClick={() => setEmailMode('PREVIEW')}>Executive Letterhead Preview</ErpButton>
                  <ErpButton size="sm" roleVariant="secondary" onClick={() => setFormatMode((m) => (m === 'HTML' ? 'STANDARD' : 'HTML'))}>{formatMode === 'HTML' ? 'HTML Card View' : 'Plain Text'}</ErpButton>
                </div>
                <ErpButton size="sm" roleVariant="secondary" icon="view" onClick={previewHtml}>Real HTML in Browser</ErpButton>
              </div>
              {emailMode === 'EDIT' ? (
                <ErpTextarea rows={8} value={emailBody} onChange={(e) => setEmailBody(e.target.value)} />
              ) : (
                <div className="erp-card p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="font-extrabold text-sm">{settings.companyName}</div>
                    <StatusBadge status={isSale ? 'PAYMENT RECEIPT' : 'REMITTANCE ADVICE'} tone="indigo" />
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div><div className="erp-fg-neutral">Document</div><strong className="erp-mono">{refNo}</strong></div>
                    <div><div className="erp-fg-neutral">Recipient</div><strong>{partyName}</strong></div>
                    <div><div className="erp-fg-neutral">Amount</div><strong className="erp-mono erp-fg-success">{formatInr(payment.amount ?? 0)}</strong></div>
                    <div><div className="erp-fg-neutral">Status</div><StatusBadge status={isSale ? 'RECEIVED' : 'PAID'} tone="success" /></div>
                  </div>
                  <div className="font-bold pt-1">{subject}</div>
                  <div className="whitespace-pre-wrap">{emailBody}</div>
                </div>
              )}
            </div>
          ) : tab === 'WHATSAPP' && sendWa ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <div className="font-bold">Editable Message (*bold*, _italic_)</div>
                <ErpTextarea rows={10} value={waMessage} onChange={(e) => setWaMessage(e.target.value)} />
              </div>
              <div className="erp-card p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold">{settings.companyName}</span>
                  <StatusBadge status="VERIFIED BUSINESS" tone="success" />
                </div>
                <div className="erp-card p-3 whitespace-pre-wrap leading-relaxed">{waMessage || '—'}</div>
                <div className="text-right erp-fg-success font-semibold">✓✓ Delivered via WAHA Gateway</div>
              </div>
            </div>
          ) : tab === 'ATTACHMENT' ? (
            <div className="erp-card p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-bold">{refNo}.pdf</div>
                <div className="erp-fg-neutral">Official {isSale ? 'Payment Receipt' : 'Remittance Advice'} attached automatically</div>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge status="ATTACHED" tone="success" />
                <ErpButton size="sm" roleVariant="view" icon="pdf" onClick={() => void previewPdf()}>Preview PDF</ErpButton>
              </div>
            </div>
          ) : (
            <div className="erp-card p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <strong>Company Authorized Signature &amp; Stamp</strong>
                  <StatusBadge status={sigAsset ? 'OFFICIALLY STAMPED' : 'NOT CONFIGURED'} tone={sigAsset ? 'success' : 'neutral'} />
                </div>
                <ErpToggleSwitch checked={includeSig} onChange={setIncludeSig} label="Attach Signature to Email & WhatsApp" tone="purple" />
              </div>
              {sigAsset ? <img src={sigAsset.blobUrl} alt="Authorized Signature" className="max-h-14 max-w-44 object-contain" /> : null}
            </div>
          )}
        </div>
      </ModalFrame>
      <LiveOperationModal
        open={liveOp.open}
        title={`Transmitting ${isSale ? 'Payment Receipt' : 'Remittance Advice'} — ${refNo}`}
        stage={liveOp.stage}
        stageLabels={['1. Prepare PDF', '2. Transmit Channels', '3. Complete']}
        statusMessage={liveOp.message}
        progressPercent={liveOp.progress}
        logs={liveOp.logs}
        failed={liveOp.failed}
        onRetry={() => transmitMut.mutate()}
        onClose={() => {
          const failed = liveOp.failed;
          setLiveOp((p) => ({ ...p, open: false }));
          if (!failed && liveOp.stage === 3) onClose();
        }}
      />
    </>
  );
}
