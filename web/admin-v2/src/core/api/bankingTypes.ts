/**
 * Exact Spring Boot DTO contracts for Bank Statement, BRS, Smart Rules,
 * Bank/Expense Entry, Purchase Recon, Recon Supplier, and GSTR-2B (Jasvi-Desktop v12.0.24).
 */

export interface BankBatchDto {
  id: number;
  statementReference?: string;
  bankName?: string;
  bankAccount?: string;
  accountHolder?: string;
  statementFrom?: string;
  statementTo?: string;
  currency?: string;
  transactionCount?: number;
  totalDebit?: number;
  totalCredit?: number;
  reconciledCount?: number;
  reconciliationPercent?: number;
  status?: string;
  sourceFileName?: string;
  importedAt?: string;
}

export interface BankBatchPageDto {
  rows: BankBatchDto[];
  page: number;
  size: number;
  totalRows: number;
  totalPages: number;
}

export interface BankAllocationDto {
  allocationId?: number;
  targetType?: string;
  targetId?: number;
  documentNo?: string;
  allocatedAmount?: number;
  roundingAdjustment?: number;
  paymentRecordId?: number;
  paymentReference?: string;
  financeEntryId?: number;
}

export interface BankTransactionDto {
  id: number;
  importId?: number;
  statementReference?: string;
  sourceRowNumber?: number;
  transactionTimestamp?: string;
  transactionDate?: string;
  valueDate?: string;
  description?: string;
  reference?: string;
  debit?: number;
  credit?: number;
  balance?: number;
  status?: string;
  suggestedMatchType?: string;
  suggestedMatchId?: number | null;
  suggestedConfidence?: number;
  matchLink?: string;
  financeEntryId?: number | null;
  financeVoucherNo?: string;
  linkedTargetType?: string;
  linkedTargetId?: number | null;
  linkedDocumentNo?: string;
  linkedAllocations?: BankAllocationDto[];
  rowVersion?: number;
  channel?: string;
  notes?: string;
}

export interface BankTransactionPageDto {
  rows: BankTransactionDto[];
  page: number;
  size: number;
  totalRows: number;
  totalPages: number;
}

export interface BankMetricsDto {
  total?: number;
  unmatched?: number;
  suggested?: number;
  matched?: number;
  expenses?: number;
  ignored?: number;
  review?: number;
  totalCredits?: number;
  totalDebits?: number;
  reconciled?: number;
  reconciledPercent?: number;
  batchStatus?: string;
  openingBalance?: number;
  bankClosingBalance?: number;
  calculatedClosingBalance?: number;
  balanceVariance?: number;
  balanceVerified?: boolean;
}

export interface BrsLineItemDto {
  id: number;
  statementReference?: string;
  transactionDate?: string;
  reference?: string;
  description?: string;
  status?: string;
  debit?: number;
  credit?: number;
}

export interface BrsSummaryDto {
  scopeLabel?: string;
  bankName?: string;
  bankAccount?: string;
  periodFrom?: string;
  periodTo?: string;
  asOfDate?: string;
  openingBalance?: number;
  statementClosingBalance?: number;
  totalCredits?: number;
  totalDebits?: number;
  calculatedClosingBalance?: number;
  balanceVariance?: number;
  matchedCredits?: number;
  matchedDebits?: number;
  expenseDebits?: number;
  ignoredCredits?: number;
  ignoredDebits?: number;
  pendingCredits?: number;
  pendingDebits?: number;
  impliedBooksBalance?: number;
  netReconciliationDiff?: number;
  totalCount?: number;
  reconciledCount?: number;
  pendingCount?: number;
  unclearedCredits?: BrsLineItemDto[];
  unclearedDebits?: BrsLineItemDto[];
  glAccountCode?: string;
  glLedgerBalance?: number;
  glVsStatementDiff?: number;
}

export interface BankCandidateDto {
  type: string;
  id: number;
  documentNo?: string;
  partyName?: string;
  documentDate?: string;
  totalAmount?: number;
  paidAmount?: number;
  outstanding?: number;
  confidence?: number;
  matchReason?: string;
  taxableAmount?: number;
  suggestedTdsAmount?: number;
  suggestedTdsLabel?: string;
  suggestedRounding?: number;
  splitAllocations?: { targetType: string; targetId: number; amount: number }[];
}

