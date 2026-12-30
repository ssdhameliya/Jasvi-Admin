import { useEffect, useMemo, useState, type FormEvent } from 'react';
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
import type {
  MasterPartyDto,
  OpPartyDto,
  SaleChargeDto,
  SaleDto,
  SaleLineDto,
  WarehouseDto,
} from '../../core/api/salesTypes';
import { formatInr } from '../../core/clock/businessClock';
import { handleWorkflowEnterKey } from '../../core/keyboard/shortcuts';
import { indianRupeesInWords } from '../../core/math/amountInWords';
import { calculateDocumentTotals } from '../../core/math/calculationEngine';

interface MasterItemDto {
  id: number;
  itemCode: string;
  description?: string;
  category?: string;
  unit?: string;
  hsn?: string;
  gst?: number;
  discountPercent?: number;
  sellingPrice?: number;
  remarks?: string;
  active?: boolean;
}

interface EditableLine {
  itemCode: string;
  itemDescription: string;
  itemCategory: string;
  itemHsn: string;
  itemUnit: string;
  itemRemarks: string;
  quantity: string;
  rate: string;
  discountPercent: string;
  gstPercent: string;
}

interface EditableCharge {
  chargeType: string;
  amount: string;
  taxable: boolean;
  gstPercent: string;
}

const EMPTY_LINE: EditableLine = {
  itemCode: '',
  itemDescription: '',
  itemCategory: '',
  itemHsn: '',
  itemUnit: 'NOS',
  itemRemarks: '',
  quantity: '1',
  rate: '0',
  discountPercent: '0',
  gstPercent: '18',
};

