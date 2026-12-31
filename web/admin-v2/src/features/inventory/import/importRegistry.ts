import type { IconKey, SemanticTone } from '../../../core/ui/iconRegistry';

export type ImportModuleKey =
  | 'items'
  | 'customers'
  | 'suppliers'
  | 'masters'
  | 'sales'
  | 'purchases'
  | 'purchase_recon'
  | 'bank_statement';

export type ImportMode = 'UPDATE_NON_BLANK' | 'SKIP_EXISTING' | 'UPDATE_EXISTING';

export type ImportFieldDataType = 'Date' | 'Number' | 'Boolean' | 'Email' | 'Phone' | 'Text';

export interface ImportModuleDef {
  key: ImportModuleKey;
  label: string;
  desktopName: string;
  desc: string;
  icon: IconKey;
  tone: SemanticTone;
  targetView: string;
  fields: readonly string[];
  requiredFields: readonly string[];
  guidance: string;
  exampleRow: readonly string[];
}

export const IMPORT_MODE_OPTIONS: ReadonlyArray<{ value: ImportMode; label: string }> = [
  { value: 'UPDATE_NON_BLANK', label: 'Update non-blank fields (recommended)' },
  { value: 'SKIP_EXISTING', label: 'Skip existing records (create new only)' },
  { value: 'UPDATE_EXISTING', label: 'Update existing records (overwrite mapped)' },
];

const ITEM_FIELDS = [
  'item_code', 'description', 'category', 'brand', 'material', 'size', 'unit', 'hsn', 'gst',
  'discount_percent', 'purchase_price', 'selling_price', 'remarks', 'opening_stock', 'minimum_stock',
  'location', 'is_active',
] as const;

const PARTY_FIELDS = [
  'party_code', 'gstin', 'name', 'contact_person', 'phone', 'email', 'address', 'opening_balance', 'is_active',
] as const;

const DOCUMENT_FIELDS = [
  'invoice_no', 'invoice_date', 'party_code', 'item_code', 'quantity', 'rate', 'gst_percent', 'gst_type',
  'payment_terms', 'paid_amount', 'remarks',
  'charge_1_type', 'charge_1_amount', 'charge_1_taxable', 'charge_1_gst_percent',
  'charge_2_type', 'charge_2_amount', 'charge_2_taxable', 'charge_2_gst_percent',
  'additional_charges', 'attachment_files',
] as const;

const MASTER_FIELDS = [
  'category_code', 'category_name', 'category_description', 'value_code', 'value', 'value_description', 'display_order', 'is_active',
] as const;

const PURCHASE_RECON_FIELDS = [
  'supplier_name', 'supplier_gstin', 'supplier_invoice_no', 'invoice_date', 'taxable_value', 'cgst', 'sgst', 'igst', 'invoice_value',
] as const;

const BANK_STATEMENT_FIELDS = [
  'transaction_date', 'value_date', 'description', 'reference', 'debit', 'credit', 'amount', 'direction', 'balance',
] as const;

