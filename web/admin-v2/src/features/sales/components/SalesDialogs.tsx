import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ErpButton, ErpDatePicker, ErpInput, ErpSelect, ErpTextarea, FormField, StatusBadge } from '../../../components/erp/ErpControls';
import { useToast } from '../../../components/erp/ToastProvider';
import { ModalFrame } from '../../../components/erp/dialogs/ErpModals';
import { apiRequest, fetchAuthenticatedBlob, uploadBinary } from '../../../core/api/httpClient';
import { buildDocumentRenderUrl, downloadOfficialDocument } from '../../../core/documents/officialDocs';
import { formatInr } from '../../../core/clock/businessClock';
import { useLookupValues } from '../../../core/lookups/useLookups';
import type { PaymentRowDto, ReturnableLineDto } from '../../../core/api/salesTypes';

export interface EmailDispatchProps {
  open: boolean;
  onClose: () => void;
  entityType: 'SALE' | 'QUOTATION' | 'SALES_RETURN' | 'CREDIT_NOTE' | 'ENQUIRY';
  entityId: number;
  referenceNo: string;
  defaultRecipient?: string;
  defaultSubject: string;
  defaultBody: string;
  renderType?: 'SALE' | 'QUOTATION' | 'SALES_RETURN' | 'CREDIT_NOTE';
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
  const [subject, setSubject] = useState(defaultSubject);
  const [body, setBody] = useState(defaultBody);
  const [attachPdf, setAttachPdf] = useState(Boolean(renderType));
  const { pushToast } = useToast();

  useEffect(() => {
    if (open) {
      setRecipient(defaultRecipient);
      setSubject(defaultSubject);
      setBody(defaultBody);
      setAttachPdf(Boolean(renderType));
    }
  }, [open, defaultRecipient, defaultSubject, defaultBody, renderType]);

