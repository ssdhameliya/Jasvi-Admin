import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import {
  ErpButton,
  ErpDatePicker,
  ErpInput,
  ErpSelect,
  ErpTextarea,
  FormField,
} from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { useToast } from '../../components/erp/ToastProvider';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { DocumentEntryTemplate } from '../../components/templates/PageTemplates';
import { apiRequest, fetchAuthenticatedBlob, uploadBinary } from '../../core/api/httpClient';
import type { PurchaseDto } from '../../core/api/purchaseTypes';
import type { MasterPartyDto, OpPartyDto, SaleChargeDto, SaleLineDto, WarehouseDto } from '../../core/api/salesTypes';
import { addDaysToIso, formatInr, todayBusinessIso } from '../../core/clock/businessClock';
import { handleWorkflowEnterKey } from '../../core/keyboard/shortcuts';
import { useLookupValues } from '../../core/lookups/useLookups';
import { indianRupeesInWords } from '../../core/math/amountInWords';
import { calculateDocumentTotals, calculateLine } from '../../core/math/calculationEngine';
import { validateGstin } from '../../core/validation/gstin';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import { useSettings } from '../../core/settings/settingsStore';
import { useAppDialog } from '../../components/erp/dialogs/AppDialogProvider';
import { DispatchBarcodeModal } from '../sales/components/SalesDialogs';

