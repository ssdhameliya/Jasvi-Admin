import { useEffect, useMemo, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import {
  ErpButton,
  ErpDatePicker,
  ErpFileButton,
  ErpIcon,
  ErpInput,
  ErpSelect,
  ErpTextarea,
  ErpToggleSwitch,
  FormField,
  StatusBadge,
} from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { useToast } from '../../components/erp/ToastProvider';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { useAppDialog } from '../../components/erp/dialogs/AppDialogProvider';
import { apiRequest, fetchAuthenticatedBlob, uploadBinary } from '../../core/api/httpClient';
import type {
  MasterPartyDto,
  OpPartyDto,
  SaleChargeDto,
  SaleDto,
  SaleLineDto,
  WarehouseDto,
} from '../../core/api/salesTypes';
import { useAuth } from '../../core/auth/permissions';
import { addDaysToIso, formatBusinessDate, formatInr, todayBusinessIso } from '../../core/clock/businessClock';
import { handleWorkflowEnterKey } from '../../core/keyboard/shortcuts';
import { calculateDocumentTotals, calculateLine } from '../../core/math/calculationEngine';
import { useSettings } from '../../core/settings/settingsStore';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import { DispatchBarcodeModal } from './components/SalesDialogs';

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
  purchasePrice?: number;
  openingStock?: number;
  remarks?: string;
  active?: boolean;
}

interface LookupDto {
  lookupValue: string;
  description?: string;
  active?: boolean;
}

interface SalesEntryBootstrapDto {
  paymentTerms?: string[];
  chargeTypes?: string[];
  gstTypes?: string[];
  transporters?: LookupDto[];
  customers?: MasterPartyDto[];
}

interface CreditHealthDto {
  netReceivable?: number;
  overdueCount?: number;
  overdueAmount?: number;
  creditLimit?: number;
  lastPaymentAmount?: number;
  lastPaymentDate?: string;
}

interface ItemPricingDto {
  purchaseCost?: number;
  lastSoldRate?: number;
  lastSoldDate?: string;
  matchedRule?: { specialRate?: number; discountPercent?: number; minQty?: number } | null;
}

interface EditableLine {
  id: string;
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
  unitCostSnapshot: number;
  isHydrated?: boolean;
  warehouseId: string;
  warehouseName: string;
}

interface EditableCharge {
  chargeType: string;
  amount: string;
  taxable: boolean;
  gstPercent: string;
}

const LEGACY_PO_RE = /^PO\/\d{2}-\d{2}-\d{4}\/\d{4}$/;

