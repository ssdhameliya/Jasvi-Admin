/**
 * Exact 1:1 TypeScript mirrors of Jasvi-Desktop v12.0.24 Server DTOs.
 * Every field name & type matches the Java records verbatim.
 */

export interface OpPartyDto {
  id?: number | null;
  partyCode?: string;
  name?: string;
  email?: string;
  phone?: string;
  gstin?: string;
  address?: string;
}

export interface MasterPartyDto {
  id?: number;
  partyType: string;
  partyCode: string;
  name: string;
  contactPerson: string;
  phone: string;
  email: string;
  gstin: string;
  address: string;
  openingBalance: number;
  active: boolean;
  rowVersion: number;
  creditLimit?: number | null;
  enquiryOnly?: boolean;
}

export interface SaleLineDto {
  itemCode?: string;
  itemDescription?: string;
  itemCategory?: string;
  itemHsn?: string;
  itemUnit?: string;
  itemRemarks?: string;
  quantity?: number;
  rate?: number;
  discountPercent?: number;
  discountAmount?: number;
  gstPercent?: number;
  totalAmount?: number;
  unitCostSnapshot?: number;
  warehouseId?: number | null;
  warehouseName?: string | null;
}

export interface SaleChargeDto {
  chargeType: string;
  amount: number;
  taxable: boolean;
  gstPercent: number;
}

export interface SaleDto {
  id: number;
  invoiceNo: string;
  invoiceDate?: string;
  customer?: OpPartyDto | null;
  subtotal?: number;
  discountAmount?: number;
  gstAmount?: number;
  totalAmount?: number;
  remarks?: string;
  createdAt?: string;
  emailSent?: boolean;
  dueDate?: string;
  paidAmount?: number;
  paymentStatus?: string;
  whatsappSent?: boolean;
  invoiceType?: string;
  salesperson?: string;
  source?: string;
  notes?: string;
  deliveryAddress?: string;
  paymentTerms?: string;
  transporter?: string;
  referenceNo?: string;
  poDate?: string;
  billingAddress?: string;
  gstType?: string;
  doorDelivery?: string;
  vehicleNumber?: string;
  contactPerson?: string;
  transportNote?: string;
  orderNo?: string;
  gstin?: string;
  billingGstin?: string;
  deliveryGstin?: string;
  sameAsBilling?: boolean;
  transporterGstin?: string;
  chargeType?: string;
  chargeAmount?: number;
  contactPersonMobile?: string;
  documentStatus?: string;
  attachmentPath?: string;
  quantity?: number;
  charges?: SaleChargeDto[];
  lines?: SaleLineDto[];
  rowVersion?: number;
  ewayBillNo?: string;
  ewayBillDate?: string;
  distanceKm?: number | null;
  pendingApprovalPaymentAmount?: number;
  warehouseId?: number | null;
  warehouseName?: string | null;
}

export interface RegisterTotals {
  rows?: number;
  total?: number;
  paid?: number;
  balance?: number;
}

export interface MetricPoint {
  label: string;
  value: number;
}

export interface SalesMetrics {
  totalSales?: number;
  invoiceCount?: number;
  todaySales?: number;
  todayCount?: number;
  pendingBalance?: number;
  pendingCount?: number;
  overdueBalance?: number;
  overdueCount?: number;
  dueSoonBalance?: number;
  dueSoonCount?: number;
  emailRate?: number;
  dueBuckets?: MetricPoint[];
  topCustomers?: MetricPoint[];
  monthlySales?: MetricPoint[];
}

export interface SalePageDto {
  rows?: SaleDto[];
  page?: number;
  size?: number;
  totalRows?: number;
  totalPages?: number;
  filteredTotals?: RegisterTotals;
  metrics?: SalesMetrics;
  customers?: string[];
}

export interface PaymentRowDto {
  id: number;
  date?: string;
  reference?: string;
  mode?: string;
  amount?: number;
  notes?: string;
  receivedFrom?: string;
  attachment?: string;
  paymentType?: string;
  rowVersion?: number;
  paymentReference?: string;
  createdBy?: string;
  statementTransactionId?: number | null;
  statementReference?: string;
  financeEntryId?: number | null;
  financeVoucherNo?: string;
  emailStatus?: string;
  whatsappStatus?: string;
  bankAccount?: string;
}

