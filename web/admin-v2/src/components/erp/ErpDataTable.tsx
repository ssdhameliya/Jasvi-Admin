import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type RowSelectionState,
  type VisibilityState,
} from '@tanstack/react-table';
import { Columns3, Download } from 'lucide-react';
import { computeDynamicColumnWidths, isActionColumn, type DynamicColumnInput } from '../../core/ui/dynamicTableLayout';
import { getIconEntry } from '../../core/ui/iconRegistry';
import { resolveTableHeaderIcon } from '../../core/ui/tableHeaderIcons';
import { ErpButton } from './ErpControls';
import { Classy3DEmptyState, Classy3DTableSkeleton } from './Classy3DLoading';

export interface ErpColumnMeta {
  widthPercent?: number;
  align?: 'left' | 'right' | 'center';
}

export interface ErpDataTableProps<TData extends { id: string | number }> {
  data: readonly TData[];
  columns: readonly ColumnDef<TData>[];
  selectable?: boolean;
  toolbarLeft?: ReactNode;
  toolbarRight?: ReactNode;
  footerTotals?: Record<string, ReactNode>;
  page?: number;
  pageSize?: number;
  pageSizeOptions?: readonly number[];
  onPageSizeChange?: (nextSize: number) => void;
  totalRows?: number;
  onPageChange?: (nextPage: number) => void;
  onExportCsv?: () => void;
  hideCsvButton?: boolean;
  onRowClick?: (row: TData) => void;
  highlightedRowId?: string | number | null;
  emptyMessage?: string;
  isLoading?: boolean;
  unitLabel?: string;
}

