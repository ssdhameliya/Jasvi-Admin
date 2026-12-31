import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, List } from 'lucide-react';
import { getIconEntry, type IconKey, type SemanticTone } from '../../core/ui/iconRegistry';

export interface ActionMenuItem {
  id: string;
  label: string;
  icon: IconKey;
  tone?: SemanticTone;
  disabled?: boolean;
  dividerBefore?: boolean;
  sectionLabel?: string;
  onSelect: () => void;
}

export function ActionMenu({
  label = 'Actions',
  items,
}: {
  label?: string;
  items: readonly ActionMenuItem[];
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t) || popoverRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const toggle = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (!open && triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      const longestLabel = items.reduce((mx, it) => Math.max(mx, it.label.length), 18);
      const menuWidth = Math.max(248, Math.min(380, longestLabel * 8 + 56));
      const estimatedHeight = Math.min(Math.round(window.innerHeight * 0.82), items.length * 34 + 28);
      const left = Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8));
      const openAbove = rect.bottom + estimatedHeight > window.innerHeight - 12 && rect.top > 180;
      const top = openAbove ? Math.max(8, rect.top - estimatedHeight - 4) : Math.min(rect.bottom + 4, Math.max(8, window.innerHeight - estimatedHeight - 8));
      setPos({ top, left });
    }
    setOpen((prev) => !prev);
  };

  const popover =
    open && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={popoverRef}
            role="menu"
            className="erp-action-menu-popover"
            style={{ top: pos.top, left: pos.left }}
            onClick={(e) => e.stopPropagation()}
          >
            {items.map((item) => {
              const entry = getIconEntry(item.icon);
              const Icon = entry.icon;
              const tone = item.tone ?? entry.tone;
              return (
                <div key={item.id}>
                  {item.dividerBefore ? <div className="erp-action-menu-divider" /> : null}
                  {item.sectionLabel ? <div className="erp-action-menu-section">{item.sectionLabel}</div> : null}
                  <button
                    type="button"
                    role="menuitem"
                    disabled={item.disabled}
                    className={`erp-action-menu-item erp-fg-${tone}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpen(false);
                      item.onSelect();
                    }}
                  >
                    <Icon size={14} aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                </div>
              );
            })}
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="erp-btn erp-btn-sm erp-action-menu-trigger"
        data-open={open ? 'true' : 'false'}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={toggle}
      >
        <List size={13} aria-hidden="true" />
        <span>{label}</span>
        <ChevronDown size={13} aria-hidden="true" />
      </button>
      {popover}
    </>
  );
}