export interface BankRuleDto {
  id?: number;
  ruleName: string;
  matchField?: string;
  matchOperator?: string;
  matchPattern: string;
  direction?: string;
  actionType: string;
  targetCategory?: string;
  targetAccountName?: string;
  targetPaymentMode?: string;
  targetNotes?: string;
  executionMode?: string;
  priority?: number;
  active?: boolean;
  hitCount?: number;
  lastMatchedAt?: string;
  createdBy?: string;
  createdAt?: string;
  updatedAt?: string;
  minAmount?: number | null;
  maxAmount?: number | null;
  channelFilter?: string;
  bankAccountFilter?: string;
  targetPartyId?: number | null;
  targetContraAccount?: string;
}

export interface BankSourceDto {
  fileName?: string;
  fingerprint?: string;
  csvContent?: string;
}

export interface BankContinuityCheckResult {
  hasPriorBatch?: boolean;
  priorBatchId?: number;
  priorBatchRef?: string;
  priorFrom?: string;
  priorTo?: string;
  priorClosingBalance?: number;
  gapDays?: number;
  overlapDetected?: boolean;
  balanceMismatch?: boolean;
  balanceDifference?: number;
  severity?: string;
  warnings?: string[];
}

export interface BankImportResultDto {
  batch?: BankBatchDto;
  importedRows?: number;
  duplicateRows?: number;
  alreadyImported?: boolean;
}

export interface BankLinkageItemDto {
  statementTransactionId?: number;
  statementReference?: string;
  bankName?: string;
  bankAccount?: string;
  transactionDate?: string;
  originalReference?: string;
  debitAmount?: number;
  creditAmount?: number;
  financeEntryId?: number;
  financeVoucherNo?: string;
  financeVoucherType?: string;
  targetType?: string;
  targetId?: number;
  documentNo?: string;
  paymentRecordId?: number;
  paymentReference?: string;
  settledBy?: string;
  allocatedAmount?: number;
  status?: string;
}

export interface BankDocumentLinkageDto {
  linked?: boolean;
  queryType?: string;
  queryRef?: string;
  linkages?: BankLinkageItemDto[];
}

export interface BankRulePreviewMatchDto {
  transactionId?: number;
  transactionDate?: string;
  description?: string;
  reference?: string;
  amount?: number;
  direction?: string;
  matchedRuleName?: string;
  actionType?: string;
  targetSummary?: string;
  executionMode?: string;
}

export interface BankRulePreviewResult {
  enabled?: boolean;
  totalOpenRows?: number;
  matchedRows?: number;
  matchedTotalAmount?: number;
  matches?: BankRulePreviewMatchDto[];
}

export interface BankRuleSuggestionDto {
  suggestedName?: string;
  matchPattern?: string;
  direction?: string;
  actionType?: string;
  targetCategory?: string;
  targetAccountName?: string;
  historyCount?: number;
  totalAmount?: number;
}

export interface BankAutoMatchSuggestionDto {
  tx: BankTransactionDto;
  kind?: string;
  candidate?: BankCandidateDto;
  ruleId?: number;
  ruleName?: string;
  ruleActionType?: string;
  ruleTargetCategory?: string;
  ruleTargetAccountName?: string;
  ruleTargetPaymentMode?: string;
  ruleTargetNotes?: string;
  ruleTargetPartyId?: number;
  contraAccountName?: string;
  contraPairTxId?: number;
  varianceAmount?: number;
  reasonSummary?: string;
  confidence?: number;
  autoSelectable?: boolean;
}

export interface BankAutoMatchPreviewDto {
  scannedOpenCount?: number;
  eligibleCount?: number;
  eligibleTotalAmount?: number;
  suggestions?: BankAutoMatchSuggestionDto[];
}

export interface BankRulePartyOptionDto {
  id: number;
  name: string;
  partyType?: string;
}

export interface BankGlMappingDto {
  id?: number;
  bankAccountKey: string;
  bankName?: string;
  accountNumber?: string;
  glAccountCode?: string;
  glAccountName?: string;
  currentBalance?: number;
}

export interface BankAuditDto {
  id: number;
  eventType?: string;
  detail?: string;
  previousStatus?: string;
  newStatus?: string;
  performedBy?: string;
  createdAt?: string;
}

