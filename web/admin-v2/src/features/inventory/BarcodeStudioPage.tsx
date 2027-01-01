import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu } from '../../components/erp/ActionMenu';
import { ErpButton, ErpInput, FormField, StatusBadge } from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { ExportMenu } from '../../components/erp/ExportMenu';
import { KpiCardRow, type KpiCardItem } from '../../components/erp/KpiCardRow';
import { useToast } from '../../components/erp/ToastProvider';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { RegisterPageTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import type { BarcodeScanLogDto, DesktopBarcodeItemDto } from '../../core/api/inventoryTypes';
import { useAuth } from '../../core/auth/permissions';
import { formatBusinessDateTime, formatInr } from '../../core/clock/businessClock';
import { triggerCsvDownload, triggerXlsxDownload } from '../../core/export/exportCsv';
import { openPrintableRegisterPdf, recordDownloadTransfer } from '../../core/export/exportRegister';
import { DispatchBarcodeModal } from '../sales/components/SalesDialogs';

function generateEan13(): string {
  const digits = `890${String(Math.floor(100000000 + Math.random() * 900000000)).slice(0, 9)}`;
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    sum += Number(digits[i]) * (i % 2 === 0 ? 1 : 3);
  }
  const check = (10 - (sum % 10)) % 10;
  return `${digits}${check}`;
}

