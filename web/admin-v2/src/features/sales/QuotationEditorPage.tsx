import { useEffect, useMemo, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ErpButton, ErpDatePicker, ErpInput, ErpSelect, ErpTextarea, FormField, StatusBadge } from '../../components/erp/ErpControls';
import { useToast } from '../../components/erp/ToastProvider';
import { useAppDialog } from '../../components/erp/dialogs/AppDialogProvider';
import { DocumentEntryTemplate } from '../../components/templates/PageTemplates';
import { apiRequest, fetchAuthenticatedBlob, uploadBinary } from '../../core/api/httpClient';
import type { QuoteBootstrapDto, QuoteDto, QuoteLineDto } from '../../core/api/salesTypes';
import { useAuth } from '../../core/auth/permissions';
import { formatInr, todayBusinessIso } from '../../core/clock/businessClock';
import { handleWorkflowEnterKey } from '../../core/keyboard/shortcuts';
import { calculateDocumentTotals, calculateLine } from '../../core/math/calculationEngine';

interface MasterItemChoice {
  code: string;
  description: string;
  category?: string;
  hsn?: string;
  unit?: string;
  rate: number;
  gst: number;
  discount: number;
}

const EMPTY_Q_LINE: QuoteLineDto = { code: '', description: '', category: '', hsn: '', unit: '', quantity: 1, rate: 0, gst: 0, discount: 0, total: 0 };

