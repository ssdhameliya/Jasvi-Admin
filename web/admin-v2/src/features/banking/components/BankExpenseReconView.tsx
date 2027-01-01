import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu, type ActionMenuItem } from '../../../components/erp/ActionMenu';
import {
  ErpButton,
  ErpDatePicker,
  ErpIcon,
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
import { triggerCsvDownload, triggerXlsxDownload } from '../../../core/export/exportCsv';
import { fetchAllFilteredPages, openPrintableRegisterPdf } from '../../../core/export/exportRegister';
import { useLookupValues, useReferenceFormats } from '../../../core/lookups/useLookups';
import { useDeepLink } from '../../../core/navigation/deepLinkRouter';
import { useSettings } from '../../../core/settings/settingsStore';
import type { IconKey, SemanticTone } from '../../../core/ui/iconRegistry';
import { validateGstin } from '../../../core/validation/gstin';
import { LinkedRecordsModal } from './BankActionModals';
import { ReconSupplierRecordsDialog } from './ReconSupplierRecordsDialog';

interface AttachmentRow {
  id: number;
  fileName?: string;
  createdBy?: string;
  createdAt?: string;
}

interface LookupDto {
  id?: number;
  lookupValue?: string;
  description?: string;
  active?: boolean;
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

function hasLinkedErpRecord(row: FinanceEntryDto): boolean {
  const t = String(row.linkedTargetType ?? '').toUpperCase();
  return Boolean(row.linkedDocumentNo) || (Boolean(row.linkedTargetId) && ['SALE', 'PURCHASE', 'PURCHASE_RECON'].includes(t));
}

function currentYearStartIso(): string {
  const today = todayBusinessIso();
  const yr = today.slice(0, 4);
  return `${yr}-01-01`;
}

function formatStatementFallbackRef(statementId?: number | null, formats?: Record<string, unknown> | null): string {
  if (!statementId) return '';
  const fmtRaw = formats && typeof formats.REF_BANK_STATEMENT === 'string' ? formats.REF_BANK_STATEMENT.trim() : '';
  const prefix = fmtRaw.split('/')[0] || 'BST';
  return `${prefix}/${String(statementId).padStart(5, '0')}`;
}

function expenseCategoryMeta(category: string): { tone: SemanticTone; icon: IconKey } {
  const c = category.toLowerCase();
  if (c.includes('office') || c.includes('admin') || c.includes('rent')) return { tone: 'purple', icon: 'ledger' };
  if (c.includes('travel') || c.includes('transport') || c.includes('fuel') || c.includes('logistics')) return { tone: 'info', icon: 'challan' };
  if (c.includes('market') || c.includes('maint') || c.includes('repair')) return { tone: 'orange', icon: 'diagnostic' };
  if (c.includes('salary') || c.includes('wage') || c.includes('staff')) return { tone: 'indigo', icon: 'customer' };
  if (c.includes('tax') || c.includes('gst') || c.includes('fee') || c.includes('bank')) return { tone: 'warning', icon: 'tax' };
  return { tone: 'teal', icon: 'tag' };
}

function useDebouncedValue(value: string, delayMs = 180): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(id);
  }, [value, delayMs]);
  return debounced;
}

