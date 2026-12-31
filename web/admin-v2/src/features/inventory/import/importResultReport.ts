import * as XLSX from 'xlsx';
import { recordDownloadTransfer } from '../../../core/export/exportRegister';
import type { ExecutionResult } from './importExecutor';

export function downloadImportResultReport(moduleName: string, result: ExecutionResult): string {
  const safeModule = moduleName.replace(/[^A-Za-z0-9]+/g, '_');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const filename = `Import_Result_${safeModule}_${stamp}.xlsx`;

  const summaryRows: Array<Array<string | number>> = [
    ['Jasvi ERP — Data Import Result Report'],
    ['Module', moduleName],
    ['Mode', result.dryRun ? 'Dry-Run (Validation Only)' : 'Live Import'],
    ['Generated At', new Date().toLocaleString()],
    [],
    ['Metric', 'Count'],
    ['Total Processed', result.total],
    ['Created / Imported', result.imported],
    ['Updated', result.updated],
    ['Staged (Maker/Checker)', result.staged],
    ['Skipped', result.skipped],
    ['Failed', result.failed],
  ];

  const detailHeaders = ['Source Row(s)', 'Reference', 'Status', 'Action', 'Message'];
  const detailRows = result.details.map((d) => [d.sourceRows, d.reference, d.status, d.action, d.message]);

  const wb = XLSX.utils.book_new();
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary');

  const wsDetails = XLSX.utils.aoa_to_sheet([detailHeaders, ...detailRows]);
  XLSX.utils.book_append_sheet(wb, wsDetails, 'Import Results');

  const bytes = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  const blob = new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);

  recordDownloadTransfer({
    category: 'EXPORT',
    fileFormat: 'XLSX',
    moduleName: `IMPORT_${safeModule.toUpperCase()}`,
    fileName: filename,
    fileSizeBytes: bytes.byteLength,
    status: 'COMPLETED',
  });
  return filename;
}
