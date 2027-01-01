import {
  Children,
  Fragment,
  isValidElement,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

export interface SelectOptionItem {
  value: string;
  label: string;
  disabled?: boolean;
  group?: string;
}

function nodeToText(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(nodeToText).join('');
  if (isValidElement<{ children?: ReactNode }>(node)) return nodeToText(node.props.children);
  return '';
}

// eslint-disable-next-line react-refresh/only-export-components
export function extractSelectOptions(children: ReactNode, group?: string): SelectOptionItem[] {
  const out: SelectOptionItem[] = [];
  Children.forEach(children, (child) => {
    if (!isValidElement<Record<string, unknown>>(child)) return;
    if (child.type === Fragment) {
      out.push(...extractSelectOptions(child.props.children as ReactNode, group));
      return;
    }
    if (child.type === 'optgroup') {
      const grpLabel = String(child.props.label ?? '');
      out.push(...extractSelectOptions(child.props.children as ReactNode, grpLabel));
      return;
    }
    if (child.type === 'option') {
      const label = nodeToText(child.props.children as ReactNode).trim();
      const rawVal = child.props.value;
      const value = rawVal !== undefined && rawVal !== null ? String(rawVal) : label;
      out.push({
        value,
        label: label || value,
        disabled: Boolean(child.props.disabled),
        group,
      });
    }
  });
  return out;
}

/** Case-insensitive substring matcher mirroring Jasvi-Desktop SearchableComboBoxHelper.java. */
// eslint-disable-next-line react-refresh/only-export-components
export function filterSelectOptions(options: readonly SelectOptionItem[], query: string): SelectOptionItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...options];
  return options.filter((o) => `${o.label} ${o.value} ${o.group ?? ''}`.toLowerCase().includes(q));
}