export function QuotationEditorPage({
  quotationId,
  initialEnquiry,
  onDone,
}: {
  quotationId?: number;
  initialEnquiry?: {
    enquiryId: number;
    enquiryNo?: string;
    customerId?: number;
    customerName?: string;
    suggestedSource?: string;
    suggestedRemarks?: string;
    subject?: string;
  };
  onDone: () => void;
}) {
  const { pushToast } = useToast();
  const { confirm } = useAppDialog();
  const qc = useQueryClient();
  const { session } = useAuth();
  const actor = session?.displayName || session?.username || 'System';

  const bootQ = useQuery({
    queryKey: ['quotations', 'bootstrap', quotationId ?? 'new'],
    queryFn: async ({ signal }) =>
      (await apiRequest<QuoteBootstrapDto>(`/api/quotations/editor-bootstrap${quotationId ? `?id=${quotationId}` : ''}`, { signal })).data,
  });

  const [itemQuery, setItemQuery] = useState('');
  const [debouncedItemQuery, setDebouncedItemQuery] = useState('');

  useEffect(() => {
    const t = setTimeout(() => setDebouncedItemQuery(itemQuery.trim()), 170);
    return () => clearTimeout(t);
  }, [itemQuery]);

  const itemsQ = useQuery({
    queryKey: ['quotations', 'item-choices', debouncedItemQuery],
    queryFn: async ({ signal }) =>
      (await apiRequest<MasterItemChoice[]>(`/api/quotations/items/search?q=${encodeURIComponent(debouncedItemQuery)}&limit=50`, { signal })).data ?? [],
  });

  const [customerId, setCustomerId] = useState('');
  const [date, setDate] = useState(() => todayBusinessIso());
  const [valid, setValid] = useState(() => todayBusinessIso(30));
  const [salesperson] = useState(actor);
  const [source, setSource] = useState('');
  const [followUp, setFollowUp] = useState(() => todayBusinessIso(7));
  const [remarks, setRemarks] = useState(initialEnquiry?.suggestedRemarks ?? initialEnquiry?.subject ?? '');
  const [lines, setLines] = useState<QuoteLineDto[]>([{ ...EMPTY_Q_LINE }]);
  const [rowVersion, setRowVersion] = useState(0);
  const [savedQuoteId, setSavedQuoteId] = useState<number | undefined>(quotationId);
  const [hydratedKey, setHydratedKey] = useState<string>('');
  const [pendingAttachment, setPendingAttachment] = useState<File | null>(null);
  const [removeAttachmentFlag, setRemoveAttachmentFlag] = useState(false);

  const currentKey = String(quotationId ?? `new-${initialEnquiry?.enquiryId ?? 0}`);

  useEffect(() => {
    const b = bootQ.data;
    if (!b || hydratedKey === currentKey) return;
    setHydratedKey(currentKey);
    if (b.quote) {
      setCustomerId(String(b.quote.customerId));
      if (b.quote.date) setDate(b.quote.date);
      setValid(b.quote.valid ?? todayBusinessIso(30));
      setSource(b.quote.source ?? '');
      setFollowUp(b.quote.followUp ?? '');
      setRemarks(b.quote.remarks ?? '');
      setRowVersion(b.quote.rowVersion ?? 0);
      setSavedQuoteId(b.quote.id);
      if (b.lines?.length) setLines(b.lines);
    } else {
      if (initialEnquiry?.customerId) setCustomerId(String(initialEnquiry.customerId));
      if (initialEnquiry?.suggestedSource) {
        setSource(initialEnquiry.suggestedSource);
      } else if (b.sources?.length) {
        setSource(b.sources[0] ?? '');
      }
      if (initialEnquiry?.suggestedRemarks ?? initialEnquiry?.subject) {
        setRemarks(initialEnquiry.suggestedRemarks ?? initialEnquiry.subject ?? '');
      }
    }
  }, [bootQ.data, hydratedKey, currentKey, initialEnquiry, actor]);

  const calc = useMemo(
    () => calculateDocumentTotals(lines.map((l) => ({ quantity: l.quantity, rate: l.rate, discountPercent: l.discount, taxPercent: l.gst })), [], 'GST', false),
    [lines]
  );

  const sourcesList = useMemo(() => {
    const base = bootQ.data?.sources ?? [];
    return source && !base.includes(source) ? [...base, source] : base;
  }, [bootQ.data?.sources, source]);

  const saveMut = useMutation({
    mutationFn: async () => {
      if (!customerId) throw new Error('Select a customer.');
      const cust = (bootQ.data?.customers ?? []).find((c) => String(c.id) === customerId);
      if (cust?.enquiryOnly) throw new Error('Selected customer is Enquiry-Only without GSTIN. Complete GSTIN first.');
      if (!source.trim()) throw new Error('Select a quotation source.');
      if (!date.trim() || !valid.trim()) throw new Error('Quote Date and Valid Until are required.');
      if (valid < date) throw new Error('Valid Until cannot be before Quote Date.');

      const validLines = lines.filter((l) => l.code.trim() || l.description.trim());
      if (validLines.length === 0) throw new Error('Add at least one valid line item.');
      for (const l of validLines) {
        if (!Number.isFinite(l.quantity) || l.quantity <= 0) throw new Error(`Quantity must be > 0 for ${l.code || l.description}.`);
        if (!Number.isFinite(l.rate) || l.rate < 0) throw new Error(`Rate cannot be negative for ${l.code || l.description}.`);
        if (!Number.isFinite(l.discount) || l.discount < 0 || l.discount > 100) throw new Error(`Discount % must be 0–100 for ${l.code || l.description}.`);
        if (!Number.isFinite(l.gst) || l.gst < 0 || l.gst > 100) throw new Error(`GST % must be 0–100 for ${l.code || l.description}.`);
      }

      const targetId = savedQuoteId ?? quotationId;
      const res = await apiRequest<QuoteDto>(targetId ? `/api/quotations/${targetId}` : '/api/quotations', {
        method: targetId ? 'PUT' : 'POST',
        body: {
          id: targetId ?? null,
          date,
          valid,
          customerId: Number(customerId),
          subtotal: calc.taxableAmount,
          discountAmount: calc.discountAmount,
          gstAmount: calc.totalTax,
          total: calc.grandTotal,
          remarks: remarks.trim(),
          followUp: followUp || null,
          salesperson: salesperson.trim() || actor,
          createdBy: actor,
          source: source.trim(),
          lines: validLines.map((l) => {
            const lr = calculateLine({ quantity: l.quantity, rate: l.rate, discountPercent: l.discount, taxPercent: l.gst });
            return { ...l, total: lr.totalAmount };
          }),
          rowVersion,
          sourceEnquiryId: initialEnquiry?.enquiryId ?? null,
        },
      });

      const finalId = res.data?.id ?? targetId;
      const finalRv = res.data?.rowVersion ?? rowVersion;
      if (finalId) setSavedQuoteId(finalId);
      setRowVersion(finalRv);
      let attWarn: string | undefined;
      if (finalId && !res.staged) {
        try {
          if (removeAttachmentFlag && !pendingAttachment) {
            await apiRequest(`/api/support/documents/QUOTATION/${finalId}/attachment-file?rowVersion=${finalRv}`, { method: 'DELETE' });
          } else if (pendingAttachment) {
            await uploadBinary(`/api/support/documents/QUOTATION/${finalId}/attachment-file?rowVersion=${finalRv}`, pendingAttachment, pendingAttachment.name);
          }
        } catch (err) {
          attWarn = `Quotation saved, but attachment sync failed: ${err instanceof Error ? err.message : 'Error'}`;
        }
      }
      return { res, attWarn };
    },
    onSuccess: ({ res, attWarn }) => {
      void qc.invalidateQueries({ queryKey: ['quotations'] });
      void qc.invalidateQueries({ queryKey: ['enquiries'] });
      if (res.staged) {
        if (pendingAttachment || removeAttachmentFlag) {
          pushToast({ tone: 'warning', title: 'Attachment Not Staged', body: 'Apply attachment changes after Maker/Checker approval.' });
        }
        return;
      }
      if (attWarn) {
        pushToast({ tone: 'warning', title: 'Attachment Warning', body: attWarn });
        return;
      }
      pushToast({ tone: 'success', title: 'Quotation Saved', body: res.data?.no });
      onDone();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const pickItem = (idx: number, code: string) => {
    const it = (itemsQ.data ?? []).find((x) => x.code === code);
    setLines((prev) =>
      prev.map((l, i) => {
        if (i !== idx) return l;
        if (!it) return { ...l, code };
        const lr = calculateLine({ quantity: l.quantity, rate: it.rate, discountPercent: it.discount, taxPercent: it.gst });
        return { ...l, code: it.code, description: it.description, category: it.category, hsn: it.hsn, unit: it.unit, rate: it.rate, gst: it.gst, discount: it.discount, total: lr.totalAmount };
      })
    );
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLFormElement>) => {
    if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 's' || e.key === 'Enter')) {
      e.preventDefault();
      if (!saveMut.isPending) saveMut.mutate();
      return;
    }
    if (e.key === 'F2') {
      e.preventDefault();
      document.getElementById('qe-item-q')?.focus();
      return;
    }
    handleWorkflowEnterKey(e);
  };

  const title = quotationId
    ? `Edit Quotation`
    : initialEnquiry
      ? 'New Quotation (From Enquiry)'
      : 'Create Quotation';
  const subtitle = bootQ.data?.quote
    ? `${bootQ.data.quote.no} | ${bootQ.data.quote.customer}`
    : initialEnquiry
      ? `Enquiry ${initialEnquiry.enquiryNo ?? initialEnquiry.enquiryId} | ${initialEnquiry.customerName ?? ''}`
      : 'Create a customer quotation using Master Data values';

  const handleCancel = async () => {
    const hasEdits = Boolean(customerId || remarks.trim() || pendingAttachment || removeAttachmentFlag || lines.some((l) => l.code || l.description));
    if (hasEdits) {
      const ok = await confirm({
        title: 'Discard Unsaved Quotation?',
        message: 'Leaving now will discard your unsaved quotation edits.',
        confirmLabel: 'Discard & Exit',
      });
      if (!ok) return;
    }
    onDone();
  };

  return (
    <DocumentEntryTemplate
      title={title}
      subtitle={subtitle}
      icon="quotation"
      actions={
        <div className="flex gap-2">
          <ErpButton roleVariant="secondary" size="sm" icon="cancel" disabled={saveMut.isPending} onClick={() => { void handleCancel(); }}>Cancel</ErpButton>
          <ErpButton roleVariant="save" size="sm" icon="save" disabled={saveMut.isPending || (Boolean(quotationId) && bootQ.isLoading)} onClick={() => saveMut.mutate()}>
            {saveMut.isPending ? 'Saving...' : 'Save'}
          </ErpButton>
        </div>
      }
      primaryColumn={
        <form data-workflow-form className="space-y-4" onKeyDown={handleKeyDown} onSubmit={(e: FormEvent) => { e.preventDefault(); if (!saveMut.isPending) saveMut.mutate(); }}>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <FormField label="Customer" icon="customer" required htmlFor="qe-c">
              <ErpSelect id="qe-c" value={customerId} disabled={saveMut.isPending} onChange={(e) => setCustomerId(e.target.value)}>
                <option value="">Select Customer...</option>
                {(bootQ.data?.customers ?? []).map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.name} ({c.code}){c.enquiryOnly ? ' [ENQUIRY • NO GSTIN]' : ''}
                  </option>
                ))}
              </ErpSelect>
            </FormField>
            <FormField label="Quote Date" icon="calendar" required htmlFor="qe-d"><ErpDatePicker id="qe-d" value={date} disabled={saveMut.isPending} onChange={setDate} /></FormField>
            <FormField label="Valid Until" icon="calendar" required htmlFor="qe-v"><ErpDatePicker id="qe-v" value={valid} disabled={saveMut.isPending} onChange={setValid} /></FormField>
            <FormField label="Source" icon="tag" required htmlFor="qe-src">
              <ErpSelect id="qe-src" value={source} disabled={saveMut.isPending} onChange={(e) => setSource(e.target.value)}>
                <option value="">Select Source...</option>
                {sourcesList.map((s) => <option key={s} value={s}>{s}</option>)}
              </ErpSelect>
            </FormField>
            <FormField label="Follow-Up Date" icon="clock" htmlFor="qe-fu"><ErpDatePicker id="qe-fu" value={followUp} disabled={saveMut.isPending} onChange={setFollowUp} /></FormField>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap justify-between items-center gap-2">
              <strong className="text-sm">Lines ({lines.length})</strong>
              <div className="flex items-center gap-2">
                <ErpInput id="qe-item-q" placeholder="Search items (F2)..." value={itemQuery} onChange={(e) => setItemQuery(e.target.value)} />
                <ErpButton size="sm" roleVariant="create" icon="create" disabled={saveMut.isPending} onClick={() => setLines((p) => [...p, { ...EMPTY_Q_LINE }])}>Add Line</ErpButton>
              </div>
            </div>
            {lines.map((l, idx) => {
              const lr = calculateLine({ quantity: l.quantity, rate: l.rate, discountPercent: l.discount, taxPercent: l.gst });
              return (
                <div key={idx} className="erp-card p-2.5 space-y-2">
                  <div className="grid grid-cols-2 sm:grid-cols-7 gap-2 items-end">
                    <div className="col-span-2">
                      <ErpSelect value={l.code} disabled={saveMut.isPending} onChange={(e) => pickItem(idx, e.target.value)}>
                        <option value="">{itemsQ.isLoading ? 'Searching items...' : 'Pick Item...'}</option>
                        {l.code && !(itemsQ.data ?? []).some((x) => x.code === l.code) ? (
                          <option value={l.code}>{l.code} — {l.description}</option>
                        ) : null}
                        {(itemsQ.data ?? []).map((it) => <option key={it.code} value={it.code}>{it.code} — {it.description}</option>)}
                      </ErpSelect>
                    </div>
                    <ErpInput type="number" step="0.01" min="0.01" placeholder="Qty" disabled={saveMut.isPending} value={String(l.quantity)} onChange={(e) => setLines((p) => p.map((x, i) => (i === idx ? { ...x, quantity: Number(e.target.value) || 0 } : x)))} />
                    <ErpInput type="number" step="0.01" min="0" placeholder="Rate" disabled={saveMut.isPending} value={String(l.rate)} onChange={(e) => setLines((p) => p.map((x, i) => (i === idx ? { ...x, rate: Number(e.target.value) || 0 } : x)))} />
                    <ErpInput type="number" step="0.01" min="0" max="100" placeholder="Disc %" disabled={saveMut.isPending} value={String(l.discount)} onChange={(e) => setLines((p) => p.map((x, i) => (i === idx ? { ...x, discount: Number(e.target.value) || 0 } : x)))} />
                    <ErpInput type="number" step="0.01" min="0" max="100" placeholder="GST %" disabled={saveMut.isPending} value={String(l.gst)} onChange={(e) => setLines((p) => p.map((x, i) => (i === idx ? { ...x, gst: Number(e.target.value) || 0 } : x)))} />
                    <ErpButton size="sm" roleVariant="delete" icon="delete" disabled={saveMut.isPending || lines.length === 1} onClick={() => setLines((p) => p.filter((_, i) => i !== idx))}>X</ErpButton>
                  </div>
                  <div className="flex flex-wrap gap-3 text-xs erp-fg-neutral">
                    {l.description ? <span>{l.description}</span> : null}
                    {l.hsn ? <span>HSN: <strong className="erp-mono">{l.hsn}</strong></span> : null}
                    {l.unit ? <span>Unit: <strong>{l.unit}</strong></span> : null}
                    <span>Amount: <strong className="erp-mono erp-fg-success">{formatInr(lr.totalAmount)}</strong></span>
                  </div>
                </div>
              );
            })}
          </div>
          <FormField label="Remarks" icon="edit" htmlFor="qe-rm"><ErpTextarea id="qe-rm" rows={2} disabled={saveMut.isPending} value={remarks} onChange={(e) => setRemarks(e.target.value)} /></FormField>
        </form>
      }
      summaryColumn={
        <div className="space-y-3 text-sm">
          <div className="space-y-2">
            <div className="font-extrabold">Quotation Summary</div>
            <div className="flex justify-between"><span>Subtotal</span><strong className="erp-mono">{formatInr(calc.grossItems)}</strong></div>
            <div className="flex justify-between"><span>Discount</span><strong className="erp-mono erp-fg-danger">-{formatInr(calc.discountAmount)}</strong></div>
            <div className="flex justify-between"><span>Taxable</span><strong className="erp-mono">{formatInr(calc.taxableAmount)}</strong></div>
            <div className="flex justify-between"><span>GST</span><strong className="erp-mono erp-fg-warning">{formatInr(calc.totalTax)}</strong></div>
            <div className="flex justify-between pt-2 border-t text-base"><strong>Grand Total</strong><strong className="erp-mono erp-fg-success">{formatInr(calc.grandTotal)}</strong></div>
            <div className="text-xs erp-fg-neutral">Saving keeps the quotation as a draft. Send/convert actions remain in the Quotation Register.</div>
          </div>
          <div className="pt-2 border-t space-y-2 text-xs">
            <strong>Notes & Attachment</strong>
            <ErpInput type="file" accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx,.csv,.txt" disabled={saveMut.isPending} onChange={(e) => { setPendingAttachment(e.target.files?.[0] ?? null); setRemoveAttachmentFlag(false); }} />
            {pendingAttachment ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <StatusBadge status={`Pending: ${pendingAttachment.name}`} tone="info" />
                <ErpButton
                  size="sm"
                  roleVariant="secondary"
                  icon="view"
                  onClick={() => {
                    const url = URL.createObjectURL(pendingAttachment);
                    window.open(url, '_blank', 'noopener');
                  }}
                >
                  Preview Pending
                </ErpButton>
                <ErpButton size="sm" roleVariant="delete" icon="delete" onClick={() => setPendingAttachment(null)}>Clear</ErpButton>
              </div>
            ) : null}
            {savedQuoteId ? (
              <div className="flex gap-1.5">
                <ErpButton
                  size="sm"
                  roleVariant="secondary"
                  icon="view"
                  onClick={async () => {
                    try {
                      const blob = await fetchAuthenticatedBlob(`/api/support/documents/QUOTATION/${savedQuoteId}/attachment-file`, 'attachment');
                      window.open(blob.blobUrl, '_blank', 'noopener');
                    } catch (err) {
                      pushToast({ tone: 'danger', title: 'Preview Failed', body: err instanceof Error ? err.message : 'Error' });
                    }
                  }}
                >
                  Preview
                </ErpButton>
                <ErpButton size="sm" roleVariant="delete" icon="delete" onClick={() => { setRemoveAttachmentFlag(true); setPendingAttachment(null); }}>Remove</ErpButton>
              </div>
            ) : null}
          </div>
        </div>
      }
    />
  );
}
