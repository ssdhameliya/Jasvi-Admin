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
  lineTotal?: number;
  documentStatus?: string;
  warehouseName?: string;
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
  itemCode?: string;
  itemName?: string;
  partyName?: string;
  quantity?: number;
  lineTotal?: number;
  warehouseName?: string;
  rackBin?: string;
  status?: string;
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
