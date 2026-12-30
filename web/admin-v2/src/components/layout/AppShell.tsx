import { useEffect, useState, type ReactNode } from 'react';
import { Bell, HelpCircle, Menu, Moon, Search, Sun, X } from 'lucide-react';
import { useTheme } from '../../core/ui/ThemeProvider';
import { useSettings } from '../../core/settings/settingsStore';
import { useWorkspaceTabs } from '../../core/navigation/workspaceTabs';
import { formatBusinessDateTime } from '../../core/clock/businessClock';
import { getIconEntry, type IconKey } from '../../core/ui/iconRegistry';
import { ErpButton } from '../erp/ErpControls';

export interface NavItem {
  id: string;
  label: string;
  group: string;
  icon: IconKey;
  badge?: number;
}

export function AppShell({
  navItems,
  activeNavId,
  onSelectNav,
  onOpenShortcuts,
  onOpenSearch,
  onOpenNotifications,
  notificationCount = 0,
  children,
}: {
  navItems: readonly NavItem[];
  activeNavId: string;
  onSelectNav: (id: string) => void;
  onOpenShortcuts?: () => void;
  onOpenSearch?: () => void;
  onOpenNotifications?: () => void;
  notificationCount?: number;
  children: ReactNode;
}) {
  const { theme, toggleTheme } = useTheme();
  const { state: settings } = useSettings();
  const { tabs, activeId, activateTab, closeTab } = useWorkspaceTabs();
  const [collapsed, setCollapsed] = useState(false);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const groups = Array.from(new Set(navItems.map((i) => i.group)));

  return (
    <div className="erp-shell" data-collapsed={collapsed}>
      <aside className="erp-sidebar" aria-label="Primary navigation">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: collapsed ? 'center' : 'space-between', padding: '0.85rem 0.9rem', borderBottom: '1px solid var(--bg-sidebar-hover)' }}>
          {!collapsed ? (
            <div>
              <div style={{ fontWeight: 800, fontSize: '0.95rem', color: 'var(--text-sidebar-active)' }}>JASVI ERP</div>
              <div style={{ fontSize: '0.68rem', color: 'var(--text-sidebar)' }}>Admin v2 Portal</div>
            </div>
          ) : null}
          <button
            type="button"
            aria-label="Toggle sidebar"
            className="erp-btn erp-btn-ghost erp-btn-sm"
            style={{ color: 'var(--text-sidebar)' }}
            onClick={() => setCollapsed((p) => !p)}
          >
            <Menu size={16} />
          </button>
        </div>

        <nav style={{ flex: 1, overflowY: 'auto', padding: '0.6rem 0.5rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          {groups.map((group) => (
            <div key={group}>
              {!collapsed ? (
                <div style={{ fontSize: '0.66rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-muted)', padding: '0 0.6rem 0.25rem' }}>
                  {group}
                </div>
              ) : null}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                {navItems
                  .filter((i) => i.group === group)
                  .map((item) => {
                    const Icon = getIconEntry(item.icon).icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className="erp-sidebar-item"
                        data-active={item.id === activeNavId}
                        title={collapsed ? item.label : undefined}
                        onClick={() => onSelectNav(item.id)}
                      >
                        <Icon size={16} aria-hidden="true" style={{ flexShrink: 0 }} />
                        {!collapsed ? (
                          <>
                            <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.label}</span>
                            {item.badge !== undefined && item.badge > 0 ? (
                              <span className="erp-badge erp-tone-warning">{item.badge}</span>
                            ) : null}
                          </>
                        ) : null}
                      </button>
                    );
                  })}
              </div>
            </div>
          ))}
        </nav>
      </aside>

      <header className="erp-topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', minWidth: 0 }}>
          <span style={{ fontWeight: 700, fontSize: '0.9rem' }}>{settings.companyName}</span>
          <span className={`erp-env-pill ${settings.environment === 'PROD' ? 'erp-env-prod' : 'erp-env-uat'}`}>
            {settings.environment}
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          {onOpenSearch ? (
            <ErpButton roleVariant="secondary" size="sm" onClick={onOpenSearch}>
              <Search size={13} /> Search (Ctrl+K)
            </ErpButton>
          ) : null}
          {onOpenNotifications ? (
            <ErpButton roleVariant="ghost" size="sm" aria-label="Notifications" onClick={onOpenNotifications}>
              <Bell size={15} />
              {notificationCount > 0 ? <span className="erp-badge erp-tone-warning">{notificationCount}</span> : null}
            </ErpButton>
          ) : null}
          {onOpenShortcuts ? (
            <ErpButton roleVariant="ghost" size="sm" aria-label="Shortcuts help" onClick={onOpenShortcuts}>
              <HelpCircle size={15} />
            </ErpButton>
          ) : null}
          <ErpButton roleVariant="secondary" size="sm" onClick={toggleTheme} aria-label="Toggle Light and Dark theme">
            {theme === 'light' ? <Moon size={14} /> : <Sun size={14} />}
            <span>{theme === 'light' ? 'Dark' : 'Light'}</span>
          </ErpButton>
        </div>
      </header>

      <div className="erp-tabbar" role="tablist" aria-label="Workspace tabs">
        {tabs.map((tab) => {
          const Icon = getIconEntry(tab.icon).icon;
          return (
            <div key={tab.id} className="erp-workspace-tab" data-active={tab.id === activeId} role="tab" aria-selected={tab.id === activeId}>
              <button
                type="button"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', border: 'none', background: 'transparent', color: 'inherit', font: 'inherit', cursor: 'pointer', padding: 0 }}
                onClick={() => activateTab(tab.id)}
              >
                <Icon size={13} aria-hidden="true" />
                <span>{tab.title}</span>
                {tab.dirty ? <span className="erp-fg-warning">●</span> : null}
              </button>
              {tab.closable !== false ? (
                <button
                  type="button"
                  aria-label={`Close ${tab.title}`}
                  className="erp-chip-close"
                  onClick={() => closeTab(tab.id)}
                >
                  <X size={12} />
                </button>
              ) : null}
            </div>
          );
        })}
      </div>

      <main className="erp-main">{children}</main>

      <footer className="erp-footer">
        <span>{settings.companyName} • Baseline v12.0.24 • Admin v2 (12.0.25-dev)</span>
        <span className="erp-mono">{formatBusinessDateTime(now)}</span>
      </footer>
    </div>
  );
}