interface MasterItemDto {
  id: number;
  itemCode: string;
  description?: string;
  category?: string;
  unit?: string;
  hsn?: string;
  gst?: number;
  discountPercent?: number;
  purchasePrice?: number;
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
  warehouseId: string;
  warehouseName: string;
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

function calculateDueDate(invoiceDate: string, paymentTerms: string): string {
  if (!invoiceDate) return '';
  const norm = paymentTerms.trim().toLowerCase();
  if (!norm || norm.includes('receipt') || norm.includes('immediate')) return invoiceDate;
  const m = /(\d+)/.exec(norm);
  return m ? addDaysToIso(invoiceDate, Number(m[1])) : invoiceDate;
}

export function PurchaseEditorPage({ initialPurchase, onDone }: { initialPurchase?: PurchaseDto; onDone: () => void }) {
  const { pushToast } = useToast();
  const { confirm } = useAppDialog();
  const { getSetting, isFlagEnabled } = useSettings();
  const companyGstin = getSetting('company.gstin', '');
  const lineGodownEnabled = isFlagEnabled('inventory.line_godown.enabled', false);
  const qc = useQueryClient();

  const isEdit = Boolean(initialPurchase?.id && initialPurchase.id > 0);
  const nextNoQ = useQuery({
    queryKey: ['purchases', 'next-invoice'],
    enabled: !isEdit,
    queryFn: async ({ signal }) =>
      (await apiRequest<string | { invoiceNo?: string; value?: string }>('/api/operations/purchases/next-invoice', { signal })).data,
  });

  const suppliersQ = useQuery({
    queryKey: ['master', 'parties', 'SUPPLIER'],
    queryFn: async ({ signal }) => (await apiRequest<MasterPartyDto[]>('/api/master/parties?type=SUPPLIER', { signal })).data ?? [],
  });

  const itemsQ = useQuery({
    queryKey: ['operations', 'purchases', 'entry-items'],
    queryFn: async ({ signal }) => (await apiRequest<MasterItemDto[]>('/api/operations/purchases/entry-items', { signal })).data ?? [],
  });

  const warehousesQ = useQuery({
    queryKey: ['inventory', 'warehouses'],
    queryFn: async ({ signal }) => (await apiRequest<WarehouseDto[]>('/api/inventory/warehouses', { signal })).data ?? [],
  });

  const paymentTermsQ = useLookupValues('PAYMENT_TERMS');
  const gstTypesQ = useLookupValues('GST_TYPE');
  const chargeTypesQ = useLookupValues('CHARGES');
  const transportersQ = useLookupValues('TRANSPORTER');

  const resolvedNextNo =
    typeof nextNoQ.data === 'string'
      ? nextNoQ.data
      : nextNoQ.data?.invoiceNo ?? nextNoQ.data?.value ?? '';

  const [invoiceNo, setInvoiceNo] = useState(initialPurchase?.invoiceNo ?? '');
  const [invoiceDate, setInvoiceDate] = useState(initialPurchase?.invoiceDate || todayBusinessIso());
  const [selectedSupplierId, setSelectedSupplierId] = useState(initialPurchase?.supplier?.id ? String(initialPurchase.supplier.id) : '');
  const [sameAsBilling, setSameAsBilling] = useState(initialPurchase?.sameAsBilling ?? true);
  const [billingAddress, setBillingAddress] = useState(initialPurchase?.billingAddress ?? '');
  const [billingGstin, setBillingGstin] = useState(initialPurchase?.billingGstin ?? initialPurchase?.supplier?.gstin ?? '');
  const [deliveryAddress, setDeliveryAddress] = useState(initialPurchase?.deliveryAddress ?? '');
  const [deliveryGstin, setDeliveryGstin] = useState(initialPurchase?.deliveryGstin ?? '');
  const [paymentTerms, setPaymentTerms] = useState(initialPurchase?.paymentTerms ?? '');
  const [warehouseId, setWarehouseId] = useState(initialPurchase?.warehouseId ? String(initialPurchase.warehouseId) : '');
  const [poDate, setPoDate] = useState(initialPurchase?.poDate ?? '');
  const [orderNo, setOrderNo] = useState(initialPurchase?.orderNo ?? '');
  const [gstType, setGstType] = useState(initialPurchase?.gstType || 'GST');
  const [transporter, setTransporter] = useState(initialPurchase?.transporter ?? '');
  const [transporterGstin, setTransporterGstin] = useState(initialPurchase?.transporterGstin ?? '');
  const [vehicleNumber, setVehicleNumber] = useState(initialPurchase?.vehicleNumber ?? '');
  const [contactPerson, setContactPerson] = useState(initialPurchase?.contactPerson ?? '');
  const [contactPersonMobile, setContactPersonMobile] = useState(initialPurchase?.contactPersonMobile ?? '');
  const [notes, setNotes] = useState(initialPurchase?.notes ?? initialPurchase?.remarks ?? '');

  const [lines, setLines] = useState<EditableLine[]>(
    initialPurchase?.lines?.length
      ? initialPurchase.lines.map((l) => ({
          itemCode: l.itemCode ?? '',
          itemDescription: l.itemDescription ?? '',
          itemCategory: l.itemCategory ?? '',
          itemHsn: l.itemHsn ?? '',
          itemUnit: l.itemUnit ?? '',
          itemRemarks: l.itemRemarks ?? '',
          warehouseId: l.warehouseId != null ? String(l.warehouseId) : '',
          warehouseName: l.warehouseName ?? '',
          quantity: String(l.quantity ?? 1),
          rate: String(l.rate ?? 0),
          discountPercent: String(l.discountPercent ?? 0),
          gstPercent: String(l.gstPercent ?? 0),
        }))
      : []
  );

  const [charges, setCharges] = useState<EditableCharge[]>(
    (initialPurchase?.charges ?? []).map((c) => ({
      chargeType: c.chargeType,
      amount: String(c.amount),
      taxable: Boolean(c.taxable),
      gstPercent: String(c.gstPercent ?? 0),
    }))
  );

  const [itemSearch, setItemSearch] = useState('');
  const [draftQty, setDraftQty] = useState('1');
  const [draftRate, setDraftRate] = useState('0');
  const [draftDisc, setDraftDisc] = useState('0');
  const [draftGst, setDraftGst] = useState('18');
  const [selectedItemCode, setSelectedItemCode] = useState('');
  const [selectedLineIdx, setSelectedLineIdx] = useState<number | null>(null);
  const [draftLineWhId, setDraftLineWhId] = useState('');
  const [editingLineIdx, setEditingLineIdx] = useState<number | null>(null);

  const [chargesOpen, setChargesOpen] = useState(false);
  const [barcodeOpen, setBarcodeOpen] = useState(false);
  const [newSupplierOpen, setNewSupplierOpen] = useState(false);
  const [newSupForm, setNewSupForm] = useState({ partyCode: '', name: '', phone: '', email: '', gstin: '', address: '' });
  const [pendingAttachment, setPendingAttachment] = useState<File | null>(null);

  const suppliers = useMemo(() => (suppliersQ.data ?? []).filter((s) => s.active !== false), [suppliersQ.data]);
  const warehouses = useMemo(() => (warehousesQ.data ?? []).filter((w) => w.active !== false), [warehousesQ.data]);
  const activeWarehouse = warehouses.find((w) => String(w.id) === warehouseId);
  const selectedSupplier = suppliers.find((s) => String(s.id) === selectedSupplierId);

  const { pending, consumeForView } = useDeepLink();
  useEffect(() => {
    if (initialPurchase || !pending || pending.view !== 'purchase-editor' || !pending.reference) return;
    const ref = pending.reference.trim();
    // 1. Check item-code deep link (ItemTransactionContext.purchase() parity)
    const allItems = itemsQ.data ?? [];
    if (allItems.length > 0) {
      const matchedItem = allItems.find((it) => it.itemCode.toLowerCase() === ref.toLowerCase());
      if (matchedItem) {
        setSelectedItemCode(matchedItem.itemCode);
        setItemSearch(matchedItem.itemCode);
        setDraftRate(String(matchedItem.purchasePrice ?? 0));
        setDraftDisc(String(matchedItem.discountPercent ?? 0));
        setDraftGst(String(matchedItem.gst ?? 18));
        consumeForView('purchase-editor');
        return;
      }
    }
    // 2. Otherwise resolve supplier deep link
    if (suppliers.length === 0) return;
    const matchedSup =
      (pending.recordId != null ? suppliers.find((s) => String(s.id) === String(pending.recordId)) : undefined) ??
      suppliers.find((s) => s.partyCode === ref);
    if (matchedSup?.id) {
      setSelectedSupplierId(String(matchedSup.id));
      setBillingAddress(matchedSup.address ?? '');
      setBillingGstin(matchedSup.gstin ?? '');
      setContactPerson(matchedSup.contactPerson ?? '');
      setContactPersonMobile(matchedSup.phone ?? '');
      setDeliveryAddress(matchedSup.address ?? '');
      setDeliveryGstin(matchedSup.gstin ?? '');
      consumeForView('purchase-editor');
    }
  }, [initialPurchase, pending, consumeForView, suppliers, itemsQ.data]);

  useEffect(() => {
    if (!warehouseId && warehouses.length > 0) {
      const def = warehouses.find((w) => w.isDefault) ?? warehouses[0];
      if (def) setWarehouseId(String(def.id));
    }
  }, [warehouseId, warehouses]);

  const handleSelectSupplier = (idStr: string) => {
    setSelectedSupplierId(idStr);
    const sup = suppliers.find((s) => String(s.id) === idStr);
    if (!sup) return;
    setBillingAddress(sup.address ?? '');
    setBillingGstin(sup.gstin ?? '');
    setContactPerson(sup.contactPerson ?? '');
    setContactPersonMobile(sup.phone ?? '');
    if (sameAsBilling) {
      setDeliveryAddress(sup.address ?? '');
      setDeliveryGstin(sup.gstin ?? '');
    }
    const compState = companyGstin.trim().slice(0, 2);
    const supState = (sup.gstin ?? '').trim().slice(0, 2);
    if (compState.length === 2 && supState.length === 2 && /^\d{2}$/.test(compState) && /^\d{2}$/.test(supState)) {
      const avail = gstTypesQ.data?.length ? gstTypesQ.data : ['GST', 'IGST'];
      const want = compState === supState ? 'GST' : 'IGST';
      const match = avail.find((t) => t.toUpperCase().includes(want));
      if (match) setGstType(match);
    }
  };

  const filteredItems = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    const list = (itemsQ.data ?? []).filter((i) => i.active !== false);
    if (!q) return list.slice(0, 50);
    return list.filter((i) => `${i.itemCode} ${i.description ?? ''} ${i.hsn ?? ''} ${i.category ?? ''}`.toLowerCase().includes(q)).slice(0, 50);
  }, [itemsQ.data, itemSearch]);

  const handlePickItem = (code: string) => {
    setSelectedItemCode(code);
    const item = (itemsQ.data ?? []).find((i) => i.itemCode === code);
    if (!item) return;
    setDraftRate(String(item.purchasePrice ?? 0));
    setDraftDisc(String(item.discountPercent ?? 0));
    setDraftGst(String(item.gst ?? 18));
  };

  const handleAddLine = () => {
    const item = (itemsQ.data ?? []).find((i) => i.itemCode === selectedItemCode);
    if (!item && !itemSearch.trim()) {
      pushToast({ tone: 'warning', title: 'Select Item', body: 'Pick an item from Item Master first.' });
      return;
    }
    const qty = Number(draftQty);
    const rate = Number(draftRate);
    const disc = Number(draftDisc);
    const gst = Number(draftGst);
    if (!Number.isFinite(qty) || qty <= 0) {
      pushToast({ tone: 'warning', title: 'Invalid Qty', body: 'Quantity must be greater than zero.' });
      return;
    }
    if (!Number.isFinite(rate) || rate < 0) {
      pushToast({ tone: 'warning', title: 'Invalid Rate', body: 'Rate cannot be negative.' });
      return;
    }
    if (!Number.isFinite(disc) || disc < 0 || disc > 100 || !Number.isFinite(gst) || gst < 0 || gst > 100) {
      pushToast({ tone: 'warning', title: 'Invalid %', body: 'Discount % and GST % must be between 0 and 100.' });
      return;
    }
    const targetWhId = lineGodownEnabled && draftLineWhId ? draftLineWhId : warehouseId;
    const targetWhObj = warehouses.find((w) => String(w.id) === targetWhId) ?? activeWarehouse;
    const line: EditableLine = {
      itemCode: item?.itemCode ?? itemSearch.trim(),
      itemDescription: item?.description ?? itemSearch.trim(),
      itemCategory: item?.category ?? '',
      itemHsn: item?.hsn ?? '',
      itemUnit: item?.unit ?? 'Nos',
      itemRemarks: item?.remarks ?? '',
      warehouseId: targetWhId,
      warehouseName: targetWhObj?.warehouseName ?? '',
      quantity: draftQty || '1',
      rate: draftRate || '0',
      discountPercent: draftDisc || '0',
      gstPercent: draftGst || '0',
    };
    if (editingLineIdx !== null) {
      setLines((p) => p.map((x, i) => (i === editingLineIdx ? line : x)));
      setEditingLineIdx(null);
      setSelectedLineIdx(null);
    } else {
      setLines((p) => [...p, line]);
    }
    setSelectedItemCode('');
    setItemSearch('');
    setDraftQty('1');
    setDraftRate('0');
    setDraftDisc('0');
    setDraftLineWhId('');
  };

  const handleLoadLineForEdit = () => {
    if (selectedLineIdx === null) return;
    const target = lines[selectedLineIdx];
    if (!target) return;
    setEditingLineIdx(selectedLineIdx);
    setSelectedItemCode(target.itemCode);
    setItemSearch(target.itemCode);
    setDraftQty(target.quantity);
    setDraftRate(target.rate);
    setDraftDisc(target.discountPercent);
    setDraftGst(target.gstPercent);
    setDraftLineWhId(target.warehouseId);
  };

  const handleCancel = async () => {
    const isDirty = lines.length > 0 || Boolean(notes.trim()) || Boolean(orderNo.trim()) || Boolean(pendingAttachment);
    if (isDirty) {
      const ok = await confirm({
        title: 'Discard Unsaved Changes?',
        message: 'You have unsaved purchase edits. Leaving now will discard them.',
        confirmLabel: 'Discard & Exit',
      });
      if (!ok) return;
    }
    onDone();
  };

  const calc = useMemo(
    () =>
      calculateDocumentTotals(
        lines.map((l) => ({ quantity: l.quantity, rate: l.rate, discountPercent: l.discountPercent, taxPercent: l.gstPercent })),
        charges.map((c) => ({ amount: c.amount, taxable: c.taxable, taxPercent: c.gstPercent })),
        gstType
      ),
    [lines, charges, gstType]
  );

  const totalQty = lines.reduce((s, l) => s + (Number(l.quantity) || 0), 0);
  const dueDate = calculateDueDate(invoiceDate, paymentTerms);

  const createSupplierMut = useMutation({
    mutationFn: async () => {
      if (!newSupForm.name.trim()) throw new Error('Supplier name is required.');
      if (newSupForm.gstin.trim()) {
        const res = validateGstin(newSupForm.gstin);
        if (!res.valid) throw new Error(res.error ?? 'Invalid GSTIN');
      }
      return apiRequest<MasterPartyDto>('/api/master/parties?type=SUPPLIER', {
        method: 'POST',
        body: {
          partyType: 'SUPPLIER',
          partyCode: newSupForm.partyCode.trim(),
          name: newSupForm.name.trim(),
          phone: newSupForm.phone.trim(),
          email: newSupForm.email.trim(),
          gstin: newSupForm.gstin.trim().toUpperCase(),
          address: newSupForm.address.trim(),
          openingBalance: 0,
          active: true,
          rowVersion: 0,
        },
      });
    },
    onSuccess: (res) => {
      pushToast({ tone: 'success', title: 'Supplier Created', body: res.data?.name });
      setNewSupplierOpen(false);
      setNewSupForm({ partyCode: '', name: '', phone: '', email: '', gstin: '', address: '' });
      void qc.invalidateQueries({ queryKey: ['master', 'parties', 'SUPPLIER'] });
      if (res.data?.id) {
        setSelectedSupplierId(String(res.data.id));
        setBillingAddress(res.data.address ?? '');
        setBillingGstin(res.data.gstin ?? '');
      }
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Supplier Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const saveMut = useMutation({
    mutationFn: async () => {
      const supObj: OpPartyDto | null = selectedSupplier
        ? {
            id: selectedSupplier.id ?? null,
            partyCode: selectedSupplier.partyCode ?? '',
            name: selectedSupplier.name ?? '',
            email: selectedSupplier.email ?? '',
            phone: selectedSupplier.phone ?? '',
            gstin: selectedSupplier.gstin ?? '',
            address: selectedSupplier.address ?? '',
          }
        : initialPurchase?.supplier ?? null;
      if (!supObj?.id) throw new Error('Select a supplier from the dropdown.');
      if (!billingAddress.trim()) throw new Error('Billing Address is required.');
      if (lines.length === 0) throw new Error('Add at least one purchase item.');

      const payloadCharges: SaleChargeDto[] = charges
        .filter((c) => Number(c.amount) > 0)
        .map((c) => ({
          chargeType: c.chargeType || 'OTHER',
          amount: Number(c.amount) || 0,
          taxable: c.taxable,
          gstPercent: c.taxable ? Number(c.gstPercent) || 0 : 0,
        }));

      const payloadLines: SaleLineDto[] = lines.map((l) => {
        const res = calculateLine({ quantity: l.quantity, rate: l.rate, discountPercent: l.discountPercent, taxPercent: l.gstPercent });
        return {
          itemCode: l.itemCode,
          itemDescription: l.itemDescription,
          itemCategory: l.itemCategory,
          itemHsn: l.itemHsn,
          itemUnit: l.itemUnit,
          itemRemarks: l.itemRemarks,
          quantity: Number(l.quantity) || 0,
          rate: Number(l.rate) || 0,
          discountPercent: Number(l.discountPercent) || 0,
          discountAmount: res.discountAmount,
          gstPercent: Number(l.gstPercent) || 0,
          totalAmount: res.totalAmount,
          unitCostSnapshot: Number(l.rate) || 0,
          warehouseId: l.warehouseId ? Number(l.warehouseId) : warehouseId ? Number(warehouseId) : null,
          warehouseName: l.warehouseName || activeWarehouse?.warehouseName || null,
        };
      });

      const saved = await apiRequest<PurchaseDto>('/api/operations/purchases', {
        method: isEdit ? 'PUT' : 'POST',
        body: {
          id: isEdit ? initialPurchase?.id : null,
          invoiceNo: (invoiceNo || resolvedNextNo).trim(),
          invoiceDate,
          supplier: supObj,
          subtotal: calc.taxableAmount,
          gstAmount: calc.totalTax,
          totalAmount: calc.grandTotal,
          remarks: notes.trim(),
          emailSent: Boolean(initialPurchase?.emailSent),
          dueDate: dueDate || invoiceDate,
          paidAmount: Number(initialPurchase?.paidAmount ?? 0),
          paymentStatus: initialPurchase?.paymentStatus || 'PENDING',
          documentStatus: initialPurchase?.documentStatus || 'PENDING APPROVAL',
          warehouse: activeWarehouse?.warehouseName ?? initialPurchase?.warehouse ?? '',
          warehouseId: warehouseId ? Number(warehouseId) : null,
          paymentTerms: paymentTerms || '',
          currency: initialPurchase?.currency || 'INR',
          referenceNo: orderNo.trim(),
          gstTreatment: initialPurchase?.gstTreatment || gstType,
          transporter: transporter.trim(),
          lrAwbNo: initialPurchase?.lrAwbNo ?? '',
          discountType: initialPurchase?.discountType || 'NONE',
          discountAmount: calc.discountAmount,
          attachmentPath: initialPurchase?.attachmentPath ?? '',
          deliveryDate: initialPurchase?.deliveryDate || invoiceDate,
          billingAddress: billingAddress.trim(),
          deliveryAddress: (sameAsBilling ? billingAddress : deliveryAddress).trim(),
          billingGstin: billingGstin.trim().toUpperCase(),
          deliveryGstin: (sameAsBilling ? billingGstin : deliveryGstin).trim().toUpperCase(),
          gstType: gstType || 'GST',
          transporterGstin: transporterGstin.trim().toUpperCase(),
          vehicleNumber: vehicleNumber.trim().toUpperCase(),
          contactPerson: contactPerson.trim(),
          contactPersonMobile: contactPersonMobile.trim(),
          notes: notes.trim(),
          orderNo: orderNo.trim(),
          poDate: poDate || '',
          sameAsBilling,
          quantity: totalQty,
          charges: payloadCharges,
          lines: payloadLines,
          rowVersion: initialPurchase?.rowVersion ?? 0,
          pendingApprovalPaymentAmount: Number(initialPurchase?.pendingApprovalPaymentAmount ?? 0),
        },
      });
      let attachmentWarning: string | undefined;
      if (pendingAttachment && saved.data?.id && saved.data.id > 0 && !saved.staged) {
        try {
          await uploadBinary(
            `/api/support/documents/PURCHASE/${saved.data.id}/attachment-file?rowVersion=${saved.data.rowVersion ?? 0}`,
            pendingAttachment,
            pendingAttachment.name
          );
        } catch (attErr) {
          attachmentWarning = `Purchase saved, but attachment upload failed: ${attErr instanceof Error ? attErr.message : 'Error'}`;
        }
      } else if (pendingAttachment && saved.staged) {
        attachmentWarning = 'Purchase staged for Maker/Checker approval. Attach file after approval.';
      }
      return { saved, attachmentWarning };
    },
    onSuccess: ({ saved: res, attachmentWarning }) => {
      pushToast({
        tone: res.staged || attachmentWarning ? 'warning' : 'success',
        title: res.staged ? 'Staged (HTTP 202)' : attachmentWarning ? 'Purchase Saved (Attachment Warning)' : isEdit ? 'Purchase Updated' : 'Purchase Saved',
        body: attachmentWarning ?? res.staged?.userMessage ?? res.data?.invoiceNo,
      });
      void qc.invalidateQueries({ queryKey: ['operations', 'purchases'] });
      void qc.invalidateQueries({ queryKey: ['supplier-360'] });
      void qc.invalidateQueries({ queryKey: ['inventory'] });
      onDone();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const lineRows = useMemo(
    () =>
      lines.map((l, idx) => {
        const res = calculateLine({ quantity: l.quantity, rate: l.rate, discountPercent: l.discountPercent, taxPercent: l.gstPercent });
        return { ...l, id: idx, discAmt: res.discountAmount, taxable: res.taxableAmount, taxAmt: res.taxAmount, amount: res.totalAmount };
      }),
    [lines]
  );

  const lineColumns = useMemo<ColumnDef<(typeof lineRows)[number]>[]>(
    () => [
      { accessorKey: 'itemCode', header: 'Item Code', cell: ({ row }) => <span className="erp-mono">{row.original.itemCode}</span> },
      { accessorKey: 'itemDescription', header: 'Description' },
      { accessorKey: 'itemCategory', header: 'Category', cell: ({ row }) => row.original.itemCategory || '—' },
      { accessorKey: 'itemHsn', header: 'HSN/SAC', cell: ({ row }) => row.original.itemHsn || '—' },
      { accessorKey: 'itemUnit', header: 'Unit', cell: ({ row }) => row.original.itemUnit || '—' },
      { accessorKey: 'warehouseName', header: 'Godown', cell: ({ row }) => row.original.warehouseName || activeWarehouse?.warehouseName || '—' },
      { accessorKey: 'quantity', header: 'Qty', cell: ({ row }) => <span className="erp-mono">{row.original.quantity}</span>, meta: { align: 'right' } },
      { accessorKey: 'rate', header: 'Rate (₹)', cell: ({ row }) => <span className="erp-mono">{formatInr(Number(row.original.rate) || 0)}</span>, meta: { align: 'right' } },
      { accessorKey: 'discountPercent', header: 'Discount %', cell: ({ row }) => <span className="erp-mono">{row.original.discountPercent}%</span>, meta: { align: 'right' } },
      { accessorKey: 'discAmt', header: 'Discount (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-danger">{formatInr(row.original.discAmt)}</span>, meta: { align: 'right' } },
      { accessorKey: 'gstPercent', header: 'GST %', cell: ({ row }) => <span className="erp-mono">{row.original.gstPercent}%</span>, meta: { align: 'right' } },
      { accessorKey: 'taxable', header: 'Taxable (₹)', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.taxable)}</span>, meta: { align: 'right' } },
      { accessorKey: 'taxAmt', header: 'GST Amount (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-warning">{formatInr(row.original.taxAmt)}</span>, meta: { align: 'right' } },
      {
        accessorKey: 'amount',
        header: 'Amount (₹)',
        cell: ({ row }) => (
          <ErpButton
            size="sm"
            roleVariant={selectedLineIdx === row.original.id ? 'primary' : 'ghost'}
            onClick={() => setSelectedLineIdx(row.original.id)}
          >
            <span className="erp-mono erp-fg-orange font-bold">{formatInr(row.original.amount)}</span>
          </ErpButton>
        ),
        meta: { align: 'right' },
      },
    ],
    [activeWarehouse?.warehouseName, selectedLineIdx]
  );

  const isIgst = gstType.toUpperCase().includes('IGST');
  const displayNo = invoiceNo || resolvedNextNo;

  return (
    <>
      <DocumentEntryTemplate
        title={isEdit ? `Edit Purchase ${initialPurchase?.invoiceNo}` : 'Create Purchase Invoice'}
        subtitle="Create a supplier purchase with the same validation and calculation flow as Sales"
        icon="purchase"
        actions={
          <div className="flex flex-wrap gap-2">
            <ErpButton roleVariant="secondary" size="sm" icon="cancel" onClick={() => { void handleCancel(); }}>Cancel</ErpButton>
            <ErpButton roleVariant="secondary" size="sm" icon="barcode" disabled={!displayNo} onClick={() => setBarcodeOpen(true)}>Inward Barcode</ErpButton>
            <ErpButton roleVariant="save" size="sm" icon="save" disabled={saveMut.isPending} onClick={() => saveMut.mutate()}>Save</ErpButton>
          </div>
        }
        primaryColumn={
          <form
            data-workflow-form
            className="space-y-4"
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                e.preventDefault();
                if (!saveMut.isPending) saveMut.mutate();
                return;
              }
              if (e.key === 'F2') {
                e.preventDefault();
                document.getElementById('pe-item-q')?.focus();
                return;
              }
              handleWorkflowEnterKey(e);
            }}
            onSubmit={(e: FormEvent) => { e.preventDefault(); saveMut.mutate(); }}
          >
            <div className="erp-card p-4 space-y-3">
              <div className="text-sm font-extrabold">Supplier &amp; Purchase Details</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div className="lg:col-span-2 flex items-end gap-2">
                  <div className="flex-1">
                    <FormField label="Supplier" icon="supplier" required htmlFor="pe-sup">
                      <ErpSelect id="pe-sup" value={selectedSupplierId} onChange={(e) => handleSelectSupplier(e.target.value)}>
                        <option value="">Select supplier...</option>
                        {suppliers.map((s) => (
                          <option key={s.id} value={String(s.id)}>{s.partyCode} — {s.name}</option>
                        ))}
                      </ErpSelect>
                    </FormField>
                  </div>
                  <ErpButton size="sm" roleVariant="secondary" icon="create" onClick={() => setNewSupplierOpen(true)}>New Supplier</ErpButton>
                </div>
                <FormField label="Purchase No." icon="purchase" required htmlFor="pe-no"><ErpInput id="pe-no" value={displayNo} onChange={(e) => setInvoiceNo(e.target.value)} readOnly={isEdit} /></FormField>
                <FormField label="Purchase Date" icon="calendar" required htmlFor="pe-dt"><ErpDatePicker id="pe-dt" value={invoiceDate} onChange={setInvoiceDate} /></FormField>
                <FormField label="Delivery Address" icon="challan" htmlFor="pe-same">
                  <ErpButton size="sm" roleVariant={sameAsBilling ? 'primary' : 'secondary'} onClick={() => setSameAsBilling((v) => !v)}>
                    {sameAsBilling ? 'Same as Billing Address' : 'Different Delivery Address'}
                  </ErpButton>
                </FormField>

                <div className="lg:col-span-3">
                  <FormField label="Billing Address" icon="folder" required htmlFor="pe-baddr"><ErpTextarea id="pe-baddr" rows={2} value={billingAddress} onChange={(e) => setBillingAddress(e.target.value)} /></FormField>
                </div>
                <div className="lg:col-span-2">
                  <FormField label="Billing GSTIN" icon="tax" htmlFor="pe-bgst"><ErpInput id="pe-bgst" value={billingGstin} onChange={(e) => setBillingGstin(e.target.value.toUpperCase())} /></FormField>
                </div>

                {!sameAsBilling ? (
                  <>
                    <div className="lg:col-span-3">
                      <FormField label="Delivery Address" icon="challan" required htmlFor="pe-daddr"><ErpTextarea id="pe-daddr" rows={2} value={deliveryAddress} onChange={(e) => setDeliveryAddress(e.target.value)} /></FormField>
                    </div>
                    <div className="lg:col-span-2">
                      <FormField label="Delivery GSTIN" icon="tax" htmlFor="pe-dgst"><ErpInput id="pe-dgst" value={deliveryGstin} onChange={(e) => setDeliveryGstin(e.target.value.toUpperCase())} /></FormField>
                    </div>
                  </>
                ) : null}

                <FormField label="Payment Terms" icon="payment" htmlFor="pe-pt">
                  <ErpSelect id="pe-pt" value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)}>
                    <option value="">Select payment terms...</option>
                    {(paymentTermsQ.data ?? ['Immediate', '7 Days', '15 Days', '30 Days', '45 Days']).map((t) => <option key={t} value={t}>{t}</option>)}
                  </ErpSelect>
                </FormField>
                <FormField label="Additional Charges" icon="amount" htmlFor="pe-chg">
                  <ErpButton id="pe-chg" size="sm" roleVariant="secondary" icon="edit" onClick={() => setChargesOpen(true)}>
                    {charges.length ? `Manage (${charges.length})` : 'Manage Charges'}
                  </ErpButton>
                </FormField>
                <FormField label="Godown / Warehouse" icon="warehouse" required htmlFor="pe-wh">
                  <ErpSelect id="pe-wh" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
                    <option value="">Select godown...</option>
                    {warehouses.map((w) => <option key={w.id} value={String(w.id)}>{w.warehouseName}</option>)}
                  </ErpSelect>
                </FormField>
                <FormField label="PO Date" icon="calendar" htmlFor="pe-pod"><ErpDatePicker id="pe-pod" value={poDate} onChange={setPoDate} /></FormField>
                <FormField label="PO / Supplier Ref." icon="tag" htmlFor="pe-ord"><ErpInput id="pe-ord" value={orderNo} onChange={(e) => setOrderNo(e.target.value)} /></FormField>
              </div>
            </div>

            <div className="erp-card p-4 space-y-3">
              <div className="text-sm font-extrabold">Purchase Items</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-8 gap-2 items-end">
                <div className="lg:col-span-2">
                  <FormField label="Search Item Master" icon="search" htmlFor="pe-item-q">
                    <ErpInput id="pe-item-q" placeholder="Filter code, name, HSN..." value={itemSearch} onChange={(e) => setItemSearch(e.target.value)} />
                  </FormField>
                </div>
                <div className="lg:col-span-2">
                  <FormField label="Select Item" icon="item" htmlFor="pe-item-sel">
                    <ErpSelect id="pe-item-sel" value={selectedItemCode} onChange={(e) => handlePickItem(e.target.value)}>
                      <option value="">Pick item...</option>
                      {filteredItems.map((i) => <option key={i.id} value={i.itemCode}>{i.itemCode} — {i.description}</option>)}
                    </ErpSelect>
                  </FormField>
                </div>
                <FormField label="Qty" htmlFor="pe-dq"><ErpInput id="pe-dq" type="number" step="0.01" value={draftQty} onChange={(e) => setDraftQty(e.target.value)} /></FormField>
                <FormField label="Rate (₹)" htmlFor="pe-dr"><ErpInput id="pe-dr" type="number" step="0.01" value={draftRate} onChange={(e) => setDraftRate(e.target.value)} /></FormField>
                <FormField label="Disc %" htmlFor="pe-dd"><ErpInput id="pe-dd" type="number" step="0.01" value={draftDisc} onChange={(e) => setDraftDisc(e.target.value)} /></FormField>
                <FormField label="GST %" htmlFor="pe-dg"><ErpInput id="pe-dg" type="number" step="0.01" value={draftGst} onChange={(e) => setDraftGst(e.target.value)} /></FormField>
                {lineGodownEnabled ? (
                  <div className="lg:col-span-2">
                    <FormField label="Line Godown" icon="warehouse" htmlFor="pe-lwh">
                      <ErpSelect id="pe-lwh" value={draftLineWhId || warehouseId} onChange={(e) => setDraftLineWhId(e.target.value)}>
                        <option value="">Use Header Godown</option>
                        {warehouses.map((w) => <option key={w.id} value={String(w.id)}>{w.warehouseName}</option>)}
                      </ErpSelect>
                    </FormField>
                  </div>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                <ErpButton size="sm" roleVariant={editingLineIdx !== null ? 'save' : 'create'} icon={editingLineIdx !== null ? 'save' : 'create'} onClick={handleAddLine}>
                  {editingLineIdx !== null ? 'Update Line' : 'Add Item'}
                </ErpButton>
                <ErpButton size="sm" roleVariant="secondary" icon="edit" disabled={selectedLineIdx === null} onClick={handleLoadLineForEdit}>
                  Edit Line
                </ErpButton>
                {editingLineIdx !== null ? (
                  <ErpButton
                    size="sm"
                    roleVariant="ghost"
                    icon="cancel"
                    onClick={() => {
                      setEditingLineIdx(null);
                      setSelectedItemCode('');
                      setItemSearch('');
                      setDraftQty('1');
                      setDraftRate('0');
                      setDraftDisc('0');
                      setDraftLineWhId('');
                    }}
                  >
                    Cancel Edit
                  </ErpButton>
                ) : null}
                <ErpButton
                  size="sm"
                  roleVariant="delete"
                  icon="delete"
                  disabled={selectedLineIdx === null}
                  onClick={() => {
                    if (selectedLineIdx === null) return;
                    setLines((p) => p.filter((_, i) => i !== selectedLineIdx));
                    setSelectedLineIdx(null);
                  }}
                >
                  Remove
                </ErpButton>
              </div>
              <ErpDataTable data={lineRows} columns={lineColumns} emptyMessage="No items added yet. Search and add items to create your purchase." />
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs pt-1">
                <span>Total Items: <strong>{lines.length}</strong> (Qty: <strong className="erp-mono">{totalQty}</strong>)</span>
                <div className="flex flex-wrap gap-3 erp-mono">
                  <span>Discount: <strong className="erp-fg-danger">{formatInr(calc.discountAmount)}</strong></span>
                  <span>GST: <strong className="erp-fg-warning">{formatInr(calc.totalTax)}</strong></span>
                  <span>Charges: <strong>{formatInr(calc.chargeAmount)}</strong></span>
                  <span>Net: <strong className="erp-fg-orange">{formatInr(calc.grandTotal)}</strong></span>
                </div>
              </div>
            </div>
          </form>
        }
        summaryColumn={
          <div className="space-y-3 text-xs">
            <div className="erp-card p-3.5 space-y-2">
              <div className="text-sm font-extrabold">Purchase Summary</div>
              <div className="flex justify-between"><span>Sub Total</span><strong className="erp-mono">{formatInr(calc.grossItems)}</strong></div>
              <div className="flex justify-between"><span>Total Discount</span><strong className="erp-mono erp-fg-danger">{formatInr(calc.discountAmount)}</strong></div>
              <div className="flex justify-between"><span>Taxable Amount</span><strong className="erp-mono">{formatInr(calc.taxableAmount)}</strong></div>
              <div className="flex justify-between"><span>Charges</span><strong className="erp-mono">{formatInr(calc.chargeAmount)}</strong></div>
              {!isIgst ? (
                <>
                  <div className="flex justify-between"><span>CGST</span><strong className="erp-mono erp-fg-info">{formatInr(calc.cgstAmount)}</strong></div>
                  <div className="flex justify-between"><span>SGST</span><strong className="erp-mono erp-fg-info">{formatInr(calc.sgstAmount)}</strong></div>
                </>
              ) : (
                <div className="flex justify-between"><span>IGST</span><strong className="erp-mono erp-fg-info">{formatInr(calc.igstAmount)}</strong></div>
              )}
              <div className="flex justify-between"><span>Total GST</span><strong className="erp-mono erp-fg-warning">{formatInr(calc.totalTax)}</strong></div>
              <div className="flex justify-between"><span>Round-Off</span><strong className="erp-mono">{formatInr(calc.roundOff)}</strong></div>
              <div className="flex justify-between pt-2 border-t text-base"><strong>Total Amount</strong><strong className="erp-mono erp-fg-orange">{formatInr(calc.grandTotal)}</strong></div>
              <div className="erp-fg-neutral">{indianRupeesInWords(calc.grandTotal)}</div>
            </div>

            <div className="erp-card p-3.5 space-y-2">
              <div className="text-sm font-extrabold">Tax &amp; Transport Details</div>
              <FormField label="GST Type" icon="tax" required htmlFor="pe-gtype">
                <ErpSelect id="pe-gtype" value={gstType} onChange={(e) => setGstType(e.target.value)}>
                  {(gstTypesQ.data?.length ? gstTypesQ.data : ['GST', 'IGST']).map((t) => <option key={t} value={t}>{t}</option>)}
                </ErpSelect>
              </FormField>
              <FormField label="Transporter" icon="challan" htmlFor="pe-tr">
                <ErpSelect id="pe-tr" value={transporter} onChange={(e) => setTransporter(e.target.value)}>
                  <option value="">Select transporter...</option>
                  {(transportersQ.data ?? []).map((t) => <option key={t} value={t}>{t}</option>)}
                </ErpSelect>
              </FormField>
              <FormField label="Transporter GSTIN" icon="tax" htmlFor="pe-tgst"><ErpInput id="pe-tgst" value={transporterGstin} onChange={(e) => setTransporterGstin(e.target.value.toUpperCase())} /></FormField>
              <FormField label="Vehicle Number" icon="challan" htmlFor="pe-veh"><ErpInput id="pe-veh" value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())} /></FormField>
              <FormField label="Contact Person" icon="customer" htmlFor="pe-cp"><ErpInput id="pe-cp" value={contactPerson} onChange={(e) => setContactPerson(e.target.value)} /></FormField>
              <FormField label="Contact Mobile" icon="phone" htmlFor="pe-cm"><ErpInput id="pe-cm" value={contactPersonMobile} onChange={(e) => setContactPersonMobile(e.target.value)} /></FormField>
              <FormField label="Notes / Remarks" icon="edit" htmlFor="pe-notes"><ErpTextarea id="pe-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></FormField>
            </div>

            <div className="erp-card p-3.5 space-y-2">
              <div className="text-sm font-extrabold">Attachments</div>
              <div className="erp-fg-neutral">{pendingAttachment?.name || initialPurchase?.attachmentPath || 'No attachments'}</div>
              <ErpInput type="file" onChange={(e) => setPendingAttachment(e.target.files?.[0] ?? null)} />
              <div className="flex flex-wrap gap-2">
                {isEdit && initialPurchase?.attachmentPath ? (
                  <ErpButton
                    size="sm"
                    roleVariant="view"
                    icon="view"
                    onClick={async () => {
                      try {
                        const res = await fetchAuthenticatedBlob(`/api/support/documents/PURCHASE/${initialPurchase.id}/attachment-file`, initialPurchase.attachmentPath || 'attachment');
                        window.open(res.blobUrl, '_blank', 'noopener');
                      } catch (err) {
                        pushToast({ tone: 'danger', title: 'Preview Failed', body: err instanceof Error ? err.message : 'Error' });
                      }
                    }}
                  >
                    Preview
                  </ErpButton>
                ) : null}
                {pendingAttachment ? <ErpButton size="sm" roleVariant="delete" icon="delete" onClick={() => setPendingAttachment(null)}>Remove</ErpButton> : null}
              </div>
            </div>
          </div>
        }
      />

      <ModalFrame open={chargesOpen} title="Manage Additional Charges" icon="amount" onClose={() => setChargesOpen(false)}>
        <div className="space-y-3">
          {charges.map((c, idx) => (
            <div key={idx} className="erp-card p-3 grid grid-cols-2 sm:grid-cols-4 gap-2 items-end">
              <FormField label="Charge Type" htmlFor={`ct-${idx}`}>
                <ErpSelect id={`ct-${idx}`} value={c.chargeType} onChange={(e) => setCharges((p) => p.map((x, i) => (i === idx ? { ...x, chargeType: e.target.value } : x)))}>
                  {(chargeTypesQ.data?.length ? chargeTypesQ.data : ['FREIGHT', 'PACKING', 'LOADING', 'INSURANCE', 'OTHER']).map((t) => <option key={t} value={t}>{t}</option>)}
                </ErpSelect>
              </FormField>
              <FormField label="Amount (₹)" htmlFor={`ca-${idx}`}>
                <ErpInput id={`ca-${idx}`} type="number" step="0.01" value={c.amount} onChange={(e) => setCharges((p) => p.map((x, i) => (i === idx ? { ...x, amount: e.target.value } : x)))} />
              </FormField>
              <FormField label="GST %" htmlFor={`cg-${idx}`}>
                <ErpInput id={`cg-${idx}`} type="number" step="0.01" value={c.gstPercent} onChange={(e) => setCharges((p) => p.map((x, i) => (i === idx ? { ...x, gstPercent: e.target.value, taxable: Number(e.target.value) > 0 } : x)))} />
              </FormField>
              <ErpButton size="sm" roleVariant="delete" icon="delete" onClick={() => setCharges((p) => p.filter((_, i) => i !== idx))}>Remove</ErpButton>
            </div>
          ))}
          <div className="flex justify-between">
            <ErpButton size="sm" roleVariant="create" icon="create" onClick={() => setCharges((p) => [...p, { chargeType: 'FREIGHT', amount: '0', taxable: true, gstPercent: '18' }])}>Add Charge</ErpButton>
            <ErpButton size="sm" roleVariant="save" onClick={() => setChargesOpen(false)}>Done</ErpButton>
          </div>
        </div>
      </ModalFrame>

      <ModalFrame open={newSupplierOpen} title="Add New Supplier" icon="supplier" onClose={() => setNewSupplierOpen(false)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); createSupplierMut.mutate(); }}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Code" icon="tag" htmlFor="ns-code"><ErpInput id="ns-code" value={newSupForm.partyCode} onChange={(e) => setNewSupForm((p) => ({ ...p, partyCode: e.target.value }))} /></FormField>
            <FormField label="Supplier Name" icon="supplier" required htmlFor="ns-name"><ErpInput id="ns-name" value={newSupForm.name} onChange={(e) => setNewSupForm((p) => ({ ...p, name: e.target.value }))} /></FormField>
            <FormField label="Mobile" icon="phone" htmlFor="ns-ph"><ErpInput id="ns-ph" value={newSupForm.phone} onChange={(e) => setNewSupForm((p) => ({ ...p, phone: e.target.value }))} /></FormField>
            <FormField label="Email" icon="email" htmlFor="ns-em"><ErpInput id="ns-em" type="email" value={newSupForm.email} onChange={(e) => setNewSupForm((p) => ({ ...p, email: e.target.value }))} /></FormField>
            <FormField label="GSTIN" icon="tax" htmlFor="ns-gst"><ErpInput id="ns-gst" value={newSupForm.gstin} onChange={(e) => setNewSupForm((p) => ({ ...p, gstin: e.target.value.toUpperCase() }))} /></FormField>
          </div>
          <FormField label="Address" icon="folder" htmlFor="ns-addr"><ErpTextarea id="ns-addr" rows={2} value={newSupForm.address} onChange={(e) => setNewSupForm((p) => ({ ...p, address: e.target.value }))} /></FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setNewSupplierOpen(false)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" icon="save" disabled={createSupplierMut.isPending}>Save Supplier</ErpButton>
          </div>
        </form>
      </ModalFrame>

      {barcodeOpen ? <DispatchBarcodeModal open docNumber={displayNo} partyName={selectedSupplier?.name} onClose={() => setBarcodeOpen(false)} /> : null}
    </>
  );
}