export function SearchableSelect({
  className = '',
  children,
  value,
  defaultValue,
  onChange,
  disabled,
  id,
  name,
  required,
  'aria-label': ariaLabel,
  title,
}: SelectHTMLAttributes<HTMLSelectElement>) {
  const options = useMemo(() => extractSelectOptions(children), [children]);
  const isControlled = value !== undefined;
  const [internalValue, setInternalValue] = useState<string>(() =>
    defaultValue !== undefined ? String(defaultValue) : (options[0]?.value ?? '')
  );
  const currentValue = isControlled ? String(value ?? '') : internalValue;

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number; flipUp: boolean }>({
    top: 0,
    left: 0,
    width: 220,
    flipUp: false,
  });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const filtered = useMemo(() => filterSelectOptions(options, query), [options, query]);
  const selectedOpt = options.find((o) => o.value === currentValue);
  const displayLabel = selectedOpt?.label ?? (currentValue || options[0]?.label || 'Select...');
  const isPlaceholder = !selectedOpt || selectedOpt.value === '';

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const flipUp = spaceBelow < 260 && rect.top > 240;
    const minW = Math.max(rect.width, 200);
    const maxLeft = Math.max(8, window.innerWidth - minW - 8);
    setCoords({
      top: flipUp ? Math.max(8, rect.top - 4) : Math.min(window.innerHeight - 40, rect.bottom + 4),
      left: Math.min(Math.max(8, rect.left), maxLeft),
      width: Math.min(minW, window.innerWidth - 16),
      flipUp,
    });
  }, []);

  const openPopover = useCallback(() => {
    if (disabled) return;
    updatePosition();
    setQuery('');
    const idx = options.findIndex((o) => o.value === currentValue);
    setActiveIdx(idx >= 0 ? idx : 0);
    setOpen(true);
  }, [disabled, updatePosition, options, currentValue]);

  const closePopover = useCallback(() => {
    setOpen(false);
    setQuery('');
  }, []);

  const commitOption = useCallback(
    (opt: SelectOptionItem) => {
      if (opt.disabled) return;
      if (!isControlled) setInternalValue(opt.value);
      if (onChange) {
        const syntheticTarget = { value: opt.value, name: name ?? '', id: id ?? '' };
        const evt = {
          target: syntheticTarget,
          currentTarget: syntheticTarget,
          preventDefault: () => undefined,
          stopPropagation: () => undefined,
        } as unknown as ChangeEvent<HTMLSelectElement>;
        onChange(evt);
      }
      closePopover();
    },
    [isControlled, onChange, name, id, closePopover]
  );

  useEffect(() => {
    if (!open) return;
    window.setTimeout(() => searchRef.current?.focus(), 0);
    const onResizeOrScroll = () => updatePosition();
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      closePopover();
    };
    window.addEventListener('resize', onResizeOrScroll);
    window.addEventListener('scroll', onResizeOrScroll, true);
    window.addEventListener('mousedown', onOutside);
    return () => {
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('scroll', onResizeOrScroll, true);
      window.removeEventListener('mousedown', onOutside);
    };
  }, [open, updatePosition, closePopover]);

  useEffect(() => {
    if (!open) return;
    const itemEl = listRef.current?.querySelector(`[data-idx='${activeIdx}']`) as HTMLElement | null;
    itemEl?.scrollIntoView({ block: 'nearest' });
  }, [open, activeIdx]);

  const handleTriggerKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openPopover();
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      updatePosition();
      setQuery(e.key);
      setActiveIdx(0);
      setOpen(true);
    }
  };

  const handleSearchKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closePopover();
      triggerRef.current?.focus();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => Math.min(Math.max(filtered.length - 1, 0), i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filtered[activeIdx] ?? filtered.find((o) => !o.disabled);
      if (target) commitOption(target);
    } else if (e.key === 'Tab') {
      const target = filtered[activeIdx];
      if (target && query.trim()) commitOption(target);
      else closePopover();
    }
  };

  let lastGroup = '';

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        aria-required={required}
        title={title ?? displayLabel}
        disabled={disabled}
        className={`erp-select erp-combo-trigger ${className}`.trim()}
        onClick={() => (open ? closePopover() : openPopover())}
        onKeyDown={handleTriggerKey}
      >
        <span className={`erp-combo-trigger-text ${isPlaceholder ? 'erp-combo-trigger-placeholder' : ''}`.trim()}>
          {displayLabel}
        </span>
        <ChevronDown size={14} className="erp-combo-chevron" aria-hidden="true" />
      </button>
      {name ? <input type="hidden" name={name} value={currentValue} required={required} /> : null}
      {open
        ? createPortal(
            <div
              ref={popoverRef}
              className="erp-combo-popover"
              style={{
                top: coords.flipUp ? undefined : coords.top,
                bottom: coords.flipUp ? window.innerHeight - coords.top : undefined,
                left: coords.left,
                width: coords.width,
              }}
            >
              <div className="erp-combo-search-wrap">
                <input
                  ref={searchRef}
                  type="text"
                  className="erp-combo-search-input"
                  placeholder="Type to search..."
                  aria-label="Search options"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActiveIdx(0);
                  }}
                  onKeyDown={handleSearchKey}
                />
              </div>
              <div ref={listRef} role="listbox" className="erp-combo-list">
                {filtered.length === 0 ? (
                  <div className="erp-combo-empty">No matching options</div>
                ) : (
                  filtered.map((opt, idx) => {
                    const showGroup = Boolean(opt.group && opt.group !== lastGroup);
                    if (showGroup) lastGroup = opt.group ?? '';
                    const isSelected = opt.value === currentValue;
                    return (
                      <Fragment key={`${opt.group ?? ''}-${opt.value}-${idx}`}>
                        {showGroup ? <div className="erp-combo-group-label">{opt.group}</div> : null}
                        <button
                          type="button"
                          role="option"
                          data-idx={idx}
                          data-active={idx === activeIdx}
                          data-selected={isSelected}
                          aria-selected={isSelected}
                          disabled={opt.disabled}
                          className="erp-combo-option"
                          onMouseEnter={() => setActiveIdx(idx)}
                          onClick={() => commitOption(opt)}
                        >
                          <span>{opt.label}</span>
                          {isSelected ? <Check size={13} aria-hidden="true" /> : null}
                        </button>
                      </Fragment>
                    );
                  })
                )}
              </div>
            </div>,
            document.body
          )
        : null}
    </>
  );
}
