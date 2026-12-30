import { useMemo, useState } from 'react';
import {
  ErpButton,
  ErpFileButton,
  ErpIcon,
  ErpInput,
  ErpToggleSwitch,
  StatusBadge,
} from '../../../components/erp/ErpControls';
import { useToast } from '../../../components/erp/ToastProvider';
import { SHORTCUT_CATALOG } from '../../../core/keyboard/shortcuts';

interface ShortcutItem {
  id: string;
  action: string;
  group: 'Application' | 'Quick Create' | 'Navigation';
  scope: string;
  defaultKey: string;
  combo: string;
  enabled: boolean;
}

const STORAGE_KEY = 'jasvi.admin.shortcuts.v1';

const DEFAULT_ITEMS: ShortcutItem[] = [
  ...SHORTCUT_CATALOG.map((s, i): ShortcutItem => ({
    id: `core-${i}`,
    action: s.description,
    group: s.scope === 'Workspace' ? 'Navigation' : 'Application',
    scope: s.scope,
    defaultKey: s.combo,
    combo: s.combo,
    enabled: true,
  })),
  { id: 'qc-sale', action: 'New Sales Invoice', group: 'Quick Create', scope: 'Global', defaultKey: 'Alt+S', combo: 'Alt+S', enabled: true },
  { id: 'qc-purchase', action: 'New Purchase Bill', group: 'Quick Create', scope: 'Global', defaultKey: 'Alt+P', combo: 'Alt+P', enabled: true },
  { id: 'qc-quote', action: 'New Quotation', group: 'Quick Create', scope: 'Global', defaultKey: 'Alt+Q', combo: 'Alt+Q', enabled: true },
  { id: 'nav-dash', action: 'Go to Dashboard', group: 'Navigation', scope: 'Global', defaultKey: 'Alt+D', combo: 'Alt+D', enabled: true },
];

function loadInitial(): ShortcutItem[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_ITEMS;
    const parsed = JSON.parse(raw) as ShortcutItem[];
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_ITEMS;
  } catch {
    return DEFAULT_ITEMS;
  }
}

export function ShortcutsPanel() {
  const { pushToast } = useToast();
  const [items, setItems] = useState<ShortcutItem[]>(loadInitial);
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState<'ALL' | 'Application' | 'Quick Create' | 'Navigation'>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ON' | 'OFF'>('ALL');

  const persist = (next: ShortcutItem[]) => {
    setItems(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  };

  const conflicts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of items) {
      if (!item.enabled || !item.combo.trim()) continue;
      const k = `${item.scope}::${item.combo.trim().toLowerCase()}`;
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    return Array.from(counts.values()).filter((c) => c > 1).length;
  }, [items]);

  const customCount = items.filter((i) => i.combo !== i.defaultKey || !i.enabled).length;

  const filtered = items.filter((i) => {
    if (groupFilter !== 'ALL' && i.group !== groupFilter) return false;
    if (statusFilter === 'ON' && !i.enabled) return false;
    if (statusFilter === 'OFF' && i.enabled) return false;
    const q = search.trim().toLowerCase();
    return !q || i.action.toLowerCase().includes(q) || i.combo.toLowerCase().includes(q) || i.scope.toLowerCase().includes(q);
  });

  const handleExport = () => {
    const blob = new Blob([JSON.stringify(items, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'jasvi-shortcuts.json';
    a.click();
    URL.revokeObjectURL(url);
    pushToast({ tone: 'success', title: 'Shortcuts Exported' });
  };

  const handleImport = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text()) as ShortcutItem[];
      if (!Array.isArray(parsed)) throw new Error('Expected JSON array');
      persist(parsed);
      pushToast({ tone: 'success', title: 'Shortcuts Imported', body: `${parsed.length} items loaded` });
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Import Failed', body: err instanceof Error ? err.message : 'Invalid file' });
    }
  };

  return (
    <div className="space-y-4">
      <div className="erp-settings-section space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 font-bold text-sm">
              <ErpIcon name="key" size={16} tone="purple" />
              <span>Keyboard Shortcuts</span>
            </div>
            <p className="erp-field-hint m-0">Manage application actions, quick-create commands, and navigation shortcuts for this browser.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <ErpFileButton accept="application/json" onFile={(f) => void handleImport(f)} label="Import" roleVariant="secondary" icon="import" />
            <ErpButton roleVariant="export" size="sm" icon="export" onClick={handleExport}>Export</ErpButton>
            <ErpButton roleVariant="warning" size="sm" icon="refresh" onClick={() => { persist(DEFAULT_ITEMS); pushToast({ tone: 'info', title: 'Shortcuts Reset to Defaults' }); }}>
              Reset Defaults
            </ErpButton>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="erp-settings-subcard"><div className="erp-field-hint">Available Actions</div><div className="text-lg font-bold">{items.length}</div></div>
          <div className="erp-settings-subcard"><div className="erp-field-hint">Custom Assignments</div><div className="text-lg font-bold">{customCount}</div></div>
          <div className="erp-settings-subcard">
            <div className="erp-field-hint">Conflicts</div>
            <div className="text-lg font-bold">{conflicts}</div>
          </div>
          <div className="erp-settings-subcard"><div className="erp-field-hint">Groups</div><div className="text-lg font-bold">3</div></div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-56 flex-1">
            <ErpInput placeholder="Search action, key or scope..." value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          {(['ALL', 'Application', 'Quick Create', 'Navigation'] as const).map((g) => (
            <ErpButton key={g} roleVariant={groupFilter === g ? 'primary' : 'ghost'} size="sm" onClick={() => setGroupFilter(g)}>
              {g === 'ALL' ? 'All Groups' : g}
            </ErpButton>
          ))}
          {(['ALL', 'ON', 'OFF'] as const).map((st) => (
            <ErpButton key={st} roleVariant={statusFilter === st ? 'secondary' : 'ghost'} size="sm" onClick={() => setStatusFilter(st)}>
              {st === 'ALL' ? 'All' : st === 'ON' ? 'Active / ON' : 'Disabled / OFF'}
            </ErpButton>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <StatusBadge
            status={conflicts === 0 ? 'NO CONFLICTS DETECTED' : `${conflicts} CONFLICT(S)`}
            tone={conflicts === 0 ? 'success' : 'danger'}
          />
        </div>

        <div className="space-y-2">
          {filtered.map((item) => (
            <div key={item.id} className="erp-settings-subcard flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-52 flex-1">
                <div className="text-xs font-bold">{item.action}</div>
                <div className="erp-field-hint">{item.group} • Scope: {item.scope}</div>
              </div>
              <div className="w-36">
                <ErpInput
                  value={item.combo}
                  aria-label={`Shortcut for ${item.action}`}
                  onChange={(e) => persist(items.map((x) => (x.id === item.id ? { ...x, combo: e.target.value } : x)))}
                />
              </div>
              <ErpToggleSwitch
                checked={item.enabled}
                onChange={(enabled) => persist(items.map((x) => (x.id === item.id ? { ...x, enabled } : x)))}
                label={item.enabled ? 'ON' : 'OFF'}
                tone="success"
              />
              <ErpButton
                roleVariant="ghost"
                size="sm"
                icon="refresh"
                onClick={() => persist(items.map((x) => (x.id === item.id ? { ...x, combo: x.defaultKey, enabled: true } : x)))}
              >
                Reset
              </ErpButton>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
