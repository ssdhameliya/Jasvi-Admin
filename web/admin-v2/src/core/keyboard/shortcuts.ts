import { useEffect, type KeyboardEvent } from 'react';

export interface ShortcutDefinition {
  combo: string;
  description: string;
  scope: string;
}

export const SHORTCUT_CATALOG: readonly ShortcutDefinition[] = [
  { combo: 'Ctrl+K', description: 'Open global search & command palette', scope: 'Global' },
  { combo: 'Ctrl+B', description: 'Pin / Auto-hide navigation sidebar', scope: 'Global' },
  { combo: 'Ctrl+,', description: 'Open Settings', scope: 'Global' },
  { combo: 'Ctrl+S', description: 'Save current document', scope: 'Editor' },
  { combo: 'F2', description: 'Focus primary quick-action / new record', scope: 'Register' },
  { combo: 'F1', description: 'Open keyboard shortcuts help', scope: 'Global' },
  { combo: 'Esc', description: 'Close active menu, modal, or drawer', scope: 'Global' },
  { combo: 'Alt+1..9', description: 'Switch workspace tabs', scope: 'Workspace' },
  { combo: 'Enter', description: 'Advance to next form field', scope: 'Form' },
];

/**
 * Advances focus to the next enabled form control on Enter,
 * skipping textareas, buttons, and open dropdown menus.
 */
export function handleWorkflowEnterKey(e: KeyboardEvent<HTMLElement>): void {
  if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
  const target = e.target as HTMLElement;
  const tag = target.tagName.toLowerCase();
  if (tag === 'textarea' || tag === 'button' || target.getAttribute('aria-expanded') === 'true') {
    return;
  }
  const form = target.closest('form, [data-workflow-form]');
  if (!form) return;
  const focusables = Array.from(
    form.querySelectorAll<HTMLElement>('input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled])')
  ).filter((el) => el.offsetParent !== null);
  const idx = focusables.indexOf(target);
  if (idx >= 0 && idx < focusables.length - 1) {
    e.preventDefault();
    const next = focusables[idx + 1];
    next?.focus();
    if (next instanceof HTMLInputElement && next.type !== 'checkbox' && next.type !== 'radio') {
      next.select();
    }
  }
}

export function useGlobalShortcuts(handlers: {
  onHelp?: () => void;
  onSearch?: () => void;
  onSettings?: () => void;
  onToggleSidebar?: () => void;
  onEscape?: () => void;
  onSwitchTabIndex?: (index: number) => void;
}) {
  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'F1') {
        e.preventDefault();
        handlers.onHelp?.();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        handlers.onSearch?.();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        handlers.onToggleSidebar?.();
      } else if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault();
        handlers.onSettings?.();
      } else if (e.key === 'Escape') {
        handlers.onEscape?.();
      } else if (e.altKey && e.key >= '1' && e.key <= '9') {
        e.preventDefault();
        handlers.onSwitchTabIndex?.(Number(e.key) - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handlers]);
}
