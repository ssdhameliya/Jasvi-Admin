import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu, type ActionMenuItem } from '../../../components/erp/ActionMenu';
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
import { apiRequest, fetchAuthenticatedBlob, uploadBinary } from '../../../core/api/httpClient';
import type {
  BankLinkDto,
  FinanceEntryDto,
  FinanceEntryPageDto,
  FinanceMetricsDto,
  PurchaseReconDto,
  PurchaseReconMetricsDto,
  PurchaseReconPageDto,
  PurchaseReconSupplierDto,
} from '../../../core/api/bankingTypes';
import { useAuth } from '../../../core/auth/permissions';
import { formatBusinessDate, formatBusinessDateTime, formatInr, todayBusinessIso } from '../../../core/clock/businessClock';
import { triggerCsvDownload } from '../../../core/export/exportCsv';
import { fetchAllFilteredPages, openPrintableRegisterPdf } from '../../../core/export/exportRegister';
import { useLookupValues } from '../../../core/lookups/useLookups';
import { useDeepLink } from '../../../core/navigation/deepLinkRouter';
import { useSettings } from '../../../core/settings/settingsStore';
import { validateGstin } from '../../../core/validation/gstin';
import { LinkedRecordsModal } from './BankActionModals';
import { ReconSupplierRecordsDialog } from './ReconSupplierRecordsDialog';

interface AttachmentRow {
  id: number;
  fileName?: string;
  createdBy?: string;
  createdAt?: string;
}

interface GstVerifyResponse {
  gstin?: string;
  legalName?: string;
  tradeName?: string;
  status?: string;
  address?: string;
}

function isPendingApprovalData(data: unknown): boolean {
  if (!data || typeof data !== 'object') return false;
  const s = String((data as { status?: string; code?: string }).status ?? (data as { code?: string }).code ?? '').toUpperCase();
  return s === 'PENDING_APPROVAL';
}

function isFinanceReconciled(row: FinanceEntryDto): boolean {
  return Boolean(row.reconciled || row.statementTransactionId != null || row.statementReference);
}

