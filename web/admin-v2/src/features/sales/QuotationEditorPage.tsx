import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ErpButton, ErpDatePicker, ErpInput, ErpSelect, ErpTextarea, FormField } from '../../components/erp/ErpControls';
import { useToast } from '../../components/erp/ToastProvider';
import { DocumentEntryTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import type { QuoteBootstrapDto, QuoteDto, QuoteLineDto } from '../../core/api/salesTypes';
import { formatInr } from '../../core/clock/businessClock';
import { calculateDocumentTotals } from '../../core/math/calculationEngine';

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

const EMPTY_Q_LINE: QuoteLineDto = { code: '', description: '', category: '', hsn: '', unit: 'NOS', quantity: 1, rate: 0, gst: 18, discount: 0, total: 0 };

export function QuotationEditorPage({
  quotationId,
  initialEnquiry,
  onDone,
}: {
  quotationId?: number;
  initialEnquiry?: { enquiryId: number; customerName?: string; subject?: string };
  onDone: () => void;
}) {
  const { pushToast } = useToast();
  const qc = useQueryClient();

  const bootQ = useQuery({
    queryKey: ['quotations', 'bootstrap', quotationId ?? 'new'],
    queryFn: async ({ signal }) =>
      (await apiRequest<QuoteBootstrapDto>(`/api/quotations/editor-bootstrap${quotationId ? `?id=${quotationId}` : ''}`, { signal })).data,
  });

  const itemsQ = useQuery({
    queryKey: ['quotations', 'item-choices'],
    queryFn: async ({ signal }) => (await apiRequest<MasterItemChoice[]>('/api/quotations/items', { signal })).data ?? [],
  });

  const [customerId, setCustomerId] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [valid, setValid] = useState('');
  const [salesperson, setSalesperson] = useState('');
  const [source, setSource] = useState('');
  const [followUp, setFollowUp] = useState('');
  const [remarks, setRemarks] = useState(initialEnquiry?.subject ?? '');
  const [lines, setLines] = useState<QuoteLineDto[]>([EMPTY_Q_LINE]);
  const [rowVersion, setRowVersion] = useState(0);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    const b = bootQ.data;
    if (!b || hydrated) return;
    setHydrated(true);
    if (b.quote) {
      setCustomerId(String(b.quote.customerId));
      if (b.quote.date) setDate(b.quote.date);
      setValid(b.quote.valid ?? '');
      setSalesperson(b.quote.salesperson ?? '');
      setSource(b.quote.source ?? '');
      setFollowUp(b.quote.followUp ?? '');
      setRemarks(b.quote.remarks ?? '');
      setRowVersion(b.quote.rowVersion ?? 0);
    }
    if (b.lines?.length) setLines(b.lines);
  }, [bootQ.data, hydrated]);

  const calc = useMemo(
    () => calculateDocumentTotals(lines.map((l) => ({ quantity: l.quantity, rate: l.rate, discountPercent: l.discount, taxPercent: l.gst })), [], 'GST'),
    [lines]
  );

  const saveMut = useMutation({
    mutationFn: async () => {
      if (!customerId) throw new Error('Select a customer.');
      return apiRequest<QuoteDto>(quotationId ? `/api/quotations/${quotationId}` : '/api/quotations', {
        method: quotationId ? 'PUT' : 'POST',
        body: {
          id: quotationId ?? null,
          date,
          valid: valid || null,
          customerId: Number(customerId),
          subtotal: calc.taxableAmount,
          discountAmount: calc.discountAmount,
          gstAmount: calc.totalTax,
          total: calc.grandTotal,
          remarks: remarks.trim(),
          followUp: followUp || null,
          salesperson: salesperson.trim(),
          source: source.trim(),
          lines: lines.filter((l) => l.code || l.description).map((l) => {
            const gross = l.quantity * l.rate;
            const taxable = gross - gross * (l.discount / 100);
            return { ...l, total: Number((taxable + taxable * (l.gst / 100)).toFixed(2)) };
          }),
          rowVersion,
          sourceEnquiryId: initialEnquiry?.enquiryId ?? null,
        },
      });
    },
    onSuccess: (res) => {
      pushToast({ tone: res.staged ? 'warning' : 'success', title: res.staged ? 'Staged (HTTP 202)' : 'Quotation Saved', body: res.staged?.userMessage });
      void qc.invalidateQueries({ queryKey: ['quotations'] });
      onDone();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const pickItem = (idx: number, code: string) => {
    const it = (itemsQ.data ?? []).find((x) => x.code === code);
    setLines((prev) => prev.map((l, i) => (i !== idx ? l : it ? { ...l, code: it.code, description: it.description, category: it.category, hsn: it.hsn, unit: it.unit, rate: it.rate, gst: it.gst, discount: it.discount } : { ...l, code })));
  };

  return (
    <DocumentEntryTemplate
      title={quotationId ? `Edit Quotation #${quotationId}` : 'Create Quotation'}
      subtitle="Live /api/quotations/editor-bootstrap with item choices & enquiry linkage"
      icon="quotation"
      actions={
        <div className="flex gap-2">
          <ErpButton roleVariant="save" size="sm" icon="save" disabled={saveMut.isPending} onClick={() => saveMut.mutate()}>Save Quotation</ErpButton>
          <ErpButton roleVariant="secondary" size="sm" icon="cancel" onClick={onDone}>Back</ErpButton>
        </div>
      }
      primaryColumn={
        <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); saveMut.mutate(); }}>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <FormField label="Customer" icon="customer" required htmlFor="qe-c">
              <ErpSelect id="qe-c" value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                <option value="">Select Customer...</option>
                {(bootQ.data?.customers ?? []).map((c) => <option key={c.id} value={String(c.id)}>{c.name} ({c.code})</option>)}
              </ErpSelect>
            </FormField>
            <FormField label="Quote Date" icon="calendar" required htmlFor="qe-d"><ErpDatePicker id="qe-d" value={date} onChange={setDate} /></FormField>
            <FormField label="Valid Until" icon="calendar" htmlFor="qe-v"><ErpDatePicker id="qe-v" value={valid} onChange={setValid} /></FormField>
            <FormField label="Salesperson" icon="customer" htmlFor="qe-sp"><ErpInput id="qe-sp" value={salesperson} onChange={(e) => setSalesperson(e.target.value)} /></FormField>
            <FormField label="Source" icon="tag" htmlFor="qe-src">
              <ErpSelect id="qe-src" value={source} onChange={(e) => setSource(e.target.value)}>
                <option value="">Select Source...</option>
                {(bootQ.data?.sources ?? []).map((s) => <option key={s} value={s}>{s}</option>)}
              </ErpSelect>
            </FormField>
            <FormField label="Follow-Up Date" icon="clock" htmlFor="qe-fu"><ErpDatePicker id="qe-fu" value={followUp} onChange={setFollowUp} /></FormField>
          </div>
          <div className="space-y-2">
            <div className="flex justify-between items-center">
              <strong className="text-sm">Lines ({lines.length})</strong>
              <ErpButton size="sm" roleVariant="create" icon="create" onClick={() => setLines((p) => [...p, EMPTY_Q_LINE])}>Add Line</ErpButton>
            </div>
            {lines.map((l, idx) => (
              <div key={idx} className="erp-card p-2.5 grid grid-cols-2 sm:grid-cols-6 gap-2 items-end">
                <div className="col-span-2">
                  <ErpSelect value={l.code} onChange={(e) => pickItem(idx, e.target.value)}>
                    <option value="">Pick Item...</option>
                    {(itemsQ.data ?? []).map((it) => <option key={it.code} value={it.code}>{it.code} — {it.description}</option>)}
                  </ErpSelect>
                </div>
                <ErpInput type="number" step="0.01" placeholder="Qty" value={String(l.quantity)} onChange={(e) => setLines((p) => p.map((x, i) => (i === idx ? { ...x, quantity: Number(e.target.value) || 0 } : x)))} />
                <ErpInput type="number" step="0.01" placeholder="Rate" value={String(l.rate)} onChange={(e) => setLines((p) => p.map((x, i) => (i === idx ? { ...x, rate: Number(e.target.value) || 0 } : x)))} />
                <ErpInput type="number" step="0.01" placeholder="GST %" value={String(l.gst)} onChange={(e) => setLines((p) => p.map((x, i) => (i === idx ? { ...x, gst: Number(e.target.value) || 0 } : x)))} />
                <ErpButton size="sm" roleVariant="delete" icon="delete" disabled={lines.length === 1} onClick={() => setLines((p) => p.filter((_, i) => i !== idx))}>X</ErpButton>
              </div>
            ))}
          </div>
          <FormField label="Remarks" icon="edit" htmlFor="qe-rm"><ErpTextarea id="qe-rm" rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} /></FormField>
        </form>
      }
      summaryColumn={
        <div className="space-y-2 text-sm">
          <div className="font-extrabold">Quotation Totals</div>
          <div className="flex justify-between"><span>Taxable</span><strong className="erp-mono">{formatInr(calc.taxableAmount)}</strong></div>
          <div className="flex justify-between"><span>Discount</span><strong className="erp-mono erp-fg-danger">-{formatInr(calc.discountAmount)}</strong></div>
          <div className="flex justify-between"><span>GST</span><strong className="erp-mono erp-fg-warning">{formatInr(calc.totalTax)}</strong></div>
          <div className="flex justify-between pt-2 border-t text-base"><strong>Grand Total</strong><strong className="erp-mono erp-fg-success">{formatInr(calc.grandTotal)}</strong></div>
        </div>
      }
    />
  );
}
