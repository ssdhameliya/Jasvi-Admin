/**
 * Exact Spring Boot DTO contracts for Finance, GL, Day Book, Cost Centres,
 * Financial Statements, Aging Analysis, and Settlements (Jasvi-Desktop v12.0.24).
 */

export interface JournalLineDto {
  id?: number;
  accountId?: number;
  accountCode?: string;
  accountName?: string;
  lineNumber?: number;
  debitAmount?: number;
  creditAmount?: number;
  partyId?: number | null;
  lineNarration?: string;
  costCenter?: string;
}

export interface JournalEntryDto {
  id: number;
  entryNumber?: string;
  entryDate?: string;
  entryType?: string;
  referenceType?: string;
  referenceId?: number | null;
  referenceNo?: string;
  narration?: string;
  totalDebit?: number;
  totalCredit?: number;
  status?: string;
  postedBy?: string;
  postedAt?: string;
  rowVersion?: number;
  lines?: JournalLineDto[];
}

export interface PagedJournalResponse {
  rows: JournalEntryDto[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

export interface AccountDto {
  id?: number;
  accountCode: string;
  accountName: string;
  accountType: string;
  accountSubtype?: string;
  parentId?: number | null;
  currency?: string;
  openingBalance?: number;
  currentBalance?: number;
  isActive?: boolean;
  isSystem?: boolean;
  rowVersion?: number;
}

export interface AccountLedgerLineDto {
  journalEntryId?: number;
  entryNumber?: string;
  entryDate?: string;
  entryType?: string;
  referenceType?: string;
  referenceId?: number | null;
  referenceNo?: string;
  narration?: string;
  lineNarration?: string;
  debitAmount?: number;
  creditAmount?: number;
  runningBalance?: number;
  balanceType?: string;
  status?: string;
  postedBy?: string;
}

export interface AccountLedgerResponse {
  account?: AccountDto;
  fromDate?: string;
  toDate?: string;
  openingBalance?: number;
  totalDebit?: number;
  totalCredit?: number;
  closingBalance?: number;
  closingBalanceType?: string;
  entries?: AccountLedgerLineDto[];
}

export interface TrialBalanceItemDto {
  accountCode: string;
  accountName: string;
  accountType?: string;
  openingBalance?: number;
  debitAmount?: number;
  creditAmount?: number;
  closingBalance?: number;
}

export interface GlPnlLine {
  accountCode: string;
  accountName: string;
  subtype?: string;
  amount?: number;
}

export interface GlProfitAndLossResponse {
  fromDate?: string;
  toDate?: string;
  revenueLines?: GlPnlLine[];
  directExpenseLines?: GlPnlLine[];
  indirectExpenseLines?: GlPnlLine[];
  totalRevenue?: number;
  totalDirectExpense?: number;
  grossProfit?: number;
  grossMarginPercent?: number;
  totalIndirectExpense?: number;
  netProfit?: number;
  netMarginPercent?: number;
}

export interface GlBsLine {
  accountCode: string;
  accountName: string;
  subtype?: string;
  balance?: number;
}

export interface GlBalanceSheetResponse {
  asOfDate?: string;
  assetLines?: GlBsLine[];
  liabilityLines?: GlBsLine[];
  equityLines?: GlBsLine[];
  totalAssets?: number;
  totalLiabilities?: number;
  totalEquity?: number;
  currentPeriodNetProfit?: number;
  totalLiabilitiesAndEquity?: number;
  balanced?: boolean;
  difference?: number;
}

export interface DayBookRowDto {
  entryId: number;
  entryNumber?: string;
  entryDate?: string;
  entryType?: string;
  referenceType?: string;
  referenceId?: number | null;
  referenceNo?: string;
  partyName?: string;
  costCenters?: string;
  narration?: string;
  totalDebit?: number;
  totalCredit?: number;
  status?: string;
  postedBy?: string;
}

export interface DayBookResponseDto {
  entries: DayBookRowDto[];
  voucherCount: number;
  totalDebit: number;
  totalCredit: number;
}

export interface CostCenterSummaryDto {
  costCenterCode: string;
  costCenterName?: string;
  category?: string;
  voucherCount?: number;
  revenue?: number;
  expense?: number;
  netProfit?: number;
  budgetAmount?: number;
  varianceAmount?: number;
}

export interface PeriodLockDto {
  lockedUntil?: string;
  lockedBy?: string;
  updatedAt?: string;
  active?: boolean;
}

export interface ReconciliationControlRow {
  area?: string;
  accountCode?: string;
  accountName?: string;
  glBalance?: number;
  subledgerBalance?: number;
  variance?: number;
  status?: string;
}

export interface UnpostedDocRow {
  docType?: string;
  docId?: number;
  docNo?: string;
  date?: string;
  amount?: number;
  status?: string;
}

export interface ReconciliationHealthCheckDto {
  healthy?: boolean;
  mismatchCount?: number;
  unpostedCount?: number;
  pendingApprovalsCount?: number;
  unmatchedBankCount?: number;
  draftJournalCount?: number;
  uncostedSaleLinesCount?: number;
  varianceNotes?: string[];
  controls?: ReconciliationControlRow[];
  unpostedDocuments?: UnpostedDocRow[];
}

export interface ThreeTierStatementDto {
  fromDate?: string;
  toDate?: string;
  engineMode?: string;
  trading?: {
    grossSales?: number;
    salesReturns?: number;
    netSales?: number;
    openingStock?: number;
    grossPurchases?: number;
    purchaseReturns?: number;
    netPurchases?: number;
    directExpenses?: number;
    closingStock?: number;
    costOfGoodsSold?: number;
    grossProfit?: number;
    grossMarginPct?: number;
    lines?: { label?: string; amount?: number; category?: string }[];
  };
  pnl?: {
    totalRevenue?: number;
    costOfGoodsSold?: number;
    grossProfit?: number;
    operatingExpenses?: number;
    netProfit?: number;
    revenueAccounts?: { accountCode?: string; accountName?: string; subtype?: string; amount?: number }[];
    cogsAccounts?: { accountCode?: string; accountName?: string; subtype?: string; amount?: number }[];
    expenseAccounts?: { accountCode?: string; accountName?: string; subtype?: string; amount?: number }[];
  };
  balanceSheet?: {
    totalAssets?: number;
    totalLiabilities?: number;
    totalEquity?: number;
    currentAssets?: { accountCode?: string; accountName?: string; accountGroup?: string; subtype?: string; amount?: number; balance?: number }[];
    nonCurrentAssets?: { accountCode?: string; accountName?: string; accountGroup?: string; subtype?: string; amount?: number; balance?: number }[];
    currentLiabilities?: { accountCode?: string; accountName?: string; accountGroup?: string; subtype?: string; amount?: number; balance?: number }[];
    nonCurrentLiabilities?: { accountCode?: string; accountName?: string; accountGroup?: string; subtype?: string; amount?: number; balance?: number }[];
    equityAccounts?: { accountCode?: string; accountName?: string; accountGroup?: string; subtype?: string; amount?: number; balance?: number }[];
  };
  ratios?: {
    grossMarginPct?: number;
    netMarginPct?: number;
    operatingMarginPct?: number;
    currentRatio?: number;
    quickRatio?: number;
    dsoDays?: number;
    dpoDays?: number;
    workingCapital?: number;
    returnOnEquityPct?: number;
    debtToEquityRatio?: number;
  };
  cashFlow?: {
    netProfit?: number;
    openingCash?: number;
    operatingCashFlow?: number;
    investingCashFlow?: number;
    financingCashFlow?: number;
    netCashChange?: number;
    closingCash?: number;
    lines?: { accountCode?: string; accountName?: string; accountGroup?: string; amount?: number; classification?: string; description?: string }[];
  };
  comparison?: {
    priorFromDate?: string;
    priorToDate?: string;
    priorRevenue?: number;
    priorGrossProfit?: number;
    priorNetProfit?: number;
    revenueVariancePct?: number;
    netProfitVariancePct?: number;
  };
}

export interface ColumnarStatementDto {
  statementType?: string;
  granularity?: string;
  periodLabels?: string[];
  rows?: {
    accountCode?: string;
    accountName?: string;
    accountType?: string;
    periodValues?: number[];
    totalAmount?: number;
    variancePct?: number;
  }[];
  netTotals?: number[];
  grandTotal?: number;
}

export interface DrillDownResponseDto {
  category?: string;
  title?: string;
  totalAmount?: number;
  recordCount?: number;
  rows?: {
    id?: number;
    referenceNo?: string;
    date?: string;
    partyOrAccount?: string;
    categoryOrDescription?: string;
    taxableAmount?: number;
    taxAmount?: number;
    totalAmount?: number;
    status?: string;
  }[];
}

export interface DesktopAgingRow {
  partyId: number;
  partyName: string;
  phone?: string;
  email?: string;
  unpaidInvoiceCount?: number;
  totalOutstanding?: number;
  bucket0To30?: number;
  bucket31To60?: number;
  bucket61To90?: number;
  bucket90Plus?: number;
  riskLevel?: string;
  lastRemindedAt?: string;
  lastRemindedChannel?: string;
}

export interface DesktopAgingReport {
  asOfDate?: string;
  reportType?: string;
  totalParties?: number;
  grandTotal?: number;
  grandBucket0To30?: number;
  grandBucket31To60?: number;
  grandBucket61To90?: number;
  grandBucket90Plus?: number;
  rows?: DesktopAgingRow[];
}

export interface SettlementHistoryDto {
  paymentId: number;
  paymentReference?: string;
  paymentDate?: string;
  partyId?: number;
  partyName?: string;
  documentType?: string;
  settlementScope?: string;
  paymentMode?: string;
  referenceNo?: string;
  totalAmount?: number;
  allocatedAmount?: number;
  unallocatedAmount?: number;
  billCount?: number;
  allocatedBillsSummary?: string;
  glEntryId?: number | null;
  notes?: string;
  createdBy?: string;
  partyEmail?: string;
  partyPhone?: string;
  partyGstin?: string;
}

export interface AllocationDetailDto {
  documentId: number;
  invoiceNo?: string;
  invoiceDate?: string;
  refType?: string;
  billTotal?: number;
  allocatedAmount?: number;
  remainingBalance?: number;
}