function toEditableLine(l: SaleLineDto): EditableLine {
  return {
    itemCode: l.itemCode ?? '',
    itemDescription: l.itemDescription ?? '',
    itemCategory: l.itemCategory ?? '',
    itemHsn: l.itemHsn ?? '',
    itemUnit: l.itemUnit ?? 'NOS',
    itemRemarks: l.itemRemarks ?? '',
    quantity: String(l.quantity ?? 1),
    rate: String(l.rate ?? 0),
    discountPercent: String(l.discountPercent ?? 0),
    gstPercent: String(l.gstPercent ?? 18),
  };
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

  const detailQ = useQuery({
    queryKey: ['operations', 'sales', 'by-invoice', initialSale?.invoiceNo],
    enabled: Boolean(initialSale?.invoiceNo),
    queryFn: async ({ signal }) =>
      (await apiRequest<SaleDto>(`/api/operations/sales/by-invoice?invoiceNo=${encodeURIComponent(initialSale?.invoiceNo ?? '')}`, { signal })).data,
  });

  const nextNoQ = useQuery({
    queryKey: ['sales', 'next-invoice'],
    enabled: !initialSale,
    queryFn: async ({ signal }) =>
      (await apiRequest<string | { value?: string }>('/api/operations/sales/next-invoice', { signal })).data,
  });

  const customersQ = useQuery({
    queryKey: ['master', 'parties', 'CUSTOMER'],
    queryFn: async ({ signal }) =>
      (await apiRequest<MasterPartyDto[]>('/api/master/parties?type=CUSTOMER', { signal })).data ?? [],
  });

  const itemsQ = useQuery({
    queryKey: ['master', 'items'],
    queryFn: async ({ signal }) => (await apiRequest<MasterItemDto[]>('/api/master/items', { signal })).data ?? [],
  });

  const warehousesQ = useQuery({
    queryKey: ['inventory', 'warehouses'],
    queryFn: async ({ signal }) => (await apiRequest<WarehouseDto[]>('/api/inventory/warehouses', { signal })).data ?? [],
  });

  const resolvedNextNo = typeof nextNoQ.data === 'string' ? nextNoQ.data : nextNoQ.data?.value ?? '';

  const [hydratedId, setHydratedId] = useState<number | null>(null);
  const [invoiceNo, setInvoiceNo] = useState(initialSale?.invoiceNo ?? '');
  const [invoiceDate, setInvoiceDate] = useState(initialSale?.invoiceDate ?? new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState(initialSale?.dueDate ?? '');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(initialSale?.customer?.id ? String(initialSale.customer.id) : '');
  const [gstType, setGstType] = useState(initialSale?.gstType ?? 'GST');
  const [invoiceType, setInvoiceType] = useState(initialSale?.invoiceType ?? 'TAX INVOICE');
  const [warehouseId, setWarehouseId] = useState<string>(initialSale?.warehouseId ? String(initialSale.warehouseId) : '');
  const [paymentTerms, setPaymentTerms] = useState(initialSale?.paymentTerms ?? '');
  const [salesperson, setSalesperson] = useState(initialSale?.salesperson ?? '');
  const [source, setSource] = useState(initialSale?.source ?? '');
  const [orderNo, setOrderNo] = useState(initialSale?.orderNo ?? '');
  const [referenceNo, setReferenceNo] = useState(initialSale?.referenceNo ?? '');
  const [poDate, setPoDate] = useState(initialSale?.poDate ?? '');
  const [billingGstin, setBillingGstin] = useState(initialSale?.billingGstin ?? initialSale?.gstin ?? '');
  const [billingAddress, setBillingAddress] = useState(initialSale?.billingAddress ?? '');
  const [sameAsBilling, setSameAsBilling] = useState(initialSale?.sameAsBilling ?? true);
  const [deliveryGstin, setDeliveryGstin] = useState(initialSale?.deliveryGstin ?? '');
  const [deliveryAddress, setDeliveryAddress] = useState(initialSale?.deliveryAddress ?? '');
  const [contactPerson, setContactPerson] = useState(initialSale?.contactPerson ?? '');
  const [contactPersonMobile, setContactPersonMobile] = useState(initialSale?.contactPersonMobile ?? '');
  const [transporter, setTransporter] = useState(initialSale?.transporter ?? '');
  const [transporterGstin, setTransporterGstin] = useState(initialSale?.transporterGstin ?? '');
  const [vehicleNumber, setVehicleNumber] = useState(initialSale?.vehicleNumber ?? '');
  const [doorDelivery, setDoorDelivery] = useState(initialSale?.doorDelivery ?? '');
  const [transportNote, setTransportNote] = useState(initialSale?.transportNote ?? '');
  const [ewayBillNo, setEwayBillNo] = useState(initialSale?.ewayBillNo ?? '');
  const [ewayBillDate, setEwayBillDate] = useState(initialSale?.ewayBillDate ?? '');
  const [distanceKm, setDistanceKm] = useState(initialSale?.distanceKm != null ? String(initialSale.distanceKm) : '');
  const [remarks, setRemarks] = useState(initialSale?.remarks ?? '');
  const [notes, setNotes] = useState(initialSale?.notes ?? '');
  const [lines, setLines] = useState<EditableLine[]>([EMPTY_LINE]);
  const [charges, setCharges] = useState<EditableCharge[]>([]);

  useEffect(() => {
    const d = detailQ.data;
    if (!d || hydratedId === d.id) return;
    setHydratedId(d.id);
    setInvoiceNo(d.invoiceNo);
    if (d.invoiceDate) setInvoiceDate(d.invoiceDate);
    setDueDate(d.dueDate ?? '');
    setSelectedCustomerId(d.customer?.id ? String(d.customer.id) : '');
    setGstType(d.gstType ?? 'GST');
    setInvoiceType(d.invoiceType ?? 'TAX INVOICE');
    setWarehouseId(d.warehouseId ? String(d.warehouseId) : '');
    setPaymentTerms(d.paymentTerms ?? '');
    setSalesperson(d.salesperson ?? '');
    setSource(d.source ?? '');
    setOrderNo(d.orderNo ?? '');
    setReferenceNo(d.referenceNo ?? '');
    setPoDate(d.poDate ?? '');
    setBillingGstin(d.billingGstin ?? d.gstin ?? '');
    setBillingAddress(d.billingAddress ?? '');
    setSameAsBilling(d.sameAsBilling ?? true);
    setDeliveryGstin(d.deliveryGstin ?? '');
    setDeliveryAddress(d.deliveryAddress ?? '');
    setContactPerson(d.contactPerson ?? '');
    setContactPersonMobile(d.contactPersonMobile ?? '');
    setTransporter(d.transporter ?? '');
    setTransporterGstin(d.transporterGstin ?? '');
    setVehicleNumber(d.vehicleNumber ?? '');
    setDoorDelivery(d.doorDelivery ?? '');
    setTransportNote(d.transportNote ?? '');
    setEwayBillNo(d.ewayBillNo ?? '');
    setEwayBillDate(d.ewayBillDate ?? '');
    setDistanceKm(d.distanceKm != null ? String(d.distanceKm) : '');
    setRemarks(d.remarks ?? '');
    setNotes(d.notes ?? '');
    setLines(d.lines?.length ? d.lines.map(toEditableLine) : [EMPTY_LINE]);
    setCharges((d.charges ?? []).map((c) => ({ chargeType: c.chargeType, amount: String(c.amount), taxable: Boolean(c.taxable), gstPercent: String(c.gstPercent ?? 0) })));
  }, [detailQ.data, hydratedId]);

  const selectedParty = useMemo(
    () => (customersQ.data ?? []).find((c) => String(c.id) === selectedCustomerId) ?? null,
    [customersQ.data, selectedCustomerId]
  );

  const selectedWarehouse = useMemo(
    () => (warehousesQ.data ?? []).find((w) => String(w.id) === warehouseId) ?? null,
    [warehousesQ.data, warehouseId]
  );

  const handleCustomerPick = (idStr: string) => {
    setSelectedCustomerId(idStr);
    const p = (customersQ.data ?? []).find((c) => String(c.id) === idStr);
    if (p) {
      setBillingGstin(p.gstin ?? '');
      setBillingAddress(p.address ?? '');
      if (sameAsBilling) {
        setDeliveryGstin(p.gstin ?? '');
        setDeliveryAddress(p.address ?? '');
      }
      setContactPerson(p.contactPerson ?? '');
      setContactPersonMobile(p.phone ?? '');
    }
  };

  const handleItemPick = (idx: number, code: string) => {
    const it = (itemsQ.data ?? []).find((i) => i.itemCode === code);
    if (!it) {
      updateLine(idx, { itemCode: code });
      return;
    }
    updateLine(idx, {
      itemCode: it.itemCode,
      itemDescription: it.description ?? it.itemCode,
      itemCategory: it.category ?? '',
      itemHsn: it.hsn ?? '',
      itemUnit: it.unit ?? 'NOS',
      itemRemarks: it.remarks ?? '',
      rate: String(it.sellingPrice ?? 0),
      discountPercent: String(it.discountPercent ?? 0),
      gstPercent: String(it.gst ?? 18),
    });
  };

  const calc = useMemo(
    () =>
      calculateDocumentTotals(
        lines.map((l) => ({
          quantity: l.quantity,
          rate: l.rate,
          discountPercent: l.discountPercent,
          taxPercent: l.gstPercent,
        })),
        charges.map((c) => ({
          amount: c.amount,
          taxable: c.taxable,
          taxPercent: c.gstPercent,
        })),
        gstType
      ),
    [lines, charges, gstType]
  );

  const saveMut = useMutation({
    mutationFn: async () => {
      if (!selectedParty) throw new Error('Please select a customer.');
      const validLines = lines.filter((l) => l.itemCode.trim() || l.itemDescription.trim());
      if (validLines.length === 0) throw new Error('Add at least one line item.');

      const partyPayload: OpPartyDto = {
        id: selectedParty.id ?? null,
        partyCode: selectedParty.partyCode,
        name: selectedParty.name,
        email: selectedParty.email,
        phone: selectedParty.phone,
        gstin: billingGstin || selectedParty.gstin,
        address: billingAddress || selectedParty.address,
      };

      const chargeDtos: SaleChargeDto[] = charges
        .filter((c) => c.chargeType.trim() && Number(c.amount) > 0)
        .map((c) => ({
          chargeType: c.chargeType.trim(),
          amount: Number(c.amount) || 0,
          taxable: c.taxable,
          gstPercent: Number(c.gstPercent) || 0,
        }));

      const lineDtos: SaleLineDto[] = validLines.map((l) => {
        const qty = Number(l.quantity) || 0;
        const rate = Number(l.rate) || 0;
        const discPct = Number(l.discountPercent) || 0;
        const gstPct = Number(l.gstPercent) || 0;
        const gross = qty * rate;
        const discAmt = gross * (discPct / 100);
        const taxable = gross - discAmt;
        return {
          itemCode: l.itemCode.trim(),
          itemDescription: l.itemDescription.trim(),
          itemCategory: l.itemCategory.trim(),
          itemHsn: l.itemHsn.trim(),
          itemUnit: l.itemUnit.trim() || 'NOS',
          itemRemarks: l.itemRemarks.trim(),
          quantity: qty,
          rate,
          discountPercent: discPct,
          discountAmount: Number(discAmt.toFixed(2)),
          gstPercent: gstPct,
          totalAmount: Number((taxable + taxable * (gstPct / 100)).toFixed(2)),
          warehouseId: selectedWarehouse?.id ?? null,
          warehouseName: selectedWarehouse?.name ?? null,
        };
      });

      const currentSale = detailQ.data ?? initialSale;
      return apiRequest<SaleDto>('/api/operations/sales', {
        method: initialSale ? 'PUT' : 'POST',
        body: {
          id: currentSale?.id ?? null,
          invoiceNo: (invoiceNo || resolvedNextNo).trim(),
          invoiceDate,
          dueDate: dueDate || null,
          customer: partyPayload,
          subtotal: calc.taxableAmount,
          discountAmount: calc.discountAmount,
          gstAmount: calc.totalTax,
          totalAmount: calc.grandTotal,
          invoiceType,
          gstType,
          paymentTerms: paymentTerms.trim(),
          salesperson: salesperson.trim(),
          source: source.trim(),
          orderNo: orderNo.trim(),
          referenceNo: referenceNo.trim(),
          poDate: poDate || null,
          gstin: billingGstin.trim(),
          billingGstin: billingGstin.trim(),
          billingAddress: billingAddress.trim(),
          sameAsBilling,
          deliveryGstin: (sameAsBilling ? billingGstin : deliveryGstin).trim(),
          deliveryAddress: (sameAsBilling ? billingAddress : deliveryAddress).trim(),
          contactPerson: contactPerson.trim(),
          contactPersonMobile: contactPersonMobile.trim(),
          transporter: transporter.trim(),
          transporterGstin: transporterGstin.trim(),
          vehicleNumber: vehicleNumber.trim(),
          doorDelivery: doorDelivery.trim(),
          transportNote: transportNote.trim(),
          ewayBillNo: ewayBillNo.trim(),
          ewayBillDate: ewayBillDate || null,
          distanceKm: distanceKm.trim() ? Number(distanceKm) : null,
          remarks: remarks.trim(),
          notes: notes.trim(),
          warehouseId: selectedWarehouse?.id ?? null,
          warehouseName: selectedWarehouse?.name ?? null,
          chargeType: chargeDtos[0]?.chargeType ?? '',
          chargeAmount: chargeDtos.reduce((s, c) => s + c.amount, 0),
          charges: chargeDtos,
          lines: lineDtos,
          rowVersion: currentSale?.rowVersion ?? 0,
        },
      });
    },
    onSuccess: (res) => {
      pushToast({
        tone: res.staged ? 'warning' : 'success',
        title: res.staged ? 'Invoice Staged (HTTP 202)' : `Invoice Saved: ${res.data?.invoiceNo ?? ''}`,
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
      subtitle="Exact OperationDtos.SaleDto payload — live PartyDto, Item Master, Godown, Charges & integer-paise HALF_UP"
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
            <FormField label="Due Date" icon="calendar" htmlFor="se-due">
              <ErpDatePicker id="se-due" value={dueDate} onChange={setDueDate} />
            </FormField>
            <FormField label="Invoice Type" icon="sales" htmlFor="se-itp">
              <ErpSelect id="se-itp" value={invoiceType} onChange={(e) => setInvoiceType(e.target.value)}>
                <option value="TAX INVOICE">Tax Invoice</option>
                <option value="EXPORT INVOICE">Export Invoice</option>
                <option value="PROFORMA">Proforma</option>
              </ErpSelect>
            </FormField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <FormField label="Customer" icon="customer" required htmlFor="se-cust">
              <ErpSelect id="se-cust" value={selectedCustomerId} onChange={(e) => handleCustomerPick(e.target.value)}>
                <option value="">Select Customer...</option>
                {(customersQ.data ?? []).map((c) => (
                  <option key={c.id} value={String(c.id)}>{c.name} ({c.partyCode})</option>
                ))}
              </ErpSelect>
            </FormField>
            <FormField label="Tax Mode" icon="tax" htmlFor="se-tax">
              <ErpSelect id="se-tax" value={gstType} onChange={(e) => setGstType(e.target.value)}>
                <option value="GST">GST (Intra-State)</option>
                <option value="IGST">IGST (Inter-State)</option>
              </ErpSelect>
            </FormField>
            <FormField label="Godown / Warehouse" icon="warehouse" htmlFor="se-wh">
              <ErpSelect id="se-wh" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
                <option value="">Default Warehouse</option>
                {(warehousesQ.data ?? []).map((w) => (
                  <option key={w.id} value={String(w.id)}>{w.name}</option>
                ))}
              </ErpSelect>
            </FormField>
            <FormField label="Payment Terms" icon="wallet" htmlFor="se-pt">
              <ErpInput id="se-pt" value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)} placeholder="e.g. Net 30" />
            </FormField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <FormField label="Salesperson" icon="customer" htmlFor="se-sp"><ErpInput id="se-sp" value={salesperson} onChange={(e) => setSalesperson(e.target.value)} /></FormField>
            <FormField label="PO / Order No" icon="tag" htmlFor="se-po"><ErpInput id="se-po" value={orderNo} onChange={(e) => setOrderNo(e.target.value)} /></FormField>
            <FormField label="PO Date" icon="calendar" htmlFor="se-podt"><ErpDatePicker id="se-podt" value={poDate} onChange={setPoDate} /></FormField>
            <FormField label="Source / Ref" icon="link" htmlFor="se-src"><ErpInput id="se-src" value={referenceNo} onChange={(e) => setReferenceNo(e.target.value)} placeholder="Quotation / Ref #" /></FormField>
          </div>

          <div className="erp-card p-3 space-y-3">
            <div className="flex items-center justify-between">
              <strong className="text-xs">Billing & Delivery Details</strong>
              <ErpButton size="sm" roleVariant={sameAsBilling ? 'primary' : 'ghost'} onClick={() => setSameAsBilling((v) => !v)}>
                {sameAsBilling ? 'Delivery = Billing ✓' : 'Separate Delivery Address'}
              </ErpButton>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField label="Billing GSTIN" icon="company" htmlFor="se-bg"><ErpInput id="se-bg" value={billingGstin} onChange={(e) => setBillingGstin(e.target.value.toUpperCase())} /></FormField>
              <FormField label="Contact Person / Mobile" icon="phone" htmlFor="se-cp"><ErpInput id="se-cp" value={contactPerson} onChange={(e) => setContactPerson(e.target.value)} placeholder="Contact name" /></FormField>
              <FormField label="Billing Address" htmlFor="se-ba"><ErpTextarea id="se-ba" rows={2} value={billingAddress} onChange={(e) => setBillingAddress(e.target.value)} /></FormField>
              {!sameAsBilling ? (
                <FormField label="Delivery Address" htmlFor="se-da"><ErpTextarea id="se-da" rows={2} value={deliveryAddress} onChange={(e) => setDeliveryAddress(e.target.value)} /></FormField>
              ) : (
                <FormField label="Contact Mobile" icon="phone" htmlFor="se-cpm"><ErpInput id="se-cpm" value={contactPersonMobile} onChange={(e) => setContactPersonMobile(e.target.value)} /></FormField>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <strong className="text-sm">Line Items ({lines.length})</strong>
              <ErpButton roleVariant="create" size="sm" icon="create" onClick={() => setLines((prev) => [...prev, EMPTY_LINE])}>Add Line</ErpButton>
            </div>
            {lines.map((l, idx) => (
              <div key={idx} className="erp-card p-3 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 items-end">
                <div className="col-span-2">
                  <FormField label="Pick Item" icon="item" htmlFor={`ln-pick-${idx}`}>
                    <ErpSelect id={`ln-pick-${idx}`} value={l.itemCode} onChange={(e) => handleItemPick(idx, e.target.value)}>
                      <option value="">Select Item...</option>
                      {(itemsQ.data ?? []).map((it) => (
                        <option key={it.id} value={it.itemCode}>{it.itemCode} — {it.description}</option>
                      ))}
                    </ErpSelect>
                  </FormField>
                </div>
                <div className="col-span-2">
                  <FormField label="Description" htmlFor={`ln-d-${idx}`}>
                    <ErpInput id={`ln-d-${idx}`} value={l.itemDescription} onChange={(e) => updateLine(idx, { itemDescription: e.target.value })} />
                  </FormField>
                </div>
                <FormField label="Qty" htmlFor={`ln-q-${idx}`}>
                  <ErpInput id={`ln-q-${idx}`} type="number" step="0.01" value={l.quantity} onChange={(e) => updateLine(idx, { quantity: e.target.value })} />
                </FormField>
                <FormField label="Rate ₹" htmlFor={`ln-r-${idx}`}>
                  <ErpInput id={`ln-r-${idx}`} type="number" step="0.01" value={l.rate} onChange={(e) => updateLine(idx, { rate: e.target.value })} />
                </FormField>
                <FormField label="Disc %" htmlFor={`ln-ds-${idx}`}>
                  <ErpInput id={`ln-ds-${idx}`} type="number" step="0.01" value={l.discountPercent} onChange={(e) => updateLine(idx, { discountPercent: e.target.value })} />
                </FormField>
                <div className="flex items-end gap-1">
                  <FormField label="GST %" htmlFor={`ln-g-${idx}`}>
                    <ErpInput id={`ln-g-${idx}`} type="number" step="0.01" value={l.gstPercent} onChange={(e) => updateLine(idx, { gstPercent: e.target.value })} />
                  </FormField>
                  <ErpButton roleVariant="delete" size="sm" icon="delete" disabled={lines.length === 1} onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}>X</ErpButton>
                </div>
              </div>
            ))}
          </div>

          <div className="erp-card p-3 space-y-2">
            <div className="flex items-center justify-between">
              <strong className="text-xs">Additional Charges ({charges.length})</strong>
              <ErpButton size="sm" roleVariant="secondary" icon="create" onClick={() => setCharges((p) => [...p, { chargeType: 'Freight', amount: '0', taxable: true, gstPercent: '18' }])}>Add Charge</ErpButton>
            </div>
            {charges.map((c, idx) => (
              <div key={idx} className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-end">
                <ErpInput placeholder="Type (Freight/Packing)" value={c.chargeType} onChange={(e) => setCharges((p) => p.map((x, i) => (i === idx ? { ...x, chargeType: e.target.value } : x)))} />
                <ErpInput type="number" step="0.01" placeholder="Amount ₹" value={c.amount} onChange={(e) => setCharges((p) => p.map((x, i) => (i === idx ? { ...x, amount: e.target.value } : x)))} />
                <ErpSelect value={c.taxable ? 'YES' : 'NO'} onChange={(e) => setCharges((p) => p.map((x, i) => (i === idx ? { ...x, taxable: e.target.value === 'YES' } : x)))}>
                  <option value="YES">Taxable</option>
                  <option value="NO">Non-taxable</option>
                </ErpSelect>
                <ErpInput type="number" step="0.01" placeholder="GST %" value={c.gstPercent} onChange={(e) => setCharges((p) => p.map((x, i) => (i === idx ? { ...x, gstPercent: e.target.value } : x)))} />
                <ErpButton size="sm" roleVariant="delete" icon="delete" onClick={() => setCharges((p) => p.filter((_, i) => i !== idx))}>Remove</ErpButton>
              </div>
            ))}
          </div>

          <div className="erp-card p-3 space-y-2">
            <strong className="text-xs">Transport & E-Way Bill Details</strong>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              <FormField label="Transporter" icon="challan" htmlFor="se-tr"><ErpInput id="se-tr" value={transporter} onChange={(e) => setTransporter(e.target.value)} /></FormField>
              <FormField label="Transporter GSTIN" htmlFor="se-trg"><ErpInput id="se-trg" value={transporterGstin} onChange={(e) => setTransporterGstin(e.target.value.toUpperCase())} /></FormField>
              <FormField label="Vehicle #" htmlFor="se-vh"><ErpInput id="se-vh" value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())} /></FormField>
              <FormField label="E-Way Bill #" htmlFor="se-ew"><ErpInput id="se-ew" value={ewayBillNo} onChange={(e) => setEwayBillNo(e.target.value)} /></FormField>
              <FormField label="E-Way Date" htmlFor="se-ewd"><ErpDatePicker id="se-ewd" value={ewayBillDate} onChange={setEwayBillDate} /></FormField>
              <FormField label="Distance (km)" htmlFor="se-dist"><ErpInput id="se-dist" type="number" value={distanceKm} onChange={(e) => setDistanceKm(e.target.value)} /></FormField>
              <FormField label="Door Delivery" htmlFor="se-dd"><ErpInput id="se-dd" value={doorDelivery} onChange={(e) => setDoorDelivery(e.target.value)} /></FormField>
              <FormField label="Transport Note" htmlFor="se-tn"><ErpInput id="se-tn" value={transportNote} onChange={(e) => setTransportNote(e.target.value)} /></FormField>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Remarks" icon="edit" htmlFor="se-rem"><ErpTextarea id="se-rem" rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} /></FormField>
            <FormField label="Internal Notes" icon="edit" htmlFor="se-notes"><ErpTextarea id="se-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></FormField>
          </div>
        </form>
      }
      summaryColumn={
        <div className="space-y-2 text-sm">
          <div className="font-extrabold">Invoice Totals</div>
          <div className="flex justify-between"><span>Gross Items</span><strong className="erp-mono">{formatInr(calc.grossItems)}</strong></div>
          <div className="flex justify-between"><span>Discount</span><strong className="erp-mono erp-fg-danger">-{formatInr(calc.discountAmount)}</strong></div>
          <div className="flex justify-between"><span>Charges</span><strong className="erp-mono">{formatInr(calc.chargeAmount)}</strong></div>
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
          {selectedParty ? (
            <div className="pt-2 border-t text-xs space-y-0.5">
              <div className="font-bold">{selectedParty.name}</div>
              <div className="erp-fg-neutral">Code: {selectedParty.partyCode}</div>
              {selectedParty.creditLimit != null ? <div className="erp-fg-warning">Credit Limit: {formatInr(selectedParty.creditLimit)}</div> : null}
            </div>
          ) : null}
        </div>
      }
    />
  );
}
