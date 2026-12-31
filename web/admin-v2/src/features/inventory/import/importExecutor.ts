import { apiRequest } from '../../../core/api/httpClient';
import {
  computeDueDate,
  detectAllMatchingSheets,
  extractSheetData,
  parseDocumentCharges,
  parseImportBoolean,
  parseImportNumber,
  toIsoDate,
  toIsoTimestamp,
  type ParsedWorkbook,
} from './importFileParser';
import { getMappedValue, type ImportMode, type ImportModuleKey } from './importRegistry';

export interface ExecutionDetailRow {
  sourceRows: string;
  reference: string;
  status: 'PASSED' | 'FAILED' | 'SKIPPED' | 'STAGED';
  action: string;
  message: string;
}

export interface ExecutionResult {
  total: number;
  imported: number;
  updated: number;
  staged: number;
  skipped: number;
  failed: number;
  dryRun: boolean;
  details: ExecutionDetailRow[];
  errors: string[];
}

export interface ExecutionProgress {
  current: number;
  total: number;
  reference: string;
  detail: string;
}

export interface ExistingItemDto {
  id?: number;
  itemCode: string;
  description?: string;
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
  remarks?: string;
  openingStock?: number;
  reservedStock?: number;
  minimumStock?: number;
  location?: string;
  active?: boolean;
  rowVersion?: number;
}

