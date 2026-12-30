import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell, type NavItem } from './components/layout/AppShell';
import { ToastProvider, useToast } from './components/erp/ToastProvider';
import { ErrorBoundary } from './components/erp/ErrorBoundary';
import { AuthProvider, useAuth, type AuthSession } from './core/auth/permissions';
import { ModalFrame } from './components/erp/dialogs/ErpModals';
import { ErpButton, ErpInput, StatusBadge } from './components/erp/ErpControls';
import {
  fetchEffectiveSession,
  getStoredToken,
  logoutSession,
  setStoredToken,
  type LoginUserPayload,
} from './core/auth/authApi';
import { apiRequest, configureHttpClient } from './core/api/httpClient';
import { SettingsProvider, useSettings } from './core/settings/settingsStore';
import { ThemeProvider } from './core/ui/ThemeProvider';
import { WorkspaceTabsProvider, useWorkspaceTabs } from './core/navigation/workspaceTabs';
import { useGlobalShortcuts } from './core/keyboard/shortcuts';
import { LoginPage } from './features/auth/LoginPage';
import { ReauthModal } from './features/auth/ReauthModal';
import type { SaleDto } from './features/sales/SalesRegisterPage';
import type { PurchaseDto } from './features/purchases/PurchasesRegisterPage';

