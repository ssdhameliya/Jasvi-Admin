import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Bell,
  BookOpen,
  Building2,
  Calendar,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Clock,
  HelpCircle,
  Link2,
  Mail,
  Menu,
  Moon,
  Phone,
  Plus,
  Search,
  ShieldCheck,
  Sun,
  Wrench,
  X,
} from 'lucide-react';
import { useTheme } from '../../core/ui/ThemeProvider';
import { useSettings } from '../../core/settings/settingsStore';
import {
  PUBLIC_BRAND_ASSET_URLS,
  bgOpacityClass,
  clampBackgroundOpacity,
  loadCachedBrandSnapshot,
} from '../../core/auth/authBranding';
import { useWorkspaceTabs } from '../../core/navigation/workspaceTabs';
import { formatBusinessDateTime } from '../../core/clock/businessClock';
import { getIconEntry, type IconKey } from '../../core/ui/iconRegistry';
import { ErpButton } from '../erp/ErpControls';
import { ActionMenu, type ActionMenuItem } from '../erp/ActionMenu';
import { GlobalClassyLoadingOverlay } from '../erp/Classy3DLoading';

const SIDEBAR_PREF_KEY = 'jasvi.admin.sidebarVisible.v2';
const HOVER_EDGE_TRIGGER_X = 14;
const HOVER_HIDE_DELAY_MS = 250;

export interface NavItem {
  id: string;
  label: string;
  group?: string;
  icon: IconKey;
  badge?: number;
}

export interface TopbarUserProps {
  displayName: string;
  username: string;
  avatarData?: string | null;
  menuItems: readonly ActionMenuItem[];
}