export function BankExpenseView({
  initialMode = 'BANK',
  onModeChange,
}: {
  initialMode?: 'BANK' | 'EXPENSE';
  onModeChange?: (mode: 'BANK' | 'EXPENSE') => void;
}) {
  const [mode, setMode] = useState<'BANK' | 'EXPENSE'>(initialMode);
  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebouncedValue(searchInput, 180);
  const [typeFilter, setTypeFilter] = useState('');
  const [fromDate, setFromDate] = useState(currentYearStartIso);
  const [toDate, setToDate] = useState(todayBusinessIso);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [exporting, setExporting] = useState(false);

  const [editItem, setEditItem] = useState<Partial<FinanceEntryDto> | null>(null);
  const [detailItem, setDetailItem] = useState<FinanceEntryDto | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FinanceEntryDto | null>(null);
  const [lockedAlertRow, setLockedAlertRow] = useState<FinanceEntryDto | null>(null);
  const [linkageEntry, setLinkageEntry] = useState<FinanceEntryDto | null>(null);

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { pending, consumeForView, openDeepLink } = useDeepLink();
  useEffect(() => {
    const dl = consumeForView(mode === 'BANK' ? 'bank-entry' : 'expense-entry');
    if (dl?.reference) setSearchInput(dl.reference);
  }, [pending, consumeForView, mode]);
  const { hasPermission } = useAuth();
  const { state: settings, getSetting } = useSettings();
  const refFormatsQ = useReferenceFormats();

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

  const switchMode = (next: 'BANK' | 'EXPENSE') => {
    setMode(next);
    setTypeFilter('');
    setPage(1);
    setDetailItem(null);
    onModeChange?.(next);
  };

  // Authentic Master Lookups — BANK_ACCOUNT fetched with descriptions to match Desktop "{lookupValue} - {description}"
  const payModesQ = useLookupValues('PAYMENT_MODE');
  const expCatsQ = useLookupValues('EXPENSE_CATEGORY');
  const bankAcctsFullQ = useQuery({
    queryKey: ['lookup', 'full', 'BANK_ACCOUNT'],
    staleTime: 5 * 60_000,
    queryFn: async ({ signal }) => {
      const res = await apiRequest<LookupDto[]>('/api/master/lookups/category/BANK_ACCOUNT', { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const payModeOptions = payModesQ.data ?? [];
  const expCategoryOptions = expCatsQ.data ?? [];
  const bankAcctOptions = useMemo(() => {
    const accounts: string[] = [];
    for (const l of bankAcctsFullQ.data ?? []) {
      if (l.active === false) continue;
      const val = (l.lookupValue ?? '').trim();
      if (!val) continue;
      const desc = (l.description ?? '').trim();
      const label = desc ? `${val} - ${desc}` : val;
      if (!accounts.includes(label)) accounts.push(label);
    }
    if (accounts.length === 0) {
      const bank = getSetting('payment.bankName', '').trim();
      const number = getSetting('payment.accountNumber', '').trim();
      if (number) accounts.push(bank ? `${number} - ${bank}` : number);
    }
    if (accounts.length === 0) accounts.push('Cash / General');
    return accounts;
  }, [bankAcctsFullQ.data, getSetting]);

  const defaultBankAccount = bankAcctOptions[0] ?? 'Cash / General';
  const defaultPaymentMode = payModeOptions[0] ?? '';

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
    queryKey: ['ops', 'finance', 'page', mode, page, pageSize, debouncedSearch, typeFilter, fromDate, toDate],
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams({ mode, page: String(page - 1), size: String(pageSize), period: '' });
      if (debouncedSearch.trim()) p.set('q', debouncedSearch.trim());
      if (typeFilter) p.set('type', typeFilter);
      if (fromDate) p.set('from', fromDate);
      if (toDate) p.set('to', toDate);
      return (await apiRequest<FinanceEntryPageDto>(`/api/operations/finance/page?${p.toString()}`, { signal })).data;
    },
  });

  const saveMut = useMutation({
    mutationFn: async (item: Partial<FinanceEntryDto>) => {
      if (item.id && isFinanceReconciled(item as FinanceEntryDto)) {
        throw new Error('This bank entry/expense is reconciled with Bank Statement. Reverse / Unmatch it in Bank Statement before editing.');
      }
      if (!item.voucherDate) throw new Error('Select a date.');
      if (!String(item.notes ?? '').trim()) throw new Error('Enter a description.');
      const amt = Number(item.amount ?? 0);
      if (!Number.isFinite(amt)) throw new Error('Enter a valid amount.');
      if (amt <= 0) throw new Error('Amount must be greater than zero.');
      if (payModeOptions.length === 0 && !String(item.paymentMode ?? '').trim()) {
        throw new Error('No Payment Mode is configured in Master Data.');
      }
      if (!String(item.paymentMode ?? '').trim()) throw new Error('Select payment mode.');
      if (mode === 'BANK') {
        if (!String(item.accountName ?? '').trim()) throw new Error('Select bank account.');
      } else {
        if (expCategoryOptions.length === 0 && !String(item.category ?? '').trim()) {
          throw new Error('No Expense Category is configured in Master Data.');
        }
        if (!String(item.category ?? '').trim() || !String(item.accountName ?? '').trim()) {
          throw new Error('Select expense category and account.');
        }
      }

      const payload: Partial<FinanceEntryDto> =
        mode === 'BANK'
          ? {
              ...item,
              voucherType: String(item.voucherType ?? '').toUpperCase().includes('WITHDRAW') ? 'BANK WITHDRAWAL' : 'BANK DEPOSIT',
              category: String(item.voucherType ?? '').toUpperCase().includes('WITHDRAW') ? 'Withdrawal' : 'Deposit',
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
      if (!pending && res.data && res.data.id) {
        setDetailItem(res.data);
      }
      void qc.invalidateQueries({ queryKey: ['ops', 'finance'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const delMut = useMutation({
    mutationFn: async (row: FinanceEntryDto) => {
      if (isFinanceReconciled(row)) {
        throw new Error('This bank entry/expense is reconciled with Bank Statement. Reverse / Unmatch it in Bank Statement first.');
      }
      return apiRequest(`/api/operations/finance/${row.id}?rowVersion=${row.rowVersion ?? 0}`, { method: 'DELETE' });
    },
    onSuccess: (res) => {
      const pending = Boolean(res.staged) || isPendingApprovalData(res.data);
      pushToast({
        tone: pending ? 'warning' : 'success',
        title: pending ? 'Delete Sent for Maker/Checker Approval' : `${mode === 'BANK' ? 'Bank Entry' : 'Expense'} Deleted`,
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
  const metricsUnavailable = metricsQ.isError;

  const openNewEntry = () => {
    setEditItem({
      voucherType: mode === 'BANK' ? 'BANK DEPOSIT' : 'EXPENSE',
      voucherDate: todayBusinessIso(),
      accountName: defaultBankAccount,
      paymentMode: defaultPaymentMode,
      category: mode === 'EXPENSE' ? '' : 'Deposit',
      amount: 0,
    });
  };

  const attemptEdit = (r: FinanceEntryDto) => {
    if (isFinanceReconciled(r)) {
      setLockedAlertRow(r);
      return;
    }
    setEditItem(r);
  };

  const attemptDelete = (r: FinanceEntryDto) => {
    if (isFinanceReconciled(r)) {
      setLockedAlertRow(r);
      return;
    }
    setDeleteTarget(r);
  };

  const resetFilters = () => {
    setSearchInput('');
    setTypeFilter('');
    setFromDate(currentYearStartIso());
    setToDate(todayBusinessIso());
    setPage(1);
  };

  const fetchAllFinanceRows = async (): Promise<FinanceEntryDto[]> => {
    return fetchAllFilteredPages<FinanceEntryDto>((pIdx, size) => {
      const p = new URLSearchParams({ mode, page: String(pIdx), size: String(size), period: '' });
      if (debouncedSearch.trim()) p.set('q', debouncedSearch.trim());
      if (typeFilter) p.set('type', typeFilter);
      if (fromDate) p.set('from', fromDate);
      if (toDate) p.set('to', toDate);
      return `/api/operations/finance/page?${p.toString()}`;
    });
  };

  const exportFormat = async (fmt: 'XLSX' | 'CSV') => {
    setExporting(true);
    try {
      const all = await fetchAllFinanceRows();
      if (all.length === 0) {
        pushToast({ tone: 'info', title: 'No entries to export.' });
        return;
      }
      const isBank = mode === 'BANK';
      const headers = ['Date', 'Type / Category', 'Description', 'Account', 'Payment Mode', 'Amount', 'Reference', 'Match / Link'];
      const mapped = all.map((r) => [
        formatBusinessDate(r.voucherDate),
        isBank ? (String(r.voucherType ?? '').toUpperCase().includes('DEPOSIT') ? 'Deposit' : 'Withdrawal') : (r.category ?? ''),
        r.notes ?? '',
        r.accountName ?? '',
        r.paymentMode ?? '',
        Number(r.amount ?? 0),
        r.referenceNo ?? '',
        [
          r.statementReference || formatStatementFallbackRef(r.statementTransactionId, refFormatsQ.data),
          r.linkedDocumentNo,
        ].filter(Boolean).join(' • '),
      ]);
      const base = isBank ? 'Bank_Entries' : 'Expense_Entries';
      if (fmt === 'XLSX') {
        triggerXlsxDownload(`${base}.xlsx`, isBank ? 'Bank Entries' : 'Expense Entries', headers, mapped);
      } else {
        triggerCsvDownload(`${base}.csv`, headers, mapped);
      }
      pushToast({ tone: 'success', title: `Exported ${all.length} record(s) (${fmt})` });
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
        headers: ['Date', 'Type/Category', 'Description', 'Account', 'Ref', 'Amount', 'Match / Link'],
        rows: all.map((r) => [
          formatBusinessDate(r.voucherDate),
          mode === 'BANK'
            ? (String(r.voucherType ?? '').toUpperCase().includes('DEPOSIT') ? 'Deposit' : 'Withdrawal')
            : (r.category ?? ''),
          r.notes ?? '',
          r.accountName ?? '',
          r.referenceNo ?? '',
          formatInr(r.amount ?? 0),
          [
            r.statementReference || formatStatementFallbackRef(r.statementTransactionId, refFormatsQ.data),
            r.linkedDocumentNo,
          ].filter(Boolean).join(' / ') || '—',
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
    const isBank = mode === 'BANK';
    return [
      { accessorKey: 'voucherDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.voucherDate) },
      {
        accessorKey: isBank ? 'voucherType' : 'category',
        header: isBank ? 'Type' : 'Category',
        cell: ({ row }) => {
          if (isBank) {
            const isDeposit = String(row.original.voucherType ?? '').toUpperCase().includes('DEPOSIT');
            return (
              <span className="inline-flex items-center gap-1">
                <ErpIcon name={isDeposit ? 'amount' : 'wallet'} size={13} tone={isDeposit ? 'success' : 'danger'} />
                <StatusBadge status={isDeposit ? 'Deposit' : 'Withdrawal'} tone={isDeposit ? 'success' : 'danger'} />
              </span>
            );
          }
          const cat = row.original.category || 'Other';
          const meta = expenseCategoryMeta(cat);
          return (
            <span className="inline-flex items-center gap-1">
              <ErpIcon name={meta.icon} size={13} tone={meta.tone} />
              <StatusBadge status={cat} tone={meta.tone} />
            </span>
          );
        },
        meta: { align: 'center' },
      },
      { accessorKey: 'notes', header: 'Description', cell: ({ row }) => row.original.notes || '—' },
      { accessorKey: 'accountName', header: 'Account' },
      ...(!isBank ? [{ accessorKey: 'paymentMode', header: 'Mode' } satisfies ColumnDef<FinanceEntryDto & { id: number }>] : []),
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
          const stmtRef = r.statementReference || formatStatementFallbackRef(r.statementTransactionId, refFormatsQ.data);
          if (!stmtRef && !r.linkedDocumentNo) return <span>—</span>;
          return (
            <div className="flex flex-wrap items-center gap-1">
              {r.linkedDocumentNo ? (
                <ErpButton
                  size="sm"
                  roleVariant="ghost"
                  icon="link"
                  title={`Open Linked ERP Document: ${r.linkedDocumentNo}`}
                  onClick={() => openDeepLink({ moduleKey: r.linkedTargetType, reference: r.linkedDocumentNo, source: isBank ? 'Bank Entry' : 'Expense Entry' })}
                >
                  <span className="erp-mono erp-fg-teal font-semibold">{r.linkedDocumentNo}</span>
                </ErpButton>
              ) : null}
              {stmtRef ? (
                <ErpButton
                  size="sm"
                  roleVariant="ghost"
                  icon="bank"
                  title={`Open Bank Statement Transaction: ${stmtRef}`}
                  onClick={() => openDeepLink({ moduleKey: 'BANK_STATEMENT', reference: stmtRef, source: isBank ? 'Bank Entry' : 'Expense Entry' })}
                >
                  <span className="erp-mono erp-fg-primary font-semibold">{stmtRef}</span>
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
          const hasErp = hasLinkedErpRecord(r);
          const stmtRef = r.statementReference || formatStatementFallbackRef(r.statementTransactionId, refFormatsQ.data);
          const entityLabel = isBank ? 'Bank Entry' : 'Expense';
          const items: ActionMenuItem[] = [
            { id: 'view', label: `View ${entityLabel}`, icon: 'view', tone: 'info', onSelect: () => setDetailItem(r) },
            ...(r.statementTransactionId != null && canViewStmtTab
              ? [{ id: 'stmt', label: 'Open Bank Statement', icon: 'bank' as const, tone: 'purple' as const, onSelect: () => openDeepLink({ moduleKey: 'BANK_STATEMENT', reference: stmtRef, source: entityLabel }) }]
              : []),
            ...(hasErp
              ? [{ id: 'erp', label: 'Open Linked ERP Record', icon: 'link' as const, tone: 'teal' as const, onSelect: () => openDeepLink({ moduleKey: r.linkedTargetType, reference: r.linkedDocumentNo, source: entityLabel }) }]
              : []),
            ...((hasErp || r.statementTransactionId != null)
              ? [{ id: 'links', label: 'Linked ERP Transactions', icon: 'link' as const, tone: 'indigo' as const, onSelect: () => setLinkageEntry(r) }]
              : []),
            {
              id: 'edit',
              label: reconciled ? `Edit ${entityLabel} (Reconciled)` : `Edit ${entityLabel}`,
              icon: 'edit',
              tone: 'primary',
              disabled: !canEdit || reconciled,
              onSelect: () => attemptEdit(r),
            },
            {
              id: 'del',
              label: reconciled ? `Delete ${entityLabel} (Reconciled)` : `Delete ${entityLabel}`,
              icon: 'delete',
              tone: 'danger',
              disabled: !canDelete || reconciled,
              onSelect: () => attemptDelete(r),
            },
          ];
          return <ActionMenu items={items} />;
        },
        meta: { align: 'center' },
      },
    ];
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, canEdit, canDelete, canViewStmtTab, refFormatsQ.data]);

  const kpiItems = metricsUnavailable
    ? mode === 'BANK'
      ? [
          { id: 'bal', label: 'Cash & Bank Position', value: 'Unavailable', icon: 'bank' as const, tone: 'primary' as const, pill: 'Net', sublabel: 'Server data unavailable' },
          { id: 'in', label: 'Bank & Cash Inflows', value: 'Unavailable', icon: 'amount' as const, tone: 'purple' as const, pill: 'Inflow', sublabel: 'Server data unavailable' },
          { id: 'out', label: 'Bank & Cash Outflows', value: 'Unavailable', icon: 'wallet' as const, tone: 'success' as const, pill: 'Outflow', sublabel: 'Server data unavailable' },
          { id: 'pen', label: 'Pending Reconcile', value: 'Unavailable', icon: 'payment' as const, tone: 'danger' as const, pill: 'Queue', sublabel: 'Server data unavailable' },
        ]
      : [
          { id: 'mo', label: 'Total Expenses (This Month)', value: 'Unavailable', icon: 'bank' as const, tone: 'primary' as const, pill: 'Month', sublabel: 'Server data unavailable' },
          { id: 'yr', label: 'Total Expenses (This Year)', value: 'Unavailable', icon: 'amount' as const, tone: 'purple' as const, pill: 'YTD', sublabel: 'Server data unavailable' },
          { id: 'top', label: 'Top Expense Category', value: 'Unavailable', icon: 'wallet' as const, tone: 'success' as const, pill: 'Top', sublabel: 'Server data unavailable' },
          { id: 'pen', label: 'Pending Reconcile', value: 'Unavailable', icon: 'payment' as const, tone: 'danger' as const, pill: 'Queue', sublabel: 'Server data unavailable' },
        ]
    : mode === 'BANK'
      ? [
          { id: 'bal', label: 'Cash & Bank Position', value: formatInr(m?.bankBalance ?? 0), icon: 'bank' as const, tone: 'primary' as const, pill: 'Net', pillTone: 'neutral' as const, sublabel: 'All inflows less outflows' },
          { id: 'in', label: 'Bank & Cash Inflows', value: formatInr(m?.credits ?? 0), icon: 'amount' as const, tone: 'purple' as const, pill: 'Inflow', pillTone: 'success' as const, sublabel: `${m?.depositCount ?? 0} receipts / deposits` },
          { id: 'out', label: 'Bank & Cash Outflows', value: formatInr(m?.debits ?? 0), icon: 'wallet' as const, tone: 'success' as const, pill: 'Outflow', pillTone: 'warning' as const, sublabel: `${m?.withdrawalCount ?? 0} payouts / refunds` },
          { id: 'pen', label: 'Pending Reconcile', value: `${m?.pendingReconcile ?? 0} entries`, icon: 'payment' as const, tone: 'danger' as const, pill: 'Queue', pillTone: 'info' as const, sublabel: formatInr(m?.pendingReconcileAmount ?? 0) },
        ]
      : [
          { id: 'mo', label: 'Total Expenses (This Month)', value: formatInr(m?.expenseMonth ?? 0), icon: 'bank' as const, tone: 'primary' as const, pill: 'Month', pillTone: 'info' as const, sublabel: `${m?.expenseEntries ?? 0} entries` },
          { id: 'yr', label: 'Total Expenses (This Year)', value: formatInr(m?.expenseYear ?? 0), icon: 'amount' as const, tone: 'purple' as const, pill: 'YTD', pillTone: 'purple' as const, sublabel: 'Year to date' },
          { id: 'top', label: 'Top Expense Category', value: m?.topExpenseCategory || 'No expenses', icon: 'wallet' as const, tone: 'success' as const, pill: 'Top', pillTone: 'success' as const, sublabel: formatInr(m?.topExpenseAmount ?? 0) },
          { id: 'pen', label: 'Pending Reconcile', value: `${m?.pendingReconcile ?? 0} entries`, icon: 'payment' as const, tone: 'danger' as const, pill: 'Queue', pillTone: 'info' as const, sublabel: formatInr(m?.pendingReconcileAmount ?? 0) },
        ];

  const isBankMode = mode === 'BANK';
  const entryNoun = isBankMode ? 'Bank Entry' : 'Expense';
  const detailReconciled = detailItem ? isFinanceReconciled(detailItem) : false;
  const detailStmtRef = detailItem
    ? (detailItem.statementReference || formatStatementFallbackRef(detailItem.statementTransactionId, refFormatsQ.data))
    : '';

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          {canViewBankTab ? (
            <ErpButton size="sm" icon="bank" roleVariant={isBankMode ? 'primary' : 'ghost'} onClick={() => switchMode('BANK')}>
              Bank Entry
            </ErpButton>
          ) : null}
          {canViewExpTab ? (
            <ErpButton size="sm" icon="payment" roleVariant={!isBankMode ? 'primary' : 'ghost'} onClick={() => switchMode('EXPENSE')}>
              Expense Entry
            </ErpButton>
          ) : null}
          {canViewStmtTab ? (
            <ErpButton size="sm" icon="link" roleVariant="ghost" onClick={() => openDeepLink({ moduleKey: 'BANK_STATEMENT', reference: '', source: entryNoun })}>
              Bank Reconciliation
            </ErpButton>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <ErpButton size="sm" roleVariant="secondary" icon="refresh" disabled={listQ.isFetching} onClick={() => { void listQ.refetch(); void metricsQ.refetch(); }}>
            Refresh
          </ErpButton>
          <ExportMenu exporting={exporting} onExportExcel={() => void exportFormat('XLSX')} onExportCsv={() => void exportFormat('CSV')} onExportPdf={() => void exportPdf()} />
          <ErpButton size="sm" roleVariant="create" icon="create" disabled={!canCreate} onClick={openNewEntry}>
            {isBankMode ? 'Add Entry' : 'Add Expense'}
          </ErpButton>
        </div>
      </div>

      <KpiCardRow items={kpiItems} />

      <div className="flex items-center justify-between">
        <h2 className="m-0 text-sm font-bold">{isBankMode ? 'Bank Entries' : 'Expense Entries'}</h2>
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <div className="erp-w-search-md">
          <FormField label="Search" htmlFor="be-search">
            <ErpInput
              id="be-search"
              placeholder="Search reference, description..."
              value={searchInput}
              onChange={(e) => { setSearchInput(e.target.value); setPage(1); }}
              onKeyDown={(e) => { if (e.key === 'Escape') { setSearchInput(''); setPage(1); } }}
            />
          </FormField>
        </div>
        <div className="erp-w-filter-md">
          <FormField label="Type" htmlFor="be-type">
            <ErpSelect id="be-type" value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value); setPage(1); }}>
              <option value="">{isBankMode ? 'All Types' : 'All Categories'}</option>
              {isBankMode ? (
                <>
                  <option value="Deposit">Deposit</option>
                  <option value="Withdrawal">Withdrawal</option>
                </>
              ) : (
                expCategoryOptions.map((c) => <option key={c} value={c}>{c}</option>)
              )}
            </ErpSelect>
          </FormField>
        </div>
        <FormField label="From Date" htmlFor="be-from">
          <ErpDatePicker value={fromDate} onChange={(v) => { setFromDate(v); setPage(1); }} />
        </FormField>
        <FormField label="To Date" htmlFor="be-to">
          <ErpDatePicker value={toDate} onChange={(v) => { setToDate(v); setPage(1); }} />
        </FormField>
        <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={resetFilters}>Reset</ErpButton>
      </div>

      <ErpDataTable
        data={rows.map((r, i) => ({ ...r, id: r.id ?? i }))}
        columns={cols}
        isLoading={listQ.isLoading || listQ.isFetching}
        page={page}
        pageSize={pageSize}
        pageSizeOptions={[10, 25, 50, 100]}
        onPageSizeChange={(n) => { setPageSize(n); setPage(1); }}
        totalRows={listQ.data?.totalRows ?? rows.length}
        onPageChange={setPage}
        hideCsvButton
        onExportCsv={() => void exportFormat('CSV')}
        unitLabel="entries"
        emptyMessage={isBankMode ? 'No bank entries found. Adjust the filters or add a new entry.' : 'No expenses found. Adjust the filters or add a new entry.'}
      />

      <ModalFrame
        open={Boolean(detailItem)}
        title={`${entryNoun} Details`}
        subtitle={detailItem ? `${formatBusinessDate(detailItem.voucherDate)} • ${isBankMode ? (String(detailItem.voucherType ?? '').toUpperCase().includes('DEPOSIT') ? 'Deposit' : 'Withdrawal') : (detailItem.category || 'Expense')}` : undefined}
        icon="view"
        size="lg"
        onClose={() => setDetailItem(null)}
      >
        {detailItem ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <div className="erp-card p-2"><div className="erp-fg-neutral">Date</div><div className="font-bold">{formatBusinessDate(detailItem.voucherDate)}</div></div>
              {detailItem.voucherNo ? (
                <div className="erp-card p-2"><div className="erp-fg-neutral">Voucher No.</div><div className="erp-mono font-bold erp-fg-indigo">{detailItem.voucherNo}</div></div>
              ) : null}
              <div className="erp-card p-2">
                <div className="erp-fg-neutral">{isBankMode ? 'Type' : 'Category'}</div>
                <div className="font-bold">
                  {isBankMode
                    ? (String(detailItem.voucherType ?? '').toUpperCase().includes('DEPOSIT') ? 'Deposit' : 'Withdrawal')
                    : (detailItem.category || '—')}
                </div>
              </div>
              <div className="erp-card p-2">
                <div className="erp-fg-neutral">Amount</div>
                <div className={`erp-mono font-bold ${String(detailItem.voucherType ?? '').toUpperCase().includes('DEPOSIT') ? 'erp-fg-success' : 'erp-fg-danger'}`}>
                  {formatInr(detailItem.amount ?? 0)}
                </div>
              </div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Account</div><div className="font-bold">{detailItem.accountName || '—'}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Payment Mode</div><div className="font-bold">{detailItem.paymentMode || '—'}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Reference No.</div><div className="erp-mono">{detailItem.referenceNo || '—'}</div></div>
              <div className="erp-card p-2">
                <div className="erp-fg-neutral">Match / Link</div>
                <div className="erp-mono">{[detailStmtRef, detailItem.linkedDocumentNo].filter(Boolean).join(' • ') || '—'}</div>
              </div>
            </div>
            <div className="erp-card p-2"><div className="erp-fg-neutral">Description</div><div>{detailItem.notes || '—'}</div></div>
            <div className="flex flex-wrap justify-end gap-2">
              {detailItem.statementTransactionId != null && canViewStmtTab ? (
                <ErpButton size="sm" roleVariant="secondary" icon="bank" onClick={() => { setDetailItem(null); openDeepLink({ moduleKey: 'BANK_STATEMENT', reference: detailStmtRef, source: entryNoun }); }}>
                  Open Bank Statement
                </ErpButton>
              ) : null}
              {hasLinkedErpRecord(detailItem) ? (
                <ErpButton size="sm" roleVariant="secondary" icon="link" onClick={() => { const ref = detailItem.linkedDocumentNo; const t = detailItem.linkedTargetType; setDetailItem(null); openDeepLink({ moduleKey: t, reference: ref, source: entryNoun }); }}>
                  Open Linked ERP
                </ErpButton>
              ) : null}
              {(detailItem.statementTransactionId != null || hasLinkedErpRecord(detailItem)) ? (
                <ErpButton size="sm" roleVariant="secondary" icon="view" onClick={() => { setLinkageEntry(detailItem); setDetailItem(null); }}>
                  Linked ERP Transactions
                </ErpButton>
              ) : null}
              <ErpButton
                size="sm"
                roleVariant="edit"
                icon="edit"
                disabled={!canEdit || detailReconciled}
                title={detailReconciled ? 'Reconciled entries must be reversed from Bank Statement before modification' : undefined}
                onClick={() => { const target = detailItem; setDetailItem(null); attemptEdit(target); }}
              >
                Edit {entryNoun}
              </ErpButton>
              <ErpButton size="sm" roleVariant="ghost" onClick={() => setDetailItem(null)}>Close</ErpButton>
            </div>
          </div>
        ) : null}
      </ModalFrame>

      <ModalFrame
        open={Boolean(editItem)}
        title={editItem?.id ? `Edit ${entryNoun}` : `New ${isBankMode ? 'Bank Entry' : 'Expense Entry'}`}
        subtitle={isBankMode ? 'Bank Account Ledger Record' : 'Corporate Expenditure Record'}
        icon="payment"
        size="lg"
        onClose={() => setEditItem(null)}
      >
        <form className="space-y-3 text-xs" onSubmit={(e: FormEvent) => { e.preventDefault(); if (editItem) saveMut.mutate(editItem); }}>
          {!editItem?.id && nextVoucherQ.data ? (
            <div className="erp-card p-2 erp-fg-neutral">Next Voucher: <strong className="erp-mono erp-fg-indigo">{nextVoucherQ.data}</strong></div>
          ) : null}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Date" required htmlFor="fe-dt">
              <ErpDatePicker value={editItem?.voucherDate ?? ''} onChange={(v) => setEditItem((p) => ({ ...p, voucherDate: v }))} />
            </FormField>
            {isBankMode ? (
              <FormField label="Type" required htmlFor="fe-ty">
                <div className="flex flex-wrap gap-2" id="fe-ty" role="radiogroup" aria-label="Bank entry type">
                  <ErpButton
                    size="sm"
                    icon="amount"
                    roleVariant={String(editItem?.voucherType ?? 'BANK DEPOSIT').toUpperCase().includes('DEPOSIT') ? 'primary' : 'secondary'}
                    onClick={() => setEditItem((p) => ({ ...p, voucherType: 'BANK DEPOSIT', category: 'Deposit' }))}
                  >
                    Deposit
                  </ErpButton>
                  <ErpButton
                    size="sm"
                    icon="wallet"
                    roleVariant={String(editItem?.voucherType ?? 'BANK DEPOSIT').toUpperCase().includes('WITHDRAW') ? 'delete' : 'secondary'}
                    onClick={() => setEditItem((p) => ({ ...p, voucherType: 'BANK WITHDRAWAL', category: 'Withdrawal' }))}
                  >
                    Withdrawal
                  </ErpButton>
                </div>
              </FormField>
            ) : (
              <FormField label="Category" required htmlFor="fe-cat">
                <ErpSelect id="fe-cat" value={editItem?.category ?? ''} onChange={(e) => setEditItem((p) => ({ ...p, category: e.target.value }))}>
                  <option value="">Select Category...</option>
                  {expCategoryOptions.map((c) => <option key={c} value={c}>{c}</option>)}
                </ErpSelect>
              </FormField>
            )}
            <FormField label="Account" required htmlFor="fe-ac">
              <ErpSelect id="fe-ac" value={editItem?.accountName ?? ''} onChange={(e) => setEditItem((p) => ({ ...p, accountName: e.target.value }))}>
                <option value="">Select Bank Account...</option>
                {editItem?.accountName && !bankAcctOptions.includes(editItem.accountName) ? (
                  <option value={editItem.accountName}>{editItem.accountName}</option>
                ) : null}
                {bankAcctOptions.map((a) => <option key={a} value={a}>{a}</option>)}
              </ErpSelect>
            </FormField>
            <FormField label="Payment Mode" required htmlFor="fe-md">
              <ErpSelect id="fe-md" value={editItem?.paymentMode ?? ''} onChange={(e) => setEditItem((p) => ({ ...p, paymentMode: e.target.value }))}>
                <option value="">Select Mode...</option>
                {editItem?.paymentMode && !payModeOptions.includes(editItem.paymentMode) ? (
                  <option value={editItem.paymentMode}>{editItem.paymentMode}</option>
                ) : null}
                {payModeOptions.map((pm) => <option key={pm} value={pm}>{pm}</option>)}
              </ErpSelect>
            </FormField>
            <FormField label="Reference No." htmlFor="fe-rf">
              <ErpInput id="fe-rf" placeholder="Enter reference / cheque no." value={editItem?.referenceNo ?? ''} onChange={(e) => setEditItem((p) => ({ ...p, referenceNo: e.target.value }))} />
            </FormField>
            <FormField label="Amount" required htmlFor="fe-am">
              <ErpInput id="fe-am" type="number" step="0.01" min="0.01" placeholder="₹   Enter amount" value={editItem?.amount ? String(editItem.amount) : ''} onChange={(e) => setEditItem((p) => ({ ...p, amount: Number(e.target.value) || 0 }))} />
            </FormField>
          </div>
          <FormField label="Description" required htmlFor="fe-nt">
            <ErpTextarea id="fe-nt" placeholder="Enter description" value={editItem?.notes ?? ''} onChange={(e) => setEditItem((p) => ({ ...p, notes: e.target.value }))} />
          </FormField>
          <div className="flex flex-wrap justify-between gap-2">
            <ErpButton
              size="sm"
              roleVariant="secondary"
              icon="refresh"
              onClick={() => setEditItem({
                ...(editItem?.id ? { id: editItem.id, rowVersion: editItem.rowVersion, voucherNo: editItem.voucherNo } : {}),
                voucherType: isBankMode ? 'BANK DEPOSIT' : 'EXPENSE',
                voucherDate: todayBusinessIso(),
                accountName: defaultBankAccount,
                paymentMode: defaultPaymentMode,
                category: isBankMode ? 'Deposit' : '',
                referenceNo: '',
                notes: '',
                amount: 0,
              })}
            >
              Clear
            </ErpButton>
            <div className="flex gap-2">
              <ErpButton roleVariant="ghost" onClick={() => setEditItem(null)}>Cancel</ErpButton>
              <ErpButton type="submit" roleVariant="save" disabled={saveMut.isPending}>
                {saveMut.isPending
                  ? 'Saving...'
                  : editItem?.id
                    ? (isBankMode ? 'Update Entry' : 'Update Expense')
                    : (isBankMode ? 'Save Entry' : 'Save Expense')}
              </ErpButton>
            </div>
          </div>
        </form>
      </ModalFrame>

      {/* Locked Entry Alert (Desktop parity) */}
      <ModalFrame open={Boolean(lockedAlertRow)} title="Locked Entry" icon="lock" size="sm" onClose={() => setLockedAlertRow(null)}>
        <div className="space-y-3 text-xs">
          <p className="m-0">
            This {isBankMode ? 'bank entry' : 'expense'} is reconciled with Bank Statement.
          </p>
          <p className="m-0 erp-fg-neutral">
            To modify/delete it, please Unmatch / Reverse it in Bank Statement first.
          </p>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="primary" onClick={() => setLockedAlertRow(null)}>OK</ErpButton>
          </div>
        </div>
      </ModalFrame>

      {/* Styled Delete Confirmation Modal */}
      <ModalFrame open={Boolean(deleteTarget)} title={`Delete ${entryNoun}`} icon="warning" size="sm" onClose={() => setDeleteTarget(null)}>
        <div className="space-y-3 text-xs">
          <p className="m-0 font-bold">Delete this entry? This action cannot be undone.</p>
          <p className="m-0 erp-fg-neutral">
            The associated ledger voucher and journal entry for <strong>{deleteTarget?.voucherNo || deleteTarget?.referenceNo || `#${deleteTarget?.id}`}</strong> ({formatInr(deleteTarget?.amount ?? 0)}) will be removed permanently.
          </p>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setDeleteTarget(null)}>Cancel</ErpButton>
            <ErpButton roleVariant="delete" disabled={delMut.isPending} onClick={() => { if (deleteTarget) delMut.mutate(deleteTarget); }}>
              {delMut.isPending ? 'Deleting...' : 'Delete Entry'}
            </ErpButton>
          </div>
        </div>
      </ModalFrame>

      <LinkedRecordsModal
        txId={linkageEntry?.statementTransactionId ?? null}
        financeId={linkageEntry?.id ?? null}
        docType={linkageEntry?.linkedTargetType}
        docId={linkageEntry?.linkedTargetId ?? null}
        docNo={linkageEntry?.linkedDocumentNo}
        bankRef={linkageEntry?.statementReference || linkageEntry?.voucherNo || undefined}
        bankAmount={linkageEntry?.amount}
        postingDate={linkageEntry?.voucherDate}
        entryTitle={linkageEntry ? (linkageEntry.voucherNo || `Entry #${linkageEntry.id ?? ''}`) : undefined}
        reconciliationLabel={linkageEntry ? (isFinanceReconciled(linkageEntry) ? 'RECONCILED' : 'UNMATCHED') : undefined}
        onClose={() => setLinkageEntry(null)}
      />
    </div>
  );
}

export function PurchaseReconView() {
  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebouncedValue(searchInput, 180);
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [exporting, setExporting] = useState(false);

  const [editRow, setEditRow] = useState<(Partial<Omit<PurchaseReconDto, 'supplierId'>> & { supplierId?: string | number | null }) | null>(null);
  const [supplierSearch, setSupplierSearch] = useState('');
  const [detailRow, setDetailRow] = useState<PurchaseReconDto | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PurchaseReconDto | null>(null);
  const [deleteAttTarget, setDeleteAttTarget] = useState<{ reconId: number; att: AttachmentRow } | null>(null);
  const [quickAddSupOpen, setQuickAddSupOpen] = useState(false);
  const [quickSup, setQuickSup] = useState<Partial<PurchaseReconSupplierDto>>({ legalName: '', status: 'ACTIVE' });
  const [attFile, setAttFile] = useState<File | null>(null);
  const [pendingAttFiles, setPendingAttFiles] = useState<File[]>([]);

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { hasPermission } = useAuth();
  const { state: settings } = useSettings();
  const { pending, consumeForView, openDeepLink } = useDeepLink();
  useEffect(() => {
    const dl = consumeForView('purchase-recon');
    if (dl?.reference) setSearchInput(dl.reference);
  }, [pending, consumeForView]);

  const canCreate = hasPermission('PURCHASE_RECON.CREATE');
  const canEdit = hasPermission('PURCHASE_RECON.EDIT');
  const canDelete = hasPermission('PURCHASE_RECON.DELETE');
  const canExport = hasPermission('PURCHASE_RECON.EXPORT');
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
    queryKey: ['purchase-recon', 'page', page, pageSize, debouncedSearch, status],
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams({ page: String(page - 1), size: String(pageSize) });
      if (debouncedSearch.trim()) p.set('q', debouncedSearch.trim());
      if (status) p.set('status', status);
      return (await apiRequest<PurchaseReconPageDto>(`/api/purchase-recon/records/page?${p.toString()}`, { signal })).data;
    },
  });

  const activeReconId = detailRow?.id ?? editRow?.id ?? null;

  const bankLinksQ = useQuery({
    queryKey: ['purchase-recon', 'bank-links', activeReconId],
    enabled: Boolean(activeReconId),
    queryFn: async ({ signal }) => {
      const res = await apiRequest<BankLinkDto[]>(`/api/purchase-recon/records/${activeReconId ?? 0}/bank-links`, { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const attachmentsQ = useQuery({
    queryKey: ['purchase-recon', 'attachments', activeReconId],
    enabled: Boolean(activeReconId),
    queryFn: async ({ signal }) => {
      const res = await apiRequest<AttachmentRow[]>(`/api/support/documents/PURCHASE_RECON/${activeReconId ?? 0}/attachments`, { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const uploadAttMut = useMutation({
    mutationFn: async (targetId: number) => {
      if (!targetId || !attFile) throw new Error('Select a file first.');
      return uploadBinary(`/api/support/documents/PURCHASE_RECON/${targetId}/attachments`, attFile, attFile.name);
    },
    onSuccess: (_res, targetId) => {
      pushToast({ tone: 'success', title: 'Attachment Uploaded' });
      setAttFile(null);
      void qc.invalidateQueries({ queryKey: ['purchase-recon', 'attachments', targetId] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Upload Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const delAttMut = useMutation({
    mutationFn: async (req: { reconId: number; attId: number }) =>
      apiRequest(`/api/support/documents/PURCHASE_RECON/${req.reconId}/attachments/${req.attId}`, { method: 'DELETE' }),
    onSuccess: (_res, req) => {
      pushToast({ tone: 'info', title: 'Attachment Deleted' });
      setDeleteAttTarget(null);
      void qc.invalidateQueries({ queryKey: ['purchase-recon', 'attachments', req.reconId] });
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
      return apiRequest<PurchaseReconDto>(r.id ? `/api/purchase-recon/records/${r.id}` : '/api/purchase-recon/records', {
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
    onSuccess: async (res) => {
      const pending = Boolean(res.staged) || isPendingApprovalData(res.data);
      const savedId = res.data?.id ?? editRow?.id ?? null;
      if (!pending && savedId && pendingAttFiles.length > 0) {
        for (const f of pendingAttFiles) {
          try {
            await uploadBinary(`/api/support/documents/PURCHASE_RECON/${savedId}/attachments`, f, f.name);
          } catch (err) {
            pushToast({ tone: 'warning', title: `Attachment skipped: ${f.name}`, body: err instanceof Error ? err.message : 'Upload failed' });
          }
        }
      }
      pushToast({ tone: pending ? 'warning' : 'success', title: pending ? 'Sent for Maker/Checker Approval' : 'Purchase Recon Saved' });
      setPendingAttFiles([]);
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

  const exportReconFormat = async (fmt: 'XLSX' | 'CSV') => {
    setExporting(true);
    try {
      const all = await fetchAllFilteredPages<PurchaseReconDto>((pIdx, size) => {
        const p = new URLSearchParams({ page: String(pIdx), size: String(size) });
        if (debouncedSearch.trim()) p.set('q', debouncedSearch.trim());
        if (status) p.set('status', status);
        return `/api/purchase-recon/records/page?${p.toString()}`;
      });
      const headers = ['System Ref', 'Invoice Date', 'Supplier', 'GSTIN', 'Supplier Invoice', 'Taxable', 'CGST', 'SGST', 'IGST', 'Other Adj', 'Invoice Value', 'Linked Amount', 'Balance', 'Status', 'Bank Refs', 'Source'];
      const mapped = all.map((r) => [
        r.reference ?? '',
        formatBusinessDate(r.invoiceDate),
        r.supplierName ?? '',
        r.supplierGstin ?? '',
        r.supplierInvoiceNo ?? '',
        Number(r.taxableValue ?? 0),
        Number(r.cgst ?? 0),
        Number(r.sgst ?? 0),
        Number(r.igst ?? 0),
        Number(r.otherAdjustment ?? 0),
        Number(r.invoiceValue ?? 0),
        Number(r.linkedAmount ?? 0),
        Number(r.balance ?? 0),
        r.status ?? '',
        (r.bankLinks ?? []).map((b) => b.bankReference).filter(Boolean).join('; '),
        r.source ?? '',
      ]);
      if (fmt === 'XLSX') {
        triggerXlsxDownload('Purchase_Recon_Register.xlsx', 'Purchase Recon', headers, mapped);
      } else {
        triggerCsvDownload('Purchase_Recon_Register.csv', headers, mapped);
      }
      pushToast({ tone: 'success', title: `Exported ${all.length} record(s) (${fmt})` });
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
        if (debouncedSearch.trim()) p.set('q', debouncedSearch.trim());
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

  const openLinkedAmount = (r: PurchaseReconDto) => {
    const links = r.bankLinks ?? [];
    if (links.length === 1 && links[0]) {
      openDeepLink({ moduleKey: 'BANK_STATEMENT', reference: links[0].bankReference || '', source: `Purchase Recon ${r.reference ?? ''}`.trim() });
      return;
    }
    setDetailRow(r);
  };

  const previewAttachment = async (reconId: number, a: AttachmentRow) => {
    try {
      const blob = await fetchAuthenticatedBlob(`/api/support/documents/PURCHASE_RECON/${reconId}/attachments/${a.id}`, a.fileName || 'attachment');
      window.open(blob.blobUrl, '_blank', 'noopener');
      window.setTimeout(() => URL.revokeObjectURL(blob.blobUrl), 60_000);
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Download Failed', body: err instanceof Error ? err.message : 'Error' });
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
        const r = row.original;
        const links = r.bankLinks ?? [];
        const amt = Number(r.linkedAmount ?? 0);
        if (amt <= 0.009 || links.length === 0) {
          return amt > 0.009 ? <span className="erp-mono erp-fg-success">{formatInr(amt)}</span> : <span>—</span>;
        }
        const first = links[0];
        const firstLabel = first?.bankReference || first?.financeVoucherNo || (first?.statementTransactionId ? `Bank #${first.statementTransactionId}` : 'Link');
        const label = links.length > 1 ? `${firstLabel} +${links.length - 1}` : firstLabel;
        const tooltip = links.map((lk) => `${lk.bankReference || lk.financeVoucherNo || 'Link'} • ${formatInr(lk.allocatedAmount ?? 0)}`).join('\n');
        return (
          <ErpButton size="sm" roleVariant="ghost" icon="link" title={tooltip} onClick={() => openLinkedAmount(r)}>
            <span className="erp-mono erp-fg-indigo font-semibold">{label}</span>
          </ErpButton>
        );
      },
    },
    { accessorKey: 'balance', header: 'Balance', cell: ({ row }) => <span className="erp-mono erp-fg-danger">{formatInr(row.original.balance ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'OPEN'} />, meta: { align: 'center' } },
    { accessorKey: 'source', header: 'Source' },
    {
      id: 'actions',
      header: 'Actions',
      cell: ({ row }) => {
        const r = row.original;
        const locked = Number(r.linkedAmount ?? 0) > 0.009;
        const linksCount = (r.bankLinks ?? []).length;
        const items: ActionMenuItem[] = [
          { id: 'vw', label: 'View', icon: 'view', tone: 'info', onSelect: () => setDetailRow(r) },
          ...(locked
            ? [{ id: 'bs', label: linksCount > 1 ? 'View Bank Statement Links' : 'Open Bank Statement', icon: 'bank' as const, tone: 'purple' as const, onSelect: () => openLinkedAmount(r) }]
            : []),
          { id: 'ed', label: locked ? 'Edit Notes' : 'Edit', icon: 'edit', tone: 'primary', disabled: !canEdit, onSelect: () => { setPendingAttFiles([]); setEditRow(r); } },
          { id: 'del', label: 'Delete', icon: 'delete', tone: 'danger', disabled: !canDelete || locked, onSelect: () => setDeleteTarget(r) },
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
        <h2 className="m-0 text-sm font-bold">Purchase Recon Register</h2>
        <div className="flex flex-wrap gap-2">
          <ErpButton size="sm" roleVariant="ghost" icon="bank" onClick={() => openDeepLink({ moduleKey: 'BANK_STATEMENT', reference: '', source: 'Purchase Recon' })}>Bank Statement</ErpButton>
          <ErpButton size="sm" roleVariant="secondary" icon="refresh" disabled={listQ.isFetching} onClick={() => { void listQ.refetch(); void metricsQ.refetch(); }}>Refresh</ErpButton>
          <ExportMenu exporting={exporting} disabled={!canExport} onExportExcel={() => void exportReconFormat('XLSX')} onExportCsv={() => void exportReconFormat('CSV')} onExportPdf={() => void exportPdf()} />
          <ErpButton size="sm" roleVariant="create" icon="create" disabled={!canCreate} onClick={() => { setPendingAttFiles([]); setEditRow({ invoiceDate: todayBusinessIso(), taxableValue: 0, cgst: 0, sgst: 0, igst: 0, otherAdjustment: 0, invoiceValue: 0 }); }}>
            New Purchase Recon
          </ErpButton>
        </div>
      </div>

      <KpiCardRow items={[
        { id: 't', label: 'Total', value: String(m?.total ?? 0), icon: 'purchase', tone: 'primary', pill: 'Total', pillTone: 'neutral', sublabel: 'Purchase Recon records' },
        { id: 'o', label: 'Open', value: String(m?.open ?? 0), icon: 'warning', tone: 'danger', pill: 'Open', pillTone: 'danger', sublabel: 'Not yet linked' },
        { id: 'p', label: 'Partial', value: String(m?.partial ?? 0), icon: 'clock', tone: 'orange', pill: 'Partial', pillTone: 'warning', sublabel: 'Partially reconciled' },
        { id: 'r', label: 'Reconciled', value: String(m?.reconciled ?? 0), icon: 'approve', tone: 'success', pill: 'Done', pillTone: 'success', sublabel: 'Fully linked' },
        { id: 'rv', label: 'Needs Review', value: String(m?.review ?? 0), icon: 'warning', tone: 'orange', pill: 'Review', pillTone: 'warning', sublabel: 'Tax difference review' },
        { id: 'ou', label: 'Outstanding', value: formatInr(m?.outstandingValue ?? 0), icon: 'amount', tone: 'purple', pill: 'Balance', pillTone: 'info', sublabel: 'Awaiting bank linkage' },
      ]} />

      <div className="flex flex-wrap items-center gap-2">
        <div className="erp-w-search-md">
          <ErpInput
            placeholder="Search PRC ref, supplier, GSTIN, invoice..."
            value={searchInput}
            onChange={(e) => { setSearchInput(e.target.value); setPage(1); }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') { setSearchInput(''); setPage(1); }
              if (e.key === 'Enter') { setPage(1); void listQ.refetch(); }
            }}
          />
        </div>
        <ErpSelect className="erp-w-filter-sm" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">All Status</option>
          {['OPEN', 'PARTIAL', 'RECONCILED', 'NEEDS REVIEW'].map((s) => <option key={s} value={s}>{s}</option>)}
        </ErpSelect>
        <ErpButton size="sm" roleVariant="secondary" icon="search" onClick={() => { setPage(1); void listQ.refetch(); }}>Search</ErpButton>
        <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => { setSearchInput(''); setStatus(''); setPage(1); }}>Reset</ErpButton>
      </div>

      <ErpDataTable
        data={rows.map((r, i) => ({ ...r, id: r.id ?? i }))}
        columns={cols}
        isLoading={listQ.isLoading || listQ.isFetching}
        onRowClick={(r) => setDetailRow(r)}
        page={page}
        pageSize={pageSize}
        pageSizeOptions={[25, 50, 100]}
        onPageSizeChange={(n) => { setPageSize(n); setPage(1); }}
        totalRows={listQ.data?.totalRows ?? rows.length}
        onPageChange={setPage}
        hideCsvButton
        onExportCsv={() => void exportReconFormat('CSV')}
      />

      {/* Detail View w/ Supplier GSTIN, Import Sheet/Row, Bank Links & Attachments */}
      <ModalFrame open={Boolean(detailRow)} size="lg" title="Purchase Recon Details" subtitle={detailRow ? [detailRow.reference, detailRow.financialYear].filter(Boolean).join(' • ') : undefined} icon="reconcile" onClose={() => { setDetailRow(null); setAttFile(null); }}>
        {detailRow ? (
          <div className="space-y-3 text-xs">
            {detailRow.taxReviewRequired ? (
              <div className="erp-card p-2.5 erp-tone-warning font-semibold">
                Tax review required • Difference {formatInr(detailRow.taxDifference ?? 0)}. Original Invoice Value is preserved.
              </div>
            ) : null}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <div className="erp-card p-2"><div className="erp-fg-neutral">System Ref</div><div className="erp-mono font-bold erp-fg-primary">{detailRow.reference || '—'}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Recon Supplier</div><div className="font-bold">{detailRow.supplierName || '—'}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Supplier GSTIN</div><div className="erp-mono">{detailRow.supplierGstin || '—'}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Supplier Invoice No.</div><div className="erp-mono font-bold">{detailRow.supplierInvoiceNo || '—'}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Invoice Date</div><div className="font-bold">{formatBusinessDate(detailRow.invoiceDate)}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Taxable Value</div><div className="erp-mono font-bold">{formatInr(detailRow.taxableValue ?? 0)}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">CGST</div><div className="erp-mono">{formatInr(detailRow.cgst ?? 0)}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">SGST / UTGST</div><div className="erp-mono">{formatInr(detailRow.sgst ?? 0)}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">IGST</div><div className="erp-mono">{formatInr(detailRow.igst ?? 0)}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Other / Rounding</div><div className="erp-mono">{formatInr(detailRow.otherAdjustment ?? 0)}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Invoice Value</div><div className="erp-mono font-bold">{formatInr(detailRow.invoiceValue ?? 0)}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Linked Amount</div><div className="erp-mono erp-fg-success font-bold">{formatInr(detailRow.linkedAmount ?? 0)}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Outstanding Balance</div><div className="erp-mono erp-fg-danger font-bold">{formatInr(detailRow.balance ?? 0)}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Status</div><div><StatusBadge status={detailRow.status ?? 'OPEN'} /></div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Source</div><div>{detailRow.source || '—'}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Import Sheet / Row</div><div className="erp-mono">{detailRow.sourceSheet ? `${detailRow.sourceSheet}${detailRow.sourceRow != null ? ` / Row ${detailRow.sourceRow}` : ''}` : '—'}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Tax Review</div><div>{detailRow.taxReviewRequired ? `Required (${formatInr(detailRow.taxDifference ?? 0)})` : 'OK'}</div></div>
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
                  {
                    id: 'act',
                    header: 'Open',
                    cell: ({ row }) => (
                      <div className="flex flex-wrap justify-center gap-1">
                        <ErpButton size="sm" roleVariant="secondary" icon="bank" onClick={() => { setDetailRow(null); openDeepLink({ moduleKey: 'BANK_STATEMENT', reference: row.original.bankReference ?? '', source: 'Purchase Recon' }); }}>
                          Open Bank Statement
                        </ErpButton>
                        <ErpButton size="sm" roleVariant="secondary" icon="link" disabled={!row.original.financeEntryId && !row.original.financeVoucherNo} onClick={() => { setDetailRow(null); openDeepLink({ moduleKey: 'BANK_ENTRY', reference: row.original.financeVoucherNo ?? '', source: 'Purchase Recon' }); }}>
                          Open Bank Entry
                        </ErpButton>
                      </div>
                    ),
                    meta: { align: 'center' },
                  },
                ]}
              />
            </div>

            <div className="erp-card p-3 space-y-2">
              <div className="font-bold erp-fg-teal">Attachments ({(attachmentsQ.data ?? []).length})</div>
              {canEdit ? (
                <div className="flex flex-wrap items-center gap-2">
                  <ErpInput type="file" onChange={(e) => setAttFile(e.target.files?.[0] ?? null)} />
                  <ErpButton size="sm" roleVariant="save" icon="attachment" disabled={!attFile || uploadAttMut.isPending || !detailRow.id} onClick={() => { if (detailRow.id) uploadAttMut.mutate(detailRow.id); }}>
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
                    <ErpButton size="sm" roleVariant="secondary" icon="view" onClick={() => { if (detailRow.id) void previewAttachment(detailRow.id, a); }}>
                      Preview Attachment
                    </ErpButton>
                    {canEdit ? (
                      <ErpButton size="sm" roleVariant="delete" icon="delete" onClick={() => { if (detailRow.id) setDeleteAttTarget({ reconId: detailRow.id, att: a }); }}>
                        Delete
                      </ErpButton>
                    ) : null}
                  </div>
                </div>
              ))}
              {(attachmentsQ.data ?? []).length === 0 ? <div className="erp-fg-neutral">No attachments uploaded.</div> : null}
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              <ErpButton size="sm" roleVariant="edit" icon="edit" disabled={!canEdit} onClick={() => { setPendingAttFiles([]); setEditRow(detailRow); setDetailRow(null); }}>
                Edit Purchase Recon
              </ErpButton>
              <ErpButton size="sm" roleVariant="delete" icon="delete" disabled={!canDelete || Number(detailRow.linkedAmount ?? 0) > 0.009} onClick={() => setDeleteTarget(detailRow)}>
                Delete
              </ErpButton>
              <ErpButton size="sm" roleVariant="ghost" onClick={() => { setDetailRow(null); setAttFile(null); }}>Close</ErpButton>
            </div>
          </div>
        ) : null}
      </ModalFrame>

      {/* Edit / Create Purchase Recon Modal w/ live Linked/Balance/Status strip, Attachments & Bank Links panels */}
      <ModalFrame open={Boolean(editRow)} size="xl" title={editRow?.id ? 'Edit Purchase Recon' : 'New Purchase Recon'} subtitle={editRow?.id ? [editRow.reference, editRow.financialYear].filter(Boolean).join(' • ') : (nextRefQ.data || undefined)} icon="reconcile" onClose={() => { setEditRow(null); setPendingAttFiles([]); }}>
        <form className="space-y-3 text-xs" onSubmit={(e: FormEvent) => { e.preventDefault(); if (editRow) saveMut.mutate(editRow); }}>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div className="erp-card p-2"><div className="erp-fg-neutral">Linked Amount</div><div className="erp-mono font-bold erp-fg-success">{formatInr(editRow?.linkedAmount ?? 0)}</div></div>
            <div className="erp-card p-2"><div className="erp-fg-neutral">Balance</div><div className="erp-mono font-bold erp-fg-danger">{formatInr(editRow?.id ? (editRow.balance ?? 0) : Math.max(0, Number(editRow?.invoiceValue ?? 0) - Number(editRow?.linkedAmount ?? 0)))}</div></div>
            <div className="erp-card p-2"><div className="erp-fg-neutral">Status</div><div><StatusBadge status={editRow?.status ?? 'OPEN'} /></div></div>
          </div>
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
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <FormField label="Search Recon Supplier (server returns top 100)" htmlFor="pr-sq">
              <div className="flex gap-2">
                <ErpInput id="pr-sq" disabled={bankLocked} placeholder="Filter suppliers by name/GSTIN..." value={supplierSearch} onChange={(e) => setSupplierSearch(e.target.value)} />
                <ErpButton size="sm" roleVariant="secondary" icon="supplier" disabled={!canAddSupplier || bankLocked} onClick={() => setQuickAddSupOpen(true)}>Add Recon Supplier</ErpButton>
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
            <FormField label="Supplier Invoice No." required htmlFor="pr-in">
              <ErpInput id="pr-in" disabled={bankLocked} placeholder="e.g. SUP/2026/0142" value={editRow?.supplierInvoiceNo ?? ''} onChange={(e) => setEditRow((p) => ({ ...p, supplierInvoiceNo: e.target.value }))} />
            </FormField>
            <FormField label="Invoice Date" required htmlFor="pr-dt">
              <ErpDatePicker disabled={bankLocked} value={editRow?.invoiceDate ?? ''} onChange={(v) => setEditRow((p) => ({ ...p, invoiceDate: v }))} />
            </FormField>
            <FormField label="Taxable Value" htmlFor="pr-tv"><ErpInput id="pr-tv" disabled={bankLocked} type="number" step="0.01" value={String(editRow?.taxableValue ?? 0)} onChange={(e) => setEditRow((p) => ({ ...p, taxableValue: Number(e.target.value) || 0 }))} /></FormField>
            <FormField label="Invoice Value" required htmlFor="pr-iv"><ErpInput id="pr-iv" disabled={bankLocked} type="number" step="0.01" min="0.01" value={String(editRow?.invoiceValue ?? 0)} onChange={(e) => setEditRow((p) => ({ ...p, invoiceValue: Number(e.target.value) || 0 }))} /></FormField>
            <FormField label="Other / Rounding" htmlFor="pr-oa"><ErpInput id="pr-oa" disabled={bankLocked} type="number" step="0.01" value={String(editRow?.otherAdjustment ?? 0)} onChange={(e) => setEditRow((p) => ({ ...p, otherAdjustment: Number(e.target.value) || 0 }))} /></FormField>
            <FormField label="CGST" htmlFor="pr-cg"><ErpInput id="pr-cg" disabled={bankLocked} type="number" step="0.01" value={String(editRow?.cgst ?? 0)} onChange={(e) => setEditRow((p) => ({ ...p, cgst: Number(e.target.value) || 0 }))} /></FormField>
            <FormField label="SGST / UTGST" htmlFor="pr-sg"><ErpInput id="pr-sg" disabled={bankLocked} type="number" step="0.01" value={String(editRow?.sgst ?? 0)} onChange={(e) => setEditRow((p) => ({ ...p, sgst: Number(e.target.value) || 0 }))} /></FormField>
            <FormField label="IGST" htmlFor="pr-ig"><ErpInput id="pr-ig" disabled={bankLocked} type="number" step="0.01" value={String(editRow?.igst ?? 0)} onChange={(e) => setEditRow((p) => ({ ...p, igst: Number(e.target.value) || 0 }))} /></FormField>
          </div>
          <FormField label="Notes" htmlFor="pr-nt">
            <ErpTextarea id="pr-nt" placeholder="Optional reconciliation remarks or supplier bill references..." value={editRow?.notes ?? ''} onChange={(e) => setEditRow((p) => ({ ...p, notes: e.target.value }))} />
          </FormField>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div className="erp-card p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold erp-fg-teal">Attachments</span>
                <span className="erp-fg-neutral">Stored on server</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <ErpInput
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx,.csv,.txt"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) setPendingAttFiles((prev) => [...prev, f]);
                    e.target.value = '';
                  }}
                />
              </div>
              {pendingAttFiles.map((f, idx) => (
                <div key={`${f.name}-${idx}`} className="erp-card p-1.5 flex items-center justify-between gap-2">
                  <span>{f.name} <em>(pending save)</em></span>
                  <ErpButton size="sm" roleVariant="delete" icon="delete" onClick={() => setPendingAttFiles((prev) => prev.filter((_, i) => i !== idx))}>Remove</ErpButton>
                </div>
              ))}
              {editRow?.id ? (attachmentsQ.data ?? []).map((a) => (
                <div key={a.id} className="erp-card p-1.5 flex items-center justify-between gap-2">
                  <span>{a.fileName || `Attachment #${a.id}`}</span>
                  <div className="flex gap-1">
                    <ErpButton size="sm" roleVariant="secondary" icon="view" onClick={() => { if (editRow.id) void previewAttachment(editRow.id, a); }}>Preview</ErpButton>
                    <ErpButton size="sm" roleVariant="delete" icon="delete" onClick={() => { if (editRow.id) setDeleteAttTarget({ reconId: editRow.id, att: a }); }}>Delete</ErpButton>
                  </div>
                </div>
              )) : null}
              {pendingAttFiles.length === 0 && (!editRow?.id || (attachmentsQ.data ?? []).length === 0) ? (
                <div className="erp-fg-neutral">No attachments queued or uploaded.</div>
              ) : null}
            </div>

            <div className="erp-card p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold erp-fg-indigo">Bank Statement Links</span>
                <span className="erp-fg-neutral">Linked entries</span>
              </div>
              {editRow?.id && (bankLinksQ.data ?? editRow.bankLinks ?? []).length > 0 ? (
                (bankLinksQ.data ?? editRow.bankLinks ?? []).map((lk, idx) => (
                  <div key={lk.allocationId ?? idx} className="erp-card p-1.5 flex flex-wrap items-center justify-between gap-2">
                    <span className="erp-mono">
                      {formatBusinessDate(lk.bankTransactionDate)} • {lk.bankReference || '—'} • {formatInr(lk.allocatedAmount ?? 0)}
                    </span>
                    <div className="flex gap-1">
                      <ErpButton size="sm" roleVariant="secondary" icon="bank" onClick={() => { setEditRow(null); openDeepLink({ moduleKey: 'BANK_STATEMENT', reference: lk.bankReference ?? '', source: 'Purchase Recon' }); }}>Open Bank Statement</ErpButton>
                      <ErpButton size="sm" roleVariant="secondary" icon="link" disabled={!lk.financeEntryId && !lk.financeVoucherNo} onClick={() => { setEditRow(null); openDeepLink({ moduleKey: 'BANK_ENTRY', reference: lk.financeVoucherNo ?? '', source: 'Purchase Recon' }); }}>Open Bank Entry</ErpButton>
                    </div>
                  </div>
                ))
              ) : (
                <div className="erp-fg-neutral">No linked bank statement entries.</div>
              )}
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => { setEditRow(null); setPendingAttFiles([]); }}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" disabled={saveMut.isPending || (editRow?.id ? !canEdit : !canCreate)}>
              {saveMut.isPending ? 'Saving...' : 'Save Purchase Recon'}
            </ErpButton>
          </div>
        </form>
      </ModalFrame>

      {/* Inline Quick Add Recon Supplier Modal (Email + PAN) */}
      <ModalFrame open={quickAddSupOpen} size="sm" title="New Recon Supplier" icon="supplier" onClose={() => setQuickAddSupOpen(false)}>
        <form className="space-y-3 text-xs" onSubmit={(e) => { e.preventDefault(); quickAddSupMut.mutate(); }}>
          <FormField label="Trade / Legal Name" required htmlFor="qrs-ln"><ErpInput id="qrs-ln" value={quickSup.legalName ?? ''} onChange={(e) => setQuickSup((p) => ({ ...p, legalName: e.target.value }))} /></FormField>
          <FormField label="GSTIN" htmlFor="qrs-gs"><ErpInput id="qrs-gs" placeholder="GSTIN (unique when present)" value={quickSup.gstin ?? ''} onChange={(e) => { const g = e.target.value.toUpperCase(); setQuickSup((p) => ({ ...p, gstin: g, ...(g.length >= 12 ? { pan: g.slice(2, 12) } : {}) })); }} /></FormField>
          <FormField label="PAN" htmlFor="qrs-pn"><ErpInput id="qrs-pn" value={quickSup.pan ?? ''} onChange={(e) => setQuickSup((p) => ({ ...p, pan: e.target.value.toUpperCase() }))} /></FormField>
          <FormField label="Phone" htmlFor="qrs-ph"><ErpInput id="qrs-ph" value={quickSup.phone ?? ''} onChange={(e) => setQuickSup((p) => ({ ...p, phone: e.target.value }))} /></FormField>
          <FormField label="Email" htmlFor="qrs-em"><ErpInput id="qrs-em" type="email" placeholder="accounts@supplier.com" value={quickSup.email ?? ''} onChange={(e) => setQuickSup((p) => ({ ...p, email: e.target.value }))} /></FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setQuickAddSupOpen(false)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" disabled={quickAddSupMut.isPending}>Create Supplier</ErpButton>
          </div>
        </form>
      </ModalFrame>

      {/* Confirm Attachment Delete Modal */}
      <ModalFrame open={Boolean(deleteAttTarget)} title="Delete Attachment" icon="warning" size="sm" onClose={() => setDeleteAttTarget(null)}>
        <div className="space-y-3 text-xs">
          <p className="m-0">Delete attachment <strong>{deleteAttTarget?.att.fileName || `#${deleteAttTarget?.att.id}`}</strong>? This cannot be undone.</p>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setDeleteAttTarget(null)}>Cancel</ErpButton>
            <ErpButton roleVariant="delete" disabled={delAttMut.isPending} onClick={() => { if (deleteAttTarget) delAttMut.mutate({ reconId: deleteAttTarget.reconId, attId: deleteAttTarget.att.id }); }}>
              {delAttMut.isPending ? 'Deleting...' : 'Confirm Delete'}
            </ErpButton>
          </div>
        </div>
      </ModalFrame>

      {/* Styled Delete Confirmation */}
      <ModalFrame open={Boolean(deleteTarget)} title="Delete Purchase Recon" icon="warning" size="sm" onClose={() => setDeleteTarget(null)}>
        <div className="space-y-3 text-xs">
          <p className="m-0 font-bold">Delete {deleteTarget?.reference || `#${deleteTarget?.id}`}?</p>
          <p className="m-0 erp-fg-neutral">Only unlinked records can be deleted. This action cannot be undone.</p>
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
  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebouncedValue(searchInput, 180);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [detailSup, setDetailSup] = useState<PurchaseReconSupplierDto | null>(null);
  const [editSup, setEditSup] = useState<Partial<PurchaseReconSupplierDto> | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PurchaseReconSupplierDto | null>(null);
  const [recordsSup, setRecordsSup] = useState<PurchaseReconSupplierDto | null>(null);
  const [gstinMsg, setGstinMsg] = useState<{ tone: 'success' | 'warning' | 'danger'; text: string } | null>(null);

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { hasPermission } = useAuth();
  const { pending, consumeForView } = useDeepLink();
  const { state: settings } = useSettings();

  useEffect(() => {
    const dl = consumeForView('recon-supplier');
    if (!dl?.reference) return;
    setSearchInput(dl.reference);
    setPage(1);
  }, [pending, consumeForView]);

  const canCreate = hasPermission('RECON_SUPPLIER.CREATE');
  const canEdit = hasPermission('RECON_SUPPLIER.EDIT');
  const canDelete = hasPermission('RECON_SUPPLIER.DELETE');

  const supQ = useQuery({
    queryKey: ['purchase-recon', 'suppliers', debouncedSearch],
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams({ limit: '100' });
      if (debouncedSearch.trim()) p.set('q', debouncedSearch.trim());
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
      if (!s.legalName?.trim()) throw new Error('Enter the Trade / Legal Name.');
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
      setDetailSup(null);
      void qc.invalidateQueries({ queryKey: ['purchase-recon', 'suppliers'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Delete Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const rows = useMemo(() => supQ.data ?? [], [supQ.data]);
  const totalRecs = rows.reduce((s, r) => s + Number(r.reconCount ?? 0), 0);
  const pagedRows = useMemo(() => rows.slice((page - 1) * pageSize, page * pageSize), [rows, page, pageSize]);

  const exportExcel = () => {
    triggerXlsxDownload(
      'Recon_Suppliers.xlsx',
      'Recon Suppliers',
      ['Reference', 'Legal Name', 'GSTIN', 'PAN', 'Contact Person', 'Phone', 'Email', 'Status', 'Source', 'Recon Records', 'Notes'],
      rows.map((r) => [r.reference ?? '', r.legalName, r.gstin ?? '', r.pan ?? '', r.contactPerson ?? '', r.phone ?? '', r.email ?? '', r.status ?? '', r.source ?? '', Number(r.reconCount ?? 0), r.notes ?? ''])
    );
  };

  const exportCsv = () => {
    triggerCsvDownload(
      'Recon_Suppliers.csv',
      ['Reference', 'Legal Name', 'GSTIN', 'PAN', 'Contact Person', 'Phone', 'Email', 'Status', 'Source', 'Recon Records', 'Notes'],
      rows.map((r) => [r.reference ?? '', r.legalName, r.gstin ?? '', r.pan ?? '', r.contactPerson ?? '', r.phone ?? '', r.email ?? '', r.status ?? '', r.source ?? '', Number(r.reconCount ?? 0), r.notes ?? ''])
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
        <h2 className="m-0 text-sm font-bold">Recon Supplier Register</h2>
        <div className="flex flex-wrap gap-2">
          <ErpButton size="sm" roleVariant="secondary" icon="refresh" disabled={supQ.isFetching} onClick={() => void supQ.refetch()}>Refresh</ErpButton>
          <ExportMenu onExportExcel={exportExcel} onExportCsv={exportCsv} onExportPdf={exportPdf} />
          <ErpButton size="sm" roleVariant="create" icon="create" disabled={!canCreate} onClick={() => { setGstinMsg(null); setEditSup({ legalName: '', status: 'ACTIVE' }); }}>
            New Recon Supplier
          </ErpButton>
        </div>
      </div>

      <KpiCardRow items={[
        { id: 'tot', label: 'Total Suppliers', value: String(rows.length), icon: 'supplier', tone: 'primary', pill: 'All', pillTone: 'neutral', sublabel: 'Recon supplier master' },
        { id: 'act', label: 'Active', value: String(rows.filter((r) => String(r.status ?? '').toUpperCase() === 'ACTIVE').length), icon: 'approve', tone: 'success', pill: 'Live', pillTone: 'success', sublabel: 'Available for reconciliation' },
        { id: 'imp', label: 'Imported', value: String(rows.filter((r) => String(r.source ?? '').toUpperCase() === 'IMPORT').length), icon: 'import', tone: 'purple', pill: 'Auto', pillTone: 'info', sublabel: 'Created by Purchase Recon import' },
        { id: 'rec', label: 'Recon Records', value: String(totalRecs), icon: 'reconcile', tone: 'orange', pill: 'Linked', pillTone: 'warning', sublabel: 'Linked Purchase Recon records' },
      ]} />

      <div className="flex flex-wrap items-center gap-2">
        <div className="erp-w-search-md">
          <ErpInput
            placeholder="Search reference, name, GSTIN, phone..."
            value={searchInput}
            onChange={(e) => { setSearchInput(e.target.value); setPage(1); }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') { setSearchInput(''); setPage(1); }
              if (e.key === 'Enter') { setPage(1); void supQ.refetch(); }
            }}
          />
        </div>
        <ErpButton size="sm" roleVariant="secondary" icon="search" onClick={() => { setPage(1); void supQ.refetch(); }}>Search</ErpButton>
        <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => { setSearchInput(''); setPage(1); }}>Reset</ErpButton>
        {rows.length >= 100 ? <StatusBadge status="Showing top 100 — refine search" tone="warning" /> : null}
      </div>

      <ErpDataTable
        data={pagedRows.map((r, i) => ({ ...r, id: r.id ?? i }))}
        isLoading={supQ.isLoading || supQ.isFetching}
        page={page}
        pageSize={pageSize}
        pageSizeOptions={[25, 50, 100, 200]}
        onPageSizeChange={(n) => { setPageSize(n); setPage(1); }}
        totalRows={rows.length}
        onPageChange={setPage}
        hideCsvButton
        onExportCsv={exportExcel}
        onRowClick={(r) => setDetailSup(r)}
        columns={[
          { accessorKey: 'reference', header: 'Reference', cell: ({ row }) => <span className="erp-mono erp-fg-indigo font-semibold">{row.original.reference || '—'}</span> },
          { accessorKey: 'legalName', header: 'Legal / Trade Name' },
          { accessorKey: 'gstin', header: 'GSTIN', cell: ({ row }) => <span className="erp-mono">{row.original.gstin || '—'}</span> },
          { accessorKey: 'phone', header: 'Phone' },
          {
            accessorKey: 'reconCount',
            header: 'Recon Records',
            cell: ({ row }) => (
              <ErpButton size="sm" roleVariant="ghost" icon={Number(row.original.reconCount ?? 0) > 0 ? 'reconcile' : undefined} title="View linked Purchase Recon records" onClick={() => setRecordsSup(row.original)}>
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
              const cnt = Number(r.reconCount ?? 0);
              const items: ActionMenuItem[] = [
                { id: 'view', label: 'View', icon: 'view', tone: 'info', onSelect: () => setDetailSup(r) },
                { id: 'rec', label: `View Recon Records (${cnt})`, icon: 'reconcile', tone: 'indigo', onSelect: () => setRecordsSup(r) },
                { id: 'ed', label: 'Edit', icon: 'edit', tone: 'primary', disabled: !canEdit, onSelect: () => { setGstinMsg(null); setEditSup(r); } },
                { id: 'del', label: 'Delete', icon: 'delete', tone: 'danger', disabled: !canDelete || cnt > 0, onSelect: () => setDeleteTarget(r) },
              ];
              return <ActionMenu items={items} />;
            },
            meta: { align: 'center' },
          },
        ]}
      />

      {/* 11-Field Recon Supplier Details Modal (Desktop RegisterDetailDrawer parity) */}
      <ModalFrame open={Boolean(detailSup)} size="lg" title="Recon Supplier Details" subtitle={detailSup?.legalName} icon="supplier" onClose={() => setDetailSup(null)}>
        {detailSup ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <div className="erp-card p-2"><div className="erp-fg-neutral">Reference</div><div className="erp-mono font-bold erp-fg-indigo">{detailSup.reference || '—'}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Trade / Legal Name</div><div className="font-bold">{detailSup.legalName || '—'}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Status</div><div><StatusBadge status={detailSup.status ?? 'ACTIVE'} /></div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">GSTIN</div><div className="erp-mono">{detailSup.gstin || '—'}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">PAN</div><div className="erp-mono">{detailSup.pan || '—'}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Contact Person</div><div>{detailSup.contactPerson || '—'}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Phone</div><div>{detailSup.phone || '—'}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Email</div><div>{detailSup.email || '—'}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Source</div><div>{detailSup.source || '—'}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Recon Records</div><div className="font-bold">{detailSup.reconCount ?? 0}</div></div>
            </div>
            <div className="erp-card p-2"><div className="erp-fg-neutral">Notes</div><div>{detailSup.notes || '—'}</div></div>
            <div className="flex flex-wrap justify-end gap-2">
              <ErpButton size="sm" roleVariant="secondary" icon="reconcile" onClick={() => { setRecordsSup(detailSup); setDetailSup(null); }}>
                View Recon Records ({detailSup.reconCount ?? 0})
              </ErpButton>
              <ErpButton size="sm" roleVariant="edit" icon="edit" disabled={!canEdit} onClick={() => { setGstinMsg(null); setEditSup(detailSup); setDetailSup(null); }}>
                Edit Recon Supplier
              </ErpButton>
              <ErpButton size="sm" roleVariant="ghost" onClick={() => setDetailSup(null)}>Close</ErpButton>
            </div>
          </div>
        ) : null}
      </ModalFrame>

      <ModalFrame open={Boolean(editSup)} size="lg" title={editSup?.id ? 'Edit Recon Supplier' : 'New Recon Supplier'} subtitle={editSup?.id ? (editSup.reference || undefined) : (nextRefQ.data || undefined)} icon="supplier" onClose={() => { setEditSup(null); setGstinMsg(null); }}>
        <form className="space-y-3 text-xs" onSubmit={(e: FormEvent) => { e.preventDefault(); if (editSup) saveMut.mutate(editSup); }}>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <FormField label="Trade / Legal Name" required htmlFor="rs-ln"><ErpInput id="rs-ln" value={editSup?.legalName ?? ''} onChange={(e) => setEditSup((p) => ({ ...p, legalName: e.target.value }))} /></FormField>
            </div>
            <FormField label="Status" htmlFor="rs-st">
              <ErpSelect id="rs-st" value={editSup?.status ?? 'ACTIVE'} onChange={(e) => setEditSup((p) => ({ ...p, status: e.target.value }))}>
                <option value="ACTIVE">ACTIVE</option>
                <option value="INACTIVE">INACTIVE</option>
              </ErpSelect>
            </FormField>
            <FormField label="Supplier Reference (Auto-Generated)" htmlFor="rs-ref">
              <ErpInput id="rs-ref" readOnly value={editSup?.id ? (editSup.reference ?? '') : (nextRefQ.data ?? 'Auto-generated')} />
            </FormField>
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
            <FormField label="PAN" htmlFor="rs-pn"><ErpInput id="rs-pn" placeholder="10-character PAN (optional)" value={editSup?.pan ?? ''} onChange={(e) => setEditSup((p) => ({ ...p, pan: e.target.value.toUpperCase() }))} /></FormField>
            {gstinMsg ? (
              <div className={`sm:col-span-3 erp-card p-2 ${gstinMsg.tone === 'success' ? 'erp-tone-success' : 'erp-tone-danger'}`}>
                {gstinMsg.text}
              </div>
            ) : null}
            <FormField label="Contact Person" htmlFor="rs-cp"><ErpInput id="rs-cp" placeholder="Primary accounts / dispatch contact" value={editSup?.contactPerson ?? ''} onChange={(e) => setEditSup((p) => ({ ...p, contactPerson: e.target.value }))} /></FormField>
            <FormField label="Phone" htmlFor="rs-ph"><ErpInput id="rs-ph" placeholder="Mobile or landline number" value={editSup?.phone ?? ''} onChange={(e) => setEditSup((p) => ({ ...p, phone: e.target.value }))} /></FormField>
            <FormField label="Email" htmlFor="rs-em"><ErpInput id="rs-em" type="email" placeholder="accounts@supplier.com" value={editSup?.email ?? ''} onChange={(e) => setEditSup((p) => ({ ...p, email: e.target.value }))} /></FormField>
          </div>
          <FormField label="Notes" htmlFor="rs-nt"><ErpTextarea id="rs-nt" placeholder="Payment terms, reconciliation remarks, or vendor notes..." value={editSup?.notes ?? ''} onChange={(e) => setEditSup((p) => ({ ...p, notes: e.target.value }))} /></FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setEditSup(null)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" disabled={saveMut.isPending || (editSup?.id ? !canEdit : !canCreate)}>
              {saveMut.isPending ? 'Saving...' : 'Save Recon Supplier'}
            </ErpButton>
          </div>
        </form>
      </ModalFrame>

      {/* Styled Delete Confirmation Modal */}
      <ModalFrame open={Boolean(deleteTarget)} title="Delete Recon Supplier" icon="warning" size="sm" onClose={() => setDeleteTarget(null)}>
        <div className="space-y-3 text-xs">
          <p className="m-0 font-bold">Delete {deleteTarget?.legalName}?</p>
          <p className="m-0 erp-fg-neutral">Only suppliers with no Purchase Recon records can be deleted.</p>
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