export interface ExistingPartyDto {
  id?: number;
  partyCode: string;
  partyType: string;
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

interface ExistingLookupDto {
  id?: number;
  lookupType: string;
  lookupCode: string;
  lookupValue: string;
  description?: string;
  displayOrder?: number;
  active?: boolean;
  rowVersion?: number;
}

interface CategoryDto {
  id?: number;
  categoryCode?: string;
  categoryName?: string;
}

interface PageWithRows<T> {
  rows?: T[];
  totalPages?: number;
}

export interface BankAccountOption {
  accountNumber: string; // Server lookupValue (matches Desktop BankStatementImportCoordinator.java:101)
  bankName: string;      // Server description (matches Desktop BankStatementImportCoordinator.java:103)
  code: string;          // lookupCode
}

export interface PreflightContext {
  existingKeys: Set<string>;
  validPartyCodes: Set<string>;
  validItemCodes: Set<string>;
}

/** Exact Desktop BANK_ACCOUNT lookup mapping (BankStatementImportCoordinator.java:101-106). */
export async function fetchBankAccountOptions(): Promise<BankAccountOption[]> {
  try {
    const res = await apiRequest<Array<{ lookupCode?: string; lookupValue?: string; description?: string; active?: boolean }>>(
      '/api/master/lookups/by-category-code?code=BANK_ACCOUNT'
    );
    return (res.data ?? [])
      .filter((b) => b.active !== false && (b.lookupValue || b.lookupCode))
      .map((b) => ({
        accountNumber: (b.lookupValue || b.lookupCode || '').trim(),
        bankName: (b.description || b.lookupValue || 'Bank Account').trim(),
        code: (b.lookupCode || '').trim(),
      }));
  } catch {
    return [];
  }
}

async function fetchAllDocKeys(moduleKey: 'sales' | 'purchases'): Promise<Set<string>> {
  const keys = new Set<string>();
  const path = moduleKey === 'sales' ? '/api/operations/sales/page' : '/api/operations/purchases/page';
  let page = 0;
  let totalPages = 1;
  while (page < totalPages && page < 20) {
    const res = await apiRequest<PageWithRows<{ invoiceNo?: string; referenceNo?: string }>>(
      `${path}?page=${page}&size=500`
    );
    for (const row of res.data?.rows ?? []) {
      if (row.invoiceNo) keys.add(row.invoiceNo.toUpperCase());
      if (moduleKey === 'purchases' && row.referenceNo) keys.add(row.referenceNo.toUpperCase());
    }
    totalPages = Math.max(1, res.data?.totalPages ?? 1);
    page++;
  }
  return keys;
}

export async function fetchPreflightContext(moduleKey: ImportModuleKey): Promise<PreflightContext> {
  const existingKeys = new Set<string>();
  const validPartyCodes = new Set<string>();
  const validItemCodes = new Set<string>();

  try {
    if (moduleKey === 'items') {
      const res = await apiRequest<ExistingItemDto[]>('/api/master/items');
      for (const item of res.data ?? []) {
        if (item.itemCode) existingKeys.add(item.itemCode.toUpperCase());
      }
    } else if (moduleKey === 'customers' || moduleKey === 'suppliers') {
      const type = moduleKey === 'customers' ? 'CUSTOMER' : 'SUPPLIER';
      const res = await apiRequest<ExistingPartyDto[]>(`/api/master/parties?type=${type}`);
      for (const p of res.data ?? []) {
        if (p.partyCode) existingKeys.add(p.partyCode.toUpperCase());
      }
    } else if (moduleKey === 'masters') {
      const catsRes = await apiRequest<CategoryDto[]>('/api/master/categories');
      for (const cat of catsRes.data ?? []) {
        if (!cat.categoryName || !cat.categoryCode) continue;
        const lkRes = await apiRequest<ExistingLookupDto[]>(
          `/api/master/lookups?type=${encodeURIComponent(cat.categoryName)}`
        ).catch(() => ({ data: [] as ExistingLookupDto[] }));
        for (const lk of lkRes.data ?? []) {
          if (lk.lookupCode) {
            existingKeys.add(`${cat.categoryCode.toUpperCase()}/${lk.lookupCode.toUpperCase()}`);
          }
        }
      }
    } else if (moduleKey === 'sales' || moduleKey === 'purchases') {
      const partyType = moduleKey === 'sales' ? 'CUSTOMER' : 'SUPPLIER';
      const [docKeys, partiesRes, itemsRes] = await Promise.all([
        fetchAllDocKeys(moduleKey),
        apiRequest<ExistingPartyDto[]>(`/api/master/parties?type=${partyType}`),
        apiRequest<ExistingItemDto[]>('/api/master/items'),
      ]);
      for (const k of docKeys) existingKeys.add(k);
      for (const p of partiesRes.data ?? []) {
        if (p.partyCode) validPartyCodes.add(p.partyCode.toUpperCase());
      }
      for (const item of itemsRes.data ?? []) {
        if (item.itemCode) validItemCodes.add(item.itemCode.toUpperCase());
      }
    }
  } catch {
    // Non-fatal during preview; server still enforces strict uniqueness & references during execution.
  }

  return { existingKeys, validPartyCodes, validItemCodes };
}

export async function fetchExistingKeys(moduleKey: ImportModuleKey): Promise<Set<string>> {
  return (await fetchPreflightContext(moduleKey)).existingKeys;
}

export async function executeImportBatch(params: {
  moduleKey: ImportModuleKey;
  rows: readonly Record<string, string>[];
  mapping: Record<string, string>;
  mode: ImportMode;
  dryRun: boolean;
  sourceFileName: string;
  sourceFingerprint?: string;
  workbookData?: ParsedWorkbook | null;
  sourceSheet?: string;
  companyName?: string;
  importNote: string;
  bankAccount?: BankAccountOption | null;
  onProgress?: (progress: ExecutionProgress) => void;
}): Promise<ExecutionResult> {
  const {
    moduleKey,
    rows,
    mapping,
    mode,
    dryRun,
    sourceFileName,
    sourceFingerprint,
    workbookData,
    sourceSheet,
    companyName,
    importNote,
    bankAccount,
    onProgress,
  } = params;
  const g = (row: Record<string, string>, field: string) => getMappedValue(row, mapping, field);
  const details: ExecutionDetailRow[] = [];
  const errors: string[] = [];
  let imported = 0;
  let updated = 0;
  let staged = 0;
  let skipped = 0;
  let failed = 0;
  const total = rows.length;

  const report = (current: number, totalCount: number, reference: string, detail: string) => {
    onProgress?.({ current, total: totalCount, reference, detail });
  };

  if (moduleKey === 'items') {
    const existingMap = new Map<string, ExistingItemDto>();
    const listRes = await apiRequest<ExistingItemDto[]>('/api/master/items');
    for (const item of listRes.data ?? []) {
      if (item.itemCode) existingMap.set(item.itemCode.toUpperCase(), item);
    }

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!row) continue;
      const rowNum = i + 1;
      const code = g(row, 'item_code');
      report(rowNum, total, code || `Row ${rowNum}`, `Processing item ${rowNum} of ${total}`);
      if (!code) {
        failed++;
        details.push({ sourceRows: String(rowNum), reference: `ROW-${rowNum}`, status: 'FAILED', action: 'NONE', message: 'item_code is required' });
        continue;
      }
      const existing = existingMap.get(code.toUpperCase());
      if (existing && mode === 'SKIP_EXISTING') {
        skipped++;
        details.push({ sourceRows: String(rowNum), reference: code, status: 'SKIPPED', action: 'SKIPPED', message: 'Existing item preserved' });
        continue;
      }
      const pick = (field: string, fallback: string) => {
        const val = g(row, field);
        return mode === 'UPDATE_NON_BLANK' && existing ? (val || fallback) : (val || (existing ? '' : fallback));
      };
      const payload: ExistingItemDto = {
        itemCode: code,
        description: pick('description', existing?.description ?? ''),
        category: pick('category', existing?.category ?? ''),
        brand: pick('brand', existing?.brand ?? ''),
        material: pick('material', existing?.material ?? ''),
        size: pick('size', existing?.size ?? ''),
        unit: pick('unit', existing?.unit ?? 'Nos'),
        hsn: pick('hsn', existing?.hsn ?? ''),
        gst: parseImportNumber(g(row, 'gst')) ?? existing?.gst ?? 0,
        discountPercent: parseImportNumber(g(row, 'discount_percent')) ?? existing?.discountPercent ?? 0,
        purchasePrice: parseImportNumber(g(row, 'purchase_price')) ?? existing?.purchasePrice ?? 0,
        sellingPrice: parseImportNumber(g(row, 'selling_price')) ?? existing?.sellingPrice ?? 0,
        remarks: pick('remarks', existing?.remarks ?? ''),
        // Desktop ImportMergePolicy: openingStock & reservedStock are immutable on existing items
        openingStock: existing ? (existing.openingStock ?? 0) : (parseImportNumber(g(row, 'opening_stock')) ?? 0),
        reservedStock: existing ? (existing.reservedStock ?? 0) : 0,
        minimumStock: parseImportNumber(g(row, 'minimum_stock')) ?? existing?.minimumStock ?? 0,
        location: pick('location', existing?.location ?? ''),
        // CRITICAL: ItemDto.active is primitive boolean on server — omitting it silently saves items INACTIVE!
        active: parseImportBoolean(g(row, 'is_active'), existing?.active ?? true),
        rowVersion: existing?.rowVersion ?? 0,
      };
      if (existing?.id !== undefined) payload.id = existing.id;

      if (dryRun) {
        if (existing) updated++;
        else imported++;
        details.push({ sourceRows: String(rowNum), reference: code, status: 'PASSED', action: existing ? 'WOULD_UPDATE' : 'WOULD_CREATE', message: 'Dry-run validated' });
        continue;
      }
      try {
        const saved = await apiRequest<ExistingItemDto>('/api/master/items', {
          method: existing ? 'PUT' : 'POST',
          body: payload,
        });
        if (saved.status === 202 || saved.staged) {
          staged++;
          details.push({
            sourceRows: String(rowNum),
            reference: code,
            status: 'STAGED',
            action: 'MAKER_CHECKER',
            message: saved.staged?.userMessage || 'Sent for Maker/Checker approval (live item unchanged until approved).',
          });
          continue;
        }
        existingMap.set(code.toUpperCase(), saved.data ?? payload);
        if (existing) updated++;
        else imported++;
        details.push({ sourceRows: String(rowNum), reference: code, status: 'PASSED', action: existing ? 'UPDATED' : 'CREATED', message: existing ? 'Item updated' : 'Item created' });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Save failed';
        failed++;
        errors.push(`Row ${rowNum} (${code}): ${msg}`);
        details.push({ sourceRows: String(rowNum), reference: code, status: 'FAILED', action: 'NONE', message: msg });
      }
    }
    return { total, imported, updated, staged, skipped, failed, dryRun, details, errors };
  }

  if (moduleKey === 'customers' || moduleKey === 'suppliers') {
    const partyType = moduleKey === 'customers' ? 'CUSTOMER' : 'SUPPLIER';
    const existingMap = new Map<string, ExistingPartyDto>();
    const listRes = await apiRequest<ExistingPartyDto[]>(`/api/master/parties?type=${partyType}`);
    for (const p of listRes.data ?? []) {
      if (p.partyCode) existingMap.set(p.partyCode.toUpperCase(), p);
    }

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!row) continue;
      const rowNum = i + 1;
      const code = g(row, 'party_code');
      report(rowNum, total, code || `Row ${rowNum}`, `Processing ${partyType.toLowerCase()} ${rowNum} of ${total}`);
      if (!code) {
        failed++;
        details.push({ sourceRows: String(rowNum), reference: `ROW-${rowNum}`, status: 'FAILED', action: 'NONE', message: 'party_code is required' });
        continue;
      }
      const existing = existingMap.get(code.toUpperCase());
      if (existing && mode === 'SKIP_EXISTING') {
        skipped++;
        details.push({ sourceRows: String(rowNum), reference: code, status: 'SKIPPED', action: 'SKIPPED', message: `Existing ${partyType.toLowerCase()} preserved` });
        continue;
      }
      const pick = (field: string, fallback: string) => {
        const val = g(row, field);
        return mode === 'UPDATE_NON_BLANK' && existing ? (val || fallback) : (val || (existing ? '' : fallback));
      };
      const payload: ExistingPartyDto = {
        partyCode: code,
        partyType: existing?.partyType ?? partyType,
        name: pick('name', existing?.name ?? ''),
        contactPerson: pick('contact_person', existing?.contactPerson ?? ''),
        phone: pick('phone', existing?.phone ?? ''),
        email: pick('email', existing?.email ?? ''),
        gstin: pick('gstin', existing?.gstin ?? ''),
        address: pick('address', existing?.address ?? ''),
        openingBalance: parseImportNumber(g(row, 'opening_balance')) ?? existing?.openingBalance ?? 0,
        active: parseImportBoolean(g(row, 'is_active'), existing?.active ?? true),
        rowVersion: existing?.rowVersion ?? 0,
      };
      if (existing?.id !== undefined) payload.id = existing.id;

      if (dryRun) {
        if (existing) updated++;
        else imported++;
        details.push({ sourceRows: String(rowNum), reference: code, status: 'PASSED', action: existing ? 'WOULD_UPDATE' : 'WOULD_CREATE', message: 'Dry-run validated' });
        continue;
      }
      try {
        const saved = await apiRequest<ExistingPartyDto>('/api/master/parties', {
          method: existing ? 'PUT' : 'POST',
          body: payload,
        });
        if (saved.status === 202 || saved.staged) {
          staged++;
          details.push({
            sourceRows: String(rowNum),
            reference: code,
            status: 'STAGED',
            action: 'MAKER_CHECKER',
            message: saved.staged?.userMessage || 'Sent for Maker/Checker approval (live record unchanged until approved).',
          });
          continue;
        }
        existingMap.set(code.toUpperCase(), saved.data ?? payload);
        if (existing) updated++;
        else imported++;
        details.push({ sourceRows: String(rowNum), reference: code, status: 'PASSED', action: existing ? 'UPDATED' : 'CREATED', message: `${partyType} ${existing ? 'updated' : 'created'}` });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Save failed';
        failed++;
        errors.push(`Row ${rowNum} (${code}): ${msg}`);
        details.push({ sourceRows: String(rowNum), reference: code, status: 'FAILED', action: 'NONE', message: msg });
      }
    }
    return { total, imported, updated, staged, skipped, failed, dryRun, details, errors };
  }

  if (moduleKey === 'masters') {
    const catNameCache = new Map<string, string>();
    const lookupsCache = new Map<string, ExistingLookupDto[]>();

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!row) continue;
      const rowNum = i + 1;
      const catCode = g(row, 'category_code');
      const rawCatName = g(row, 'category_name') || catCode;
      const valCode = g(row, 'value_code');
      const val = g(row, 'value');
      const ref = `${catCode}/${valCode}`;
      report(rowNum, total, ref, `Processing master value ${rowNum} of ${total}`);

      if (!catCode || !valCode || !val) {
        failed++;
        details.push({ sourceRows: String(rowNum), reference: ref, status: 'FAILED', action: 'NONE', message: 'category_code, value_code and value are required' });
        continue;
      }
      if (dryRun) {
        imported++;
        details.push({ sourceRows: String(rowNum), reference: ref, status: 'PASSED', action: 'WOULD_SAVE', message: 'Dry-run validated' });
        continue;
      }
      try {
        let canonicalCatName = catNameCache.get(catCode.toUpperCase());
        if (!canonicalCatName) {
          const catRes = await apiRequest<CategoryDto>('/api/master/categories/upsert', {
            method: 'PUT',
            body: { code: catCode, name: rawCatName, description: g(row, 'category_description') },
          });
          canonicalCatName = catRes.data?.categoryName?.trim() || rawCatName;
          catNameCache.set(catCode.toUpperCase(), canonicalCatName);
        }
        let list = lookupsCache.get(canonicalCatName);
        if (!list) {
          const res = await apiRequest<ExistingLookupDto[]>(`/api/master/lookups?type=${encodeURIComponent(canonicalCatName)}`);
          list = res.data ?? [];
          lookupsCache.set(canonicalCatName, list);
        }
        const existing = list.find(
          (l) =>
            (l.lookupCode ?? '').toUpperCase() === valCode.toUpperCase() ||
            (l.lookupValue ?? '').trim().toUpperCase() === val.trim().toUpperCase()
        );
        if (existing && mode === 'SKIP_EXISTING') {
          skipped++;
          details.push({ sourceRows: String(rowNum), reference: ref, status: 'SKIPPED', action: 'SKIPPED', message: 'Existing master value preserved' });
          continue;
        }
        const payload: ExistingLookupDto = {
          lookupType: canonicalCatName,
          lookupCode: valCode,
          lookupValue: val,
          description: mode === 'UPDATE_NON_BLANK' && existing ? (g(row, 'value_description') || existing.description || '') : g(row, 'value_description'),
          displayOrder: parseImportNumber(g(row, 'display_order')) ?? existing?.displayOrder ?? rowNum,
          active: parseImportBoolean(g(row, 'is_active'), existing?.active ?? true),
          rowVersion: existing?.rowVersion ?? 0,
        };
        if (existing?.id !== undefined) payload.id = existing.id;

        const saved = await apiRequest<ExistingLookupDto>('/api/master/lookups', {
          method: existing ? 'PUT' : 'POST',
          body: payload,
        });
        if (saved.status === 202 || saved.staged) {
          staged++;
          details.push({
            sourceRows: String(rowNum),
            reference: ref,
            status: 'STAGED',
            action: 'MAKER_CHECKER',
            message: saved.staged?.userMessage || 'Sent for Maker/Checker approval.',
          });
          continue;
        }
        if (existing) {
          updated++;
          const idx = list.findIndex((l) => l.id === existing.id);
          if (idx >= 0) list[idx] = saved.data ?? payload;
        } else {
          imported++;
          list.push(saved.data ?? payload);
        }
        details.push({ sourceRows: String(rowNum), reference: ref, status: 'PASSED', action: existing ? 'UPDATED' : 'CREATED', message: `Lookup ${existing ? 'updated' : 'created'}` });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Save failed';
        failed++;
        errors.push(`Row ${rowNum} (${ref}): ${msg}`);
        details.push({ sourceRows: String(rowNum), reference: ref, status: 'FAILED', action: 'NONE', message: msg });
      }
    }
    return { total, imported, updated, staged, skipped, failed, dryRun, details, errors };
  }

  if (moduleKey === 'sales' || moduleKey === 'purchases') {
    const isSale = moduleKey === 'sales';
    const grouped = new Map<string, Array<{ row: Record<string, string>; rowNum: number }>>();
    rows.forEach((row, idx) => {
      const inv = g(row, 'invoice_no').toUpperCase();
      if (!inv) return;
      const bucket = grouped.get(inv) ?? [];
      bucket.push({ row, rowNum: idx + 1 });
      grouped.set(inv, bucket);
    });

    const [existingDocs, partyRes, itemsRes] = await Promise.all([
      fetchAllDocKeys(moduleKey),
      apiRequest<ExistingPartyDto[]>(`/api/master/parties?type=${isSale ? 'CUSTOMER' : 'SUPPLIER'}`),
      apiRequest<ExistingItemDto[]>('/api/master/items'),
    ]);
    const partyMap = new Map<string, ExistingPartyDto>();
    for (const p of partyRes.data ?? []) {
      if (p.partyCode) partyMap.set(p.partyCode.toUpperCase(), p);
    }
    const itemMap = new Map<string, ExistingItemDto>();
    for (const it of itemsRes.data ?? []) {
      if (it.itemCode) itemMap.set(it.itemCode.toUpperCase(), it);
    }

    let current = 0;
    const totalDocs = grouped.size;
    for (const [invNo, group] of grouped.entries()) {
      current++;
      const sourceRows = group.map((x) => x.rowNum).join(', ');
      const firstEntry = group[0];
      if (!firstEntry) continue;
      const first = firstEntry.row;
      report(current, totalDocs, invNo, `Booking ${isSale ? 'sales invoice' : 'purchase bill'} ${current} of ${totalDocs}`);

      if (existingDocs.has(invNo)) {
        skipped++;
        details.push({ sourceRows, reference: invNo, status: 'SKIPPED', action: 'SKIPPED', message: 'Existing posted document protected' });
        continue;
      }

      const partyCode = g(first, 'party_code');
      const party = partyMap.get(partyCode.toUpperCase());
      if (!party) {
        failed++;
        const msg = `${isSale ? 'Customer' : 'Supplier'} "${partyCode}" does not exist in master.`;
        errors.push(`${invNo}: ${msg}`);
        details.push({ sourceRows, reference: invNo, status: 'FAILED', action: 'NONE', message: msg });
        continue;
      }

      const invDate = toIsoDate(g(first, 'invoice_date')) ?? new Date().toISOString().slice(0, 10);
      const gstType = (g(first, 'gst_type') || 'GST').toUpperCase();
      const paymentTerms = g(first, 'payment_terms') || '15 Days';
      const dueDate = computeDueDate(invDate, paymentTerms);

      const lines = group.map(({ row }) => {
        const code = g(row, 'item_code');
        const master = itemMap.get(code.toUpperCase());
        const qty = parseImportNumber(g(row, 'quantity')) ?? 1;
        const rate = parseImportNumber(g(row, 'rate')) ?? (isSale ? (master?.sellingPrice ?? 0) : (master?.purchasePrice ?? 0));
        const discPct = parseImportNumber(g(row, 'discount_percent')) ?? master?.discountPercent ?? 0;
        const discAmt = Math.round(qty * rate * (discPct / 100) * 100) / 100;
        const gstPct = parseImportNumber(g(row, 'gst_percent')) ?? master?.gst ?? 18;
        const taxable = Math.max(0, qty * rate - discAmt);
        const tax = Math.round(taxable * (gstPct / 100) * 100) / 100;
        return {
          itemCode: master?.itemCode || code,
          itemDescription: g(row, 'description') || master?.description || code,
          itemCategory: g(row, 'category') || master?.category || '',
          itemHsn: g(row, 'hsn') || master?.hsn || '',
          itemUnit: g(row, 'unit') || master?.unit || 'Nos',
          itemRemarks: g(row, 'remarks') || master?.remarks || '',
          quantity: qty,
          rate,
          discountPercent: discPct,
          discountAmount: discAmt,
          gstPercent: gstPct,
          totalAmount: taxable + tax,
        };
      });

      const charges = parseDocumentCharges(group.map((x) => x.row), g);
      const itemTaxable = lines.reduce((acc, l) => acc + Math.max(0, l.quantity * l.rate - l.discountAmount), 0);
      const itemTax = lines.reduce((acc, l) => acc + (l.totalAmount - Math.max(0, l.quantity * l.rate - l.discountAmount)), 0);
      const chargeAmt = charges.reduce((acc, c) => acc + c.amount, 0);
      const chargeTax = charges.reduce((acc, c) => acc + c.gstAmount, 0);
      const discount = lines.reduce((acc, l) => acc + l.discountAmount, 0);
      const totalQty = lines.reduce((acc, l) => acc + l.quantity, 0);
      const totalTax = Math.round((itemTax + chargeTax) * 100) / 100;
      const grandTotal = Math.round((itemTaxable + chargeAmt + totalTax) * 100) / 100;

      if (dryRun) {
        imported++;
        details.push({ sourceRows, reference: invNo, status: 'PASSED', action: 'WOULD_CREATE', message: `Dry-run validated (${lines.length} lines, ${charges.length} charges)` });
        continue;
      }

      const partySnap = {
        id: party.id,
        partyCode: party.partyCode,
        name: party.name,
        email: party.email ?? '',
        phone: party.phone ?? '',
        gstin: party.gstin ?? '',
        address: party.address ?? '',
      };

      const payload = isSale
        ? {
            invoiceNo: invNo,
            invoiceDate: invDate,
            customer: partySnap,
            source: 'IMPORT',
            paymentTerms,
            dueDate,
            gstType,
            remarks: g(first, 'remarks') || importNote || 'Imported via Data Import',
            subtotal: itemTaxable,
            discountAmount: discount,
            gstAmount: totalTax,
            totalAmount: grandTotal,
            quantity: totalQty,
            paidAmount: parseImportNumber(g(first, 'paid_amount')) ?? 0,
            paymentStatus: 'PENDING',
            documentStatus: 'APPROVED',
            billingAddress: partySnap.address,
            deliveryAddress: partySnap.address,
            billingGstin: partySnap.gstin,
            deliveryGstin: partySnap.gstin,
            gstin: partySnap.gstin,
            sameAsBilling: true,
            attachmentPath: g(first, 'attachment_files') || null,
            charges,
            lines,
            rowVersion: 0,
          }
        : {
            invoiceNo: null,
            referenceNo: invNo,
            invoiceDate: invDate,
            supplier: partySnap,
            source: 'IMPORT',
            paymentTerms,
            dueDate,
            gstType,
            remarks: g(first, 'remarks') || importNote || 'Imported via Data Import',
            subtotal: itemTaxable,
            discountAmount: discount,
            gstAmount: totalTax,
            totalAmount: grandTotal,
            quantity: totalQty,
            paidAmount: parseImportNumber(g(first, 'paid_amount')) ?? 0,
            paymentStatus: 'PENDING',
            documentStatus: 'APPROVED',
            warehouse: 'Default Warehouse',
            currency: 'INR',
            billingAddress: partySnap.address,
            deliveryAddress: partySnap.address,
            billingGstin: partySnap.gstin,
            deliveryGstin: partySnap.gstin,
            sameAsBilling: true,
            attachmentPath: g(first, 'attachment_files') || null,
            charges,
            lines,
            rowVersion: 0,
          };

      try {
        const res = await apiRequest<{ documentStatus?: string; invoiceNo?: string }>(
          isSale ? '/api/operations/sales' : '/api/operations/purchases',
          { method: 'POST', body: payload }
        );
        const docStatus = (res.data?.documentStatus ?? '').toUpperCase();
        if (res.status === 202 || res.staged || docStatus === 'PENDING APPROVAL') {
          staged++;
          existingDocs.add(invNo);
          details.push({
            sourceRows,
            reference: res.data?.invoiceNo || invNo,
            status: 'STAGED',
            action: 'PENDING_APPROVAL',
            message: `${isSale ? 'Sales invoice' : 'Purchase bill'} saved as PENDING APPROVAL (Maker/Checker).`,
          });
        } else {
          imported++;
          existingDocs.add(invNo);
          details.push({
            sourceRows,
            reference: res.data?.invoiceNo || invNo,
            status: 'PASSED',
            action: 'CREATED',
            message: `${isSale ? 'Sales invoice' : 'Purchase bill'} created (${lines.length} lines)`,
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Save failed';
        failed++;
        errors.push(`${invNo}: ${msg}`);
        details.push({ sourceRows, reference: invNo, status: 'FAILED', action: 'NONE', message: msg });
      }
    }
    return { total: totalDocs, imported, updated, staged, skipped, failed, dryRun, details, errors };
  }

  if (moduleKey === 'purchase_recon') {
    report(1, 1, sourceFileName, 'Collecting matching Purchase Recon worksheets…');
    const reconRows: Array<{
      sourceSheet: string;
      sourceRow: number;
      supplierName: string;
      supplierGstin: string;
      supplierInvoiceNo: string;
      invoiceDate: string;
      taxableValue: number;
      cgst: number;
      sgst: number;
      igst: number;
      invoiceValue: number;
    }> = [];

    const toReconRow = (r: Record<string, string>, sheetName: string, rowNum: number) => ({
      sourceSheet: sheetName,
      sourceRow: rowNum,
      supplierName: g(r, 'supplier_name'),
      supplierGstin: g(r, 'supplier_gstin'),
      supplierInvoiceNo: g(r, 'supplier_invoice_no'),
      invoiceDate: toIsoDate(g(r, 'invoice_date')) ?? '',
      taxableValue: parseImportNumber(g(r, 'taxable_value')) ?? 0,
      cgst: parseImportNumber(g(r, 'cgst')) ?? 0,
      sgst: parseImportNumber(g(r, 'sgst')) ?? 0,
      igst: parseImportNumber(g(r, 'igst')) ?? 0,
      invoiceValue: parseImportNumber(g(r, 'invoice_value')) ?? 0,
    });

    if (workbookData && workbookData.sheetNames.length > 1) {
      const mappedHeaders = Object.values(mapping).filter(Boolean);
      const layouts = detectAllMatchingSheets(workbookData.workbook, workbookData.sheetNames, mappedHeaders);
      for (const layout of layouts) {
        const parsed = extractSheetData(workbookData.workbook, layout.sheetName, layout.headerRowIndex);
        parsed.rows.forEach((r, idx) => {
          const item = toReconRow(r, layout.sheetName, layout.headerRowIndex + idx + 2);
          if (item.supplierName && item.supplierInvoiceNo) reconRows.push(item);
        });
      }
    }

    if (reconRows.length === 0) {
      rows.forEach((r, idx) => {
        const item = toReconRow(r, sourceSheet || 'Sheet1', idx + 2);
        if (item.supplierName && item.supplierInvoiceNo) reconRows.push(item);
      });
    }

    const res = await apiRequest<{
      importedRows: number;
      updatedRows: number;
      alreadyCurrentRows: number;
      duplicateRows: number;
      conflictRows: number;
      details?: Array<{ sourceSheet?: string; sourceRow: number; status: string; action: string; invoiceNo: string; message: string }>;
    }>('/api/purchase-recon/imports', {
      method: 'POST',
      body: {
        sourceFileName,
        sourceFingerprint: sourceFingerprint || `PRC-${sourceFileName}-${reconRows.length}`,
        importNote: importNote || 'Imported via Admin v2 Data Import',
        dryRun,
        rows: reconRows,
      },
    });
    const d = res.data;
    return {
      total: reconRows.length,
      imported: d.importedRows ?? 0,
      updated: d.updatedRows ?? 0,
      staged: 0,
      skipped: (d.alreadyCurrentRows ?? 0) + (d.duplicateRows ?? 0),
      failed: d.conflictRows ?? 0,
      dryRun,
      details: (d.details ?? []).map((item) => ({
        sourceRows: `${item.sourceSheet || sourceSheet || 'Sheet'} • Row ${item.sourceRow}`,
        reference: item.invoiceNo || `ROW-${item.sourceRow}`,
        status: item.status === 'FAILED' || item.status === 'CONFLICT' ? 'FAILED' : item.status === 'SKIPPED' || item.status === 'DUPLICATE' ? 'SKIPPED' : 'PASSED',
        action: item.action,
        message: item.message,
      })),
      errors: [],
    };
  }

  // Bank Statement (exact Desktop field mapping: lookupValue -> bankAccount, description -> bankName)
  report(1, 1, sourceFileName, 'Submitting Bank Statement batch to server');
  const mappedRows = rows.map((r, idx) => {
    let debit = parseImportNumber(g(r, 'debit')) ?? 0;
    let credit = parseImportNumber(g(r, 'credit')) ?? 0;
    if (debit <= 0 && credit <= 0) {
      const amt = parseImportNumber(g(r, 'amount')) ?? 0;
      const dir = g(r, 'direction').toUpperCase();
      if (dir === 'CR' || dir === 'CREDIT' || amt < 0) credit = Math.abs(amt);
      else debit = Math.abs(amt);
    }
    if (debit > 0 && credit > 0) credit = 0;
    const rawDate = g(r, 'transaction_date');
    const isoDate = toIsoDate(rawDate) ?? new Date().toISOString().slice(0, 10);
    const valDate = toIsoDate(g(r, 'value_date')) ?? isoDate;
    const balance = parseImportNumber(g(r, 'balance')) ?? 0;
    const description = g(r, 'description') || 'Bank Transaction';
    const reference = g(r, 'reference') || `REF-${idx + 1}`;
    // Deterministic content fingerprint (no row index shift bug!)
    const txFingerprint = `${isoDate}|${debit.toFixed(2)}|${credit.toFixed(2)}|${balance.toFixed(2)}|${reference.toUpperCase()}|${description.toUpperCase().slice(0, 48)}`;
    return {
      sourceRowNumber: idx + 1,
      transactionTimestamp: toIsoTimestamp(rawDate, isoDate),
      transactionDate: isoDate,
      valueDate: valDate,
      description,
      reference,
      debit,
      credit,
      balance,
      transactionFingerprint: txFingerprint,
    };
  });

  const sortedDates = mappedRows.map((r) => r.transactionDate).filter(Boolean).sort();
  const statementFrom = sortedDates[0] ?? new Date().toISOString().slice(0, 10);
  const statementTo = sortedDates[sortedDates.length - 1] ?? statementFrom;
  const openingBalance = mappedRows[0]?.balance ?? 0;
  const closingBalance = mappedRows[mappedRows.length - 1]?.balance ?? 0;

  const res = await apiRequest<{ importedRows: number; duplicateRows: number; alreadyImported: boolean }>(
    '/api/bank-statements/imports',
    {
      method: 'POST',
      body: {
        bankName: bankAccount?.bankName || 'Bank Account',
        bankAccount: bankAccount?.accountNumber || 'MAIN_ACCOUNT',
        accountHolder: companyName || 'Company Account',
        statementFrom,
        statementTo,
        currency: 'INR',
        openingBalance,
        closingBalance,
        sourceFingerprint: sourceFingerprint || `BS-${sourceFileName}-${statementFrom}-${statementTo}-${mappedRows.length}`,
        sourceFileName,
        sourceCsv: '',
        importedBy: 'ADMIN_V2_IMPORT',
        dryRun,
        rows: mappedRows,
      },
    }
  );
  const d = res.data;
  return {
    total: mappedRows.length,
    imported: d.importedRows ?? 0,
    updated: 0,
    staged: 0,
    skipped: d.duplicateRows ?? 0,
    failed: 0,
    dryRun,
    details: [
      {
        sourceRows: `1-${mappedRows.length}`,
        reference: `${statementFrom} → ${statementTo}`,
        status: d.alreadyImported ? 'SKIPPED' : 'PASSED',
        action: d.alreadyImported ? 'ALREADY_IMPORTED' : dryRun ? 'DRY_RUN_OK' : 'IMPORTED',
        message: d.alreadyImported
          ? 'This exact bank statement (SHA-256 match) was already imported.'
          : `${d.importedRows} imported, ${d.duplicateRows} duplicate rows skipped.`,
      },
    ],
    errors: [],
  };
}