export interface ReturnSummaryDto {
  no: string;
  date?: string;
  invoice?: string;
  party?: string;
  total?: number;
  refund?: number;
  reason?: string;
  status?: string;
  refundStatus?: string;
  email?: string;
}

export interface ReturnMetricsDto {
  total?: number;
  count?: number;
  monthAmount?: number;
  monthCount?: number;
  approvedAmount?: number;
  refundAmount?: number;
  average?: number;
  pendingAmount?: number;
}

export interface ReturnPageDto {
  rows?: ReturnSummaryDto[];
  page?: number;
  size?: number;
  totalRows?: number;
  totalPages?: number;
  metrics?: ReturnMetricsDto;
  parties?: string[];
}

export interface ReturnLineDto {
  name?: string;
  code?: string;
  quantity?: number;
  unit?: string;
  rate?: number;
  tax?: number;
  amount?: number;
  reason?: string;
}

export interface ReturnDetailsDto {
  no: string;
  date?: string;
  invoice?: string;
  party?: string;
  type?: string;
  paymentTerms?: string;
  currency?: string;
  createdAt?: string;
  updatedAt?: string;
  attachment?: string;
  notes?: string;
  total?: number;
  refund?: number;
  status?: string;
  refundStatus?: string;
  rowVersion?: number;
  lines?: ReturnLineDto[];
}

export interface ReturnableLineDto {
  sourceLineId: number;
  code?: string;
  description?: string;
  quantity?: number;
  rate?: number;
  discountPercent?: number;
  taxPercent?: number;
  lineTotal?: number;
  returnedQuantity?: number;
  returnedAmount?: number;
}

export interface ReturnRefundRowDto {
  id: number;
  date?: string;
  reference?: string;
  mode?: string;
  bankAccount?: string;
  amount?: number;
  refundedParty?: string;
  status?: string;
  notes?: string;
  attachment?: string;
  refundType?: string;
  emailStatus?: string;
  whatsappStatus?: string;
}

export interface ReturnSettlementDto {
  invoiceNo: string;
  status?: string;
  pendingAmount?: number;
  approvedReturnAmount?: number;
  settledAmount?: number;
  dueDate?: string;
  returnStatus?: string;
  refundStatus?: string;
  returnedQuantity?: number;
  originalQuantity?: number;
  approvedReturnedTaxable?: number;
  approvedReturnedCost?: number;
}

export interface CreditNoteLineDto {
  id?: number;
  itemId?: number | null;
  itemCode?: string;
  itemDescription?: string;
  hsnSac?: string;
  quantity?: number;
  unitPrice?: number;
  gstRate?: number;
  taxableValue?: number;
  cgstAmount?: number;
  sgstAmount?: number;
  igstAmount?: number;
  totalLineAmount?: number;
}

export interface CreditNoteDto {
  id?: number;
  creditNoteNo?: string;
  noteDate?: string;
  originalInvoiceNo?: string;
  partyId?: number | null;
  partyName?: string;
  partyGstin?: string;
  reasonCode?: string;
  taxableAmount?: number;
  cgstAmount?: number;
  sgstAmount?: number;
  igstAmount?: number;
  roundoffAmount?: number;
  totalAmount?: number;
  stockReturned?: boolean;
  status?: string;
  glEntryId?: number | null;
  notes?: string;
  createdBy?: string;
  createdAt?: string;
  rowVersion?: number;
  lines?: CreditNoteLineDto[];
}

export interface QuoteDto {
  id: number;
  customerId: number;
  no: string;
  date?: string;
  customer?: string;
  valid?: string;
  status?: string;
  followUp?: string;
  converted?: string;
  salesperson?: string;
  createdBy?: string;
  amount?: number;
  phone?: string;
  email?: string;
  gstin?: string;
  source?: string;
  remarks?: string;
  discount?: number;
  attachment?: string;
  rowVersion: number;
  sourceEnquiryId?: number | null;
  sourceEnquiryNo?: string;
}

export interface QuoteLineDto {
  code: string;
  description: string;
  category?: string;
  hsn?: string;
  unit?: string;
  quantity: number;
  rate: number;
  gst: number;
  discount: number;
  total: number;
}