export function AppShell({
  navItems,
  activeNavId,
  onSelectNav,
  onOpenShortcuts,
  onOpenHelp,
  onOpenSearch,
  onOpenNotifications,
  onOpenReminders,
  onOpenEmailCenter,
  onOpenDiagnostics,
  onOpenMakerChecker,
  onNewSale,
  notificationCount = 0,
  reminderCount = 0,
  emailCount = 0,
  makerCheckerCount = 0,
  userMenu,
  children,
}: {
  navItems: readonly NavItem[];
  activeNavId: string;
  onSelectNav: (id: string) => void;
  onOpenShortcuts?: () => void;
  onOpenHelp?: () => void;
  onOpenSearch?: () => void;
  onOpenNotifications?: () => void;
  onOpenReminders?: () => void;
  onOpenEmailCenter?: () => void;
  onOpenDiagnostics?: () => void;
  onOpenMakerChecker?: () => void;
  onNewSale?: () => void;
  notificationCount?: number;
  reminderCount?: number;
  emailCount?: number;
  makerCheckerCount?: number;
  userMenu?: TopbarUserProps;
  children: ReactNode;
}) {
  const { theme, toggleTheme } = useTheme();
  const { state: settings } = useSettings();
  const { tabs, activeId, activateTab, closeTab } = useWorkspaceTabs();

  const [sidebarVisible, setSidebarVisible] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(SIDEBAR_PREF_KEY);
      return saved === null ? false : saved === 'true';
    } catch {
      return false;
    }
  });
  const [hoverPeek, setHoverPeek] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const hoverHideTimerRef = useRef<number | null>(null);
  const sidebarRef = useRef<HTMLElement | null>(null);
  const toggleBtnRef = useRef<HTMLDivElement | null>(null);
  const mainRef = useRef<HTMLElement | null>(null);
  const [now, setNow] = useState(() => new Date());

  const cancelHoverHide = useCallback(() => {
    if (hoverHideTimerRef.current !== null) {
      window.clearTimeout(hoverHideTimerRef.current);
      hoverHideTimerRef.current = null;
    }
  }, []);

  const scheduleHoverHide = useCallback(() => {
    cancelHoverHide();
    hoverHideTimerRef.current = window.setTimeout(() => {
      setHoverPeek(false);
      hoverHideTimerRef.current = null;
    }, HOVER_HIDE_DELAY_MS);
  }, [cancelHoverHide]);

  const toggleSidebar = useCallback(() => {
    cancelHoverHide();
    setHoverPeek(false);
    setSidebarVisible((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_PREF_KEY, String(next));
      } catch {
        // Ignore storage quota / privacy errors
      }
      return next;
    });
  }, [cancelHoverHide]);

  // Exact Desktop DashboardController.java:1709-1744 global mousemove edge trigger,
  // click-outside dismiss, and Ctrl/Cmd+B toggle.
  useEffect(() => {
    const collapsed = !sidebarVisible;
    const onMouseMove = (e: MouseEvent) => {
      if (!collapsed) return;
      const topbarHeight = 54;
      const sidebarWidth = sidebarRef.current?.getBoundingClientRect().width || 248;
      const toggleRect = toggleBtnRef.current?.getBoundingClientRect();
      const overToggle = Boolean(
        toggleRect &&
        e.clientX >= toggleRect.left &&
        e.clientX <= toggleRect.right &&
        e.clientY >= toggleRect.top &&
        e.clientY <= toggleRect.bottom
      );
      if (!hoverPeek) {
        if (e.clientX <= HOVER_EDGE_TRIGGER_X || overToggle) {
          cancelHoverHide();
          setHoverPeek(true);
        }
      } else {
        const insideSidebar = e.clientX <= sidebarWidth && e.clientY >= topbarHeight;
        if (insideSidebar || overToggle) {
          cancelHoverHide();
        } else {
          scheduleHoverHide();
        }
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      if (!collapsed || !hoverPeek) return;
      const target = e.target as Node | null;
      if (sidebarRef.current?.contains(target) || toggleBtnRef.current?.contains(target)) return;
      cancelHoverHide();
      setHoverPeek(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [sidebarVisible, hoverPeek, cancelHoverHide, scheduleHoverHide, toggleSidebar]);

  useEffect(() => {
    if (mainRef.current) {
      mainRef.current.scrollTop = 0;
    }
  }, [activeNavId]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => {
      window.clearInterval(timer);
      cancelHoverHide();
    };
  }, [cancelHoverHide]);

  const collapsed = !sidebarVisible;

  const blocks: ({ kind: 'item'; item: NavItem } | { kind: 'group'; group: string; items: NavItem[] })[] = [];
  const seenGroups = new Map<string, NavItem[]>();
  for (const item of navItems) {
    if (!item.group) {
      blocks.push({ kind: 'item', item });
    } else {
      let arr = seenGroups.get(item.group);
      if (!arr) {
        arr = [];
        seenGroups.set(item.group, arr);
        blocks.push({ kind: 'group', group: item.group, items: arr });
      }
      arr.push(item);
    }
  }

  const toggleGroup = (g: string) => {
    setExpandedGroups((prev) => ({ ...prev, [g]: !prev[g] }));
  };

  const cachedBrand = loadCachedBrandSnapshot();
  const [wsBgSrc, setWsBgSrc] = useState<string>(PUBLIC_BRAND_ASSET_URLS.background);
  const [wsBgOk, setWsBgOk] = useState(true);
  const bgEnabledRaw = (settings.values['application.backgroundEnabled'] ?? '').trim().toLowerCase();
  const bgEnabled = bgEnabledRaw ? bgEnabledRaw !== 'false' && bgEnabledRaw !== 'no' : cachedBrand.backgroundEnabled;
  const bgScopeRaw = (settings.values['application.backgroundScope'] ?? '').trim().toUpperCase();
  const bgScope = bgScopeRaw === 'AUTH_ONLY' ? 'AUTH_ONLY' : bgScopeRaw === 'ALL_PANELS' ? 'ALL_PANELS' : cachedBrand.backgroundScope;
  const bgOpacity = settings.values['application.backgroundOpacity']
    ? clampBackgroundOpacity(settings.values['application.backgroundOpacity'])
    : cachedBrand.backgroundOpacity;
  const showWorkspaceBg = bgEnabled && bgScope === 'ALL_PANELS' && wsBgOk;

  return (
    <div className="erp-shell" data-collapsed={collapsed}>
      {collapsed && !hoverPeek ? (
        <div
          className="erp-sidebar-edge-trigger"
          aria-hidden="true"
          onMouseEnter={() => {
            cancelHoverHide();
            setHoverPeek(true);
          }}
        />
      ) : null}

      <aside
        ref={sidebarRef}
        className="erp-sidebar"
        aria-label="Primary navigation"
        data-hidden={collapsed && !hoverPeek}
        data-peek={collapsed && hoverPeek}
        onMouseEnter={() => {
          if (collapsed) cancelHoverHide();
        }}
        onMouseLeave={() => {
          if (collapsed && hoverPeek) scheduleHoverHide();
        }}
      >
        <div className="erp-sidebar-brand">
          <div>
            <div className="erp-sidebar-brand-title">JASVI ERP</div>
            <div className="erp-sidebar-brand-sub">Admin v2 Portal</div>
          </div>
          <button
            type="button"
            aria-label={sidebarVisible ? 'Auto-hide sidebar' : 'Pin sidebar open'}
            title={sidebarVisible ? 'Auto-hide sidebar (Ctrl+B)' : 'Pin sidebar open (Ctrl+B)'}
            className="erp-btn erp-btn-ghost erp-btn-sm erp-sidebar-pin-btn"
            onClick={toggleSidebar}
          >
            <Menu size={16} />
          </button>
        </div>

        <nav className="erp-sidebar-nav">
          {blocks.map((block) => {
            if (block.kind === 'item') {
              const item = block.item;
              const Icon = getIconEntry(item.icon).icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  className="erp-sidebar-item"
                  data-active={item.id === activeNavId}
                  onClick={() => {
                    onSelectNav(item.id);
                    if (collapsed && hoverPeek) {
                      cancelHoverHide();
                      setHoverPeek(false);
                    }
                  }}
                >
                  <Icon size={16} aria-hidden="true" className="erp-sidebar-item-icon" />
                  <span className="erp-sidebar-item-label">{item.label}</span>
                  {item.badge !== undefined && item.badge > 0 ? (
                    <span className="erp-badge erp-tone-warning">{item.badge}</span>
                  ) : null}
                </button>
              );
            }

            const hasActiveChild = block.items.some((i) => i.id === activeNavId);
            const isOpen = expandedGroups[block.group] ?? hasActiveChild;
            return (
              <div key={block.group}>
                <button
                  type="button"
                  className="erp-sidebar-group-btn"
                  aria-expanded={isOpen}
                  onClick={() => toggleGroup(block.group)}
                >
                  <span>{block.group}</span>
                  {isOpen ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
                </button>
                {isOpen ? (
                  <div className="erp-sidebar-children">
                    {block.items.map((item) => {
                      const Icon = getIconEntry(item.icon).icon;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          className="erp-sidebar-item"
                          data-active={item.id === activeNavId}
                          onClick={() => {
                            onSelectNav(item.id);
                            if (collapsed && hoverPeek) {
                              cancelHoverHide();
                              setHoverPeek(false);
                            }
                          }}
                        >
                          <Icon size={15} aria-hidden="true" className="erp-sidebar-item-icon" />
                          <span className="erp-sidebar-item-label">{item.label}</span>
                          {item.badge !== undefined && item.badge > 0 ? (
                            <span className="erp-badge erp-tone-warning">{item.badge}</span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            );
          })}
        </nav>
      </aside>

      <header className="erp-topbar">
        <div className="erp-topbar-left">
          <div
            ref={toggleBtnRef}
            onMouseEnter={() => {
              if (collapsed) {
                cancelHoverHide();
                setHoverPeek(true);
              }
            }}
          >
            <ErpButton
              roleVariant="ghost"
              size="sm"
              aria-label={sidebarVisible ? 'Hide navigation sidebar' : 'Show navigation sidebar'}
              title={sidebarVisible ? 'Hide navigation (Ctrl/Cmd + B)' : 'Pin sidebar open or hover left edge (Ctrl/Cmd + B)'}
              onClick={toggleSidebar}
            >
              <Menu size={16} />
            </ErpButton>
          </div>
          <span className="erp-topbar-company">{settings.companyName}</span>
          <span className={`erp-env-pill ${settings.environment === 'PROD' ? 'erp-env-prod' : 'erp-env-uat'}`}>
            {settings.environment}
          </span>
          <span className="erp-mono erp-topbar-clock">
            <Clock size={12} aria-hidden="true" />
            {formatBusinessDateTime(now)}
          </span>
        </div>
        <div className="erp-topbar-right">
          {onOpenSearch ? (
            <ErpButton roleVariant="secondary" size="sm" onClick={onOpenSearch}>
              <Search size={13} /> Search (Ctrl+K)
            </ErpButton>
          ) : null}
          {onNewSale ? (
            <ErpButton roleVariant="create" size="sm" onClick={onNewSale}>
              <Plus size={13} /> New Sale
            </ErpButton>
          ) : null}
          {onOpenReminders ? (
            <ErpButton roleVariant="ghost" size="sm" aria-label="Reminder Center" title="Reminder Center" onClick={onOpenReminders}>
              <Clock size={15} />
              {reminderCount > 0 ? <span className="erp-badge erp-tone-warning">{reminderCount}</span> : null}
            </ErpButton>
          ) : null}
          {onOpenNotifications ? (
            <ErpButton roleVariant="ghost" size="sm" aria-label="Notifications" title="Notifications" onClick={onOpenNotifications}>
              <Bell size={15} />
              {notificationCount > 0 ? <span className="erp-badge erp-tone-warning">{notificationCount}</span> : null}
            </ErpButton>
          ) : null}
          {onOpenEmailCenter ? (
            <ErpButton roleVariant="ghost" size="sm" aria-label="Email Center" title="Email & Communication Center" onClick={onOpenEmailCenter}>
              <Mail size={15} />
              {emailCount > 0 ? <span className="erp-badge erp-tone-purple">{emailCount}</span> : null}
            </ErpButton>
          ) : null}
          {onOpenDiagnostics ? (
            <ErpButton roleVariant="ghost" size="sm" aria-label="System Diagnostics" title="System Diagnostics" onClick={onOpenDiagnostics}>
              <Wrench size={15} />
            </ErpButton>
          ) : null}
          {onOpenMakerChecker ? (
            <ErpButton roleVariant="ghost" size="sm" aria-label="Maker/Checker Approval Inbox" title="Maker / Checker Approval Inbox" onClick={onOpenMakerChecker}>
              <ClipboardCheck size={15} />
              {makerCheckerCount > 0 ? <span className="erp-badge erp-tone-danger">{makerCheckerCount}</span> : null}
            </ErpButton>
          ) : null}
          {onOpenHelp ? (
            <ErpButton roleVariant="ghost" size="sm" aria-label="Screen Guide" title="How This Screen Works" onClick={onOpenHelp}>
              <BookOpen size={15} />
            </ErpButton>
          ) : null}
          {onOpenShortcuts ? (
            <ErpButton roleVariant="ghost" size="sm" aria-label="Shortcuts help" title="Keyboard Shortcuts (F1)" onClick={onOpenShortcuts}>
              <HelpCircle size={15} />
            </ErpButton>
          ) : null}
          <ErpButton roleVariant="secondary" size="sm" onClick={toggleTheme} aria-label="Toggle Light and Dark theme">
            {theme === 'light' ? <Moon size={14} /> : <Sun size={14} />}
            <span>{theme === 'light' ? 'Dark' : 'Light'}</span>
          </ErpButton>
          {userMenu ? (
            <ActionMenu
              label={userMenu.displayName || userMenu.username}
              items={userMenu.menuItems}
            />
          ) : null}
        </div>
      </header>

      <div className="erp-tabbar" role="tablist" aria-label="Workspace tabs">
        {tabs.map((tab) => {
          const Icon = getIconEntry(tab.icon).icon;
          return (
            <div key={tab.id} className="erp-workspace-tab" data-active={tab.id === activeId} role="tab" aria-selected={tab.id === activeId}>
              <button
                type="button"
                className="erp-workspace-tab-btn"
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

      <main ref={mainRef} className="erp-main">
        {showWorkspaceBg ? (
          <img
            src={wsBgSrc}
            alt=""
            aria-hidden="true"
            className={`erp-main-bg-img ${bgOpacityClass(bgOpacity)}`}
            onError={() => {
              if (wsBgSrc === PUBLIC_BRAND_ASSET_URLS.background) {
                setWsBgSrc(PUBLIC_BRAND_ASSET_URLS.backgroundFallback);
              } else {
                setWsBgOk(false);
              }
            }}
          />
        ) : null}
        <div className="erp-main-content">{children}</div>
      </main>

      <GlobalClassyLoadingOverlay />

      <footer className="erp-footer" aria-label="Application status footer">
        <span className="erp-footer-item erp-footer-trust">
          <ShieldCheck size={13} aria-hidden="true" />
          <span>Secure &nbsp; Local &nbsp; Reliable</span>
        </span>
        <span className="erp-footer-item erp-footer-company">
          <Building2 size={13} aria-hidden="true" />
          <span>{settings.companyName}</span>
        </span>
        {settings.values['company.phone']?.trim() ? (
          <span className="erp-footer-item erp-footer-detail">
            <Phone size={13} aria-hidden="true" />
            <span>{settings.values['company.phone'].trim()}</span>
          </span>
        ) : null}
        {settings.values['company.email']?.trim() ? (
          <span className="erp-footer-item erp-footer-detail">
            <Mail size={13} aria-hidden="true" />
            <span>{settings.values['company.email'].trim()}</span>
          </span>
        ) : null}
        {settings.values['company.website']?.trim() ? (
          <span className="erp-footer-item erp-footer-detail">
            <Link2 size={13} aria-hidden="true" />
            <span>{settings.values['company.website'].trim()}</span>
          </span>
        ) : null}
        {settings.values['company.gstin']?.trim() ? (
          <span className="erp-footer-item erp-footer-detail erp-mono">
            <span>GSTIN: {settings.values['company.gstin'].trim()}</span>
          </span>
        ) : null}
        <span className="erp-footer-item erp-footer-clock erp-mono">
          <Calendar size={13} aria-hidden="true" />
          <span>{formatBusinessDateTime(now)}</span>
        </span>
      </footer>
    </div>
  );
}
