/**
 * Exact 1:1 TypeScript mirrors of Jasvi-Desktop v12.0.24 Master Item,
 * Stock History, Godown/Batch/BoM, and Barcode Studio DTOs.
 */

export interface MasterItemDto {
  id?: number;
  itemCode: string;
  description: string;
  category?: string;
  brand?: string;
  material?: string;
  size?: string;
  unit?: string;
  hsn?: string;
  gst?: number;
  discountPercent?: number;
  purchasePrice?: number;
  sellingPrice?: number;
  openingStock?: number;
  minimumStock?: number;
  reservedStock?: number;
  location?: string;
  remarks?: string;
  active?: boolean;
  rowVersion?: number;
}

export interface StockHistoryDto {
  date?: string;
  type?: string;
  quantity?: number;
  reason?: string;
  reference?: string;
  user?: string;
  partyName?: string;
  rate?: number | null;
  unitCost?: number | null;
  timestamp?: string;
  entityType?: string;
  entityId?: number | null;
  discountAmount?: number;
  taxableAmount?: number;
  gstPercent?: number;
  taxAmount?: number;
  lineTotal?: number;
  documentStatus?: string;
  returnedQty?: number;
  commCount?: number;
  latestCommChannel?: string;
  latestCommStatus?: string;
  warehouseName?: string;
}

export interface StockAdjustmentEntryDto {
  id: number;
  itemCode: string;
  itemDescription?: string;
  unit?: string;
  adjustmentDate?: string;
  adjustmentType?: string;
  quantityDelta?: number;
  unitCost?: number;
  glValue?: number;
  reason?: string;
  referenceNo?: string;
  journalVoucherNo?: string;
  glStatus?: string;
  createdBy?: string;
  createdAt?: string;
}

export interface BatchStockAdjustmentResult {
  adjustedCount: number;
  glPostedCount: number;
  totalGlValue: number;
  adjustmentIds: number[];
  message?: string;
}

export interface ItemChoiceDto {
  itemId: number;
  itemCode: string;
  description: string;
  unit?: string;
  totalStock?: number;
  purchasePrice?: number;
  unmappedStock?: number;
}

export interface GodownOverviewDto {
  mappedItemCount: number;
  mappedQty: number;
  unmappedItemCount: number;
  unmappedQty: number;
  overMappedItemCount?: number;
  overMappedQty?: number;
  defaultWarehouseId?: number | null;
  defaultWarehouseCode?: string;
  defaultWarehouseName?: string;
}

export interface SyncGodownStockResult {
  syncedItemsCount: number;
  syncedTotalQty: number;
  targetWarehouseName?: string;
  message?: string;
}

export interface GodownWarehouseDto {
  id: number;
  warehouseCode?: string;
  warehouseName: string;
  location?: string;
  active?: boolean;
  isDefault?: boolean;
}

export interface WarehouseSummaryDto {
  warehouseId: number;
  warehouseCode?: string;
  warehouseName: string;
  location?: string;
  active?: boolean;
  isDefault?: boolean;
  itemCount?: number;
  totalQty?: number;
  totalValue?: number;
  txnCount?: number;
  lastActivity?: string;
}

export interface GodownStockRowDto {
  itemId: number;
  itemCode: string;
  itemName: string;
  unit?: string;
  warehouseId: number;
  warehouseCode?: string;
  warehouseName: string;
  rackBin?: string;
  quantity: number;
  unitCost?: number;
  stockValue?: number;
}

export interface GodownTransactionDto {
  timestamp?: string;
  date?: string;
  type?: string;
  referenceNo?: string;
  entityType?: string;
  entityId?: number | null;
  itemId?: number;
  itemCode?: string;
  itemName?: string;
  unit?: string;
  partyName?: string;
  partyGstin?: string;
  quantity?: number;
  rate?: number;
  unitCost?: number;
  gstPercent?: number;
  taxAmount?: number;
  lineTotal?: number;
  userName?: string;
  warehouseName?: string;
  rackBin?: string;
  status?: string;
  notes?: string;
}

export interface BatchRowDto {
  id: number;
  itemId: number;
  itemCode: string;
  itemName: string;
  warehouseId: number;
  warehouseName: string;
  batchNumber: string;
  manufacturingDate?: string;
  expiryDate?: string;
  daysToExpiry?: number;
  expiryStatus?: string;
  quantity: number;
  unitCost?: number;
  quarantine?: boolean;
}

export interface BomComponentDto {
  componentItemId: number;
  componentCode?: string;
  componentName?: string;
  unit?: string;
  qtyPerBatch: number;
  scrapPct?: number;
  unitCost?: number;
}

export interface BomRecipeDto {
  id: number;
  bomCode: string;
  recipeName: string;
  finishedItemId: number;
  finishedItemCode?: string;
  finishedItemName?: string;
  outputQty: number;
  overheadCostPerBatch?: number;
  notes?: string;
  components?: BomComponentDto[];
}

export interface ManufacturingJournalDto {
  id: number;
  journalNo: string;
  mfgDate?: string;
  bomCode?: string;
  finishedItemCode?: string;
  finishedItemName?: string;
  producedQty?: number;
  sourceWarehouseName?: string;
  targetWarehouseName?: string;
  rawMaterialCost?: number;
  overheadCost?: number;
  effectiveUnitCost?: number;
  glEntryId?: number | null;
  createdBy?: string;
}

export interface DesktopBarcodeItemDto {
  id: number;
  itemCode: string;
  itemName: string;
  category?: string;
  barcode?: string;
  sellingPrice?: number;
  currentStock?: number;
}

export interface BarcodeScanLogDto {
  id: number;
  scannedCode: string;
  matched?: boolean;
  matchType?: string;
  referenceNo?: string;
  itemId?: number | null;
  itemCode?: string;
  itemName?: string;
  sourceScreen?: string;
  scannedBy?: string;
  scannedAt?: string;
}
