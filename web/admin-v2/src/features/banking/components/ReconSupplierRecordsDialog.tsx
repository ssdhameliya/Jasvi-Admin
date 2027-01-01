import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ErpButton, ErpInput, StatusBadge } from '../../../components/erp/ErpControls';
import { ErpDataTable } from '../../../components/erp/ErpDataTable';
import { ExportMenu } from '../../../components/erp/ExportMenu';
import { ModalFrame } from '../../../components/erp/dialogs/ErpModals';
import { apiRequest } from '../../../core/api/httpClient';
import type { PurchaseReconDto, PurchaseReconSupplierDto } from '../../../core/api/bankingTypes';
import { formatBusinessDate, formatInr } from '../../../core/clock/businessClock';
import { triggerCsvDownload, triggerXlsxDownload } from '../../../core/export/exportCsv';
import { openPrintableRegisterPdf } from '../../../core/export/exportRegister';
import { useDeepLink } from '../../../core/navigation/deepLinkRouter';
import { useSettings } from '../../../core/settings/settingsStore';

export function ReconSupplierRecordsDialog({
  supplier,
  onClose,
}: {
  supplier: PurchaseReconSupplierDto | null;
  onClose: () => void;
}) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const { openDeepLink } = useDeepLink();
  const { state: settings } = useSettings();

  const recordsQ = useQuery({
    queryKey: ['purchase-recon', 'supplier-records', supplier?.id],
    enabled: Boolean(supplier?.id),
    queryFn: async ({ signal }) => {
      const res = await apiRequest<PurchaseReconDto[]>(`/api/purchase-recon/suppliers/${supplier?.id ?? 0}/records`, { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = recordsQ.data ?? [];
    if (!q) return list;
    return list.filter((r) => {
      const haystack: unknown[] = [
        r.reference,
        r.supplierInvoiceNo,
        r.invoiceDate,
        r.notes,
        r.status,
        r.source,
        r.invoiceValue,
        r.taxableValue,
      ];
      for (const lk of r.bankLinks ?? []) {
        haystack.push(lk.bankReference, lk.financeVoucherNo, lk.allocatedAmount);
      }
      return haystack.filter((v) => v !== null && v !== undefined).some((v) => String(v).toLowerCase().includes(q));
    });
  }, [recordsQ.data, search]);

  const paged = useMemo(() => filtered.slice((page - 1) * pageSize, page * pageSize), [filtered, page, pageSize]);

  const exportHeaders = [
    'System Ref',
    'Supplier Invoice',
    'Invoice Date',
    'Taxable Value',
    'CGST',
    'SGST',
    'IGST',
    'Other Adj',
    'Invoice Total',
    'Linked Amount',
    'Balance',
    'Status',
    'Notes',
  ];

  const exportRows = () => filtered.map((r) => [
    r.reference ?? '',
    r.supplierInvoiceNo ?? '',
    formatBusinessDate(r.invoiceDate),
    Number(r.taxableValue ?? 0),
    Number(r.cgst ?? 0),
    Number(r.sgst ?? 0),
    Number(r.igst ?? 0),
    Number(r.otherAdjustment ?? 0),
    Number(r.invoiceValue ?? 0),
    Number(r.linkedAmount ?? 0),
    Number(r.balance ?? 0),
    r.status ?? '',
    r.notes ?? '',
  ]);

  const safeName = (supplier?.legalName || supplier?.reference || 'supplier').replace(/[^A-Za-z0-9_-]+/g, '_');

  const exportExcel = () => {
    triggerXlsxDownload(`Purchase_Recon_${safeName}.xlsx`, 'Purchase Recon Records', exportHeaders, exportRows());
  };

  const exportPdf = () => {
    openPrintableRegisterPdf({
      title: `Purchase Recon Records — ${supplier?.legalName ?? ''}`,
      companyName: settings.companyName,
      subtitle: `${filtered.length} record(s) • Ref: ${supplier?.reference || 'N/A'} • GSTIN: ${supplier?.gstin || 'N/A'}`,
      headers: ['System Ref', 'Supplier Invoice', 'Invoice Date', 'Taxable', 'Other Adj', 'Total Value', 'Status', 'Notes'],
      rows: filtered.map((r) => [
        r.reference ?? '',
        r.supplierInvoiceNo ?? '',
        formatBusinessDate(r.invoiceDate),
        formatInr(r.taxableValue ?? 0),
        formatInr(r.otherAdjustment ?? 0),
        formatInr(r.invoiceValue ?? 0),
        r.status ?? '',
        r.notes ?? '',
      ]),
      moduleName: 'RECON_SUPPLIER',
    });
  };

  const exportCsv = () => {
    triggerCsvDownload(`Purchase_Recon_${safeName}.csv`, exportHeaders, exportRows());
  };

  const cols = useMemo<ColumnDef<PurchaseReconDto & { id: number }>[]>(() => [
    {
      accessorKey: 'reference',
      header: 'System Ref',
      cell: ({ row }) => (
        <ErpButton
          size="sm"
          roleVariant="ghost"
          onClick={() => {
            onClose();
            openDeepLink({ moduleKey: 'PURCHASE_RECON', reference: row.original.reference ?? '', source: 'Recon Supplier' });
          }}
        >
          <span className="erp-mono font-bold erp-fg-primary">{row.original.reference || `#${row.original.id}`}</span>
        </ErpButton>
      ),
    },
    { accessorKey: 'supplierInvoiceNo', header: 'Supplier Invoice' },
    { accessorKey: 'invoiceDate', header: 'Invoice Date', cell: ({ row }) => formatBusinessDate(row.original.invoiceDate) },
    { accessorKey: 'taxableValue', header: 'Taxable Value', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.taxableValue ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'cgst', header: 'CGST', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.cgst ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'sgst', header: 'SGST', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.sgst ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'igst', header: 'IGST', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.igst ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'otherAdjustment', header: 'Other Adj', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.otherAdjustment ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'invoiceValue', header: 'Total Value', cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(row.original.invoiceValue ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'OPEN'} />, meta: { align: 'center' } },
    {
      id: 'linkedDocuments',
      header: 'Linked Documents',
      cell: ({ row }) => {
        const links = row.original.bankLinks ?? [];
        if (links.length === 0) return <span>—</span>;
        return (
          <div className="flex flex-col gap-0.5">
            {links.map((lk, idx) => (
              <div key={lk.allocationId ?? idx} className="flex flex-wrap items-center gap-1">
                {lk.bankReference ? (
                  <ErpButton
                    size="sm"
                    roleVariant="ghost"
                    icon="bank"
                    onClick={() => {
                      onClose();
                      openDeepLink({ moduleKey: 'BANK_STATEMENT', reference: lk.bankReference ?? '', source: 'Recon Supplier' });
                    }}
                  >
                    <span className="erp-mono erp-fg-primary">Bank: {lk.bankReference}</span>
                  </ErpButton>
                ) : null}
                {lk.financeVoucherNo ? (
                  <ErpButton
                    size="sm"
                    roleVariant="ghost"
                    icon="payment"
                    onClick={() => {
                      onClose();
                      openDeepLink({ moduleKey: 'EXPENSE', reference: lk.financeVoucherNo ?? '', source: 'Recon Supplier' });
                    }}
                  >
                    <span className="erp-mono erp-fg-teal">Exp: {lk.financeVoucherNo}</span>
                  </ErpButton>
                ) : null}
              </div>
            ))}
          </div>
        );
      },
    },
    { accessorKey: 'notes', header: 'Notes', cell: ({ row }) => row.original.notes || '—' },
  ], [onClose, openDeepLink]);

  return (
    <ModalFrame
      open={Boolean(supplier)}
      size="xl"
      title={`Purchase Recon Records - ${supplier?.legalName ?? ''}`}
      subtitle={`${supplier?.legalName ?? ''} • Ref: ${supplier?.reference || 'N/A'} • GSTIN: ${supplier?.gstin || 'N/A'}`}
      icon="reconcile"
      onClose={onClose}
    >
      <div className="space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={`${filtered.length} total records`} tone="indigo" />
            <div className="erp-w-search-md">
              <ErpInput
                placeholder="Search reference, invoice no, notes, amounts..."
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                onKeyDown={(e) => { if (e.key === 'Escape') { setSearch(''); setPage(1); } }}
              />
            </div>
            <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => { setSearch(''); setPage(1); }}>Reset</ErpButton>
            <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void recordsQ.refetch()}>Refresh</ErpButton>
          </div>
          <div className="flex flex-wrap gap-2">
            <ErpButton size="sm" roleVariant="secondary" icon="export" disabled={filtered.length === 0} onClick={exportCsv}>Export CSV</ErpButton>
            <ExportMenu disabled={filtered.length === 0} onExportExcel={exportExcel} onExportCsv={exportCsv} onExportPdf={exportPdf} />
          </div>
        </div>
        <ErpDataTable
          data={paged.map((r, i) => ({ ...r, id: r.id ?? i }))}
          columns={cols}
          isLoading={recordsQ.isLoading}
          page={page}
          pageSize={pageSize}
          pageSizeOptions={[25, 50, 100, 200]}
          onPageSizeChange={(n) => { setPageSize(n); setPage(1); }}
          totalRows={filtered.length}
          onPageChange={setPage}
          hideCsvButton
          emptyMessage="No purchase reconciliation records linked to this supplier."
        />
      </div>
    </ModalFrame>
  );
}
