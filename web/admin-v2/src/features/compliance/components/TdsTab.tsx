import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ErpButton,
  ErpInput,
  ErpSelect,
  ErpToggleSwitch,
  FormField,
  StatusBadge,
} from '../../../components/erp/ErpControls';
import { ErpDataTable } from '../../../components/erp/ErpDataTable';
import { ExportMenu } from '../../../components/erp/ExportMenu';
import { KpiCardRow } from '../../../components/erp/KpiCardRow';
import { useToast } from '../../../components/erp/ToastProvider';
import { ModalFrame } from '../../../components/erp/dialogs/ErpModals';
import { useAuth } from '../../../core/auth/permissions';
import { apiRequest } from '../../../core/api/httpClient';
import { formatBusinessDate, formatInr, todayBusinessIso } from '../../../core/clock/businessClock';
import { triggerCsvDownload, triggerXlsxDownload } from '../../../core/export/exportCsv';
import { openPrintableRegisterPdf, recordDownloadTransfer } from '../../../core/export/exportRegister';

interface TdsSectionDto {
  sectionCode: string;
  description: string;
  defaultRate: number;
  noPanRate: number;
  singleThreshold: number;
  annualThreshold: number;
}

interface TdsThresholdEvalDto {
  panNumber: string;
  sectionCode: string;
  financialYear: string;
  priorCumulativeBase: number;
  proposedBase: number;
  newCumulativeBase: number;
  panAvailable: boolean;
  thresholdCrossed: boolean;
  recommendedRate: number;
  recommendedTax: number;
  reason: string;
}

interface TdsEntryDto {
  id: number;
  entryDate: string;
  quarter: string;
  financialYear: string;
  panNumber: string;
  partyId?: number | null;
  partyName: string;
  sectionCode: string;
  transactionType: string;
  documentRef: string;
  taxableBase: number;
  taxRate: number;
  taxDeducted: number;
  challanReference?: string | null;
  bsrCode?: string | null;
  challanSerialNo?: string | null;
  challanDepositDate?: string | null;
  deposited: boolean;
  journalEntryId?: number | null;
}

interface Form26qSummaryDto {
  financialYear: string;
  quarter: string;
  totalEntries: number;
  totalTaxableBase: number;
  totalTaxDeducted: number;
  totalDeposited: number;
  pendingDeposit: number;
  deducteeRows: TdsEntryDto[];
  fvuTsvContent: string;
}

function currentFy(): string {
  const iso = todayBusinessIso();
  const [yStr, mStr] = iso.split('-');
  const y = Number(yStr) || 2026;
  const m = Number(mStr) || 4;
  return m >= 4 ? `${y}-${String((y + 1) % 100).padStart(2, '0')}` : `${y - 1}-${String(y % 100).padStart(2, '0')}`;
}