export function ErpDataTable<TData extends { id: string | number }>({
  data,
  columns,
  selectable = false,
  toolbarLeft,
  toolbarRight,
  footerTotals,
  page = 1,
  pageSize = 25,
  pageSizeOptions,
  onPageSizeChange,
  totalRows,
  onPageChange,
  onExportCsv,
  hideCsvButton = false,
  onRowClick,
  highlightedRowId,
  emptyMessage = 'No records match the current filters.',
  isLoading = false,
  unitLabel = 'records',
}: ErpDataTableProps<TData>) {
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});
  const [showColPicker, setShowColPicker] = useState(false);
  const [colPickerPos, setColPickerPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const colBtnRef = useRef<HTMLDivElement | null>(null);
  const colPopRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const tbodyRef = useRef<HTMLTableSectionElement | null>(null);
  const [viewportWidth, setViewportWidth] = useState<number>(0);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => {
      const next = Math.floor(el.clientWidth);
      if (next > 0) {
        setViewportWidth((prev) => (Math.abs(prev - next) >= 2 ? next : prev));
      }
    };
    update();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update);
      return () => window.removeEventListener('resize', update);
    }
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!showColPicker) return;
    const onDocClick = (e: MouseEvent) => {
      const t = e.target as Node;
      if (colBtnRef.current?.contains(t) || colPopRef.current?.contains(t)) return;
      setShowColPicker(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowColPicker(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [showColPicker]);

  useEffect(() => {
    if (highlightedRowId === undefined || highlightedRowId === null) return;
    const rowEl = tbodyRef.current?.querySelector(`[data-row-id="${CSS.escape(String(highlightedRowId))}"]`);
    if (rowEl instanceof HTMLElement) {
      rowEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [highlightedRowId, data]);

  const tableColumns = useMemo<ColumnDef<TData>[]>(() => {
    if (!selectable) return [...columns];
    const selectCol: ColumnDef<TData> = {
      id: '__select',
      header: ({ table }) => (
        <input
          type="checkbox"
          aria-label="Select all rows"
          checked={table.getIsAllRowsSelected()}
          onChange={table.getToggleAllRowsSelectedHandler()}
        />
      ),
      cell: ({ row }) => (
        <input
          type="checkbox"
          aria-label={`Select row ${row.id}`}
          checked={row.getIsSelected()}
          onChange={row.getToggleSelectedHandler()}
        />
      ),
      meta: { widthPercent: 4, align: 'center' } satisfies ErpColumnMeta,
    };
    return [selectCol, ...columns];
  }, [columns, selectable]);

  const tableData = useMemo(() => [...data], [data]);

  const table = useReactTable({
    data: tableData,
    columns: tableColumns,
    state: { rowSelection, columnVisibility },
    onRowSelectionChange: setRowSelection,
    onColumnVisibilityChange: setColumnVisibility,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (row) => String(row.id),
  });

  const total = totalRows ?? data.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const rangeStart = total === 0 || data.length === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = total === 0 || data.length === 0 ? 0 : Math.min(total, rangeStart + data.length - 1);
  const selectedCount = Object.values(rowSelection).filter(Boolean).length;
  const visibleCols = table.getVisibleLeafColumns();
  const dynamicInputs: DynamicColumnInput[] = visibleCols.map((col) => {
    const meta = col.columnDef.meta as ErpColumnMeta | undefined;
    return {
      id: col.id,
      header: typeof col.columnDef.header === 'string' ? col.columnDef.header : col.id,
      weightHint: meta?.widthPercent,
    };
  });
  const dynamicLayout = viewportWidth > 0 ? computeDynamicColumnWidths(dynamicInputs, viewportWidth) : null;

  return (
    <div className="erp-table-card">
      <div className="erp-table-toolbar">
        <div className="erp-table-toolbar-group">
          {toolbarLeft}
          {selectedCount > 0 ? <span className="erp-badge erp-tone-primary">{selectedCount} selected</span> : null}
        </div>
        <div className="erp-table-toolbar-right">
          {toolbarRight}
          {onExportCsv && !hideCsvButton ? (
            <ErpButton roleVariant="export" size="sm" onClick={onExportCsv}>
              <Download size={13} /> CSV
            </ErpButton>
          ) : null}
          <div ref={colBtnRef}>
            <ErpButton
              roleVariant="secondary"
              size="sm"
              onClick={() => {
                if (!showColPicker && colBtnRef.current) {
                  const rect = colBtnRef.current.getBoundingClientRect();
                  const w = 232;
                  const left = Math.max(8, Math.min(rect.right - w, window.innerWidth - w - 8));
                  const top = Math.min(rect.bottom + 4, window.innerHeight - 240);
                  setColPickerPos({ top, left });
                }
                setShowColPicker((p) => !p);
              }}
            >
              <Columns3 size={13} /> Columns
            </ErpButton>
          </div>
          {showColPicker && typeof document !== 'undefined'
            ? createPortal(
                <div
                  ref={colPopRef}
                  className="erp-action-menu-popover"
                  style={{ top: colPickerPos.top, left: colPickerPos.left }}
                >
                  {table
                    .getAllLeafColumns()
                    .filter((col) => col.id !== '__select')
                    .map((col) => (
                      <label key={col.id} className="erp-action-menu-item erp-col-picker-item">
                        <input type="checkbox" checked={col.getIsVisible()} onChange={col.getToggleVisibilityHandler()} />
                        <span>{typeof col.columnDef.header === 'string' ? col.columnDef.header : col.id}</span>
                      </label>
                    ))}
                </div>,
                document.body
              )
            : null}
        </div>
      </div>

      <div ref={scrollRef} className="erp-table-scroll">
        {isLoading && table.getRowModel().rows.length > 0 ? <div className="erp-table-refresh-bar" aria-hidden="true" /> : null}
        <table
          className={`erp-table${dynamicLayout ? ' erp-table-dynamic' : ''}`}
          style={dynamicLayout?.requiresScroll ? { width: `${dynamicLayout.totalWidth}px`, minWidth: '100%' } : undefined}
        >
          <colgroup>
            {visibleCols.map((col, idx) => {
              const px = dynamicLayout?.widths[idx];
              const meta = col.columnDef.meta as ErpColumnMeta | undefined;
              const style = px !== undefined
                ? { width: `${px}px` }
                : meta?.widthPercent
                  ? { width: `${meta.widthPercent}%` }
                  : undefined;
              return <col key={col.id} style={style} />;
            })}
          </colgroup>
          <thead>
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id}>
                {hg.headers.map((header) => {
                  const meta = header.column.columnDef.meta as ErpColumnMeta | undefined;
                  const headerLabel = typeof header.column.columnDef.header === 'string' ? header.column.columnDef.header : header.column.id;
                  const isAct = isActionColumn(header.column.id, headerLabel);
                  const alignClass = [
                    meta?.align === 'right' ? 'erp-table-align-right' : meta?.align === 'center' ? 'erp-table-align-center' : '',
                    isAct ? 'erp-table-col-actions' : '',
                  ].filter(Boolean).join(' ');
                  const innerAlignClass = meta?.align === 'right' ? 'erp-th-inner-right' : meta?.align === 'center' ? 'erp-th-inner-center' : '';
                  const iconKey = header.isPlaceholder ? null : resolveTableHeaderIcon(header.column.id, headerLabel);
                  const iconEntry = iconKey ? getIconEntry(iconKey) : null;
                  const HeaderIcon = iconEntry?.icon;
                  return (
                    <th key={header.id} className={alignClass} title={headerLabel}>
                      {header.isPlaceholder ? null : iconEntry && HeaderIcon ? (
                        <span className={`erp-th-inner ${innerAlignClass} erp-fg-${iconEntry.tone}`.trim()}>
                          <HeaderIcon size={13} className="erp-th-icon" aria-hidden="true" />
                          <span className="erp-th-label">{flexRender(header.column.columnDef.header, header.getContext())}</span>
                        </span>
                      ) : (
                        flexRender(header.column.columnDef.header, header.getContext())
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody ref={tbodyRef}>
            {isLoading && table.getRowModel().rows.length === 0 ? (
              <tr>
                <td colSpan={table.getVisibleLeafColumns().length} className="erp-table-align-center">
                  <Classy3DTableSkeleton />
                </td>
              </tr>
            ) : table.getRowModel().rows.length === 0 ? (
              <tr>
                <td colSpan={table.getVisibleLeafColumns().length} className="erp-table-align-center">
                  <Classy3DEmptyState message={emptyMessage} />
                </td>
              </tr>
            ) : (
              table.getRowModel().rows.map((row) => (
                <tr
                  key={row.id}
                  data-row-id={row.id}
                  tabIndex={onRowClick ? 0 : undefined}
                  className={[
                    highlightedRowId !== undefined && highlightedRowId !== null && String(row.id) === String(highlightedRowId) ? 'erp-linked-highlight' : '',
                    onRowClick ? 'erp-row-clickable' : '',
                  ].filter(Boolean).join(' ') || undefined}
                  onClick={
                    onRowClick
                      ? (e) => {
                          const target = e.target as HTMLElement | null;
                          if (target?.closest('button, a, input, select, textarea, label, [role="menu"], [role="menuitem"]')) return;
                          onRowClick(row.original);
                        }
                      : undefined
                  }
                  onKeyDown={
                    onRowClick
                      ? (e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            const target = e.target as HTMLElement | null;
                            if (target?.closest('button, a, input, select, textarea, label, [role="menu"], [role="menuitem"]')) return;
                            e.preventDefault();
                            onRowClick(row.original);
                          }
                        }
                      : undefined
                  }
                >
                  {row.getVisibleCells().map((cell) => {
                    const meta = cell.column.columnDef.meta as ErpColumnMeta | undefined;
                    const headerLabel = typeof cell.column.columnDef.header === 'string' ? cell.column.columnDef.header : cell.column.id;
                    const isAct = isActionColumn(cell.column.id, headerLabel);
                    const alignClass = [
                      meta?.align === 'right' ? 'erp-table-align-right' : meta?.align === 'center' ? 'erp-table-align-center' : '',
                      isAct ? 'erp-table-col-actions' : '',
                    ].filter(Boolean).join(' ');
                    const rawVal = cell.getValue();
                    const cellTitle = !isAct && (typeof rawVal === 'string' || typeof rawVal === 'number') ? String(rawVal) : undefined;
                    return (
                      <td key={cell.id} className={alignClass} title={cellTitle}>
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    );
                  })}
                </tr>
              ))
            )}
          </tbody>
          {footerTotals ? (
            <tfoot>
              <tr>
                {table.getVisibleLeafColumns().map((col) => {
                  const meta = col.columnDef.meta as ErpColumnMeta | undefined;
                  const alignClass =
                    meta?.align === 'right'
                      ? 'erp-table-align-right'
                      : meta?.align === 'center'
                        ? 'erp-table-align-center'
                        : '';
                  return (
                    <td key={col.id} className={alignClass}>
                      {footerTotals[col.id] ?? null}
                    </td>
                  );
                })}
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>

      <div className="erp-table-pagination">
        <span>
          {total === 0 || data.length === 0 ? (
            <>Showing <strong>0</strong> to <strong>0</strong> of <strong>0</strong> {unitLabel}</>
          ) : (
            <>Showing <strong>{rangeStart}</strong> to <strong>{rangeEnd}</strong> of <strong>{total}</strong> {unitLabel}</>
          )}
        </span>
        <div className="erp-table-page-controls">
          {pageSizeOptions && onPageSizeChange ? (
            <select
              className="erp-select"
              aria-label="Rows per page"
              value={String(pageSize)}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
            >
              {pageSizeOptions.map((sz) => (
                <option key={sz} value={String(sz)}>{sz} / page</option>
              ))}
            </select>
          ) : null}
          <ErpButton roleVariant="secondary" size="sm" disabled={page <= 1} onClick={() => onPageChange?.(1)}>
            First
          </ErpButton>
          <ErpButton roleVariant="secondary" size="sm" disabled={page <= 1} onClick={() => onPageChange?.(page - 1)}>
            Prev
          </ErpButton>
          <span>
            Page <strong>{page}</strong> / {totalPages}
          </span>
          <ErpButton roleVariant="secondary" size="sm" disabled={page >= totalPages} onClick={() => onPageChange?.(page + 1)}>
            Next
          </ErpButton>
          <ErpButton roleVariant="secondary" size="sm" disabled={page >= totalPages} onClick={() => onPageChange?.(totalPages)}>
            Last
          </ErpButton>
        </div>
      </div>
    </div>
  );
}
