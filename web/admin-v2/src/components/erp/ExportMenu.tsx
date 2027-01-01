import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import { ActionMenu, type ActionMenuItem } from './ActionMenu';

/**
 * Single Unified Export Menu across ALL registers and masters:
 * 1. Export Excel (All Filtered)  — real .xlsx workbook
 * 2. Export CSV (All Filtered)    — formula-safe .csv
 * 3. Export PDF (All Filtered)    — Desktop-parity branded executive PDF
 * 4. Print Register
 * 5. Downloads & Transfer Center
 */
export function ExportMenu({
  label = 'Export',
  disabled = false,
  exporting = false,
  onExportExcel,
  onExportCsv,
  onExportPdf,
  onPrint,
}: {
  label?: string;
  disabled?: boolean;
  exporting?: boolean;
  onExportExcel?: () => void;
  onExportCsv?: () => void;
  onExportPdf?: () => void;
  onPrint?: () => void;
}) {
  const { openDeepLink } = useDeepLink();

  const items: ActionMenuItem[] = [
    ...(onExportExcel
      ? [{ id: 'excel', label: exporting ? 'Exporting Excel...' : 'Export Excel (All Filtered)', icon: 'excel' as const, disabled: disabled || exporting, onSelect: onExportExcel }]
      : []),
    ...(onExportCsv
      ? [{ id: 'csv', label: exporting ? 'Exporting CSV...' : 'Export CSV (All Filtered)', icon: 'ledger' as const, disabled: disabled || exporting, onSelect: onExportCsv }]
      : []),
    ...(onExportPdf
      ? [{ id: 'pdf', label: exporting ? 'Generating PDF...' : 'Export PDF (All Filtered)', icon: 'pdf' as const, disabled: disabled || exporting, onSelect: onExportPdf }]
      : []),
    { id: 'print', label: 'Print Register', icon: 'print', disabled, onSelect: onPrint ?? (() => window.print()) },
    { id: 'downloads', label: 'Downloads & Transfer Center', icon: 'export', dividerBefore: true, onSelect: () => { openDeepLink({ moduleKey: 'DOWNLOAD', reference: '', source: 'Export Menu' }); } },
  ];

  return <ActionMenu label={label} items={items} />;
}
