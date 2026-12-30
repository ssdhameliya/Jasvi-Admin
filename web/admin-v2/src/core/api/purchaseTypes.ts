/**
 * Exact 1:1 TypeScript mirrors of Jasvi-Desktop v12.0.24 Purchase, Debit Note & Supplier 360 DTOs.
 * Every field name & type matches Java records verbatim.
 */
import type { OpPartyDto, SaleChargeDto, SaleLineDto } from './salesTypes';

export interface PurchaseDto {
  id: number;
  invoiceNo: string;
  invoiceDate?: string;
  supplier?: OpPartyDto | null;
  subtotal?: number;
  gstAmount?: number;
  totalAmount?: number;
  remarks?: string;
  createdAt?: string;
  emailSent?: boolean;
  dueDate?: string;
  paidAmount?: number;
  paymentStatus?: string;
  documentStatus?: string;
  warehouse?: string;
  paymentTerms?: string;
  currency?: string;
  referenceNo?: string;
  gstTreatment?: string;
  transporter?: string;
  lrAwbNo?: string;
  discountType?: string;
  discountAmount?: number;
  attachmentPath?: string;
  createdBy?: string;
  deliveryDate?: string;
  billingAddress?: string;
  deliveryAddress?: string;
  billingGstin?: string;
  deliveryGstin?: string;
  gstType?: string;
  transporterGstin?: string;
  vehicleNumber?: string;
  contactPerson?: string;
  contactPersonMobile?: string;
  notes?: string;
  orderNo?: string;
  poDate?: string;
  sameAsBilling?: boolean;
  quantity?: number;
  charges?: SaleChargeDto[];
  lines?: SaleLineDto[];
  rowVersion?: number;
  pendingApprovalPaymentAmount?: number;
  warehouseId?: number | null;
}

export interface PurchaseMetrics {
  totalPurchases: number;
  activeDocuments: number;
  suppliers: number;
  itemQuantity: number;
  paidAmount: number;
}

export interface PurchasePageDto {
  rows?: PurchaseDto[];
  page?: number;
  size?: number;
  totalRows?: number;
  totalPages?: number;
  filteredTotals?: {
    rows?: number;
    total?: number;
    paid?: number;
    balance?: number;
  };
  metrics?: PurchaseMetrics;
  suppliers?: string[];
}

export interface NoteLineDto {
  id?: number | null;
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

export interface DebitNoteDto {
  id?: number;
  debitNoteNo?: string;
  noteDate?: string;
  originalBillNo?: string;
  supplierId?: number | null;
  supplierName?: string;
  supplierGstin?: string;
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
  lines?: NoteLineDto[];
}

export interface Supplier360Supplier {
  id: number;
  code?: string;
  name?: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  gstin?: string;
  address?: string;
  openingBalance?: number;
  active?: boolean;
  rowVersion?: number;
}

export interface Supplier360PurchaseRow {
  id: number;
  invoiceNo?: string;
  invoiceDate?: string;
  totalAmount?: number;
  paidAmount?: number;
  outstanding?: number;
  paymentStatus?: string;
  documentStatus?: string;
  warehouseName?: string;
}

export interface Supplier360PaymentRow {
  id: number;
  paymentDate?: string;
  referenceNo?: string;
  paymentMode?: string;
  amount?: number;
  invoiceNo?: string;
  notes?: string;
}

export interface Supplier360Summary {
  supplier?: Supplier360Supplier;
  outstandingPayable?: number;
  purchaseCount?: number;
  totalPurchases?: number;
  lastPaymentAmount?: number;
  lastPaymentDate?: string;
  recentPurchases?: Supplier360PurchaseRow[];
  recentPayments?: Supplier360PaymentRow[];
}

export interface Supplier360ContactRow {
  id: number;
  partyId: number;
  name?: string;
  designation?: string;
  department?: string;
  mobile?: string;
  email?: string;
  primary?: boolean;
  emailRecipient?: boolean;
  whatsappRecipient?: boolean;
  notes?: string;
  rowVersion?: number;
}

export interface Supplier360NoteRow {
  id: number;
  partyId: number;
  note?: string;
  createdBy?: string;
  createdAt?: string;
  updatedBy?: string;
  updatedAt?: string;
  rowVersion?: number;
}

export function purchaseDueAmount(row: PurchaseDto): number {
  return Math.max(0, Number(row.totalAmount ?? 0) - Number(row.paidAmount ?? 0));
}