  const sendMut = useMutation({
    mutationFn: async () => {
      let attachmentName: string | undefined;
      let attachmentBase64: string | undefined;
      if (attachPdf && renderType) {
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
      return apiRequest<{ success?: boolean; message?: string }>('/api/authority/email', {
        method: 'POST',
        body: {
          recipient: recipient.trim(),
          recipientCc: cc.trim() || undefined,
          subject: subject.trim(),
          body,
          attachmentName,
          attachmentBase64,
          entityType,
          entityId,
          referenceNo,
        },
      });
    },
    onSuccess: (res) => {
      if (res.data && res.data.success === false) {
        pushToast({ tone: 'danger', title: 'Email Rejected', body: res.data.message });
        return;
      }
      pushToast({ tone: 'success', title: 'Email Sent', body: res.data?.message ?? `Dispatched to ${recipient}` });
      onSent?.();
      onClose();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Email Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  return (
    <ModalFrame open={open} size="lg" title={`Send Email — ${referenceNo}`} icon="email" onClose={onClose}>
      <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); sendMut.mutate(); }}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FormField label="Recipient Email" icon="email" required htmlFor="em-to">
            <ErpInput id="em-to" type="email" value={recipient} onChange={(e) => setRecipient(e.target.value)} />
          </FormField>
          <FormField label="CC (optional)" icon="email" htmlFor="em-cc">
            <ErpInput id="em-cc" value={cc} onChange={(e) => setCc(e.target.value)} />
          </FormField>
        </div>
        <FormField label="Subject" icon="edit" required htmlFor="em-sub">
          <ErpInput id="em-sub" value={subject} onChange={(e) => setSubject(e.target.value)} />
        </FormField>
        <FormField label="Message Body" icon="edit" required htmlFor="em-body">
          <ErpTextarea id="em-body" rows={5} value={body} onChange={(e) => setBody(e.target.value)} />
        </FormField>
        {renderType ? (
          <ErpButton
            size="sm"
            roleVariant={attachPdf ? 'primary' : 'ghost'}
            icon="attachment"
            onClick={() => setAttachPdf((v) => !v)}
          >
            {attachPdf ? `Attached: ${referenceNo}.pdf` : 'Attach Official PDF'}
          </ErpButton>
        ) : null}
        <div className="flex justify-end gap-2">
          <ErpButton roleVariant="ghost" onClick={onClose}>Cancel</ErpButton>
          <ErpButton type="submit" roleVariant="comms" icon="send" disabled={sendMut.isPending || !recipient.trim()}>
            {sendMut.isPending ? 'Sending...' : 'Send Email'}
          </ErpButton>
        </div>
      </form>
    </ModalFrame>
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
  documentType: 'SALE' | 'QUOTATION' | 'SALES_RETURN' | 'CREDIT_NOTE' | 'PAYMENT' | 'ENQUIRY';
  documentNumber: string;
  documentId: number;
  defaultPhone?: string;
  defaultMessage: string;
  rowVersion?: number;
  onSent?: () => void;
}) {
  const [phone, setPhone] = useState(defaultPhone);
  const [message, setMessage] = useState(defaultMessage);
  const [channelId, setChannelId] = useState('');
  const { pushToast } = useToast();

  useEffect(() => {
    if (open) {
      setPhone(defaultPhone);
      setMessage(defaultMessage);
    }
  }, [open, defaultPhone, defaultMessage]);

  const channelsQ = useQuery({
    queryKey: ['authority', 'whatsapp', 'channels'],
    enabled: open,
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
      if (documentType === 'ENQUIRY') {
        return apiRequest<{ success?: boolean; message?: string }>('/api/authority/whatsapp/send-text', {
          method: 'POST',
          body: { recipientPhone: phone.trim(), message, channelId: channelId ? Number(channelId) : undefined },
        });
      }
      return apiRequest<{ success?: boolean; message?: string }>('/api/authority/whatsapp/send-document', {
        method: 'POST',
        body: {
          documentType,
          documentNumber,
          documentId,
          channelId: channelId ? Number(channelId) : undefined,
          recipientPhone: phone.trim(),
          customMessage: message,
          rowVersion,
        },
      });
    },
    onSuccess: (res) => {
      if (res.data && res.data.success === false) {
        pushToast({ tone: 'danger', title: 'WhatsApp Failed', body: res.data.message });
        return;
      }
      pushToast({ tone: 'success', title: 'WhatsApp Sent', body: res.data?.message ?? documentNumber });
      onSent?.();
      onClose();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'WhatsApp Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  return (
    <ModalFrame open={open} title={`Send WhatsApp — ${documentNumber}`} icon="whatsapp" onClose={onClose}>
      <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); sendMut.mutate(); }}>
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
          <ErpTextarea id="wa-msg" rows={4} value={message} onChange={(e) => setMessage(e.target.value)} />
        </FormField>
        <div className="flex justify-end gap-2">
          <ErpButton roleVariant="ghost" onClick={onClose}>Cancel</ErpButton>
          <ErpButton type="submit" roleVariant="save" icon="whatsapp" disabled={sendMut.isPending || !phone.trim()}>
            {sendMut.isPending ? 'Sending...' : 'Send WhatsApp'}
          </ErpButton>
        </div>
      </form>
    </ModalFrame>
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
  type: 'SALE' | 'QUOTATION' | 'SALES_RETURN' | 'CREDIT_NOTE' | 'PAYMENT_RECEIPT';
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
      {blobUrl ? <iframe title={docNumber} src={blobUrl} className="w-full h-[65vh] border rounded" /> : null}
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
  const [copies, setCopies] = useState('1');

  const previewQ = useQuery({
    queryKey: ['barcode', 'preview', docNumber],
    enabled: open && Boolean(docNumber),
    queryFn: async ({ signal }) =>
      (await apiRequest<Record<string, unknown>>(`/api/barcode/preview?text=${encodeURIComponent(docNumber)}`, { signal })).data,
  });

