import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import {
  ErpButton,
  ErpDatePicker,
  ErpInput,
  ErpSelect,
  FormField,
  StatusBadge,
} from '../../../components/erp/ErpControls';
import { ErpDataTable } from '../../../components/erp/ErpDataTable';
import { KpiCardRow } from '../../../components/erp/KpiCardRow';
import { ModalFrame } from '../../../components/erp/dialogs/ErpModals';
import { useToast } from '../../../components/erp/ToastProvider';
import { apiRequest, downloadAuthenticatedFile } from '../../../core/api/httpClient';
import type { BankContinuityCheckResult, BankImportResultDto } from '../../../core/api/bankingTypes';
import { useAuth } from '../../../core/auth/permissions';
import { formatBusinessDate, formatInr } from '../../../core/clock/businessClock';
import {
  detectBestSheetAndHeader,
  extractSheetData,
  parseImportNumber,
  readImportWorkbook,
  toIsoDate,
  validateImportFile,
  type ParsedSheetData,
  type ParsedWorkbook,
} from '../../inventory/import/importFileParser';
import { fetchBankAccountOptions } from '../../inventory/import/importExecutor';

interface WizardPreviewRow {
  id: number;
  rowNo: number;
  transactionDate: string;
  valueDate: string;
  description: string;
  reference: string;
  debit: number;
  credit: number;
  balance: number;
  status: 'VALID' | 'ERROR';
  issue: string;
}

type ColMapKey = 'date' | 'valueDate' | 'description' | 'reference' | 'debit' | 'credit' | 'amount' | 'direction' | 'balance';

const EXPECTED_FIELDS = [
  'transaction_date',
  'value_date',
  'description',
  'reference',
  'debit',
  'credit',
  'amount',
  'direction',
  'balance',
] as const;

function guessColumn(headers: readonly string[], patterns: readonly string[]): string {
  for (const p of patterns) {
    const exact = headers.find((h) => h.toLowerCase().trim() === p);
    if (exact) return exact;
  }
  for (const p of patterns) {
    const partial = headers.find((h) => h.toLowerCase().includes(p));
    if (partial) return partial;
  }
  return '';
}

function autoMapHeaders(headers: readonly string[]): Record<ColMapKey, string> {
  return {
    date: guessColumn(headers, ['transaction_date', 'txn date', 'tran date', 'tx date', 'posting date', 'date']),
    valueDate: guessColumn(headers, ['value_date', 'value date', 'val date']),
    description: guessColumn(headers, ['description', 'narration', 'particulars', 'remarks', 'details']),
    reference: guessColumn(headers, ['reference', 'ref no', 'chq', 'cheque', 'utr', 'instrument']),
    debit: guessColumn(headers, ['debit', 'withdrawal', 'dr amount', 'dr']),
    credit: guessColumn(headers, ['credit', 'deposit', 'cr amount', 'cr']),
    amount: guessColumn(headers, ['amount', 'txn amount']),
    direction: guessColumn(headers, ['direction', 'dr/cr', 'cr/dr', 'type']),
    balance: guessColumn(headers, ['balance', 'closing balance', 'running balance']),
  };
}