/** Mirror of Desktop ImportModuleRegistry.java (8 modules) + server TemplateExportService compatibility. */
export const IMPORT_MODULES: readonly ImportModuleDef[] = [
  {
    key: 'items',
    label: 'Item Master',
    desktopName: 'Item Master',
    desc: 'Import product items, stock information, pricing and tax details.',
    icon: 'item',
    tone: 'indigo',
    targetView: 'items',
    fields: ITEM_FIELDS,
    requiredFields: ['item_code', 'description', 'unit', 'hsn', 'remarks'],
    guidance: 'item_code identifies the item to create, update or skip. Opening stock is preserved on existing items. Active defaults to true when omitted.',
    exampleRow: ['ITEM-0001', 'MS Round Pipe', 'Pipe', 'Jasvi', 'Mild Steel', '25 mm', 'Nos', '73063000', '18', '0', '1200', '1500', 'Sample item', '0', '10', 'Main Warehouse', 'true'],
  },
  {
    key: 'customers',
    label: 'Customers / CRM',
    desktopName: 'Customers/CRM',
    desc: 'Import customer and CRM information with contact details.',
    icon: 'customer',
    tone: 'info',
    targetView: 'customers',
    fields: PARTY_FIELDS,
    requiredFields: ['party_code', 'name'],
    guidance: 'party_code identifies the customer record. Name is required to prevent incomplete master entries.',
    exampleRow: ['CUS-0001', '24ANXPD3352N1ZK', 'ABC Enterprises', 'Ravi Patel', '9876543210', 'accounts@abc.example', 'Ahmedabad, Gujarat', '0', 'true'],
  },
  {
    key: 'suppliers',
    label: 'Suppliers / HRM',
    desktopName: 'Suppliers/HRM',
    desc: 'Import supplier and vendor information and contact details.',
    icon: 'supplier',
    tone: 'orange',
    targetView: 'suppliers',
    fields: PARTY_FIELDS,
    requiredFields: ['party_code', 'name', 'email'],
    guidance: 'party_code identifies the supplier record. Name and email are strictly required for suppliers.',
    exampleRow: ['SUP-0001', '24BBBBB2222B1Z4', 'Steel Supplier Ltd', 'Amit Shah', '9876500001', 'orders@supplier.example', 'Rajkot, Gujarat', '0', 'true'],
  },
  {
    key: 'masters',
    label: 'Master Categories & Values',
    desktopName: 'Master Categories and Values',
    desc: 'Import master categories, units, brands and reference data.',
    icon: 'folder',
    tone: 'teal',
    targetView: 'masters',
    fields: MASTER_FIELDS,
    requiredFields: ['category_code', 'category_name', 'value_code', 'value'],
    guidance: 'category_code + value_code identify a reusable master lookup value.',
    exampleRow: ['UNIT', 'Unit', 'Units of measure', 'UNT001', 'Nos', 'Number of items', '1', 'true'],
  },
  {
    key: 'sales',
    label: 'Sales',
    desktopName: 'Sales',
    desc: 'Import sales invoices, orders and related transaction data.',
    icon: 'sales',
    tone: 'primary',
    targetView: 'sales',
    fields: DOCUMENT_FIELDS,
    requiredFields: ['invoice_no', 'invoice_date', 'party_code', 'item_code', 'quantity', 'rate'],
    guidance: 'invoice_no groups all item rows into one sales invoice; existing posted invoices are protected.',
    exampleRow: ['SAL-0001', '2026-07-28', 'CUS-0001', 'ITEM-0001', '2', '1500', '18', 'GST', '15 Days', '0', 'Sample sales invoice', 'Freight', '250', 'true', '18', 'Packing', '100', 'false', '0', '', ''],
  },
  {
    key: 'purchases',
    label: 'Purchases',
    desktopName: 'Purchases',
    desc: 'Import purchase invoices, bills and related transaction data.',
    icon: 'purchase',
    tone: 'warning',
    targetView: 'purchases',
    fields: DOCUMENT_FIELDS,
    requiredFields: ['invoice_no', 'invoice_date', 'party_code', 'item_code', 'quantity', 'rate'],
    guidance: 'invoice_no groups all item rows into one purchase bill; existing posted bills are protected.',
    exampleRow: ['PUR-0001', '2026-07-28', 'SUP-0001', 'ITEM-0001', '10', '1200', '18', 'GST', '15 Days', '0', 'Sample purchase bill', 'Freight', '250', 'true', '18', 'Packing', '100', 'false', '0', '', ''],
  },
  {
    key: 'purchase_recon',
    label: 'Purchase Recon',
    desktopName: 'Purchase Recon',
    desc: 'Import reconciliation invoices across all matching sheets and auto-create missing Recon Suppliers.',
    icon: 'reconcile',
    tone: 'success',
    targetView: 'purchase-recon',
    fields: PURCHASE_RECON_FIELDS,
    requiredFields: ['supplier_name', 'supplier_invoice_no', 'invoice_date', 'invoice_value'],
    guidance: 'Recon Supplier is matched by GSTIN first, then normalized name; all matching worksheets in the workbook are scanned.',
    exampleRow: ['Shree Ram Engineering Works', '24APCPJ0791E1Z9', '25/26/61', '2026-07-28', '10620.00', '955.80', '955.80', '0.00', '12532.00'],
  },
  {
    key: 'bank_statement',
    label: 'Bank Statement',
    desktopName: 'Bank Statement',
    desc: 'Import bank statements (.xlsx, .xls, .csv) for reconciliation and transaction matching.',
    icon: 'bank',
    tone: 'purple',
    targetView: 'bank-statement',
    fields: BANK_STATEMENT_FIELDS,
    requiredFields: ['transaction_date', 'description'],
    guidance: 'Provide either Debit/Credit columns or Amount + Direction (DR/CR). SHA-256 fingerprint protects against duplicate imports.',
    exampleRow: ['2026-07-28', '2026-07-28', 'NEFT-INWARD-CUSTOMER-SETTLEMENT', 'UTR9928374829', '0.00', '50000.00', '50000.00', 'CR', '150000.00'],
  },
];

export function getImportModule(key: string): ImportModuleDef {
  return IMPORT_MODULES.find((m) => m.key === key) ?? (IMPORT_MODULES[0] as ImportModuleDef);
}

