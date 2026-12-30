import { useEffect, useMemo, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ErpButton,
  ErpDatePicker,
  ErpInput,
  ErpSelect,
  ErpTextarea,
  FormField,
  StatusBadge,
} from '../../components/erp/ErpControls';
import { useToast } from '../../components/erp/ToastProvider';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { DocumentEntryTemplate } from '../../components/templates/PageTemplates';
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

const EMPTY_LINE: EditableLine = {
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
  warehouseId: '',
  warehouseName: '',
};

function toEditableLine(l: SaleLineDto): EditableLine {
  return {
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

  const allGodownStockQ = useQuery({
    queryKey: ['inventory', 'godown-stock'],
    queryFn: async ({ signal }) => (await apiRequest<Record<string, unknown>[]>('/api/inventory/godown-stock', { signal })).data ?? [],
  });
  void allGodownStockQ;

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
  const [lines, setLines] = useState<EditableLine[]>(initialSale ? [] : [{ ...EMPTY_LINE }]);
  const [charges, setCharges] = useState<EditableCharge[]>([]);

  const [pendingAttachment, setPendingAttachment] = useState<File | null>(null);
  const [removeAttachmentFlag, setRemoveAttachmentFlag] = useState(false);
  const [barcodeOpen, setBarcodeOpen] = useState(false);
  const [creditConfirmOpen, setCreditConfirmOpen] = useState(false);
  const [confirmBackOpen, setConfirmBackOpen] = useState(false);
  const [godownSwitchMsg, setGodownSwitchMsg] = useState<string | null>(null);
  const [newCustomerOpen, setNewCustomerOpen] = useState(false);
  const [newCustForm, setNewCustForm] = useState({ name: '', phone: '', email: '', gstin: '', address: '' });
  const [pricingInsights, setPricingInsights] = useState<Record<number, ItemPricingDto>>({});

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
    if (!initialSale && resolvedNextNo && !invoiceNo) {
      setInvoiceNo(resolvedNextNo);
    }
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
    if (!initialSale && !gstType && gstTypeOptions.length > 0) {
      setGstType(gstTypeOptions[0] ?? '');
    }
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
    setLines((d.lines ?? []).map(toEditableLine));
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

  const fetchItemPricing = async (idx: number, itemCode: string, qty: number, allowOverwrite = true) => {
    if (!selectedCustomerId || !itemCode) return;
    try {
      const res = await apiRequest<ItemPricingDto>(
        `/api/customer-360/${selectedCustomerId}/item-pricing?itemCode=${encodeURIComponent(itemCode)}&qty=${encodeURIComponent(String(qty))}`
      );
      if (!res.data) return;
      setPricingInsights((prev) => ({ ...prev, [idx]: res.data as ItemPricingDto }));
      if (allowOverwrite && res.data.matchedRule) {
        const patch: Partial<EditableLine> = {};
        if (res.data.matchedRule.specialRate != null && res.data.matchedRule.specialRate > 0) {
          patch.rate = String(res.data.matchedRule.specialRate);
        }
        if (res.data.matchedRule.discountPercent != null) {
          patch.discountPercent = String(res.data.matchedRule.discountPercent);
        }
        if (Object.keys(patch).length > 0) {
          setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
        }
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

  const updateLine = (idx: number, patch: Partial<EditableLine>) => {
    setDirty(true);
    setLines((prev) => prev.map((line, i) => (i === idx ? { ...line, ...patch } : line)));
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
      itemUnit: it.unit ?? '',
      itemRemarks: it.remarks ?? '',
      rate: String(it.sellingPrice ?? 0),
      discountPercent: String(it.discountPercent ?? 0),
      gstPercent: String(it.gst ?? 0),
      warehouseId: lines[idx]?.warehouseId || warehouseId,
      warehouseName: lines[idx]?.warehouseName || selectedWarehouse?.warehouseName || '',
    });
    void fetchItemPricing(idx, it.itemCode, Number(lines[idx]?.quantity) || 1);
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
        const draftOther = validLines
          .filter((o) => o !== l && o.itemCode === l.itemCode)
          .reduce((s, o) => s + (Number(o.quantity) || 0), 0);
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

  const handleKeyDown = (e: KeyboardEvent<HTMLFormElement>) => {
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
      document.getElementById('ln-pick-0')?.focus();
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

  const busy = saveMut.isPending || (Boolean(initialSale) && detailQ.isLoading);
  const chargeTotal = charges.reduce((s, c) => s + (Number(c.amount) || 0), 0);
  const taxHeader = isIgst ? 'IGST %' : 'GST %';

  return (
    <>
      <DocumentEntryTemplate
        title={initialSale ? `Edit Sale Invoice — ${initialSale.invoiceNo}` : 'Create Sale Invoice'}
        subtitle={initialSale ? 'Edit existing sale invoice' : 'Create a new sale invoice for your customer'}
        icon="sales"
        actions={
          <div className="flex flex-wrap gap-2">
            <ErpButton roleVariant="secondary" size="sm" icon="cancel" disabled={saveMut.isPending} onClick={handleBack}>Cancel</ErpButton>
            <ErpButton roleVariant="secondary" size="sm" icon="barcode" disabled={busy} onClick={() => setBarcodeOpen(true)}>Dispatch Barcode</ErpButton>
            <ErpButton roleVariant="save" size="sm" icon="save" disabled={busy || !canSavePerm} onClick={triggerSave}>
              {saveMut.isPending ? 'Saving...' : 'Save'}
            </ErpButton>
          </div>
        }
        primaryColumn={
          <form
            data-workflow-form
            className="space-y-4"
            onKeyDown={handleKeyDown}
            onSubmit={(e: FormEvent) => { e.preventDefault(); triggerSave(); }}
          >
            {initialSale && detailQ.isLoading ? (
              <div className="erp-card p-3 text-xs erp-fg-info">Loading invoice details before enabling edit...</div>
            ) : null}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <FormField label="Invoice #" icon="sales" required htmlFor="se-no">
                <ErpInput id="se-no" value={invoiceNo} readOnly placeholder={nextNoQ.isLoading ? 'Loading...' : ''} />
              </FormField>
              <FormField label="Invoice Date" icon="calendar" required htmlFor="se-dt">
                <ErpDatePicker id="se-dt" value={invoiceDate} disabled={busy} onChange={(v) => { setDirty(true); setInvoiceDate(v); }} />
              </FormField>
              <FormField label="Payment Terms" icon="wallet" htmlFor="se-pt">
                <ErpSelect id="se-pt" value={paymentTerms} disabled={busy} onChange={(e) => { setDirty(true); setPaymentTerms(e.target.value); }}>
                  <option value="">Select Terms...</option>
                  {Array.from(new Set([...paymentTermsOptions, paymentTerms].filter(Boolean))).map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </ErpSelect>
              </FormField>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="flex items-end gap-1.5">
                <div className="flex-1 min-w-0">
                  <FormField label="Customer" icon="customer" required htmlFor="se-cust">
                    <ErpSelect id="se-cust" value={selectedCustomerId} disabled={busy} onChange={(e) => handleCustomerPick(e.target.value)}>
                      <option value="">Select Customer...</option>
                      {customerList.map((c) => (
                        <option key={c.id} value={String(c.id)}>{c.partyCode} - {c.name}</option>
                      ))}
                      {fallbackCustomer?.id && !customerList.some((c) => c.id === fallbackCustomer.id) ? (
                        <option value={String(fallbackCustomer.id)}>{fallbackCustomer.partyCode ?? ''} - {fallbackCustomer.name ?? ''}</option>
                      ) : null}
                    </ErpSelect>
                  </FormField>
                </div>
                <ErpButton size="sm" roleVariant="create" icon="create" className="shrink-0" disabled={busy} onClick={() => setNewCustomerOpen(true)}>New Customer</ErpButton>
              </div>
              <FormField label="Tax Mode" icon="tax" htmlFor="se-tax">
                <ErpSelect id="se-tax" value={gstType} disabled={busy} onChange={(e) => { setDirty(true); setGstType(e.target.value); }}>
                  {Array.from(new Set([...(gstTypeOptions.length ? gstTypeOptions : ['GST', 'IGST']), gstType].filter(Boolean))).map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </ErpSelect>
              </FormField>
              <FormField label="Godown / Warehouse" icon="warehouse" htmlFor="se-wh">
                <ErpSelect id="se-wh" value={warehouseId} disabled={busy} onChange={(e) => { setDirty(true); setWarehouseId(e.target.value); }}>
                  <option value="">Select Warehouse...</option>
                  {activeWarehouses.map((w) => (
                    <option key={w.id} value={String(w.id)}>{w.warehouseName}{w.isDefault ? ' (Default)' : ''}</option>
                  ))}
                </ErpSelect>
              </FormField>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <FormField label="PO / Order No" icon="tag" htmlFor="se-po">
                <ErpInput id="se-po" value={orderNo} disabled={busy} onChange={(e) => { setDirty(true); setOrderNo(e.target.value); }} />
              </FormField>
              <FormField label="PO Date" icon="calendar" htmlFor="se-podt">
                <ErpDatePicker id="se-podt" value={poDate} disabled={busy} onChange={(v) => { setDirty(true); setPoDate(v); }} />
              </FormField>
              <FormField label="Contact Person" icon="customer" htmlFor="se-cp">
                <ErpInput id="se-cp" value={contactPerson} disabled={busy} onChange={(e) => { setDirty(true); setContactPerson(e.target.value); }} />
              </FormField>
              <FormField label="Contact Mobile" icon="phone" htmlFor="se-cpm">
                <ErpInput id="se-cpm" value={contactPersonMobile} disabled={busy} onChange={(e) => { setDirty(true); setContactPersonMobile(e.target.value); }} />
              </FormField>
            </div>

            <div className="erp-card p-3 space-y-3">
              <div className="flex items-center justify-between">
                <strong className="text-xs">Billing & Delivery Details</strong>
                <ErpButton
                  size="sm"
                  roleVariant={sameAsBilling ? 'primary' : 'ghost'}
                  disabled={busy}
                  onClick={() => {
                    setDirty(true);
                    setSameAsBilling((prev) => {
                      const next = !prev;
                      if (next) {
                        setDeliveryAddress(billingAddress);
                        setDeliveryGstin(billingGstin);
                      }
                      return next;
                    });
                  }}
                >
                  {sameAsBilling ? 'Delivery = Billing ✓' : 'Separate Delivery Address'}
                </ErpButton>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField label="Billing GSTIN" icon="company" htmlFor="se-bg">
                  <ErpInput
                    id="se-bg"
                    value={billingGstin}
                    disabled={busy}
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
                {!sameAsBilling ? (
                  <FormField label="Delivery GSTIN" icon="company" htmlFor="se-dg">
                    <ErpInput id="se-dg" value={deliveryGstin} disabled={busy} onChange={(e) => { setDirty(true); setDeliveryGstin(e.target.value.toUpperCase()); }} />
                  </FormField>
                ) : <div />}
                <FormField label="Billing Address" required htmlFor="se-ba">
                  <ErpTextarea
                    id="se-ba"
                    rows={2}
                    value={billingAddress}
                    disabled={busy}
                    onChange={(e) => {
                      const v = e.target.value;
                      setDirty(true);
                      setBillingAddress(v);
                      if (sameAsBilling) setDeliveryAddress(v);
                    }}
                  />
                </FormField>
                {!sameAsBilling ? (
                  <FormField label="Delivery Address" required htmlFor="se-da">
                    <ErpTextarea id="se-da" rows={2} value={deliveryAddress} disabled={busy} onChange={(e) => { setDirty(true); setDeliveryAddress(e.target.value); }} />
                  </FormField>
                ) : null}
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <strong className="text-sm">Line Items ({lines.length})</strong>
                <ErpButton roleVariant="create" size="sm" icon="create" disabled={busy} onClick={() => { setDirty(true); setLines((prev) => [...prev, { ...EMPTY_LINE, warehouseId, warehouseName: selectedWarehouse?.warehouseName ?? '' }]); }}>Add Line</ErpButton>
              </div>
              {lines.map((l, idx) => {
                const lr = calculateLine({ quantity: l.quantity, rate: l.rate, discountPercent: l.discountPercent, taxPercent: l.gstPercent });
                const insight = pricingInsights[idx];
                const itemMeta = (itemsQ.data ?? []).find((x) => x.itemCode === l.itemCode);
                const purchaseCost = insight?.purchaseCost ?? itemMeta?.purchasePrice ?? 0;
                const avail = l.itemCode && availabilityQ.data ? availabilityQ.data[l.itemCode] : undefined;
                const otherDraftQty = lines.filter((o, oi) => oi !== idx && o.itemCode === l.itemCode).reduce((s, o) => s + (Number(o.quantity) || 0), 0);
                const netAvail = avail != null ? Number(avail) + originalPostedQty(l.itemCode) - otherDraftQty : undefined;
                const afterSale = netAvail != null ? netAvail - (Number(l.quantity) || 0) : undefined;
                const netUnitRate = (Number(l.rate) || 0) * (1 - (Number(l.discountPercent) || 0) / 100);
                const belowCost = purchaseCost > 0 && netUnitRate > 0 && netUnitRate < purchaseCost;

                return (
                  <div key={idx} className="erp-card p-3 space-y-2">
                    <div className="grid grid-cols-2 sm:grid-cols-6 lg:grid-cols-12 gap-2 items-end">
                      <div className="col-span-2 sm:col-span-3 lg:col-span-3 min-w-0">
                        <FormField label="Item" icon="item" htmlFor={`ln-pick-${idx}`}>
                          <ErpSelect id={`ln-pick-${idx}`} value={l.itemCode} disabled={busy} onChange={(e) => handleItemPick(idx, e.target.value)}>
                            <option value="">Select Item...</option>
                            {(itemsQ.data ?? []).map((it) => (
                              <option key={it.id} value={it.itemCode}>{it.itemCode} — {it.description}{it.hsn ? ` | HSN ${it.hsn}` : ''}</option>
                            ))}
                          </ErpSelect>
                        </FormField>
                      </div>
                      <div className="col-span-2 sm:col-span-3 lg:col-span-3 min-w-0">
                        <FormField label="Description" htmlFor={`ln-d-${idx}`}>
                          <ErpInput id={`ln-d-${idx}`} value={l.itemDescription} disabled={busy} onChange={(e) => updateLine(idx, { itemDescription: e.target.value })} />
                        </FormField>
                      </div>
                      <div className="min-w-0 lg:col-span-1">
                        <FormField label="Qty" htmlFor={`ln-q-${idx}`}>
                          <ErpInput
                            id={`ln-q-${idx}`}
                            type="number"
                            step="0.01"
                            min="0.01"
                            disabled={busy}
                            value={l.quantity}
                            onChange={(e) => {
                              const v = e.target.value;
                              updateLine(idx, { quantity: v });
                              if (l.itemCode && !l.isHydrated) void fetchItemPricing(idx, l.itemCode, Number(v) || 1, true);
                            }}
                          />
                        </FormField>
                      </div>
                      <div className="min-w-0 lg:col-span-2">
                        <FormField label="Rate ₹" htmlFor={`ln-r-${idx}`}>
                          <ErpInput id={`ln-r-${idx}`} type="number" step="0.01" min="0.01" disabled={busy} value={l.rate} onChange={(e) => updateLine(idx, { rate: e.target.value })} />
                        </FormField>
                      </div>
                      <div className="min-w-0 lg:col-span-1">
                        <FormField label="Disc %" htmlFor={`ln-ds-${idx}`}>
                          <ErpInput id={`ln-ds-${idx}`} type="number" step="0.01" min="0" max="100" disabled={busy} value={l.discountPercent} onChange={(e) => updateLine(idx, { discountPercent: e.target.value })} />
                        </FormField>
                      </div>
                      <div className="min-w-0 lg:col-span-1">
                        <FormField label={taxHeader} htmlFor={`ln-g-${idx}`}>
                          <ErpInput id={`ln-g-${idx}`} type="number" step="0.01" min="0" max="100" disabled={busy} value={l.gstPercent} onChange={(e) => updateLine(idx, { gstPercent: e.target.value })} />
                        </FormField>
                      </div>
                      <div className="flex items-end justify-end lg:col-span-1">
                        <ErpButton roleVariant="delete" size="sm" icon="delete" className="shrink-0" disabled={busy || lines.length <= 1} onClick={() => { setDirty(true); setLines((prev) => prev.filter((_, i) => i !== idx)); }}>Remove</ErpButton>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs erp-fg-neutral">
                      <div className="flex flex-wrap items-center gap-2">
                        {l.itemHsn ? <span>HSN: <strong className="erp-mono">{l.itemHsn}</strong></span> : null}
                        {l.itemUnit ? <span>Unit: <strong>{l.itemUnit}</strong></span> : null}
                        <span>Disc: <strong className="erp-mono">{formatInr(lr.discountAmount)}</strong></span>
                        <span>Net: <strong className="erp-mono">{formatInr(lr.taxableAmount)}</strong></span>
                        <span>Tax: <strong className="erp-mono erp-fg-warning">{formatInr(lr.taxAmount)}</strong></span>
                        <span>Total: <strong className="erp-mono erp-fg-success">{formatInr(lr.totalAmount)}</strong></span>
                        {netAvail != null ? (
                          <StatusBadge status={`Avail: ${netAvail} | After: ${afterSale}`} tone={(afterSale ?? 0) < 0 ? 'danger' : 'success'} />
                        ) : null}
                        {belowCost ? <StatusBadge status={`BELOW COST (${formatInr(purchaseCost)})`} tone="danger" /> : null}
                        {insight?.matchedRule ? <StatusBadge status={`Slab Qty >= ${insight.matchedRule.minQty ?? 1}`} tone="indigo" /> : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {insight?.lastSoldRate ? (
                          <ErpButton size="sm" roleVariant="secondary" onClick={() => updateLine(idx, { rate: String(insight.lastSoldRate) })}>
                            Use Last Rate ({formatInr(insight.lastSoldRate)})
                          </ErpButton>
                        ) : null}
                        {showLineGodown ? (
                          <ErpSelect
                            value={l.warehouseId}
                            disabled={busy}
                            onChange={(e) => {
                              const found = activeWarehouses.find((w) => String(w.id) === e.target.value);
                              updateLine(idx, { warehouseId: e.target.value, warehouseName: found?.warehouseName ?? '' });
                            }}
                          >
                            <option value="">Header Godown</option>
                            {activeWarehouses.map((w) => <option key={w.id} value={String(w.id)}>{w.warehouseName}</option>)}
                          </ErpSelect>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="erp-card p-3 space-y-2">
              <div className="flex items-center justify-between">
                <strong className="text-xs">Additional Charges • {charges.length} · {formatInr(chargeTotal)}</strong>
                <ErpButton size="sm" roleVariant="secondary" icon="create" disabled={busy} onClick={() => { setDirty(true); setCharges((p) => [...p, { chargeType: chargeTypeOptions[0] ?? '', amount: '0', taxable: true, gstPercent: '18' }]); }}>Add Charge</ErpButton>
              </div>
              {charges.map((c, idx) => (
                <div key={idx} className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-end">
                  <ErpSelect value={c.chargeType} disabled={busy} onChange={(e) => { setDirty(true); setCharges((p) => p.map((x, i) => (i === idx ? { ...x, chargeType: e.target.value } : x))); }}>
                    <option value="">Select Charge...</option>
                    {Array.from(new Set([...chargeTypeOptions, c.chargeType].filter(Boolean))).map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </ErpSelect>
                  <ErpInput type="number" step="0.01" min="0.01" placeholder="Amount ₹" disabled={busy} value={c.amount} onChange={(e) => { setDirty(true); setCharges((p) => p.map((x, i) => (i === idx ? { ...x, amount: e.target.value } : x))); }} />
                  <ErpSelect
                    value={c.taxable ? 'YES' : 'NO'}
                    disabled={busy}
                    onChange={(e) => {
                      const tx = e.target.value === 'YES';
                      setDirty(true);
                      setCharges((p) => p.map((x, i) => (i === idx ? { ...x, taxable: tx, gstPercent: tx ? (x.gstPercent === '0' ? '18' : x.gstPercent) : '0' } : x)));
                    }}
                  >
                    <option value="YES">Taxable</option>
                    <option value="NO">Non-taxable</option>
                  </ErpSelect>
                  <ErpInput type="number" step="0.01" min="0" max="100" placeholder="GST %" disabled={busy || !c.taxable} value={c.taxable ? c.gstPercent : '0'} onChange={(e) => { setDirty(true); setCharges((p) => p.map((x, i) => (i === idx ? { ...x, gstPercent: e.target.value } : x))); }} />
                  <ErpButton size="sm" roleVariant="delete" icon="delete" disabled={busy} onClick={() => { setDirty(true); setCharges((p) => p.filter((_, i) => i !== idx)); }}>Remove</ErpButton>
                </div>
              ))}
            </div>

            <div className="erp-card p-3 space-y-2">
              <strong className="text-xs">Transport Details</strong>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <FormField label="Transporter" icon="challan" htmlFor="se-tr">
                  <ErpSelect
                    id="se-tr"
                    value={transporter}
                    disabled={busy}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDirty(true);
                      setTransporter(val);
                      if (!val) {
                        setTransporterGstin('');
                      } else {
                        const found = transporterOptions.find((t) => t.lookupValue === val);
                        if (found?.description) setTransporterGstin(found.description.trim().toUpperCase());
                      }
                    }}
                  >
                    <option value="">Select Transporter...</option>
                    {Array.from(new Set([...transporterOptions.map((t) => t.lookupValue), transporter].filter(Boolean))).map((val) => (
                      <option key={val} value={val}>{val}</option>
                    ))}
                  </ErpSelect>
                </FormField>
                <FormField label="Transporter GSTIN" htmlFor="se-trg">
                  <ErpInput id="se-trg" value={transporterGstin} disabled={busy} onChange={(e) => { setDirty(true); setTransporterGstin(e.target.value.toUpperCase()); }} />
                </FormField>
                <FormField label="Vehicle #" htmlFor="se-vh">
                  <ErpInput id="se-vh" value={vehicleNumber} disabled={busy} onChange={(e) => { setDirty(true); setVehicleNumber(e.target.value.toUpperCase()); }} />
                </FormField>
              </div>
            </div>

            <div className="erp-card p-3 space-y-2 text-xs">
              <strong>Notes & Attachment</strong>
              <FormField label="Invoice Note" icon="edit" htmlFor="se-notes">
                <ErpTextarea id="se-notes" rows={2} disabled={busy} placeholder="Optional invoice note..." value={notes} onChange={(e) => { setDirty(true); setNotes(e.target.value); }} />
              </FormField>
              <div className="flex flex-wrap items-center gap-2">
                <ErpInput type="file" disabled={busy} onChange={(e) => { setDirty(true); setPendingAttachment(e.target.files?.[0] ?? null); setRemoveAttachmentFlag(false); }} />
                {currentSale?.attachmentPath && !removeAttachmentFlag ? (
                  <>
                    <span className="erp-mono">{currentSale.attachmentPath}</span>
                    <ErpButton
                      size="sm"
                      roleVariant="secondary"
                      icon="view"
                      onClick={async () => {
                        try {
                          const blob = await fetchAuthenticatedBlob(`/api/support/documents/SALE/${currentSale.id}/attachment-file`, 'attachment');
                          window.open(blob.blobUrl, '_blank', 'noopener');
                        } catch (err) {
                          pushToast({ tone: 'danger', title: 'Preview Failed', body: err instanceof Error ? err.message : 'Error' });
                        }
                      }}
                    >
                      Preview
                    </ErpButton>
                    <ErpButton size="sm" roleVariant="delete" icon="delete" onClick={() => { setDirty(true); setRemoveAttachmentFlag(true); setPendingAttachment(null); }}>Remove</ErpButton>
                  </>
                ) : null}
                {pendingAttachment ? <StatusBadge status={`Pending upload: ${pendingAttachment.name}`} tone="info" /> : null}
              </div>
            </div>
          </form>
        }
        summaryColumn={
          <div className="space-y-2 text-sm">
            <div className="font-extrabold">Invoice Summary</div>
            <div className="flex justify-between"><span>Sub Total</span><strong className="erp-mono">{formatInr(calc.grossItems)}</strong></div>
            <div className="flex justify-between"><span>Total Discount</span><strong className="erp-mono erp-fg-danger">{formatInr(calc.discountAmount)}</strong></div>
            <div className="flex justify-between"><span>Taxable Amount</span><strong className="erp-mono">{formatInr(calc.taxableAmount)}</strong></div>
            <div className="flex justify-between"><span>Additional Charges • {charges.length}</span><strong className="erp-mono">{formatInr(calc.chargeAmount)}</strong></div>
            <div className="flex justify-between"><span>Total GST</span><strong className="erp-mono erp-fg-warning">{formatInr(calc.totalTax)}</strong></div>
            <div className="flex justify-between pt-2 border-t text-base">
              <strong>Total Amount</strong>
              <strong className="erp-mono erp-fg-success">{formatInr(calc.grandTotal)}</strong>
            </div>

            {selectedParty ? (
              <div className="pt-2 border-t text-xs space-y-1">
                <div className="font-bold">{selectedParty.name}</div>
                <div>Projected Exposure: <strong className="erp-mono erp-fg-warning">{formatInr(projectedExposure)}</strong></div>
                <div>Credit Limit: <strong className="erp-mono">{formatInr(effectiveCreditLimit)}</strong> ({creditUsedPct.toFixed(1)}%)</div>
                <div>Overdue: <strong className="erp-mono erp-fg-danger">{creditHealthQ.data?.overdueCount ?? 0} ({formatInr(creditHealthQ.data?.overdueAmount ?? 0)})</strong></div>
                <div className="erp-fg-neutral">
                  Last Pay:{' '}
                  {Number(creditHealthQ.data?.lastPaymentAmount ?? 0) > 0.01
                    ? `${formatInr(creditHealthQ.data?.lastPaymentAmount ?? 0)}${creditHealthQ.data?.lastPaymentDate ? ` (${formatBusinessDate(creditHealthQ.data.lastPaymentDate)})` : ''}`
                    : 'No payments yet'}
                </div>
              </div>
            ) : null}
          </div>
        }
      />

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
    </>
  );
}
