import { useEffect, useMemo, useState, type FormEvent } from 'react';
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
import { useAuth } from '../../../core/auth/permissions';
import { useLookupValues } from '../../../core/lookups/useLookups';
import { useDeepLink } from '../../../core/navigation/deepLinkRouter';
import { useSettings } from '../../../core/settings/settingsStore';
import type {
  AllocationDetailDto,
  DesktopAgingReport,
  DesktopAgingRow,
  SettlementHistoryDto,
} from '../../../core/api/financeTypes';
import { formatBusinessDate, formatInr, todayBusinessIso } from '../../../core/clock/businessClock';
import { triggerCsvDownload, triggerXlsxDownload } from '../../../core/export/exportCsv';
import { openPrintableRegisterPdf } from '../../../core/export/exportRegister';

interface PartyOptionDto {
  id: number;
  name?: string;
  customerName?: string;
  supplierName?: string;
}

interface OpenBillDto {
  documentId: number;
  documentType?: string;
  invoiceNo?: string;
  invoiceDate?: string;
  dueDate?: string;
  totalAmount?: number;
  paidAmount?: number;
  pendingAmount?: number;
  paymentStatus?: string;
}

interface AdvanceBalanceDto {
  paymentId: number;
  paymentReference?: string;
  paymentDate?: string;
  paymentMode?: string;
  referenceNo?: string;
  settlementScope?: string;
  totalAmount?: number;
  unallocatedAmount?: number;
}

interface MasterLookupItem {
  lookupValue: string;
  description?: string;
  active?: boolean;
}