function csvCell(v: string | number): string {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function BankImportWizardModal({
  open,
  onClose,
  onImported,
}: {
  open: boolean;
  onClose: () => void;
  onImported: (batchId?: number) => void;
}) {
  const { pushToast } = useToast();
  const { session } = useAuth();
  const actor = session?.username ?? 'Admin';

  const [bankAccountKey, setBankAccountKey] = useState('');
  const [bankName, setBankName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountHolder, setAccountHolder] = useState('');
  const [openingBalance, setOpeningBalance] = useState('0');
  const [closingBalance, setClosingBalance] = useState('0');
  const [statementFrom, setStatementFrom] = useState('');
  const [statementTo, setStatementTo] = useState('');

  const [workbook, setWorkbook] = useState<ParsedWorkbook | null>(null);
  const [sheetData, setSheetData] = useState<ParsedSheetData | null>(null);
  const [colMap, setColMap] = useState<Record<ColMapKey, string>>({
    date: '', valueDate: '', description: '', reference: '', debit: '', credit: '', amount: '', direction: '', balance: '',
  });
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'VALID' | 'ERROR'>('ALL');
  const [showMapper, setShowMapper] = useState(false);
  const [continuity, setContinuity] = useState<BankContinuityCheckResult | null>(null);
  const [importResult, setImportResult] = useState<BankImportResultDto | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  const accountsQ = useQuery({
    queryKey: ['bank', 'master-accounts'],
    enabled: open,
    queryFn: () => fetchBankAccountOptions(),
  });

  useEffect(() => {
    if (!open) return;
    const opts = accountsQ.data ?? [];
    if (!bankAccountKey && opts.length > 0 && opts[0]) {
      setBankAccountKey(opts[0].accountNumber);
      setBankName(opts[0].bankName);
      setAccountNumber(opts[0].accountNumber);
    }
  }, [open, accountsQ.data, bankAccountKey]);

  const handleFilePick = async (file?: File | null) => {
    setFileError(null);
    setImportResult(null);
    setContinuity(null);
    if (!file) return;
    const err = validateImportFile(file);
    if (err) {
      setFileError(err);
      setWorkbook(null);
      setSheetData(null);
      return;
    }
    try {
      const parsed = await readImportWorkbook(file);
      const best = detectBestSheetAndHeader(parsed.workbook, parsed.sheetNames, EXPECTED_FIELDS);
      const data = extractSheetData(parsed.workbook, best.sheetName, best.headerRowIndex);
      setWorkbook(parsed);
      setSheetData(data);
      setColMap(autoMapHeaders(data.headers));
      setShowMapper(best.matches < 3);
      pushToast({ tone: 'info', title: 'File Parsed', body: `${parsed.fileName} • ${data.rows.length} row(s) detected` });
    } catch (ex) {
      setFileError(ex instanceof Error ? ex.message : 'Unable to parse spreadsheet.');
    }
  };

  const previewRows = useMemo<WizardPreviewRow[]>(() => {
    if (!sheetData) return [];
    return sheetData.rows.map((r, idx) => {
      const rawDate = colMap.date ? (r[colMap.date] ?? '') : '';
      const isoDate = toIsoDate(rawDate) ?? '';
      const rawValDate = colMap.valueDate ? (r[colMap.valueDate] ?? '') : '';
      const valDate = toIsoDate(rawValDate) ?? isoDate;
      const desc = (colMap.description ? (r[colMap.description] ?? '') : '').trim();
      const ref = (colMap.reference ? (r[colMap.reference] ?? '') : '').trim();
      const bal = colMap.balance ? (parseImportNumber(r[colMap.balance] ?? '') ?? 0) : 0;

      let debit = colMap.debit ? Math.abs(parseImportNumber(r[colMap.debit] ?? '') ?? 0) : 0;
      let credit = colMap.credit ? Math.abs(parseImportNumber(r[colMap.credit] ?? '') ?? 0) : 0;

      if (debit === 0 && credit === 0 && colMap.amount) {
        const amt = parseImportNumber(r[colMap.amount] ?? '') ?? 0;
        const dir = (colMap.direction ? (r[colMap.direction] ?? '') : '').toUpperCase();
        if (dir.includes('CR') || dir.includes('DEP') || dir === 'IN' || (dir === '' && amt > 0)) {
          credit = Math.abs(amt);
        } else {
          debit = Math.abs(amt);
        }
      }

      const issues: string[] = [];
      if (!isoDate) issues.push('Missing/invalid Date');
      if (!desc) issues.push('Missing Description');
      if (debit <= 0 && credit <= 0) issues.push('Zero Debit & Credit');

      return {
        id: idx + 1,
        rowNo: sheetData.headerRowIndex + idx + 2,
        transactionDate: isoDate,
        valueDate: valDate,
        description: desc,
        reference: ref,
        debit,
        credit,
        balance: bal,
        status: issues.length === 0 ? 'VALID' : 'ERROR',
        issue: issues.join('; '),
      };
    });
  }, [sheetData, colMap]);

  const validRows = useMemo(() => previewRows.filter((r) => r.status === 'VALID'), [previewRows]);
  const errorRows = useMemo(() => previewRows.filter((r) => r.status === 'ERROR'), [previewRows]);

  useEffect(() => {
    if (validRows.length === 0) return;
    const dates = validRows.map((r) => r.transactionDate).filter(Boolean).sort();
    if (!statementFrom && dates[0]) setStatementFrom(dates[0]);
    if (!statementTo && dates[dates.length - 1]) setStatementTo(dates[dates.length - 1] ?? '');
    if (closingBalance === '0' && validRows[validRows.length - 1]?.balance) {
      setClosingBalance(String(validRows[validRows.length - 1]?.balance ?? 0));
    }
  }, [validRows, statementFrom, statementTo, closingBalance]);

  const filteredPreview = useMemo(() => {
    if (statusFilter === 'ALL') return previewRows;
    return previewRows.filter((r) => r.status === statusFilter);
  }, [previewRows, statusFilter]);

  const continuityMut = useMutation({
    mutationFn: async () =>
      (await apiRequest<BankContinuityCheckResult>('/api/bank-statements/imports/continuity-check', {
        method: 'POST',
        body: {
          bankAccount: accountNumber.trim(),
          statementFrom,
          statementTo,
          openingBalance: Number(openingBalance) || 0,
          closingBalance: Number(closingBalance) || 0,
        },
      })).data ?? null,
    onSuccess: (res) => {
      setContinuity(res);
      pushToast({
        tone: res?.balanceMismatch || res?.overlapDetected ? 'warning' : 'success',
        title: 'Continuity Check Complete',
        body: res?.warnings?.join(' • ') || (res?.hasPriorBatch ? 'Statement continues cleanly from prior batch.' : 'First statement batch for this account.'),
      });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Continuity Check Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const importMut = useMutation({
    mutationFn: async (dryRun: boolean) => {
      if (!workbook) throw new Error('Select a bank statement file first.');
      if (!bankName.trim() || !accountNumber.trim()) throw new Error('Bank Name and Account Number are required.');
      if (validRows.length === 0) throw new Error('No valid transaction rows to import. Adjust column mapping.');

      const csvLines = [
        'Date,Value Date,Description,Reference,Debit,Credit,Balance',
        ...validRows.map((r) => [r.transactionDate, r.valueDate, r.description, r.reference, r.debit, r.credit, r.balance].map(csvCell).join(',')),
      ];

      return (await apiRequest<BankImportResultDto>('/api/bank-statements/imports', {
        method: 'POST',
        body: {
          bankName: bankName.trim(),
          bankAccount: accountNumber.trim(),
          accountHolder: accountHolder.trim(),
          statementFrom,
          statementTo,
          currency: 'INR',
          openingBalance: Number(openingBalance) || 0,
          closingBalance: Number(closingBalance) || 0,
          sourceFingerprint: workbook.sha256,
          sourceFileName: workbook.fileName,
          sourceCsv: csvLines.join('\n'),
          importedBy: actor,
          dryRun,
          rows: validRows.map((r) => ({
            sourceRowNumber: r.rowNo,
            transactionTimestamp: `${r.transactionDate}T00:00:00`,
            transactionDate: r.transactionDate,
            valueDate: r.valueDate || r.transactionDate,
            description: r.description,
            reference: r.reference,
            debit: r.debit,
            credit: r.credit,
            balance: r.balance,
            transactionFingerprint: `${r.transactionDate}|${r.debit}|${r.credit}|${r.reference.trim().toUpperCase()}|${r.description.trim().toUpperCase().slice(0, 80)}`,
          })),
        },
      })).data ?? null;
    },
    onSuccess: (res, dryRun) => {
      setImportResult(res);
      if (dryRun) {
        pushToast({
          tone: 'info',
          title: 'Dry-Run Complete',
          body: `${res?.importedRows ?? 0} new row(s), ${res?.duplicateRows ?? 0} duplicate(s)${res?.alreadyImported ? ' • File already imported' : ''}`,
        });
      } else {
        pushToast({
          tone: res?.alreadyImported ? 'warning' : 'success',
          title: res?.alreadyImported ? 'Statement Already Imported' : 'Bank Statement Imported',
          body: `${res?.importedRows ?? 0} imported • ${res?.duplicateRows ?? 0} duplicate(s) skipped`,
        });
        onImported(res?.batch?.id);
      }
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Import Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const downloadTemplate = async () => {
    try {
      await downloadAuthenticatedFile(
        '/api/master/import/template?module=bank_statement&format=xlsx',
        'bank_statement_template.xlsx'
      );
    } catch {
      const sample = 'Date,Value Date,Description,Reference,Debit,Credit,Balance\n2026-12-01,2026-12-01,NEFT RECEIVED DEMO,UTR123456,0,25000,125000\n';
      const blob = new Blob([sample], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'bank_statement_template.csv';
      a.click();
      URL.revokeObjectURL(a.href);
    }
  };

  const cols = useMemo<ColumnDef<WizardPreviewRow>[]>(() => [
    { accessorKey: 'rowNo', header: 'Row', cell: ({ row }) => <span className="erp-mono">#{row.original.rowNo}</span> },
    { accessorKey: 'transactionDate', header: 'Date', cell: ({ row }) => (row.original.transactionDate ? formatBusinessDate(row.original.transactionDate) : '—') },
    { accessorKey: 'reference', header: 'Ref / Chq', cell: ({ row }) => <span className="erp-mono">{row.original.reference || '—'}</span> },
    { accessorKey: 'description', header: 'Description / Narration' },
    { accessorKey: 'debit', header: 'Debit', cell: ({ row }) => <span className="erp-mono erp-fg-danger">{row.original.debit > 0 ? formatInr(row.original.debit) : '—'}</span>, meta: { align: 'right' } },
    { accessorKey: 'credit', header: 'Credit', cell: ({ row }) => <span className="erp-mono erp-fg-success">{row.original.credit > 0 ? formatInr(row.original.credit) : '—'}</span>, meta: { align: 'right' } },
    { accessorKey: 'balance', header: 'Balance', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.balance)}</span>, meta: { align: 'right' } },
    { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status} tone={row.original.status === 'VALID' ? 'success' : 'danger'} />, meta: { align: 'center' } },
    { accessorKey: 'issue', header: 'Validation Details', cell: ({ row }) => <span className="text-xs erp-fg-danger">{row.original.issue || 'OK'}</span> },
  ], []);

  const headers = sheetData?.headers ?? [];

  return (
    <ModalFrame
      open={open}
      size="xl"
      title="Data Shipping Wizard — Bank Statement Import"
      subtitle="Upload .xlsx, .xls, or .csv bank statements with column mapping, continuity check, dry-run & server commit"
      icon="import"
      onClose={onClose}
    >
      <div className="space-y-3 text-xs">
        {/* Step 1: Account & File */}
        <div className="erp-card p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="text-xs erp-fg-indigo">1. Bank Account &amp; Statement File</strong>
            <ErpButton size="sm" roleVariant="secondary" icon="export" onClick={() => void downloadTemplate()}>
              Download Template
            </ErpButton>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            <FormField label="Master Bank Account" htmlFor="biw-ma">
              <ErpSelect
                id="biw-ma"
                value={bankAccountKey}
                onChange={(e) => {
                  const v = e.target.value;
                  setBankAccountKey(v);
                  const found = (accountsQ.data ?? []).find((a) => a.accountNumber === v);
                  if (found) {
                    setBankName(found.bankName);
                    setAccountNumber(found.accountNumber);
                  }
                }}
              >
                <option value="">Manual Entry...</option>
                {(accountsQ.data ?? []).map((a) => (
                  <option key={a.code || a.accountNumber} value={a.accountNumber}>{a.bankName} — {a.accountNumber}</option>
                ))}
              </ErpSelect>
            </FormField>
            <FormField label="Bank Name" required htmlFor="biw-bn">
              <ErpInput id="biw-bn" value={bankName} onChange={(e) => setBankName(e.target.value)} />
            </FormField>
            <FormField label="Account Number" required htmlFor="biw-an">
              <ErpInput id="biw-an" value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} />
            </FormField>
            <FormField label="Account Holder" htmlFor="biw-ah">
              <ErpInput id="biw-ah" value={accountHolder} onChange={(e) => setAccountHolder(e.target.value)} />
            </FormField>
            <FormField label="Statement From" htmlFor="biw-sf"><ErpDatePicker value={statementFrom} onChange={setStatementFrom} /></FormField>
            <FormField label="Statement To" htmlFor="biw-st"><ErpDatePicker value={statementTo} onChange={setStatementTo} /></FormField>
            <FormField label="Opening Balance (₹)" htmlFor="biw-ob"><ErpInput id="biw-ob" type="number" step="0.01" value={openingBalance} onChange={(e) => setOpeningBalance(e.target.value)} /></FormField>
            <FormField label="Closing Balance (₹)" htmlFor="biw-cb"><ErpInput id="biw-cb" type="number" step="0.01" value={closingBalance} onChange={(e) => setClosingBalance(e.target.value)} /></FormField>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <FormField label="Select Statement File (.xlsx / .xls / .csv)" htmlFor="biw-file">
              <ErpInput id="biw-file" type="file" accept=".xlsx,.xls,.csv" onChange={(e) => { void handleFilePick(e.target.files?.[0]); }} />
            </FormField>
            {workbook ? (
              <div className="flex flex-wrap items-center gap-2 pt-4">
                <StatusBadge status={`${workbook.fileName} (${sheetData?.rows.length ?? 0} rows)`} tone="info" />
                <ErpButton size="sm" roleVariant="secondary" icon="settings" onClick={() => setShowMapper((p) => !p)}>
                  {showMapper ? 'Hide Column Mapping' : 'Map Columns'}
                </ErpButton>
                <ErpButton size="sm" roleVariant="secondary" icon="reconcile" disabled={!accountNumber || continuityMut.isPending} onClick={() => continuityMut.mutate()}>
                  Check Continuity
                </ErpButton>
              </div>
            ) : null}
          </div>
          {fileError ? <div className="erp-card p-2.5 erp-tone-warning font-semibold">{fileError}</div> : null}
        </div>

        {/* Step 2: Column Mapper */}
        {showMapper && sheetData ? (
          <div className="erp-card p-3 space-y-2">
            <strong className="text-xs erp-fg-teal">2. Column Mapping ({sheetData.sheetName}, Header Row #{sheetData.headerRowIndex + 1})</strong>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
              {(
                [
                  ['date', 'Transaction Date *'],
                  ['valueDate', 'Value Date'],
                  ['description', 'Description *'],
                  ['reference', 'Ref / Chq No.'],
                  ['debit', 'Debit'],
                  ['credit', 'Credit'],
                  ['amount', 'Amount (if single col)'],
                  ['direction', 'Dr/Cr Direction'],
                  ['balance', 'Balance'],
                ] as const
              ).map(([k, label]) => (
                <FormField key={k} label={label} htmlFor={`biw-m-${k}`}>
                  <ErpSelect id={`biw-m-${k}`} value={colMap[k]} onChange={(e) => setColMap((p) => ({ ...p, [k]: e.target.value }))}>
                    <option value="">— Not Mapped —</option>
                    {headers.map((h) => <option key={h} value={h}>{h}</option>)}
                  </ErpSelect>
                </FormField>
              ))}
            </div>
          </div>
        ) : null}

        {/* Continuity Banner */}
        {continuity ? (
          <div className={`erp-card p-2.5 ${continuity.balanceMismatch || continuity.overlapDetected ? 'erp-tone-warning' : 'erp-tone-success'}`}>
            <div className="font-bold">
              Continuity Check: {continuity.severity || (continuity.balanceMismatch ? 'WARNING' : 'OK')}
              {continuity.priorBatchRef ? ` • Prior Batch: ${continuity.priorBatchRef} (Closing: ${formatInr(continuity.priorClosingBalance ?? 0)})` : ''}
            </div>
            {(continuity.warnings ?? []).length > 0 ? <div className="mt-1">{continuity.warnings?.join(' | ')}</div> : null}
          </div>
        ) : null}

        {/* Import Audit Summary */}
        {importResult ? (
          <div className={`erp-card p-3 ${importResult.alreadyImported ? 'erp-tone-warning' : 'erp-tone-success'}`}>
            <div className="font-bold">
              {importResult.alreadyImported ? 'Batch Already Imported' : 'Import Summary'} — Imported: {importResult.importedRows ?? 0} • Duplicates Skipped: {importResult.duplicateRows ?? 0}
              {importResult.batch?.statementReference ? ` • Ref: ${importResult.batch.statementReference}` : ''}
            </div>
          </div>
        ) : null}

        {/* Step 3: Preflight Validation Table */}
        {previewRows.length > 0 ? (
          <>
            <KpiCardRow items={[
              { id: 'tot', label: 'Total Rows', value: String(previewRows.length), icon: 'bank', tone: 'primary', active: statusFilter === 'ALL', onClick: () => setStatusFilter('ALL') },
              { id: 'ok', label: 'Valid Ready', value: String(validRows.length), icon: 'approve', tone: 'success', active: statusFilter === 'VALID', onClick: () => setStatusFilter('VALID') },
              { id: 'err', label: 'Errors', value: String(errorRows.length), icon: 'warning', tone: errorRows.length > 0 ? 'danger' : 'neutral', active: statusFilter === 'ERROR', onClick: () => setStatusFilter('ERROR') },
            ]} />
            <ErpDataTable data={filteredPreview} columns={cols} pageSize={25} pageSizeOptions={[25, 50, 100]} emptyMessage="No rows match filter." />
          </>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="erp-fg-neutral">PDF statements require Desktop `PdfTableExtractor`; upload .xlsx, .xls, or .csv here.</span>
          <div className="flex gap-2">
            <ErpButton size="sm" roleVariant="ghost" onClick={onClose}>Close</ErpButton>
            <ErpButton size="sm" roleVariant="secondary" icon="view" disabled={validRows.length === 0 || importMut.isPending} onClick={() => importMut.mutate(true)}>
              Dry Run Validate
            </ErpButton>
            <ErpButton size="sm" roleVariant="save" icon="import" disabled={validRows.length === 0 || importMut.isPending} onClick={() => importMut.mutate(false)}>
              {importMut.isPending ? 'Shipping...' : `Start Data Shipping (${validRows.length})`}
            </ErpButton>
          </div>
        </div>
      </div>
    </ModalFrame>
  );
}
