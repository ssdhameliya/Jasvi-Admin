import { useEffect, useMemo, useState, type DragEvent, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu, type ActionMenuItem } from '../../../components/erp/ActionMenu';
import {
  ErpButton,
  ErpDatePicker,
  ErpFileButton,
  ErpInput,
  ErpSelect,
  ErpTextarea,
  ErpToggleSwitch,
  FormField,
  StatusBadge,
} from '../../../components/erp/ErpControls';
import { ErpDataTable } from '../../../components/erp/ErpDataTable';
import { ErpProgressBar, ModalFrame } from '../../../components/erp/dialogs/ErpModals';
import { useToast } from '../../../components/erp/ToastProvider';
import { apiRequest, fetchAuthenticatedBlob, uploadBinary } from '../../../core/api/httpClient';
import type { PurchaseDto } from '../../../core/api/purchaseTypes';
import type { ReturnDetailsDto, ReturnRefundRowDto, ReturnSummaryDto, SaleDto } from '../../../core/api/salesTypes';
import { useAuth } from '../../../core/auth/permissions';
import { formatBusinessDate, formatInr, todayBusinessIso } from '../../../core/clock/businessClock';
import { buildCompanyEmailBranding, buildExecutiveEmailHtml, resolveEntitySenderProfiles } from '../../../core/comms/templateEngine';
import { useLookupValues } from '../../../core/lookups/useLookups';
import { useSettings } from '../../../core/settings/settingsStore';

interface MasterLookupItem {
  lookupValue: string;
  description?: string;
  active?: boolean;
}

const ALLOWED_PROOF_EXT = /\.(pdf|png|jpe?g)$/i;
const MAX_PROOF_BYTES = 25 * 1024 * 1024;

/**
 * Shared 1:1 web port of Jasvi-Desktop ReturnRefund.fxml + ReturnRefundController.java.
 * Used by both SalesReturnsPage and PurchaseReturnsPage so refund capture, proof management,
 * 9-column Refund History, BANK_RECONCILIATION lock, and email/WhatsApp advice status updates
 * stay completely unified.
 */
