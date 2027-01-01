import { useCallback, useEffect, useMemo, useState, type DragEvent } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu } from '../../../components/erp/ActionMenu';
import {
  ErpButton,
  ErpIcon,
  ErpInput,
  ErpSelect,
  ErpToggleSwitch,
  FormField,
  StatusBadge,
} from '../../../components/erp/ErpControls';
import { ErpDataTable } from '../../../components/erp/ErpDataTable';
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
  sourceIndex: number;
  status: 'PASSED' | 'ERROR';
  date: string;
  reference: string;
  description: string;
  debit: number;
  credit: number;
  balance: number;
  error: string;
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

const COL_MAP_STORAGE_PREFIX = 'jasvi.bank.colmap.v1.';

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

function loadSavedMapping(profileKey: string): Record<ColMapKey, string> | null {
  try {
    const raw = window.localStorage.getItem(`${COL_MAP_STORAGE_PREFIX}${profileKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Record<ColMapKey, string>>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      date: parsed.date ?? '',
      valueDate: parsed.valueDate ?? '',
      description: parsed.description ?? '',
      reference: parsed.reference ?? '',
      debit: parsed.debit ?? '',
      credit: parsed.credit ?? '',
      amount: parsed.amount ?? '',
      direction: parsed.direction ?? '',
      balance: parsed.balance ?? '',
    };
  } catch {
    return null;
  }
}

function saveMappingProfile(profileKey: string, map: Record<ColMapKey, string>): void {
  try {
    window.localStorage.setItem(`${COL_MAP_STORAGE_PREFIX}${profileKey}`, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

export function BankImportWizardModal({
  open,
  onClose,
  onImported,
  onOpenGuide,
}: {
  open: boolean;
  onClose: () => void;
  onImported: (batchId?: number) => void;
  onOpenGuide?: () => void;
}) {
  const { pushToast } = useToast();
  const { session } = useAuth();
  const actor = session?.username ?? 'Admin';

  const [selectedAcctNo, setSelectedAcctNo] = useState('');
  const [bankName, setBankName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [statementFrom, setStatementFrom] = useState('');
  const [statementTo, setStatementTo] = useState('');
  const [openingBalance, setOpeningBalance] = useState(0);
  const [closingBalance, setClosingBalance] = useState(0);

  const [workbook, setWorkbook] = useState<ParsedWorkbook | null>(null);
  const [fileSizeKb, setFileSizeKb] = useState(0);
  const [sheetData, setSheetData] = useState<ParsedSheetData | null>(null);
  const [activeSheetName, setActiveSheetName] = useState('');
  const [activeHeaderRow, setActiveHeaderRow] = useState(0);
  const [colMap, setColMap] = useState<Record<ColMapKey, string>>({
    date: '', valueDate: '', description: '', reference: '', debit: '', credit: '', amount: '', direction: '', balance: '',
  });
  const [draftMap, setDraftMap] = useState<Record<ColMapKey, string>>(colMap);
  const [rememberProfile, setRememberProfile] = useState(true);
  const [mapModalOpen, setMapModalOpen] = useState(false);

  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ERROR' | 'VALID'>('ALL');
  const [dragActive, setDragActive] = useState(false);
  const [continuity, setContinuity] = useState<BankContinuityCheckResult | null>(null);
  const [importResult, setImportResult] = useState<BankImportResultDto | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [confirmKind, setConfirmKind] = useState<'CONTINUITY' | 'PARTIAL' | null>(null);

  const accountsQ = useQuery({
    queryKey: ['bank', 'master-accounts'],
    enabled: open,
    queryFn: () => fetchBankAccountOptions(),
  });

  useEffect(() => {
    if (!open) return;
    const opts = accountsQ.data ?? [];
    if (!selectedAcctNo && opts.length > 0 && opts[0]) {
      setSelectedAcctNo(opts[0].accountNumber);
      setBankName(opts[0].bankName);
      setAccountNumber(opts[0].accountNumber);
    }
  }, [open, accountsQ.data, selectedAcctNo]);

  const checkContinuity = useCallback(async (acct: string, from: string, to: string, openBal: number, closeBal: number) => {
    if (!acct.trim() || !from || !to) return;
    try {
      const res = (await apiRequest<BankContinuityCheckResult>('/api/bank-statements/imports/continuity-check', {
        method: 'POST',
        body: {
          bankAccount: acct.trim(),
          statementFrom: from,
          statementTo: to,
          openingBalance: openBal,
          closingBalance: closeBal,
        },
      })).data ?? null;
      setContinuity(res);
    } catch {
      setContinuity(null);
    }
  }, []);

  const profileKey = `${bankName.trim().toLowerCase()}.${accountNumber.trim().toLowerCase()}`;

  const handleFilePick = async (file?: File | null) => {
    setFileError(null);
    setImportResult(null);
    setContinuity(null);
    if (!file) return;
    if (file.name.toLowerCase().endsWith('.pdf')) {
      setFileError('PDF parsing requires Desktop PdfTableExtractor. Please upload .xlsx, .xls, or .csv.');
      setWorkbook(null);
      setSheetData(null);
      return;
    }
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
      setFileSizeKb(Math.max(1, Math.round(file.size / 1024)));
      setSheetData(data);
      setActiveSheetName(best.sheetName);
      setActiveHeaderRow(best.headerRowIndex);

      const saved = loadSavedMapping(profileKey);
      const savedMatches = saved
        ? Object.values(saved).filter((v) => v && data.headers.includes(v)).length
        : 0;
      const effectiveMap = saved && savedMatches >= 3 ? saved : autoMapHeaders(data.headers);
      setColMap(effectiveMap);
      setDraftMap(effectiveMap);
      if (best.matches < 3 && savedMatches < 3) {
        setMapModalOpen(true);
      }
      pushToast({ tone: 'info', title: 'Validation Loaded', body: `${file.name} • ${data.rows.length} row(s) detected` });
    } catch (ex) {
      setFileError(ex instanceof Error ? ex.message : 'Unable to parse spreadsheet (check if file is encrypted).');
    }
  };

  const onDropFile = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    const f = e.dataTransfer.files?.[0];
    if (f) void handleFilePick(f);
  };

  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!dragActive) setDragActive(true);
  };

  const previewRows = useMemo<WizardPreviewRow[]>(() => {
    if (!sheetData) return [];
    return sheetData.rows.map((r, idx) => {
      const rawDate = colMap.date ? (r[colMap.date] ?? '') : '';
      const isoDate = toIsoDate(rawDate) ?? '';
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
        sourceIndex: sheetData.headerRowIndex + idx + 2,
        status: issues.length === 0 ? 'PASSED' : 'ERROR',
        date: isoDate,
        reference: ref,
        description: desc,
        debit,
        credit,
        balance: bal,
        error: issues.length === 0 ? 'Passed all statutory checks' : issues.join('; '),
      };
    });
  }, [sheetData, colMap]);

  const validRows = useMemo(() => previewRows.filter((r) => r.status === 'PASSED'), [previewRows]);
  const errorRows = useMemo(() => previewRows.filter((r) => r.status === 'ERROR'), [previewRows]);

  // Auto-derive statement metadata from valid rows and check continuity automatically
  useEffect(() => {
    if (validRows.length === 0) return;
    const dates = validRows.map((r) => r.date).filter(Boolean).sort();
    const from = dates[0] ?? '';
    const to = dates[dates.length - 1] ?? from;
    const first = validRows[0];
    const last = validRows[validRows.length - 1];
    const inferredOpen = first ? Number((first.balance + first.debit - first.credit).toFixed(2)) : 0;
    const inferredClose = last ? last.balance : 0;
    setStatementFrom(from);
    setStatementTo(to);
    setOpeningBalance(inferredOpen);
    setClosingBalance(inferredClose);
    if (accountNumber) {
      void checkContinuity(accountNumber, from, to, inferredOpen, inferredClose);
    }
  }, [validRows, accountNumber, checkContinuity]);

  const filteredPreview = useMemo(() => {
    if (statusFilter === 'ERROR') return previewRows.filter((r) => r.status === 'ERROR');
    if (statusFilter === 'VALID') return previewRows.filter((r) => r.status === 'PASSED');
    return previewRows;
  }, [previewRows, statusFilter]);

  const importMut = useMutation({
    mutationFn: async () => {
      if (!workbook) throw new Error('Select a bank statement file first.');
      if (!bankName.trim() || !accountNumber.trim()) throw new Error('Select a Target Bank account first.');
      if (validRows.length === 0) throw new Error('No valid transaction rows to import. Adjust column mapping.');

      const csvLines = [
        'Date,Value Date,Description,Reference,Debit,Credit,Balance',
        ...validRows.map((r) => [r.date, r.date, r.description, r.reference, r.debit, r.credit, r.balance].map(csvCell).join(',')),
      ];

      return (await apiRequest<BankImportResultDto>('/api/bank-statements/imports', {
        method: 'POST',
        body: {
          bankName: bankName.trim(),
          bankAccount: accountNumber.trim(),
          accountHolder: 'Primary A/c',
          statementFrom,
          statementTo,
          currency: 'INR',
          openingBalance,
          closingBalance,
          sourceFingerprint: workbook.sha256,
          sourceFileName: workbook.fileName,
          sourceCsv: csvLines.join('\n'),
          importedBy: actor,
          dryRun: false,
          rows: validRows.map((r) => ({
            sourceRowNumber: r.sourceIndex,
            transactionTimestamp: `${r.date}T00:00:00`,
            transactionDate: r.date,
            valueDate: r.date,
            description: r.description,
            reference: r.reference,
            debit: r.debit,
            credit: r.credit,
            balance: r.balance,
            transactionFingerprint: `${r.date}|${r.debit}|${r.credit}|${r.reference.trim().toUpperCase()}|${r.description.trim().toUpperCase().slice(0, 80)}`,
          })),
        },
      })).data ?? null;
    },
    onSuccess: (res) => {
      setConfirmKind(null);
      setImportResult(res);
      pushToast({
        tone: res?.alreadyImported ? 'warning' : 'success',
        title: res?.alreadyImported ? 'Duplicate Statement Detected' : 'Statement Import Complete',
        body: `${res?.importedRows ?? 0} imported • ${res?.duplicateRows ?? 0} duplicate(s) skipped`,
      });
      onImported(res?.batch?.id);
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Import Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const handleStartShippingClick = () => {
    if (continuity?.balanceMismatch || continuity?.overlapDetected) {
      setConfirmKind('CONTINUITY');
      return;
    }
    if (errorRows.length > 0 && validRows.length > 0) {
      setConfirmKind('PARTIAL');
      return;
    }
    importMut.mutate();
  };

  const downloadTemplate = async (fmt: 'ALL' | 'xlsx' | 'xls' | 'csv') => {
    const targets: ('xlsx' | 'xls' | 'csv')[] = fmt === 'ALL' ? ['xlsx', 'csv'] : [fmt];
    for (const f of targets) {
      if (f === 'csv') {
        const sample = 'transaction_date,value_date,description,reference,amount,direction,balance\n2026-12-01,2026-12-01,NEFT RECEIVED DEMO,UTR123456,25000,CREDIT,125000\n';
        const blob = new Blob([sample], { type: 'text/csv;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'Bank_Statement_Template.csv';
        a.click();
        URL.revokeObjectURL(a.href);
        continue;
      }
      if (f === 'xls') {
        pushToast({ tone: 'info', title: 'Downloading .xlsx Template', body: 'Server generates the canonical .xlsx Bank Statements template.' });
      }
      try {
        await downloadAuthenticatedFile(
          '/api/master/import/template/bank_statements',
          'Bank_Statements_Template.xlsx'
        );
      } catch {
        pushToast({ tone: 'danger', title: 'Template Download Failed', body: 'Could not download Bank Statements .xlsx template.' });
      }
    }
  };

  const applyCustomMapping = () => {
    const hasDate = Boolean(draftMap.date);
    const hasDescOrRef = Boolean(draftMap.description || draftMap.reference);
    const hasAmount = Boolean(draftMap.debit || draftMap.credit || draftMap.amount);
    if (!hasDate || !hasDescOrRef || !hasAmount) {
      pushToast({ tone: 'warning', title: 'Required Mapping Missing', body: 'Map Transaction Date, Description/Ref, and Debit/Credit (or Amount).' });
      return;
    }
    setColMap(draftMap);
    if (rememberProfile) saveMappingProfile(profileKey, draftMap);
    setMapModalOpen(false);
    pushToast({ tone: 'success', title: 'Column Mapping Applied' });
  };

  const switchHeaderRow = (sheetName: string, rowIdx: number) => {
    if (!workbook) return;
    const data = extractSheetData(workbook.workbook, sheetName, rowIdx);
    setActiveSheetName(sheetName);
    setActiveHeaderRow(rowIdx);
    setSheetData(data);
    const auto = autoMapHeaders(data.headers);
    setDraftMap(auto);
    setColMap(auto);
  };

  // Exact 9 Desktop UniversalBankStatementImportDialog columns
  const cols = useMemo<ColumnDef<WizardPreviewRow>[]>(() => [
    { accessorKey: 'sourceIndex', header: '#', cell: ({ row }) => <span className="erp-mono">{row.original.sourceIndex}</span>, meta: { align: 'center' } },
    { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status} tone={row.original.status === 'PASSED' ? 'success' : 'danger'} />, meta: { align: 'center' } },
    { accessorKey: 'date', header: 'Date', cell: ({ row }) => (row.original.date ? formatBusinessDate(row.original.date) : '—') },
    { accessorKey: 'reference', header: 'Reference / UTR', cell: ({ row }) => <span className="erp-mono">{row.original.reference || '—'}</span> },
    { accessorKey: 'description', header: 'Narration / Description' },
    { accessorKey: 'debit', header: 'Debit (Dr)', cell: ({ row }) => <span className="erp-mono erp-fg-danger">{row.original.debit > 0 ? formatInr(row.original.debit) : '—'}</span>, meta: { align: 'right' } },
    { accessorKey: 'credit', header: 'Credit (Cr)', cell: ({ row }) => <span className="erp-mono erp-fg-success">{row.original.credit > 0 ? formatInr(row.original.credit) : '—'}</span>, meta: { align: 'right' } },
    { accessorKey: 'balance', header: 'Balance', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.balance)}</span>, meta: { align: 'right' } },
    { accessorKey: 'error', header: 'Validation Message', cell: ({ row }) => <span className={row.original.status === 'PASSED' ? 'erp-fg-neutral' : 'erp-fg-danger font-semibold'}>{row.original.error}</span> },
  ], []);

  const headers = sheetData?.headers ?? [];
  const sampleRow = sheetData?.rows[0] ?? {};
  const shipLabel = importMut.isPending
    ? 'Shipping Data to Server…'
    : errorRows.length > 0 && validRows.length > 0
      ? `Import Valid Rows (${validRows.length})`
      : validRows.length > 0
        ? `Start Data Shipping (${validRows.length} Rows)`
        : 'Start Data Shipping';

  return (
    <ModalFrame
      open={open}
      size="xl"
      title="Data Shipping Wizard - Bank Statement"
      subtitle="Universal statement ingestion supporting .xlsx, .xls, and .csv across commercial banking templates with preflight parity."
      icon="bank"
      onClose={onClose}
    >
      <div className="space-y-3 text-xs">
        {/* Identity Header Bar */}
        <div className="erp-card p-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <ErpIcon name="bank" size={20} tone="indigo" />
            <div>
              <div className="font-extrabold">DATA LOADER / DATA SHIPPING WIZARD - MODULE: BANK STATEMENT</div>
              <div className="erp-fg-neutral">PDF statements require Desktop PdfTableExtractor; upload .xlsx, .xls, or .csv here.</div>
            </div>
          </div>
          {onOpenGuide ? (
            <ErpButton size="sm" roleVariant="secondary" icon="ledger" aria-label="Bank Statement Reconciliation Guide" onClick={onOpenGuide}>
              Guide
            </ErpButton>
          ) : null}
        </div>

        {/* Row 1: Compact Target Bank + 4-Option Template Menu + Map Columns + Select File */}
        <div className="erp-card p-3 space-y-2.5">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div className="flex-1 min-w-64">
              <FormField label="Target Bank:" icon="bank" htmlFor="biw-ma">
                <ErpSelect
                  id="biw-ma"
                  value={selectedAcctNo}
                  onChange={(e) => {
                    const v = e.target.value;
                    setSelectedAcctNo(v);
                    const found = (accountsQ.data ?? []).find((a) => a.accountNumber === v);
                    if (found) {
                      setBankName(found.bankName);
                      setAccountNumber(found.accountNumber);
                      if (statementFrom && statementTo) {
                        void checkContinuity(found.accountNumber, statementFrom, statementTo, openingBalance, closingBalance);
                      }
                    }
                  }}
                >
                  {(accountsQ.data ?? []).length === 0 ? <option value="">No bank accounts configured in Master Data</option> : null}
                  {(accountsQ.data ?? []).map((a) => (
                    <option key={a.code || a.accountNumber} value={a.accountNumber}>
                      {a.bankName} - {a.accountNumber} (Primary A/c)
                    </option>
                  ))}
                </ErpSelect>
              </FormField>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <ActionMenu
                label="Download Bank Template (.xlsx / .xls / .csv)"
                items={[
                  { id: 'all', label: 'Download All 3 Formats (.xlsx + .xls + .csv)', icon: 'export', tone: 'orange', onSelect: () => void downloadTemplate('ALL') },
                  { id: 'xlsx', label: 'Excel Workbook (.xlsx) — Multi-Color Headers', icon: 'excel', tone: 'success', dividerBefore: true, onSelect: () => void downloadTemplate('xlsx') },
                  { id: 'xls', label: 'Excel 97-2003 Workbook (.xls) — Multi-Color Headers', icon: 'excel', tone: 'teal', onSelect: () => void downloadTemplate('xls') },
                  { id: 'csv', label: 'CSV (Comma Delimited) (.csv) — Mandatory (*) Headers', icon: 'ledger', tone: 'info', onSelect: () => void downloadTemplate('csv') },
                ]}
              />
              <ErpButton size="sm" roleVariant="secondary" icon="settings" disabled={!workbook} onClick={() => { setDraftMap(colMap); setMapModalOpen(true); }}>
                Map Columns
              </ErpButton>
              <ErpButton size="sm" roleVariant="primary" icon="folder" onClick={() => document.getElementById('biw-file')?.click()}>
                Select File (.xlsx, .xls, .csv)
              </ErpButton>
              <div className="hidden">
                <ErpInput
                  id="biw-file"
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={(e) => {
                    void handleFilePick(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </div>
            </div>
          </div>

          {/* Row 2: Drag & Drop Strip + Right-aligned File Status Badge */}
          <div
            onDragOver={onDragOver}
            onDragLeave={() => setDragActive(false)}
            onDrop={onDropFile}
            className={`erp-card p-2.5 flex flex-wrap items-center justify-between gap-2 ${dragActive ? 'erp-tone-primary' : ''}`}
          >
            <div className="flex items-center gap-2 erp-fg-neutral">
              <ErpIcon name="import" size={16} tone="primary" />
              <span>Drag &amp; Drop statement file here or on table (.xlsx, .xls, .csv)</span>
            </div>
            {fileError ? (
              <StatusBadge status={`Error: ${fileError}`} tone="danger" />
            ) : workbook ? (
              <StatusBadge status={`${workbook.fileName} (${fileSizeKb} KB)`} tone="success" />
            ) : (
              <StatusBadge status="No statement file selected (drag & drop or browse above)" tone="warning" />
            )}
          </div>

          {/* Continuity Banner */}
          {continuity ? (
            <div className={`erp-card p-2.5 ${continuity.balanceMismatch || continuity.overlapDetected ? 'erp-tone-warning' : 'erp-tone-success'}`}>
              <div className="font-bold">
                {continuity.balanceMismatch || continuity.overlapDetected ? 'Continuity Alert: ' : 'Continuous '}
                {continuity.priorBatchRef ? `from [${continuity.priorBatchRef}] (ended ${formatBusinessDate(continuity.priorTo)}) • Prior Closing: ${formatInr(continuity.priorClosingBalance ?? 0)}` : 'First statement batch for this account.'}
              </div>
              {(continuity.warnings ?? []).length > 0 ? <div className="mt-1">{continuity.warnings?.join(' • ')}</div> : null}
            </div>
          ) : null}

          {importResult ? (
            <div className={`erp-card p-2.5 ${importResult.alreadyImported ? 'erp-tone-warning' : 'erp-tone-success'}`}>
              <div className="font-bold">
                {importResult.alreadyImported ? 'Already Imported' : 'Statement Import Complete'} — Imported: {importResult.importedRows ?? 0} • Duplicates Skipped: {importResult.duplicateRows ?? 0}
                {importResult.batch?.statementReference ? ` • Ref: ${importResult.batch.statementReference}` : ''}
              </div>
            </div>
          ) : null}
        </div>

        {/* Section 3: Preflight Color-Coded Validation Table */}
        <div
          className="space-y-2"
          onDragOver={onDragOver}
          onDragLeave={() => setDragActive(false)}
          onDrop={onDropFile}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="erp-fg-indigo">3. PREFLIGHT COLOR-CODED VALIDATION TABLE</strong>
            <div className="flex flex-wrap items-center gap-2">
              <ErpSelect className="erp-w-filter-md" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'ERROR' | 'VALID')}>
                <option value="ALL">All Records ({previewRows.length})</option>
                <option value="ERROR">Errors Only ({errorRows.length})</option>
                <option value="VALID">Valid Only ({validRows.length})</option>
              </ErpSelect>
              <StatusBadge status={`Total: ${previewRows.length}`} tone="info" />
              <StatusBadge status={`Valid: ${validRows.length}`} tone="success" />
              <StatusBadge status={`Errors: ${errorRows.length}`} tone={errorRows.length > 0 ? 'danger' : 'neutral'} />
            </div>
          </div>
          <ErpDataTable
            data={filteredPreview}
            columns={cols}
            pageSize={25}
            pageSizeOptions={[25, 50, 100]}
            hideCsvButton
            emptyMessage="Drop or select a bank statement file (.xlsx, .xls, .csv) to validate rows."
          />
        </div>

        {/* Footer: Back (left) + Start Data Shipping (right) */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <ErpButton size="sm" roleVariant="secondary" onClick={onClose}>Back</ErpButton>
          <ErpButton
            size="sm"
            roleVariant={errorRows.length > 0 && validRows.length > 0 ? 'warning' : 'primary'}
            icon="import"
            disabled={validRows.length === 0 || importMut.isPending}
            onClick={handleStartShippingClick}
          >
            {shipLabel}
          </ErpButton>
        </div>

        {/* Column Mapping Modal w/ Header Row Selector, Sample Preview & Profile Persistence */}
        <ModalFrame open={mapModalOpen} size="lg" title="Map Bank Statement Columns" subtitle={workbook?.fileName} icon="settings" onClose={() => setMapModalOpen(false)}>
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                {workbook && workbook.sheetNames.length > 1 ? (
                  <FormField label="Sheet" htmlFor="cm-sh">
                    <ErpSelect id="cm-sh" value={activeSheetName} onChange={(e) => switchHeaderRow(e.target.value, activeHeaderRow)}>
                      {workbook.sheetNames.map((s) => <option key={s} value={s}>{s}</option>)}
                    </ErpSelect>
                  </FormField>
                ) : null}
                <FormField label="Header Row #" htmlFor="cm-hr">
                  <ErpSelect id="cm-hr" value={String(activeHeaderRow)} onChange={(e) => switchHeaderRow(activeSheetName, Number(e.target.value))}>
                    {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((idx) => <option key={idx} value={String(idx)}>Row #{idx + 1}</option>)}
                  </ErpSelect>
                </FormField>
              </div>
              <ErpButton size="sm" roleVariant="secondary" icon="return" onClick={() => setDraftMap(autoMapHeaders(headers))}>
                Reset Auto-Map
              </ErpButton>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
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
                  <ErpSelect id={`biw-m-${k}`} value={draftMap[k]} onChange={(e) => setDraftMap((p) => ({ ...p, [k]: e.target.value }))}>
                    <option value="">— Not Mapped —</option>
                    {headers.map((h) => (
                      <option key={h} value={h}>
                        {h}{sampleRow[h] ? ` (e.g. ${String(sampleRow[h]).slice(0, 20)})` : ''}
                      </option>
                    ))}
                  </ErpSelect>
                </FormField>
              ))}
            </div>
            <ErpToggleSwitch
              checked={rememberProfile}
              onChange={setRememberProfile}
              label={`Remember this column layout for future '${bankName || 'Bank'}' imports`}
              tone="primary"
            />
            <div className="flex justify-end gap-2">
              <ErpButton size="sm" roleVariant="ghost" onClick={() => setMapModalOpen(false)}>Cancel</ErpButton>
              <ErpButton size="sm" roleVariant="save" icon="approve" onClick={applyCustomMapping}>Apply &amp; Validate</ErpButton>
            </div>
          </div>
        </ModalFrame>

        {/* Continuity / Partial Confirmation Modals */}
        <ModalFrame open={confirmKind === 'CONTINUITY'} size="sm" title="Statement Continuity Warning" subtitle="Date Gap or Balance Discontinuity Detected" icon="warning" onClose={() => setConfirmKind(null)}>
          <div className="space-y-3 text-xs">
            <p className="m-0">{continuity?.warnings?.join(' • ') || 'Balance mismatch or date overlap detected.'}</p>
            <div className="flex justify-end gap-2">
              <ErpButton roleVariant="ghost" onClick={() => setConfirmKind(null)}>Cancel Import</ErpButton>
              <ErpButton roleVariant="warning" disabled={importMut.isPending} onClick={() => { if (errorRows.length > 0 && validRows.length > 0) setConfirmKind('PARTIAL'); else importMut.mutate(); }}>
                Import Anyway
              </ErpButton>
            </div>
          </div>
        </ModalFrame>

        <ModalFrame open={confirmKind === 'PARTIAL'} size="sm" title="Partial Statement Import Confirmation" subtitle={`Proceed with ${validRows.length} Valid Transactions?`} icon="warning" onClose={() => setConfirmKind(null)}>
          <div className="space-y-3 text-xs">
            <p className="m-0">This statement has <strong>{validRows.length}</strong> valid row(s) and <strong>{errorRows.length}</strong> error row(s). Only valid rows will be shipped.</p>
            <div className="flex justify-end gap-2">
              <ErpButton roleVariant="ghost" onClick={() => setConfirmKind(null)}>Cancel</ErpButton>
              <ErpButton roleVariant="warning" disabled={importMut.isPending} onClick={() => importMut.mutate()}>
                Import Valid Rows ({validRows.length})
              </ErpButton>
            </div>
          </div>
        </ModalFrame>
      </div>
    </ModalFrame>
  );
}