export interface FinanceEntryDto {
  id?: number;
  voucherNo?: string;
  voucherType?: string;
  voucherDate?: string;
  partyId?: number | null;
  category?: string;
  referenceNo?: string;
  amount?: number;
  paymentMode?: string;
  notes?: string;
  accountName?: string;
  billPath?: string;
  reconciled?: boolean;
  statementTransactionId?: number | null;
  statementReference?: string;
  linkedTargetType?: string;
  linkedTargetId?: number | null;
  linkedDocumentNo?: string;
  rowVersion?: number;
}

export interface FinanceEntryPageDto {
  rows: FinanceEntryDto[];
  page: number;
  size: number;
  totalRows: number;
  totalPages: number;
}

export interface FinanceMetricsDto {
  bankBalance?: number;
  credits?: number;
  debits?: number;
  bankEntries?: number;
  depositCount?: number;
  withdrawalCount?: number;
  expenseMonth?: number;
  expenseYear?: number;
  expenseEntries?: number;
  topExpenseCategory?: string;
  topExpenseAmount?: number;
  pendingReconcile?: number;
  pendingReconcileAmount?: number;
}

export interface BankLinkDto {
  allocationId?: number;
  statementTransactionId?: number;
  bankTransactionDate?: string;
  bankReference?: string;
  allocatedAmount?: number;
  financeEntryId?: number;
  financeVoucherNo?: string;
  createdAt?: string;
}

export interface PurchaseReconSupplierDto {
  id?: number;
  reference?: string;
  legalName: string;
  gstin?: string;
  pan?: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  notes?: string;
  status?: string;
  source?: string;
  reconCount?: number;
  rowVersion?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface PurchaseReconDto {
  id?: number;
  reference?: string;
  supplierId?: number | null;
  supplierReference?: string;
  supplierName?: string;
  supplierGstin?: string;
  supplierInvoiceNo?: string;
  invoiceDate?: string;
  financialYear?: string;
  taxableValue?: number;
  cgst?: number;
  sgst?: number;
  igst?: number;
  otherAdjustment?: number;
  invoiceValue?: number;
  linkedAmount?: number;
  balance?: number;
  taxDifference?: number;
  taxReviewRequired?: boolean;
  status?: string;
  source?: string;
  notes?: string;
  importBatchId?: number | null;
  sourceSheet?: string;
  sourceRow?: number | null;
  rowVersion?: number;
  createdAt?: string;
  updatedAt?: string;
  bankLinks?: BankLinkDto[];
}

export interface PurchaseReconPageDto {
  rows: PurchaseReconDto[];
  page: number;
  size: number;
  totalRows: number;
  totalPages: number;
}

export interface PurchaseReconMetricsDto {
  total?: number;
  open?: number;
  partial?: number;
  reconciled?: number;
  review?: number;
  invoiceValue?: number;
  linkedValue?: number;
  outstandingValue?: number;
}

export interface Gstr2bRecordDto {
  id: number;
  returnPeriod?: string;
  supplierGstin?: string;
  supplierTradeName?: string;
  invoiceNumber?: string;
  invoiceDate?: string;
  taxableValue?: number;
  igstAmount?: number;
  cgstAmount?: number;
  sgstAmount?: number;
  itcEligibility?: string;
  matchStatus?: string;
  varianceAmount?: number;
  actionTaken?: string;
}

export interface Gstr2bMetricsDto {
  totalRecords?: number;
  matchedCount?: number;
  valueDiffCount?: number;
  missingIn2bCount?: number;
  missingInBooksCount?: number;
  eligibleItcAmount?: number;
  itcAtRiskAmount?: number;
}

export interface Gstr3bSummaryDto {
  returnPeriod?: string;
  outwardTaxable?: number;
  outwardIgst?: number;
  outwardCgst?: number;
  outwardSgst?: number;
  itcAvailableIgst?: number;
  itcAvailableCgst?: number;
  itcAvailableSgst?: number;
  netPayableIgst?: number;
  netPayableCgst?: number;
  netPayableSgst?: number;
  totalNetCashPayable?: number;
  rcmTaxable?: number;
  rcmTax?: number;
  itcReversedIgst?: number;
  itcReversedCgst?: number;
  itcReversedSgst?: number;
  itcSetOffIgst?: number;
  itcSetOffCgst?: number;
  itcSetOffSgst?: number;
}
