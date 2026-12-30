import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ErpButton,
  ErpDatePicker,
  ErpInput,
  ErpSelect,
  ErpTextarea,
  FormField,
} from '../../components/erp/ErpControls';
import { useToast } from '../../components/erp/ToastProvider';
import { DocumentEntryTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import { formatInr } from '../../core/clock/businessClock';
import { handleWorkflowEnterKey } from '../../core/keyboard/shortcuts';
import { indianRupeesInWords } from '../../core/math/amountInWords';
import { calculateDocumentTotals } from '../../core/math/calculationEngine';
import type { SaleDto } from './SalesRegisterPage';

interface EditableLine {
  itemCode: string;
  itemName: string;
  hsnCode: string;
  quantity: string;
  rate: string;
  discountPercent: string;
  gstPercent: string;
}

export function SaleEditorPage({
  initialSale,
  onDone,
}: {
  initialSale?: SaleDto;
  onDone: () => void;
}) {
  const { pushToast } = useToast();
  const qc = useQueryClient();

  const nextNoQuery = useQuery({
    queryKey: ['sales', 'next-invoice'],
    enabled: !initialSale,
    queryFn: async ({ signal }) =>
      (await apiRequest<string | { invoiceNo?: string; value?: string }>('/api/operations/sales/next-invoice', { signal })).data,
  });

  const resolvedNextNo =
    typeof nextNoQuery.data === 'string'
      ? nextNoQuery.data
      : nextNoQuery.data?.invoiceNo ?? nextNoQuery.data?.value ?? '';

  const [invoiceNo, setInvoiceNo] = useState(initialSale?.invoiceNo ?? '');
  const [invoiceDate, setInvoiceDate] = useState(initialSale?.invoiceDate ?? new Date().toISOString().slice(0, 10));
  const [customer, setCustomer] = useState(initialSale?.customer ?? '');
  const [gstin, setGstin] = useState(initialSale?.gstin ?? '');
  const [gstType, setGstType] = useState(initialSale?.gstType ?? 'GST');
  const [notes, setNotes] = useState(initialSale?.notes ?? '');
  const [lines, setLines] = useState<EditableLine[]>(
    initialSale?.lines?.length
      ? initialSale.lines.map((l) => ({
          itemCode: l.itemCode ?? '',
          itemName: l.itemName ?? '',
          hsnCode: l.hsnCode ?? '',
          quantity: String(l.quantity ?? 1),
          rate: String(l.rate ?? 0),
          discountPercent: String(l.discountPercent ?? 0),
          gstPercent: String(l.gstPercent ?? 18),
        }))
      : [{ itemCode: '', itemName: '', hsnCode: '', quantity: '1', rate: '0', discountPercent: '0', gstPercent: '18' }]
  );

  const calc = useMemo(
    () =>
      calculateDocumentTotals(
        lines.map((l) => ({
          quantity: l.quantity,
          rate: l.rate,
          discountPercent: l.discountPercent,
          taxPercent: l.gstPercent,
        })),
        [],
        gstType
      ),
    [lines, gstType]
  );

  const saveMut = useMutation({
    mutationFn: async () =>
      apiRequest('/api/operations/sales', {
        method: initialSale ? 'PUT' : 'POST',
        body: {
          id: initialSale?.id,
          invoiceNo: invoiceNo || resolvedNextNo,
          invoiceDate,
          customer: customer.trim(),
          gstin: gstin.trim(),
          gstType,
          subtotal: calc.taxableAmount,
          discountAmount: calc.discountAmount,
          gstAmount: calc.totalTax,
          totalAmount: calc.grandTotal,
          notes,
          rowVersion: initialSale?.rowVersion ?? 0,
          lines: lines.map((l) => ({
            itemCode: l.itemCode,
            itemName: l.itemName,
            hsnCode: l.hsnCode,
            quantity: Number(l.quantity) || 0,
            rate: Number(l.rate) || 0,
            discountPercent: Number(l.discountPercent) || 0,
            gstPercent: Number(l.gstPercent) || 0,
          })),
        },
      }),
    onSuccess: (res) => {
      pushToast({
        tone: res.staged ? 'warning' : 'success',
        title: res.staged ? 'Invoice Staged (HTTP 202)' : 'Invoice Saved',
        body: res.staged?.userMessage,
      });
      void qc.invalidateQueries({ queryKey: ['operations', 'sales'] });
      onDone();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const updateLine = (idx: number, patch: Partial<EditableLine>) => {
    setLines((prev) => prev.map((line, i) => (i === idx ? { ...line, ...patch } : line)));
  };

  return (
    <DocumentEntryTemplate
      title={initialSale ? `Edit Invoice ${initialSale.invoiceNo}` : 'Create Tax Invoice'}
      subtitle="Live integer-paise HALF_UP calculation matching Jasvi-Desktop v12.0.24"
      icon="sales"
      actions={
        <div className="flex gap-2">
          <ErpButton roleVariant="save" size="sm" icon="save" disabled={saveMut.isPending} onClick={() => saveMut.mutate()}>
            {saveMut.isPending ? 'Saving...' : 'Save Invoice'}
          </ErpButton>
          <ErpButton roleVariant="secondary" size="sm" icon="cancel" onClick={onDone}>Back</ErpButton>
        </div>
      }
      primaryColumn={
        <form
          data-workflow-form
          className="space-y-4"
          onKeyDown={handleWorkflowEnterKey}
          onSubmit={(e: FormEvent) => { e.preventDefault(); saveMut.mutate(); }}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <FormField label="Invoice #" icon="sales" required htmlFor="se-no">
              <ErpInput id="se-no" value={invoiceNo || resolvedNextNo} onChange={(e) => setInvoiceNo(e.target.value)} />
            </FormField>
            <FormField label="Invoice Date" icon="calendar" required htmlFor="se-dt">
              <ErpDatePicker id="se-dt" value={invoiceDate} onChange={setInvoiceDate} />
            </FormField>
            <FormField label="Customer" icon="customer" required htmlFor="se-cust">
              <ErpInput id="se-cust" value={customer} onChange={(e) => setCustomer(e.target.value)} placeholder="Customer name" />
            </FormField>
            <FormField label="Tax Mode" icon="tax" htmlFor="se-tax">
              <ErpSelect id="se-tax" value={gstType} onChange={(e) => setGstType(e.target.value)}>
                <option value="GST">GST (Intra-State)</option>
                <option value="IGST">IGST (Inter-State)</option>
              </ErpSelect>
            </FormField>
          </div>
          <FormField label="Customer GSTIN" icon="company" htmlFor="se-gstin">
            <ErpInput id="se-gstin" value={gstin} onChange={(e) => setGstin(e.target.value)} />
          </FormField>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <strong className="text-sm">Line Items ({lines.length})</strong>
              <ErpButton
                roleVariant="create"
                size="sm"
                icon="create"
                onClick={() =>
                  setLines((prev) => [
                    ...prev,
                    { itemCode: '', itemName: '', hsnCode: '', quantity: '1', rate: '0', discountPercent: '0', gstPercent: '18' },
                  ])
                }
              >
                Add Line
              </ErpButton>
            </div>
            {lines.map((l, idx) => (
              <div key={idx} className="erp-card p-3 grid grid-cols-2 sm:grid-cols-6 gap-2 items-end">
                <div className="col-span-2">
                  <FormField label="Item Name" icon="item" htmlFor={`ln-n-${idx}`}>
                    <ErpInput id={`ln-n-${idx}`} value={l.itemName} onChange={(e) => updateLine(idx, { itemName: e.target.value })} />
                  </FormField>
                </div>
                <FormField label="Qty" htmlFor={`ln-q-${idx}`}>
                  <ErpInput id={`ln-q-${idx}`} value={l.quantity} onChange={(e) => updateLine(idx, { quantity: e.target.value })} />
                </FormField>
                <FormField label="Rate" htmlFor={`ln-r-${idx}`}>
                  <ErpInput id={`ln-r-${idx}`} value={l.rate} onChange={(e) => updateLine(idx, { rate: e.target.value })} />
                </FormField>
                <FormField label="GST %" htmlFor={`ln-g-${idx}`}>
                  <ErpInput id={`ln-g-${idx}`} value={l.gstPercent} onChange={(e) => updateLine(idx, { gstPercent: e.target.value })} />
                </FormField>
                <ErpButton
                  roleVariant="delete"
                  size="sm"
                  icon="delete"
                  disabled={lines.length === 1}
                  onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                >
                  Remove
                </ErpButton>
              </div>
            ))}
          </div>

          <FormField label="Notes" icon="edit" htmlFor="se-notes">
            <ErpTextarea id="se-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </FormField>
        </form>
      }
      summaryColumn={
        <div className="space-y-2 text-sm">
          <div className="font-extrabold">Invoice Totals</div>
          <div className="flex justify-between"><span>Gross Items</span><strong className="erp-mono">{formatInr(calc.grossItems)}</strong></div>
          <div className="flex justify-between"><span>Discount</span><strong className="erp-mono erp-fg-danger">-{formatInr(calc.discountAmount)}</strong></div>
          <div className="flex justify-between"><span>Taxable</span><strong className="erp-mono">{formatInr(calc.taxableAmount)}</strong></div>
          {calc.taxMode === 'GST' ? (
            <>
              <div className="flex justify-between"><span>CGST</span><strong className="erp-mono erp-fg-warning">{formatInr(calc.cgstAmount)}</strong></div>
              <div className="flex justify-between"><span>SGST</span><strong className="erp-mono erp-fg-warning">{formatInr(calc.sgstAmount)}</strong></div>
            </>
          ) : (
            <div className="flex justify-between"><span>IGST</span><strong className="erp-mono erp-fg-warning">{formatInr(calc.igstAmount)}</strong></div>
          )}
          <div className="flex justify-between"><span>Round-Off</span><strong className="erp-mono">{formatInr(calc.roundOff)}</strong></div>
          <div className="flex justify-between pt-2 border-t text-base">
            <strong>Grand Total</strong>
            <strong className="erp-mono erp-fg-success">{formatInr(calc.grandTotal)}</strong>
          </div>
          <div className="text-xs erp-fg-neutral">{indianRupeesInWords(calc.grandTotal)}</div>
        </div>
      }
    />
  );
}