export function AgingAnalysisView() {
  const [reportType, setReportType] = useState<'DEBTOR' | 'CREDITOR'>('DEBTOR');
  const [asOfDate, setAsOfDate] = useState(() => todayBusinessIso());
  const [search, setSearch] = useState('');
  const [riskFilter, setRiskFilter] = useState('');
  const [detailParty, setDetailParty] = useState<DesktopAgingRow | null>(null);
  const { pushToast } = useToast();
  const { session, isAdmin, hasPermission } = useAuth();
  const { pending, consumeForView, openDeepLink } = useDeepLink();
  const { state: settings, isFlagEnabled } = useSettings();
  const collectionsEnabled = isFlagEnabled('module.collections.enabled', true);
  const canRemind = isAdmin || hasPermission('REMINDERS.CREATE');

  useEffect(() => {
    const dl = consumeForView('aging-analysis');
    if (!dl) return;
    const mod = (dl.moduleKey ?? '').toUpperCase();
    if (mod.includes('SUPP') || mod.includes('PURCH') || mod.includes('CREDIT')) {
      setReportType('CREDITOR');
    } else if (mod.includes('CUST') || mod.includes('SALE') || mod.includes('DEBT')) {
      setReportType('DEBTOR');
    }
    if (dl.reference) setSearch(dl.reference);
  }, [pending, consumeForView]);

  const agingQ = useQuery({
    queryKey: ['fin', 'aging', reportType, asOfDate],
    queryFn: async ({ signal }) =>
      (await apiRequest<DesktopAgingReport>(`/api/financial/aging?type=${reportType}&asOfDate=${encodeURIComponent(asOfDate)}`, { signal })).data,
  });

  const remindMut = useMutation({
    mutationFn: async (partyId: number) =>
      apiRequest(`/api/aging/remind/${partyId}?user=${encodeURIComponent(session?.username ?? 'system')}`, { method: 'POST' }),
    onSuccess: () => pushToast({ tone: 'info', title: 'Reminder Logged to Audit Trail', body: 'Use Email/WhatsApp or Reminder Center to transmit the party statement.' }),
    onError: (err) => pushToast({ tone: 'danger', title: 'Reminder Log Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (agingQ.data?.rows ?? []).filter((r) => {
      if (riskFilter && (r.riskLevel ?? '').toUpperCase() !== riskFilter) return false;
      if (!q) return true;
      return `${r.partyName} ${r.phone ?? ''} ${r.email ?? ''}`.toLowerCase().includes(q);
    });
  }, [agingQ.data, search, riskFilter]);

  const cols = useMemo<ColumnDef<DesktopAgingRow & { id: number }>[]>(() => {
    const base: ColumnDef<DesktopAgingRow & { id: number }>[] = [
      { accessorKey: 'partyName', header: 'Party / Account Name', cell: ({ row }) => <span className="font-bold">{row.original.partyName}</span> },
      { accessorKey: 'totalOutstanding', header: 'Total Balance (₹)', cell: ({ row }) => <span className="erp-mono font-bold erp-fg-primary">{formatInr(row.original.totalOutstanding ?? 0)}</span>, meta: { align: 'right' } },
      { accessorKey: 'bucket0To30', header: '0–30 Days (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-success">{formatInr(row.original.bucket0To30 ?? 0)}</span>, meta: { align: 'right' } },
      { accessorKey: 'bucket31To60', header: '31–60 Days (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-warning">{formatInr(row.original.bucket31To60 ?? 0)}</span>, meta: { align: 'right' } },
      { accessorKey: 'bucket61To90', header: '61–90 Days (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-orange">{formatInr(row.original.bucket61To90 ?? 0)}</span>, meta: { align: 'right' } },
      { accessorKey: 'bucket90Plus', header: '90+ Days (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-danger">{formatInr(row.original.bucket90Plus ?? 0)}</span>, meta: { align: 'right' } },
      { accessorKey: 'riskLevel', header: 'Risk Status', cell: ({ row }) => <StatusBadge status={row.original.riskLevel ?? 'NORMAL'} />, meta: { align: 'center' } },
    ];
    if (reportType === 'DEBTOR' && collectionsEnabled) {
      base.push({
        accessorKey: 'lastRemindedAt',
        header: 'Last Reminder',
        cell: ({ row }) => row.original.lastRemindedAt
          ? `${formatBusinessDate(row.original.lastRemindedAt)}${row.original.lastRemindedChannel ? ` (${row.original.lastRemindedChannel})` : ''}`
          : '—',
      });
    }
    base.push({
      id: 'actions',
      header: 'Actions',
      cell: ({ row }) => (
        <ActionMenu items={[
          { id: 'view', label: 'View Aging Details', icon: 'view', onSelect: () => setDetailParty(row.original) },
          {
            id: 'party',
            label: reportType === 'DEBTOR' ? 'Open Customer 360' : 'Open Supplier 360',
            icon: reportType === 'DEBTOR' ? 'customer' : 'supplier',
            onSelect: () => openDeepLink({
              moduleKey: reportType === 'DEBTOR' ? 'CUSTOMER' : 'SUPPLIER',
              reference: row.original.partyName,
              recordId: row.original.partyId,
              source: 'Aging Analysis',
            }),
          },
          { id: 'rem', label: reportType === 'DEBTOR' ? 'Log Payment Reminder' : 'Open Reminder Center', icon: 'email', disabled: reportType === 'DEBTOR' && !canRemind, dividerBefore: true, onSelect: () => {
            if (reportType === 'DEBTOR') remindMut.mutate(row.original.partyId);
            else openDeepLink({ moduleKey: 'REMINDER', reference: row.original.partyName, source: 'Aging Analysis' });
          } },
        ]} />
      ),
      meta: { align: 'center' },
    });
    return base;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reportType, collectionsEnabled, canRemind]);

  const exportAgingXlsx = () =>
    triggerXlsxDownload(`aging-${reportType.toLowerCase()}.xlsx`, `Aging ${reportType}`, ['Party', 'Total', '0-30', '31-60', '61-90', '90+', 'Risk'], rows.map((r) => [r.partyName, Number(r.totalOutstanding ?? 0), Number(r.bucket0To30 ?? 0), Number(r.bucket31To60 ?? 0), Number(r.bucket61To90 ?? 0), Number(r.bucket90Plus ?? 0), r.riskLevel]));
  const exportAgingCsv = () =>
    triggerCsvDownload(`aging-${reportType.toLowerCase()}.csv`, ['Party', 'Total', '0-30', '31-60', '61-90', '90+', 'Risk'], rows.map((r) => [r.partyName, Number(r.totalOutstanding ?? 0), Number(r.bucket0To30 ?? 0), Number(r.bucket31To60 ?? 0), Number(r.bucket61To90 ?? 0), Number(r.bucket90Plus ?? 0), r.riskLevel]));

  const exportPdf = () =>
    openPrintableRegisterPdf({
      title: `Aging Analysis — ${reportType === 'DEBTOR' ? 'Receivables (AR)' : 'Payables (AP)'}`,
      companyName: settings.companyName,
      subtitle: `As of ${formatBusinessDate(asOfDate)} • ${rows.length} parties`,
      headers: ['Party', 'Total', '0–30', '31–60', '61–90', '90+', 'Risk'],
      rows: rows.map((r) => [r.partyName, formatInr(r.totalOutstanding ?? 0), formatInr(r.bucket0To30 ?? 0), formatInr(r.bucket31To60 ?? 0), formatInr(r.bucket61To90 ?? 0), formatInr(r.bucket90Plus ?? 0), r.riskLevel ?? 'NORMAL']),
      moduleName: 'AGING_ANALYSIS',
    });

  const rep = agingQ.data;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2">
          <ErpButton size="sm" roleVariant={reportType === 'DEBTOR' ? 'primary' : 'ghost'} onClick={() => setReportType('DEBTOR')}>Receivables (AR)</ErpButton>
          <ErpButton size="sm" roleVariant={reportType === 'CREDITOR' ? 'primary' : 'ghost'} onClick={() => setReportType('CREDITOR')}>Payables (AP)</ErpButton>
        </div>
        <div className="flex flex-wrap gap-2">
          <ErpDatePicker value={asOfDate} onChange={setAsOfDate} />
          <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void agingQ.refetch()}>Recalculate</ErpButton>
          {reportType === 'DEBTOR' && collectionsEnabled ? (
            <ErpButton
              size="sm"
              roleVariant="comms"
              icon="email"
              disabled={!canRemind || remindMut.isPending || rows.filter((r) => (r.bucket31To60 ?? 0) + (r.bucket61To90 ?? 0) + (r.bucket90Plus ?? 0) > 0).length === 0}
              onClick={async () => {
                const overdue = rows.filter((r) => (r.bucket31To60 ?? 0) + (r.bucket61To90 ?? 0) + (r.bucket90Plus ?? 0) > 0);
                let ok = 0;
                for (const p of overdue) {
                  try {
                    await apiRequest(`/api/aging/remind/${p.partyId}?user=${encodeURIComponent(session?.username ?? 'system')}`, { method: 'POST' });
                    ok += 1;
                  } catch { /* continue remaining */ }
                }
                pushToast({ tone: 'info', title: `Logged ${ok}/${overdue.length} Overdue Reminders`, body: 'Recorded in Audit Trail — use Email/WhatsApp or Reminder Center to dispatch statements.' });
              }}
            >
              Log Overdue ({rows.filter((r) => (r.bucket31To60 ?? 0) + (r.bucket61To90 ?? 0) + (r.bucket90Plus ?? 0) > 0).length})
            </ErpButton>
          ) : null}
          <ExportMenu onExportExcel={exportAgingXlsx} onExportCsv={exportAgingCsv} onExportPdf={exportPdf} />
        </div>
      </div>

      <KpiCardRow items={[
        { id: 'tot', label: 'Total Outstanding', value: formatInr(rep?.grandTotal ?? 0), icon: 'wallet', tone: 'primary', sublabel: `${rep?.totalParties ?? 0} parties` },
        { id: 'b1', label: 'Current (0–30 Days)', value: formatInr(rep?.grandBucket0To30 ?? 0), icon: 'approve', tone: 'success' },
        { id: 'b2', label: 'Overdue (31–60 Days)', value: formatInr(rep?.grandBucket31To60 ?? 0), icon: 'clock', tone: 'orange' },
        { id: 'b3', label: 'Critical (>60 Days)', value: formatInr((rep?.grandBucket61To90 ?? 0) + (rep?.grandBucket90Plus ?? 0)), icon: 'warning', tone: 'danger' },
      ]} />

      <div className="flex flex-wrap gap-2">
        <div className="flex-1 min-w-56"><ErpInput placeholder="Search party name, phone, email..." value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        <ErpSelect value={riskFilter} onChange={(e) => setRiskFilter(e.target.value)}>
          <option value="">All Risk Levels</option>
          {['NORMAL', 'LOW', 'MODERATE', 'HIGH', 'CRITICAL'].map((k) => <option key={k} value={k}>{k}</option>)}
        </ErpSelect>
      </div>

      {agingQ.isError ? (
        <div className="erp-card p-3 erp-tone-danger text-xs flex items-center justify-between gap-2">
          <span>Failed to load aging report: {agingQ.error instanceof Error ? agingQ.error.message : 'Error'}</span>
          <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void agingQ.refetch()}>Retry</ErpButton>
        </div>
      ) : null}

      <ErpDataTable data={rows.map((r) => ({ ...r, id: r.partyId }))} columns={cols} isLoading={agingQ.isLoading} onRowClick={(r) => setDetailParty(r)} hideCsvButton onExportCsv={exportAgingCsv} />

      <ModalFrame open={Boolean(detailParty)} title={detailParty?.partyName ?? 'Aging Details'} icon="clock" size="md" onClose={() => setDetailParty(null)}>
        {detailParty ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <div className="erp-card p-2"><div className="erp-fg-neutral">Phone</div><div className="font-semibold">{detailParty.phone || '—'}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Email</div><div className="font-semibold break-all">{detailParty.email || '—'}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Unpaid Bills</div><div className="erp-mono font-bold">{detailParty.unpaidInvoiceCount ?? 0}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Total Outstanding</div><div className="erp-mono font-bold erp-fg-primary">{formatInr(detailParty.totalOutstanding ?? 0)}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">0–30 Days</div><div className="erp-mono erp-fg-success font-bold">{formatInr(detailParty.bucket0To30 ?? 0)}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">31–60 Days</div><div className="erp-mono erp-fg-warning font-bold">{formatInr(detailParty.bucket31To60 ?? 0)}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">61–90 Days</div><div className="erp-mono erp-fg-orange font-bold">{formatInr(detailParty.bucket61To90 ?? 0)}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">90+ Days</div><div className="erp-mono erp-fg-danger font-bold">{formatInr(detailParty.bucket90Plus ?? 0)}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Risk Level</div><div className="mt-1"><StatusBadge status={detailParty.riskLevel ?? 'NORMAL'} /></div></div>
            </div>
            <div className="erp-card p-2 flex items-center justify-between">
              <span className="erp-fg-neutral">Last Reminded</span>
              <span className="font-semibold">
                {detailParty.lastRemindedAt ? `${formatBusinessDate(detailParty.lastRemindedAt)}${detailParty.lastRemindedChannel ? ` via ${detailParty.lastRemindedChannel}` : ''}` : 'Never'}
              </span>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <ErpButton
                size="sm"
                roleVariant="secondary"
                icon={reportType === 'DEBTOR' ? 'customer' : 'supplier'}
                onClick={() => {
                  openDeepLink({ moduleKey: reportType === 'DEBTOR' ? 'CUSTOMER' : 'SUPPLIER', reference: detailParty.partyName, recordId: detailParty.partyId, source: 'Aging Details' });
                  setDetailParty(null);
                }}
              >
                Open Party 360
              </ErpButton>
              <ErpButton size="sm" roleVariant="primary" icon="email" onClick={() => { remindMut.mutate(detailParty.partyId); setDetailParty(null); }}>Log Payment Reminder</ErpButton>
              <ErpButton size="sm" roleVariant="ghost" onClick={() => setDetailParty(null)}>Close</ErpButton>
            </div>
          </div>
        ) : null}
      </ModalFrame>
    </div>
  );
}