  const logPrintMut = useMutation({
    mutationFn: async () =>
      apiRequest(`/api/barcode/log-print?count=${Math.max(1, Number(copies) || 1)}`, { method: 'POST' }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Print Logged', body: `${copies} dispatch label(s) for ${docNumber}` });
      window.print();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Print Log Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const imgB64 = typeof previewQ.data?.imageBase64 === 'string'
    ? previewQ.data.imageBase64
    : typeof previewQ.data?.pngBase64 === 'string'
      ? previewQ.data.pngBase64
      : null;

  return (
    <ModalFrame open={open} title={`Dispatch Barcode — ${docNumber}`} subtitle={partyName} icon="barcode" onClose={onClose}>
      <div className="space-y-3">
        {previewQ.isLoading ? <p className="text-xs erp-fg-neutral m-0">Generating barcode...</p> : null}
        {previewQ.isError ? <div className="erp-card p-3 erp-tone-danger text-xs">Failed to generate barcode preview.</div> : null}
        <div className="erp-card p-4 text-center space-y-2">
          <div className="font-extrabold text-sm">{partyName ?? 'Jasvi Industries'}</div>
          <div className="erp-mono font-bold erp-fg-primary text-base">{docNumber}</div>
          {imgB64 ? (
            <img alt={docNumber} src={`data:image/png;base64,${imgB64}`} className="mx-auto max-h-32" />
          ) : (
            <div className="text-xs erp-fg-neutral">Payload: {String(previewQ.data?.text ?? docNumber)}</div>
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
    ? `${window.location.origin}/api/public/payment-status?token=${encodeURIComponent(tokenQ.data.value)}`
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
  dueAmount,
  onRecorded,
}: {
  open: boolean;
  onClose: () => void;
  documentType?: 'SALE' | 'PURCHASE';
  documentId: number;
  documentNo: string;
  partyName: string;
  dueAmount: number;
  onRecorded?: (paymentId?: number) => void;
}) {
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const modesQ = useLookupValues('PAYMENT_MODE');
  const banksQ = useQuery({
    queryKey: ['bank-statements', 'accounts', 'for-payment'],
    enabled: open,
    queryFn: async ({ signal }) =>
      (await apiRequest<{ rows?: { id: number; accountName?: string; bankName?: string }[] }>('/api/bank-statements/accounts/page?page=0&size=50', { signal })).data?.rows ?? [],
  });

  const [payDate, setPayDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState('BANK_TRANSFER');
  const [bankAccount, setBankAccount] = useState('');
  const [ref, setRef] = useState('');
  const [notes, setNotes] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);

  useEffect(() => {
    if (open) {
      setAmount(dueAmount > 0 ? dueAmount.toFixed(2) : '');
      setRef('');
      setNotes('');
      setProofFile(null);
    }
  }, [open, dueAmount, documentId]);

  const payMut = useMutation({
    mutationFn: async () => {
      const numeric = Number(amount);
      if (!Number.isFinite(numeric) || numeric <= 0) {
        throw new Error('Payment amount must be greater than zero.');
      }
      const res = await apiRequest<{ id?: number }>('/api/support/payments/with-id', {
        method: 'POST',
        body: {
          documentType,
          documentId,
          date: payDate,
          amount: numeric,
          mode,
          bankAccount: bankAccount || undefined,
          reference: ref.trim(),
          notes: notes.trim(),
          receivedFrom: partyName,
          paymentType: documentType === 'SALE' ? 'RECEIPT' : 'PAYMENT',
        },
      });
      const createdId = res.data?.id;
      if (proofFile && createdId && !res.staged) {
        await uploadBinary(`/api/support/payments/${createdId}/attachment-file`, proofFile, proofFile.name);
      }
      return res;
    },
    onSuccess: (res) => {
      pushToast({
        tone: res.staged ? 'warning' : 'success',
        title: res.staged ? 'Payment Sent for Approval (HTTP 202)' : 'Payment Recorded',
        body: res.staged?.userMessage ?? `${formatInr(amount)} for ${documentNo}`,
      });
      void qc.invalidateQueries({ queryKey: ['operations', 'sales'] });
      void qc.invalidateQueries({ queryKey: ['support', 'payments', documentType, documentId] });
      onRecorded?.(res.data?.id);
      onClose();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Payment Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const modeOptions = modesQ.data?.length
    ? modesQ.data.map((m) => ({ value: m.code || m.label, label: m.label || m.code }))
    : [
        { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
        { value: 'UPI', label: 'UPI' },
        { value: 'CASH', label: 'Cash' },
        { value: 'CHEQUE', label: 'Cheque' },
      ];

  return (
    <ModalFrame open={open} title={`Record Payment — ${documentNo}`} subtitle={`${partyName} • Due: ${formatInr(dueAmount)}`} icon="payment" onClose={onClose}>
      <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); payMut.mutate(); }}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <FormField label="Date" icon="calendar" required htmlFor="pr-date">
            <ErpDatePicker id="pr-date" value={payDate} onChange={setPayDate} />
          </FormField>
          <FormField label="Amount (₹)" icon="amount" required htmlFor="pr-amt">
            <ErpInput id="pr-amt" type="number" step="0.01" min="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </FormField>
          <FormField label="Payment Mode" icon="payment" htmlFor="pr-mode">
            <ErpSelect id="pr-mode" value={mode} onChange={(e) => setMode(e.target.value)}>
              {modeOptions.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
            </ErpSelect>
          </FormField>
          <FormField label="Bank Account" icon="bank" htmlFor="pr-bank">
            <ErpSelect id="pr-bank" value={bankAccount} onChange={(e) => setBankAccount(e.target.value)}>
              <option value="">Default / Cash</option>
              {(banksQ.data ?? []).map((b) => {
                const label = b.accountName || b.bankName || `Bank #${b.id}`;
                return <option key={b.id} value={label}>{label}</option>;
              })}
            </ErpSelect>
          </FormField>
        </div>
        <FormField label="Reference / UTR" icon="tag" htmlFor="pr-ref">
          <ErpInput id="pr-ref" value={ref} onChange={(e) => setRef(e.target.value)} />
        </FormField>
        <FormField label="Notes" icon="edit" htmlFor="pr-notes">
          <ErpTextarea id="pr-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </FormField>
        <FormField label="Payment Proof (optional, ≤ 25 MB)" icon="attachment" htmlFor="pr-proof">
          <ErpInput
            id="pr-proof"
            type="file"
            onChange={(e) => setProofFile(e.target.files?.[0] ?? null)}
          />
        </FormField>
        <div className="flex justify-end gap-2">
          <ErpButton roleVariant="ghost" onClick={onClose}>Cancel</ErpButton>
          <ErpButton type="submit" roleVariant="save" icon="save" disabled={payMut.isPending}>
            {payMut.isPending ? 'Recording...' : 'Record Payment'}
          </ErpButton>
        </div>
      </form>
    </ModalFrame>
  );
}

export function PaymentHistoryList({ payments, onRefresh }: { payments: PaymentRowDto[]; onRefresh?: () => void }) {
  const { pushToast } = useToast();
  if (payments.length === 0) {
    return <p className="text-xs erp-fg-neutral m-0">No payments recorded yet.</p>;
  }
  return (
    <div className="space-y-2">
      {payments.map((p) => (
        <div key={p.id} className="erp-card p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <strong className="erp-mono erp-fg-primary">{p.paymentReference ?? `PAY-${p.id}`}</strong>
              <StatusBadge status={p.mode ?? 'PAYMENT'} tone="info" />
              {p.financeVoucherNo ? <StatusBadge status={p.financeVoucherNo} tone="indigo" /> : null}
            </div>
            <div className="erp-fg-neutral">
              {p.date ?? '—'} • Ref: {p.reference || '—'} • Bank: {p.bankAccount || '—'} • Email: {p.emailStatus ?? '—'} • WA: {p.whatsappStatus ?? '—'}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <strong className="erp-mono erp-fg-success text-sm">{formatInr(p.amount ?? 0)}</strong>
            {p.attachment ? (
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
            ) : null}
            {onRefresh ? null : null}
          </div>
        </div>
      ))}
    </div>
  );
}

export function CreateSalesReturnModal({
  open,
  onClose,
  invoiceNo,
  partyId,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  invoiceNo: string;
  partyId: number;
  onCreated?: (returnNo?: string) => void;
}) {
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const [returnDate, setReturnDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [qtyMap, setQtyMap] = useState<Record<number, string>>({});
  const [reasonMap, setReasonMap] = useState<Record<number, string>>({});

  const linesQ = useQuery({
    queryKey: ['returns', 'returnable-lines', invoiceNo],
    enabled: open && Boolean(invoiceNo),
    queryFn: async ({ signal }) =>
      (
        await apiRequest<ReturnableLineDto[]>(
          `/api/returns/returnable-lines?type=${encodeURIComponent('SALES RETURN')}&invoice=${encodeURIComponent(invoiceNo)}`,
          { signal }
        )
      ).data ?? [],
  });

  const createMut = useMutation({
    mutationFn: async () => {
      const selected = (linesQ.data ?? [])
        .map((l) => {
          const q = Number(qtyMap[l.sourceLineId] ?? '0');
          if (!Number.isFinite(q) || q <= 0) return null;
          const unitAmount = Number(l.quantity ?? 0) > 0 ? Number(l.lineTotal ?? 0) / Number(l.quantity) : Number(l.rate ?? 0);
          return {
            code: l.code ?? '',
            sourceLineId: l.sourceLineId,
            quantity: q,
            amount: Number((q * unitAmount).toFixed(2)),
            reason: (reasonMap[l.sourceLineId] ?? 'Customer return').trim(),
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      if (selected.length === 0) throw new Error('Enter a return quantity > 0 for at least one line.');
      return apiRequest<{ returnNo?: string }>('/api/returns', {
        method: 'POST',
        body: { type: 'SALES RETURN', invoiceNo, partyId, returnDate, lines: selected },
      });
    },
    onSuccess: (res) => {
      pushToast({
        tone: res.staged ? 'warning' : 'success',
        title: res.staged ? 'Return Staged (HTTP 202)' : `Sales Return Created: ${res.data?.returnNo ?? ''}`,
        body: res.staged?.userMessage,
      });
      void qc.invalidateQueries({ queryKey: ['returns'] });
      void qc.invalidateQueries({ queryKey: ['operations', 'sales'] });
      onCreated?.(res.data?.returnNo);
      onClose();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Return Create Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  return (
    <ModalFrame open={open} size="lg" title={`Create Sales Return — ${invoiceNo}`} icon="return" onClose={onClose}>
      <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); createMut.mutate(); }}>
        <FormField label="Return Date" icon="calendar" required htmlFor="cr-dt">
          <ErpDatePicker id="cr-dt" value={returnDate} onChange={setReturnDate} />
        </FormField>
        {linesQ.isLoading ? <p className="text-xs erp-fg-neutral m-0">Loading returnable invoice lines...</p> : null}
        {linesQ.isError ? <div className="erp-card p-3 erp-tone-danger text-xs">Failed to load returnable lines.</div> : null}
        <div className="space-y-2 max-h-80 overflow-y-auto">
          {(linesQ.data ?? []).map((l) => {
            const avail = Math.max(0, Number(l.quantity ?? 0) - Number(l.returnedQuantity ?? 0));
            return (
              <div key={l.sourceLineId} className="erp-card p-2.5 grid grid-cols-1 sm:grid-cols-4 gap-2 items-end text-xs">
                <div className="sm:col-span-2">
                  <div className="font-bold">{l.description ?? l.code}</div>
                  <div className="erp-fg-neutral erp-mono">Sold: {l.quantity} • Returned: {l.returnedQuantity ?? 0} • Avail: {avail}</div>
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
                <FormField label="Reason" htmlFor={`rr-${l.sourceLineId}`}>
                  <ErpInput
                    id={`rr-${l.sourceLineId}`}
                    value={reasonMap[l.sourceLineId] ?? ''}
                    placeholder="Defective / Excess"
                    onChange={(e) => setReasonMap((p) => ({ ...p, [l.sourceLineId]: e.target.value }))}
                  />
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
