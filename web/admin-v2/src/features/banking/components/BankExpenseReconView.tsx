import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu } from '../../../components/erp/ActionMenu';
import {
  ErpButton,
  ErpDatePicker,
  ErpInput,
  ErpSelect,
  ErpTextarea,
  FormField,
  StatusBadge,
} from '../../../components/erp/ErpControls';
import { ErpDataTable } from '../../../components/erp/ErpDataTable';
import { ExportMenu } from '../../../components/erp/ExportMenu';
import { KpiCardRow } from '../../../components/erp/KpiCardRow';
import { useToast } from '../../../components/erp/ToastProvider';
import { ModalFrame } from '../../../components/erp/dialogs/ErpModals';
import { apiRequest } from '../../../core/api/httpClient';
import type {
  FinanceEntryDto,
  FinanceEntryPageDto,
  FinanceMetricsDto,
  PurchaseReconDto,
  PurchaseReconMetricsDto,
  PurchaseReconPageDto,
  PurchaseReconSupplierDto,
} from '../../../core/api/bankingTypes';
import { formatBusinessDate, formatInr, todayBusinessIso } from '../../../core/clock/businessClock';
import { triggerCsvDownload } from '../../../core/export/exportCsv';

export function BankExpenseView({ initialMode = 'BANK' }: { initialMode?: 'BANK' | 'EXPENSE' }) {
  const [mode, setMode] = useState<'BANK' | 'EXPENSE'>(initialMode);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [editItem, setEditItem] = useState<Partial<FinanceEntryDto> | null>(null);
  const { pushToast } = useToast();
  const qc = useQueryClient();

  const metricsQ = useQuery({
    queryKey: ['ops', 'finance', 'metrics'],
    queryFn: async ({ signal }) => (await apiRequest<FinanceMetricsDto>('/api/operations/finance/metrics', { signal })).data,
  });

  const listQ = useQuery({
    queryKey: ['ops', 'finance', 'page', mode, page, search],
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams({ mode, page: String(page - 1), size: '25' });
      if (search.trim()) p.set('q', search.trim());
      return (await apiRequest<FinanceEntryPageDto>(`/api/operations/finance/page?${p.toString()}`, { signal })).data;
    },
  });

  const saveMut = useMutation({
    mutationFn: async (item: Partial<FinanceEntryDto>) =>
      apiRequest('/api/operations/finance', { method: item.id ? 'PUT' : 'POST', body: item }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: `${mode === 'BANK' ? 'Bank Entry' : 'Expense'} Saved` });
      setEditItem(null);
      void qc.invalidateQueries({ queryKey: ['ops', 'finance'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const delMut = useMutation({
    mutationFn: async (row: FinanceEntryDto) =>
      apiRequest(`/api/operations/finance/${row.id}?rowVersion=${row.rowVersion ?? 0}`, { method: 'DELETE' }),
    onSuccess: () => {
      pushToast({ tone: 'info', title: 'Entry Deleted' });
      void qc.invalidateQueries({ queryKey: ['ops', 'finance'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Delete Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const rows = listQ.data?.rows ?? [];
  const m = metricsQ.data;

  const cols = useMemo<ColumnDef<FinanceEntryDto & { id: number }>[]>(() => [
    { accessorKey: 'voucherDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.voucherDate) },
    { accessorKey: mode === 'BANK' ? 'voucherType' : 'category', header: mode === 'BANK' ? 'Type' : 'Category', cell: ({ row }) => <StatusBadge status={(mode === 'BANK' ? row.original.voucherType : row.original.category) || mode} tone="info" />, meta: { align: 'center' } },
    { accessorKey: 'notes', header: 'Description', cell: ({ row }) => row.original.notes || '—' },
    { accessorKey: 'accountName', header: 'Account' },
    { accessorKey: 'paymentMode', header: 'Mode' },
    { accessorKey: 'referenceNo', header: 'Reference', cell: ({ row }) => <span className="erp-mono">{row.original.referenceNo || '—'}</span> },
    { accessorKey: 'amount', header: 'Amount', cell: ({ row }) => <span className={`erp-mono font-bold ${row.original.voucherType === 'DEPOSIT' ? 'erp-fg-success' : 'erp-fg-danger'}`}>{formatInr(row.original.amount ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'statementReference', header: 'Match / Link', cell: ({ row }) => <span className="erp-mono erp-fg-primary">{row.original.statementReference || row.original.linkedDocumentNo || '—'}</span> },
    {
      id: 'actions',
      header: 'Actions',
      cell: ({ row }) => (
        <ActionMenu items={[
          { id: 'edit', label: 'Edit', icon: 'edit', onSelect: () => setEditItem(row.original) },
          { id: 'del', label: 'Delete', icon: 'delete', dividerBefore: true, onSelect: () => delMut.mutate(row.original) },
        ]} />
      ),
      meta: { align: 'center' },
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [mode]);

  const exportCsv = () =>
    triggerCsvDownload(`finance-${mode.toLowerCase()}.csv`, ['Date', 'Type/Category', 'Description', 'Account', 'Mode', 'Reference', 'Amount'], rows.map((r) => [r.voucherDate, mode === 'BANK' ? r.voucherType : r.category, r.notes, r.accountName, r.paymentMode, r.referenceNo, r.amount]));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2">
          <ErpButton size="sm" roleVariant={mode === 'BANK' ? 'primary' : 'ghost'} onClick={() => { setMode('BANK'); setPage(1); }}>Bank Entry</ErpButton>
          <ErpButton size="sm" roleVariant={mode === 'EXPENSE' ? 'primary' : 'ghost'} onClick={() => { setMode('EXPENSE'); setPage(1); }}>Expense Entry</ErpButton>
        </div>
        <div className="flex gap-2">
          <ErpButton size="sm" roleVariant="create" icon="create" onClick={() => setEditItem({ voucherType: mode === 'BANK' ? 'DEPOSIT' : 'EXPENSE', voucherDate: todayBusinessIso(), paymentMode: 'BANK', amount: 0 })}>
            {mode === 'BANK' ? 'Add Entry' : 'Add Expense'}
          </ErpButton>
          <ExportMenu onExportExcel={exportCsv} />
        </div>
      </div>

      <KpiCardRow items={mode === 'BANK' ? [
        { id: 'bal', label: 'Cash & Bank Position', value: formatInr(m?.bankBalance ?? 0), icon: 'bank', tone: 'primary' },
        { id: 'in', label: 'Inflows', value: formatInr(m?.credits ?? 0), icon: 'amount', tone: 'success' },
        { id: 'out', label: 'Outflows', value: formatInr(m?.debits ?? 0), icon: 'wallet', tone: 'danger' },
        { id: 'pen', label: 'Pending Reconcile', value: String(m?.pendingReconcile ?? 0), icon: 'warning', tone: 'orange' },
      ] : [
        { id: 'mo', label: 'Expenses (This Month)', value: formatInr(m?.expenseMonth ?? 0), icon: 'payment', tone: 'danger' },
        { id: 'yr', label: 'Expenses (This Year)', value: formatInr(m?.expenseYear ?? 0), icon: 'statement', tone: 'orange' },
        { id: 'top', label: 'Top Category', value: m?.topExpenseCategory || '—', icon: 'tag', tone: 'purple', sublabel: formatInr(m?.topExpenseAmount ?? 0) },
        { id: 'pen', label: 'Pending Reconcile', value: String(m?.pendingReconcile ?? 0), icon: 'warning', tone: 'teal' },
      ]} />

      <ErpInput placeholder="Search description, reference, account..." value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />

      <ErpDataTable data={rows.map((r, i) => ({ ...r, id: r.id ?? i }))} columns={cols} page={page} pageSize={25} totalRows={listQ.data?.totalRows ?? rows.length} onPageChange={setPage} hideCsvButton onExportCsv={exportCsv} />

      <ModalFrame open={Boolean(editItem)} title={editItem?.id ? 'Edit Entry' : `New ${mode === 'BANK' ? 'Bank Entry' : 'Expense'}`} icon="payment" onClose={() => setEditItem(null)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); if (editItem) saveMut.mutate(editItem); }}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Date" required htmlFor="fe-dt"><ErpDatePicker value={editItem?.voucherDate ?? ''} onChange={(v) => setEditItem((p) => ({ ...p, voucherDate: v }))} /></FormField>
            {mode === 'BANK' ? (
              <FormField label="Type" htmlFor="fe-ty">
                <ErpSelect id="fe-ty" value={editItem?.voucherType ?? 'DEPOSIT'} onChange={(e) => setEditItem((p) => ({ ...p, voucherType: e.target.value }))}>
                  <option value="DEPOSIT">DEPOSIT</option>
                  <option value="WITHDRAWAL">WITHDRAWAL</option>
                </ErpSelect>
              </FormField>
            ) : (
              <FormField label="Category" required htmlFor="fe-cat"><ErpInput id="fe-cat" value={editItem?.category ?? ''} onChange={(e) => setEditItem((p) => ({ ...p, category: e.target.value }))} /></FormField>
            )}
            <FormField label="Account" htmlFor="fe-ac"><ErpInput id="fe-ac" value={editItem?.accountName ?? ''} onChange={(e) => setEditItem((p) => ({ ...p, accountName: e.target.value }))} /></FormField>
            <FormField label="Payment Mode" htmlFor="fe-md"><ErpInput id="fe-md" value={editItem?.paymentMode ?? ''} onChange={(e) => setEditItem((p) => ({ ...p, paymentMode: e.target.value }))} /></FormField>
            <FormField label="Reference No." htmlFor="fe-rf"><ErpInput id="fe-rf" value={editItem?.referenceNo ?? ''} onChange={(e) => setEditItem((p) => ({ ...p, referenceNo: e.target.value }))} /></FormField>
            <FormField label="Amount (₹)" required htmlFor="fe-am"><ErpInput id="fe-am" type="number" step="0.01" value={String(editItem?.amount ?? 0)} onChange={(e) => setEditItem((p) => ({ ...p, amount: Number(e.target.value) || 0 }))} /></FormField>
          </div>
          <FormField label="Description" required htmlFor="fe-nt"><ErpTextarea id="fe-nt" value={editItem?.notes ?? ''} onChange={(e) => setEditItem((p) => ({ ...p, notes: e.target.value }))} /></FormField>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setEditItem(null)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="save">Save</ErpButton></div>
        </form>
      </ModalFrame>
    </div>
  );
}

export function PurchaseReconView() {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [editRow, setEditRow] = useState<Partial<PurchaseReconDto> | null>(null);
  const { pushToast } = useToast();
  const qc = useQueryClient();

  const metricsQ = useQuery({
    queryKey: ['purchase-recon', 'metrics'],
    queryFn: async ({ signal }) => (await apiRequest<PurchaseReconMetricsDto>('/api/purchase-recon/metrics', { signal })).data,
  });

  const listQ = useQuery({
    queryKey: ['purchase-recon', 'page', page, search, status],
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams({ page: String(page - 1), size: '25' });
      if (search.trim()) p.set('q', search.trim());
      if (status) p.set('status', status);
      return (await apiRequest<PurchaseReconPageDto>(`/api/purchase-recon/records/page?${p.toString()}`, { signal })).data;
    },
  });

  const saveMut = useMutation({
    mutationFn: async (r: Partial<PurchaseReconDto>) =>
      apiRequest(r.id ? `/api/purchase-recon/records/${r.id}` : '/api/purchase-recon/records', { method: r.id ? 'PUT' : 'POST', body: r }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Purchase Recon Saved' });
      setEditRow(null);
      void qc.invalidateQueries({ queryKey: ['purchase-recon'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const rows = listQ.data?.rows ?? [];
  const m = metricsQ.data;

  const cols = useMemo<ColumnDef<PurchaseReconDto & { id: number }>[]>(() => [
    { accessorKey: 'reference', header: 'System Ref', cell: ({ row }) => <span className="erp-mono font-bold erp-fg-primary">{row.original.reference}</span> },
    { accessorKey: 'invoiceDate', header: 'Invoice Date', cell: ({ row }) => formatBusinessDate(row.original.invoiceDate) },
    { accessorKey: 'supplierName', header: 'Recon Supplier' },
    { accessorKey: 'supplierInvoiceNo', header: 'Supplier Invoice' },
    { accessorKey: 'invoiceValue', header: 'Invoice Value', cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(row.original.invoiceValue ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'linkedAmount', header: 'Linked Ref', cell: ({ row }) => <span className="erp-mono erp-fg-success">{formatInr(row.original.linkedAmount ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'balance', header: 'Balance', cell: ({ row }) => <span className="erp-mono erp-fg-danger">{formatInr(row.original.balance ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'OPEN'} />, meta: { align: 'center' } },
    { accessorKey: 'source', header: 'Source' },
    {
      id: 'actions',
      header: 'Actions',
      cell: ({ row }) => <ErpButton size="sm" roleVariant="edit" icon="edit" onClick={() => setEditRow(row.original)}>Edit</ErpButton>,
      meta: { align: 'center' },
    },
  ], []);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap justify-between gap-2">
        <div className="flex flex-wrap gap-2 flex-1">
          <div className="flex-1 min-w-56"><ErpInput placeholder="Search PRC ref, supplier, GSTIN, invoice..." value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} /></div>
          <ErpSelect value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">All Status</option>
            {['OPEN', 'PARTIAL', 'RECONCILED', 'NEEDS REVIEW'].map((s) => <option key={s} value={s}>{s}</option>)}
          </ErpSelect>
        </div>
        <ErpButton size="sm" roleVariant="create" icon="create" onClick={() => setEditRow({ invoiceDate: todayBusinessIso(), taxableValue: 0, invoiceValue: 0 })}>New Purchase Recon</ErpButton>
      </div>

      <KpiCardRow items={[
        { id: 't', label: 'Total', value: String(m?.total ?? 0), icon: 'reconcile', tone: 'primary' },
        { id: 'o', label: 'Open', value: String(m?.open ?? 0), icon: 'warning', tone: 'warning' },
        { id: 'p', label: 'Partial', value: String(m?.partial ?? 0), icon: 'clock', tone: 'orange' },
        { id: 'r', label: 'Reconciled', value: String(m?.reconciled ?? 0), icon: 'approve', tone: 'success' },
        { id: 'rv', label: 'Needs Review', value: String(m?.review ?? 0), icon: 'warning', tone: 'danger' },
        { id: 'ou', label: 'Outstanding', value: formatInr(m?.outstandingValue ?? 0), icon: 'wallet', tone: 'teal' },
      ]} />

      <ErpDataTable data={rows.map((r, i) => ({ ...r, id: r.id ?? i }))} columns={cols} page={page} pageSize={25} totalRows={listQ.data?.totalRows ?? rows.length} onPageChange={setPage} />

      <ModalFrame open={Boolean(editRow)} title={editRow?.id ? `Edit ${editRow.reference ?? ''}` : 'New Purchase Recon'} icon="reconcile" onClose={() => setEditRow(null)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); if (editRow) saveMut.mutate(editRow); }}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Supplier Name" required htmlFor="pr-sn"><ErpInput id="pr-sn" value={editRow?.supplierName ?? ''} onChange={(e) => setEditRow((p) => ({ ...p, supplierName: e.target.value }))} /></FormField>
            <FormField label="Supplier Invoice No." required htmlFor="pr-in"><ErpInput id="pr-in" value={editRow?.supplierInvoiceNo ?? ''} onChange={(e) => setEditRow((p) => ({ ...p, supplierInvoiceNo: e.target.value }))} /></FormField>
            <FormField label="Invoice Date" htmlFor="pr-dt"><ErpDatePicker value={editRow?.invoiceDate ?? ''} onChange={(v) => setEditRow((p) => ({ ...p, invoiceDate: v }))} /></FormField>
            <FormField label="Taxable Value" htmlFor="pr-tv"><ErpInput id="pr-tv" type="number" step="0.01" value={String(editRow?.taxableValue ?? 0)} onChange={(e) => setEditRow((p) => ({ ...p, taxableValue: Number(e.target.value) || 0 }))} /></FormField>
            <FormField label="Invoice Value" required htmlFor="pr-iv"><ErpInput id="pr-iv" type="number" step="0.01" value={String(editRow?.invoiceValue ?? 0)} onChange={(e) => setEditRow((p) => ({ ...p, invoiceValue: Number(e.target.value) || 0 }))} /></FormField>
          </div>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setEditRow(null)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="save">Save</ErpButton></div>
        </form>
      </ModalFrame>
    </div>
  );
}

export function ReconSupplierView() {
  const [search, setSearch] = useState('');
  const [editSup, setEditSup] = useState<Partial<PurchaseReconSupplierDto> | null>(null);
  const { pushToast } = useToast();
  const qc = useQueryClient();

  const supQ = useQuery({
    queryKey: ['purchase-recon', 'suppliers', search],
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams();
      if (search.trim()) p.set('q', search.trim());
      const res = await apiRequest<PurchaseReconSupplierDto[]>(`/api/purchase-recon/suppliers${p.toString() ? `?${p.toString()}` : ''}`, { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const saveMut = useMutation({
    mutationFn: async (s: Partial<PurchaseReconSupplierDto>) =>
      apiRequest(s.id ? `/api/purchase-recon/suppliers/${s.id}` : '/api/purchase-recon/suppliers', { method: s.id ? 'PUT' : 'POST', body: s }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Recon Supplier Saved' });
      setEditSup(null);
      void qc.invalidateQueries({ queryKey: ['purchase-recon', 'suppliers'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const rows = supQ.data ?? [];
  const totalRecs = rows.reduce((s, r) => s + Number(r.reconCount ?? 0), 0);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap justify-between gap-2">
        <div className="flex-1 min-w-56"><ErpInput placeholder="Search ref, name, GSTIN, phone..." value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        <ErpButton size="sm" roleVariant="create" icon="create" onClick={() => setEditSup({ legalName: '', status: 'ACTIVE' })}>New Recon Supplier</ErpButton>
      </div>
      <KpiCardRow items={[
        { id: 'tot', label: 'Total Suppliers', value: String(rows.length), icon: 'supplier', tone: 'primary' },
        { id: 'act', label: 'Active', value: String(rows.filter((r) => r.status !== 'INACTIVE').length), icon: 'approve', tone: 'success' },
        { id: 'imp', label: 'Imported', value: String(rows.filter((r) => (r.source ?? '').toUpperCase().includes('IMPORT')).length), icon: 'import', tone: 'purple' },
        { id: 'rec', label: 'Recon Records', value: String(totalRecs), icon: 'reconcile', tone: 'orange' },
      ]} />
      <ErpDataTable
        data={rows.map((r, i) => ({ ...r, id: r.id ?? i }))}
        columns={[
          { accessorKey: 'reference', header: 'Reference' },
          { accessorKey: 'legalName', header: 'Legal / Trade Name' },
          { accessorKey: 'gstin', header: 'GSTIN' },
          { accessorKey: 'phone', header: 'Phone' },
          { accessorKey: 'reconCount', header: 'Recon Records', meta: { align: 'center' } },
          { accessorKey: 'source', header: 'Source' },
          { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'ACTIVE'} />, meta: { align: 'center' } },
          { id: 'act', header: 'Actions', cell: ({ row }) => <ErpButton size="sm" roleVariant="edit" icon="edit" onClick={() => setEditSup(row.original)}>Edit</ErpButton>, meta: { align: 'center' } },
        ]}
      />
      <ModalFrame open={Boolean(editSup)} title={editSup?.id ? 'Edit Recon Supplier' : 'New Recon Supplier'} icon="supplier" onClose={() => setEditSup(null)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); if (editSup) saveMut.mutate(editSup); }}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Trade / Legal Name" required htmlFor="rs-ln"><ErpInput id="rs-ln" value={editSup?.legalName ?? ''} onChange={(e) => setEditSup((p) => ({ ...p, legalName: e.target.value }))} /></FormField>
            <FormField label="GSTIN" htmlFor="rs-gs"><ErpInput id="rs-gs" value={editSup?.gstin ?? ''} onChange={(e) => setEditSup((p) => ({ ...p, gstin: e.target.value.toUpperCase() }))} /></FormField>
            <FormField label="Phone" htmlFor="rs-ph"><ErpInput id="rs-ph" value={editSup?.phone ?? ''} onChange={(e) => setEditSup((p) => ({ ...p, phone: e.target.value }))} /></FormField>
            <FormField label="Email" htmlFor="rs-em"><ErpInput id="rs-em" type="email" value={editSup?.email ?? ''} onChange={(e) => setEditSup((p) => ({ ...p, email: e.target.value }))} /></FormField>
          </div>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setEditSup(null)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="save">Save</ErpButton></div>
        </form>
      </ModalFrame>
    </div>
  );
}
