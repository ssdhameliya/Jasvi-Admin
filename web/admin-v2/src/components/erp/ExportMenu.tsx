import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import { ActionMenu, type ActionMenuItem } from './ActionMenu';

/**
 * Single Unified 4-Option Export Menu across ALL registers and masters:
 * 1. Export Excel (All Filtered)
 * 2. Export PDF (All Filtered)
 * 3. Print Register
 * 4. Downloads & Transfer Center
 */
export function ExportMenu({
  label = 'Export',
  disabled = false,
  exporting = false,
  onExportExcel,
  onExportPdf,
  onPrint,
}: {
  label?: string;
  disabled?: boolean;
  exporting?: boolean;
  onExportExcel?: () => void;
  onExportPdf?: () => void;
  onPrint?: () => void;
}) {
  const { openDeepLink } = useDeepLink();

  const items: ActionMenuItem[] = [
    ...(onExportExcel
      ? [{ id: 'excel', label: exporting ? 'Exporting Excel...' : 'Export Excel (All Filtered)', icon: 'excel' as const, disabled: disabled || exporting, onSelect: onExportExcel }]
      : []),
    ...(onExportPdf
      ? [{ id: 'pdf', label: exporting ? 'Generating PDF...' : 'Export PDF (All Filtered)', icon: 'pdf' as const, disabled: disabled || exporting, onSelect: onExportPdf }]
      : []),
    { id: 'print', label: 'Print Register', icon: 'print', disabled, onSelect: onPrint ?? (() => window.print()) },
    { id: 'downloads', label: 'Downloads & Transfer Center', icon: 'export', dividerBefore: true, onSelect: () => { openDeepLink({ moduleKey: 'DOWNLOAD', reference: '', source: 'Export Menu' }); } },
  ];

  return <ActionMenu label={label} items={items} />;
}