export function fieldDataType(field: string): ImportFieldDataType {
  switch (field) {
    case 'invoice_date':
    case 'transaction_date':
    case 'value_date':
      return 'Date';
    case 'quantity':
    case 'rate':
    case 'gst':
    case 'gst_percent':
    case 'discount_percent':
    case 'purchase_price':
    case 'selling_price':
    case 'opening_stock':
    case 'minimum_stock':
    case 'opening_balance':
    case 'paid_amount':
    case 'charge_1_amount':
    case 'charge_1_gst_percent':
    case 'charge_2_amount':
    case 'charge_2_gst_percent':
    case 'display_order':
    case 'taxable_value':
    case 'cgst':
    case 'sgst':
    case 'igst':
    case 'invoice_value':
    case 'debit':
    case 'credit':
    case 'amount':
    case 'balance':
      return 'Number';
    case 'is_active':
    case 'charge_1_taxable':
    case 'charge_2_taxable':
      return 'Boolean';
    case 'email':
      return 'Email';
    case 'phone':
      return 'Phone';
    default:
      return 'Text';
  }
}

export function humanizeField(field: string): string {
  if (!field) return '';
  return field
    .split('_')
    .filter(Boolean)
    .map((word) => {
      const lower = word.toLowerCase();
      if (['gst', 'gstin', 'hsn', 'cgst', 'sgst', 'igst'].includes(lower)) return lower.toUpperCase();
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ');
}

export function normalizeHeader(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Combined alias rules from Desktop ImportMappingSupport.java, SpreadsheetLayoutDetector.java & server TemplateExportService.java. */
export function areKnownAliases(normalizedField: string, normalizedHeader: string): boolean {
  switch (normalizedField) {
    case 'itemcode':
      return ['sku', 'productcode', 'itemno', 'itemnumber', 'code'].includes(normalizedHeader);
    case 'hsn':
      return ['hsncode', 'hsnsac', 'hsnsaccode', 'sac', 'saccode'].includes(normalizedHeader);
    case 'purchaseprice':
      return ['purchaserate', 'costprice', 'buyingprice', 'purchasecost'].includes(normalizedHeader);
    case 'sellingprice':
      return ['salerate', 'sellingrate', 'mrp', 'price', 'salesprice', 'unitprice'].includes(normalizedHeader);
    case 'minimumstock':
      return ['minstock', 'reorderlevel', 'minqty', 'reorderqty'].includes(normalizedHeader);
    case 'openingstock':
      return ['opstock', 'initialstock', 'openingqty', 'stock'].includes(normalizedHeader);
    case 'discountpercent':
      return ['discount', 'disc', 'discpercent', 'discountrate'].includes(normalizedHeader);
    case 'gst':
      return ['gstpercent', 'gstrate', 'tax', 'taxpercent', 'taxrate'].includes(normalizedHeader);
    case 'gstpercent':
      return ['gst', 'gstrate', 'tax', 'taxpercent', 'taxrate'].includes(normalizedHeader);
    case 'partycode':
      return ['customercode', 'suppliercode', 'partyid', 'vendorcode'].includes(normalizedHeader);
    case 'name':
      return ['customer', 'supplier', 'customername', 'suppliername', 'partyname', 'vendorname'].includes(normalizedHeader);
    case 'description':
      return ['itemname', 'itemdescription', 'name', 'narration', 'particulars', 'details'].includes(normalizedHeader);
    case 'remarks':
      return ['note', 'notes', 'comment', 'comments', 'itemremarks', 'remark'].includes(normalizedHeader);
    case 'invoiceno':
      return ['invoice', 'billno', 'documentno', 'invoicenumber', 'saleno', 'purchaseno', 'invno'].includes(normalizedHeader);
    case 'invoicedate':
      return ['billdate', 'documentdate', 'date', 'invdate'].includes(normalizedHeader);
    case 'suppliername':
      return ['tradelegalname', 'tradename', 'legalname', 'supplier', 'suppliername'].includes(normalizedHeader);
    case 'suppliergstin':
      return ['gstinofsupplier', 'suppliergstin', 'gstin'].includes(normalizedHeader);
    case 'supplierinvoiceno':
      return ['invoicenumber', 'invoiceno', 'billno', 'supplierinvoiceno'].includes(normalizedHeader);
    case 'taxablevalue':
      return ['taxablevalue', 'taxableamount'].includes(normalizedHeader);
    case 'cgst':
      return ['centraltax', 'cgst', 'cgstamount'].includes(normalizedHeader);
    case 'sgst':
      return ['stateuttax', 'statetax', 'sgst', 'sgstamount'].includes(normalizedHeader);
    case 'igst':
      return ['integratedtax', 'igst', 'igstamount'].includes(normalizedHeader);
    case 'invoicevalue':
      return ['invoicevalue', 'invoicetotal', 'totalinvoicevalue'].includes(normalizedHeader);
    case 'isactive':
      return ['active', 'status'].includes(normalizedHeader);
    case 'transactiondate':
      return ['transactiondate', 'date', 'txndate', 'paymentdate', 'postingdate'].includes(normalizedHeader);
    case 'valuedate':
      return ['valuedate', 'valdate'].includes(normalizedHeader);
    case 'reference':
      return ['chqrefno', 'referenceno', 'utr', 'chequeno', 'refno', 'chqno'].includes(normalizedHeader);
    case 'debit':
      return ['debit', 'debitamount', 'withdrawal', 'withdrawalamt', 'dr'].includes(normalizedHeader);
    case 'credit':
      return ['credit', 'creditamount', 'deposit', 'depositamt', 'cr'].includes(normalizedHeader);
    case 'amount':
      return ['amount', 'txnamount'].includes(normalizedHeader);
    case 'direction':
      return ['drcr', 'debitcredit', 'type', 'crdr'].includes(normalizedHeader);
    case 'balance':
      return ['balance', 'closingbalance', 'runningbalance'].includes(normalizedHeader);
    case 'charge1type':
      return ['charge1', 'charge1name', 'additionalcharge1'].includes(normalizedHeader);
    case 'charge1amount':
      return ['charge1value', 'additionalcharge1amount'].includes(normalizedHeader);
    case 'charge1taxable':
      return ['charge1istaxable', 'charge1tax'].includes(normalizedHeader);
    case 'charge1gstpercent':
      return ['charge1gst', 'charge1gstrate'].includes(normalizedHeader);
    case 'charge2type':
      return ['charge2', 'charge2name', 'additionalcharge2'].includes(normalizedHeader);
    case 'charge2amount':
      return ['charge2value', 'additionalcharge2amount'].includes(normalizedHeader);
    case 'charge2taxable':
      return ['charge2istaxable', 'charge2tax'].includes(normalizedHeader);
    case 'charge2gstpercent':
      return ['charge2gst', 'charge2gstrate'].includes(normalizedHeader);
    case 'attachmentfiles':
      return ['attachment', 'documentfile', 'attachmentpath', 'attachmentfile', 'attachmentfiles'].includes(normalizedHeader);
    default:
      return false;
  }
}

/**
 * Two-pass auto-mapping (prevents weaker aliases from shadowing exact matches):
 * Pass 1: exact normalized matches (e.g. `description` claims `description`, not `name`).
 * Pass 2: alias matches on remaining unclaimed columns.
 */
export function autoMapColumns(domainFields: readonly string[], headers: readonly string[]): Record<string, string> {
  const result: Record<string, string> = {};
  const normalizedHeaders = headers.map((raw) => ({ raw, norm: normalizeHeader(raw) }));
  const claimedHeaders = new Set<string>();

  // Pass 1: exact matches
  for (const field of domainFields) {
    const nf = normalizeHeader(field);
    const exact = normalizedHeaders.find((h) => !claimedHeaders.has(h.raw) && h.norm === nf);
    if (exact) {
      result[field] = exact.raw;
      claimedHeaders.add(exact.raw);
    }
  }

  // Pass 2: alias matches for remaining unmapped fields
  for (const field of domainFields) {
    if (result[field]) continue;
    const nf = normalizeHeader(field);
    const alias = normalizedHeaders.find((h) => !claimedHeaders.has(h.raw) && areKnownAliases(nf, h.norm));
    if (alias) {
      result[field] = alias.raw;
      claimedHeaders.add(alias.raw);
    }
  }

  return result;
}

export function getMappedValue(
  row: Record<string, string>,
  mapping: Record<string, string>,
  field: string
): string {
  const header = mapping[field];
  if (!header) return '';
  return (row[header] ?? '').trim();
}

const BANK_LAYOUT_PREFIX = 'jasvi.import.bankLayout.';

export function saveBankColumnLayout(bankAccount: string, ext: string, mapping: Record<string, string>): void {
  if (!bankAccount) return;
  try {
    localStorage.setItem(`${BANK_LAYOUT_PREFIX}${bankAccount}.${ext.toLowerCase()}`, JSON.stringify(mapping));
  } catch {
    // localStorage quota or disabled storage is non-fatal
  }
}

export function loadBankColumnLayout(bankAccount: string, ext: string): Record<string, string> | null {
  if (!bankAccount) return null;
  try {
    const raw = localStorage.getItem(`${BANK_LAYOUT_PREFIX}${bankAccount}.${ext.toLowerCase()}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, string>)
      : null;
  } catch {
    return null;
  }
}