function makeEmptyLine(warehouseId = '', warehouseName = ''): EditableLine {
  return {
    id: `ln-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    itemCode: '',
    itemDescription: '',
    itemCategory: '',
    itemHsn: '',
    itemUnit: '',
    itemRemarks: '',
    quantity: '1',
    rate: '0',
    discountPercent: '0',
    gstPercent: '0',
    unitCostSnapshot: 0,
    isHydrated: false,
    warehouseId,
    warehouseName,
  };
}

function toEditableLine(l: SaleLineDto, idx: number): EditableLine {
  return {
    id: `hyd-${idx}-${l.itemCode ?? ''}`,
    itemCode: l.itemCode ?? '',
    itemDescription: l.itemDescription ?? '',
    itemCategory: l.itemCategory ?? '',
    itemHsn: l.itemHsn ?? '',
    itemUnit: l.itemUnit ?? '',
    itemRemarks: l.itemRemarks ?? '',
    quantity: String(l.quantity ?? 1),
    rate: String(l.rate ?? 0),
    discountPercent: String(l.discountPercent ?? 0),
    gstPercent: String(l.gstPercent ?? 0),
    unitCostSnapshot: Number(l.unitCostSnapshot ?? 0),
    isHydrated: true,
    warehouseId: l.warehouseId != null ? String(l.warehouseId) : '',
    warehouseName: l.warehouseName ?? '',
  };
}

function calculatePaymentDueDate(invoiceDate: string, paymentTerms: string): string {
  if (!invoiceDate) return '';
  const norm = paymentTerms.trim().toLowerCase();
  if (!norm || norm.includes('receipt') || norm.includes('immediate')) return invoiceDate;
  const m = /(\d+)/.exec(norm);
  if (!m) return invoiceDate;
  return addDaysToIso(invoiceDate, Number(m[1]));
}

function suggestGstType(companyGstin: string, billingGstin: string, available: readonly string[]): string | null {
  const c = companyGstin.trim();
  const b = billingGstin.trim();
  if (!/^\d{2}/.test(c) || !/^\d{2}/.test(b)) return null;
  const target = c.slice(0, 2) === b.slice(0, 2) ? 'GST' : 'IGST';
  return available.find((x) => x.toUpperCase() === target) ?? target;
}

export function SaleEditorPage({
  initialSale,
  onDone,
}: {
  initialSale?: SaleDto;
  onDone: () => void;
}) {
  const { pushToast } = useToast();
  const appDialog = useAppDialog();
  const qc = useQueryClient();
  const { hasPermission } = useAuth();
  const { getSetting, isFlagEnabled } = useSettings();
  const canSavePerm = hasPermission(initialSale ? 'SALES.EDIT' : 'SALES.CREATE');

  const companyGstin = getSetting('company.gstin', '');
  const defaultCreditLimit = Number(getSetting('credit_control.default_limit', '500000')) || 500000;
  const creditHardStop = isFlagEnabled('module.automation.creditHardStop', false) || getSetting('credit_control.hard_stop', 'false') === 'true';
  const lineGodownSetting = getSetting('inventory.line_godown.enabled', 'false') === 'true';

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

  const bootstrapQ = useQuery({
    queryKey: ['master', 'sales-entry-bootstrap'],
    queryFn: async ({ signal }) =>
      (await apiRequest<SalesEntryBootstrapDto>('/api/master/sales-entry-bootstrap', { signal })).data,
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
  const activeWarehouses = useMemo(() => (warehousesQ.data ?? []).filter((w) => w.active !== false), [warehousesQ.data]);
  const paymentTermsOptions = useMemo(() => bootstrapQ.data?.paymentTerms ?? [], [bootstrapQ.data?.paymentTerms]);
  const chargeTypeOptions = useMemo(() => bootstrapQ.data?.chargeTypes ?? [], [bootstrapQ.data?.chargeTypes]);
  const gstTypeOptions = useMemo(() => bootstrapQ.data?.gstTypes ?? [], [bootstrapQ.data?.gstTypes]);
  const transporterOptions = useMemo(() => (bootstrapQ.data?.transporters ?? []).filter((t) => t.active !== false), [bootstrapQ.data?.transporters]);
  const customerList = useMemo(
    () => (bootstrapQ.data?.customers ?? []).filter((c) => c.active !== false && !c.enquiryOnly),
    [bootstrapQ.data?.customers]
  );

  const [hydratedId, setHydratedId] = useState<number | null>(null);
  const [dirty, setDirty] = useState(false);
  const [invoiceNo, setInvoiceNo] = useState(initialSale?.invoiceNo ?? '');
  const [invoiceDate, setInvoiceDate] = useState(() => initialSale?.invoiceDate || todayBusinessIso());
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(initialSale?.customer?.id ? String(initialSale.customer.id) : '');
  const [gstType, setGstType] = useState(initialSale?.gstType || '');
  const [warehouseId, setWarehouseId] = useState<string>(initialSale?.warehouseId ? String(initialSale.warehouseId) : '');
  const [paymentTerms, setPaymentTerms] = useState(initialSale?.paymentTerms || '');
  const [salesperson] = useState(initialSale?.salesperson || 'Admin');
  const [orderNo, setOrderNo] = useState(() => {
    const raw = initialSale?.orderNo ?? '';
    return LEGACY_PO_RE.test(raw.trim()) ? '' : raw;
  });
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
  const [notes, setNotes] = useState(initialSale?.notes ?? '');
  const [lines, setLines] = useState<EditableLine[]>([]);
  const [charges, setCharges] = useState<EditableCharge[]>([]);

  // 1:1 Sale.fxml Single-Row Line Entry Toolbar state
  const [entryLine, setEntryLine] = useState<EditableLine>(() => makeEmptyLine());
  const [selectedLineId, setSelectedLineId] = useState<string | null>(null);
  const [entryInsight, setEntryInsight] = useState<ItemPricingDto | null>(null);

  // Additional Charges modal (1:1 DocumentChargeDialog)
  const [chargesModalOpen, setChargesModalOpen] = useState(false);
  const [chargesDraft, setChargesDraft] = useState<EditableCharge[]>([]);

  const [pendingAttachment, setPendingAttachment] = useState<File | null>(null);
  const [removeAttachmentFlag, setRemoveAttachmentFlag] = useState(false);
  const [barcodeOpen, setBarcodeOpen] = useState(false);
  const [creditConfirmOpen, setCreditConfirmOpen] = useState(false);
  const [confirmBackOpen, setConfirmBackOpen] = useState(false);
  const [godownSwitchMsg, setGodownSwitchMsg] = useState<string | null>(null);
  const [newCustomerOpen, setNewCustomerOpen] = useState(false);
  const [newCustForm, setNewCustForm] = useState({ name: '', phone: '', email: '', gstin: '', address: '' });

  const { pending, consumeForView } = useDeepLink();
  useEffect(() => {
    if (initialSale || !pending || pending.view !== 'sale-editor' || !pending.reference) return;
    if (customerList.length === 0 && (itemsQ.data ?? []).length === 0) return;
    const ref = pending.reference.trim();
    const matchedCust =
      (pending.recordId != null ? customerList.find((c) => String(c.id) === String(pending.recordId)) : undefined) ??
      customerList.find((c) => c.partyCode === ref);
    if (matchedCust?.id) {
      setSelectedCustomerId(String(matchedCust.id));
      consumeForView('sale-editor');
      return;
    }
    const matchedItem = (itemsQ.data ?? []).find((it) => it.itemCode === ref);
    if (matchedItem) {
      setEntryLine((prev) => ({
        ...prev,
        itemCode: matchedItem.itemCode,
        itemDescription: matchedItem.description ?? '',
        itemCategory: matchedItem.category ?? '',
        itemHsn: matchedItem.hsn ?? '',
        itemUnit: matchedItem.unit ?? 'NOS',
        rate: String(matchedItem.sellingPrice ?? 0),
        gstPercent: String(matchedItem.gst ?? 18),
        discountPercent: String(matchedItem.discountPercent ?? 0),
        unitCostSnapshot: Number(matchedItem.purchasePrice ?? 0),
      }));
      consumeForView('sale-editor');
    }
  }, [initialSale, pending, consumeForView, customerList, itemsQ.data]);

  useEffect(() => {
    const errs: string[] = [];
    if (bootstrapQ.isError) errs.push('Sales bootstrap');
    if (nextNoQ.isError) errs.push('Next invoice #');
    if (itemsQ.isError) errs.push('Items');
    if (warehousesQ.isError) errs.push('Warehouses');
    if (detailQ.isError) errs.push('Invoice details');
    if (errs.length > 0) {
      pushToast({ tone: 'warning', title: 'Master Load Warning', body: `Failed to load: ${errs.join(', ')}` });
    }
  }, [bootstrapQ.isError, nextNoQ.isError, itemsQ.isError, warehousesQ.isError, detailQ.isError, pushToast]);

  useEffect(() => {
    if (!initialSale && resolvedNextNo && !invoiceNo) setInvoiceNo(resolvedNextNo);
  }, [initialSale, resolvedNextNo, invoiceNo]);

  useEffect(() => {
    if (!initialSale && !warehouseId && activeWarehouses.length > 0) {
      const def = activeWarehouses.find((w) => w.isDefault) ?? activeWarehouses[0];
      if (def) setWarehouseId(String(def.id));
    }
  }, [initialSale, warehouseId, activeWarehouses]);

  useEffect(() => {
    if (!initialSale && !paymentTerms && paymentTermsOptions.length > 0) {
      setPaymentTerms(paymentTermsOptions.find((t) => t.toLowerCase() === '15 days') ?? paymentTermsOptions[0] ?? '');
    }
  }, [initialSale, paymentTerms, paymentTermsOptions]);

  useEffect(() => {
    if (!initialSale && !gstType && gstTypeOptions.length > 0) setGstType(gstTypeOptions[0] ?? '');
  }, [initialSale, gstType, gstTypeOptions]);

  useEffect(() => {
    const d = detailQ.data;
    if (!d || hydratedId === d.id) return;
    setHydratedId(d.id);
    setInvoiceNo(d.invoiceNo);
    if (d.invoiceDate) setInvoiceDate(d.invoiceDate);
    setSelectedCustomerId(d.customer?.id ? String(d.customer.id) : '');
    setGstType(d.gstType || gstTypeOptions[0] || 'GST');
    if (d.warehouseId) {
      setWarehouseId(String(d.warehouseId));
    } else if (d.warehouseName) {
      const byName = activeWarehouses.find((w) => w.warehouseName.toLowerCase() === d.warehouseName?.toLowerCase());
      if (byName) setWarehouseId(String(byName.id));
    }
    setPaymentTerms(d.paymentTerms || '15 Days');
    setOrderNo(LEGACY_PO_RE.test((d.orderNo ?? '').trim()) ? '' : d.orderNo ?? '');
    setPoDate(d.poDate ?? '');
    setBillingGstin(d.billingGstin || d.gstin || d.customer?.gstin || '');
    setBillingAddress(d.billingAddress || d.customer?.address || '');
    setSameAsBilling(d.sameAsBilling ?? true);
    setDeliveryGstin(d.deliveryGstin ?? '');
    setDeliveryAddress(d.deliveryAddress ?? '');
    setContactPerson(d.contactPerson ?? '');
    setContactPersonMobile(d.contactPersonMobile ?? '');
    setTransporter(d.transporter ?? '');
    setTransporterGstin(d.transporterGstin ?? '');
    setVehicleNumber(d.vehicleNumber ?? '');
    setNotes(d.notes ?? '');
    setLines((d.lines ?? []).map((l, idx) => toEditableLine(l, idx)));
    setCharges((d.charges ?? []).map((c) => ({ chargeType: c.chargeType, amount: String(c.amount), taxable: Boolean(c.taxable), gstPercent: String(c.gstPercent ?? 0) })));
    setDirty(false);
  }, [detailQ.data, hydratedId, activeWarehouses, gstTypeOptions]);

  const availabilityQ = useQuery({
    queryKey: ['inventory', 'godowns', 'item-availability', warehouseId],
    enabled: Boolean(warehouseId),
    queryFn: async ({ signal }) =>
      (await apiRequest<Record<string, number>>(`/api/inventory/godowns/item-availability?warehouseId=${encodeURIComponent(warehouseId)}`, { signal })).data ?? {},
  });

  const creditHealthQ = useQuery({
    queryKey: ['c360', selectedCustomerId, 'credit-health'],
    enabled: Boolean(selectedCustomerId),
    queryFn: async ({ signal }) =>
      (await apiRequest<CreditHealthDto>(`/api/customer-360/${selectedCustomerId}/credit-health`, { signal })).data,
  });

  const fallbackCustomer = detailQ.data?.customer ?? initialSale?.customer;
  const selectedParty = useMemo<OpPartyDto | MasterPartyDto | null>(() => {
    const found = customerList.find((c) => String(c.id) === selectedCustomerId);
    if (found) return found;
    if (fallbackCustomer && String(fallbackCustomer.id) === selectedCustomerId) return fallbackCustomer;
    return null;
  }, [customerList, selectedCustomerId, fallbackCustomer]);

  const selectedWarehouse = useMemo(
    () => activeWarehouses.find((w) => String(w.id) === warehouseId) ?? null,
    [activeWarehouses, warehouseId]
  );

  const dueDate = useMemo(() => calculatePaymentDueDate(invoiceDate, paymentTerms), [invoiceDate, paymentTerms]);
  const distinctLineWhCount = new Set(lines.map((l) => l.warehouseId).filter(Boolean)).size;
  const showLineGodown = lineGodownSetting || distinctLineWhCount > 1;
  const isIgst = gstType.trim().toUpperCase() === 'IGST';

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
          taxPercent: c.taxable ? c.gstPercent : '0',
        })),
        gstType || 'GST',
        false
      ),
    [lines, charges, gstType]
  );

  const currentSale = detailQ.data ?? initialSale;
  const prevDocBalance = currentSale ? Math.max(0, Number(currentSale.totalAmount ?? 0) - Number(currentSale.paidAmount ?? 0)) : 0;
  const draftBalance = currentSale ? Math.max(0, calc.grandTotal - Number(currentSale.paidAmount ?? 0)) : calc.grandTotal;
  const projectedExposure = Math.max(0, Number(creditHealthQ.data?.netReceivable ?? 0) - prevDocBalance) + draftBalance;
  const effectiveCreditLimit = Number((selectedParty as MasterPartyDto | null)?.creditLimit ?? creditHealthQ.data?.creditLimit ?? defaultCreditLimit) || defaultCreditLimit;
  const creditUsedPct = effectiveCreditLimit > 0 ? (projectedExposure / effectiveCreditLimit) * 100 : 0;

  const originalPostedQty = (itemCode: string): number => {
    if (!currentSale) return 0;
    const st = (currentSale.documentStatus ?? '').toUpperCase();
    if (st === 'DRAFT' || st === 'CANCELLED' || st === 'REJECTED') return 0;
    return (currentSale.lines ?? [])
      .filter((l) => (l.itemCode ?? '').toUpperCase() === itemCode.toUpperCase())
      .reduce((s, l) => s + Number(l.quantity ?? 0), 0);
  };

  const fetchEntryPricing = async (itemCode: string, qty: number, allowOverwrite = true) => {
    if (!selectedCustomerId || !itemCode) {
      setEntryInsight(null);
      return;
    }
    try {
      const res = await apiRequest<ItemPricingDto>(
        `/api/customer-360/${selectedCustomerId}/item-pricing?itemCode=${encodeURIComponent(itemCode)}&qty=${encodeURIComponent(String(qty))}`
      );
      if (!res.data) return;
      setEntryInsight(res.data);
      if (allowOverwrite && res.data.matchedRule) {
        setEntryLine((prev) => ({
          ...prev,
          rate: res.data?.matchedRule?.specialRate != null && res.data.matchedRule.specialRate > 0 ? String(res.data.matchedRule.specialRate) : prev.rate,
          discountPercent: res.data?.matchedRule?.discountPercent != null ? String(res.data.matchedRule.discountPercent) : prev.discountPercent,
        }));
      }
    } catch {
      // Non-blocking insight lookup
    }
  };

  const handleCustomerPick = (idStr: string) => {
    setDirty(true);
    setSelectedCustomerId(idStr);
    const p = customerList.find((c) => String(c.id) === idStr);
    if (!p) {
      setBillingGstin('');
      setBillingAddress('');
      setDeliveryGstin('');
      if (!initialSale) setDeliveryAddress('');
      return;
    }
    const nextGstin = p.gstin ?? '';
    setBillingGstin(nextGstin);
    setBillingAddress(p.address ?? '');
    if (sameAsBilling) {
      setDeliveryGstin(nextGstin);
      setDeliveryAddress(p.address ?? '');
    }
    if (!contactPerson.trim() && p.contactPerson) setContactPerson(p.contactPerson);
    if (!contactPersonMobile.trim() && p.phone) setContactPersonMobile(p.phone);
    const suggested = suggestGstType(companyGstin, nextGstin, gstTypeOptions);
    if (suggested) setGstType(suggested);
  };

  const handleToolbarItemPick = (code: string) => {
    const it = (itemsQ.data ?? []).find((i) => i.itemCode === code);
    if (!it) {
      setEntryLine((prev) => ({ ...prev, itemCode: code }));
      setEntryInsight(null);
      return;
    }
    setEntryLine((prev) => ({
      ...prev,
      itemCode: it.itemCode,
      itemDescription: it.description ?? it.itemCode,
      itemCategory: it.category ?? '',
      itemHsn: it.hsn ?? '',
      itemUnit: it.unit ?? '',
      itemRemarks: it.remarks ?? '',
      rate: String(it.sellingPrice ?? 0),
      discountPercent: String(it.discountPercent ?? 0),
      gstPercent: String(it.gst ?? 0),
      warehouseId: prev.warehouseId || warehouseId,
      warehouseName: prev.warehouseName || selectedWarehouse?.warehouseName || '',
    }));
    void fetchEntryPricing(it.itemCode, Number(entryLine.quantity) || 1, true);
  };

  const handleAddOrUpdateLine = () => {
    if (!entryLine.itemCode.trim() && !entryLine.itemDescription.trim()) {
      pushToast({ tone: 'warning', title: 'Select Item', body: 'Pick an item from Item Master first.' });
      return;
    }
    const qty = Number(entryLine.quantity);
    const rate = Number(entryLine.rate);
    const disc = Number(entryLine.discountPercent);
    const gst = Number(entryLine.gstPercent);
    if (!Number.isFinite(qty) || qty <= 0) {
      pushToast({ tone: 'warning', title: 'Invalid Qty', body: 'Quantity must be greater than zero.' });
      return;
    }
    if (!Number.isFinite(rate) || rate <= 0) {
      pushToast({ tone: 'warning', title: 'Invalid Rate', body: 'Selling rate must be greater than zero.' });
      return;
    }
    if (!Number.isFinite(disc) || disc < 0 || disc > 100 || !Number.isFinite(gst) || gst < 0 || gst > 100) {
      pushToast({ tone: 'warning', title: 'Invalid %', body: 'Discount % and GST % must be between 0 and 100.' });
      return;
    }
    const commitEntryLine = () => {
      setDirty(true);
      const whId = entryLine.warehouseId || warehouseId;
      const whName = activeWarehouses.find((w) => String(w.id) === whId)?.warehouseName || selectedWarehouse?.warehouseName || '';
      const finalized: EditableLine = { ...entryLine, warehouseId: whId, warehouseName: whName };
      if (selectedLineId) {
        setLines((prev) => prev.map((l) => (l.id === selectedLineId ? { ...finalized, id: selectedLineId } : l)));
      } else {
        setLines((prev) => [...prev, { ...finalized, id: `ln-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` }]);
      }
      setSelectedLineId(null);
      setEntryInsight(null);
      setEntryLine(makeEmptyLine(warehouseId, selectedWarehouse?.warehouseName ?? ''));
    };
    const matchedItem = (itemsQ.data ?? []).find((i) => i.itemCode === entryLine.itemCode);
    const costPrice = Number(matchedItem?.purchasePrice ?? 0);
    const effectiveUnitRate = rate * (1 - disc / 100);
    if (costPrice > 0 && effectiveUnitRate < costPrice - 0.01) {
      void appDialog.confirm({
        title: 'Selling Below Purchase Cost',
        kicker: 'NEGATIVE MARGIN ALERT',
        message: `Item: ${entryLine.itemCode || entryLine.itemDescription}\nNet Rate: ₹${effectiveUnitRate.toFixed(2)}\nPurchase Cost: ₹${costPrice.toFixed(2)}\n\nAdd this line anyway?`,
        tone: 'warning',
        confirmLabel: 'Add Line Anyway',
        confirmRole: 'warning',
      }).then((ok) => {
        if (ok) commitEntryLine();
      });
      return;
    }
    commitEntryLine();
  };

  const handleRemoveSelectedLine = () => {
    if (!selectedLineId) return;
    setDirty(true);
    setLines((prev) => prev.filter((l) => l.id !== selectedLineId));
    setSelectedLineId(null);
    setEntryInsight(null);
    setEntryLine(makeEmptyLine(warehouseId, selectedWarehouse?.warehouseName ?? ''));
  };

  const validateBeforeSave = () => {
    if (!canSavePerm) throw new Error('You do not have permission to save sales invoices.');
    if (!selectedParty) throw new Error('Please select a customer.');
    if (!invoiceDate.trim()) throw new Error('Invoice date is required.');
    const effDeliveryAddr = (sameAsBilling ? billingAddress : deliveryAddress).trim();
    const effDeliveryGstin = (sameAsBilling ? billingGstin : deliveryGstin).trim();
    if (!effDeliveryAddr) throw new Error('Delivery address is required.');
    if (!sameAsBilling) {
      const sameAddr = effDeliveryAddr.toLowerCase() === billingAddress.trim().toLowerCase();
      const sameGst = effDeliveryGstin.toUpperCase() === billingGstin.trim().toUpperCase();
      if (sameAddr && sameGst) {
        throw new Error('Separate delivery address/GSTIN must differ from billing details.');
      }
    }
    const validLines = lines.filter((l) => l.itemCode.trim() || l.itemDescription.trim());
    if (validLines.length === 0) throw new Error('Add at least one line item.');
    for (const l of validLines) {
      const qty = Number(l.quantity);
      const rate = Number(l.rate);
      const disc = Number(l.discountPercent);
      const gst = Number(l.gstPercent);
      if (!Number.isFinite(qty) || qty <= 0) throw new Error(`Quantity must be > 0 for ${l.itemCode || l.itemDescription}.`);
      if (!Number.isFinite(rate) || rate <= 0) throw new Error(`Selling rate must be greater than zero for ${l.itemCode || l.itemDescription}.`);
      if (!Number.isFinite(disc) || disc < 0 || disc > 100) throw new Error(`Discount % must be 0–100 for ${l.itemCode || l.itemDescription}.`);
      if (!Number.isFinite(gst) || gst < 0 || gst > 100) throw new Error(`GST % must be 0–100 for ${l.itemCode || l.itemDescription}.`);
      if (l.itemCode && availabilityQ.data && l.itemCode in availabilityQ.data) {
        const draftOther = validLines.filter((o) => o !== l && o.itemCode === l.itemCode).reduce((s, o) => s + (Number(o.quantity) || 0), 0);
        const avail = Number(availabilityQ.data[l.itemCode] ?? 0) + originalPostedQty(l.itemCode) - draftOther;
        if (qty > avail + 0.0001) {
          throw new Error(`Insufficient stock in godown for ${l.itemCode}. Available: ${avail}, Requested: ${qty}.`);
        }
      }
    }
    const seenCharges = new Set<string>();
    for (const c of charges) {
      const t = c.chargeType.trim();
      const amt = Number(c.amount);
      if (!t) throw new Error('Select a charge type for every additional charge row.');
      if (!Number.isFinite(amt) || amt <= 0) throw new Error(`Charge amount must be > 0 for ${t}.`);
      const norm = t.toLowerCase();
      if (seenCharges.has(norm)) throw new Error(`Duplicate charge type: ${t}.`);
      seenCharges.add(norm);
    }
    return { validLines, effDeliveryAddr, effDeliveryGstin };
  };

  const saveMut = useMutation({
    mutationFn: async () => {
      const { validLines, effDeliveryAddr, effDeliveryGstin } = validateBeforeSave();
      const finalInvNo = (invoiceNo || resolvedNextNo).trim();
      if (!initialSale && finalInvNo) {
        const existsRes = await apiRequest<{ exists?: boolean }>(`/api/operations/sales/exists?invoiceNo=${encodeURIComponent(finalInvNo)}`);
        if (existsRes.data?.exists === true) {
          throw new Error(`Invoice # ${finalInvNo} already exists. Refresh to get the next number.`);
        }
      }
      const partyPayload: OpPartyDto = {
        id: selectedParty?.id ?? null,
        partyCode: selectedParty?.partyCode,
        name: selectedParty?.name,
        email: selectedParty?.email,
        phone: selectedParty?.phone,
        gstin: billingGstin || selectedParty?.gstin,
        address: billingAddress || selectedParty?.address,
      };
      const chargeDtos: SaleChargeDto[] = charges.map((c) => ({
        chargeType: c.chargeType.trim(),
        amount: Number(c.amount) || 0,
        taxable: c.taxable,
        gstPercent: c.taxable ? Number(c.gstPercent) || 0 : 0,
      }));
      const lineDtos: SaleLineDto[] = validLines.map((l) => {
        const lr = calculateLine({ quantity: l.quantity, rate: l.rate, discountPercent: l.discountPercent, taxPercent: l.gstPercent });
        const lineWhId = l.warehouseId ? Number(l.warehouseId) : selectedWarehouse?.id ?? currentSale?.warehouseId ?? null;
        const lineWhName = l.warehouseName || selectedWarehouse?.warehouseName || currentSale?.warehouseName || null;
        return {
          itemCode: l.itemCode.trim(),
          itemDescription: l.itemDescription.trim(),
          itemCategory: l.itemCategory.trim(),
          itemHsn: l.itemHsn.trim(),
          itemUnit: l.itemUnit.trim(),
          itemRemarks: l.itemRemarks.trim(),
          quantity: Number(l.quantity) || 0,
          rate: Number(l.rate) || 0,
          discountPercent: Number(l.discountPercent) || 0,
          discountAmount: lr.discountAmount,
          gstPercent: Number(l.gstPercent) || 0,
          totalAmount: lr.totalAmount,
          unitCostSnapshot: Number(l.unitCostSnapshot ?? 0),
          warehouseId: lineWhId,
          warehouseName: lineWhName,
        };
      });
      const totalQuantity = validLines.reduce((s, l) => s + (Number(l.quantity) || 0), 0);

      const res = await apiRequest<SaleDto>('/api/operations/sales', {
        method: initialSale ? 'PUT' : 'POST',
        body: {
          ...currentSale,
          id: currentSale?.id ?? null,
          invoiceNo: finalInvNo,
          invoiceDate,
          dueDate: dueDate || null,
          customer: partyPayload,
          subtotal: calc.itemTaxable,
          discountAmount: calc.discountAmount,
          gstAmount: calc.totalTax,
          totalAmount: calc.grandTotal,
          paidAmount: Number(currentSale?.paidAmount ?? 0),
          pendingApprovalPaymentAmount: Number(currentSale?.pendingApprovalPaymentAmount ?? 0),
          quantity: totalQuantity,
          emailSent: Boolean(currentSale?.emailSent),
          whatsappSent: Boolean(currentSale?.whatsappSent),
          invoiceType: currentSale?.invoiceType || 'TAX INVOICE',
          source: currentSale?.source ?? '',
          gstType: gstType || 'GST',
          paymentTerms: paymentTerms.trim(),
          salesperson: salesperson.trim() || 'Admin',
          notes: notes.trim(),
          remarks: currentSale?.remarks ?? '',
          referenceNo: currentSale?.referenceNo ?? '',
          doorDelivery: currentSale?.doorDelivery ?? '',
          orderNo: orderNo.trim(),
          poDate: poDate || null,
          gstin: billingGstin.trim(),
          billingGstin: billingGstin.trim(),
          billingAddress: billingAddress.trim(),
          sameAsBilling,
          deliveryGstin: effDeliveryGstin,
          deliveryAddress: effDeliveryAddr,
          contactPerson: contactPerson.trim(),
          contactPersonMobile: contactPersonMobile.trim(),
          transporter: transporter.trim(),
          transporterGstin: transporterGstin.trim(),
          vehicleNumber: vehicleNumber.trim(),
          transportNote: currentSale?.transportNote ?? '',
          warehouseId: selectedWarehouse?.id ?? currentSale?.warehouseId ?? null,
          warehouseName: selectedWarehouse?.warehouseName ?? currentSale?.warehouseName ?? null,
          chargeType: chargeDtos[0]?.chargeType ?? '',
          chargeAmount: chargeDtos.reduce((s, c) => s + c.amount, 0),
          charges: chargeDtos,
          lines: lineDtos,
          rowVersion: Number(currentSale?.rowVersion ?? 0),
        },
      });

      const savedId = res.data?.id ?? currentSale?.id;
      const savedRv = res.data?.rowVersion ?? currentSale?.rowVersion ?? 0;
      let attachmentWarning: string | undefined;
      if (savedId && !res.staged) {
        try {
          if (removeAttachmentFlag && !pendingAttachment) {
            await apiRequest(`/api/support/documents/SALE/${savedId}/attachment-file?rowVersion=${savedRv}`, { method: 'DELETE' });
          } else if (pendingAttachment) {
            await uploadBinary(`/api/support/documents/SALE/${savedId}/attachment-file?rowVersion=${savedRv}`, pendingAttachment, pendingAttachment.name);
          }
        } catch (attErr) {
          attachmentWarning = `Invoice saved, but attachment sync failed: ${attErr instanceof Error ? attErr.message : 'Error'}`;
        }
      }
      return { res, attachmentWarning };
    },
    onSuccess: ({ res, attachmentWarning }) => {
      pushToast({
        tone: res.staged || attachmentWarning ? 'warning' : 'success',
        title: res.staged ? 'Invoice Staged (HTTP 202)' : attachmentWarning ? 'Invoice Saved (Attachment Warning)' : `Invoice Saved: ${res.data?.invoiceNo ?? ''}`,
        body: attachmentWarning ?? res.staged?.userMessage,
      });
      setDirty(false);
      void qc.invalidateQueries({ queryKey: ['operations', 'sales'] });
      void qc.invalidateQueries({ queryKey: ['master', 'items'] });
      void qc.invalidateQueries({ queryKey: ['inventory'] });
      void qc.invalidateQueries({ queryKey: ['c360'] });
      void qc.invalidateQueries({ queryKey: ['insights', 'shell-counts'] });
      onDone();
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Error';
      if (msg.toLowerCase().includes('insufficient stock in godown')) {
        setGodownSwitchMsg(msg);
      } else {
        pushToast({ tone: 'danger', title: 'Save Failed', body: msg });
      }
    },
  });

  const triggerSave = () => {
    if (saveMut.isPending || (Boolean(initialSale) && detailQ.isLoading)) return;
    const overdueCount = Number(creditHealthQ.data?.overdueCount ?? 0);
    if (creditHardStop && selectedCustomerId && (projectedExposure > effectiveCreditLimit || overdueCount > 0)) {
      setCreditConfirmOpen(true);
      return;
    }
    saveMut.mutate();
  };

  const quickCreateCustomerMut = useMutation({
    mutationFn: async () => {
      if (!newCustForm.name.trim()) throw new Error('Customer name is required.');
      return apiRequest<MasterPartyDto>('/api/master/parties', {
        method: 'POST',
        body: { partyType: 'CUSTOMER', partyCode: '', name: newCustForm.name.trim(), contactPerson: '', phone: newCustForm.phone.trim(), email: newCustForm.email.trim(), gstin: newCustForm.gstin.trim().toUpperCase(), address: newCustForm.address.trim(), openingBalance: 0, active: true, rowVersion: 0, enquiryOnly: false },
      });
    },
    onSuccess: async (res) => {
      await qc.invalidateQueries({ queryKey: ['master', 'sales-entry-bootstrap'] });
      if (res.data?.id) {
        setSelectedCustomerId(String(res.data.id));
        setBillingGstin(res.data.gstin ?? '');
        setBillingAddress(res.data.address ?? '');
      }
      setNewCustomerOpen(false);
      setNewCustForm({ name: '', phone: '', email: '', gstin: '', address: '' });
      pushToast({ tone: 'success', title: 'Customer Created' });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Customer Create Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 's' || e.key === 'Enter')) {
      e.preventDefault();
      triggerSave();
      return;
    }
    if (e.key === 'F10' || (e.altKey && e.key.toLowerCase() === 's')) {
      e.preventDefault();
      triggerSave();
      return;
    }
    if (e.key === 'F2') {
      e.preventDefault();
      document.getElementById('se-item-pick')?.focus();
      return;
    }
    handleWorkflowEnterKey(e);
  };

  const handleBack = () => {
    if (dirty) {
      setConfirmBackOpen(true);
      return;
    }
    onDone();
  };

  // Telemetry for active toolbar item (1:1 Sale.fxml Stock + Pricing bars)
  const entryItemMeta = (itemsQ.data ?? []).find((x) => x.itemCode === entryLine.itemCode);
  const entryAvailRaw = entryLine.itemCode && availabilityQ.data ? availabilityQ.data[entryLine.itemCode] : undefined;
  const otherDraftQty = lines.filter((l) => l.id !== selectedLineId && l.itemCode === entryLine.itemCode).reduce((s, l) => s + (Number(l.quantity) || 0), 0);
  const entryNetAvail = entryAvailRaw != null ? Number(entryAvailRaw) + originalPostedQty(entryLine.itemCode) - otherDraftQty : undefined;
  const entryAfterSale = entryNetAvail != null ? entryNetAvail - (Number(entryLine.quantity) || 0) : undefined;
  const entryPurchaseCost = entryInsight?.purchaseCost ?? entryItemMeta?.purchasePrice ?? 0;
  const entryNetUnitRate = (Number(entryLine.rate) || 0) * (1 - (Number(entryLine.discountPercent) || 0) / 100);
  const entryMarginPct = entryNetUnitRate > 0 && entryPurchaseCost > 0 ? ((entryNetUnitRate - entryPurchaseCost) / entryNetUnitRate) * 100 : 0;

  const busy = saveMut.isPending || (Boolean(initialSale) && detailQ.isLoading);
  const chargeTotal = charges.reduce((s, c) => s + (Number(c.amount) || 0), 0);
  const chargeSummaryText = charges.length === 0 ? 'No additional charges' : `${charges.length} charge${charges.length === 1 ? '' : 's'} · ${formatInr(chargeTotal)}`;
  const taxHeader = isIgst ? 'IGST %' : 'GST %';

  // 14-Column 1:1 Sale.fxml TableView
  const lineCols = useMemo<ColumnDef<EditableLine>[]>(() => {
    const base: ColumnDef<EditableLine>[] = [
      { accessorKey: 'itemCode', header: 'Item Code', cell: ({ row }) => <span className="erp-mono font-bold erp-fg-primary">{row.original.itemCode}</span> },
      { accessorKey: 'itemDescription', header: 'Description' },
      { accessorKey: 'itemCategory', header: 'Category', cell: ({ row }) => row.original.itemCategory || '—' },
      { accessorKey: 'itemHsn', header: 'HSN/SAC', cell: ({ row }) => <span className="erp-mono">{row.original.itemHsn || '—'}</span> },
      { accessorKey: 'itemUnit', header: 'Unit', cell: ({ row }) => row.original.itemUnit || '—' },
    ];
    if (showLineGodown) {
      base.push({ accessorKey: 'warehouseName', header: 'Godown', cell: ({ row }) => row.original.warehouseName || '—' });
    }
    base.push(
      { accessorKey: 'quantity', header: 'Qty', meta: { align: 'right' } },
      { accessorKey: 'rate', header: 'Rate (₹)', cell: ({ row }) => formatInr(Number(row.original.rate) || 0), meta: { align: 'right' } },
      { accessorKey: 'discountPercent', header: 'Discount %', cell: ({ row }) => `${Number(row.original.discountPercent) || 0}%`, meta: { align: 'right' } },
      {
        id: 'discAmt',
        header: 'Discount (₹)',
        cell: ({ row }) => formatInr(calculateLine({ quantity: row.original.quantity, rate: row.original.rate, discountPercent: row.original.discountPercent, taxPercent: row.original.gstPercent }).discountAmount),
        meta: { align: 'right' },
      },
      { accessorKey: 'gstPercent', header: taxHeader, cell: ({ row }) => `${Number(row.original.gstPercent) || 0}%`, meta: { align: 'right' } },
      {
        id: 'taxable',
        header: 'Taxable (₹)',
        cell: ({ row }) => formatInr(calculateLine({ quantity: row.original.quantity, rate: row.original.rate, discountPercent: row.original.discountPercent, taxPercent: row.original.gstPercent }).taxableAmount),
        meta: { align: 'right' },
      },
      {
        id: 'gstAmt',
        header: 'GST Amount (₹)',
        cell: ({ row }) => <span className="erp-mono erp-fg-warning">{formatInr(calculateLine({ quantity: row.original.quantity, rate: row.original.rate, discountPercent: row.original.discountPercent, taxPercent: row.original.gstPercent }).taxAmount)}</span>,
        meta: { align: 'right' },
      },
      {
        id: 'amt',
        header: 'Amount (₹)',
        cell: ({ row }) => <span className="erp-mono font-bold erp-fg-success">{formatInr(calculateLine({ quantity: row.original.quantity, rate: row.original.rate, discountPercent: row.original.discountPercent, taxPercent: row.original.gstPercent }).totalAmount)}</span>,
        meta: { align: 'right' },
      },
    );
    return base;
  }, [showLineGodown, taxHeader]);

  const openManageCharges = () => {
    setChargesDraft(charges.length > 0 ? charges.map((c) => ({ ...c })) : []);
    setChargesModalOpen(true);
  };

  const applyChargesDraft = () => {
    const seen = new Set<string>();
    for (const c of chargesDraft) {
      const t = c.chargeType.trim();
      const amt = Number(c.amount);
      if (!t || !Number.isFinite(amt) || amt <= 0) {
        pushToast({ tone: 'warning', title: 'Invalid Charge', body: 'Every charge requires a type and amount > 0.' });
        return;
      }
      if (seen.has(t.toLowerCase())) {
        pushToast({ tone: 'warning', title: 'Duplicate Charge', body: `Duplicate charge type: ${t}` });
        return;
      }
      seen.add(t.toLowerCase());
    }
    setDirty(true);
    setCharges(chargesDraft);
    setChargesModalOpen(false);
  };

  const attachmentLabel = pendingAttachment
    ? `${pendingAttachment.name} (pending upload)`
    : currentSale?.attachmentPath && !removeAttachmentFlag
      ? currentSale.attachmentPath
      : 'No attachment selected';

  return (
    <div className="erp-page-fullwidth" data-workflow-form onKeyDown={handleKeyDown}>
      {/* 1:1 Sale.fxml Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <ErpIcon name="sales" size={22} tone="primary" />
          <div>
            <h1 className="m-0 text-lg font-extrabold">{initialSale ? `Edit Sale Invoice — ${initialSale.invoiceNo}` : 'Create Sale Invoice'}</h1>
            <div className="text-xs erp-fg-neutral">{initialSale ? 'Edit existing sale invoice' : 'Create a new sale invoice for your customer'}</div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <ErpButton roleVariant="secondary" size="sm" icon="cancel" disabled={saveMut.isPending} onClick={handleBack}>Cancel</ErpButton>
          <ErpButton roleVariant="secondary" size="sm" icon="barcode" disabled={busy} onClick={() => setBarcodeOpen(true)}>Dispatch Barcode</ErpButton>
          <ErpButton roleVariant="save" size="sm" icon="save" disabled={busy || !canSavePerm} onClick={triggerSave}>{saveMut.isPending ? 'Saving...' : 'Save'}</ErpButton>
        </div>
      </div>

      {initialSale && detailQ.isLoading ? (
        <div className="erp-card p-3 text-xs erp-fg-info">Loading invoice details before enabling edit...</div>
      ) : null}

      {/* 1:1 Sale.fxml Two-Column Layout: Left 2 Cards + Right 3 Cards (350px) */}
      <div className="flex flex-col xl:flex-row gap-3 items-start">
        <div className="flex-1 min-w-0 w-full space-y-3">
          {/* LEFT CARD 1: Customer & Invoice Details (5-Column Grid) */}
          <section className="erp-card p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-sm">Customer &amp; Invoice Details</strong>
              {selectedParty ? (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <StatusBadge status={`Due: ${formatInr(projectedExposure)}`} tone="primary" />
                  <StatusBadge status={`Overdue: ${creditHealthQ.data?.overdueCount ?? 0}`} tone={Number(creditHealthQ.data?.overdueCount ?? 0) > 0 ? 'danger' : 'success'} />
                  <StatusBadge status={`Credit: ${creditUsedPct.toFixed(0)}%`} tone={creditUsedPct > 90 ? 'danger' : 'teal'} />
                  <StatusBadge
                    status={`Last Pay: ${Number(creditHealthQ.data?.lastPaymentAmount ?? 0) > 0.01 ? formatInr(creditHealthQ.data?.lastPaymentAmount ?? 0) : '—'}`}
                    tone="neutral"
                  />
                </div>
              ) : null}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-end">
              {/* Row 0 */}
              <div className="sm:col-span-2 lg:col-span-2 flex items-end gap-1.5 min-w-0">
                <div className="flex-1 min-w-0">
                  <FormField label="Customer" icon="customer" required htmlFor="se-cust">
                    <ErpSelect id="se-cust" value={selectedCustomerId} disabled={busy} onChange={(e) => handleCustomerPick(e.target.value)}>
                      <option value="">Select customer...</option>
                      {customerList.map((c) => (
                        <option key={c.id} value={String(c.id)}>{c.partyCode} - {c.name}</option>
                      ))}
                      {fallbackCustomer?.id && !customerList.some((c) => c.id === fallbackCustomer.id) ? (
                        <option value={String(fallbackCustomer.id)}>{fallbackCustomer.partyCode ?? ''} - {fallbackCustomer.name ?? ''}</option>
                      ) : null}
                    </ErpSelect>
                  </FormField>
                </div>
                <ErpButton size="sm" roleVariant="secondary" icon="create" className="shrink-0" disabled={busy} onClick={() => setNewCustomerOpen(true)}>+ New Customer</ErpButton>
              </div>
              <FormField label="Invoice No." icon="sales" required htmlFor="se-no">
                <ErpInput id="se-no" value={invoiceNo} readOnly placeholder={nextNoQ.isLoading ? 'Loading...' : ''} />
              </FormField>
              <FormField label="Invoice Date" icon="calendar" required htmlFor="se-dt">
                <ErpDatePicker id="se-dt" value={invoiceDate} disabled={busy} onChange={(v) => { setDirty(true); setInvoiceDate(v); }} />
              </FormField>
              <FormField label="Delivery Address" icon="company" htmlFor="se-same">
                <ErpToggleSwitch
                  id="se-same"
                  checked={sameAsBilling}
                  disabled={busy}
                  onChange={(next) => {
                    setDirty(true);
                    setSameAsBilling(next);
                    if (next) {
                      setDeliveryAddress(billingAddress);
                      setDeliveryGstin(billingGstin);
                    }
                  }}
                  label="Same as Billing Address"
                />
              </FormField>

              {/* Row 1 */}
              <div className="sm:col-span-2 lg:col-span-3">
                <FormField label="Billing Address" icon="company" required htmlFor="se-ba">
                  <ErpTextarea
                    id="se-ba"
                    rows={1}
                    value={billingAddress}
                    disabled={busy}
                    placeholder="Billing address..."
                    onChange={(e) => {
                      const v = e.target.value;
                      setDirty(true);
                      setBillingAddress(v);
                      if (sameAsBilling) setDeliveryAddress(v);
                    }}
                  />
                </FormField>
              </div>
              <div className="sm:col-span-2 lg:col-span-2">
                <FormField label="Billing GSTIN" icon="tax" htmlFor="se-bg">
                  <ErpInput
                    id="se-bg"
                    value={billingGstin}
                    disabled={busy}
                    placeholder="Billing GSTIN..."
                    onChange={(e) => {
                      const v = e.target.value.toUpperCase();
                      setDirty(true);
                      setBillingGstin(v);
                      if (sameAsBilling) setDeliveryGstin(v);
                      if (!initialSale) {
                        const suggested = suggestGstType(companyGstin, v, gstTypeOptions);
                        if (suggested) setGstType(suggested);
                      }
                    }}
                  />
                </FormField>
              </div>

              {/* Row 2 (conditional separate delivery) */}
              {!sameAsBilling ? (
                <>
                  <div className="sm:col-span-2 lg:col-span-3">
                    <FormField label="Delivery Address" icon="company" required htmlFor="se-da">
                      <ErpTextarea id="se-da" rows={1} value={deliveryAddress} disabled={busy} placeholder="Enter delivery address..." onChange={(e) => { setDirty(true); setDeliveryAddress(e.target.value); }} />
                    </FormField>
                  </div>
                  <div className="sm:col-span-2 lg:col-span-2">
                    <FormField label="Delivery GSTIN" icon="tax" htmlFor="se-dg">
                      <ErpInput id="se-dg" value={deliveryGstin} disabled={busy} placeholder="Delivery GSTIN..." onChange={(e) => { setDirty(true); setDeliveryGstin(e.target.value.toUpperCase()); }} />
                    </FormField>
                  </div>
                </>
              ) : null}

              {/* Row 3 */}
              <FormField label="Payment Terms" icon="wallet" htmlFor="se-pt">
                <ErpSelect id="se-pt" value={paymentTerms} disabled={busy} onChange={(e) => { setDirty(true); setPaymentTerms(e.target.value); }}>
                  <option value="">Select payment terms...</option>
                  {Array.from(new Set([...paymentTermsOptions, paymentTerms].filter(Boolean))).map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </ErpSelect>
              </FormField>
              <FormField label="Additional Charges" icon="payment" htmlFor="se-chg-btn">
                <div className="flex items-center justify-between gap-2 erp-card px-2 py-1 text-xs">
                  <span className="truncate erp-fg-neutral">{chargeSummaryText}</span>
                  <ErpButton id="se-chg-btn" size="sm" roleVariant="secondary" icon="payment" disabled={busy} onClick={openManageCharges}>Manage</ErpButton>
                </div>
              </FormField>
              <FormField label="Godown / Warehouse" icon="warehouse" required htmlFor="se-wh">
                <ErpSelect id="se-wh" value={warehouseId} disabled={busy} onChange={(e) => { setDirty(true); setWarehouseId(e.target.value); }}>
                  <option value="">Select godown...</option>
                  {activeWarehouses.map((w) => (
                    <option key={w.id} value={String(w.id)}>{w.warehouseName}{w.isDefault ? ' (Default)' : ''}</option>
                  ))}
                </ErpSelect>
              </FormField>
              <FormField label="PO Date" icon="calendar" htmlFor="se-podt">
                <ErpDatePicker id="se-podt" value={poDate} disabled={busy} onChange={(v) => { setDirty(true); setPoDate(v); }} />
              </FormField>
              <FormField label="PO No." icon="tag" htmlFor="se-po">
                <ErpInput id="se-po" value={orderNo} disabled={busy} placeholder="Enter PO order no. (optional)" onChange={(e) => { setDirty(true); setOrderNo(e.target.value); }} />
              </FormField>
            </div>
          </section>

          {/* LEFT CARD 2: Invoice Items (Single-Row Toolbar + Telemetry + 14-Col Table + Bottom Strip) */}
          <section className="erp-card p-4 space-y-2.5">
            <strong className="text-sm">Invoice Items</strong>

            <div className="flex flex-wrap items-end gap-2">
              <div className="flex-1 min-w-56">
                <FormField label="Item Master [F2]" icon="item" htmlFor="se-item-pick">
                  <ErpSelect id="se-item-pick" value={entryLine.itemCode} disabled={busy} onChange={(e) => handleToolbarItemPick(e.target.value)}>
                    <option value="">Search Item Master... [F2 / Enter]</option>
                    {(itemsQ.data ?? []).map((it) => (
                      <option key={it.id} value={it.itemCode}>{it.itemCode} — {it.description}{it.hsn ? ` | HSN ${it.hsn}` : ''}</option>
                    ))}
                  </ErpSelect>
                </FormField>
              </div>
              {showLineGodown ? (
                <div className="w-36">
                  <FormField label="Godown" htmlFor="se-lwh">
                    <ErpSelect id="se-lwh" value={entryLine.warehouseId} disabled={busy} onChange={(e) => { const found = activeWarehouses.find((w) => String(w.id) === e.target.value); setEntryLine((p) => ({ ...p, warehouseId: e.target.value, warehouseName: found?.warehouseName ?? '' })); }}>
                      <option value="">Header</option>
                      {activeWarehouses.map((w) => <option key={w.id} value={String(w.id)}>{w.warehouseName}</option>)}
                    </ErpSelect>
                  </FormField>
                </div>
              ) : null}
              <div className="w-24">
                <FormField label="Qty" htmlFor="se-qty">
                  <ErpInput id="se-qty" type="number" step="0.01" min="0.01" value={entryLine.quantity} disabled={busy} onChange={(e) => { const v = e.target.value; setEntryLine((p) => ({ ...p, quantity: v })); if (entryLine.itemCode && !entryLine.isHydrated) void fetchEntryPricing(entryLine.itemCode, Number(v) || 1, true); }} />
                </FormField>
              </div>
              <div className="w-28">
                <FormField label="Rate (₹)" htmlFor="se-rate">
                  <ErpInput id="se-rate" type="number" step="0.01" min="0.01" value={entryLine.rate} disabled={busy} onChange={(e) => setEntryLine((p) => ({ ...p, rate: e.target.value }))} />
                </FormField>
              </div>
              <div className="w-24">
                <FormField label="Disc %" htmlFor="se-disc">
                  <ErpInput id="se-disc" type="number" step="0.01" min="0" max="100" value={entryLine.discountPercent} disabled={busy} onChange={(e) => setEntryLine((p) => ({ ...p, discountPercent: e.target.value }))} />
                </FormField>
              </div>
              <div className="w-24">
                <FormField label={taxHeader} htmlFor="se-gst">
                  <ErpInput id="se-gst" type="number" step="0.01" min="0" max="100" value={entryLine.gstPercent} disabled={busy} onChange={(e) => setEntryLine((p) => ({ ...p, gstPercent: e.target.value }))} />
                </FormField>
              </div>
              <ErpButton size="sm" roleVariant="create" icon="create" disabled={busy} onClick={handleAddOrUpdateLine}>
                {selectedLineId ? 'Update Item' : '+ Add Item'}
              </ErpButton>
              <ErpButton size="sm" roleVariant="delete" icon="delete" disabled={busy || !selectedLineId} onClick={handleRemoveSelectedLine}>
                Remove
              </ErpButton>
            </div>

            {entryLine.itemCode ? (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {entryNetAvail != null ? (
                  <div className="erp-card px-2.5 py-1 flex flex-wrap items-center gap-2">
                    <span className="font-bold erp-fg-primary">Stock</span>
                    <span>Avail: <strong>{entryNetAvail}</strong></span>
                    <span>After: <strong className={(entryAfterSale ?? 0) < 0 ? 'erp-fg-danger' : 'erp-fg-success'}>{entryAfterSale}</strong></span>
                    <StatusBadge status={(entryAfterSale ?? 0) < 0 ? 'LOW / SHORT' : 'OK'} tone={(entryAfterSale ?? 0) < 0 ? 'danger' : 'success'} />
                  </div>
                ) : null}
                <div className="erp-card px-2.5 py-1 flex flex-wrap items-center gap-2">
                  <span className="font-bold erp-fg-purple">Pricing</span>
                  <span>Last: <strong>{entryInsight?.lastSoldRate ? formatInr(entryInsight.lastSoldRate) : 'Never sold'}</strong></span>
                  {entryInsight?.lastSoldRate ? (
                    <ErpButton size="sm" roleVariant="secondary" onClick={() => setEntryLine((p) => ({ ...p, rate: String(entryInsight.lastSoldRate) }))}>Use Last Rate</ErpButton>
                  ) : null}
                  <span>Cost: <strong>{formatInr(entryPurchaseCost)}</strong></span>
                  <span>Margin: <strong className={entryMarginPct < 0 ? 'erp-fg-danger' : 'erp-fg-success'}>{entryMarginPct.toFixed(1)}%</strong></span>
                  {entryInsight?.matchedRule ? <StatusBadge status={`Slab Qty >= ${entryInsight.matchedRule.minQty ?? 1}`} tone="indigo" /> : null}
                </div>
              </div>
            ) : null}

            <ErpDataTable
              data={lines}
              columns={lineCols}
              emptyMessage="No items added yet. Search and add items above to build your invoice."
              onRowClick={(row) => {
                setSelectedLineId(row.id);
                setEntryLine({ ...row });
                if (row.itemCode) void fetchEntryPricing(row.itemCode, Number(row.quantity) || 1, false);
              }}
            />

            {/* 1:1 Sale.fxml Bottom Summary Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs border-t">
              <div><span className="erp-fg-neutral">Total Items: </span><strong className="erp-mono">{lines.length}</strong></div>
              <div className="flex flex-wrap items-center gap-4">
                <span><span className="erp-fg-neutral">Discount </span><strong className="erp-mono erp-fg-danger">{formatInr(calc.discountAmount)}</strong></span>
                <span><span className="erp-fg-neutral">GST </span><strong className="erp-mono erp-fg-warning">{formatInr(calc.totalTax)}</strong></span>
                <span><span className="erp-fg-neutral">Charges </span><strong className="erp-mono erp-fg-purple">{formatInr(calc.chargeAmount)}</strong></span>
                <span><span className="erp-fg-neutral">Net </span><strong className="erp-mono erp-fg-success">{formatInr(calc.grandTotal)}</strong></span>
              </div>
            </div>
          </section>
        </div>

        {/* RIGHT RAIL (350px): 3 Distinct Cards matching Sale.fxml */}
        <aside className="w-full xl:w-88 shrink-0 space-y-3">
          {/* RIGHT CARD 1: Invoice Summary */}
          <section className="erp-card p-4 space-y-2 text-sm">
            <div className="font-extrabold">Invoice Summary</div>
            <div className="flex justify-between"><span>Sub Total</span><strong className="erp-mono">{formatInr(calc.grossItems)}</strong></div>
            <div className="flex justify-between"><span>Total Discount</span><strong className="erp-mono erp-fg-danger">{formatInr(calc.discountAmount)}</strong></div>
            <div className="flex justify-between"><span>Taxable Amount</span><strong className="erp-mono">{formatInr(calc.taxableAmount)}</strong></div>
            <div className="flex justify-between"><span>{charges.length === 0 ? 'Additional Charges' : `Additional Charges • ${charges.length}`}</span><strong className="erp-mono">{formatInr(calc.chargeAmount)}</strong></div>
            <div className="flex justify-between"><span>Total GST</span><strong className="erp-mono erp-fg-warning">{formatInr(calc.totalTax)}</strong></div>
            <div className="flex justify-between pt-2 border-t text-base">
              <strong>Total Amount</strong>
              <strong className="erp-mono erp-fg-success">{formatInr(calc.grandTotal)}</strong>
            </div>
            {dueDate ? <div className="text-xs erp-fg-neutral">Payment Due: <strong>{formatBusinessDate(dueDate)}</strong></div> : null}
          </section>

          {/* RIGHT CARD 2: Tax & Transport Details */}
          <section className="erp-card p-4 space-y-2.5">
            <strong className="text-sm">Tax &amp; Transport Details</strong>
            <div className="grid grid-cols-2 gap-2.5">
              <FormField label="GST Type" icon="tax" required htmlFor="se-tax">
                <ErpSelect id="se-tax" value={gstType} disabled={busy} onChange={(e) => { setDirty(true); setGstType(e.target.value); }}>
                  {Array.from(new Set([...(gstTypeOptions.length ? gstTypeOptions : ['GST', 'IGST']), gstType].filter(Boolean))).map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </ErpSelect>
              </FormField>
              <FormField label="Transporter GSTIN" icon="tax" htmlFor="se-trg">
                <ErpInput id="se-trg" value={transporterGstin} disabled={busy} placeholder="From master..." onChange={(e) => { setDirty(true); setTransporterGstin(e.target.value.toUpperCase()); }} />
              </FormField>
              <div className="col-span-2">
                <FormField label="Transporter" icon="challan" htmlFor="se-tr">
                  <ErpSelect
                    id="se-tr"
                    value={transporter}
                    disabled={busy}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDirty(true);
                      setTransporter(val);
                      if (!val) setTransporterGstin('');
                      else {
                        const found = transporterOptions.find((t) => t.lookupValue === val);
                        if (found?.description) setTransporterGstin(found.description.trim().toUpperCase());
                      }
                    }}
                  >
                    <option value="">Select transporter...</option>
                    {Array.from(new Set([...transporterOptions.map((t) => t.lookupValue), transporter].filter(Boolean))).map((val) => (
                      <option key={val} value={val}>{val}</option>
                    ))}
                  </ErpSelect>
                </FormField>
              </div>
              <div className="col-span-2">
                <FormField label="Vehicle Number" icon="tag" htmlFor="se-vh">
                  <ErpInput id="se-vh" value={vehicleNumber} disabled={busy} placeholder="Vehicle number..." onChange={(e) => { setDirty(true); setVehicleNumber(e.target.value.toUpperCase()); }} />
                </FormField>
              </div>
              <FormField label="Contact Person" icon="customer" htmlFor="se-cp">
                <ErpInput id="se-cp" value={contactPerson} disabled={busy} placeholder="Contact person..." onChange={(e) => { setDirty(true); setContactPerson(e.target.value); }} />
              </FormField>
              <FormField label="Contact Mobile" icon="phone" htmlFor="se-cpm">
                <ErpInput id="se-cpm" value={contactPersonMobile} disabled={busy} placeholder="Mobile number..." onChange={(e) => { setDirty(true); setContactPersonMobile(e.target.value); }} />
              </FormField>
            </div>
          </section>

          {/* RIGHT CARD 3: Notes & Attachment */}
          <section className="erp-card p-4 space-y-2.5 text-xs">
            <strong className="text-sm">Notes &amp; Attachment</strong>
            <ErpTextarea id="se-notes" rows={2} disabled={busy} placeholder="Optional invoice note..." value={notes} onChange={(e) => { setDirty(true); setNotes(e.target.value); }} />
            <div className="erp-fg-neutral font-semibold">Attached Document</div>
            <div className="erp-mono truncate" title={attachmentLabel}>{attachmentLabel}</div>
            <div className="flex flex-wrap gap-2">
              <ErpFileButton
                label="Add"
                roleVariant="secondary"
                icon="attachment"
                disabled={busy}
                onFile={(file) => { setDirty(true); setPendingAttachment(file); setRemoveAttachmentFlag(false); }}
              />
              <ErpButton
                size="sm"
                roleVariant="secondary"
                icon="view"
                disabled={busy || (!pendingAttachment && !(currentSale?.attachmentPath && !removeAttachmentFlag))}
                onClick={async () => {
                  try {
                    if (pendingAttachment) {
                      const url = URL.createObjectURL(pendingAttachment);
                      window.open(url, '_blank', 'noopener');
                      return;
                    }
                    if (currentSale?.id) {
                      const blob = await fetchAuthenticatedBlob(`/api/support/documents/SALE/${currentSale.id}/attachment-file`, 'attachment');
                      window.open(blob.blobUrl, '_blank', 'noopener');
                    }
                  } catch (err) {
                    pushToast({ tone: 'danger', title: 'Preview Failed', body: err instanceof Error ? err.message : 'Error' });
                  }
                }}
              >
                Preview
              </ErpButton>
              <ErpButton
                size="sm"
                roleVariant="secondary"
                icon="delete"
                disabled={busy || (!pendingAttachment && !(currentSale?.attachmentPath && !removeAttachmentFlag))}
                onClick={() => { setDirty(true); setRemoveAttachmentFlag(true); setPendingAttachment(null); }}
              >
                Remove
              </ErpButton>
            </div>
          </section>
        </aside>
      </div>

      {/* 1:1 DocumentChargeDialog Modal */}
      <ModalFrame open={chargesModalOpen} size="lg" title="Manage Additional Charges" subtitle="Add freight, packing, insurance or other invoice charges" icon="payment" onClose={() => setChargesModalOpen(false)}>
        <div className="space-y-3 text-xs">
          <div className="flex justify-between items-center">
            <StatusBadge status={`${chargesDraft.length} charge(s) · ${formatInr(chargesDraft.reduce((s, c) => s + (Number(c.amount) || 0), 0))}`} tone="purple" />
            <ErpButton size="sm" roleVariant="create" icon="create" onClick={() => setChargesDraft((p) => [...p, { chargeType: chargeTypeOptions[0] ?? '', amount: '0', taxable: true, gstPercent: '18' }])}>
              Add Charge
            </ErpButton>
          </div>
          {chargesDraft.length === 0 ? (
            <div className="erp-card p-3 erp-fg-neutral">No additional charges added.</div>
          ) : (
            <div className="space-y-2">
              {chargesDraft.map((c, idx) => (
                <div key={idx} className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-end erp-card p-2">
                  <ErpSelect value={c.chargeType} onChange={(e) => setChargesDraft((p) => p.map((x, i) => (i === idx ? { ...x, chargeType: e.target.value } : x)))}>
                    <option value="">Select Charge...</option>
                    {Array.from(new Set([...chargeTypeOptions, c.chargeType].filter(Boolean))).map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </ErpSelect>
                  <ErpInput type="number" step="0.01" min="0.01" placeholder="Amount ₹" value={c.amount} onChange={(e) => setChargesDraft((p) => p.map((x, i) => (i === idx ? { ...x, amount: e.target.value } : x)))} />
                  <ErpSelect
                    value={c.taxable ? 'YES' : 'NO'}
                    onChange={(e) => {
                      const tx = e.target.value === 'YES';
                      setChargesDraft((p) => p.map((x, i) => (i === idx ? { ...x, taxable: tx, gstPercent: tx ? (x.gstPercent === '0' ? '18' : x.gstPercent) : '0' } : x)));
                    }}
                  >
                    <option value="YES">Taxable</option>
                    <option value="NO">Non-taxable</option>
                  </ErpSelect>
                  <ErpInput type="number" step="0.01" min="0" max="100" placeholder="GST %" disabled={!c.taxable} value={c.taxable ? c.gstPercent : '0'} onChange={(e) => setChargesDraft((p) => p.map((x, i) => (i === idx ? { ...x, gstPercent: e.target.value } : x)))} />
                  <ErpButton size="sm" roleVariant="delete" icon="delete" onClick={() => setChargesDraft((p) => p.filter((_, i) => i !== idx))}>Remove</ErpButton>
                </div>
              ))}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setChargesModalOpen(false)}>Cancel</ErpButton>
            <ErpButton roleVariant="save" icon="save" onClick={applyChargesDraft}>Apply Charges</ErpButton>
          </div>
        </div>
      </ModalFrame>

      <ModalFrame open={creditConfirmOpen} title="Credit / Overdue Warning" icon="warning" onClose={() => setCreditConfirmOpen(false)}>
        <div className="space-y-3 text-xs">
          <p className="m-0">
            Projected Exposure: <strong>{formatInr(projectedExposure)}</strong> vs Credit Limit: <strong>{formatInr(effectiveCreditLimit)}</strong> ({creditUsedPct.toFixed(1)}%).
            Overdue Invoices: <strong>{creditHealthQ.data?.overdueCount ?? 0}</strong> ({formatInr(creditHealthQ.data?.overdueAmount ?? 0)}).
          </p>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setCreditConfirmOpen(false)}>Cancel Sale</ErpButton>
            <ErpButton roleVariant="warning" onClick={() => { setCreditConfirmOpen(false); saveMut.mutate(); }}>Override & Save</ErpButton>
          </div>
        </div>
      </ModalFrame>

      <ModalFrame open={Boolean(godownSwitchMsg)} title="Insufficient Stock in Godown" icon="warehouse" onClose={() => setGodownSwitchMsg(null)}>
        <div className="space-y-3 text-xs">
          <p className="m-0">{godownSwitchMsg}</p>
          <FormField label="Switch Godown" htmlFor="gs-wh">
            <ErpSelect id="gs-wh" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
              {activeWarehouses.map((w) => <option key={w.id} value={String(w.id)}>{w.warehouseName}</option>)}
            </ErpSelect>
          </FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setGodownSwitchMsg(null)}>Close</ErpButton>
            <ErpButton roleVariant="save" onClick={() => { setGodownSwitchMsg(null); saveMut.mutate(); }}>Retry Save</ErpButton>
          </div>
        </div>
      </ModalFrame>

      <ModalFrame open={confirmBackOpen} title="Discard Unsaved Changes?" icon="warning" onClose={() => setConfirmBackOpen(false)}>
        <div className="space-y-3 text-xs">
          <p className="m-0">You have unsaved changes on this invoice. Are you sure you want to leave?</p>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setConfirmBackOpen(false)}>Keep Editing</ErpButton>
            <ErpButton roleVariant="delete" onClick={() => { setConfirmBackOpen(false); setDirty(false); onDone(); }}>Discard & Leave</ErpButton>
          </div>
        </div>
      </ModalFrame>

      <ModalFrame open={newCustomerOpen} title="Quick Add Customer" icon="customer" onClose={() => setNewCustomerOpen(false)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); quickCreateCustomerMut.mutate(); }}>
          <FormField label="Name" required htmlFor="nc-n"><ErpInput id="nc-n" value={newCustForm.name} onChange={(e) => setNewCustForm((p) => ({ ...p, name: e.target.value }))} /></FormField>
          <FormField label="Phone" htmlFor="nc-p"><ErpInput id="nc-p" value={newCustForm.phone} onChange={(e) => setNewCustForm((p) => ({ ...p, phone: e.target.value }))} /></FormField>
          <FormField label="Email" htmlFor="nc-e"><ErpInput id="nc-e" value={newCustForm.email} onChange={(e) => setNewCustForm((p) => ({ ...p, email: e.target.value }))} /></FormField>
          <FormField label="GSTIN" htmlFor="nc-g"><ErpInput id="nc-g" value={newCustForm.gstin} onChange={(e) => setNewCustForm((p) => ({ ...p, gstin: e.target.value.toUpperCase() }))} /></FormField>
          <FormField label="Address" htmlFor="nc-a"><ErpTextarea id="nc-a" rows={2} value={newCustForm.address} onChange={(e) => setNewCustForm((p) => ({ ...p, address: e.target.value }))} /></FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setNewCustomerOpen(false)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" disabled={quickCreateCustomerMut.isPending}>Create Customer</ErpButton>
          </div>
        </form>
      </ModalFrame>

      {barcodeOpen ? (
        <DispatchBarcodeModal open onClose={() => setBarcodeOpen(false)} docNumber={invoiceNo || 'DRAFT-INV'} partyName={selectedParty?.name} />
      ) : null}
    </div>
  );
}