export function SettlementsView() {
  const [subTab, setSubTab] = useState<'ALLOCATOR' | 'HISTORY'>('ALLOCATOR');
  const [settleType, setSettleType] = useState<'SALE' | 'PURCHASE'>('SALE');
  const [partyId, setPartyId] = useState('');
  const [paymentDate, setPaymentDate] = useState(() => todayBusinessIso());
  const [totalAmount, setTotalAmount] = useState('');
  const [paymentMode, setPaymentMode] = useState('NEFT');
  const [settlementScope, setSettlementScope] = useState<'MULTI_BILL' | 'ADVANCE' | 'ON_ACCOUNT'>('MULTI_BILL');
  const [bankAccount, setBankAccount] = useState('');
  const [referenceNo, setReferenceNo] = useState('');
  const [notes, setNotes] = useState('');
  const [allocMap, setAllocMap] = useState<Record<number, string>>({});
  const [selectedAdvId, setSelectedAdvId] = useState<number | null>(null);

  const [search, setSearch] = useState('');
  const [detailPayment, setDetailPayment] = useState<SettlementHistoryDto | null>(null);

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { state: settings } = useSettings();
  const { pending, consumeForView } = useDeepLink();

  useEffect(() => {
    const dl = consumeForView('settlements');
    if (!dl) return;
    setSubTab('HISTORY');
    const mod = (dl.moduleKey ?? '').toUpperCase();
    const refUp = (dl.reference ?? '').toUpperCase();
    if (mod.includes('PURCH') || refUp.startsWith('PPAY')) {
      setSettleType('PURCHASE');
    } else {
      setSettleType('SALE');
    }
    if (dl.reference) setSearch(dl.reference);
  }, [pending, consumeForView]);
  const modesQ = useLookupValues('PAYMENT_MODE');
  const bankLookupsQ = useQuery({
    queryKey: ['master', 'lookups', 'BANK_ACCOUNT'],
    enabled: subTab === 'ALLOCATOR',
    queryFn: async ({ signal }) =>
      (await apiRequest<MasterLookupItem[]>('/api/master/lookups/by-category-code?code=BANK_ACCOUNT', { signal })).data ?? [],
  });
  const bankOptions = useMemo(
    () => (bankLookupsQ.data ?? []).filter((b) => b.active !== false && b.lookupValue?.trim()).map((b) => (b.description?.trim() ? `${b.lookupValue.trim()} - ${b.description.trim()}` : b.lookupValue.trim())),
    [bankLookupsQ.data]
  );

  // Server exposes /api/master/parties?type=CUSTOMER|SUPPLIER
  const partiesQ = useQuery({
    queryKey: ['settlements', 'parties', settleType],
    enabled: subTab === 'ALLOCATOR',
    queryFn: async ({ signal }) => {
      const partyType = settleType === 'SALE' ? 'CUSTOMER' : 'SUPPLIER';
      const res = await apiRequest<PartyOptionDto[]>(`/api/master/parties?type=${partyType}`, { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const openBillsQ = useQuery({
    queryKey: ['settlements', 'open-bills', settleType, partyId],
    enabled: subTab === 'ALLOCATOR' && Number(partyId) > 0,
    queryFn: async ({ signal }) => {
      const res = await apiRequest<OpenBillDto[]>(`/api/settlements/open-bills?type=${settleType}&partyId=${partyId}`, { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const advancesQ = useQuery({
    queryKey: ['settlements', 'advances', settleType, partyId],
    enabled: subTab === 'ALLOCATOR' && Number(partyId) > 0,
    queryFn: async ({ signal }) => {
      const res = await apiRequest<AdvanceBalanceDto[]>(`/api/settlements/advances?type=${settleType}&partyId=${partyId}`, { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const histQ = useQuery({
    queryKey: ['settlements', 'history', settleType],
    queryFn: async ({ signal }) => {
      const res = await apiRequest<SettlementHistoryDto[]>(`/api/settlements/history?type=${settleType}`, { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const allocQ = useQuery({
    queryKey: ['settlements', 'alloc', detailPayment?.paymentId],
    enabled: Boolean(detailPayment),
    queryFn: async ({ signal }) => {
      const res = await apiRequest<AllocationDetailDto[]>(`/api/settlements/history/${detailPayment?.paymentId ?? 0}/allocations`, { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const multiAllocMut = useMutation({
    mutationFn: async () => {
      const lines = (openBillsQ.data ?? [])
        .map((b) => {
          const raw = Number(allocMap[b.documentId] || 0);
          const due = Number(b.pendingAmount ?? 0);
          const clamped = Math.max(0, Math.min(raw, due));
          return { documentId: b.documentId, allocatedAmount: clamped, refType: 'AGST_REF' };
        })
        .filter((l) => l.allocatedAmount > 0);
      if (selectedAdvId) {
        if (lines.length === 0) throw new Error('Enter at least one allocation amount.');
        return apiRequest('/api/settlements/adjust-advance', {
          method: 'POST',
          body: { advancePaymentId: selectedAdvId, documentType: settleType, allocations: lines },
        });
      }
      const pName = (partiesQ.data ?? []).find((p) => String(p.id) === partyId);
      const tot = Number(totalAmount || 0) || lines.reduce((s, l) => s + l.allocatedAmount, 0);
      if (tot <= 0) throw new Error('Enter a payment amount greater than zero.');
      return apiRequest('/api/settlements/multi-allocate', {
        method: 'POST',
        body: {
          documentType: settleType,
          partyId: Number(partyId),
          paymentDate,
          totalAmount: tot,
          paymentMode,
          bankAccount,
          referenceNo,
          receivedFrom: pName?.name ?? pName?.customerName ?? pName?.supplierName ?? '',
          settlementScope: settlementScope === 'ADVANCE' ? 'ADVANCE' : lines.length > 0 ? 'MULTI_BILL' : 'ON_ACCOUNT',
          notes,
          allocations: settlementScope === 'ADVANCE' ? [] : lines,
        },
      });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: selectedAdvId ? 'Advance Adjusted' : 'Multi-Bill Settlement Posted' });
      setAllocMap({});
      setTotalAmount('');
      setReferenceNo('');
      setNotes('');
      setSelectedAdvId(null);
      void qc.invalidateQueries({ queryKey: ['settlements'] });
      void qc.invalidateQueries({ queryKey: ['fin', 'aging'] });
      void qc.invalidateQueries({ queryKey: ['acc'] });
      void qc.invalidateQueries({ queryKey: ['gl'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Settlement Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (histQ.data ?? []).filter((r) => !q || `${r.paymentReference ?? ''} ${r.partyName ?? ''} ${r.referenceNo ?? ''}`.toLowerCase().includes(q));
  }, [histQ.data, search]);

  const openBillsTotal = (openBillsQ.data ?? []).reduce((s, b) => s + Number(b.pendingAmount ?? 0), 0);
  const availAdvanceTotal = (advancesQ.data ?? []).reduce((s, a) => s + Number(a.unallocatedAmount ?? 0), 0);
  const allocatedSum = (openBillsQ.data ?? []).reduce((s, b) => s + Math.max(0, Math.min(Number(allocMap[b.documentId] || 0), Number(b.pendingAmount ?? 0))), 0);
  const unallocatedSum = Math.max(0, Number(totalAmount || 0) - allocatedSum);

  const autoFifoFill = () => {
    let budget = Number(totalAmount || 0);
    if (selectedAdvId) {
      const adv = (advancesQ.data ?? []).find((a) => a.paymentId === selectedAdvId);
      budget = Number(adv?.unallocatedAmount ?? 0);
    }
    if (budget <= 0) {
      const allMap: Record<number, string> = {};
      (openBillsQ.data ?? []).forEach((b) => { allMap[b.documentId] = String(Number(b.pendingAmount ?? 0).toFixed(2)); });
      setAllocMap(allMap);
      return;
    }
    const next: Record<number, string> = {};
    for (const b of openBillsQ.data ?? []) {
      const due = Number(b.pendingAmount ?? 0);
      const take = Math.min(budget, due);
      if (take > 0) {
        next[b.documentId] = take.toFixed(2);
        budget -= take;
      }
    }
    setAllocMap(next);
  };

  const cols = useMemo<ColumnDef<SettlementHistoryDto & { id: number }>[]>(() => [
    { accessorKey: 'paymentReference', header: 'Payment Ref', cell: ({ row }) => <span className="erp-mono font-bold erp-fg-primary">{row.original.paymentReference || `#${row.original.paymentId}`}</span> },
    { accessorKey: 'paymentDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.paymentDate) },
    { accessorKey: 'partyName', header: 'Party', cell: ({ row }) => row.original.partyName || '—' },
    { accessorKey: 'settlementScope', header: 'Scope', cell: ({ row }) => <StatusBadge status={row.original.settlementScope ?? 'MULTI_BILL'} tone="indigo" />, meta: { align: 'center' } },
    { accessorKey: 'paymentMode', header: 'Mode' },
    { accessorKey: 'referenceNo', header: 'Ref / UTR', cell: ({ row }) => <span className="erp-mono">{row.original.referenceNo || '—'}</span> },
    { accessorKey: 'totalAmount', header: 'Total (₹)', cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(row.original.totalAmount ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'allocatedAmount', header: 'Allocated (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-success">{formatInr(row.original.allocatedAmount ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'unallocatedAmount', header: 'Advance Bal (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-warning">{formatInr(row.original.unallocatedAmount ?? 0)}</span>, meta: { align: 'right' } },
    { accessorKey: 'billCount', header: 'Bills Settled', meta: { align: 'center' } },
    {
      id: 'actions',
      header: 'Actions',
      cell: ({ row }) => <ErpButton size="sm" roleVariant="view" icon="view" onClick={() => setDetailPayment(row.original)}>Allocations</ErpButton>,
      meta: { align: 'center' },
    },
  ], []);

  const totalCollected = rows.reduce((s, r) => s + Number(r.totalAmount ?? 0), 0);
  const totalAlloc = rows.reduce((s, r) => s + Number(r.allocatedAmount ?? 0), 0);
  const totalAdv = rows.reduce((s, r) => s + Number(r.unallocatedAmount ?? 0), 0);

  const exportHistoryXlsx = () => triggerXlsxDownload(`settlements-${settleType.toLowerCase()}.xlsx`, 'Settlements', ['Ref', 'Date', 'Party', 'GSTIN', 'Scope', 'Mode', 'UTR', 'Total', 'Allocated', 'Advance'], rows.map((r) => [r.paymentReference, r.paymentDate, r.partyName, r.partyGstin, r.settlementScope, r.paymentMode, r.referenceNo, Number(r.totalAmount ?? 0), Number(r.allocatedAmount ?? 0), Number(r.unallocatedAmount ?? 0)]));
  const exportHistoryCsv = () => triggerCsvDownload(`settlements-${settleType.toLowerCase()}.csv`, ['Ref', 'Date', 'Party', 'GSTIN', 'Scope', 'Mode', 'UTR', 'Total', 'Allocated', 'Advance'], rows.map((r) => [r.paymentReference, r.paymentDate, r.partyName, r.partyGstin, r.settlementScope, r.paymentMode, r.referenceNo, Number(r.totalAmount ?? 0), Number(r.allocatedAmount ?? 0), Number(r.unallocatedAmount ?? 0)]));
  const exportHistoryPdf = () => openPrintableRegisterPdf({
    title: `Settlement History — ${settleType === 'SALE' ? 'Sales Receipts' : 'Purchase Payments'}`,
    companyName: settings.companyName,
    subtitle: `${rows.length} voucher(s)`,
    headers: ['Ref', 'Date', 'Party', 'Scope', 'Mode', 'Total', 'Allocated', 'Advance'],
    rows: rows.map((r) => [r.paymentReference ?? '', formatBusinessDate(r.paymentDate), r.partyName ?? '', r.settlementScope ?? '', r.paymentMode ?? '', formatInr(r.totalAmount ?? 0), formatInr(r.allocatedAmount ?? 0), formatInr(r.unallocatedAmount ?? 0)]),
    moduleName: 'GENERAL_LEDGER',
  });

  const modeOptions = useMemo(() => {
    const base = (modesQ.data ?? []).filter(Boolean);
    return base.length > 0 ? base : ['NEFT', 'RTGS', 'IMPS', 'UPI', 'CHQ', 'CASH', 'BANK_TRANSFER'];
  }, [modesQ.data]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <ErpButton size="sm" roleVariant={subTab === 'ALLOCATOR' ? 'primary' : 'ghost'} onClick={() => setSubTab('ALLOCATOR')}>Bill Allocator</ErpButton>
          <ErpButton size="sm" roleVariant={subTab === 'HISTORY' ? 'primary' : 'ghost'} onClick={() => setSubTab('HISTORY')}>Settlement History</ErpButton>
          <ErpButton size="sm" roleVariant={settleType === 'SALE' ? 'save' : 'ghost'} onClick={() => { setSettleType('SALE'); setPartyId(''); setAllocMap({}); setSelectedAdvId(null); }}>Sales Receipts</ErpButton>
          <ErpButton size="sm" roleVariant={settleType === 'PURCHASE' ? 'save' : 'ghost'} onClick={() => { setSettleType('PURCHASE'); setPartyId(''); setAllocMap({}); setSelectedAdvId(null); }}>Purchase Payments</ErpButton>
        </div>
        {subTab === 'HISTORY' ? (
          <div className="flex gap-2">
            <div className="w-56"><ErpInput placeholder="Search payment ref, party, UTR..." value={search} onChange={(e) => setSearch(e.target.value)} /></div>
            <ExportMenu onExportExcel={exportHistoryXlsx} onExportCsv={exportHistoryCsv} onExportPdf={exportHistoryPdf} />
          </div>
        ) : null}
      </div>

      {subTab === 'ALLOCATOR' ? (
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); multiAllocMut.mutate(); }}>
          <KpiCardRow items={[
            { id: 'op', label: 'Open Bills Total', value: formatInr(openBillsTotal), icon: 'sales', tone: 'primary', sublabel: `${(openBillsQ.data ?? []).length} open` },
            { id: 'al', label: 'Allocated', value: formatInr(allocatedSum), icon: 'approve', tone: 'success' },
            { id: 'un', label: 'Unallocated', value: formatInr(unallocatedSum), icon: 'warning', tone: 'orange' },
            { id: 'av', label: 'Available Advance', value: formatInr(availAdvanceTotal), icon: 'wallet', tone: 'purple' },
          ]} />

          <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-7 gap-2">
            <FormField label={settleType === 'SALE' ? 'Customer' : 'Supplier'} required htmlFor="st-party">
              <ErpSelect id="st-party" value={partyId} onChange={(e) => { setPartyId(e.target.value); setAllocMap({}); setSelectedAdvId(null); }}>
                <option value="">Select Party...</option>
                {(partiesQ.data ?? []).map((p) => (
                  <option key={p.id} value={String(p.id)}>{p.name || p.customerName || p.supplierName || `#${p.id}`}</option>
                ))}
              </ErpSelect>
            </FormField>
            <FormField label="Scope" htmlFor="st-scope">
              <ErpSelect id="st-scope" value={settlementScope} onChange={(e) => setSettlementScope(e.target.value as 'MULTI_BILL' | 'ADVANCE' | 'ON_ACCOUNT')} disabled={Boolean(selectedAdvId)}>
                <option value="MULTI_BILL">Multi-Bill</option>
                <option value="ADVANCE">Advance</option>
                <option value="ON_ACCOUNT">On Account</option>
              </ErpSelect>
            </FormField>
            <FormField label="Date" htmlFor="st-date"><ErpDatePicker id="st-date" value={paymentDate} onChange={setPaymentDate} /></FormField>
            <FormField label="Amount (₹)" htmlFor="st-amt"><ErpInput id="st-amt" type="number" step="0.01" value={totalAmount} onChange={(e) => setTotalAmount(e.target.value)} placeholder="Auto or lump sum" disabled={Boolean(selectedAdvId)} /></FormField>
            <FormField label="Mode" htmlFor="st-mode">
              <ErpSelect id="st-mode" value={paymentMode} onChange={(e) => setPaymentMode(e.target.value)}>
                {modeOptions.map((m) => <option key={m} value={m}>{m}</option>)}
              </ErpSelect>
            </FormField>
            <FormField label="Bank Account" htmlFor="st-bank">
              <ErpSelect id="st-bank" value={bankAccount} onChange={(e) => setBankAccount(e.target.value)} disabled={Boolean(selectedAdvId)}>
                <option value="">Select Bank...</option>
                {bankOptions.map((b) => <option key={b} value={b}>{b}</option>)}
              </ErpSelect>
            </FormField>
            <FormField label="Ref / UTR" htmlFor="st-ref"><ErpInput id="st-ref" value={referenceNo} onChange={(e) => setReferenceNo(e.target.value)} disabled={Boolean(selectedAdvId)} /></FormField>
          </div>

          {(advancesQ.data ?? []).length > 0 ? (
            <div className="erp-card p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <strong>Unallocated On-Account Advances ({advancesQ.data?.length})</strong>
                {selectedAdvId ? <ErpButton size="sm" roleVariant="ghost" onClick={() => setSelectedAdvId(null)}>Clear Advance Mode</ErpButton> : null}
              </div>
              <div className="flex flex-wrap gap-2">
                {(advancesQ.data ?? []).map((a) => (
                  <ErpButton
                    key={a.paymentId}
                    size="sm"
                    roleVariant={selectedAdvId === a.paymentId ? 'warning' : 'secondary'}
                    onClick={() => setSelectedAdvId(selectedAdvId === a.paymentId ? null : a.paymentId)}
                  >
                    {a.paymentReference || `#${a.paymentId}`} • Bal {formatInr(a.unallocatedAmount ?? 0)}
                  </ErpButton>
                ))}
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex gap-2 items-center">
              <StatusBadge status={`Open Bills: ${(openBillsQ.data ?? []).length}`} tone="primary" />
              <StatusBadge status={`Allocated: ${formatInr(allocatedSum)}`} tone="success" />
            </div>
            <div className="flex gap-2">
              <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={autoFifoFill} disabled={(openBillsQ.data ?? []).length === 0 || settlementScope === 'ADVANCE'}>Auto FIFO Fill</ErpButton>
              <ErpButton size="sm" roleVariant="ghost" onClick={() => setAllocMap({})}>Clear</ErpButton>
              <ErpButton type="submit" size="sm" roleVariant="save" icon="save" disabled={!partyId || multiAllocMut.isPending}>
                {selectedAdvId ? 'Adjust Advance' : settlementScope === 'ADVANCE' ? 'Post Advance' : 'Post Settlement'}
              </ErpButton>
            </div>
          </div>

          <ErpDataTable
            data={(openBillsQ.data ?? []).map((b) => ({ ...b, id: b.documentId }))}
            isLoading={openBillsQ.isLoading}
            emptyMessage={partyId ? 'No open pending bills for this party.' : 'Select a party to load open bills.'}
            columns={[
              { accessorKey: 'invoiceNo', header: 'Invoice No.', cell: ({ row }) => <span className="erp-mono font-bold erp-fg-primary">{row.original.invoiceNo}</span> },
              { accessorKey: 'invoiceDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.invoiceDate) },
              { accessorKey: 'dueDate', header: 'Due Date', cell: ({ row }) => formatBusinessDate(row.original.dueDate) },
              { accessorKey: 'totalAmount', header: 'Total (₹)', cell: ({ row }) => formatInr(row.original.totalAmount ?? 0), meta: { align: 'right' } },
              { accessorKey: 'pendingAmount', header: 'Pending (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-danger font-bold">{formatInr(row.original.pendingAmount ?? 0)}</span>, meta: { align: 'right' } },
              { accessorKey: 'paymentStatus', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.paymentStatus ?? 'PENDING'} />, meta: { align: 'center' } },
              {
                id: 'alloc',
                header: 'Allocate (₹)',
                cell: ({ row }) => (
                  <ErpInput
                    type="number"
                    step="0.01"
                    min="0"
                    max={String(row.original.pendingAmount ?? 0)}
                    disabled={settlementScope === 'ADVANCE'}
                    value={allocMap[row.original.documentId] ?? ''}
                    placeholder="0.00"
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '') { setAllocMap((prev) => ({ ...prev, [row.original.documentId]: '' })); return; }
                      const n = Number(val);
                      const max = Number(row.original.pendingAmount ?? 0);
                      const clamped = Number.isFinite(n) ? Math.max(0, Math.min(n, max)) : 0;
                      setAllocMap((prev) => ({ ...prev, [row.original.documentId]: String(clamped) }));
                    }}
                  />
                ),
              },
            ]}
          />
          <FormField label="Notes" htmlFor="st-notes"><ErpTextarea id="st-notes" value={notes} onChange={(e) => setNotes(e.target.value)} disabled={Boolean(selectedAdvId)} /></FormField>
        </form>
      ) : (
        <>
          <KpiCardRow items={[
            { id: 'cnt', label: 'Posted Vouchers', value: String(rows.length), icon: 'payment', tone: 'primary' },
            { id: 'tot', label: 'Total Collected / Paid', value: formatInr(totalCollected), icon: 'amount', tone: 'success' },
            { id: 'all', label: 'Allocated to Bills', value: formatInr(totalAlloc), icon: 'approve', tone: 'teal' },
            { id: 'adv', label: 'Remaining Advance', value: formatInr(totalAdv), icon: 'wallet', tone: 'orange' },
          ]} />
          <ErpDataTable data={rows.map((r) => ({ ...r, id: r.paymentId }))} columns={cols} isLoading={histQ.isLoading} onRowClick={(r) => setDetailPayment(r)} />
        </>
      )}

      <ModalFrame open={Boolean(detailPayment)} size="lg" title={`Bill Allocations — ${detailPayment?.paymentReference ?? ''}`} subtitle={`${detailPayment?.partyName ?? ''}${detailPayment?.partyGstin ? ` • GSTIN: ${detailPayment.partyGstin}` : ''}`} icon="payment" onClose={() => setDetailPayment(null)}>
        <div className="space-y-2 text-xs">
          {detailPayment ? (
            <div className="erp-card p-2 flex flex-wrap gap-4">
              <span>Created By: <strong>{detailPayment.createdBy || '—'}</strong></span>
              <span>Summary: <strong>{detailPayment.allocatedBillsSummary || '—'}</strong></span>
              <span>Notes: <strong>{detailPayment.notes || '—'}</strong></span>
            </div>
          ) : null}
          <ErpDataTable
            data={(allocQ.data ?? []).map((a, i) => ({ ...a, id: `${a.documentId}-${i}` }))}
            columns={[
              { accessorKey: 'invoiceNo', header: 'Invoice No.' },
              { accessorKey: 'invoiceDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.invoiceDate) },
              { accessorKey: 'refType', header: 'Ref Type' },
              { accessorKey: 'billTotal', header: 'Bill Total', cell: ({ row }) => formatInr(row.original.billTotal ?? 0), meta: { align: 'right' } },
              { accessorKey: 'allocatedAmount', header: 'Allocated', cell: ({ row }) => <span className="erp-mono erp-fg-success font-bold">{formatInr(row.original.allocatedAmount ?? 0)}</span>, meta: { align: 'right' } },
              { accessorKey: 'remainingBalance', header: 'Remaining', cell: ({ row }) => formatInr(row.original.remainingBalance ?? 0), meta: { align: 'right' } },
            ]}
          />
        </div>
      </ModalFrame>
    </div>
  );
}