export interface QuotationMetricsDto {
  totalValue?: number;
  totalCount?: number;
  pendingValue?: number;
  pendingCount?: number;
  acceptedValue?: number;
  acceptedCount?: number;
  expiredValue?: number;
  expiredCount?: number;
  conversionRate?: number;
  average?: number;
  trend?: MetricPoint[];
  statuses?: MetricPoint[];
}

export interface QuotationPageDto {
  rows?: QuoteDto[];
  page?: number;
  size?: number;
  totalRows?: number;
  totalPages?: number;
  filteredAmount?: number;
  metrics?: QuotationMetricsDto;
  customers?: string[];
  salespersons?: string[];
}

export interface QuoteBootstrapDto {
  customers?: { id: number; code: string; name: string; gstin?: string; enquiryOnly?: boolean }[];
  sources?: string[];
  quote?: QuoteDto | null;
  lines?: QuoteLineDto[];
}

export interface EnquiryRowDto {
  id: number;
  enquiryNo: string;
  enquiryType?: string;
  status?: string;
  priority?: string;
  fullName?: string;
  companyName?: string;
  email?: string;
  phone?: string;
  cityState?: string;
  productSeries?: string;
  npsSize?: string;
  pressureClass?: string;
  bodyMaterial?: string;
  quantityText?: string;
  subject?: string;
  message?: string;
  rating?: number | null;
  sourcePage?: string;
  whatsappInitiated?: boolean;
  assignedUserId?: number | null;
  assignedUsername?: string;
  convertedPartyId?: number | null;
  convertedPartyName?: string;
  convertedQuotationId?: number | null;
  convertedQuotationNo?: string;
  internalNotes?: string;
  createdAt?: string;
  updatedAt?: string;
  rowVersion: number;
}

export interface EnquiryPageDto {
  rows?: EnquiryRowDto[];
  page?: number;
  size?: number;
  totalRows?: number;
  totalPages?: number;
  metrics?: Record<string, number>;
}

export interface ItemMasterDto {
  id?: number;
  itemCode?: string;
  code?: string;
  name?: string;
  description?: string;
  category?: string;
  hsnCode?: string;
  hsn?: string;
  unit?: string;
  saleRate?: number;
  rate?: number;
  gstPercent?: number;
  stock?: number;
  warehouseId?: number | null;
  warehouseName?: string | null;
  barcode?: string;
  active?: boolean;
}

export interface WarehouseDto {
  id: number;
  warehouseCode?: string;
  warehouseName: string;
  location?: string;
  isDefault?: boolean;
  active?: boolean;
}

export interface BarcodePreviewDto {
  text?: string;
  format?: string;
  base64Png?: string;
}

export function partyNameOf(party?: OpPartyDto | string | null): string {
  if (!party) return '—';
  if (typeof party === 'string') return party;
  return party.name || party.partyCode || '—';
}

export function partyPhoneOf(party?: OpPartyDto | string | null): string {
  if (!party || typeof party === 'string') return '';
  return party.phone ?? '';
}

export function partyEmailOf(party?: OpPartyDto | string | null): string {
  if (!party || typeof party === 'string') return '';
  return party.email ?? '';
}

export function partyGstinOf(sale?: Pick<SaleDto, 'gstin' | 'billingGstin' | 'customer'>): string {
  if (!sale) return '';
  return sale.gstin || sale.billingGstin || (sale.customer && typeof sale.customer !== 'string' ? sale.customer.gstin ?? '' : '');
}

export function saleDueAmount(sale?: Pick<SaleDto, 'totalAmount' | 'paidAmount' | 'documentStatus'>): number {
  if (!sale) return 0;
  const st = (sale.documentStatus ?? '').toUpperCase();
  if (st === 'CANCELLED' || st === 'DELETED' || st === 'REJECTED') return 0;
  return Math.max(0, Number(sale.totalAmount ?? 0) - Number(sale.paidAmount ?? 0));
}

export function enquiryClientDisplay(row?: Pick<EnquiryRowDto, 'companyName' | 'fullName' | 'convertedPartyName'>): string {
  if (!row) return '—';
  return row.companyName || row.fullName || row.convertedPartyName || '—';
}
