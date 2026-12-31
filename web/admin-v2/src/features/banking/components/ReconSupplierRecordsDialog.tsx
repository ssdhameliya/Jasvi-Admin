import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ErpButton, ErpInput, StatusBadge } from '../../../components/erp/ErpControls';
import { ErpDataTable } from '../../../components/erp/ErpDataTable';
import { KpiCardRow } from '../../../components/erp/KpiCardRow';
import { ModalFrame } from '../../../components/erp/dialogs/ErpModals';
import { apiRequest } from '../../../core/api/httpClient';
import type { PurchaseReconDto, PurchaseReconSupplierDto } from '../../../core/api/bankingTypes';
import { formatBusinessDate, formatInr } from '../../../core/clock/businessClock';
import { triggerCsvDownload } from '../../../core/export/exportCsv';
import { useDeepLink } from '../../../core/navigation/deepLinkRouter';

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
    return list.filter((r) =>
      [r.reference, r.supplierInvoiceNo, r.status, r.source, ...(r.bankLinks ?? []).map((l) => l.bankReference)]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [recordsQ.data, search]);

  const totals = useMemo(() => {
    let inv = 0;
    let linked = 0;
    let bal = 0;
    for (const r of filtered) {
      inv += Number(r.invoiceValue ?? 0);
      linked += Number(r.linkedAmount ?? 0);
      bal += Number(r.balance ?? 0);
    }
    return { inv, linked, bal };
  }, [filtered]);

  const paged = useMemo(() => filtered.slice((page - 1) * pageSize, page * pageSize), [filtered, page, pageSize]);

  const exportCsv = () => {
    triggerCsvDownload(
      `recon-supplier-${supplier?.reference || supplier?.id || 'records'}.csv`,
      ['System Ref', 'Invoice Date', 'Supplier Invoice', 'Taxable', 'CGST', 'SGST', 'IGST', 'Invoice Value', 'Linked Amount', 'Balance', 'Status', 'Bank Refs'],
      filtered.map((r) => [
        r.reference ?? '',
        r.invoiceDate ?? '',
        r.supplierInvoiceNo ?? '',
        r.taxableValue ?? 0,
        r.cgst ?? 0,
        r.sgst ?? 0,
        r.igst ?? 0,
        r.invoiceValue ?? 0,
        r.linkedAmount ?? 0,
        r.balance ?? 0,
        r.status ?? '',
        (r.bankLinks ?? []).map((b) => b.bankReference).filter(Boolean).join('; '),
      ])
    );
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
    { accessorKey: 'invoiceDate', header: 'Invoice Date', cell: ({ row }) => formatBusinessDate(row.original.invoiceDate) },
    { accessorKey: 'supplierInvoiceNo', header: 'Supplier Invoice' },
    { accessorKey: 'taxableValue', header: 'Taxable', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.taxableValue ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'cgst', header: 'CGST', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.cgst ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'sgst', header: 'SGST', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.sgst ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'igst', header: 'IGST', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.igst ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'invoiceValue', header: 'Invoice Value', cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(row.original.invoiceValue ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'linkedAmount', header: 'Linked Amount', cell: ({ row }) => <span className="erp-mono erp-fg-success">{formatInr(row.original.linkedAmount ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'balance', header: 'Balance', cell: ({ row }) => <span className="erp-mono erp-fg-danger">{formatInr(row.original.balance ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'OPEN'} />, meta: { align: 'center' } },
    {
      id: 'bankLink',
      header: 'Bank Link',
      cell: ({ row }) => {
        const links = row.original.bankLinks ?? [];
        if (links.length === 0) return <span>—</span>;
        return (
          <div className="flex flex-wrap gap-1">
            {links.map((lk, idx) => (
              <ErpButton
                key={lk.allocationId ?? idx}
                size="sm"
                roleVariant="ghost"
                onClick={() => {
                  onClose();
                  openDeepLink({
                    moduleKey: lk.financeVoucherNo ? 'BANK_ENTRY' : 'BANK_STATEMENT',
                    reference: lk.bankReference || lk.financeVoucherNo || '',
                    source: 'Recon Supplier',
                  });
                }}
              >
                <span className="erp-mono erp-fg-indigo">{lk.bankReference || lk.financeVoucherNo || 'Link'}</span>
              </ErpButton>
            ))}
          </div>
        );
      },
    },
  ], [onClose, openDeepLink]);

  return (
    <ModalFrame
      open={Boolean(supplier)}
      size="xl"
      title={`Supplier Recon Records — ${supplier?.legalName ?? ''}`}
      subtitle={[supplier?.reference, supplier?.gstin].filter(Boolean).join(' • ') || undefined}
      icon="reconcile"
      onClose={onClose}
    >
      <div className="space-y-3 text-xs">
        <KpiCardRow items={[
          { id: 'cnt', label: 'Total Records', value: String(filtered.length), icon: 'reconcile', tone: 'primary' },
          { id: 'inv', label: 'Invoice Value', value: formatInr(totals.inv), icon: 'statement', tone: 'indigo' },
          { id: 'lnk', label: 'Linked Amount', value: formatInr(totals.linked), icon: 'approve', tone: 'success' },
          { id: 'bal', label: 'Balance Due', value: formatInr(totals.bal), icon: 'wallet', tone: totals.bal > 0.01 ? 'danger' : 'success' },
        ]} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="erp-w-search-md">
              <ErpInput
                placeholder="Search PRC ref, invoice, status, bank ref..."
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              />
            </div>
            <ErpButton size="sm" roleVariant="secondary" icon="filter" onClick={() => { setSearch(''); setPage(1); }}>Reset</ErpButton>
            <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void recordsQ.refetch()}>Refresh</ErpButton>
          </div>
          <ErpButton size="sm" roleVariant="secondary" icon="export" disabled={filtered.length === 0} onClick={exportCsv}>Export CSV</ErpButton>
        </div>
        <ErpDataTable
          data={paged.map((r, i) => ({ ...r, id: r.id ?? i }))}
          columns={cols}
          isLoading={recordsQ.isLoading}
          page={page}
          pageSize={pageSize}
          pageSizeOptions={[25, 50, 100]}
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