export function ReturnRefundModal({
  open,
  returnType,
  returnRow,
  onClose,
  onUpdated,
}: {
  open: boolean;
  returnType: 'SALES RETURN' | 'PURCHASE RETURN';
  returnRow: ReturnSummaryDto | null;
  onClose: () => void;
  onUpdated?: () => void;
}) {
  const isSales = returnType === 'SALES RETURN';
  const returnNo = returnRow?.no ?? '';
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { session, isAdmin, hasPermission, allowedSubSection } = useAuth();
  const { state: settings, getSetting } = useSettings();

  const canEdit = isAdmin || hasPermission(isSales ? 'SALES.EDIT' : 'PURCHASE.EDIT');
  const canEmail =
    isAdmin ||
    hasPermission(isSales ? 'SALES.EMAIL' : 'PURCHASE.EMAIL') ||
    allowedSubSection(isSales ? 'SALES' : 'PURCHASE', 'EMAIL') ||
    hasPermission('COMMUNICATION.CREATE');
  const canWhatsapp =
    isAdmin ||
    hasPermission(isSales ? 'SALES.WHATSAPP' : 'PURCHASE.WHATSAPP') ||
    allowedSubSection(isSales ? 'SALES' : 'PURCHASE', 'WHATSAPP') ||
    canEmail;

  const modesQ = useLookupValues('PAYMENT_MODE');
  const bankLookupsQ = useQuery({
    queryKey: ['master', 'lookups', 'BANK_ACCOUNT'],
    enabled: open && Boolean(returnNo),
    queryFn: async ({ signal }) =>
      (await apiRequest<MasterLookupItem[]>('/api/master/lookups/by-category-code?code=BANK_ACCOUNT', { signal })).data ?? [],
  });

  const detailsQ = useQuery({
    queryKey: ['returns', 'details', returnNo],
    enabled: open && Boolean(returnNo),
    queryFn: async ({ signal }) =>
      (await apiRequest<ReturnDetailsDto>(`/api/returns/details?no=${encodeURIComponent(returnNo)}`, { signal })).data,
  });

  const historyQ = useQuery({
    queryKey: ['returns', 'refunds', returnNo],
    enabled: open && Boolean(returnNo),
    queryFn: async ({ signal }) =>
      (await apiRequest<ReturnRefundRowDto[]>(`/api/returns/refund-rows?no=${encodeURIComponent(returnNo)}`, { signal })).data ?? [],
  });

  const det = detailsQ.data;
  const effectiveTotal = Number(det?.total ?? returnRow?.total ?? 0);
  const effectiveRefunded = Number(det?.refund ?? returnRow?.refund ?? 0);
  const remaining = Math.max(0, effectiveTotal - effectiveRefunded);
  const pctRefunded = effectiveTotal > 0 ? Math.min(100, (effectiveRefunded / effectiveTotal) * 100) : 0;
  const effectiveParty = det?.party ?? returnRow?.party ?? '';
  const effectiveInvoice = det?.invoice ?? returnRow?.invoice ?? '';
  const effectiveDate = det?.date ?? returnRow?.date ?? '';

  const [refundType, setRefundType] = useState<'FULL' | 'PARTIAL'>('FULL');
  const [form, setForm] = useState({
    date: todayBusinessIso(),
    amount: '',
    mode: '',
    reference: '',
    bankAccount: '',
    refundedParty: '',
    notes: '',
  });
  const [pendingProof, setPendingProof] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [confirmRemoveProof, setConfirmRemoveProof] = useState<ReturnRefundRowDto | null>(null);
  const [transmitCtx, setTransmitCtx] = useState<{
    row: ReturnRefundRowDto;
    sendEmail: boolean;
    sendWa: boolean;
    emailTo: string;
    waTo: string;
    subject: string;
    body: string;
    waMsg: string;
    loading: boolean;
  } | null>(null);

  const isCashMode = form.mode.trim().toLowerCase().includes('cash');
  const amountNum = Number(form.amount) || 0;
  const balanceAfter = Math.max(0, remaining - amountNum);

  const bankOptions = useMemo(
    () =>
      (bankLookupsQ.data ?? [])
        .filter((b) => b.active !== false && b.lookupValue?.trim())
        .map((b) => (b.description?.trim() ? `${b.lookupValue.trim()} - ${b.description.trim()}` : b.lookupValue.trim())),
    [bankLookupsQ.data]
  );

  const resetForm = () => {
    setRefundType('FULL');
    setPendingProof(null);
    setForm({
      date: todayBusinessIso(),
      amount: remaining > 0 ? remaining.toFixed(2) : '',
      mode: modesQ.data?.[0] ?? '',
      reference: '',
      bankAccount: '',
      refundedParty: effectiveParty,
      notes: '',
    });
  };

  useEffect(() => {
    if (!open || !returnNo) return;
    resetForm();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, returnNo]);

  useEffect(() => {
    if (open && remaining > 0 && !form.amount && refundType === 'FULL') {
      setForm((p) => ({ ...p, amount: remaining.toFixed(2) }));
    }
    if (open && effectiveParty && !form.refundedParty) {
      setForm((p) => ({ ...p, refundedParty: effectiveParty }));
    }
    if (open && !form.mode && modesQ.data?.length) {
      setForm((p) => ({ ...p, mode: modesQ.data?.[0] ?? '' }));
    }
  }, [open, remaining, effectiveParty, form.amount, form.refundedParty, form.mode, refundType, modesQ.data]);

  useEffect(() => {
    if (isCashMode && form.bankAccount) {
      setForm((p) => ({ ...p, bankAccount: '' }));
    }
  }, [isCashMode, form.bankAccount]);

  const acceptProof = (file: File | null) => {
    if (!file) return;
    if (!ALLOWED_PROOF_EXT.test(file.name)) {
      pushToast({ tone: 'danger', title: 'Invalid File Type', body: 'Allowed proof files: PDF, PNG, JPG, JPEG.' });
      return;
    }
    if (file.size > MAX_PROOF_BYTES) {
      pushToast({ tone: 'danger', title: 'File Too Large', body: 'Attachment is larger than 25 MB.' });
      return;
    }
    setPendingProof(file);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    const f = e.dataTransfer.files?.[0] ?? null;
    acceptProof(f);
  };

  const previewPendingProof = () => {
    if (!pendingProof) return;
    const url = URL.createObjectURL(pendingProof);
    window.open(url, '_blank', 'noopener');
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['returns'] });
    void qc.invalidateQueries({ queryKey: ['operations', isSales ? 'sales' : 'purchases'] });
    onUpdated?.();
  };

  const saveMut = useMutation({
    mutationFn: async () => {
      if (!returnNo) throw new Error('Return is not loaded.');
      if (!form.date.trim()) throw new Error('Refund date is required.');
      if (!form.mode.trim()) throw new Error('Payment mode is required.');
      if (!Number.isFinite(amountNum) || amountNum <= 0) throw new Error('Refund amount must be a finite number greater than zero.');
      if (amountNum > remaining + 0.001) throw new Error(`Refund amount exceeds remaining balance (${formatInr(remaining)}).`);
      if (!isCashMode && !form.bankAccount.trim()) throw new Error('Bank Account is required for non-cash refunds.');
      const res = await apiRequest<{ id?: number }>(`/api/returns/record-refund?no=${encodeURIComponent(returnNo)}`, {
        method: 'POST',
        body: {
          date: form.date,
          amount: amountNum,
          mode: form.mode.trim(),
          reference: form.reference.trim(),
          bankAccount: isCashMode ? '' : form.bankAccount.trim(),
          refundedParty: form.refundedParty.trim() || effectiveParty,
          notes: form.notes.trim(),
          refundType,
          createdBy: session?.username ?? 'User',
        },
      });
      let proofWarning: string | undefined;
      if (pendingProof && res.data?.id && res.data.id > 0 && !res.staged) {
        try {
          await uploadBinary(`/api/support/return-refunds/${res.data.id}/attachment-file`, pendingProof, pendingProof.name);
        } catch (err) {
          proofWarning = `Refund saved, but proof upload failed: ${err instanceof Error ? err.message : 'Error'}`;
        }
      }
      return { res, proofWarning };
    },
    onSuccess: ({ res, proofWarning }) => {
      pushToast({
        tone: res.staged || proofWarning ? 'warning' : 'success',
        title: res.staged ? 'Refund Staged (HTTP 202)' : proofWarning ? 'Refund Saved (Proof Warning)' : 'Refund Recorded',
        body: proofWarning ?? res.staged?.userMessage,
      });
      setPendingProof(null);
      setForm((p) => ({ ...p, reference: '', notes: '', amount: Math.max(0, remaining - amountNum).toFixed(2) }));
      invalidate();
      void detailsQ.refetch();
      void historyQ.refetch();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Refund Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const removeProofMut = useMutation({
    mutationFn: async (refundId: number) =>
      apiRequest(`/api/support/return-refunds/${refundId}/attachment-file`, { method: 'DELETE' }),
    onSuccess: () => {
      setConfirmRemoveProof(null);
      pushToast({ tone: 'success', title: 'Refund Proof Removed' });
      void historyQ.refetch();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Remove Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const openSavedProof = async (rf: ReturnRefundRowDto) => {
    try {
      const blob = await fetchAuthenticatedBlob(`/api/support/return-refunds/${rf.id}/attachment-file`, rf.attachment || 'proof.pdf');
      window.open(blob.blobUrl, '_blank', 'noopener');
      window.setTimeout(() => URL.revokeObjectURL(blob.blobUrl), 60_000);
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Proof Preview Failed', body: err instanceof Error ? err.message : 'Error' });
    }
  };

  const buildRefundAdviceCopy = (rf: ReturnRefundRowDto) => {
    const label = isSales ? 'Customer Refund Advice' : 'Supplier Refund Confirmation';
    const subject = `${label} — ${returnNo} (${settings.companyName})`;
    const body = [
      `Dear ${effectiveParty || rf.refundedParty || (isSales ? 'Customer' : 'Supplier')},`,
      '',
      `This confirms a refund of ${formatInr(rf.amount ?? 0)} processed on ${formatBusinessDate(rf.date)} against ${returnNo} (Original Doc: ${effectiveInvoice || '—'}).`,
      `Payment Mode: ${rf.mode || '—'} | Reference: ${rf.reference || '—'}`,
      `Return Total: ${formatInr(effectiveTotal)} | Total Refunded: ${formatInr(effectiveRefunded)} | Balance: ${formatInr(remaining)}`,
      rf.notes ? `Notes: ${rf.notes}` : '',
      '',
      `Regards,`,
      settings.companyName,
    ]
      .filter(Boolean)
      .join('\n');
    const waMsg = `${label} (${settings.companyName})\nReturn: ${returnNo}\nAmount: ${formatInr(rf.amount ?? 0)}\nDate: ${formatBusinessDate(rf.date)}\nMode: ${rf.mode || '—'}\nRef: ${rf.reference || '—'}\nRemaining Balance: ${formatInr(remaining)}`;
    return { label, subject, body, waMsg };
  };

  const previewEmailHtml = (rf: ReturnRefundRowDto) => {
    const { label, subject, body } = buildRefundAdviceCopy(rf);
    const html = buildExecutiveEmailHtml({
      ...buildCompanyEmailBranding(getSetting, settings.companyName),
      entityType: label.toUpperCase(),
      referenceNo: rf.reference || returnNo,
      recipient: `${effectiveParty} <${isSales ? 'customer' : 'supplier'}>`,
      partyName: effectiveParty || rf.refundedParty,
      originalDocumentNo: effectiveInvoice || undefined,
      paymentMode: rf.mode || undefined,
      paymentReference: rf.reference || undefined,
      hasDualBank: true,
      documentDate: formatBusinessDate(rf.date),
      totalAmount: formatInr(effectiveTotal),
      paidAmount: formatInr(rf.amount ?? 0),
      balanceAmount: formatInr(remaining),
      statusBadge: remaining <= 0.009 ? 'SETTLED' : 'REFUNDED',
      subject,
      body,
      formatMode: 'HTML',
    });
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    window.open(url, '_blank', 'noopener');
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  const openTransmitDialog = async (rf: ReturnRefundRowDto, sendEmail: boolean, sendWa: boolean) => {
    const { subject, body, waMsg } = buildRefundAdviceCopy(rf);
    setTransmitCtx({ row: rf, sendEmail, sendWa, emailTo: '', waTo: '', subject, body, waMsg, loading: true });
    let emailTo = returnRow?.email ?? '';
    let waTo = '';
    try {
      const em = await apiRequest<{ value?: string }>(`/api/support/returns/party-email?no=${encodeURIComponent(returnNo)}`);
      if (em.data?.value) emailTo = em.data.value;
    } catch { /* fallback */ }
    if (effectiveInvoice) {
      try {
        if (isSales) {
          const s = await apiRequest<SaleDto>(`/api/operations/sales/by-invoice?invoiceNo=${encodeURIComponent(effectiveInvoice)}`);
          waTo = s.data?.customer?.phone ?? '';
          if (!emailTo) emailTo = s.data?.customer?.email ?? '';
        } else {
          const p = await apiRequest<PurchaseDto>(`/api/operations/purchases/by-invoice?invoiceNo=${encodeURIComponent(effectiveInvoice)}`);
          waTo = p.data?.supplier?.phone ?? '';
          if (!emailTo) emailTo = p.data?.supplier?.email ?? '';
        }
      } catch { /* fallback */ }
    }
    setTransmitCtx((p) => (p ? { ...p, emailTo, waTo, loading: false } : null));
  };

  const transmitMut = useMutation({
    mutationFn: async () => {
      if (!transmitCtx) return;
      const { row, sendEmail, sendWa, emailTo, waTo, subject, body, waMsg } = transmitCtx;
      if (!sendEmail && !sendWa) throw new Error('Select at least one channel (Email or WhatsApp).');
      const errors: string[] = [];
      const senderProfiles = resolveEntitySenderProfiles(getSetting, settings.companyName);
      if (sendEmail) {
        if (!emailTo.trim()) throw new Error('Enter a valid recipient email address.');
        try {
          const htmlBody = buildExecutiveEmailHtml({
            ...buildCompanyEmailBranding(getSetting, settings.companyName),
            entityType: isSales ? 'CUSTOMER REFUND ADVICE' : 'SUPPLIER REFUND ADVICE',
            referenceNo: row.reference || returnNo,
            recipient: emailTo.trim(),
            partyName: effectiveParty || row.refundedParty,
            originalDocumentNo: effectiveInvoice || undefined,
            paymentMode: row.mode || undefined,
            paymentReference: row.reference || undefined,
            hasDualBank: true,
            documentDate: formatBusinessDate(row.date),
            totalAmount: formatInr(effectiveTotal),
            paidAmount: formatInr(row.amount ?? 0),
            balanceAmount: formatInr(remaining),
            statusBadge: remaining <= 0.009 ? 'SETTLED' : 'REFUNDED',
            subject: subject.trim(),
            body,
            formatMode: 'HTML',
          });
          const res = await apiRequest<{ success?: boolean; message?: string }>('/api/authority/email', {
            method: 'POST',
            body: {
              recipient: emailTo.trim(),
              subject: subject.trim(),
              body: htmlBody,
              senderEmail: senderProfiles[0]?.email,
              senderDisplayName: senderProfiles[0]?.displayName,
              entityType: returnType.replace(' ', '_'),
              referenceNo: returnNo,
            },
          });
          if (res.data && res.data.success === false) throw new Error(res.data.message ?? 'Email rejected.');
          await apiRequest(`/api/returns/refunds/${row.id}/email-status?status=SENT`, { method: 'PUT' });
        } catch (err) {
          errors.push(`Email: ${err instanceof Error ? err.message : 'Failed'}`);
          await apiRequest(`/api/returns/refunds/${row.id}/email-status?status=FAILED`, { method: 'PUT' }).catch(() => undefined);
        }
      }
      if (sendWa) {
        if (!waTo.trim()) throw new Error('Enter a valid WhatsApp phone number.');
        try {
          const res = await apiRequest<{ success?: boolean; message?: string }>('/api/authority/whatsapp/send-document', {
            method: 'POST',
            body: {
              documentType: returnType.replace(' ', '_'),
              documentNumber: returnNo,
              documentId: row.id,
              recipientPhone: waTo.trim(),
              customMessage: waMsg,
              dispatchLabel: isSales ? 'Refund Advice' : 'Refund Confirmation',
            },
          });
          if (res.data && res.data.success === false) throw new Error(res.data.message ?? 'WhatsApp rejected.');
          await apiRequest(`/api/returns/refunds/${row.id}/whatsapp-status?status=SENT`, { method: 'PUT' });
        } catch (err) {
          errors.push(`WhatsApp: ${err instanceof Error ? err.message : 'Failed'}`);
          await apiRequest(`/api/returns/refunds/${row.id}/whatsapp-status?status=FAILED`, { method: 'PUT' }).catch(() => undefined);
        }
      }
      if (errors.length > 0) throw new Error(errors.join(' | '));
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Refund Advice Transmitted', body: returnNo });
      setTransmitCtx(null);
      void historyQ.refetch();
    },
    onError: (err) => {
      pushToast({ tone: 'danger', title: 'Transmission Issue', body: err instanceof Error ? err.message : 'Error' });
      void historyQ.refetch();
    },
  });

  const historyColumns = useMemo<ColumnDef<ReturnRefundRowDto>[]>(
    () => [
      { accessorKey: 'date', header: 'Refund Date', cell: ({ row }) => formatBusinessDate(row.original.date) },
      { accessorKey: 'mode', header: 'Mode', cell: ({ row }) => <StatusBadge status={row.original.mode || 'REFUND'} tone="info" /> },
      { accessorKey: 'reference', header: 'Ref No.', cell: ({ row }) => <span className="erp-mono">{row.original.reference || '—'}</span> },
      { accessorKey: 'refundedParty', header: isSales ? 'Refunded To' : 'Received From', cell: ({ row }) => row.original.refundedParty || effectiveParty || '—' },
      { accessorKey: 'amount', header: 'Amount (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-success font-bold">{formatInr(row.original.amount ?? 0)}</span>, meta: { align: 'right' } },
      { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.refundType === 'BANK_RECONCILIATION' ? 'Reconciled' : (row.original.status || 'RECORDED')} tone={row.original.refundType === 'BANK_RECONCILIATION' ? 'teal' : 'success'} />, meta: { align: 'center' } },
      {
        accessorKey: 'emailStatus',
        header: 'Email Status',
        cell: ({ row }) => (
          <div className="flex flex-col gap-0.5 items-center">
            <StatusBadge status={row.original.emailStatus || 'PENDING'} tone={row.original.emailStatus === 'SENT' ? 'success' : row.original.emailStatus === 'FAILED' ? 'danger' : 'neutral'} />
            {row.original.whatsappStatus ? <StatusBadge status={`WA: ${row.original.whatsappStatus}`} tone={row.original.whatsappStatus === 'SENT' ? 'success' : 'neutral'} /> : null}
          </div>
        ),
        meta: { align: 'center' },
      },
      { accessorKey: 'notes', header: 'Notes', cell: ({ row }) => row.original.notes || '—' },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => {
          const r = row.original;
          const noProof = !r.attachment?.trim();
          const isBankRecon = (r.refundType ?? '').toUpperCase() === 'BANK_RECONCILIATION';
          const emailSent = (r.emailStatus ?? '').toUpperCase() === 'SENT';
          const waSent = (r.whatsappStatus ?? '').toUpperCase() === 'SENT';
          const items: ActionMenuItem[] = [
            { id: 'prev', label: 'Preview Proof', icon: 'view', disabled: noProof, onSelect: () => void openSavedProof(r) },
            { id: 'rm', label: isBankRecon ? 'Remove Proof (Bank-Locked)' : 'Remove Proof', icon: 'delete', disabled: noProof || isBankRecon || !canEdit, onSelect: () => setConfirmRemoveProof(r) },
            { id: 'both', label: 'Transmit Advice (Email & WhatsApp)', icon: 'send', dividerBefore: true, disabled: !canEmail && !canWhatsapp, onSelect: () => void openTransmitDialog(r, canEmail, canWhatsapp) },
            { id: 'em', label: emailSent ? 'Resend Refund Advice Email' : 'Send Refund Advice Email', icon: 'email', disabled: !canEmail, onSelect: () => void openTransmitDialog(r, true, false) },
            { id: 'wa', label: waSent ? 'Resend WhatsApp Refund' : 'Send WhatsApp Refund', icon: 'whatsapp', disabled: !canWhatsapp, onSelect: () => void openTransmitDialog(r, false, true) },
            { id: 'html', label: 'Preview Refund Email HTML', icon: 'view', onSelect: () => previewEmailHtml(r) },
          ];
          return <ActionMenu items={items} />;
        },
        meta: { align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isSales, effectiveParty, canEdit, canEmail, canWhatsapp]
  );

  const historyRows = historyQ.data ?? [];

  return (
    <>
      <ModalFrame
        open={open}
        size="workspace"
        icon="payment"
        title={isSales ? 'Sales Return Refund' : 'Purchase Return Refund'}
        subtitle="Record refund • review history • manage proof documents"
        onClose={onClose}
      >
        <div className="space-y-4">
          {/* Overview + Summary Row (1:1 ReturnRefund.fxml) */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            <div className="erp-card p-3 lg:col-span-2 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div><div className="erp-fg-neutral">Return No.</div><div className="erp-mono font-bold erp-fg-primary">{returnNo || '—'}</div></div>
              <div><div className="erp-fg-neutral">{isSales ? 'Customer' : 'Supplier'}</div><div className="font-semibold">{effectiveParty || '—'}</div></div>
              <div><div className="erp-fg-neutral">Original Doc</div><div className="erp-mono erp-fg-indigo">{effectiveInvoice || '—'}</div></div>
              <div><div className="erp-fg-neutral">Return Date</div><div>{formatBusinessDate(effectiveDate)}</div></div>
            </div>
            <div className="erp-card p-3 space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold">Refund Summary</span>
                <span className="erp-mono erp-fg-success font-bold">{pctRefunded.toFixed(0)}% refunded</span>
              </div>
              <ErpProgressBar percent={pctRefunded} tone={pctRefunded >= 100 ? 'success' : 'warning'} />
              <div className="flex flex-wrap justify-between gap-2 pt-0.5">
                <span>Total: <strong className="erp-mono">{formatInr(effectiveTotal)}</strong></span>
                <span>Refunded: <strong className="erp-mono erp-fg-success">{formatInr(effectiveRefunded)}</strong></span>
                <span>Balance: <strong className="erp-mono erp-fg-danger">{formatInr(remaining)}</strong></span>
              </div>
            </div>
          </div>

          {/* Record Refund Form */}
          <form className="erp-card p-3.5 space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); saveMut.mutate(); }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-4">
                <ErpToggleSwitch
                  checked={refundType === 'FULL'}
                  onChange={(checked) => {
                    const next = checked ? 'FULL' : 'PARTIAL';
                    setRefundType(next);
                    if (checked) setForm((p) => ({ ...p, amount: remaining.toFixed(2) }));
                  }}
                  label={refundType === 'FULL' ? 'Full Refund' : 'Partial Refund'}
                  tone={refundType === 'FULL' ? 'success' : 'warning'}
                />
                <ErpButton size="sm" roleVariant={refundType === 'FULL' ? 'primary' : 'ghost'} onClick={() => { setRefundType('FULL'); setForm((p) => ({ ...p, amount: remaining.toFixed(2) })); }}>Full</ErpButton>
                <ErpButton size="sm" roleVariant={refundType === 'PARTIAL' ? 'primary' : 'ghost'} onClick={() => setRefundType('PARTIAL')}>Partial</ErpButton>
              </div>
              <div className="text-xs erp-mono font-bold erp-fg-warning">
                Remaining: {formatInr(remaining)} • Balance After: {formatInr(balanceAfter)}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <FormField label="Refund Date" icon="calendar" required htmlFor="rr-dt">
                <ErpDatePicker id="rr-dt" value={form.date} onChange={(v) => setForm((p) => ({ ...p, date: v }))} />
              </FormField>
              <FormField label={isSales ? 'Amount Refunded' : 'Refund Received'} icon="amount" required htmlFor="rr-amt">
                <ErpInput
                  id="rr-amt"
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={remaining.toFixed(2)}
                  value={form.amount}
                  onChange={(e) => {
                    const v = e.target.value;
                    setForm((p) => ({ ...p, amount: v }));
                    setRefundType(Number(v) >= remaining - 0.009 ? 'FULL' : 'PARTIAL');
                  }}
                />
              </FormField>
              <FormField label="Payment Mode" icon="wallet" required htmlFor="rr-mode">
                <ErpSelect id="rr-mode" value={form.mode} onChange={(e) => setForm((p) => ({ ...p, mode: e.target.value }))}>
                  <option value="">{modesQ.isLoading ? 'Loading modes...' : 'Select Mode...'}</option>
                  {(modesQ.data ?? []).map((m) => <option key={m} value={m}>{m}</option>)}
                </ErpSelect>
              </FormField>
              <FormField label="Bank Account" icon="bank" required={!isCashMode} htmlFor="rr-bank">
                <ErpSelect id="rr-bank" disabled={isCashMode} value={form.bankAccount} onChange={(e) => setForm((p) => ({ ...p, bankAccount: e.target.value }))}>
                  <option value="">{isCashMode ? 'N/A (Cash Mode)' : 'Select Bank Account...'}</option>
                  {bankOptions.map((b) => <option key={b} value={b}>{b}</option>)}
                </ErpSelect>
              </FormField>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <FormField label={isSales ? 'Refunded To' : 'Received From'} icon={isSales ? 'customer' : 'supplier'} required htmlFor="rr-party">
                <ErpInput id="rr-party" value={form.refundedParty} onChange={(e) => setForm((p) => ({ ...p, refundedParty: e.target.value }))} />
              </FormField>
              <FormField label="Reference / UTR No." icon="tag" htmlFor="rr-ref">
                <ErpInput id="rr-ref" value={form.reference} placeholder="Bank UTR / Cheque / Ref" onChange={(e) => setForm((p) => ({ ...p, reference: e.target.value }))} />
              </FormField>
              <FormField label="Notes" icon="edit" htmlFor="rr-notes">
                <ErpTextarea id="rr-notes" rows={1} value={form.notes} onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))} />
              </FormField>
            </div>

            {/* Drag-and-Drop Proof Zone (25 MB) */}
            <div
              className={`imp-drop-zone ${dragOver ? 'imp-drop-zone-active' : ''} flex flex-wrap items-center justify-between gap-2 text-xs`}
              onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={handleDrop}
            >
              <div>
                <div className="font-semibold">Refund Proof Attachment (PDF, PNG, JPG, JPEG — max 25 MB)</div>
                <div className="erp-fg-neutral">{pendingProof ? `${pendingProof.name} (${Math.max(1, Math.round(pendingProof.size / 1024))} KB)` : 'No file selected — drag & drop or browse'}</div>
              </div>
              <div className="flex flex-wrap gap-2">
                <ErpFileButton accept=".pdf,.png,.jpg,.jpeg" label="Browse Proof" icon="attachment" roleVariant="secondary" onFile={acceptProof} />
                {pendingProof ? (
                  <>
                    <ErpButton size="sm" roleVariant="view" icon="view" onClick={previewPendingProof}>Preview</ErpButton>
                    <ErpButton size="sm" roleVariant="delete" icon="delete" onClick={() => setPendingProof(null)}>Remove</ErpButton>
                  </>
                ) : null}
              </div>
            </div>

            <div className="flex flex-wrap justify-between gap-2">
              <ErpButton roleVariant="ghost" size="sm" icon="refresh" onClick={resetForm}>Reset</ErpButton>
              <div className="flex gap-2">
                <ErpButton roleVariant="ghost" onClick={onClose}>Close</ErpButton>
                <ErpButton type="submit" roleVariant="save" icon="payment" disabled={saveMut.isPending || !canEdit || remaining <= 0.009}>
                  Record Refund
                </ErpButton>
              </div>
            </div>
          </form>

          {/* 9-Column Refund History Table (1:1 ReturnRefund.fxml) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="font-bold text-sm">Refund History</div>
              <StatusBadge status={`${historyRows.length} ${historyRows.length === 1 ? 'Refund' : 'Refunds'}`} tone="info" />
            </div>
            <ErpDataTable
              data={historyRows}
              columns={historyColumns}
              isLoading={historyQ.isLoading}
              hideCsvButton
              onRowClick={(r) => {
                if (r.attachment?.trim()) void openSavedProof(r);
                else previewEmailHtml(r);
              }}
              emptyMessage="No refunds recorded yet for this return."
            />
          </div>
        </div>
      </ModalFrame>

      {/* Remove Saved Proof Confirmation */}
      <ModalFrame open={Boolean(confirmRemoveProof)} size="sm" title="Remove Refund Proof" icon="warning" onClose={() => setConfirmRemoveProof(null)}>
        <div className="space-y-3 text-xs">
          <p className="m-0">Remove the saved proof document from refund <strong>{confirmRemoveProof?.reference || `#${confirmRemoveProof?.id}`}</strong>?</p>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setConfirmRemoveProof(null)}>Cancel</ErpButton>
            <ErpButton roleVariant="delete" disabled={removeProofMut.isPending} onClick={() => { if (confirmRemoveProof) removeProofMut.mutate(confirmRemoveProof.id); }}>Remove Proof</ErpButton>
          </div>
        </div>
      </ModalFrame>

      {/* Transmit Refund Advice Modal (Email &/or WhatsApp) */}
      <ModalFrame
        open={Boolean(transmitCtx)}
        size="lg"
        icon="send"
        title={`Transmit Refund Advice — ${returnNo}`}
        subtitle="Dispatches advice and updates refund email / WhatsApp delivery status"
        onClose={() => setTransmitCtx(null)}
      >
        {transmitCtx ? (
          <form className="space-y-3 text-xs" onSubmit={(e: FormEvent) => { e.preventDefault(); transmitMut.mutate(); }}>
            <div className="flex flex-wrap gap-4">
              <ErpToggleSwitch checked={transmitCtx.sendEmail} onChange={(v) => setTransmitCtx((p) => (p ? { ...p, sendEmail: v } : null))} label="Email" tone="info" />
              <ErpToggleSwitch checked={transmitCtx.sendWa} onChange={(v) => setTransmitCtx((p) => (p ? { ...p, sendWa: v } : null))} label="WhatsApp" tone="success" />
            </div>
            {transmitCtx.sendEmail ? (
              <div className="erp-card p-3 space-y-2">
                <FormField label="Recipient Email" icon="email" required htmlFor="tr-em">
                  <ErpInput id="tr-em" value={transmitCtx.emailTo} disabled={transmitCtx.loading} placeholder="party@company.com" onChange={(e) => setTransmitCtx((p) => (p ? { ...p, emailTo: e.target.value } : null))} />
                </FormField>
                <FormField label="Subject" icon="tag" htmlFor="tr-sub">
                  <ErpInput id="tr-sub" value={transmitCtx.subject} onChange={(e) => setTransmitCtx((p) => (p ? { ...p, subject: e.target.value } : null))} />
                </FormField>
                <FormField label="Message" htmlFor="tr-body">
                  <ErpTextarea id="tr-body" rows={4} value={transmitCtx.body} onChange={(e) => setTransmitCtx((p) => (p ? { ...p, body: e.target.value } : null))} />
                </FormField>
              </div>
            ) : null}
            {transmitCtx.sendWa ? (
              <div className="erp-card p-3 space-y-2">
                <FormField label="WhatsApp Number" icon="whatsapp" required htmlFor="tr-wa">
                  <ErpInput id="tr-wa" value={transmitCtx.waTo} disabled={transmitCtx.loading} placeholder="+91..." onChange={(e) => setTransmitCtx((p) => (p ? { ...p, waTo: e.target.value } : null))} />
                </FormField>
                <FormField label="WhatsApp Message" htmlFor="tr-wam">
                  <ErpTextarea id="tr-wam" rows={3} value={transmitCtx.waMsg} onChange={(e) => setTransmitCtx((p) => (p ? { ...p, waMsg: e.target.value } : null))} />
                </FormField>
              </div>
            ) : null}
            <div className="flex justify-end gap-2">
              <ErpButton roleVariant="ghost" onClick={() => setTransmitCtx(null)}>Cancel</ErpButton>
              <ErpButton type="button" roleVariant="secondary" icon="view" onClick={() => previewEmailHtml(transmitCtx.row)}>Preview HTML</ErpButton>
              <ErpButton type="submit" roleVariant="save" icon="send" disabled={transmitMut.isPending || transmitCtx.loading}>Transmit</ErpButton>
            </div>
          </form>
        ) : null}
      </ModalFrame>
    </>
  );
}