export function BarcodeStudioPage() {
  const [scanCode, setScanCode] = useState('');
  const [search, setSearch] = useState('');
  const [selectedCopies, setSelectedCopies] = useState('1');
  const [previewDoc, setPreviewDoc] = useState<{ code: string; name?: string } | null>(null);
  const [editBarcode, setEditBarcode] = useState<DesktopBarcodeItemDto | null>(null);
  const [barcodeValue, setBarcodeValue] = useState('');
  const [orderPickerOpen, setOrderPickerOpen] = useState(false);
  const [orderSearch, setOrderSearch] = useState('');
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { isAdmin, hasPermission } = useAuth();
  const { pending, consumeForView } = useDeepLink();
  const canPrint = isAdmin || hasPermission('BARCODE.PRINT') || hasPermission('BARCODE.VIEW');
  const canDesign = isAdmin || hasPermission('BARCODE.DESIGN') || hasPermission('BARCODE.EDIT');

  useEffect(() => {
    const dl = consumeForView('barcode');
    if (!dl?.reference) return;
    setSearch(dl.reference);
  }, [pending, consumeForView]);

  const salesPickerQ = useQuery({
    queryKey: ['barcode', 'order-picker', 'sales'],
    enabled: orderPickerOpen,
    queryFn: async ({ signal }) => (await apiRequest<{ id: number; invoiceNo?: string; customerName?: string; customer?: { name?: string } }[]>('/api/operations/sales', { signal })).data ?? [],
  });

  const purchPickerQ = useQuery({
    queryKey: ['barcode', 'order-picker', 'purchases'],
    enabled: orderPickerOpen,
    queryFn: async ({ signal }) => (await apiRequest<{ id: number; invoiceNo?: string; supplierName?: string; supplier?: { name?: string } }[]>('/api/operations/purchases', { signal })).data ?? [],
  });

  const itemsQuery = useQuery({
    queryKey: ['barcode', 'items'],
    queryFn: async ({ signal }) => (await apiRequest<DesktopBarcodeItemDto[]>('/api/barcode/items', { signal })).data ?? [],
  });

  const scansQuery = useQuery({
    queryKey: ['barcode', 'scans'],
    queryFn: async ({ signal }) => (await apiRequest<BarcodeScanLogDto[]>('/api/barcode/scans?limit=50', { signal })).data ?? [],
  });

  const scanMut = useMutation({
    mutationFn: async () =>
      apiRequest<{ found?: boolean; message?: string; reference?: string; itemCode?: string }>('/api/barcode/scan', {
        method: 'POST',
        body: { code: scanCode.trim(), sourceScreen: 'BARCODE_STUDIO' },
      }),
    onSuccess: (res) => {
      pushToast({ tone: res.data?.found ? 'success' : 'warning', title: res.data?.found ? 'Scan Matched' : 'Not Found', body: res.data?.message ?? res.data?.reference ?? res.data?.itemCode });
      setScanCode('');
      void scansQuery.refetch();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Scan Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const updateBarcodeMut = useMutation({
    mutationFn: async () => {
      if (!editBarcode) return;
      return apiRequest(`/api/barcode/items/${editBarcode.id}/barcode`, {
        method: 'PUT',
        body: { barcode: barcodeValue.trim() },
      });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Barcode Updated' });
      setEditBarcode(null);
      void qc.invalidateQueries({ queryKey: ['barcode', 'items'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Update Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const allItems = useMemo(() => itemsQuery.data ?? [], [itemsQuery.data]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allItems.filter((i) => !q || `${i.itemCode} ${i.itemName} ${i.category ?? ''} ${i.barcode ?? ''}`.toLowerCase().includes(q));
  }, [allItems, search]);

  const mappedCount = allItems.filter((i) => (i.barcode ?? '').trim().length > 0).length;
  const kpis: KpiCardItem[] = [
    { id: 'cat', label: 'Catalog Items', value: String(allItems.length), icon: 'item', tone: 'primary', sublabel: 'Item master catalog' },
    { id: 'map', label: 'Barcode Enabled', value: String(mappedCount), icon: 'approve', tone: 'success', sublabel: 'Ready for scan billing' },
    { id: 'fmt', label: 'Label Format', value: '50 × 25 mm', icon: 'barcode', tone: 'orange', sublabel: 'Standard 2-inch thermal' },
    { id: 'qty', label: 'Selected Copies', value: selectedCopies, icon: 'print', tone: 'purple', sublabel: 'Labels in print queue' },
  ];

  const itemCols = useMemo<ColumnDef<DesktopBarcodeItemDto>[]>(
    () => [
      { accessorKey: 'itemCode', header: 'Item Code', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.itemCode}</span> },
      { accessorKey: 'itemName', header: 'Item Description' },
      { accessorKey: 'category', header: 'Category', cell: ({ row }) => row.original.category || '—' },
      { accessorKey: 'barcode', header: 'Barcode / EAN', cell: ({ row }) => <span className="erp-mono erp-fg-indigo">{row.original.barcode || '—'}</span> },
      { accessorKey: 'sellingPrice', header: 'Selling Price (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-success">{formatInr(Number(row.original.sellingPrice ?? 0))}</span>, meta: { align: 'right' } },
      { accessorKey: 'currentStock', header: 'Stock', cell: ({ row }) => <span className="erp-mono font-bold">{String(row.original.currentStock ?? 0)}</span>, meta: { align: 'right' } },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => (
          <ActionMenu items={[
            { id: 'prev', label: 'Print Label', icon: 'barcode', disabled: !canPrint, onSelect: () => setPreviewDoc({ code: row.original.barcode || row.original.itemCode, name: row.original.itemName }) },
            { id: 'edit', label: 'Edit Barcode', icon: 'edit', disabled: !canDesign, onSelect: () => { setEditBarcode(row.original); setBarcodeValue(row.original.barcode ?? ''); } },
          ]} />
        ),
        meta: { align: 'center' },
      },
    ],
    [canPrint, canDesign]
  );

  const scanCols = useMemo<ColumnDef<BarcodeScanLogDto>[]>(
    () => [
      { accessorKey: 'scannedAt', header: 'Date', cell: ({ row }) => formatBusinessDateTime(row.original.scannedAt) },
      { accessorKey: 'scannedCode', header: 'Scanned Code', cell: ({ row }) => <span className="erp-mono font-bold erp-fg-primary">{row.original.scannedCode}</span> },
      { accessorKey: 'matchType', header: 'Match Type', cell: ({ row }) => <StatusBadge status={row.original.matchType || (row.original.matched ? 'MATCHED' : 'UNMATCHED')} tone={row.original.matched ? 'success' : 'warning'} />, meta: { align: 'center' } },
      { id: 'match', header: 'Matched Item / Order', cell: ({ row }) => row.original.referenceNo || row.original.itemName || row.original.itemCode || '—' },
      { accessorKey: 'scannedBy', header: 'User', cell: ({ row }) => row.original.scannedBy || '—' },
    ],
    []
  );

  return (
    <>
      <RegisterPageTemplate
        title="Barcode & QR Label Studio"
        subtitle="Generate Code-128 barcodes, thermal adhesive stickers, and A4 multi-column sheets"
        icon="barcode"
        actions={
          <form className="flex flex-wrap items-center gap-2" onSubmit={(e: FormEvent) => { e.preventDefault(); if (scanCode.trim()) scanMut.mutate(); }}>
            <ErpInput placeholder="Scan USB Barcode Here to Test..." value={scanCode} onChange={(e) => setScanCode(e.target.value)} />
            <ErpButton type="submit" size="sm" roleVariant="secondary" icon="search">Test Scan</ErpButton>
            <ErpButton size="sm" roleVariant="secondary" icon="barcode" disabled={!canPrint} onClick={() => setOrderPickerOpen(true)}>Order Dispatch Label</ErpButton>
            <ErpButton size="sm" roleVariant="primary" icon="print" disabled={!canPrint || !filtered.length} onClick={() => { if (filtered[0]) setPreviewDoc({ code: filtered[0].barcode || filtered[0].itemCode, name: filtered[0].itemName }); }}>Print Thermal Labels</ErpButton>
            <ErpButton size="sm" roleVariant="secondary" icon="print" disabled={!canPrint} onClick={() => window.print()}>Print A4 Sheet</ErpButton>
            <ExportMenu
              onExportExcel={() => {
                const headers = ['Item Code', 'Item Name', 'Barcode', 'Category', 'Selling Price'];
                const out = filtered.map((i) => [i.itemCode, i.itemName, i.barcode ?? '', i.category ?? '', Number(i.sellingPrice ?? 0)]);
                triggerXlsxDownload('barcode-studio.xlsx', 'Barcodes', headers, out);
                recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'XLSX', moduleName: 'BARCODE', fileName: 'barcode-studio.xlsx', status: 'COMPLETED' });
              }}
              onExportCsv={() => {
                const headers = ['Item Code', 'Item Name', 'Barcode', 'Category', 'Selling Price'];
                const out = filtered.map((i) => [i.itemCode, i.itemName, i.barcode ?? '', i.category ?? '', i.sellingPrice ?? 0]);
                triggerCsvDownload('barcode-studio.csv', headers, out);
                recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'CSV', moduleName: 'BARCODE', fileName: 'barcode-studio.csv', status: 'COMPLETED' });
              }}
              onExportPdf={() => {
                const headers = ['Item Code', 'Item Name', 'Barcode', 'Category', 'Selling Price (₹)'];
                const out = filtered.map((i) => [i.itemCode, i.itemName, i.barcode ?? '', i.category ?? '', Number(i.sellingPrice ?? 0).toFixed(2)]);
                openPrintableRegisterPdf({ title: 'Barcode Studio Catalog', subtitle: `${out.length} item(s)`, headers, rows: out, moduleName: 'BARCODE' });
              }}
            />
          </form>
        }
        kpis={<KpiCardRow items={kpis} />}
        filters={
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex-1 min-w-64">
              <ErpInput placeholder="Search items by code, name, category, or barcode..." value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <FormField label="Copies" htmlFor="bs-cp"><ErpInput id="bs-cp" type="number" min="1" value={selectedCopies} onChange={(e) => setSelectedCopies(e.target.value)} /></FormField>
            <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => { void itemsQuery.refetch(); void scansQuery.refetch(); }}>Refresh</ErpButton>
          </div>
        }
        table={
          <div className="space-y-4">
            <ErpDataTable
              data={filtered}
              columns={itemCols}
              isLoading={itemsQuery.isLoading}
              onRowClick={(row) => setPreviewDoc({ code: row.barcode || row.itemCode, name: row.itemName })}
              emptyMessage="No Items Found"
            />
            <div className="erp-card p-3 space-y-2">
              <div className="flex items-center justify-between">
                <strong className="text-sm">Recent Item &amp; Order Scan Activity</strong>
                <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void scansQuery.refetch()}>Refresh Scans</ErpButton>
              </div>
              <ErpDataTable data={scansQuery.data ?? []} columns={scanCols} emptyMessage="No recent scans recorded." />
            </div>
          </div>
        }
      />

      <ModalFrame open={Boolean(editBarcode)} title={`Edit Barcode — ${editBarcode?.itemCode ?? ''}`} icon="barcode" onClose={() => setEditBarcode(null)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); updateBarcodeMut.mutate(); }}>
          <FormField label="Barcode / EAN-13" required htmlFor="eb-val">
            <div className="flex gap-2">
              <div className="flex-1"><ErpInput id="eb-val" value={barcodeValue} onChange={(e) => setBarcodeValue(e.target.value)} /></div>
              <ErpButton type="button" size="sm" roleVariant="secondary" icon="refresh" onClick={() => setBarcodeValue(generateEan13())}>Auto EAN-13</ErpButton>
            </div>
          </FormField>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setEditBarcode(null)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="save">Save Barcode</ErpButton></div>
        </form>
      </ModalFrame>

      <ModalFrame open={orderPickerOpen} title="Select Sales / Purchase Order for Dispatch Label" icon="barcode" size="md" onClose={() => setOrderPickerOpen(false)}>
        <div className="space-y-3 text-xs">
          <ErpInput placeholder="Search invoice number or party name..." value={orderSearch} onChange={(e) => setOrderSearch(e.target.value)} />
          <div className="max-h-72 overflow-y-auto space-y-1.5">
            {[
              ...(salesPickerQ.data ?? []).map((s) => ({ key: `S-${s.id}`, kind: 'SALE', doc: s.invoiceNo || String(s.id), party: s.customer?.name || s.customerName || '—' })),
              ...(purchPickerQ.data ?? []).map((p) => ({ key: `P-${p.id}`, kind: 'PURCHASE', doc: p.invoiceNo || String(p.id), party: p.supplier?.name || p.supplierName || '—' })),
            ]
              .filter((r) => !orderSearch.trim() || `${r.doc} ${r.party} ${r.kind}`.toLowerCase().includes(orderSearch.trim().toLowerCase()))
              .slice(0, 60)
              .map((r) => (
                <div key={r.key} className="erp-card p-2 flex items-center justify-between gap-2">
                  <div>
                    <span className="erp-mono font-bold erp-fg-primary">{r.doc}</span>
                    <span className="ml-2 erp-fg-neutral">{r.party}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={r.kind} tone={r.kind === 'SALE' ? 'info' : 'orange'} />
                    <ErpButton size="sm" roleVariant="primary" icon="barcode" onClick={() => { setOrderPickerOpen(false); setPreviewDoc({ code: r.doc, name: r.party }); }}>Select</ErpButton>
                  </div>
                </div>
              ))}
          </div>
        </div>
      </ModalFrame>

      {previewDoc ? <DispatchBarcodeModal open docNumber={previewDoc.code} partyName={previewDoc.name} onClose={() => setPreviewDoc(null)} /> : null}
    </>
  );
}