export function BankExpenseView({ initialMode = 'BANK' }: { initialMode?: 'BANK' | 'EXPENSE' }) {
  const [mode, setMode] = useState<'BANK' | 'EXPENSE'>(initialMode);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [exporting, setExporting] = useState(false);

  const [editItem, setEditItem] = useState<Partial<FinanceEntryDto> | null>(null);
  const [detailItem, setDetailItem] = useState<FinanceEntryDto | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FinanceEntryDto | null>(null);
  const [linkageTxId, setLinkageTxId] = useState<number | null>(null);

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { openDeepLink } = useDeepLink();
  const { hasPermission } = useAuth();
  const { state: settings, getSetting } = useSettings();

  // RBAC aligned to PermissionCatalog.java
  const canCreate =
    mode === 'BANK'
      ? hasPermission('BANK_ENTRY.CREATE') || hasPermission('BANK_EXPENSE.CREATE') || hasPermission('BANK_EXPENSE.ENTRY')
      : hasPermission('EXPENSE_ENTRY.CREATE') || hasPermission('BANK_EXPENSE.CREATE') || hasPermission('BANK_EXPENSE.EXPENSE');
  const canEdit =
    mode === 'BANK'
      ? hasPermission('BANK_ENTRY.EDIT') || hasPermission('BANK_EXPENSE.EDIT') || hasPermission('BANK_EXPENSE.ENTRY')
      : hasPermission('EXPENSE_ENTRY.EDIT') || hasPermission('BANK_EXPENSE.EDIT') || hasPermission('BANK_EXPENSE.EXPENSE');
  const canDelete =
    mode === 'BANK'
      ? hasPermission('BANK_ENTRY.DELETE') || hasPermission('BANK_EXPENSE.DELETE')
      : hasPermission('EXPENSE_ENTRY.DELETE') || hasPermission('BANK_EXPENSE.DELETE');
  const canViewBankTab = hasPermission('BANK_ENTRY.VIEW') || hasPermission('BANK_EXPENSE.VIEW') || hasPermission('BANK_EXPENSE.ENTRY');
  const canViewExpTab = hasPermission('EXPENSE_ENTRY.VIEW') || hasPermission('BANK_EXPENSE.VIEW') || hasPermission('BANK_EXPENSE.EXPENSE');
  const canViewStmtTab = hasPermission('BANK_STATEMENT.VIEW') || hasPermission('BANK_EXPENSE.VIEW');

  // Authentic Master Lookups + Settings Fallback
  const payModesQ = useLookupValues('PAYMENT_MODE');
  const expCatsQ = useLookupValues('EXPENSE_CATEGORY');
  const bankAcctsQ = useLookupValues('BANK_ACCOUNT');

  const payModeOptions = payModesQ.data ?? [];
  const expCategoryOptions = expCatsQ.data ?? [];
  const bankAcctOptions = useMemo(() => {
    const list = [...(bankAcctsQ.data ?? [])];
    const bn = getSetting('payment.bankName', '').trim();
    const an = getSetting('payment.accountNumber', '').trim();
    const fallback = bn && an ? `${bn} (${an})` : bn;
    if (fallback && !list.includes(fallback)) list.push(fallback);
    if (bn && !list.includes(bn)) list.push(bn);
    return list;
  }, [bankAcctsQ.data, getSetting]);

  const defaultBankAccount = bankAcctOptions[0] ?? '';
  const defaultPaymentMode = payModeOptions[0] ?? 'NEFT';

  const metricsQ = useQuery({
    queryKey: ['ops', 'finance', 'metrics'],
    queryFn: async ({ signal }) => (await apiRequest<FinanceMetricsDto>('/api/operations/finance/metrics', { signal })).data,
  });

  const nextVoucherQ = useQuery({
    queryKey: ['ops', 'finance', 'next-voucher'],
    enabled: Boolean(editItem && !editItem.id),
    queryFn: async ({ signal }) => (await apiRequest<{ value?: string }>('/api/operations/finance/next-voucher', { signal })).data?.value ?? '',
  });

  const listQ = useQuery({
    queryKey: ['ops', 'finance', 'page', mode, page, pageSize, search, typeFilter, fromDate, toDate],
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams({ mode, page: String(page - 1), size: String(pageSize) });
      if (search.trim()) p.set('q', search.trim());
      if (typeFilter) p.set('type', typeFilter);
      if (fromDate) p.set('from', fromDate);
      if (toDate) p.set('to', toDate);
      return (await apiRequest<FinanceEntryPageDto>(`/api/operations/finance/page?${p.toString()}`, { signal })).data;
    },
  });

  const saveMut = useMutation({
    mutationFn: async (item: Partial<FinanceEntryDto>) => {
      const amt = Number(item.amount ?? 0);
      if (!Number.isFinite(amt) || amt <= 0) throw new Error('Amount must be greater than 0.');
      if (!item.voucherDate) throw new Error('Voucher Date is required.');
      if (!String(item.accountName ?? '').trim()) throw new Error('Account Name is required.');
      if (!String(item.paymentMode ?? '').trim()) throw new Error('Payment Mode is required.');
      if (!String(item.notes ?? '').trim()) throw new Error('Description / Notes is required.');

      const payload: Partial<FinanceEntryDto> =
        mode === 'BANK'
          ? {
              ...item,
              voucherType: item.voucherType || 'BANK DEPOSIT',
              category: String(item.voucherType ?? '').toUpperCase().includes('DEPOSIT') ? 'Deposit' : 'Withdrawal',
              amount: amt,
            }
          : {
              ...item,
              voucherType: 'EXPENSE',
              amount: amt,
            };
      return apiRequest<FinanceEntryDto>('/api/operations/finance', { method: item.id ? 'PUT' : 'POST', body: payload });
    },
    onSuccess: (res) => {
      const pending = Boolean(res.staged) || isPendingApprovalData(res.data);
      pushToast({
        tone: pending ? 'warning' : 'success',
        title: pending ? 'Sent for Maker/Checker Approval' : `${mode === 'BANK' ? 'Bank Entry' : 'Expense'} Saved`,
        body: res.staged?.userMessage,
      });
      setEditItem(null);
      void qc.invalidateQueries({ queryKey: ['ops', 'finance'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const delMut = useMutation({
    mutationFn: async (row: FinanceEntryDto) =>
      apiRequest(`/api/operations/finance/${row.id}?rowVersion=${row.rowVersion ?? 0}`, { method: 'DELETE' }),
    onSuccess: (res) => {
      const pending = Boolean(res.staged) || isPendingApprovalData(res.data);
      pushToast({
        tone: pending ? 'warning' : 'info',
        title: pending ? 'Delete Sent for Maker/Checker Approval' : 'Entry Deleted',
        body: res.staged?.userMessage,
      });
      setDeleteTarget(null);
      setDetailItem(null);
      void qc.invalidateQueries({ queryKey: ['ops', 'finance'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Delete Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const rows = listQ.data?.rows ?? [];
  const m = metricsQ.data;

  const openNewEntry = () => {
    setEditItem({
      voucherType: mode === 'BANK' ? 'BANK DEPOSIT' : 'EXPENSE',
      voucherDate: todayBusinessIso(),
      accountName: defaultBankAccount,
      paymentMode: defaultPaymentMode,
      category: mode === 'EXPENSE' ? (expCategoryOptions[0] ?? '') : 'Deposit',
      amount: 0,
    });
  };

  const resetFilters = () => {
    setSearch('');
    setTypeFilter('');
    setFromDate('');
    setToDate('');
    setPage(1);
  };

  const fetchAllFinanceRows = async (): Promise<FinanceEntryDto[]> => {
    return fetchAllFilteredPages<FinanceEntryDto>((pIdx, size) => {
      const p = new URLSearchParams({ mode, page: String(pIdx), size: String(size) });
      if (search.trim()) p.set('q', search.trim());
      if (typeFilter) p.set('type', typeFilter);
      if (fromDate) p.set('from', fromDate);
      if (toDate) p.set('to', toDate);
      return `/api/operations/finance/page?${p.toString()}`;
    });
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      const all = await fetchAllFinanceRows();
      triggerCsvDownload(
        `finance-${mode.toLowerCase()}.csv`,
        ['Voucher No.', 'Date', 'Type/Category', 'Description', 'Account', 'Mode', 'Reference', 'Amount', 'Statement Link', 'Linked ERP Doc', 'Reconciled'],
        all.map((r) => [
          r.voucherNo ?? '',
          r.voucherDate ?? '',
          mode === 'BANK' ? r.voucherType : r.category,
          r.notes ?? '',
          r.accountName ?? '',
          r.paymentMode ?? '',
          r.referenceNo ?? '',
          r.amount ?? 0,
          r.statementReference ?? '',
          r.linkedDocumentNo ?? '',
          isFinanceReconciled(r) ? 'YES' : 'NO',
        ])
      );
      pushToast({ tone: 'success', title: `Exported ${all.length} record(s)` });
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Export Failed', body: err instanceof Error ? err.message : 'Error' });
    } finally {
      setExporting(false);
    }
  };

  const exportPdf = async () => {
    setExporting(true);
    try {
      const all = await fetchAllFinanceRows();
      openPrintableRegisterPdf({
        title: mode === 'BANK' ? 'Bank Entry Register' : 'Expense Entry Register',
        companyName: settings.companyName,
        subtitle: `${all.length} filtered record(s)`,
        headers: ['Voucher No.', 'Date', 'Type/Category', 'Description', 'Account', 'Ref', 'Amount', 'Match / Link'],
        rows: all.map((r) => [
          r.voucherNo ?? '—',
          formatBusinessDate(r.voucherDate),
          mode === 'BANK' ? (r.voucherType ?? '') : (r.category ?? ''),
          r.notes ?? '',
          r.accountName ?? '',
          r.referenceNo ?? '',
          formatInr(r.amount ?? 0),
          [r.statementReference, r.linkedDocumentNo].filter(Boolean).join(' / ') || '—',
        ]),
        moduleName: mode === 'BANK' ? 'BANK_ENTRY' : 'EXPENSE_ENTRY',
      });
    } catch (err) {
      pushToast({ tone: 'danger', title: 'PDF Export Failed', body: err instanceof Error ? err.message : 'Error' });
    } finally {
      setExporting(false);
    }
  };

  const cols = useMemo<ColumnDef<FinanceEntryDto & { id: number }>[]>(() => {
    const list: ColumnDef<FinanceEntryDto & { id: number }>[] = [
      { accessorKey: 'voucherNo', header: 'Voucher No.', cell: ({ row }) => <span className="erp-mono erp-fg-indigo font-semibold">{row.original.voucherNo || `#${row.original.id}`}</span> },
      { accessorKey: 'voucherDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.voucherDate) },
      {
        accessorKey: mode === 'BANK' ? 'voucherType' : 'category',
        header: mode === 'BANK' ? 'Type' : 'Category',
        cell: ({ row }) => {
          const val = (mode === 'BANK' ? row.original.voucherType : row.original.category) || mode;
          const isDeposit = val.toUpperCase().includes('DEPOSIT');
          return <StatusBadge status={val} tone={mode === 'BANK' ? (isDeposit ? 'success' : 'danger') : 'info'} />;
        },
        meta: { align: 'center' },
      },
      { accessorKey: 'notes', header: 'Description', cell: ({ row }) => row.original.notes || '—' },
      { accessorKey: 'accountName', header: 'Account' },
      ...(mode === 'EXPENSE' ? [{ accessorKey: 'paymentMode', header: 'Mode' } satisfies ColumnDef<FinanceEntryDto & { id: number }>] : []),
      { accessorKey: 'referenceNo', header: 'Reference', cell: ({ row }) => <span className="erp-mono">{row.original.referenceNo || '—'}</span> },
      {
        accessorKey: 'amount',
        header: 'Amount',
        cell: ({ row }) => {
          const isDeposit = String(row.original.voucherType ?? '').toUpperCase().includes('DEPOSIT');
          return <span className={`erp-mono font-bold ${isDeposit ? 'erp-fg-success' : 'erp-fg-danger'}`}>{formatInr(row.original.amount ?? 0)}</span>;
        },
        meta: { align: 'right' },
      },
      {
        id: 'matchLink',
        header: 'Match / Link',
        cell: ({ row }) => {
          const r = row.original;
          if (!r.statementReference && !r.linkedDocumentNo) return <span>—</span>;
          return (
            <div className="flex flex-wrap items-center gap-1">
              {r.statementReference ? (
                <ErpButton size="sm" roleVariant="ghost" onClick={() => openDeepLink({ moduleKey: 'BANK_STATEMENT', reference: r.statementReference, source: mode })}>
                  <span className="erp-mono erp-fg-primary font-semibold">{r.statementReference}</span>
                </ErpButton>
              ) : null}
              {r.linkedDocumentNo ? (
                <ErpButton size="sm" roleVariant="ghost" onClick={() => openDeepLink({ moduleKey: r.linkedTargetType, reference: r.linkedDocumentNo, source: mode })}>
                  <span className="erp-mono erp-fg-teal font-semibold">{r.linkedDocumentNo}</span>
                </ErpButton>
              ) : null}
            </div>
          );
        },
      },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => {
          const r = row.original;
          const reconciled = isFinanceReconciled(r);
          const items: ActionMenuItem[] = [
            { id: 'view', label: 'View Details', icon: 'view', tone: 'info', onSelect: () => setDetailItem(r) },
            ...(r.statementTransactionId ? [{ id: 'links', label: 'Linked ERP Transactions', icon: 'link' as const, tone: 'indigo' as const, onSelect: () => setLinkageTxId(r.statementTransactionId ?? null) }] : []),
            ...(canEdit ? [{ id: 'edit', label: 'Edit', icon: 'edit' as const, tone: 'primary' as const, disabled: reconciled, onSelect: () => setEditItem(r) }] : []),
            ...(canDelete ? [{ id: 'del', label: 'Delete', icon: 'delete' as const, tone: 'danger' as const, dividerBefore: true, disabled: reconciled, onSelect: () => setDeleteTarget(r) }] : []),
          ];
          return <ActionMenu items={items} />;
        },
        meta: { align: 'center' },
      },
    ];
    return list;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, canEdit, canDelete]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          {canViewBankTab ? <ErpButton size="sm" roleVariant={mode === 'BANK' ? 'primary' : 'ghost'} onClick={() => { setMode('BANK'); setTypeFilter(''); setPage(1); }}>Bank Entry</ErpButton> : null}
          {canViewExpTab ? <ErpButton size="sm" roleVariant={mode === 'EXPENSE' ? 'primary' : 'ghost'} onClick={() => { setMode('EXPENSE'); setTypeFilter(''); setPage(1); }}>Expense Entry</ErpButton> : null}
          {canViewStmtTab ? <ErpButton size="sm" roleVariant="ghost" onClick={() => openDeepLink({ moduleKey: 'BANK_STATEMENT', reference: '', source: 'Bank Entry' })}>Bank Statement</ErpButton> : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {canCreate ? (
            <ErpButton size="sm" roleVariant="create" icon="create" onClick={openNewEntry}>
              {mode === 'BANK' ? 'Add Entry' : 'Add Expense'}
            </ErpButton>
          ) : null}
          <ExportMenu exporting={exporting} onExportExcel={() => void exportCsv()} onExportPdf={() => void exportPdf()} />
        </div>
      </div>

      <KpiCardRow items={mode === 'BANK' ? [
        { id: 'bal', label: 'Cash & Bank Position', value: formatInr(m?.bankBalance ?? 0), icon: 'bank', tone: 'primary', sublabel: `${m?.bankEntries ?? 0} entries` },
        { id: 'in', label: 'Inflows', value: formatInr(m?.credits ?? 0), icon: 'amount', tone: 'success', sublabel: `${m?.depositCount ?? 0} deposit(s)` },
        { id: 'out', label: 'Outflows', value: formatInr(m?.debits ?? 0), icon: 'wallet', tone: 'danger', sublabel: `${m?.withdrawalCount ?? 0} withdrawal(s)` },
        { id: 'pen', label: 'Pending Reconcile', value: String(m?.pendingReconcile ?? 0), icon: 'warning', tone: 'orange', sublabel: formatInr(m?.pendingReconcileAmount ?? 0) },
      ] : [
        { id: 'mo', label: 'Expenses (This Month)', value: formatInr(m?.expenseMonth ?? 0), icon: 'payment', tone: 'danger', sublabel: `${m?.expenseEntries ?? 0} entries` },
        { id: 'yr', label: 'Expenses (This Year)', value: formatInr(m?.expenseYear ?? 0), icon: 'statement', tone: 'orange', sublabel: 'FY total' },
        { id: 'top', label: 'Top Category', value: m?.topExpenseCategory || '—', icon: 'tag', tone: 'purple', sublabel: formatInr(m?.topExpenseAmount ?? 0) },
        { id: 'pen', label: 'Pending Reconcile', value: String(m?.pendingReconcile ?? 0), icon: 'warning', tone: 'teal', sublabel: formatInr(m?.pendingReconcileAmount ?? 0) },
      ]} />

      <div className="flex flex-wrap items-center gap-2">
        <div className="erp-w-search-md"><ErpInput placeholder="Search description, reference, account..." value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} /></div>
        <ErpSelect className="erp-w-filter-md" value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value); setPage(1); }}>
          <option value="">{mode === 'BANK' ? 'All Types' : 'All Categories'}</option>
          {mode === 'BANK' ? (
            <>
              <option value="BANK DEPOSIT">BANK DEPOSIT</option>
              <option value="BANK WITHDRAWAL">BANK WITHDRAWAL</option>
            </>
          ) : (
            expCategoryOptions.map((c) => <option key={c} value={c}>{c}</option>)
          )}
        </ErpSelect>
        <ErpDatePicker value={fromDate} onChange={(v) => { setFromDate(v); setPage(1); }} />
        <ErpDatePicker value={toDate} onChange={(v) => { setToDate(v); setPage(1); }} />
        <ErpButton size="sm" roleVariant="secondary" icon="filter" onClick={resetFilters}>Reset</ErpButton>
        <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => { void listQ.refetch(); void metricsQ.refetch(); }}>Refresh</ErpButton>
      </div>

      <ErpDataTable
        data={rows.map((r, i) => ({ ...r, id: r.id ?? i }))}
        columns={cols}
        isLoading={listQ.isLoading}
        onRowClick={(r) => setDetailItem(r)}
        page={page}
        pageSize={pageSize}
        pageSizeOptions={[10, 25, 50, 100]}
        onPageSizeChange={(n) => { setPageSize(n); setPage(1); }}
        totalRows={listQ.data?.totalRows ?? rows.length}
        onPageChange={setPage}
        hideCsvButton
        onExportCsv={() => void exportCsv()}
      />

      <ModalFrame open={Boolean(detailItem)} title={`Entry Details — ${detailItem?.voucherNo || `#${detailItem?.id ?? ''}`}`} icon="view" size="md" onClose={() => setDetailItem(null)}>
        {detailItem ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <div className="erp-card p-2"><div className="erp-fg-neutral">Voucher No.</div><div className="erp-mono font-bold">{detailItem.voucherNo || '—'}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Type</div><div className="font-bold">{detailItem.voucherType || mode}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Reconciled</div><div><StatusBadge status={isFinanceReconciled(detailItem) ? 'RECONCILED' : 'PENDING'} tone={isFinanceReconciled(detailItem) ? 'success' : 'warning'} /></div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Date</div><div className="font-bold">{formatBusinessDate(detailItem.voucherDate)}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Amount</div><div className={`erp-mono font-bold ${String(detailItem.voucherType ?? '').toUpperCase().includes('DEPOSIT') ? 'erp-fg-success' : 'erp-fg-danger'}`}>{formatInr(detailItem.amount ?? 0)}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Account</div><div className="font-bold">{detailItem.accountName || '—'}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Mode</div><div className="font-bold">{detailItem.paymentMode || '—'}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Reference</div><div className="erp-mono">{detailItem.referenceNo || '—'}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Match / Link</div><div className="erp-mono">{[detailItem.statementReference, detailItem.linkedDocumentNo].filter(Boolean).join(' / ') || '—'}</div></div>
            </div>
            <div className="erp-card p-2"><div className="erp-fg-neutral">Description</div><div>{detailItem.notes || '—'}</div></div>
            <div className="flex flex-wrap justify-end gap-2">
              {detailItem.statementTransactionId ? (
                <ErpButton size="sm" roleVariant="secondary" icon="link" onClick={() => { setLinkageTxId(detailItem.statementTransactionId ?? null); setDetailItem(null); }}>Linked ERP Transactions</ErpButton>
              ) : null}
              {detailItem.statementReference ? (
                <ErpButton size="sm" roleVariant="secondary" icon="bank" onClick={() => { const ref = detailItem.statementReference; setDetailItem(null); openDeepLink({ moduleKey: 'BANK_STATEMENT', reference: ref, source: mode }); }}>Open Bank Statement</ErpButton>
              ) : null}
              {detailItem.linkedDocumentNo ? (
                <ErpButton size="sm" roleVariant="secondary" icon="view" onClick={() => { const ref = detailItem.linkedDocumentNo; const t = detailItem.linkedTargetType; setDetailItem(null); openDeepLink({ moduleKey: t, reference: ref, source: mode }); }}>Open Linked ERP</ErpButton>
              ) : null}
              {canEdit && !isFinanceReconciled(detailItem) ? (
                <ErpButton size="sm" roleVariant="edit" icon="edit" onClick={() => { setEditItem(detailItem); setDetailItem(null); }}>Edit</ErpButton>
              ) : null}
            </div>
          </div>
        ) : null}
      </ModalFrame>

      <ModalFrame open={Boolean(editItem)} title={editItem?.id ? `Edit ${editItem.voucherNo || 'Entry'}` : `New ${mode === 'BANK' ? 'Bank Entry' : 'Expense'}`} subtitle={!editItem?.id && nextVoucherQ.data ? `Next Voucher: ${nextVoucherQ.data}` : undefined} icon="payment" onClose={() => setEditItem(null)}>
        <form className="space-y-3 text-xs" onSubmit={(e: FormEvent) => { e.preventDefault(); if (editItem) saveMut.mutate(editItem); }}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Date" required htmlFor="fe-dt"><ErpDatePicker value={editItem?.voucherDate ?? ''} onChange={(v) => setEditItem((p) => ({ ...p, voucherDate: v }))} /></FormField>
            {mode === 'BANK' ? (
              <FormField label="Type" required htmlFor="fe-ty">
                <ErpSelect id="fe-ty" value={editItem?.voucherType ?? 'BANK DEPOSIT'} onChange={(e) => setEditItem((p) => ({ ...p, voucherType: e.target.value, category: e.target.value.includes('DEPOSIT') ? 'Deposit' : 'Withdrawal' }))}>
                  <option value="BANK DEPOSIT">BANK DEPOSIT</option>
                  <option value="BANK WITHDRAWAL">BANK WITHDRAWAL</option>
                </ErpSelect>
              </FormField>
            ) : (
              <FormField label="Category" required htmlFor="fe-cat">
                {expCategoryOptions.length > 0 ? (
                  <ErpSelect id="fe-cat" value={editItem?.category ?? ''} onChange={(e) => setEditItem((p) => ({ ...p, category: e.target.value }))}>
                    <option value="">Select Category...</option>
                    {expCategoryOptions.map((c) => <option key={c} value={c}>{c}</option>)}
                  </ErpSelect>
                ) : (
                  <ErpInput id="fe-cat" value={editItem?.category ?? ''} onChange={(e) => setEditItem((p) => ({ ...p, category: e.target.value }))} />
                )}
              </FormField>
            )}
            <FormField label="Account" required htmlFor="fe-ac">
              {bankAcctOptions.length > 0 ? (
                <ErpSelect id="fe-ac" value={editItem?.accountName ?? ''} onChange={(e) => setEditItem((p) => ({ ...p, accountName: e.target.value }))}>
                  <option value="">Select Bank Account...</option>
                  {bankAcctOptions.map((a) => <option key={a} value={a}>{a}</option>)}
                </ErpSelect>
              ) : (
                <ErpInput id="fe-ac" value={editItem?.accountName ?? ''} onChange={(e) => setEditItem((p) => ({ ...p, accountName: e.target.value }))} />
              )}
            </FormField>
            <FormField label="Payment Mode" required htmlFor="fe-md">
              {payModeOptions.length > 0 ? (
                <ErpSelect id="fe-md" value={editItem?.paymentMode ?? ''} onChange={(e) => setEditItem((p) => ({ ...p, paymentMode: e.target.value }))}>
                  <option value="">Select Mode...</option>
                  {payModeOptions.map((pm) => <option key={pm} value={pm}>{pm}</option>)}
                </ErpSelect>
              ) : (
                <ErpInput id="fe-md" value={editItem?.paymentMode ?? ''} onChange={(e) => setEditItem((p) => ({ ...p, paymentMode: e.target.value }))} />
              )}
            </FormField>
            <FormField label="Reference No." htmlFor="fe-rf"><ErpInput id="fe-rf" value={editItem?.referenceNo ?? ''} onChange={(e) => setEditItem((p) => ({ ...p, referenceNo: e.target.value }))} /></FormField>
            <FormField label="Amount (₹)" required htmlFor="fe-am"><ErpInput id="fe-am" type="number" step="0.01" min="0.01" value={String(editItem?.amount ?? 0)} onChange={(e) => setEditItem((p) => ({ ...p, amount: Number(e.target.value) || 0 }))} /></FormField>
          </div>
          <FormField label="Description" required htmlFor="fe-nt"><ErpTextarea id="fe-nt" value={editItem?.notes ?? ''} onChange={(e) => setEditItem((p) => ({ ...p, notes: e.target.value }))} /></FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setEditItem(null)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" disabled={saveMut.isPending}>{saveMut.isPending ? 'Saving...' : 'Save'}</ErpButton>
          </div>
        </form>
      </ModalFrame>

      {/* Styled Delete Confirmation Modal */}
      <ModalFrame open={Boolean(deleteTarget)} title={`Delete ${mode === 'BANK' ? 'Bank Entry' : 'Expense'}`} icon="warning" size="sm" onClose={() => setDeleteTarget(null)}>
        <div className="space-y-3 text-xs">
          <p className="m-0">Delete <strong>{deleteTarget?.voucherNo || deleteTarget?.referenceNo || `#${deleteTarget?.id}`}</strong> ({formatInr(deleteTarget?.amount ?? 0)})?</p>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setDeleteTarget(null)}>Cancel</ErpButton>
            <ErpButton roleVariant="delete" disabled={delMut.isPending} onClick={() => { if (deleteTarget) delMut.mutate(deleteTarget); }}>
              {delMut.isPending ? 'Deleting...' : 'Confirm Delete'}
            </ErpButton>
          </div>
        </div>
      </ModalFrame>

      <LinkedRecordsModal txId={linkageTxId} onClose={() => setLinkageTxId(null)} />
    </div>
  );
}

export function PurchaseReconView() {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [exporting, setExporting] = useState(false);

  const [editRow, setEditRow] = useState<(Partial<Omit<PurchaseReconDto, 'supplierId'>> & { supplierId?: string | number | null }) | null>(null);
  const [supplierSearch, setSupplierSearch] = useState('');
  const [detailRow, setDetailRow] = useState<PurchaseReconDto | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PurchaseReconDto | null>(null);
  const [quickAddSupOpen, setQuickAddSupOpen] = useState(false);
  const [quickSup, setQuickSup] = useState<Partial<PurchaseReconSupplierDto>>({ legalName: '', status: 'ACTIVE' });
  const [attFile, setAttFile] = useState<File | null>(null);

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { hasPermission } = useAuth();
  const { state: settings } = useSettings();
  const { openDeepLink } = useDeepLink();

  const canCreate = hasPermission('PURCHASE_RECON.CREATE');
  const canEdit = hasPermission('PURCHASE_RECON.EDIT');
  const canDelete = hasPermission('PURCHASE_RECON.DELETE');
  const canExport = hasPermission('PURCHASE_RECON.EXPORT') || hasPermission('PURCHASE_RECON.VIEW');
  const canAddSupplier = hasPermission('RECON_SUPPLIER.CREATE');

  // Remote search handles server 100-row cap cleanly
  const reconSuppliersQ = useQuery({
    queryKey: ['purchase-recon', 'suppliers', 'dropdown', supplierSearch],
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams({ limit: '100' });
      if (supplierSearch.trim()) p.set('q', supplierSearch.trim());
      const res = await apiRequest<PurchaseReconSupplierDto[]>(`/api/purchase-recon/suppliers?${p.toString()}`, { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const nextRefQ = useQuery({
    queryKey: ['purchase-recon', 'records', 'next-reference'],
    enabled: Boolean(editRow && !editRow.id),
    queryFn: async ({ signal }) => (await apiRequest<{ reference?: string }>('/api/purchase-recon/records/next-reference', { signal })).data?.reference ?? '',
  });

  const metricsQ = useQuery({
    queryKey: ['purchase-recon', 'metrics'],
    queryFn: async ({ signal }) => (await apiRequest<PurchaseReconMetricsDto>('/api/purchase-recon/metrics', { signal })).data,
  });

  const listQ = useQuery({
    queryKey: ['purchase-recon', 'page', page, pageSize, search, status],
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams({ page: String(page - 1), size: String(pageSize) });
      if (search.trim()) p.set('q', search.trim());
      if (status) p.set('status', status);
      return (await apiRequest<PurchaseReconPageDto>(`/api/purchase-recon/records/page?${p.toString()}`, { signal })).data;
    },
  });

  const bankLinksQ = useQuery({
    queryKey: ['purchase-recon', 'bank-links', detailRow?.id],
    enabled: Boolean(detailRow?.id),
    queryFn: async ({ signal }) => {
      const res = await apiRequest<BankLinkDto[]>(`/api/purchase-recon/records/${detailRow?.id ?? 0}/bank-links`, { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const attachmentsQ = useQuery({
    queryKey: ['purchase-recon', 'attachments', detailRow?.id],
    enabled: Boolean(detailRow?.id),
    queryFn: async ({ signal }) => {
      const res = await apiRequest<AttachmentRow[]>(`/api/support/documents/PURCHASE_RECON/${detailRow?.id ?? 0}/attachments`, { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const uploadAttMut = useMutation({
    mutationFn: async () => {
      if (!detailRow?.id || !attFile) throw new Error('Select a file first.');
      return uploadBinary(`/api/support/documents/PURCHASE_RECON/${detailRow.id}/attachments`, attFile, attFile.name);
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Attachment Uploaded' });
      setAttFile(null);
      void qc.invalidateQueries({ queryKey: ['purchase-recon', 'attachments', detailRow?.id] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Upload Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const delAttMut = useMutation({
    mutationFn: async (attId: number) => apiRequest(`/api/support/documents/PURCHASE_RECON/${detailRow?.id ?? 0}/attachments/${attId}`, { method: 'DELETE' }),
    onSuccess: () => {
      pushToast({ tone: 'info', title: 'Attachment Deleted' });
      void qc.invalidateQueries({ queryKey: ['purchase-recon', 'attachments', detailRow?.id] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Delete Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const quickAddSupMut = useMutation({
    mutationFn: async () => {
      if (!quickSup.legalName?.trim()) throw new Error('Supplier Name is required.');
      if (quickSup.gstin?.trim()) {
        const res = validateGstin(quickSup.gstin);
        if (!res.valid) throw new Error(res.error || 'Invalid GSTIN.');
      }
      return (await apiRequest<PurchaseReconSupplierDto>('/api/purchase-recon/suppliers', { method: 'POST', body: quickSup })).data;
    },
    onSuccess: (created) => {
      pushToast({ tone: 'success', title: 'Recon Supplier Added' });
      setQuickAddSupOpen(false);
      setQuickSup({ legalName: '', status: 'ACTIVE' });
      if (created?.id) {
        setEditRow((p) => ({ ...p, supplierId: created.id, supplierName: created.legalName }));
      }
      void qc.invalidateQueries({ queryKey: ['purchase-recon', 'suppliers'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Create Supplier Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const saveMut = useMutation({
    mutationFn: async (r: Partial<Omit<PurchaseReconDto, 'supplierId'>> & { supplierId?: string | number | null }) => {
      if (!r.supplierId) throw new Error('Select a Recon Supplier.');
      if (!String(r.supplierInvoiceNo ?? '').trim()) throw new Error('Supplier Invoice No. is required.');
      if (!r.invoiceDate) throw new Error('Invoice Date is required.');
      const invVal = Number(r.invoiceValue ?? 0);
      if (!Number.isFinite(invVal) || invVal <= 0) throw new Error('Invoice Value must be greater than 0.');
      return apiRequest(r.id ? `/api/purchase-recon/records/${r.id}` : '/api/purchase-recon/records', {
        method: r.id ? 'PUT' : 'POST',
        body: {
          ...r,
          supplierId: Number(r.supplierId),
          taxableValue: Number(r.taxableValue ?? 0),
          cgst: Number(r.cgst ?? 0),
          sgst: Number(r.sgst ?? 0),
          igst: Number(r.igst ?? 0),
          otherAdjustment: Number(r.otherAdjustment ?? 0),
          invoiceValue: invVal,
        },
      });
    },
    onSuccess: (res) => {
      const pending = Boolean(res.staged) || isPendingApprovalData(res.data);
      pushToast({ tone: pending ? 'warning' : 'success', title: pending ? 'Sent for Maker/Checker Approval' : 'Purchase Recon Saved' });
      setEditRow(null);
      void qc.invalidateQueries({ queryKey: ['purchase-recon'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const delMut = useMutation({
    mutationFn: async (id: number) => apiRequest(`/api/purchase-recon/records/${id}`, { method: 'DELETE' }),
    onSuccess: (res) => {
      const pending = Boolean(res.staged) || isPendingApprovalData(res.data);
      pushToast({ tone: pending ? 'warning' : 'info', title: pending ? 'Delete Sent for Approval' : 'Purchase Recon Deleted' });
      setDeleteTarget(null);
      setDetailRow(null);
      void qc.invalidateQueries({ queryKey: ['purchase-recon'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Delete Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const rows = listQ.data?.rows ?? [];
  const m = metricsQ.data;
  const bankLocked = Boolean(editRow?.id && Number(editRow.linkedAmount ?? 0) > 0.009);

  const exportCsv = async () => {
    setExporting(true);
    try {
      const all = await fetchAllFilteredPages<PurchaseReconDto>((pIdx, size) => {
        const p = new URLSearchParams({ page: String(pIdx), size: String(size) });
        if (search.trim()) p.set('q', search.trim());
        if (status) p.set('status', status);
        return `/api/purchase-recon/records/page?${p.toString()}`;
      });
      triggerCsvDownload(
        'purchase-recon-register.csv',
        ['System Ref', 'Invoice Date', 'Supplier', 'GSTIN', 'Supplier Invoice', 'Taxable', 'CGST', 'SGST', 'IGST', 'Other Adj', 'Invoice Value', 'Linked Amount', 'Balance', 'Status', 'Bank Refs', 'Source'],
        all.map((r) => [
          r.reference ?? '',
          r.invoiceDate ?? '',
          r.supplierName ?? '',
          r.supplierGstin ?? '',
          r.supplierInvoiceNo ?? '',
          r.taxableValue ?? 0,
          r.cgst ?? 0,
          r.sgst ?? 0,
          r.igst ?? 0,
          r.otherAdjustment ?? 0,
          r.invoiceValue ?? 0,
          r.linkedAmount ?? 0,
          r.balance ?? 0,
          r.status ?? '',
          (r.bankLinks ?? []).map((b) => b.bankReference).filter(Boolean).join('; '),
          r.source ?? '',
        ])
      );
      pushToast({ tone: 'success', title: `Exported ${all.length} record(s)` });
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Export Failed', body: err instanceof Error ? err.message : 'Error' });
    } finally {
      setExporting(false);
    }
  };

  const exportPdf = async () => {
    setExporting(true);
    try {
      const all = await fetchAllFilteredPages<PurchaseReconDto>((pIdx, size) => {
        const p = new URLSearchParams({ page: String(pIdx), size: String(size) });
        if (search.trim()) p.set('q', search.trim());
        if (status) p.set('status', status);
        return `/api/purchase-recon/records/page?${p.toString()}`;
      });
      openPrintableRegisterPdf({
        title: 'Purchase Recon Register',
        companyName: settings.companyName,
        subtitle: `${all.length} filtered record(s)`,
        headers: ['System Ref', 'Date', 'Supplier', 'Invoice No.', 'Invoice Value', 'Linked', 'Balance', 'Status'],
        rows: all.map((r) => [
          r.reference ?? '',
          formatBusinessDate(r.invoiceDate),
          r.supplierName ?? '',
          r.supplierInvoiceNo ?? '',
          formatInr(r.invoiceValue ?? 0),
          formatInr(r.linkedAmount ?? 0),
          formatInr(r.balance ?? 0),
          r.status ?? '',
        ]),
        moduleName: 'PURCHASE_RECON',
      });
    } catch (err) {
      pushToast({ tone: 'danger', title: 'PDF Export Failed', body: err instanceof Error ? err.message : 'Error' });
    } finally {
      setExporting(false);
    }
  };

  const cols = useMemo<ColumnDef<PurchaseReconDto & { id: number }>[]>(() => [
    { accessorKey: 'reference', header: 'System Ref', cell: ({ row }) => <span className="erp-mono font-bold erp-fg-primary">{row.original.reference}</span> },
    { accessorKey: 'invoiceDate', header: 'Invoice Date', cell: ({ row }) => formatBusinessDate(row.original.invoiceDate) },
    { accessorKey: 'supplierName', header: 'Recon Supplier' },
    { accessorKey: 'supplierInvoiceNo', header: 'Supplier Invoice' },
    { accessorKey: 'invoiceValue', header: 'Invoice Value', cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(row.original.invoiceValue ?? 0)}</span>, meta: { align: 'right' } },
    {
      id: 'linkedRef',
      header: 'Linked Ref',
      cell: ({ row }) => {
        const links = row.original.bankLinks ?? [];
        const amt = Number(row.original.linkedAmount ?? 0);
        if (links.length === 0) {
          return amt > 0 ? <span className="erp-mono erp-fg-success">{formatInr(amt)}</span> : <span>—</span>;
        }
        return (
          <div className="flex flex-col gap-0.5">
            <div className="flex flex-wrap gap-1">
              {links.map((lk, idx) => (
                <ErpButton
                  key={lk.allocationId ?? idx}
                  size="sm"
                  roleVariant="ghost"
                  onClick={() => openDeepLink({ moduleKey: lk.financeVoucherNo ? 'BANK_ENTRY' : 'BANK_STATEMENT', reference: lk.bankReference || lk.financeVoucherNo || '', source: 'Purchase Recon' })}
                >
                  <span className="erp-mono erp-fg-indigo font-semibold">{lk.bankReference || lk.financeVoucherNo || 'Link'}</span>
                </ErpButton>
              ))}
            </div>
            <span className="erp-mono erp-fg-success">{formatInr(amt)}</span>
          </div>
        );
      },
    },
    { accessorKey: 'balance', header: 'Balance', cell: ({ row }) => <span className="erp-mono erp-fg-danger">{formatInr(row.original.balance ?? 0)}</span>, meta: { align: 'right' } },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ row }) => (
        <div className="flex flex-col items-center gap-0.5">
          <StatusBadge status={row.original.status ?? 'OPEN'} />
          {row.original.taxReviewRequired ? <StatusBadge status={`TAX DIFF ${formatInr(row.original.taxDifference ?? 0)}`} tone="warning" /> : null}
        </div>
      ),
      meta: { align: 'center' },
    },
    { accessorKey: 'source', header: 'Source' },
    {
      id: 'actions',
      header: 'Actions',
      cell: ({ row }) => {
        const r = row.original;
        const locked = Number(r.linkedAmount ?? 0) > 0.009;
        const items: ActionMenuItem[] = [
          { id: 'vw', label: 'View Details & Links', icon: 'view', tone: 'info', onSelect: () => setDetailRow(r) },
          ...(canEdit ? [{ id: 'ed', label: locked ? 'Edit Notes' : 'Edit Record', icon: 'edit' as const, tone: 'primary' as const, onSelect: () => setEditRow(r) }] : []),
          ...(canDelete ? [{ id: 'del', label: 'Delete', icon: 'delete' as const, tone: 'danger' as const, dividerBefore: true, disabled: locked, onSelect: () => setDeleteTarget(r) }] : []),
        ];
        return <ActionMenu items={items} />;
      },
      meta: { align: 'center' },
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [canEdit, canDelete]);

  const computedSum =
    Number(editRow?.taxableValue ?? 0) +
    Number(editRow?.cgst ?? 0) +
    Number(editRow?.sgst ?? 0) +
    Number(editRow?.igst ?? 0) +
    Number(editRow?.otherAdjustment ?? 0);
  const taxDiffPreview = Number(editRow?.invoiceValue ?? 0) - computedSum;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="erp-w-search-md"><ErpInput placeholder="Search PRC ref, supplier, GSTIN, invoice..." value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} /></div>
          <ErpSelect className="erp-w-filter-sm" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">All Status</option>
            {['OPEN', 'PARTIAL', 'RECONCILED', 'NEEDS REVIEW'].map((s) => <option key={s} value={s}>{s}</option>)}
          </ErpSelect>
          <ErpButton size="sm" roleVariant="secondary" icon="filter" onClick={() => { setSearch(''); setStatus(''); setPage(1); }}>Reset</ErpButton>
          <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => { void listQ.refetch(); void metricsQ.refetch(); }}>Refresh</ErpButton>
          <ErpButton size="sm" roleVariant="ghost" icon="bank" onClick={() => openDeepLink({ moduleKey: 'BANK_STATEMENT', reference: '', source: 'Purchase Recon' })}>Bank Statement</ErpButton>
        </div>
        <div className="flex flex-wrap gap-2">
          {canCreate ? (
            <ErpButton size="sm" roleVariant="create" icon="create" onClick={() => setEditRow({ invoiceDate: todayBusinessIso(), taxableValue: 0, cgst: 0, sgst: 0, igst: 0, otherAdjustment: 0, invoiceValue: 0 })}>
              New Purchase Recon
            </ErpButton>
          ) : null}
          {canExport ? <ExportMenu exporting={exporting} onExportExcel={() => void exportCsv()} onExportPdf={() => void exportPdf()} /> : null}
        </div>
      </div>

      <KpiCardRow items={[
        { id: 't', label: 'Total', value: String(m?.total ?? 0), icon: 'reconcile', tone: 'primary' },
        { id: 'o', label: 'Open', value: String(m?.open ?? 0), icon: 'warning', tone: 'warning' },
        { id: 'p', label: 'Partial', value: String(m?.partial ?? 0), icon: 'clock', tone: 'orange' },
        { id: 'r', label: 'Reconciled', value: String(m?.reconciled ?? 0), icon: 'approve', tone: 'success' },
        { id: 'rv', label: 'Needs Review', value: String(m?.review ?? 0), icon: 'warning', tone: 'danger' },
        { id: 'ou', label: 'Outstanding', value: formatInr(m?.outstandingValue ?? 0), icon: 'wallet', tone: 'teal' },
      ]} />

      <ErpDataTable
        data={rows.map((r, i) => ({ ...r, id: r.id ?? i }))}
        columns={cols}
        isLoading={listQ.isLoading}
        onRowClick={(r) => setDetailRow(r)}
        page={page}
        pageSize={pageSize}
        pageSizeOptions={[25, 50, 100]}
        onPageSizeChange={(n) => { setPageSize(n); setPage(1); }}
        totalRows={listQ.data?.totalRows ?? rows.length}
        onPageChange={setPage}
        hideCsvButton
        onExportCsv={() => void exportCsv()}
      />

      {/* Single-click Detail Drawer w/ Bank Statement Links & Attachments */}
      <ModalFrame open={Boolean(detailRow)} size="lg" title={`Purchase Recon — ${detailRow?.reference ?? ''}`} subtitle={detailRow?.supplierName} icon="reconcile" onClose={() => { setDetailRow(null); setAttFile(null); }}>
        {detailRow ? (
          <div className="space-y-3 text-xs">
            {detailRow.taxReviewRequired ? (
              <div className="erp-card p-2.5 erp-tone-warning font-semibold">
                Tax Difference Review Required: Invoice Value differs from Taxable + GST + Adjustment by {formatInr(detailRow.taxDifference ?? 0)}.
              </div>
            ) : null}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="erp-card p-2"><div className="erp-fg-neutral">System Ref</div><div className="erp-mono font-bold">{detailRow.reference || '—'}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Invoice Date</div><div className="font-bold">{formatBusinessDate(detailRow.invoiceDate)}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Supplier Invoice</div><div className="erp-mono font-bold">{detailRow.supplierInvoiceNo || '—'}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Status</div><div><StatusBadge status={detailRow.status ?? 'OPEN'} /></div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Taxable</div><div className="erp-mono font-bold">{formatInr(detailRow.taxableValue ?? 0)}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">CGST / SGST / IGST</div><div className="erp-mono">{formatInr(detailRow.cgst ?? 0)} / {formatInr(detailRow.sgst ?? 0)} / {formatInr(detailRow.igst ?? 0)}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Other Adjustment</div><div className="erp-mono">{formatInr(detailRow.otherAdjustment ?? 0)}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Invoice Value</div><div className="erp-mono font-bold">{formatInr(detailRow.invoiceValue ?? 0)}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Linked Amount</div><div className="erp-mono erp-fg-success font-bold">{formatInr(detailRow.linkedAmount ?? 0)}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Balance</div><div className="erp-mono erp-fg-danger font-bold">{formatInr(detailRow.balance ?? 0)}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Source</div><div>{detailRow.source || '—'}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">FY</div><div>{detailRow.financialYear || '—'}</div></div>
            </div>
            {detailRow.notes ? <div className="erp-card p-2"><div className="erp-fg-neutral">Notes</div><div>{detailRow.notes}</div></div> : null}

            <div className="erp-card p-3 space-y-2">
              <div className="font-bold erp-fg-indigo">Bank Statement Links ({(bankLinksQ.data ?? detailRow.bankLinks ?? []).length})</div>
              <ErpDataTable
                data={(bankLinksQ.data ?? detailRow.bankLinks ?? []).map((l, i) => ({ ...l, id: l.allocationId ?? i }))}
                isLoading={bankLinksQ.isLoading}
                emptyMessage="No bank statement payments linked yet."
                columns={[
                  {
                    accessorKey: 'bankReference',
                    header: 'Bank Ref',
                    cell: ({ row }) => (
                      <ErpButton size="sm" roleVariant="ghost" onClick={() => { setDetailRow(null); openDeepLink({ moduleKey: 'BANK_STATEMENT', reference: row.original.bankReference ?? '', source: 'Purchase Recon' }); }}>
                        <span className="erp-mono erp-fg-primary font-semibold">{row.original.bankReference || '—'}</span>
                      </ErpButton>
                    ),
                  },
                  { accessorKey: 'bankTransactionDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.bankTransactionDate) },
                  { accessorKey: 'financeVoucherNo', header: 'Finance Voucher' },
                  { accessorKey: 'allocatedAmount', header: 'Allocated', cell: ({ row }) => <span className="erp-mono erp-fg-success font-bold">{formatInr(row.original.allocatedAmount ?? 0)}</span>, meta: { align: 'right' } },
                ]}
              />
            </div>

            <div className="erp-card p-3 space-y-2">
              <div className="font-bold erp-fg-teal">Attachments ({(attachmentsQ.data ?? []).length})</div>
              {canEdit ? (
                <div className="flex flex-wrap items-center gap-2">
                  <ErpInput type="file" onChange={(e) => setAttFile(e.target.files?.[0] ?? null)} />
                  <ErpButton size="sm" roleVariant="save" icon="attachment" disabled={!attFile || uploadAttMut.isPending} onClick={() => uploadAttMut.mutate()}>
                    {uploadAttMut.isPending ? 'Uploading...' : 'Upload Attachment'}
                  </ErpButton>
                </div>
              ) : null}
              {(attachmentsQ.data ?? []).map((a) => (
                <div key={a.id} className="erp-card p-2 flex items-center justify-between gap-2">
                  <div>
                    <strong>{a.fileName || `Attachment #${a.id}`}</strong>
                    <div className="erp-fg-neutral">{a.createdBy ?? '—'} • {formatBusinessDateTime(a.createdAt)}</div>
                  </div>
                  <div className="flex gap-1.5">
                    <ErpButton
                      size="sm"
                      roleVariant="secondary"
                      icon="view"
                      onClick={async () => {
                        try {
                          const blob = await fetchAuthenticatedBlob(`/api/support/documents/PURCHASE_RECON/${detailRow.id}/attachments/${a.id}`, a.fileName || 'attachment');
                          window.open(blob.blobUrl, '_blank', 'noopener');
                          window.setTimeout(() => URL.revokeObjectURL(blob.blobUrl), 60_000);
                        } catch (err) {
                          pushToast({ tone: 'danger', title: 'Download Failed', body: err instanceof Error ? err.message : 'Error' });
                        }
                      }}
                    >
                      View
                    </ErpButton>
                    {canEdit ? <ErpButton size="sm" roleVariant="delete" icon="delete" onClick={() => delAttMut.mutate(a.id)}>Delete</ErpButton> : null}
                  </div>
                </div>
              ))}
              {(attachmentsQ.data ?? []).length === 0 ? <div className="erp-fg-neutral">No attachments uploaded.</div> : null}
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              {canEdit ? <ErpButton size="sm" roleVariant="edit" icon="edit" onClick={() => { setEditRow(detailRow); setDetailRow(null); }}>Edit</ErpButton> : null}
              {canDelete && Number(detailRow.linkedAmount ?? 0) <= 0.009 ? <ErpButton size="sm" roleVariant="delete" icon="delete" onClick={() => setDeleteTarget(detailRow)}>Delete</ErpButton> : null}
            </div>
          </div>
        ) : null}
      </ModalFrame>

      {/* Edit / Create Purchase Recon Modal w/ bankLocked guard, otherAdjustment, tax review banner & inline Add Supplier */}
      <ModalFrame open={Boolean(editRow)} size="lg" title={editRow?.id ? `Edit ${editRow.reference ?? ''}` : 'New Purchase Recon'} subtitle={!editRow?.id && nextRefQ.data ? `Next Reference: ${nextRefQ.data}` : undefined} icon="reconcile" onClose={() => setEditRow(null)}>
        <form className="space-y-3 text-xs" onSubmit={(e: FormEvent) => { e.preventDefault(); if (editRow) saveMut.mutate(editRow); }}>
          {bankLocked ? (
            <div className="erp-card p-2.5 erp-tone-warning font-semibold">
              Bank-Linked Lock Active: {formatInr(editRow?.linkedAmount ?? 0)} is already linked to bank statement transaction(s). Core fields are locked; only Notes can be updated.
            </div>
          ) : null}
          {!bankLocked && Math.abs(taxDiffPreview) > 0.01 && Number(editRow?.invoiceValue ?? 0) > 0 ? (
            <div className="erp-card p-2.5 erp-tone-warning">
              <strong>Tax Review Warning:</strong> Invoice Value differs from Taxable + CGST + SGST + IGST + Other Adj by <span className="erp-mono font-bold">{formatInr(taxDiffPreview)}</span>.
            </div>
          ) : null}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Search Recon Supplier (server returns top 100)" htmlFor="pr-sq">
              <div className="flex gap-2">
                <ErpInput id="pr-sq" disabled={bankLocked} placeholder="Filter suppliers by name/GSTIN..." value={supplierSearch} onChange={(e) => setSupplierSearch(e.target.value)} />
                {canAddSupplier && !bankLocked ? (
                  <ErpButton size="sm" roleVariant="secondary" icon="create" onClick={() => setQuickAddSupOpen(true)}>+ Add</ErpButton>
                ) : null}
              </div>
            </FormField>
            <FormField label="Recon Supplier" required htmlFor="pr-sn">
              <ErpSelect
                id="pr-sn"
                disabled={bankLocked}
                value={String(editRow?.supplierId ?? '')}
                onChange={(e) => {
                  const found = (reconSuppliersQ.data ?? []).find((s) => String(s.id) === e.target.value);
                  setEditRow((p) => ({ ...p, supplierId: e.target.value, supplierName: found?.legalName ?? '' }));
                }}
              >
                <option value="">Select Recon Supplier...</option>
                {editRow?.supplierId && !(reconSuppliersQ.data ?? []).some((s) => String(s.id) === String(editRow.supplierId)) ? (
                  <option value={String(editRow.supplierId)}>{editRow.supplierName || `Supplier #${editRow.supplierId}`}</option>
                ) : null}
                {(reconSuppliersQ.data ?? []).map((s) => (
                  <option key={s.id} value={String(s.id)}>{s.legalName}{s.gstin ? ` (${s.gstin})` : ''}</option>
                ))}
              </ErpSelect>
            </FormField>
            <FormField label="Supplier Invoice No." required htmlFor="pr-in"><ErpInput id="pr-in" disabled={bankLocked} value={editRow?.supplierInvoiceNo ?? ''} onChange={(e) => setEditRow((p) => ({ ...p, supplierInvoiceNo: e.target.value }))} /></FormField>
            <FormField label="Invoice Date" required htmlFor="pr-dt"><ErpDatePicker disabled={bankLocked} value={editRow?.invoiceDate ?? ''} onChange={(v) => setEditRow((p) => ({ ...p, invoiceDate: v }))} /></FormField>
            <FormField label="Taxable Value" htmlFor="pr-tv"><ErpInput id="pr-tv" disabled={bankLocked} type="number" step="0.01" value={String(editRow?.taxableValue ?? 0)} onChange={(e) => setEditRow((p) => ({ ...p, taxableValue: Number(e.target.value) || 0 }))} /></FormField>
            <FormField label="CGST" htmlFor="pr-cg"><ErpInput id="pr-cg" disabled={bankLocked} type="number" step="0.01" value={String(editRow?.cgst ?? 0)} onChange={(e) => setEditRow((p) => ({ ...p, cgst: Number(e.target.value) || 0 }))} /></FormField>
            <FormField label="SGST / UTGST" htmlFor="pr-sg"><ErpInput id="pr-sg" disabled={bankLocked} type="number" step="0.01" value={String(editRow?.sgst ?? 0)} onChange={(e) => setEditRow((p) => ({ ...p, sgst: Number(e.target.value) || 0 }))} /></FormField>
            <FormField label="IGST" htmlFor="pr-ig"><ErpInput id="pr-ig" disabled={bankLocked} type="number" step="0.01" value={String(editRow?.igst ?? 0)} onChange={(e) => setEditRow((p) => ({ ...p, igst: Number(e.target.value) || 0 }))} /></FormField>
            <FormField label="Other Adjustment / Round-off" htmlFor="pr-oa"><ErpInput id="pr-oa" disabled={bankLocked} type="number" step="0.01" value={String(editRow?.otherAdjustment ?? 0)} onChange={(e) => setEditRow((p) => ({ ...p, otherAdjustment: Number(e.target.value) || 0 }))} /></FormField>
            <FormField label="Invoice Value" required htmlFor="pr-iv"><ErpInput id="pr-iv" disabled={bankLocked} type="number" step="0.01" min="0.01" value={String(editRow?.invoiceValue ?? 0)} onChange={(e) => setEditRow((p) => ({ ...p, invoiceValue: Number(e.target.value) || 0 }))} /></FormField>
          </div>
          <FormField label="Notes" htmlFor="pr-nt"><ErpTextarea id="pr-nt" value={editRow?.notes ?? ''} onChange={(e) => setEditRow((p) => ({ ...p, notes: e.target.value }))} /></FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setEditRow(null)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" disabled={saveMut.isPending}>{saveMut.isPending ? 'Saving...' : 'Save'}</ErpButton>
          </div>
        </form>
      </ModalFrame>

      {/* Inline Quick Add Recon Supplier Modal */}
      <ModalFrame open={quickAddSupOpen} size="sm" title="Quick Add Recon Supplier" icon="supplier" onClose={() => setQuickAddSupOpen(false)}>
        <form className="space-y-3 text-xs" onSubmit={(e) => { e.preventDefault(); quickAddSupMut.mutate(); }}>
          <FormField label="Legal / Trade Name" required htmlFor="qrs-ln"><ErpInput id="qrs-ln" value={quickSup.legalName ?? ''} onChange={(e) => setQuickSup((p) => ({ ...p, legalName: e.target.value }))} /></FormField>
          <FormField label="GSTIN" htmlFor="qrs-gs"><ErpInput id="qrs-gs" value={quickSup.gstin ?? ''} onChange={(e) => { const g = e.target.value.toUpperCase(); setQuickSup((p) => ({ ...p, gstin: g, ...(g.length >= 12 ? { pan: g.slice(2, 12) } : {}) })); }} /></FormField>
          <FormField label="PAN" htmlFor="qrs-pn"><ErpInput id="qrs-pn" value={quickSup.pan ?? ''} onChange={(e) => setQuickSup((p) => ({ ...p, pan: e.target.value.toUpperCase() }))} /></FormField>
          <FormField label="Phone" htmlFor="qrs-ph"><ErpInput id="qrs-ph" value={quickSup.phone ?? ''} onChange={(e) => setQuickSup((p) => ({ ...p, phone: e.target.value }))} /></FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setQuickAddSupOpen(false)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" disabled={quickAddSupMut.isPending}>Add Supplier</ErpButton>
          </div>
        </form>
      </ModalFrame>

      {/* Styled Delete Confirmation */}
      <ModalFrame open={Boolean(deleteTarget)} title="Delete Purchase Recon Record" icon="warning" size="sm" onClose={() => setDeleteTarget(null)}>
        <div className="space-y-3 text-xs">
          <p className="m-0">Delete Purchase Recon <strong>{deleteTarget?.reference || `#${deleteTarget?.id}`}</strong>?</p>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setDeleteTarget(null)}>Cancel</ErpButton>
            <ErpButton roleVariant="delete" disabled={delMut.isPending} onClick={() => { if (deleteTarget?.id) delMut.mutate(deleteTarget.id); }}>
              {delMut.isPending ? 'Deleting...' : 'Confirm Delete'}
            </ErpButton>
          </div>
        </div>
      </ModalFrame>
    </div>
  );
}

export function ReconSupplierView() {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [editSup, setEditSup] = useState<Partial<PurchaseReconSupplierDto> | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PurchaseReconSupplierDto | null>(null);
  const [recordsSup, setRecordsSup] = useState<PurchaseReconSupplierDto | null>(null);
  const [gstinMsg, setGstinMsg] = useState<{ tone: 'success' | 'warning' | 'danger'; text: string } | null>(null);

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { hasPermission } = useAuth();
  const { state: settings } = useSettings();

  const canCreate = hasPermission('RECON_SUPPLIER.CREATE');
  const canEdit = hasPermission('RECON_SUPPLIER.EDIT');
  const canDelete = hasPermission('RECON_SUPPLIER.DELETE');

  const supQ = useQuery({
    queryKey: ['purchase-recon', 'suppliers', search],
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams({ limit: '100' });
      if (search.trim()) p.set('q', search.trim());
      const res = await apiRequest<PurchaseReconSupplierDto[]>(`/api/purchase-recon/suppliers?${p.toString()}`, { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const nextRefQ = useQuery({
    queryKey: ['purchase-recon', 'suppliers', 'next-reference'],
    enabled: Boolean(editSup && !editSup.id),
    queryFn: async ({ signal }) => (await apiRequest<{ reference?: string }>('/api/purchase-recon/suppliers/next-reference', { signal })).data?.reference ?? '',
  });

  const verifyGstinMut = useMutation({
    mutationFn: async (gstin: string) => {
      const check = validateGstin(gstin);
      if (!check.valid) throw new Error(check.error || 'Invalid GSTIN.');
      return (await apiRequest<GstVerifyResponse>('/api/tally-automation/clients/verify-gstin', {
        method: 'POST',
        body: { gstin: check.normalized },
      })).data;
    },
    onSuccess: (res) => {
      const name = res?.legalName || res?.tradeName || '';
      setGstinMsg({ tone: 'success', text: `Verified: ${name || res?.gstin || 'Valid GSTIN'} (${res?.status || 'ACTIVE'})` });
      setEditSup((p) => ({
        ...p,
        legalName: p?.legalName?.trim() ? p.legalName : (name || p?.legalName),
        pan: res?.gstin && res.gstin.length >= 12 ? res.gstin.slice(2, 12) : p?.pan,
      }));
    },
    onError: (err) => setGstinMsg({ tone: 'danger', text: err instanceof Error ? err.message : 'Verification failed' }),
  });

  const saveMut = useMutation({
    mutationFn: async (s: Partial<PurchaseReconSupplierDto>) => {
      if (!s.legalName?.trim()) throw new Error('Legal / Trade Name is required.');
      if (s.gstin?.trim()) {
        const check = validateGstin(s.gstin);
        if (!check.valid) throw new Error(check.error || 'Invalid GSTIN.');
      }
      return apiRequest(s.id ? `/api/purchase-recon/suppliers/${s.id}` : '/api/purchase-recon/suppliers', { method: s.id ? 'PUT' : 'POST', body: s });
    },
    onSuccess: (res) => {
      const pending = Boolean(res.staged) || isPendingApprovalData(res.data);
      pushToast({ tone: pending ? 'warning' : 'success', title: pending ? 'Sent for Maker/Checker Approval' : 'Recon Supplier Saved' });
      setEditSup(null);
      setGstinMsg(null);
      void qc.invalidateQueries({ queryKey: ['purchase-recon', 'suppliers'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const delMut = useMutation({
    mutationFn: async (id: number) => apiRequest(`/api/purchase-recon/suppliers/${id}`, { method: 'DELETE' }),
    onSuccess: (res) => {
      const pending = Boolean(res.staged) || isPendingApprovalData(res.data);
      pushToast({ tone: pending ? 'warning' : 'info', title: pending ? 'Delete Sent for Approval' : 'Recon Supplier Deleted' });
      setDeleteTarget(null);
      void qc.invalidateQueries({ queryKey: ['purchase-recon', 'suppliers'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Delete Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const rows = supQ.data ?? [];
  const totalRecs = rows.reduce((s, r) => s + Number(r.reconCount ?? 0), 0);
  const pagedRows = useMemo(() => rows.slice((page - 1) * pageSize, page * pageSize), [rows, page, pageSize]);

  const exportCsv = () => {
    triggerCsvDownload(
      'recon-suppliers.csv',
      ['Reference', 'Legal Name', 'GSTIN', 'PAN', 'Contact Person', 'Phone', 'Email', 'Status', 'Source', 'Recon Records', 'Notes'],
      rows.map((r) => [r.reference ?? '', r.legalName, r.gstin ?? '', r.pan ?? '', r.contactPerson ?? '', r.phone ?? '', r.email ?? '', r.status ?? '', r.source ?? '', r.reconCount ?? 0, r.notes ?? ''])
    );
  };

  const exportPdf = () => {
    openPrintableRegisterPdf({
      title: 'Recon Suppliers Registry',
      companyName: settings.companyName,
      subtitle: `${rows.length} supplier(s) (server returns up to 100 matching search)`,
      headers: ['Reference', 'Legal Name', 'GSTIN', 'PAN', 'Phone', 'Recon Records', 'Status'],
      rows: rows.map((r) => [r.reference ?? '', r.legalName, r.gstin ?? '', r.pan ?? '', r.phone ?? '', r.reconCount ?? 0, r.status ?? 'ACTIVE']),
      moduleName: 'RECON_SUPPLIER',
    });
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="erp-w-search-md"><ErpInput placeholder="Search ref, name, GSTIN, phone..." value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} /></div>
          <ErpButton size="sm" roleVariant="secondary" icon="filter" onClick={() => { setSearch(''); setPage(1); }}>Reset</ErpButton>
          <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void supQ.refetch()}>Refresh</ErpButton>
          {rows.length >= 100 ? <StatusBadge status="Showing top 100 — refine search" tone="warning" /> : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {canCreate ? (
            <ErpButton size="sm" roleVariant="create" icon="create" onClick={() => { setGstinMsg(null); setEditSup({ legalName: '', status: 'ACTIVE' }); }}>
              New Recon Supplier
            </ErpButton>
          ) : null}
          <ExportMenu onExportExcel={exportCsv} onExportPdf={exportPdf} />
        </div>
      </div>

      <KpiCardRow items={[
        { id: 'tot', label: 'Total Suppliers', value: String(rows.length), icon: 'supplier', tone: 'primary' },
        { id: 'act', label: 'Active', value: String(rows.filter((r) => r.status !== 'INACTIVE').length), icon: 'approve', tone: 'success' },
        { id: 'imp', label: 'Imported', value: String(rows.filter((r) => (r.source ?? '').toUpperCase().includes('IMPORT')).length), icon: 'import', tone: 'purple' },
        { id: 'rec', label: 'Recon Records', value: String(totalRecs), icon: 'reconcile', tone: 'orange' },
      ]} />

      <ErpDataTable
        data={pagedRows.map((r, i) => ({ ...r, id: r.id ?? i }))}
        isLoading={supQ.isLoading}
        page={page}
        pageSize={pageSize}
        pageSizeOptions={[25, 50, 100, 200]}
        onPageSizeChange={(n) => { setPageSize(n); setPage(1); }}
        totalRows={rows.length}
        onPageChange={setPage}
        hideCsvButton
        onExportCsv={exportCsv}
        onRowClick={(r) => setRecordsSup(r)}
        columns={[
          { accessorKey: 'reference', header: 'Reference', cell: ({ row }) => <span className="erp-mono erp-fg-indigo font-semibold">{row.original.reference || '—'}</span> },
          { accessorKey: 'legalName', header: 'Legal / Trade Name' },
          { accessorKey: 'gstin', header: 'GSTIN', cell: ({ row }) => <span className="erp-mono">{row.original.gstin || '—'}</span> },
          { accessorKey: 'pan', header: 'PAN', cell: ({ row }) => <span className="erp-mono">{row.original.pan || '—'}</span> },
          { accessorKey: 'phone', header: 'Phone' },
          {
            accessorKey: 'reconCount',
            header: 'Recon Records',
            cell: ({ row }) => (
              <ErpButton size="sm" roleVariant="ghost" onClick={() => setRecordsSup(row.original)}>
                <StatusBadge status={String(row.original.reconCount ?? 0)} tone="indigo" />
              </ErpButton>
            ),
            meta: { align: 'center' },
          },
          { accessorKey: 'source', header: 'Source' },
          { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'ACTIVE'} />, meta: { align: 'center' } },
          {
            id: 'act',
            header: 'Actions',
            cell: ({ row }) => {
              const r = row.original;
              const items: ActionMenuItem[] = [
                { id: 'rec', label: 'View Recon Records', icon: 'reconcile', tone: 'indigo', onSelect: () => setRecordsSup(r) },
                ...(canEdit ? [{ id: 'ed', label: 'Edit Supplier', icon: 'edit' as const, tone: 'primary' as const, onSelect: () => { setGstinMsg(null); setEditSup(r); } }] : []),
                ...(canDelete ? [{ id: 'del', label: 'Delete Supplier', icon: 'delete' as const, tone: 'danger' as const, dividerBefore: true, onSelect: () => setDeleteTarget(r) }] : []),
              ];
              return <ActionMenu items={items} />;
            },
            meta: { align: 'center' },
          },
        ]}
      />

      <ModalFrame open={Boolean(editSup)} size="lg" title={editSup?.id ? `Edit Recon Supplier — ${editSup.reference || ''}` : 'New Recon Supplier'} icon="supplier" onClose={() => { setEditSup(null); setGstinMsg(null); }}>
        <form className="space-y-3 text-xs" onSubmit={(e: FormEvent) => { e.preventDefault(); if (editSup) saveMut.mutate(editSup); }}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="System Reference" htmlFor="rs-ref">
              <ErpInput id="rs-ref" readOnly value={editSup?.id ? (editSup.reference ?? '') : (nextRefQ.data ?? 'Auto-generated')} />
            </FormField>
            <FormField label="Status" htmlFor="rs-st">
              <ErpSelect id="rs-st" value={editSup?.status ?? 'ACTIVE'} onChange={(e) => setEditSup((p) => ({ ...p, status: e.target.value }))}>
                <option value="ACTIVE">ACTIVE</option>
                <option value="INACTIVE">INACTIVE</option>
              </ErpSelect>
            </FormField>
            <FormField label="Trade / Legal Name" required htmlFor="rs-ln"><ErpInput id="rs-ln" value={editSup?.legalName ?? ''} onChange={(e) => setEditSup((p) => ({ ...p, legalName: e.target.value }))} /></FormField>
            <FormField label="GSTIN" htmlFor="rs-gs">
              <div className="flex gap-2">
                <ErpInput
                  id="rs-gs"
                  value={editSup?.gstin ?? ''}
                  onChange={(e) => {
                    const g = e.target.value.toUpperCase();
                    setGstinMsg(null);
                    setEditSup((p) => ({ ...p, gstin: g, ...(g.length >= 12 ? { pan: g.slice(2, 12) } : {}) }));
                  }}
                />
                <ErpButton
                  size="sm"
                  roleVariant="secondary"
                  icon="approve"
                  disabled={!editSup?.gstin?.trim() || verifyGstinMut.isPending}
                  onClick={() => { if (editSup?.gstin) verifyGstinMut.mutate(editSup.gstin); }}
                >
                  {verifyGstinMut.isPending ? 'Checking...' : 'Verify'}
                </ErpButton>
              </div>
            </FormField>
            {gstinMsg ? (
              <div className={`sm:col-span-2 erp-card p-2 ${gstinMsg.tone === 'success' ? 'erp-tone-success' : 'erp-tone-danger'}`}>
                {gstinMsg.text}
              </div>
            ) : null}
            <FormField label="PAN" htmlFor="rs-pn"><ErpInput id="rs-pn" value={editSup?.pan ?? ''} onChange={(e) => setEditSup((p) => ({ ...p, pan: e.target.value.toUpperCase() }))} /></FormField>
            <FormField label="Contact Person" htmlFor="rs-cp"><ErpInput id="rs-cp" value={editSup?.contactPerson ?? ''} onChange={(e) => setEditSup((p) => ({ ...p, contactPerson: e.target.value }))} /></FormField>
            <FormField label="Phone" htmlFor="rs-ph"><ErpInput id="rs-ph" value={editSup?.phone ?? ''} onChange={(e) => setEditSup((p) => ({ ...p, phone: e.target.value }))} /></FormField>
            <FormField label="Email" htmlFor="rs-em"><ErpInput id="rs-em" type="email" value={editSup?.email ?? ''} onChange={(e) => setEditSup((p) => ({ ...p, email: e.target.value }))} /></FormField>
          </div>
          <FormField label="Notes" htmlFor="rs-nt"><ErpTextarea id="rs-nt" value={editSup?.notes ?? ''} onChange={(e) => setEditSup((p) => ({ ...p, notes: e.target.value }))} /></FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setEditSup(null)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" disabled={saveMut.isPending}>{saveMut.isPending ? 'Saving...' : 'Save'}</ErpButton>
          </div>
        </form>
      </ModalFrame>

      {/* Styled Delete Confirmation Modal */}
      <ModalFrame open={Boolean(deleteTarget)} title="Delete Recon Supplier" icon="warning" size="sm" onClose={() => setDeleteTarget(null)}>
        <div className="space-y-3 text-xs">
          <p className="m-0">Delete Recon Supplier <strong>{deleteTarget?.legalName}</strong> ({deleteTarget?.reference || `#${deleteTarget?.id}`})?</p>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setDeleteTarget(null)}>Cancel</ErpButton>
            <ErpButton roleVariant="delete" disabled={delMut.isPending} onClick={() => { if (deleteTarget?.id) delMut.mutate(deleteTarget.id); }}>
              {delMut.isPending ? 'Deleting...' : 'Confirm Delete'}
            </ErpButton>
          </div>
        </div>
      </ModalFrame>

      <ReconSupplierRecordsDialog supplier={recordsSup} onClose={() => setRecordsSup(null)} />
    </div>
  );
}