const UiKitPage = lazy(() => import('./dev/ui-kit/UiKitPage').then((m) => ({ default: m.UiKitPage })));
const DashboardPage = lazy(() => import('./features/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const SettingsPage = lazy(() => import('./features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const MasterDataPage = lazy(() => import('./features/masters/MasterDataPage').then((m) => ({ default: m.MasterDataPage })));
const UserAccessPage = lazy(() => import('./features/access/UserAccessPage').then((m) => ({ default: m.UserAccessPage })));
const ProfilePage = lazy(() => import('./features/profile/ProfilePage').then((m) => ({ default: m.ProfilePage })));
const SalesRegisterPage = lazy(() => import('./features/sales/SalesRegisterPage').then((m) => ({ default: m.SalesRegisterPage })));
const SaleEditorPage = lazy(() => import('./features/sales/SaleEditorPage').then((m) => ({ default: m.SaleEditorPage })));
const QuotationsPage = lazy(() => import('./features/sales/QuotationsPage').then((m) => ({ default: m.QuotationsPage })));
const EnquiriesPage = lazy(() => import('./features/sales/EnquiriesPage').then((m) => ({ default: m.EnquiriesPage })));
const SalesReturnsPage = lazy(() => import('./features/sales/SalesReturnsPage').then((m) => ({ default: m.SalesReturnsPage })));
const CreditNotesPage = lazy(() => import('./features/sales/CreditNotesPage').then((m) => ({ default: m.CreditNotesPage })));
const CustomersPage = lazy(() => import('./features/sales/CustomersPage').then((m) => ({ default: m.CustomersPage })));
const PurchasesRegisterPage = lazy(() => import('./features/purchases/PurchasesRegisterPage').then((m) => ({ default: m.PurchasesRegisterPage })));
const PurchaseEditorPage = lazy(() => import('./features/purchases/PurchaseEditorPage').then((m) => ({ default: m.PurchaseEditorPage })));
const PurchaseReturnsPage = lazy(() => import('./features/purchases/PurchaseReturnsPage').then((m) => ({ default: m.PurchaseReturnsPage })));
const DebitNotesPage = lazy(() => import('./features/purchases/DebitNotesPage').then((m) => ({ default: m.DebitNotesPage })));
const SuppliersPage = lazy(() => import('./features/purchases/SuppliersPage').then((m) => ({ default: m.SuppliersPage })));
const ItemMasterPage = lazy(() => import('./features/inventory/ItemMasterPage').then((m) => ({ default: m.ItemMasterPage })));
const InventoryGodownPage = lazy(() => import('./features/inventory/InventoryGodownPage').then((m) => ({ default: m.InventoryGodownPage })));
const BarcodeStudioPage = lazy(() => import('./features/inventory/BarcodeStudioPage').then((m) => ({ default: m.BarcodeStudioPage })));
const DataImportPage = lazy(() => import('./features/inventory/DataImportPage').then((m) => ({ default: m.DataImportPage })));
const MakerCheckerPage = lazy(() => import('./features/governance/MakerCheckerPage').then((m) => ({ default: m.MakerCheckerPage })));
const GovernancePage = lazy(() => import('./features/governance/GovernancePage').then((m) => ({ default: m.GovernancePage })));
const FinancePage = lazy(() => import('./features/finance/FinancePage').then((m) => ({ default: m.FinancePage })));
const BankingReconPage = lazy(() => import('./features/banking/BankingReconPage').then((m) => ({ default: m.BankingReconPage })));
const ComplianceTallyPage = lazy(() => import('./features/compliance/ComplianceTallyPage').then((m) => ({ default: m.ComplianceTallyPage })));
const CollabAiPage = lazy(() => import('./features/collab/CollabAiPage').then((m) => ({ default: m.CollabAiPage })));
const SuperAdminPage = lazy(() => import('./features/superadmin/SuperAdminPage').then((m) => ({ default: m.SuperAdminPage })));

type AppView =
  | 'dashboard'
  | 'sales'
  | 'sale-editor'
  | 'quotations'
  | 'enquiries'
  | 'sales-returns'
  | 'credit-notes'
  | 'customers'
  | 'purchases'
  | 'purchase-editor'
  | 'purchase-returns'
  | 'debit-notes'
  | 'suppliers'
  | 'items'
  | 'inventory'
  | 'barcode'
  | 'import'
  | 'finance'
  | 'banking'
  | 'compliance'
  | 'collab'
  | 'maker-checker'
  | 'governance'
  | 'superadmin'
  | 'settings'
  | 'masters'
  | 'access'
  | 'profile'
  | 'ui-kit';

const UI_KIT_NAV: readonly NavItem[] = [
  { id: 'register', label: 'Register Template', group: 'UI Kit Templates', icon: 'sales', badge: 4 },
  { id: 'entry', label: 'Document Entry', group: 'UI Kit Templates', icon: 'edit' },
  { id: 'master', label: 'Buttons & Badges', group: 'UI Kit Templates', icon: 'settings' },
  { id: 'split', label: 'Workspace Split', group: 'UI Kit Templates', icon: 'layers' },
  { id: 'analytics', label: 'Analytics 360', group: 'UI Kit Templates', icon: 'statement' },
  { id: 'auth', label: 'Auth Full-Screen', group: 'UI Kit Templates', icon: 'security' },
];

const LOADING_FALLBACK = <div className="erp-card p-6 text-sm erp-fg-neutral">Loading module...</div>;

function AuthenticatedShell({
  session,
  onLogout,
  onReauthRequired,
}: {
  session: AuthSession;
  onLogout: () => void;
  onReauthRequired: () => void;
}) {
  const [activeView, setActiveView] = useState<AppView>('dashboard');
  const [editingSale, setEditingSale] = useState<SaleDto | undefined>(undefined);
  const [editingPurchase, setEditingPurchase] = useState<PurchaseDto | undefined>(undefined);
  const [uiKitSubView, setUiKitSubView] = useState('register');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchText, setSearchText] = useState('');
  const { pushToast } = useToast();
  const { hydrateFromServer } = useSettings();
  const { tabs, activateTab } = useWorkspaceTabs();
  const { isSuperAdmin, isAdmin, hasPermission } = useAuth();
  const hydratedRef = useRef(false);

  useEffect(() => {
    configureHttpClient({
      getAccessToken: getStoredToken,
      onReauthRequired,
      onMakerCheckerStaged: (outcome) => {
        pushToast({ tone: 'warning', title: 'Sent for Approval (HTTP 202)', body: outcome.userMessage });
      },
    });
  }, [onReauthRequired, pushToast]);

  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    void hydrateFromServer().catch(() => {
      // Errors surface per-page in Settings
    });
  }, [hydrateFromServer]);

  const shellCounts = useQuery({
    queryKey: ['insights', 'shell-counts'],
    refetchInterval: 30_000,
    queryFn: async ({ signal }) =>
      (await apiRequest<Record<string, number>>('/api/insights/shell-counts', { signal })).data,
  });

  const searchQ = useQuery({
    queryKey: ['support', 'search', searchText],
    enabled: searchOpen && searchText.trim().length >= 2,
    queryFn: async ({ signal }) =>
      (await apiRequest<{ module?: string; reference?: string; description?: string; detail?: string }[]>(`/api/support/search?q=${encodeURIComponent(searchText.trim())}`, { signal })).data ?? [],
  });

  const navItems = useMemo<NavItem[]>(() => {
    const canView = (id: AppView): boolean => {
      if (id === 'superadmin') return isSuperAdmin;
      if (id === 'access' || id === 'settings' || id === 'governance' || id === 'maker-checker') {
        return isAdmin || hasPermission('SETTINGS.VIEW') || hasPermission('USER_ACCESS.VIEW');
      }
      if (id === 'ui-kit') return isAdmin;
      return true;
    };
    const all: NavItem[] = [
      { id: 'dashboard', label: 'Dashboard', group: 'Insights', icon: 'dashboard', badge: shellCounts.data?.notifications },
      { id: 'sales', label: 'Sales Register', group: 'Sales & CRM', icon: 'sales' },
      { id: 'sale-editor', label: 'Create Sale', group: 'Sales & CRM', icon: 'create' },
      { id: 'quotations', label: 'Quotations', group: 'Sales & CRM', icon: 'quotation' },
      { id: 'enquiries', label: 'Enquiries', group: 'Sales & CRM', icon: 'chat' },
      { id: 'sales-returns', label: 'Sales Returns', group: 'Sales & CRM', icon: 'return' },
      { id: 'credit-notes', label: 'Credit Notes', group: 'Sales & CRM', icon: 'wallet' },
      { id: 'customers', label: 'Customers & 360', group: 'Sales & CRM', icon: 'customer' },
      { id: 'purchases', label: 'Purchases', group: 'Operations', icon: 'purchase' },
      { id: 'purchase-editor', label: 'Create Purchase', group: 'Operations', icon: 'create' },
      { id: 'purchase-returns', label: 'Purchase Returns', group: 'Operations', icon: 'return' },
      { id: 'debit-notes', label: 'Debit Notes', group: 'Operations', icon: 'wallet' },
      { id: 'suppliers', label: 'Suppliers & 360', group: 'Operations', icon: 'supplier' },
      { id: 'items', label: 'Item Master', group: 'Warehouse', icon: 'item' },
      { id: 'inventory', label: 'Godowns & BOM', group: 'Warehouse', icon: 'warehouse' },
      { id: 'barcode', label: 'Barcode Studio', group: 'Warehouse', icon: 'barcode' },
      { id: 'import', label: 'Import Templates', group: 'Warehouse', icon: 'import' },
      { id: 'finance', label: 'Finance & GL', group: 'Finance', icon: 'ledger' },
      { id: 'banking', label: 'Banking & Recon', group: 'Finance', icon: 'bank' },
      { id: 'compliance', label: 'GST, E-Way & Tally', group: 'Compliance', icon: 'tax' },
      { id: 'collab', label: 'Team Chat & AI', group: 'Collaboration', icon: 'ai' },
      { id: 'maker-checker', label: 'Maker/Checker Queue', group: 'Governance', icon: 'makerChecker' },
      { id: 'governance', label: 'Audit, Backup & Logs', group: 'Governance', icon: 'audit' },
      { id: 'superadmin', label: 'Super Admin & Cloud', group: 'Super Admin', icon: 'company' },
      { id: 'masters', label: 'Master Data', group: 'Control Plane', icon: 'folder' },
      { id: 'access', label: 'Users & RBAC (51)', group: 'Control Plane', icon: 'userCheck', badge: shellCounts.data?.reminders },
      { id: 'settings', label: 'Settings & Flags', group: 'Control Plane', icon: 'settings' },
      { id: 'profile', label: session.displayName, group: 'Account', icon: 'customer' },
      { id: 'ui-kit', label: 'UI Kit Sandbox', group: 'Platform', icon: 'layers' },
    ];
    return all.filter((item) => canView(item.id as AppView));
  }, [session.displayName, shellCounts.data, isSuperAdmin, isAdmin, hasPermission]);

  const shortcuts = useMemo(
    () => ({
      onSearch: () => setSearchOpen(true),
      onSettings: () => setActiveView('settings'),
      onSwitchTabIndex: (idx: number) => {
        const t = tabs[idx];
        if (t) activateTab(t.id);
      },
    }),
    [tabs, activateTab]
  );

  useGlobalShortcuts(shortcuts);

  return (
    <AppShell
      navItems={navItems}
      activeNavId={activeView}
      onSelectNav={(id) => setActiveView(id as AppView)}
      onOpenSearch={shortcuts.onSearch}
    >
      <Suspense fallback={LOADING_FALLBACK}>
        {activeView === 'dashboard' ? <DashboardPage /> : null}
        {activeView === 'sales' ? <SalesRegisterPage onOpenEditor={(sale) => { setEditingSale(sale); setActiveView('sale-editor'); }} onNavigate={(v) => setActiveView(v)} /> : null}
        {activeView === 'sale-editor' ? <SaleEditorPage initialSale={editingSale} onDone={() => { setEditingSale(undefined); setActiveView('sales'); }} /> : null}
        {activeView === 'quotations' ? <QuotationsPage /> : null}
        {activeView === 'enquiries' ? <EnquiriesPage /> : null}
        {activeView === 'sales-returns' ? <SalesReturnsPage /> : null}
        {activeView === 'credit-notes' ? <CreditNotesPage /> : null}
        {activeView === 'customers' ? <CustomersPage /> : null}
        {activeView === 'purchases' ? <PurchasesRegisterPage onOpenEditor={(p) => { setEditingPurchase(p); setActiveView('purchase-editor'); }} /> : null}
        {activeView === 'purchase-editor' ? <PurchaseEditorPage initialPurchase={editingPurchase} onDone={() => { setEditingPurchase(undefined); setActiveView('purchases'); }} /> : null}
        {activeView === 'purchase-returns' ? <PurchaseReturnsPage /> : null}
        {activeView === 'debit-notes' ? <DebitNotesPage /> : null}
        {activeView === 'suppliers' ? <SuppliersPage /> : null}
        {activeView === 'items' ? <ItemMasterPage /> : null}
        {activeView === 'inventory' ? <InventoryGodownPage /> : null}
        {activeView === 'barcode' ? <BarcodeStudioPage /> : null}
        {activeView === 'import' ? <DataImportPage /> : null}
        {activeView === 'finance' ? <FinancePage /> : null}
        {activeView === 'banking' ? <BankingReconPage /> : null}
        {activeView === 'compliance' ? <ComplianceTallyPage /> : null}
        {activeView === 'collab' ? <CollabAiPage /> : null}
        {activeView === 'maker-checker' ? <MakerCheckerPage /> : null}
        {activeView === 'governance' ? <GovernancePage /> : null}
        {activeView === 'superadmin' ? <SuperAdminPage /> : null}
        {activeView === 'settings' ? <SettingsPage /> : null}
        {activeView === 'masters' ? <MasterDataPage /> : null}
        {activeView === 'access' ? <UserAccessPage /> : null}
        {activeView === 'profile' ? <ProfilePage onLogout={onLogout} /> : null}
        {activeView === 'ui-kit' ? <UiKitPage activeView={uiKitSubView} onSelectView={setUiKitSubView} /> : null}
      </Suspense>
      <ModalFrame open={searchOpen} size="lg" title="Global ERP Search (Ctrl+K)" icon="search" onClose={() => setSearchOpen(false)}>
        <div className="space-y-3">
          <ErpInput placeholder="Type at least 2 characters (invoice, party, item, quote)..." value={searchText} onChange={(e) => setSearchText(e.target.value)} autoFocus />
          <div className="space-y-1.5 max-h-80 overflow-y-auto text-xs">
            {(searchQ.data ?? []).map((hit, i) => (
              <div key={`${hit.module ?? 'm'}-${hit.reference ?? i}`} className="erp-card p-2.5 flex items-center justify-between gap-2">
                <div>
                  <div className="font-bold erp-mono erp-fg-primary">{hit.reference}</div>
                  <div className="erp-fg-neutral">{hit.description} {hit.detail ? `• ${hit.detail}` : ''}</div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={hit.module ?? 'ERP'} tone="info" />
                  <ErpButton
                    size="sm"
                    roleVariant="ghost"
                    onClick={() => {
                      const mod = (hit.module ?? '').toUpperCase();
                      if (mod.includes('SALE') && mod.includes('RETURN')) setActiveView('sales-returns');
                      else if (mod.includes('SALE')) setActiveView('sales');
                      else if (mod.includes('QUOT')) setActiveView('quotations');
                      else if (mod.includes('ENQ')) setActiveView('enquiries');
                      else if (mod.includes('CREDIT')) setActiveView('credit-notes');
                      else if (mod.includes('CUST')) setActiveView('customers');
                      else if (mod.includes('PURCH')) setActiveView('purchases');
                      else if (mod.includes('ITEM')) setActiveView('items');
                      setSearchOpen(false);
                    }}
                  >
                    Open
                  </ErpButton>
                </div>
              </div>
            ))}
            {searchText.trim().length >= 2 && !searchQ.isLoading && (searchQ.data ?? []).length === 0 ? (
              <p className="text-xs erp-fg-neutral m-0">No matching records found.</p>
            ) : null}
          </div>
        </div>
      </ModalFrame>
    </AppShell>
  );
}

