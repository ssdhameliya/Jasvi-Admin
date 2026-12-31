/**
 * Exact Spring Boot DTO contracts for Governance, Audit, Automation, Backups,
 * Diagnostics, Maker/Checker, and Master Data (Jasvi-Desktop v12.0.24).
 */

export interface AuditChangeRow {
  id?: number;
  fieldName?: string;
  oldValue?: string;
  newValue?: string;
}

export interface AuditEventRow {
  id: number;
  entityType?: string;
  entityId?: number | null;
  referenceNo?: string;
  action?: string;
  category?: string;
  detail?: string;
  createdBy?: string;
  createdAt?: string;
  source?: string;
  legacySource?: string;
  changes?: AuditChangeRow[];
}

export interface AuditGlobalPage {
  rows: AuditEventRow[];
  total: number;
  page: number;
  size: number;
  totalPages: number;
  businessChanges: number;
  financialEvents: number;
  documentEvents: number;
  communications: number;
}

export interface ThreeWayMatchDto {
  id: number;
  poId?: number | null;
  grnId?: number | null;
  billId?: number | null;
  poNumber?: string;
  billNumber?: string;
  supplierName?: string;
  poAmount?: number;
  grnReceivedAmount?: number;
  billAmount?: number;
  varianceAmount?: number;
  variancePercentage?: number;
  matchStatus?: string;
  debitNoteId?: number | null;
  resolutionNotes?: string;
  matchedAt?: string;
}

export interface ReorderSuggestionDto {
  id: number;
  itemId?: number | null;
  itemCode?: string;
  itemName?: string;
  currentStock?: number;
  reorderLevel?: number;
  suggestedQty?: number;
  primarySupplierId?: number | null;
  primarySupplierName?: string;
  estimatedCost?: number;
  status?: string;
  generatedAt?: string;
}

export interface AutomationRuleDto {
  id: number;
  ruleCode: string;
  ruleName?: string;
  category?: string;
  isEnabled?: boolean;
  configPayload?: string;
  lastExecutedAt?: string;
  executionCount?: number;
  rowVersion?: number;
}

export interface BackupFileDto {
  name: string;
  size?: number;
  createdAt?: string;
  source?: string;
}

export interface BackupMetricsDto {
  databaseName?: string;
  sizeBytes?: number;
  ready?: boolean;
}

export interface ServerLogEntryDto {
  time?: string;
  level?: string;
  thread?: string;
  logger?: string;
  message?: string;
  stackTrace?: string;
}

export interface DiagnosticSummaryItem {
  timeRaw?: string;
  level?: string;
  source?: string;
  component?: string;
  category?: string;
  sanitizedMessage?: string;
  probableRootCause?: string;
  realisticSolution?: string;
}

export interface DiagnosticsErrorSummaryDto {
  success?: boolean;
  role?: string;
  errorCount?: number;
  warningCount?: number;
  runtimeHealthSummary?: string;
  items?: DiagnosticSummaryItem[];
}

export interface MakerCheckerSummaryDto {
  salePending?: number;
  purchasePending?: number;
  paymentPending?: number;
  bankMatchPending?: number;
  returnPending?: number;
  otherPending?: number;
  loaderPending?: number;
  mySubmissionsPending?: number;
  revisionRequestedCount?: number;
  totalPending?: number;
}

export interface MakerCheckerRequestRow {
  id: number;
  module?: string;
  moduleKey?: string;
  actionType?: string;
  documentRef?: string;
  makerUsername?: string;
  status?: string;
  amount?: number;
  beforeSnapshotJson?: string;
  payloadJson?: string;
  revisionComment?: string;
  summaryText?: string;
  createdAt?: string;
  submittedAt?: string;
}

export interface MasterCategoryDto {
  id: number;
  categoryCode: string;
  categoryName: string;
  description?: string;
  displayOrder?: number;
  active?: boolean;
  valueCount?: number;
  activeValueCount?: number;
  rowVersion?: number;
}

export interface MasterLookupDto {
  id?: number;
  lookupType: string;
  lookupCode: string;
  lookupValue: string;
  description?: string;
  displayOrder?: number;
  active?: boolean;
  rowVersion?: number;
}

export interface ReferenceFormatsResponse {
  formats?: Record<string, string>;
}
