import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { IconKey } from '../ui/iconRegistry';

export interface WorkspaceTab {
  id: string;
  title: string;
  icon: IconKey;
  route: string;
  dirty?: boolean;
  closable?: boolean;
}

interface WorkspaceTabsContextValue {
  tabs: readonly WorkspaceTab[];
  activeId: string;
  openTab: (tab: WorkspaceTab) => void;
  activateTab: (id: string) => void;
  closeTab: (id: string, onConfirmDirty?: (tab: WorkspaceTab) => boolean) => void;
  setTabDirty: (id: string, dirty: boolean) => void;
  hasDirtyTabs: boolean;
}

const WorkspaceTabsContext = createContext<WorkspaceTabsContextValue | null>(null);

export function WorkspaceTabsProvider({ initialTabs, children }: { initialTabs: readonly WorkspaceTab[]; children: ReactNode }) {
  const [tabs, setTabs] = useState<WorkspaceTab[]>([...initialTabs]);
  const [activeId, setActiveId] = useState<string>(initialTabs[0]?.id ?? 'ui-kit');

  const hasDirtyTabs = useMemo(() => tabs.some((t) => t.dirty), [tabs]);

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasDirtyTabs) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hasDirtyTabs]);

  const openTab = useCallback((tab: WorkspaceTab) => {
    setTabs((prev) => (prev.some((t) => t.id === tab.id) ? prev : [...prev, tab]));
    setActiveId(tab.id);
  }, []);

  const activateTab = useCallback((id: string) => {
    setActiveId(id);
  }, []);

  const closeTab = useCallback(
    (id: string, onConfirmDirty?: (tab: WorkspaceTab) => boolean) => {
      setTabs((prev) => {
        const target = prev.find((t) => t.id === id);
        if (!target || target.closable === false) return prev;
        if (target.dirty && onConfirmDirty && !onConfirmDirty(target)) return prev;
        const next = prev.filter((t) => t.id !== id);
        setActiveId((cur) => (cur === id ? next[next.length - 1]?.id ?? '' : cur));
        return next;
      });
    },
    []
  );

  const setTabDirty = useCallback((id: string, dirty: boolean) => {
    setTabs((prev) => prev.map((t) => (t.id === id ? { ...t, dirty } : t)));
  }, []);

  const value = useMemo(
    () => ({ tabs, activeId, openTab, activateTab, closeTab, setTabDirty, hasDirtyTabs }),
    [tabs, activeId, openTab, activateTab, closeTab, setTabDirty, hasDirtyTabs]
  );

  return <WorkspaceTabsContext.Provider value={value}>{children}</WorkspaceTabsContext.Provider>;
}

export function useWorkspaceTabs(): WorkspaceTabsContextValue {
  const ctx = useContext(WorkspaceTabsContext);
  if (!ctx) throw new Error('useWorkspaceTabs must be used within WorkspaceTabsProvider');
  return ctx;
}
