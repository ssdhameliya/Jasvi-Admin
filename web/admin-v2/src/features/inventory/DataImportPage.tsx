import { useCallback, useEffect, useMemo, useState, type DragEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import {
  ErpButton,
  ErpFileButton,
  ErpIcon,
  ErpInput,
  ErpPillTab,
  ErpProgressBar,
  ErpSelect,
  ErpToggleSwitch,
  FormField,
  StatusBadge,
} from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { KpiCardRow, type KpiCardItem } from '../../components/erp/KpiCardRow';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { useToast } from '../../components/erp/ToastProvider';
import { MasterCrudTemplate } from '../../components/templates/PageTemplates';
import { apiRequest, fetchAuthenticatedBlob } from '../../core/api/httpClient';
import { useAuth } from '../../core/auth/permissions';
import { recordDownloadTransfer } from '../../core/export/exportRegister';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import { useSettings } from '../../core/settings/settingsStore';
import {
  executeImportBatch,
  fetchBankAccountOptions,
  fetchPreflightContext,
  type BankAccountOption,
  type ExecutionDetailRow,
  type ExecutionProgress,
  type ExecutionResult,
} from './import/importExecutor';
import {
  detectBestSheetAndHeader,
  detectHeaderRowIndex,
  extractSheetData,
  readImportWorkbook,
  validateImportFile,
  type ParsedSheetData,
  type ParsedWorkbook,
} from './import/importFileParser';
import {
  IMPORT_MODE_OPTIONS,
  IMPORT_MODULES,
  autoMapColumns,
  fieldDataType,
  getImportModule,
  humanizeField,
  loadBankColumnLayout,
  saveBankColumnLayout,
  type ImportMode,
  type ImportModuleDef,
  type ImportModuleKey,
} from './import/importRegistry';
import { downloadImportResultReport } from './import/importResultReport';
import { validateImportRows, type ValidationResult, type ValidationRow } from './import/importValidator';

interface MappingGridRow {
  id: string;
  field: string;
  label: string;
  required: boolean;
  dataType: string;
  sample: string;
}

interface PreviewGridRow {
  id: number;
  _row: number;
  [col: string]: string | number;
}

type StatusFilter = 'ALL' | 'PASSED' | 'FAILED' | 'SKIPPED' | 'STAGED';

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const;

export function DataImportPage() {
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { consumeForView } = useDeepLink();
  const { state: settingsState } = useSettings();
  const { isAdmin, hasPermission } = useAuth();
  const canExecuteImport = isAdmin || hasPermission('IMPORT.EXECUTE') || hasPermission('IMPORT.CREATE');
  const canExportTemplate = isAdmin || hasPermission('IMPORT.EXPORT') || hasPermission('IMPORT.VIEW');
  const canImportModule = useCallback((key: string): boolean => {
    if (isAdmin) return true;
    const k = key.toLowerCase();
    if (k.includes('item')) return hasPermission('IMPORT.ITEMS');
    if (k.includes('customer')) return hasPermission('IMPORT.CUSTOMERS');
    if (k.includes('supplier')) return hasPermission('IMPORT.SUPPLIERS');
    if (k.includes('sale')) return hasPermission('IMPORT.SALES');
    if (k.includes('purchase') && !k.includes('recon')) return hasPermission('IMPORT.PURCHASES');
    if (k.includes('bank') || k.includes('recon')) return hasPermission('IMPORT.BANK');
    if (k.includes('master')) return hasPermission('IMPORT.MASTERS');
    return hasPermission('IMPORT.EXECUTE') || hasPermission('IMPORT.VIEW');
  }, [isAdmin, hasPermission]);

  // Wizard state
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [selectedKey, setSelectedKey] = useState<ImportModuleKey | ''>('');
  const [importNote, setImportNote] = useState('');
  const [guideOpen, setGuideOpen] = useState(false);

  // Step 2: File upload & bank account
  const [dragActive, setDragActive] = useState(false);
  const [fileError, setFileError] = useState('');
  const [workbookData, setWorkbookData] = useState<ParsedWorkbook | null>(null);
  const [selectedSheet, setSelectedSheet] = useState('');
  const [headerRowIndex, setHeaderRowIndex] = useState(0);
  const [sheetData, setSheetData] = useState<ParsedSheetData | null>(null);
  const [bankOptions, setBankOptions] = useState<BankAccountOption[]>([]);
  const [selectedBankCode, setSelectedBankCode] = useState('');
  const [rememberBankLayout, setRememberBankLayout] = useState(true);

  // Step 3: Mapping
  const [mapping, setMapping] = useState<Record<string, string>>({});

  // Step 4: Review, validate, execute
  const [importMode, setImportMode] = useState<ImportMode>('UPDATE_NON_BLANK');
  const [dryRun, setDryRun] = useState(false);
  const [existingKeys, setExistingKeys] = useState<Set<string>>(new Set());
  const [validPartyCodes, setValidPartyCodes] = useState<Set<string>>(new Set());
  const [validItemCodes, setValidItemCodes] = useState<Set<string>>(new Set());
  const [validation, setValidation] = useState<ValidationResult | null>(null);
  const [validating, setValidating] = useState(false);
  const [reviewTab, setReviewTab] = useState<'preview' | 'validation' | 'results'>('preview');
  const [searchText, setSearchText] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(25);

  // Execution & completion
  const [executing, setExecuting] = useState(false);
  const [progress, setProgress] = useState<ExecutionProgress>({ current: 0, total: 0, reference: '', detail: '' });
  const [execResult, setExecResult] = useState<ExecutionResult | null>(null);

  const activeModule: ImportModuleDef | null = selectedKey ? getImportModule(selectedKey) : null;
  const isBankStatement = selectedKey === 'bank_statement';

  useEffect(() => {
    const dl = consumeForView('import');
    if (!dl?.reference) return;
    const ref = dl.reference.trim().toLowerCase();
    const matched = IMPORT_MODULES.find(
      (m) => m.key.toLowerCase() === ref || m.key.toLowerCase().includes(ref) || m.label.toLowerCase().includes(ref)
    );
    if (matched) {
      setSelectedKey(matched.key);
      setStep(2);
    }
  }, [consumeForView]);

  useEffect(() => {
    if (!isBankStatement) return;
    let cancelled = false;
    void fetchBankAccountOptions().then((opts) => {
      if (cancelled) return;
      setBankOptions(opts);
      const firstOpt = opts[0];
      if (firstOpt && !selectedBankCode) {
        setSelectedBankCode(firstOpt.code);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isBankStatement, selectedBankCode]);

  const downloadTemplate = async (key: string, label: string) => {
    if (!canExportTemplate) {
      pushToast({ tone: 'warning', title: 'Permission Required', body: 'IMPORT.EXPORT permission is required to download templates.' });
      return;
    }
    try {
      const res = await fetchAuthenticatedBlob(
        `/api/master/import/template/${encodeURIComponent(key)}`,
        `${key}_Template.xlsx`
      );
      const a = document.createElement('a');
      a.href = res.blobUrl;
      a.download = res.filename;
      a.click();
      URL.revokeObjectURL(res.blobUrl);
      recordDownloadTransfer({
        category: 'TEMPLATE',
        fileFormat: 'XLSX',
        moduleName: key.toUpperCase(),
        fileName: res.filename,
        fileSizeBytes: res.bytes,
        status: 'COMPLETED',
      });
      pushToast({ tone: 'success', title: 'Template Downloaded', body: label });
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Template Download Failed', body: err instanceof Error ? err.message : 'Error' });
    }
  };

  const resetWizard = (keepModule = false) => {
    setWorkbookData(null);
    setSelectedSheet('');
    setHeaderRowIndex(0);
    setSheetData(null);
    setMapping({});
    setValidation(null);
    setExecResult(null);
    setFileError('');
    setSearchText('');
    setStatusFilter('ALL');
    setPage(1);
    setReviewTab('preview');
    setDryRun(false);
    if (!keepModule) {
      setSelectedKey('');
      setStep(1);
    } else {
      setStep(2);
    }
  };

  const applySheetParsing = useCallback(
    (wb: ParsedWorkbook, sheetName: string, forcedHeaderRow?: number) => {
      if (!activeModule) return;
      const tempParsed = extractSheetData(wb.workbook, sheetName, 0);
      const autoHeaderRow =
        forcedHeaderRow !== undefined
          ? forcedHeaderRow
          : detectHeaderRowIndex(tempParsed.rawRows, activeModule.fields);
      const parsed = extractSheetData(wb.workbook, sheetName, autoHeaderRow);
      setSelectedSheet(sheetName);
      setHeaderRowIndex(parsed.headerRowIndex);
      setSheetData(parsed);

      // Apply saved bank layout if available & headers match, otherwise auto-map
      let nextMap = autoMapColumns(activeModule.fields, parsed.headers);
      if (activeModule.key === 'bank_statement' && selectedBankCode) {
        const saved = loadBankColumnLayout(selectedBankCode, wb.extension);
        if (saved) {
          const validSaved: Record<string, string> = {};
          for (const [k, v] of Object.entries(saved)) {
            if (parsed.headers.includes(v)) validSaved[k] = v;
          }
          if (Object.keys(validSaved).length > 0) {
            nextMap = { ...nextMap, ...validSaved };
          }
        }
      }
      setMapping(nextMap);
      setValidation(null);
      setExecResult(null);
    },
    [activeModule, selectedBankCode]
  );

  const handleFileSelected = async (file: File) => {
    setFileError('');
    const err = validateImportFile(file);
    if (err) {
      setFileError(err);
      pushToast({ tone: 'warning', title: 'File Check Failed', body: err });
      return;
    }
    try {
      const parsedWb = await readImportWorkbook(file);
      setWorkbookData(parsedWb);
      if (activeModule) {
        const best = detectBestSheetAndHeader(parsedWb.workbook, parsedWb.sheetNames, activeModule.fields);
        applySheetParsing(parsedWb, best.sheetName || parsedWb.sheetNames[0] || '', best.headerRowIndex);
      } else {
        const firstSheet = parsedWb.sheetNames[0];
        if (firstSheet) {
          applySheetParsing(parsedWb, firstSheet);
        }
      }
      pushToast({ tone: 'success', title: 'File Ready', body: `${file.name} (${parsedWb.sheetNames.length} sheet${parsedWb.sheetNames.length === 1 ? '' : 's'})` });
    } catch (parseErr) {
      const msg = parseErr instanceof Error ? parseErr.message : 'Unable to read workbook';
      setFileError(msg);
      pushToast({ tone: 'danger', title: 'Parse Error', body: msg });
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleFileSelected(file);
  };

  const mappedCount = useMemo(() => {
    if (!activeModule) return 0;
    return activeModule.fields.filter((f) => Boolean(mapping[f])).length;
  }, [activeModule, mapping]);

  const missingRequired = useMemo(() => {
    if (!activeModule) return [];
    return activeModule.requiredFields.filter((f) => !mapping[f]);
  }, [activeModule, mapping]);

  const runPreflightValidation = useCallback(
    async (keysOverride?: Set<string>) => {
      if (!activeModule || !sheetData) return;
      setValidating(true);
      try {
        let keys = keysOverride ?? existingKeys;
        let parties = validPartyCodes;
        let items = validItemCodes;
        if (!keysOverride) {
          const ctx = await fetchPreflightContext(activeModule.key);
          keys = ctx.existingKeys;
          parties = ctx.validPartyCodes;
          items = ctx.validItemCodes;
          setExistingKeys(keys);
          setValidPartyCodes(parties);
          setValidItemCodes(items);
        }
        const result = validateImportRows({
          moduleKey: activeModule.key,
          rows: sheetData.rows,
          mapping,
          mode: importMode,
          existingKeys: keys,
          validPartyCodes: parties,
          validItemCodes: items,
        });
        setValidation(result);
        setPage(1);
        setReviewTab('validation');
      } finally {
        setValidating(false);
      }
    },
    [activeModule, sheetData, mapping, importMode, existingKeys, validPartyCodes, validItemCodes]
  );

  const handleContinueToReview = () => {
    if (!activeModule || !sheetData) return;
    if (isBankStatement && rememberBankLayout && workbookData && selectedBankCode) {
      saveBankColumnLayout(selectedBankCode, workbookData.extension, mapping);
    }
    setStep(4);
    setExecResult(null);
    void runPreflightValidation();
  };

  const handleRunImport = async () => {
    if (!activeModule || !sheetData || !workbookData) return;
    if (!canExecuteImport || !canImportModule(activeModule.key)) {
      pushToast({ tone: 'danger', title: 'Permission Denied', body: `You do not have permission to import ${activeModule.label}.` });
      return;
    }
    const runnableRows = validation
      ? sheetData.rows.filter((_, idx) => validation.rows[idx]?.status !== 'FAILED')
      : sheetData.rows;
    if (runnableRows.length === 0) {
      pushToast({ tone: 'warning', title: 'Nothing to Import', body: 'Resolve validation errors before importing.' });
      return;
    }

    // Maker/Checker Data Loader batch policy check (matching Desktop ImportController.java:1807-1838)
    if (!dryRun) {
      try {
        const subMod = activeModule.key.toUpperCase();
        const check = await apiRequest<{ requiresApproval?: boolean }>(
          `/api/maker-checker/loader/requires-approval?subModule=${encodeURIComponent(subMod)}&totalAmount=0`
        );
        if (check.data?.requiresApproval) {
          await apiRequest('/api/maker-checker/loader/stage', {
            method: 'POST',
            body: {
              subModule: subMod,
              fileName: workbookData.fileName,
              fileSha256: workbookData.sha256,
              totalAmount: 0,
              rowCount: runnableRows.length,
              summaryText: `${activeModule.label} batch import (${runnableRows.length} rows) from ${workbookData.fileName}`,
              payloadJson: JSON.stringify({ moduleKey: activeModule.key, mode: importMode, mapping, importNote, rows: runnableRows }),
              supersedesRequestId: null,
            },
          });
          setExecResult({
            total: runnableRows.length,
            imported: 0,
            updated: 0,
            staged: runnableRows.length,
            skipped: 0,
            failed: 0,
            dryRun: false,
            details: [{ sourceRows: `1-${runnableRows.length}`, reference: workbookData.fileName, status: 'STAGED', action: 'MAKER_CHECKER_BATCH', message: 'Staged for Checker approval in Maker/Checker Queue.' }],
            errors: [],
          });
          setReviewTab('results');
          setStatusFilter('STAGED');
          pushToast({ tone: 'warning', title: 'Batch Staged for Approval', body: `${runnableRows.length} rows sent to Maker/Checker Queue (${subMod}).` });
          return;
        }
      } catch {
        // Proceed to row-level execution; server HTTP 202 guards remain active
      }
    }

    const bankOption = bankOptions.find((b) => b.code === selectedBankCode) ?? null;
    setExecuting(true);
    setProgress({ current: 0, total: runnableRows.length, reference: 'Initializing…', detail: 'Preparing batch import transaction…' });

    try {
      const result = await executeImportBatch({
        moduleKey: activeModule.key,
        rows: runnableRows,
        mapping,
        mode: importMode,
        dryRun,
        sourceFileName: workbookData.fileName,
        sourceFingerprint: workbookData.sha256,
        workbookData,
        sourceSheet: selectedSheet,
        companyName: settingsState.companyName,
        importNote,
        bankAccount: bankOption,
        onProgress: (p) => setProgress(p),
      });
      setExecResult(result);
      setReviewTab('results');
      setPage(1);
      if (result.imported > 0 || result.updated > 0) {
        void qc.invalidateQueries();
      }
      if (result.failed > 0) setStatusFilter('FAILED');
      else if (result.staged > 0) setStatusFilter('STAGED');
      else setStatusFilter('ALL');
      pushToast({
        tone: result.failed > 0 ? 'danger' : result.staged > 0 ? 'warning' : 'success',
        title: dryRun ? 'Dry-Run Completed' : result.failed > 0 ? 'Import Finished with Errors' : result.staged > 0 ? 'Sent for Maker/Checker Approval' : 'Import Completed',
        body: `Created: ${result.imported} • Updated: ${result.updated} • Staged: ${result.staged} • Skipped: ${result.skipped} • Failed: ${result.failed}`,
      });
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Import Failed',
        body: err instanceof Error ? err.message : 'Unexpected server error during import.',
      });
    } finally {
      setExecuting(false);
    }
  };

  // Step 3 mapping table rows & columns
  const mappingRows = useMemo<MappingGridRow[]>(() => {
    if (!activeModule) return [];
    const reqSet = new Set(activeModule.requiredFields);
    const firstRow = sheetData?.rows[0] ?? {};
    return activeModule.fields.map((field) => {
      const chosen = mapping[field] ?? '';
      return {
        id: field,
        field,
        label: humanizeField(field),
        required: reqSet.has(field),
        dataType: fieldDataType(field),
        sample: chosen ? (firstRow[chosen] ?? '') : '',
      };
    });
  }, [activeModule, mapping, sheetData]);

  const mappingColumns = useMemo<ColumnDef<MappingGridRow>[]>(() => {
    const headers = sheetData?.headers ?? [];
    return [
      {
        accessorKey: 'label',
        header: 'ERP Field',
        cell: ({ row }) => (
          <div className="flex items-center gap-2">
            <span className="font-semibold erp-fg-primary">{row.original.label}</span>
            {row.original.required ? <StatusBadge status="REQUIRED" tone="danger" /> : null}
          </div>
        ),
      },
      {
        accessorKey: 'dataType',
        header: 'Type',
        cell: ({ row }) => <StatusBadge status={row.original.dataType.toUpperCase()} tone="info" />,
      },
      {
        id: 'mappedColumn',
        header: 'File Column',
        cell: ({ row }) => (
          <ErpSelect
            value={mapping[row.original.field] ?? ''}
            aria-label={`Map ${row.original.label}`}
            onChange={(e) => {
              const nextHeader = e.target.value;
              setMapping((prev) => ({ ...prev, [row.original.field]: nextHeader }));
              setValidation(null);
            }}
          >
            <option value="">-- Not Mapped --</option>
            {headers.map((h) => (
              <option key={h} value={h}>
                {h}
              </option>
            ))}
          </ErpSelect>
        ),
      },
      {
        accessorKey: 'sample',
        header: 'Sample Value (Row 1)',
        cell: ({ row }) => (
          <span className="erp-mono text-xs erp-fg-neutral">{row.original.sample || '—'}</span>
        ),
      },
    ];
  }, [sheetData, mapping]);

  // Step 4 Data Preview rows & columns
  const previewRows = useMemo<PreviewGridRow[]>(() => {
    if (!sheetData || !activeModule) return [];
    const q = searchText.trim().toLowerCase();
    return sheetData.rows
      .map((r, idx) => {
        const entry: PreviewGridRow = { id: idx + 1, _row: idx + 1 };
        for (const f of activeModule.fields) {
          const header = mapping[f];
          if (header) entry[f] = r[header] ?? '';
        }
        return entry;
      })
      .filter((entry) => {
        if (!q) return true;
        return Object.values(entry).some((v) => String(v).toLowerCase().includes(q));
      });
  }, [sheetData, activeModule, mapping, searchText]);

  const previewColumns = useMemo<ColumnDef<PreviewGridRow>[]>(() => {
    if (!activeModule) return [];
    const mappedFields = activeModule.fields.filter((f) => Boolean(mapping[f]));
    return [
      {
        accessorKey: '_row',
        header: 'Row',
        cell: ({ row }) => <span className="erp-mono font-semibold">{row.original._row}</span>,
      },
      ...mappedFields.map<ColumnDef<PreviewGridRow>>((f) => ({
        accessorKey: f,
        header: humanizeField(f),
        cell: ({ row }) => <span className="text-xs">{String(row.original[f] ?? '') || '—'}</span>,
      })),
    ];
  }, [activeModule, mapping]);

  // Step 4 Validation Results rows & columns
  const filteredValidationRows = useMemo<ValidationRow[]>(() => {
    const base = validation?.rows ?? [];
    const q = searchText.trim().toLowerCase();
    return base.filter((r) => {
      if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.reference.toLowerCase().includes(q) ||
        String(r.rowNumber).includes(q) ||
        r.status.toLowerCase().includes(q) ||
        r.message.toLowerCase().includes(q)
      );
    });
  }, [validation, searchText, statusFilter]);

  const validationColumns = useMemo<ColumnDef<ValidationRow>[]>(
    () => [
      {
        accessorKey: 'rowNumber',
        header: 'Row',
        cell: ({ row }) => <span className="erp-mono font-semibold">{row.original.rowNumber}</span>,
      },
      {
        accessorKey: 'reference',
        header: 'Reference No',
        cell: ({ row }) => <span className="erp-mono font-semibold erp-fg-primary">{row.original.reference}</span>,
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => (
          <StatusBadge
            status={row.original.status}
            tone={row.original.status === 'PASSED' ? 'success' : row.original.status === 'FAILED' ? 'danger' : 'warning'}
          />
        ),
      },
      {
        accessorKey: 'action',
        header: 'Action',
        cell: ({ row }) => <StatusBadge status={row.original.action} tone="info" />,
      },
      {
        accessorKey: 'message',
        header: 'Validation Details',
        cell: ({ row }) => <span className="text-xs">{row.original.message}</span>,
      },
    ],
    []
  );

  const filteredResultRows = useMemo<Array<ExecutionDetailRow & { id: number }>>(() => {
    const base = execResult?.details ?? [];
    const q = searchText.trim().toLowerCase();
    return base
      .map((r, idx) => ({ ...r, id: idx + 1 }))
      .filter((r) => {
        if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
        if (!q) return true;
        return (
          r.reference.toLowerCase().includes(q) ||
          r.sourceRows.toLowerCase().includes(q) ||
          r.status.toLowerCase().includes(q) ||
          r.action.toLowerCase().includes(q) ||
          r.message.toLowerCase().includes(q)
        );
      });
  }, [execResult, searchText, statusFilter]);

  const resultColumns = useMemo<ColumnDef<ExecutionDetailRow & { id: number }>[]>(
    () => [
      {
        accessorKey: 'sourceRows',
        header: 'Source Row(s)',
        cell: ({ row }) => <span className="erp-mono font-semibold">{row.original.sourceRows}</span>,
      },
      {
        accessorKey: 'reference',
        header: 'Reference No',
        cell: ({ row }) => <span className="erp-mono font-semibold erp-fg-primary">{row.original.reference}</span>,
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => (
          <StatusBadge
            status={row.original.status}
            tone={
              row.original.status === 'PASSED'
                ? 'success'
                : row.original.status === 'FAILED'
                  ? 'danger'
                  : 'warning'
            }
          />
        ),
      },
      {
        accessorKey: 'action',
        header: 'Action',
        cell: ({ row }) => <StatusBadge status={row.original.action} tone="info" />,
      },
      {
        accessorKey: 'message',
        header: 'Server Response / Details',
        cell: ({ row }) => <span className="text-xs">{row.original.message}</span>,
      },
    ],
    []
  );

  const activeRows = reviewTab === 'preview' ? previewRows : reviewTab === 'results' ? filteredResultRows : filteredValidationRows;
  const totalPages = Math.max(1, Math.ceil(activeRows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedPreview = previewRows.slice((safePage - 1) * pageSize, safePage * pageSize);
  const pagedValidation = filteredValidationRows.slice((safePage - 1) * pageSize, safePage * pageSize);
  const pagedResults = filteredResultRows.slice((safePage - 1) * pageSize, safePage * pageSize);

  const kpiItems = useMemo<KpiCardItem[]>(() => {
    const s = validation?.summary ?? { checked: 0, passed: 0, failed: 0, skipped: 0 };
    return [
      { id: 'checked', label: 'Checked', value: String(s.checked), icon: 'search', tone: 'info' },
      { id: 'passed', label: 'Passed', value: String(s.passed), icon: 'approve', tone: 'success' },
      { id: 'failed', label: 'Failed', value: String(s.failed), icon: 'reject', tone: 'danger' },
      { id: 'skipped', label: 'Skipped', value: String(s.skipped), icon: 'warning', tone: 'warning' },
    ];
  }, [validation]);

  const progressPct = progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0;

  return (
    <>
      <MasterCrudTemplate
        title="Data Import"
        subtitle="Import ERP master and transaction data from Excel or CSV workbooks"
        icon="import"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {activeModule ? <StatusBadge status={`${activeModule.label} Loader`} tone={activeModule.tone} icon={activeModule.icon} /> : null}
            <ErpButton roleVariant="secondary" size="sm" icon="view" onClick={() => setGuideOpen(true)}>
              Import Guide
            </ErpButton>
          </div>
        }
        toolbar={
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            {([
              [1, '1. Select Data', 'Choose what to import'],
              [2, '2. Upload File', 'Select your import file'],
              [3, '3. Map Columns', 'Match columns to ERP fields'],
              [4, '4. Review & Import', 'Validate and import data'],
            ] as const).map(([n, title, sub]) => (
              <div
                key={n}
                className={`imp-step-card ${step === n ? 'imp-step-active' : step > n ? 'imp-step-done' : ''}`.trim()}
              >
                <div className="flex items-center justify-between gap-2">
                  <strong className={step === n ? 'erp-fg-primary' : step > n ? 'erp-fg-success' : 'erp-fg-neutral'}>{title}</strong>
                  {step === n ? <StatusBadge status="ACTIVE" tone="primary" /> : step > n ? <StatusBadge status="DONE" tone="success" /> : null}
                </div>
                <div className="erp-fg-neutral mt-0.5">{sub}</div>
              </div>
            ))}
          </div>
        }
        content={
          step === 1 ? (
            <div className="space-y-4">
              <div className="erp-card p-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-bold">What would you like to import?</div>
                  <div className="text-xs erp-fg-neutral">Select a module below or download its official Excel template first.</div>
                </div>
                <div className="w-full sm:w-72">
                  <ErpInput
                    value={importNote}
                    onChange={(e) => setImportNote(e.target.value)}
                    placeholder="Optional import note (e.g. Opening migration)"
                    aria-label="Optional import note"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                {IMPORT_MODULES.map((m) => (
                  <div key={m.key} className="imp-choice-card">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className={`imp-choice-icon-well erp-tone-${m.tone}`}>
                          <ErpIcon name={m.icon} size={18} tone={m.tone} />
                        </div>
                        <StatusBadge status="TEMPLATE" tone="teal" />
                      </div>
                      <div className="text-sm font-bold">{m.label}</div>
                      <div className="text-xs erp-fg-neutral">{m.desc}</div>
                    </div>
                    <div className="flex gap-2">
                      <ErpButton
                        roleVariant="primary"
                        size="sm"
                        onClick={() => {
                          setSelectedKey(m.key);
                          setWorkbookData(null);
                          setSheetData(null);
                          setFileError('');
                          setValidation(null);
                          setExecResult(null);
                          setStep(2);
                        }}
                      >
                        Select
                      </ErpButton>
                      <ErpButton roleVariant="export" size="sm" icon="excel" onClick={() => void downloadTemplate(m.key, m.label)}>
                        Template
                      </ErpButton>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : step === 2 && activeModule ? (
            <div className="erp-card p-5 space-y-4">
              <div>
                <div className="text-sm font-bold">Upload Import File — {activeModule.label}</div>
                <div className="text-xs erp-fg-neutral">{activeModule.guidance}</div>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div
                  className={`lg:col-span-2 imp-drop-zone ${dragActive ? 'imp-drop-zone-active' : ''}`.trim()}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={handleDrop}
                >
                  <ErpIcon name="import" size={32} tone="primary" />
                  <div className="text-sm font-bold">Drag and drop your Excel or CSV file here</div>
                  <div className="text-xs erp-fg-neutral">or</div>
                  <ErpFileButton
                    accept=".xlsx,.xls,.csv,.pdf"
                    label={workbookData ? 'Replace File' : 'Browse File'}
                    icon="import"
                    roleVariant="primary"
                    size="md"
                    onFile={(file) => void handleFileSelected(file)}
                  />
                  <div className="text-xs erp-fg-neutral">
                    Supported formats: .xlsx, .xls, .csv (max 20 MB) • PDF bank statements require Desktop app
                  </div>
                </div>
                <div className="imp-selected-panel">
                  <div className="flex items-center gap-2">
                    <ErpIcon name="excel" size={22} tone="success" />
                    <div className="text-sm font-bold">Selected File</div>
                  </div>
                  {workbookData ? (
                    <div className="space-y-1 text-xs">
                      <StatusBadge status={workbookData.fileName} tone="success" />
                      <div className="erp-fg-neutral">
                        Size: {(workbookData.fileSizeBytes / 1024).toFixed(1)} KB • Rows: {sheetData?.rows.length ?? 0}
                      </div>
                    </div>
                  ) : (
                    <StatusBadge status="NO FILE SELECTED" tone="warning" />
                  )}
                  {workbookData && workbookData.sheetNames.length > 1 ? (
                    <FormField label="Worksheet" icon="layers" htmlFor="imp-sheet">
                      <ErpSelect
                        id="imp-sheet"
                        value={selectedSheet}
                        onChange={(e) => applySheetParsing(workbookData, e.target.value)}
                      >
                        {workbookData.sheetNames.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </ErpSelect>
                    </FormField>
                  ) : null}
                  {isBankStatement ? (
                    <FormField
                      label="Target Bank Account"
                      icon="bank"
                      htmlFor="imp-bank-account"
                      hint="Saved bank/format column layouts auto-apply in Step 3."
                    >
                      <ErpSelect
                        id="imp-bank-account"
                        value={selectedBankCode}
                        onChange={(e) => setSelectedBankCode(e.target.value)}
                      >
                        {bankOptions.length === 0 ? <option value="">Primary Bank Account</option> : null}
                        {bankOptions.map((b) => (
                          <option key={b.code} value={b.code}>
                            {b.bankName} — {b.accountNumber}
                          </option>
                        ))}
                      </ErpSelect>
                    </FormField>
                  ) : null}
                  <div className="flex flex-wrap gap-2 mt-auto">
                    <ErpFileButton accept=".xlsx,.xls,.csv,.pdf" label="Change File" roleVariant="secondary" onFile={(f) => void handleFileSelected(f)} />
                    <ErpButton roleVariant="export" size="sm" icon="excel" onClick={() => void downloadTemplate(activeModule.key, activeModule.label)}>
                      Official Template
                    </ErpButton>
                  </div>
                </div>
              </div>
              {fileError ? (
                <div className="erp-card p-3 erp-tone-warning text-xs font-semibold">{fileError}</div>
              ) : null}
              <div className="flex items-center justify-between pt-2">
                <ErpButton roleVariant="secondary" onClick={() => setStep(1)}>
                  Back
                </ErpButton>
                <ErpButton
                  roleVariant="primary"
                  disabled={!sheetData || sheetData.rows.length === 0}
                  onClick={() => setStep(3)}
                >
                  Continue to Map Columns
                </ErpButton>
              </div>
            </div>
          ) : step === 3 && activeModule && sheetData ? (
            <div className="erp-card p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-bold">Map Import Columns to ERP Fields — {activeModule.label}</div>
                  <div className="text-xs erp-fg-neutral">
                    File: {workbookData?.fileName} • Sheet: {selectedSheet} • {sheetData.rows.length} data row(s) detected
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge
                    status={`${mappedCount} of ${activeModule.fields.length} fields mapped`}
                    tone={missingRequired.length === 0 ? 'success' : 'warning'}
                  />
                  <ErpButton roleVariant="secondary" size="sm" onClick={() => setStep(2)}>
                    Back
                  </ErpButton>
                  <ErpButton
                    roleVariant="primary"
                    size="sm"
                    icon="refresh"
                    onClick={() => {
                      setMapping(autoMapColumns(activeModule.fields, sheetData.headers));
                      setValidation(null);
                      pushToast({ tone: 'info', title: 'Auto-Mapped', body: 'Matched columns using Jasvi alias rules.' });
                    }}
                  >
                    Auto Map
                  </ErpButton>
                  <ErpButton
                    roleVariant="secondary"
                    size="sm"
                    onClick={() => {
                      setMapping({});
                      setValidation(null);
                    }}
                  >
                    Reset Mapping
                  </ErpButton>
                  <ErpButton roleVariant="save" size="sm" onClick={handleContinueToReview}>
                    Continue to Review
                  </ErpButton>
                </div>
              </div>
              {isBankStatement && workbookData ? (
                <div className="erp-card p-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-56">
                    <span className="text-xs font-bold">Header Row:</span>
                    <ErpSelect
                      value={String(headerRowIndex)}
                      aria-label="Bank Statement Header Row"
                      onChange={(e) => applySheetParsing(workbookData, selectedSheet, Number(e.target.value))}
                    >
                      {sheetData.rawRows.slice(0, 20).map((r, idx) => (
                        <option key={idx} value={String(idx)}>
                          Row {idx + 1}: {r.slice(0, 4).filter(Boolean).join(' | ') || '(blank)'}
                        </option>
                      ))}
                    </ErpSelect>
                  </div>
                  <div className="flex items-center gap-3">
                    <StatusBadge status={workbookData.extension.replace('.', '').toUpperCase()} tone="info" />
                    <ErpToggleSwitch
                      id="imp-remember-layout"
                      checked={rememberBankLayout}
                      onChange={setRememberBankLayout}
                      label="Remember for this Bank & Format"
                      tone="primary"
                    />
                  </div>
                </div>
              ) : null}
              {missingRequired.length > 0 ? (
                <div className="erp-card p-2.5 erp-tone-warning text-xs">
                  Unmapped required field(s): <strong>{missingRequired.map(humanizeField).join(', ')}</strong> — validation will flag these rows until mapped.
                </div>
              ) : null}
              <ErpDataTable<MappingGridRow>
                data={mappingRows}
                columns={mappingColumns}
                hideCsvButton
                pageSize={activeModule.fields.length + 5}
                emptyMessage="No ERP fields available for this module."
              />
            </div>
          ) : step === 4 && activeModule && sheetData ? (
            <div className="space-y-3">
              <KpiCardRow items={kpiItems} />

              {execResult ? (
                <div className={execResult.dryRun ? 'erp-card p-5 erp-tone-info text-center space-y-2' : execResult.failed > 0 ? 'erp-card p-5 erp-tone-danger text-center space-y-2' : execResult.staged > 0 && execResult.imported === 0 && execResult.updated === 0 ? 'erp-card p-5 erp-tone-warning text-center space-y-2' : 'imp-completed-panel'}>
                  <div className="imp-completed-icon">{execResult.dryRun ? 'i' : execResult.failed > 0 ? '!' : '✓'}</div>
                  <div className={`text-base font-extrabold ${execResult.dryRun ? 'erp-fg-info' : execResult.failed > 0 ? 'erp-fg-danger' : execResult.staged > 0 && execResult.imported === 0 && execResult.updated === 0 ? 'erp-fg-warning' : 'erp-fg-success'}`}>
                    {execResult.dryRun
                      ? 'Dry-Run Validation Completed (Nothing Saved)'
                      : execResult.failed > 0
                        ? `Import Finished — ${execResult.failed} Failed`
                        : execResult.staged > 0 && execResult.imported === 0 && execResult.updated === 0
                          ? 'Sent for Maker/Checker Approval (Live Data Unchanged)'
                          : 'Import Completed Successfully'}
                  </div>
                  <div className="text-xs font-semibold">
                    Total: {execResult.total} • Created/Imported: {execResult.imported} • Updated: {execResult.updated} • Staged (Maker/Checker): {execResult.staged} • Skipped: {execResult.skipped} • Failed: {execResult.failed}
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    <ErpButton
                      roleVariant="primary"
                      size="sm"
                      icon="view"
                      onClick={() => {
                        window.location.hash = `#${activeModule.targetView}`;
                      }}
                    >
                      View Imported Records
                    </ErpButton>
                    <ErpButton
                      roleVariant="export"
                      size="sm"
                      icon="excel"
                      onClick={() => {
                        const file = downloadImportResultReport(activeModule.label, execResult);
                        pushToast({ tone: 'success', title: 'Report Downloaded', body: file });
                      }}
                    >
                      Download Result Report
                    </ErpButton>
                    <ErpButton roleVariant="secondary" size="sm" onClick={() => resetWizard(true)}>
                      Start Another Import
                    </ErpButton>
                    <ErpButton roleVariant="secondary" size="sm" onClick={() => resetWizard(false)}>
                      Close Import
                    </ErpButton>
                  </div>
                </div>
              ) : null}

              <div className="erp-card p-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <ErpButton roleVariant="secondary" size="sm" onClick={() => setStep(3)}>
                    Back
                  </ErpButton>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold erp-fg-neutral">Existing records:</span>
                    <ErpSelect
                      value={importMode}
                      aria-label="Existing records mode"
                      onChange={(e) => {
                        const nextMode = e.target.value as ImportMode;
                        setImportMode(nextMode);
                        if (sheetData) {
                          setValidation(
                            validateImportRows({
                              moduleKey: activeModule.key,
                              rows: sheetData.rows,
                              mapping,
                              mode: nextMode,
                              existingKeys,
                              validPartyCodes,
                              validItemCodes,
                            })
                          );
                        }
                      }}
                    >
                      {IMPORT_MODE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </ErpSelect>
                  </div>
                  <ErpToggleSwitch
                    id="imp-dry-run"
                    checked={dryRun}
                    onChange={setDryRun}
                    label="Validate only (do not save)"
                    tone="warning"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <ErpButton
                    roleVariant="secondary"
                    size="sm"
                    icon="refresh"
                    disabled={validating || executing}
                    onClick={() => void runPreflightValidation()}
                  >
                    {validating ? 'Validating…' : 'Run Pre-Validation'}
                  </ErpButton>
                  <ErpButton
                    roleVariant="save"
                    size="sm"
                    icon="import"
                    disabled={!validation || executing || (validation.summary.passed + validation.summary.skipped === 0)}
                    onClick={() => void handleRunImport()}
                  >
                    {dryRun ? 'Run Dry-Run Check' : 'Import Records'}
                  </ErpButton>
                </div>
              </div>

              <div className="erp-card p-3 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2" role="tablist">
                    <ErpPillTab
                      active={reviewTab === 'preview'}
                      tone="info"
                      icon="view"
                      onClick={() => {
                        setReviewTab('preview');
                        setPage(1);
                      }}
                    >
                      Data Preview ({previewRows.length})
                    </ErpPillTab>
                    <ErpPillTab
                      active={reviewTab === 'validation'}
                      tone={validation && validation.summary.failed > 0 ? 'danger' : 'success'}
                      icon="approve"
                      onClick={() => {
                        setReviewTab('validation');
                        setPage(1);
                      }}
                    >
                      Validation Results ({filteredValidationRows.length})
                    </ErpPillTab>
                    {execResult ? (
                      <ErpPillTab
                        active={reviewTab === 'results'}
                        tone={execResult.failed > 0 ? 'danger' : execResult.staged > 0 ? 'warning' : 'success'}
                        icon="save"
                        onClick={() => {
                          setReviewTab('results');
                          setPage(1);
                        }}
                      >
                        Execution Results ({filteredResultRows.length})
                      </ErpPillTab>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="w-64">
                      <ErpInput
                        value={searchText}
                        onChange={(e) => {
                          setSearchText(e.target.value);
                          setPage(1);
                        }}
                        placeholder="Search Reference No, Row, Status, or Error…"
                        aria-label="Search preview or validation rows"
                      />
                    </div>
                    {reviewTab !== 'preview' ? (
                      <ErpSelect
                        value={statusFilter}
                        aria-label="Filter by status"
                        onChange={(e) => {
                          setStatusFilter(e.target.value as StatusFilter);
                          setPage(1);
                        }}
                      >
                        <option value="ALL">All Statuses</option>
                        <option value="PASSED">Passed</option>
                        {reviewTab === 'results' ? <option value="STAGED">Staged (Maker/Checker)</option> : null}
                        <option value="FAILED">Failed</option>
                        <option value="SKIPPED">Skipped</option>
                      </ErpSelect>
                    ) : null}
                  </div>
                </div>

                {reviewTab === 'preview' ? (
                  <ErpDataTable<PreviewGridRow>
                    data={pagedPreview}
                    columns={previewColumns}
                    page={safePage}
                    pageSize={pageSize}
                    pageSizeOptions={PAGE_SIZE_OPTIONS}
                    totalRows={previewRows.length}
                    onPageChange={setPage}
                    onPageSizeChange={(next) => {
                      setPageSize(next);
                      setPage(1);
                    }}
                    hideCsvButton
                    emptyMessage="No mapped preview rows match your search."
                  />
                ) : reviewTab === 'results' ? (
                  <ErpDataTable<ExecutionDetailRow & { id: number }>
                    data={pagedResults}
                    columns={resultColumns}
                    page={safePage}
                    pageSize={pageSize}
                    pageSizeOptions={PAGE_SIZE_OPTIONS}
                    totalRows={filteredResultRows.length}
                    onPageChange={setPage}
                    onPageSizeChange={(next) => {
                      setPageSize(next);
                      setPage(1);
                    }}
                    hideCsvButton
                    emptyMessage="No execution results match your filter."
                  />
                ) : (
                  <ErpDataTable<ValidationRow>
                    data={pagedValidation}
                    columns={validationColumns}
                    page={safePage}
                    pageSize={pageSize}
                    pageSizeOptions={PAGE_SIZE_OPTIONS}
                    totalRows={filteredValidationRows.length}
                    onPageChange={setPage}
                    onPageSizeChange={(next) => {
                      setPageSize(next);
                      setPage(1);
                    }}
                    hideCsvButton
                    emptyMessage="Run Pre-Validation to inspect row-level checks."
                  />
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs erp-fg-neutral pt-1">
                  <span>
                    {workbookData?.fileName} • {sheetData.rows.length} row(s) • {mappedCount}/{activeModule.fields.length} fields mapped
                  </span>
                  <span>
                    {validation
                      ? validation.summary.failed > 0
                        ? `${validation.summary.failed} row(s) failed validation — only valid rows will be imported`
                        : 'All checks green — ready for import'
                      : 'Ready for validation'}
                  </span>
                </div>
              </div>
            </div>
          ) : null
        }
      />

      {/* Modal Import Guard Shield (locks navigation while importing) */}
      <ModalFrame
        open={executing}
        title="Importing Data into Financial Ledger"
        subtitle={progress.detail || 'Processing batch transaction…'}
        icon="import"
        size="sm"
        onClose={() => {
          // Intentionally blocked while active import runs
        }}
      >
        <div className="imp-shield-body">
          <div className="imp-shield-spinner" aria-hidden="true" />
          <div className="text-sm font-bold">{progress.reference || 'Initializing…'}</div>
          <div className="w-full space-y-1.5">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span>
                Booking {progress.current} of {progress.total} records
              </span>
              <span className="erp-mono erp-fg-primary">{progressPct}%</span>
            </div>
            <ErpProgressBar value={progressPct} max={100} tone="primary" label="Import progress" />
          </div>
          <div className="imp-shield-notice">
            <ErpIcon name="lock" size={16} tone="warning" />
            <span>Navigation is temporarily locked. Please do not close or leave this screen until import completes safely.</span>
          </div>
        </div>
      </ModalFrame>

      {/* Operational Guide Modal */}
      <ModalFrame
        open={guideOpen}
        title="Data Import & Migration Guide"
        subtitle="Supported modules, required fields, and duplicate protection rules"
        icon="import"
        size="lg"
        onClose={() => setGuideOpen(false)}
        footer={
          <ErpButton roleVariant="primary" size="sm" onClick={() => setGuideOpen(false)}>
            Close Guide
          </ErpButton>
        }
      >
        <div className="space-y-2.5 text-xs">
          {IMPORT_MODULES.map((m) => (
            <div key={m.key} className="erp-card p-3 space-y-1">
              <div className="flex items-center gap-2 font-bold">
                <ErpIcon name={m.icon} size={15} tone={m.tone} />
                <span>{m.label}</span>
              </div>
              <div className="erp-fg-neutral">{m.guidance}</div>
              <div>
                <strong>Required:</strong> {m.requiredFields.map(humanizeField).join(', ')}
              </div>
            </div>
          ))}
        </div>
      </ModalFrame>
    </>
  );
}