function StandaloneUiKit({ onBackToLogin }: { onBackToLogin: () => void }) {
  const [activeSubView, setActiveSubView] = useState('register');
  const { pushToast } = useToast();
  const { tabs, activateTab } = useWorkspaceTabs();

  const shortcuts = useMemo(
    () => ({
      onSearch: () => pushToast({ tone: 'info', title: 'Global Search (Ctrl+K)', body: 'Sign in for live search.' }),
      onSettings: onBackToLogin,
      onSwitchTabIndex: (idx: number) => {
        const t = tabs[idx];
        if (t) activateTab(t.id);
      },
    }),
    [pushToast, onBackToLogin, tabs, activateTab]
  );

  useGlobalShortcuts(shortcuts);

  return (
    <AppShell
      navItems={UI_KIT_NAV}
      activeNavId={activeSubView}
      onSelectNav={setActiveSubView}
      onOpenSearch={shortcuts.onSearch}
      onOpenShortcuts={onBackToLogin}
    >
      <Suspense fallback={LOADING_FALLBACK}>
        <UiKitPage activeView={activeSubView} onSelectView={setActiveSubView} />
      </Suspense>
    </AppShell>
  );
}

function AppRoot() {
  const qc = useQueryClient();
  const [session, setSession] = useState<AuthSession | null>(null);
  const [mode, setMode] = useState<'login' | 'uikit'>(() =>
    typeof window !== 'undefined' && window.location.pathname.startsWith('/dev/ui-kit') ? 'uikit' : 'login'
  );
  const [reauthOpen, setReauthOpen] = useState(false);

  const handleAuthenticated = useCallback(async (_token: string, user?: LoginUserPayload | null) => {
    const eff = await fetchEffectiveSession(user);
    setSession(eff);
  }, []);

  const handleLogout = useCallback(async () => {
    await logoutSession();
    qc.clear();
    setSession(null);
    setMode('login');
  }, [qc]);

  const handleReauthRequired = useCallback(() => {
    setReauthOpen(true);
  }, []);

  useEffect(() => {
    configureHttpClient({
      getAccessToken: getStoredToken,
      onReauthRequired: () => {
        if (session) setReauthOpen(true);
      },
    });
  }, [session]);

  useEffect(() => {
    const token = getStoredToken();
    if (!token || session) return;
    fetchEffectiveSession()
      .then((eff) => setSession(eff))
      .catch(() => setStoredToken(null));
  }, [session]);

  if (session) {
    return (
      <AuthProvider session={session}>
        <WorkspaceTabsProvider initialTabs={[{ id: 'home', title: 'Workspace', icon: 'dashboard', route: '/', closable: false }]}>
          <AuthenticatedShell session={session} onLogout={() => void handleLogout()} onReauthRequired={handleReauthRequired} />
          <ReauthModal open={reauthOpen} username={session.username} onSuccess={() => { setReauthOpen(false); void qc.invalidateQueries(); }} onClose={() => setReauthOpen(false)} />
        </WorkspaceTabsProvider>
      </AuthProvider>
    );
  }

  if (mode === 'uikit') {
    return (
      <AuthProvider session={null}>
        <WorkspaceTabsProvider initialTabs={[{ id: 'ui-kit', title: '/dev/ui-kit', icon: 'layers', route: '/dev/ui-kit', closable: false }]}>
          <StandaloneUiKit onBackToLogin={() => setMode('login')} />
        </WorkspaceTabsProvider>
      </AuthProvider>
    );
  }

  return (
    <AuthProvider session={null}>
      <LoginPage onAuthenticated={handleAuthenticated} onOpenUiKit={() => setMode('uikit')} />
    </AuthProvider>
  );
}

export function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <SettingsProvider>
          <ToastProvider>
            <AppRoot />
          </ToastProvider>
        </SettingsProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