export function TdsTab() {
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { isAdmin, hasPermission } = useAuth();
  const canEdit = isAdmin || hasPermission('GST_COMPLIANCE.RECONCILE') || hasPermission('GST_COMPLIANCE.POST_GL');
  const canExport = isAdmin || hasPermission('GST_COMPLIANCE.EXPORT');

  const [fy, setFy] = useState(currentFy);
  const [quarter, setQuarter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  const [createOpen, setCreateOpen] = useState(false);
  const [entryDate, setEntryDate] = useState(todayBusinessIso());
  const [panNumber, setPanNumber] = useState('');
  const [partyName, setPartyName] = useState('');
  const [sectionCode, setSectionCode] = useState('194C');
  const [txType, setTxType] = useState('PURCHASE');
  const [docRef, setDocRef] = useState('');
  const [taxableBase, setTaxableBase] = useState('');
  const [taxRate, setTaxRate] = useState('');
  const [postToGl, setPostToGl] = useState(true);
  const [evalResult, setEvalResult] = useState<TdsThresholdEvalDto | null>(null);

  const [challanOpen, setChallanOpen] = useState(false);
  const [bsrCode, setBsrCode] = useState('');
  const [challanSerial, setChallanSerial] = useState('');
  const [challanDate, setChallanDate] = useState(todayBusinessIso());
  const [bankAccount, setBankAccount] = useState('Bank Account');

  const sectionsQ = useQuery({
    queryKey: ['gst', 'tds', 'sections'],
    queryFn: async ({ signal }) => {
      const res = await apiRequest<TdsSectionDto[]>('/api/gst/tds/sections', { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const entriesQ = useQuery({
    queryKey: ['gst', 'tds', 'entries', fy, quarter, statusFilter],
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams();
      if (fy.trim()) params.set('financialYear', fy.trim());
      if (quarter !== 'ALL') params.set('quarter', quarter);
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      const res = await apiRequest<TdsEntryDto[]>(`/api/gst/tds/entries?${params.toString()}`, { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const form26qQ = useQuery({
    queryKey: ['gst', 'tds', 'form26q', fy, quarter],
    enabled: Boolean(fy.trim()),
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({ financialYear: fy.trim() });
      if (quarter !== 'ALL') params.set('quarter', quarter);
      return (await apiRequest<Form26qSummaryDto>(`/api/gst/tds/form26q?${params.toString()}`, { signal })).data;
    },
  });

  const summary = form26qQ.data;
  const entries = useMemo(() => entriesQ.data ?? [], [entriesQ.data]);

  const totals = useMemo(() => {
    const base = entries.reduce((s, e) => s + Number(e.taxableBase ?? 0), 0);
    const ded = entries.reduce((s, e) => s + Number(e.taxDeducted ?? 0), 0);
    const dep = entries.filter((e) => e.deposited).reduce((s, e) => s + Number(e.taxDeducted ?? 0), 0);
    return { base, ded, dep, pending: ded - dep };
  }, [entries]);

  const evalMut = useMutation({
    mutationFn: async () => {
      const baseNum = Number(taxableBase);
      if (!Number.isFinite(baseNum) || baseNum <= 0) throw new Error('Enter a valid positive taxable base amount.');
      const params = new URLSearchParams({
        sectionCode,
        financialYear: fy.trim(),
        baseAmount: String(baseNum),
      });
      if (panNumber.trim()) params.set('pan', panNumber.trim().toUpperCase());
      return (await apiRequest<TdsThresholdEvalDto>(`/api/gst/tds/evaluate-threshold?${params.toString()}`)).data;
    },
    onSuccess: (d) => {
      setEvalResult(d ?? null);
      if (d?.recommendedRate !== undefined) setTaxRate(String(d.recommendedRate));
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Threshold Check Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const createMut = useMutation({
    mutationFn: async () => {
      const baseNum = Number(taxableBase);
      const rateNum = Number(taxRate);
      if (!partyName.trim()) throw new Error('Party name is required.');
      if (!Number.isFinite(baseNum) || baseNum <= 0) throw new Error('Valid taxable base is required.');
      if (!Number.isFinite(rateNum) || rateNum <= 0) throw new Error('Valid TDS rate is required.');
      return apiRequest('/api/gst/tds/entries', {
        method: 'POST',
        body: {
          entryDate,
          panNumber: panNumber.trim().toUpperCase(),
          partyName: partyName.trim(),
          sectionCode,
          transactionType: txType,
          documentRef: docRef.trim(),
          taxableBase: baseNum,
          taxRate: rateNum,
          postToGl,
        },
      });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'TDS Entry Recorded' });
      setCreateOpen(false);
      void qc.invalidateQueries({ queryKey: ['gst', 'tds'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Create TDS Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const depositMut = useMutation({
    mutationFn: async () => {
      if (selectedIds.length === 0) throw new Error('Select at least one pending TDS entry.');
      return (await apiRequest<{ depositedCount: number; totalDepositedAmount: number; challanReference: string }>(
        '/api/gst/tds/challan/deposit',
        {
          method: 'POST',
          body: {
            entryIds: selectedIds,
            bsrCode: bsrCode.trim(),
            challanSerialNo: challanSerial.trim(),
            challanDepositDate: challanDate,
            bankAccount: bankAccount.trim(),
          },
        }
      )).data;
    },
    onSuccess: (d) => {
      pushToast({
        tone: 'success',
        title: 'ITNS 281 Challan Deposited',
        body: `${d?.depositedCount ?? 0} entries • ${formatInr(d?.totalDepositedAmount ?? 0)} • Ref: ${d?.challanReference ?? ''}`,
      });
      setChallanOpen(false);
      setSelectedIds([]);
      void qc.invalidateQueries({ queryKey: ['gst', 'tds'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Deposit Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const downloadFvu = () => {
    const content = summary?.fvuTsvContent ?? '';
    if (!content.trim()) {
      pushToast({ tone: 'warning', title: 'No Form 26Q Data', body: 'No rows available for selected FY/Quarter.' });
      return;
    }
    const blob = new Blob([content], { type: 'text/tab-separated-values;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `form26q-${fy}-${quarter}.tsv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-3">
      <KpiCardRow
        items={[
          { id: 'tds-base', label: 'Taxable Base', value: formatInr(summary?.totalTaxableBase ?? totals.base), icon: 'amount', tone: 'primary' },
          { id: 'tds-ded', label: 'TDS Deducted', value: formatInr(summary?.totalTaxDeducted ?? totals.ded), icon: 'tax', tone: 'purple' },
          { id: 'tds-dep', label: 'Deposited (ITNS 281)', value: formatInr(summary?.totalDeposited ?? totals.dep), icon: 'approve', tone: 'success' },
          { id: 'tds-pnd', label: 'Pending Deposit', value: formatInr(summary?.pendingDeposit ?? totals.pending), icon: 'clock', tone: 'danger' },
        ]}
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-28">
            <ErpInput aria-label="Financial Year" value={fy} placeholder="2026-27" onChange={(e) => setFy(e.target.value)} />
          </div>
          <div className="w-28">
            <ErpSelect aria-label="Quarter" value={quarter} onChange={(e) => setQuarter(e.target.value)}>
              <option value="ALL">All Quarters</option>
              <option value="Q1">Q1 (Apr-Jun)</option>
              <option value="Q2">Q2 (Jul-Sep)</option>
              <option value="Q3">Q3 (Oct-Dec)</option>
              <option value="Q4">Q4 (Jan-Mar)</option>
            </ErpSelect>
          </div>
          <div className="w-32">
            <ErpSelect aria-label="Deposit Status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="ALL">All Status</option>
              <option value="PENDING">Pending</option>
              <option value="DEPOSITED">Deposited</option>
            </ErpSelect>
          </div>
          <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void qc.invalidateQueries({ queryKey: ['gst', 'tds'] })}>
            Refresh
          </ErpButton>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canEdit ? (
            <ErpButton
              size="sm"
              roleVariant="primary"
              icon="create"
              onClick={() => {
                setEvalResult(null);
                setEntryDate(todayBusinessIso());
                setPanNumber('');
                setPartyName('');
                setDocRef('');
                setTaxableBase('');
                setTaxRate('');
                setCreateOpen(true);
              }}
            >
              Record TDS
            </ErpButton>
          ) : null}
          {canEdit && selectedIds.length > 0 ? (
            <ErpButton size="sm" roleVariant="save" icon="wallet" onClick={() => setChallanOpen(true)}>
              Deposit Challan ({selectedIds.length})
            </ErpButton>
          ) : null}
          {canExport ? (
            <ErpButton size="sm" roleVariant="export" icon="export" onClick={downloadFvu}>
              Form 26Q TSV
            </ErpButton>
          ) : null}
          {canExport ? (
            <ExportMenu
              onExportExcel={() => {
                const headers = ['Date', 'Quarter', 'Party', 'PAN', 'Section', 'Doc Ref', 'Base', 'Rate %', 'TDS', 'Deposited', 'Challan Ref'];
                const out = entries.map((e) => [e.entryDate, e.quarter, e.partyName, e.panNumber, e.sectionCode, e.documentRef, Number(e.taxableBase ?? 0), Number(e.taxRate ?? 0), Number(e.taxDeducted ?? 0), e.deposited ? 'YES' : 'NO', e.challanReference ?? '']);
                triggerXlsxDownload(`tds-register-${fy}-${quarter}.xlsx`, 'TDS Register', headers, out);
                recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'XLSX', moduleName: 'TDS', fileName: `tds-register-${fy}-${quarter}.xlsx`, status: 'COMPLETED' });
              }}
              onExportCsv={() => {
                const headers = ['Date', 'Quarter', 'Party', 'PAN', 'Section', 'Doc Ref', 'Base', 'Rate %', 'TDS', 'Deposited', 'Challan Ref'];
                const out = entries.map((e) => [e.entryDate, e.quarter, e.partyName, e.panNumber, e.sectionCode, e.documentRef, Number(e.taxableBase ?? 0), Number(e.taxRate ?? 0), Number(e.taxDeducted ?? 0), e.deposited ? 'YES' : 'NO', e.challanReference ?? '']);
                triggerCsvDownload(`tds-register-${fy}-${quarter}.csv`, headers, out);
                recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'CSV', moduleName: 'TDS', fileName: `tds-register-${fy}-${quarter}.csv`, status: 'COMPLETED' });
              }}
              onExportPdf={() => {
                const headers = ['Date', 'Quarter', 'Party', 'PAN', 'Section', 'Doc Ref', 'Base', 'Rate %', 'TDS', 'Deposited'];
                const out = entries.map((e) => [e.entryDate, e.quarter, e.partyName, e.panNumber, e.sectionCode, e.documentRef, Number(e.taxableBase ?? 0), Number(e.taxRate ?? 0), Number(e.taxDeducted ?? 0), e.deposited ? 'YES' : 'NO']);
                openPrintableRegisterPdf({ title: `TDS Register (${fy} ${quarter})`, subtitle: `${out.length} entry(s)`, headers, rows: out, moduleName: 'TDS' });
              }}
            />
          ) : null}
        </div>
      </div>

      <ErpDataTable
        data={entries}
        isLoading={entriesQ.isLoading}
        columns={[
          {
            id: 'pick',
            header: 'Select',
            meta: { align: 'center' },
            cell: ({ row }) =>
              row.original.deposited ? (
                <span className="erp-fg-neutral text-xs">—</span>
              ) : (
                <ErpButton
                  size="sm"
                  roleVariant={selectedIds.includes(row.original.id) ? 'primary' : 'ghost'}
                  icon={selectedIds.includes(row.original.id) ? 'approve' : 'create'}
                  onClick={() => toggleSelect(row.original.id)}
                >
                  {selectedIds.includes(row.original.id) ? 'Picked' : 'Pick'}
                </ErpButton>
              ),
          },
          { accessorKey: 'entryDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.entryDate) },
          { accessorKey: 'quarter', header: 'Qtr', meta: { align: 'center' } },
          { accessorKey: 'partyName', header: 'Deductee / Party' },
          { accessorKey: 'panNumber', header: 'PAN', cell: ({ row }) => <span className="erp-mono">{row.original.panNumber || 'NO PAN'}</span> },
          { accessorKey: 'sectionCode', header: 'Section', cell: ({ row }) => <StatusBadge status={row.original.sectionCode} tone="indigo" />, meta: { align: 'center' } },
          { accessorKey: 'documentRef', header: 'Doc Ref', cell: ({ row }) => <span className="erp-mono">{row.original.documentRef || '—'}</span> },
          { accessorKey: 'taxableBase', header: 'Taxable (₹)', meta: { align: 'right' }, cell: ({ row }) => formatInr(row.original.taxableBase ?? 0) },
          { accessorKey: 'taxRate', header: 'Rate %', meta: { align: 'right' }, cell: ({ row }) => `${row.original.taxRate}%` },
          { accessorKey: 'taxDeducted', header: 'TDS (₹)', meta: { align: 'right' }, cell: ({ row }) => <span className="erp-mono font-bold">{formatInr(row.original.taxDeducted ?? 0)}</span> },
          { accessorKey: 'challanReference', header: 'Challan Ref', cell: ({ row }) => <span className="erp-mono">{row.original.challanReference || '—'}</span> },
          { accessorKey: 'deposited', header: 'Status', meta: { align: 'center' }, cell: ({ row }) => <StatusBadge status={row.original.deposited ? 'DEPOSITED' : 'PENDING'} /> },
        ]}
        emptyMessage="No TDS entries recorded for this period."
      />

      <ModalFrame
        open={createOpen}
        title="Record TDS Deduction"
        subtitle="Evaluate section threshold and optionally post to General Ledger"
        icon="tax"
        size="md"
        onClose={() => setCreateOpen(false)}
        footer={
          <div className="flex flex-wrap justify-between gap-2 w-full">
            <ErpButton roleVariant="secondary" icon="reconcile" disabled={evalMut.isPending} onClick={() => evalMut.mutate()}>
              Evaluate Threshold
            </ErpButton>
            <div className="flex gap-2">
              <ErpButton roleVariant="secondary" onClick={() => setCreateOpen(false)}>Cancel</ErpButton>
              <ErpButton roleVariant="save" icon="save" disabled={createMut.isPending} onClick={() => createMut.mutate()}>
                Save TDS Entry
              </ErpButton>
            </div>
          </div>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <FormField label="Entry Date" icon="clock" htmlFor="tds-date">
            <ErpInput id="tds-date" type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} />
          </FormField>
          <FormField label="Section" icon="tax" htmlFor="tds-sec">
            <ErpSelect id="tds-sec" value={sectionCode} onChange={(e) => setSectionCode(e.target.value)}>
              {(sectionsQ.data ?? []).map((s) => (
                <option key={s.sectionCode} value={s.sectionCode}>
                  {s.sectionCode} — {s.description} ({s.defaultRate}%)
                </option>
              ))}
              {(sectionsQ.data ?? []).length === 0 ? <option value="194C">194C — Contractor</option> : null}
            </ErpSelect>
          </FormField>
          <FormField label="Deductee Party Name" icon="supplier" htmlFor="tds-party">
            <ErpInput id="tds-party" value={partyName} placeholder="Vendor / Party name" onChange={(e) => setPartyName(e.target.value)} />
          </FormField>
          <FormField label="PAN Number" icon="key" htmlFor="tds-pan">
            <ErpInput id="tds-pan" value={panNumber} placeholder="ABCDE1234F" onChange={(e) => setPanNumber(e.target.value.toUpperCase())} />
          </FormField>
          <FormField label="Transaction Type" icon="folder" htmlFor="tds-tx">
            <ErpSelect id="tds-tx" value={txType} onChange={(e) => setTxType(e.target.value)}>
              <option value="PURCHASE">Purchase</option>
              <option value="EXPENSE">Expense</option>
              <option value="PAYMENT">Payment</option>
            </ErpSelect>
          </FormField>
          <FormField label="Document Ref" icon="audit" htmlFor="tds-ref">
            <ErpInput id="tds-ref" value={docRef} placeholder="Bill / Invoice No." onChange={(e) => setDocRef(e.target.value)} />
          </FormField>
          <FormField label="Taxable Base (₹)" icon="amount" htmlFor="tds-base">
            <ErpInput id="tds-base" type="number" value={taxableBase} onChange={(e) => setTaxableBase(e.target.value)} />
          </FormField>
          <FormField label="TDS Rate (%)" icon="tax" htmlFor="tds-rate">
            <ErpInput id="tds-rate" type="number" value={taxRate} onChange={(e) => setTaxRate(e.target.value)} />
          </FormField>
          <div className="md:col-span-2">
            <ErpToggleSwitch checked={postToGl} onChange={setPostToGl} label="Post TDS Liability Journal Entry to General Ledger" tone="primary" />
          </div>
          {evalResult ? (
            <div className="md:col-span-2 erp-card p-3 text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-bold">Threshold Evaluation ({evalResult.sectionCode})</span>
                <StatusBadge status={evalResult.thresholdCrossed ? 'APPLICABLE' : 'BELOW LIMIT'} />
              </div>
              <div>{evalResult.reason}</div>
              <div className="erp-mono">
                Recommended Rate: {evalResult.recommendedRate}% • Recommended TDS: {formatInr(evalResult.recommendedTax)} • Cumulative FY Base: {formatInr(evalResult.newCumulativeBase)}
              </div>
            </div>
          ) : null}
        </div>
      </ModalFrame>

      <ModalFrame
        open={challanOpen}
        title="Deposit ITNS 281 Challan"
        subtitle={`${selectedIds.length} selected pending TDS entry(ies)`}
        icon="wallet"
        size="sm"
        onClose={() => setChallanOpen(false)}
        footer={
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="secondary" onClick={() => setChallanOpen(false)}>Cancel</ErpButton>
            <ErpButton roleVariant="save" icon="save" disabled={!bsrCode.trim() || !challanSerial.trim() || depositMut.isPending} onClick={() => depositMut.mutate()}>
              Record Challan Deposit
            </ErpButton>
          </div>
        }
      >
        <div className="space-y-3">
          <FormField label="BSR Code (7 digits)" icon="bank" htmlFor="ch-bsr">
            <ErpInput id="ch-bsr" value={bsrCode} placeholder="0001234" onChange={(e) => setBsrCode(e.target.value)} />
          </FormField>
          <FormField label="Challan Serial No." icon="audit" htmlFor="ch-ser">
            <ErpInput id="ch-ser" value={challanSerial} placeholder="12345" onChange={(e) => setChallanSerial(e.target.value)} />
          </FormField>
          <FormField label="Deposit Date" icon="clock" htmlFor="ch-dt">
            <ErpInput id="ch-dt" type="date" value={challanDate} onChange={(e) => setChallanDate(e.target.value)} />
          </FormField>
          <FormField label="Bank Account" icon="bank" htmlFor="ch-bank">
            <ErpInput id="ch-bank" value={bankAccount} onChange={(e) => setBankAccount(e.target.value)} />
          </FormField>
        </div>
      </ModalFrame>
    </div>
  );
}
