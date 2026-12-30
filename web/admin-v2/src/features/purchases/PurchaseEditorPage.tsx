import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ErpButton, ErpDatePicker, ErpInput, ErpSelect, ErpTextarea, FormField } from '../../components/erp/ErpControls';
import { useToast } from '../../components/erp/ToastProvider';
import { DocumentEntryTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import { formatInr } from '../../core/clock/businessClock';
import { handleWorkflowEnterKey } from '../../core/keyboard/shortcuts';
import { indianRupeesInWords } from '../../core/math/amountInWords';
import { calculateDocumentTotals } from '../../core/math/calculationEngine';
import type { PurchaseDto } from './PurchasesRegisterPage';

interface LineDraft {
  itemCode: string;
  itemName: string;
  quantity: string;
  rate: string;
  discountPercent: string;
  gstPercent: string;
}

export function PurchaseEditorPage({ initialPurchase, onDone }: { initialPurchase?: PurchaseDto; onDone: () => void }) {
  const { pushToast } = useToast();
  const qc = useQueryClient();

  const nextNoQuery = useQuery({
    queryKey: ['purchases', 'next-invoice'],
    enabled: !initialPurchase,
    queryFn: async ({ signal }) => (await apiRequest<string | { invoiceNo?: string; value?: string }>('/api/operations/purchases/next-invoice', { signal })).data,
  });

  const nextNo = typeof nextNoQuery.data === 'string' ? nextNoQuery.data : nextNoQuery.data?.invoiceNo ?? nextNoQuery.data?.value ?? '';

  const [invoiceNo, setInvoiceNo] = useState(initialPurchase?.invoiceNo ?? '');
  const [invoiceDate, setInvoiceDate] = useState(initialPurchase?.invoiceDate ?? new Date().toISOString().slice(0, 10));
  const [supplier, setSupplier] = useState(initialPurchase?.supplier ?? '');
  const [gstType, setGstType] = useState(initialPurchase?.gstType ?? 'GST');
  const [notes, setNotes] = useState(initialPurchase?.notes ?? '');
  const [lines, setLines] = useState<LineDraft[]>(
    initialPurchase?.lines?.length
      ? initialPurchase.lines.map((l) => ({
          itemCode: l.itemCode ?? '',
          itemName: l.itemName ?? '',
          quantity: String(l.quantity ?? 1),
          rate: String(l.rate ?? 0),
          discountPercent: String(l.discountPercent ?? 0),
          gstPercent: String(l.gstPercent ?? 18),
        }))
      : [{ itemCode: '', itemName: '', quantity: '1', rate: '0', discountPercent: '0', gstPercent: '18' }]
  );

  const calc = useMemo(
    () => calculateDocumentTotals(lines.map((l) => ({ quantity: l.quantity, rate: l.rate, discountPercent: l.discountPercent, taxPercent: l.gstPercent })), [], gstType),
    [lines, gstType]
  );

  const saveMut = useMutation({
    mutationFn: async () =>
      apiRequest('/api/operations/purchases', {
        method: initialPurchase ? 'PUT' : 'POST',
        body: {
          id: initialPurchase?.id,
          invoiceNo: invoiceNo || nextNo,
          invoiceDate,
          supplier: supplier.trim(),
          gstType,
          subtotal: calc.taxableAmount,
          gstAmount: calc.totalTax,
          totalAmount: calc.grandTotal,
          notes,
          rowVersion: initialPurchase?.rowVersion ?? 0,
          lines: lines.map((l) => ({ itemCode: l.itemCode, itemName: l.itemName, quantity: Number(l.quantity) || 0, rate: Number(l.rate) || 0, discountPercent: Number(l.discountPercent) || 0, gstPercent: Number(l.gstPercent) || 0 })),
        },
      }),
    onSuccess: (res) => {
      pushToast({ tone: res.staged ? 'warning' : 'success', title: res.staged ? 'Staged (HTTP 202)' : 'Purchase Saved' });
      void qc.invalidateQueries({ queryKey: ['operations', 'purchases'] });
      onDone();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const updateLine = (idx: number, patch: Partial<LineDraft>) => setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));

  return (
    <DocumentEntryTemplate
      title={initialPurchase ? `Edit Purchase ${initialPurchase.invoiceNo}` : 'Create Purchase Bill'}
      subtitle="Live integer-paise HALF_UP calculation"
      icon="purchase"
      actions={
        <div className="flex gap-2">
          <ErpButton roleVariant="save" size="sm" icon="save" disabled={saveMut.isPending} onClick={() => saveMut.mutate()}>Save Bill</ErpButton>
          <ErpButton roleVariant="secondary" size="sm" icon="cancel" onClick={onDone}>Back</ErpButton>
        </div>
      }
      primaryColumn={
        <form data-workflow-form className="space-y-4" onKeyDown={handleWorkflowEnterKey} onSubmit={(e: FormEvent) => { e.preventDefault(); saveMut.mutate(); }}>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <FormField label="Bill #" icon="purchase" required htmlFor="pe-no"><ErpInput id="pe-no" value={invoiceNo || nextNo} onChange={(e) => setInvoiceNo(e.target.value)} /></FormField>
            <FormField label="Bill Date" icon="calendar" required htmlFor="pe-dt"><ErpDatePicker id="pe-dt" value={invoiceDate} onChange={setInvoiceDate} /></FormField>
            <FormField label="Supplier" icon="supplier" required htmlFor="pe-sup"><ErpInput id="pe-sup" value={supplier} onChange={(e) => setSupplier(e.target.value)} /></FormField>
            <FormField label="Tax Mode" icon="tax" htmlFor="pe-tax">
              <ErpSelect id="pe-tax" value={gstType} onChange={(e) => setGstType(e.target.value)}>
                <option value="GST">GST (Intra-State)</option>
                <option value="IGST">IGST (Inter-State)</option>
              </ErpSelect>
            </FormField>
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <strong className="text-sm">Lines ({lines.length})</strong>
              <ErpButton roleVariant="create" size="sm" icon="create" onClick={() => setLines((p) => [...p, { itemCode: '', itemName: '', quantity: '1', rate: '0', discountPercent: '0', gstPercent: '18' }])}>Add Line</ErpButton>
            </div>
            {lines.map((l, idx) => (
              <div key={idx} className="erp-card p-3 grid grid-cols-2 sm:grid-cols-6 gap-2 items-end">
                <div className="col-span-2"><FormField label="Item" icon="item" htmlFor={`pl-n-${idx}`}><ErpInput id={`pl-n-${idx}`} value={l.itemName} onChange={(e) => updateLine(idx, { itemName: e.target.value })} /></FormField></div>
                <FormField label="Qty" htmlFor={`pl-q-${idx}`}><ErpInput id={`pl-q-${idx}`} value={l.quantity} onChange={(e) => updateLine(idx, { quantity: e.target.value })} /></FormField>
                <FormField label="Rate" htmlFor={`pl-r-${idx}`}><ErpInput id={`pl-r-${idx}`} value={l.rate} onChange={(e) => updateLine(idx, { rate: e.target.value })} /></FormField>
                <FormField label="GST %" htmlFor={`pl-g-${idx}`}><ErpInput id={`pl-g-${idx}`} value={l.gstPercent} onChange={(e) => updateLine(idx, { gstPercent: e.target.value })} /></FormField>
                <ErpButton roleVariant="delete" size="sm" icon="delete" disabled={lines.length === 1} onClick={() => setLines((p) => p.filter((_, i) => i !== idx))}>Remove</ErpButton>
              </div>
            ))}
          </div>
          <FormField label="Notes" icon="edit" htmlFor="pe-notes"><ErpTextarea id="pe-notes" value={notes} onChange={(e) => setNotes(e.target.value)} /></FormField>
        </form>
      }
      summaryColumn={
        <div className="space-y-2 text-sm">
          <div className="font-extrabold">Bill Totals</div>
          <div className="flex justify-between"><span>Taxable</span><strong className="erp-mono">{formatInr(calc.taxableAmount)}</strong></div>
          <div className="flex justify-between"><span>GST</span><strong className="erp-mono erp-fg-warning">{formatInr(calc.totalTax)}</strong></div>
          <div className="flex justify-between"><span>Round-Off</span><strong className="erp-mono">{formatInr(calc.roundOff)}</strong></div>
          <div className="flex justify-between pt-2 border-t text-base"><strong>Grand Total</strong><strong className="erp-mono erp-fg-orange">{formatInr(calc.grandTotal)}</strong></div>
          <div className="text-xs erp-fg-neutral">{indianRupeesInWords(calc.grandTotal)}</div>
        </div>
      }
    />
  );
}
