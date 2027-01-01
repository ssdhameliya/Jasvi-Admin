import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell, type NavItem } from './components/layout/AppShell';
import { Classy3DTableSkeleton } from './components/erp/Classy3DLoading';
import { ToastProvider, useToast } from './components/erp/ToastProvider';
import { AppDialogProvider } from './components/erp/dialogs/AppDialogProvider';
import { ErrorBoundary } from './components/erp/ErrorBoundary';
import { AuthProvider, useAuth, type AuthSession } from './core/auth/permissions';
import { GlobalSearchModal } from './components/erp/GlobalSearchModal';
import { NotificationCenterModal } from './components/erp/NotificationCenterModal';
import { ModalFrame, ScreenGuidanceModal } from './components/erp/dialogs/ErpModals';
import { getScreenGuide } from './core/help/screenGuides';
import type { ActionMenuItem } from './components/erp/ActionMenu';
import {
  fetchEffectiveSession,
  getStoredToken,
  logoutSession,
  setStoredToken,
  type LicenseStatusDto,
  type LoginUserPayload,
} from './core/auth/authApi';
import { apiRequest, configureHttpClient } from './core/api/httpClient';
import { SettingsProvider, useSettings } from './core/settings/settingsStore';
import { ThemeProvider } from './core/ui/ThemeProvider';
import { WorkspaceTabsProvider, useWorkspaceTabs } from './core/navigation/workspaceTabs';
import { DeepLinkProvider, parseHashRoute, writeHashRoute, type DeepLinkView } from './core/navigation/deepLinkRouter';
import { useGlobalShortcuts } from './core/keyboard/shortcuts';
import { LoginPage } from './features/auth/LoginPage';
import { LicenseActivationModal } from './features/auth/AuthDialogs';
import { ReauthModal } from './features/auth/ReauthModal';
import { StartupSplash, type StartupProbeResult } from './features/auth/StartupSplash';
import type { MakerCheckerSummaryDto } from './core/api/governanceTypes';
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
const DownloadsPage = lazy(() => import('./features/downloads/DownloadsPage').then((m) => ({ default: m.DownloadsPage })));
const ReportsPage = lazy(() => import('./features/reports/ReportsPage').then((m) => ({ default: m.ReportsPage })));
const TemplateStudiosPage = lazy(() => import('./features/studios/TemplateStudiosPage').then((m) => ({ default: m.TemplateStudiosPage })));
const FinancePage = lazy(() => import('./features/finance/FinancePage').then((m) => ({ default: m.FinancePage })));
const BankingReconPage = lazy(() => import('./features/banking/BankingReconPage').then((m) => ({ default: m.BankingReconPage })));
const ComplianceTallyPage = lazy(() => import('./features/compliance/ComplianceTallyPage').then((m) => ({ default: m.ComplianceTallyPage })));
const ClientsDirectoryPage = lazy(() => import('./features/compliance/ClientsDirectoryPage').then((m) => ({ default: m.ClientsDirectoryPage })));
const ClientTemplatesPage = lazy(() => import('./features/compliance/ClientTemplatesPage').then((m) => ({ default: m.ClientTemplatesPage })));
const CollabAiPage = lazy(() => import('./features/collab/CollabAiPage').then((m) => ({ default: m.CollabAiPage })));
const SuperAdminPage = lazy(() => import('./features/superadmin/SuperAdminPage').then((m) => ({ default: m.SuperAdminPage })));
const RemindersPage = lazy(() => import('./features/reminders/RemindersPage').then((m) => ({ default: m.RemindersPage })));
const CommunicationCenterPage = lazy(() => import('./features/communications/CommunicationCenterPage').then((m) => ({ default: m.CommunicationCenterPage })));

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
  | 'general-ledger'
  | 'financial-statements'
  | 'aging-analysis'
  | 'settlements'
  | 'banking'
  | 'bank-entry'
  | 'expense-entry'
  | 'bank-statement'
  | 'bank-brs'
  | 'purchase-recon'
  | 'recon-supplier'
  | 'compliance'
  | 'gst-compliance'
  | 'eway-bill'
  | 'tally-batches'
  | 'clients-directory'
  | 'client-templates'
  | 'collab'
  | 'maker-checker'
  | 'governance'
  | 'audit-trail'
  | 'automation'
  | 'backup-restore'
  | 'diagnostics'
  | 'downloads'
  | 'reports'
  | 'document-studio'
  | 'excel-studio'
  | 'reminders'
  | 'communications'
  | 'remote-access'
  | 'server-telemetry'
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

const LOADING_FALLBACK = <Classy3DTableSkeleton title="Loading Module…" subtitle="Preparing Jasvi Cloud ERP workspace…" />;

function AuthenticatedShell({
  session,
  onLogout,
  onReauthRequired,
  activeView,
  setActiveView,
}: {
  session: AuthSession;
  onLogout: () => void;
  onReauthRequired: () => void;
  activeView: AppView;
  setActiveView: (v: AppView) => void;
}) {
  const [editingSale, setEditingSale] = useState<SaleDto | undefined>(undefined);
  const [editingPurchase, setEditingPurchase] = useState<PurchaseDto | undefined>(undefined);
  const [uiKitSubView, setUiKitSubView] = useState('register');
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [licenseOpen, setLicenseOpen] = useState(false);
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { hydrateFromServer, isFlagEnabled } = useSettings();
  const { tabs, activateTab } = useWorkspaceTabs();
  const { isSuperAdmin, isAdmin, hasPermission } = useAuth();
  const glModuleEnabled = isFlagEnabled('module.gl.enabled', true);
  const gstModuleEnabled = isFlagEnabled('module.gst.enabled', true);
  const hydratedRef = useRef(false);

  const navigateView = useCallback((v: AppView) => {
    setActiveView(v);
    writeHashRoute(v);
  }, [setActiveView]);

  useEffect(() => {
    const onHash = () => {
      const parsed = parseHashRoute();
      if (parsed.view) {
        setActiveView(parsed.view as AppView);
      }
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [setActiveView]);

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

  const canViewUsers =
    isAdmin ||
    hasPermission('USERS.VIEW') ||
    hasPermission('USERS.MANAGE_ROLES') ||
    hasPermission('USERS.MANAGE_PERMISSIONS') ||
    hasPermission('USERS.APPROVE_REGISTRATION');
  const canViewSettings = isAdmin || hasPermission('SETTINGS.VIEW');
  const canViewRemote = isSuperAdmin || isAdmin;
  const canViewTelemetry = isSuperAdmin || isAdmin || hasPermission('SETTINGS.VIEW') || hasPermission('SYSTEM.VIEW');

  const mcSummary = useQuery({
    queryKey: ['maker-checker', 'summary', 'shell'],
    refetchInterval: 30_000,
    enabled: canViewSettings || canViewUsers,
    queryFn: async ({ signal }) =>
      (await apiRequest<MakerCheckerSummaryDto>('/api/maker-checker/summary', { signal })).data,
  });

  const profileMeta = useQuery({
    queryKey: ['profile', 'avatar-meta'],
    staleTime: 60_000,
    queryFn: async ({ signal }) =>
      (await apiRequest<{ avatarData?: string }>('/api/profile', { signal })).data,
  });

  const licenseQuery = useQuery({
    queryKey: ['license', 'status'],
    enabled: licenseOpen,
    queryFn: async ({ signal }) =>
      (await apiRequest<LicenseStatusDto>('/api/license/status', { signal })).data ?? null,
  });

  const navItems = useMemo<NavItem[]>(() => {
    const canView = (id: AppView): boolean => {
      if (id === 'superadmin') return isSuperAdmin;
      if (id === 'remote-access') return canViewRemote;
      if (id === 'server-telemetry') return canViewTelemetry;
      if (id === 'access') return canViewUsers;
      if (id === 'masters') return isAdmin || hasPermission('MASTERS.VIEW');
      if (id === 'items') return isAdmin || hasPermission('ITEM_MASTER.VIEW') || hasPermission('INVENTORY.VIEW');
      if (id === 'inventory') return isAdmin || hasPermission('INVENTORY.VIEW');
      if (id === 'barcode') return isAdmin || hasPermission('BARCODE.VIEW') || hasPermission('BARCODE.PRINT');
      if (id === 'import') return isAdmin || hasPermission('IMPORT.VIEW') || hasPermission('IMPORT.EXECUTE');
      if (id === 'sales') return isAdmin || hasPermission('SALES.VIEW');
      if (id === 'sale-editor') return isAdmin || hasPermission('SALES_CREATE.VIEW') || hasPermission('SALES.CREATE');
      if (id === 'sales-returns') return isAdmin || hasPermission('SALES_RETURNS.VIEW') || hasPermission('SALES.VIEW');
      if (id === 'credit-notes') return isAdmin || hasPermission('CREDIT_NOTE.VIEW') || hasPermission('SALES_RETURNS.VIEW');
      if (id === 'quotations') return isAdmin || hasPermission('QUOTATION.VIEW');
      if (id === 'enquiries') return isAdmin || hasPermission('QUOTATION.VIEW') || hasPermission('CUSTOMERS.VIEW');
      if (id === 'customers') return isAdmin || hasPermission('CUSTOMERS.VIEW');
      if (id === 'purchases') return isAdmin || hasPermission('PURCHASE.VIEW');
      if (id === 'purchase-editor') return isAdmin || hasPermission('PURCHASE_CREATE.VIEW') || hasPermission('PURCHASE.CREATE');
      if (id === 'purchase-returns') return isAdmin || hasPermission('PURCHASE_RETURNS.VIEW') || hasPermission('PURCHASE.VIEW');
      if (id === 'debit-notes') return isAdmin || hasPermission('DEBIT_NOTE.VIEW') || hasPermission('PURCHASE_RETURNS.VIEW');
      if (id === 'suppliers') return isAdmin || hasPermission('SUPPLIERS.VIEW');
      if (id === 'reminders') return isAdmin || hasPermission('REMINDERS.VIEW');
      if (id === 'communications') return isAdmin || hasPermission('COMMUNICATION.VIEW');
      if (id === 'reports') return isAdmin || hasPermission('REPORTS.VIEW');
      if (id === 'document-studio') return isAdmin || hasPermission('DOCUMENT_STUDIO.VIEW') || canViewSettings;
      if (id === 'excel-studio') return isAdmin || hasPermission('EXCEL_STUDIO.VIEW') || canViewSettings;
      if (id === 'downloads') return isAdmin || hasPermission('DOWNLOADS.VIEW');
      if (id === 'bank-entry') return isAdmin || hasPermission('BANK_ENTRY.VIEW') || hasPermission('BANK_EXPENSE.VIEW');
      if (id === 'expense-entry') return isAdmin || hasPermission('EXPENSE_ENTRY.VIEW') || hasPermission('BANK_EXPENSE.VIEW');
      if (id === 'bank-statement' || id === 'bank-brs') return isAdmin || hasPermission('BANK_STATEMENT.VIEW') || hasPermission('BANK_EXPENSE.VIEW');
      if (id === 'purchase-recon') return isAdmin || hasPermission('PURCHASE_RECON.VIEW') || hasPermission('BANK_EXPENSE.VIEW');
      if (id === 'recon-supplier') return isAdmin || hasPermission('RECON_SUPPLIER.VIEW') || hasPermission('BANK_EXPENSE.VIEW');
      if (id === 'tally-batches' || id === 'clients-directory' || id === 'client-templates') return isAdmin || hasPermission('TALLY.VIEW');
      if (id === 'general-ledger') return glModuleEnabled && (isAdmin || hasPermission('GENERAL_LEDGER.VIEW'));
      if (id === 'financial-statements') return glModuleEnabled && (isAdmin || hasPermission('FINANCIAL_STATEMENTS.VIEW'));
      if (id === 'aging-analysis' || id === 'settlements') return glModuleEnabled && (isAdmin || hasPermission('AGING_ANALYSIS.VIEW') || hasPermission('GENERAL_LEDGER.VIEW'));
      if (id === 'gst-compliance') return gstModuleEnabled && (isAdmin || hasPermission('GST_COMPLIANCE.VIEW'));
      if (id === 'eway-bill') return gstModuleEnabled && (isAdmin || hasPermission('EWAY_BILL.VIEW'));
      if (id === 'automation') return isAdmin || hasPermission('AUTOMATION.VIEW') || canViewSettings;
      if (id === 'audit-trail') return isAdmin || hasPermission('AUDIT.VIEW') || canViewSettings;
      if (id === 'backup-restore') return isAdmin || hasPermission('BACKUP.VIEW') || canViewSettings;
      if (id === 'diagnostics') return isAdmin || hasPermission('SYSTEM.VIEW') || canViewSettings;
      if (id === 'settings' || id === 'governance' || id === 'maker-checker') return canViewSettings;
      if (id === 'ui-kit') return isAdmin;
      return true;
    };
    // Exact 1:1 Jasvi-Desktop Dashboard.fxml sidebar hierarchy:
    // direct top-level links + collapsible parent accordion groups (no nested page sub-sidebars).
    const all: NavItem[] = [
      { id: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
      { id: 'reminders', label: 'Reminder Center', icon: 'clock', badge: shellCounts.data?.reminders },
      { id: 'sales', label: 'Sales Register', group: 'Sales', icon: 'sales' },
      { id: 'sale-editor', label: 'Create Sale', group: 'Sales', icon: 'create' },
      { id: 'sales-returns', label: 'Sales Return Register', group: 'Sales', icon: 'return' },
      { id: 'credit-notes', label: 'Credit Note Register', group: 'Sales', icon: 'wallet' },
      { id: 'quotations', label: 'Quotations', group: 'Sales', icon: 'quotation' },
      { id: 'enquiries', label: 'Website Enquiries', group: 'Sales', icon: 'chat' },
      { id: 'purchases', label: 'Purchase Register', group: 'Purchase', icon: 'purchase' },
      { id: 'purchase-editor', label: 'Create Purchase', group: 'Purchase', icon: 'create' },
      { id: 'purchase-returns', label: 'Purchase Return Register', group: 'Purchase', icon: 'return' },
      { id: 'debit-notes', label: 'Debit Note Register', group: 'Purchase', icon: 'wallet' },
      { id: 'items', label: 'Item Master', icon: 'item' },
      { id: 'masters', label: 'Masters', icon: 'folder' },
      { id: 'bank-entry', label: 'Bank Entry', group: 'Bank & Expense', icon: 'bank' },
      { id: 'expense-entry', label: 'Expense Entry', group: 'Bank & Expense', icon: 'payment' },
      { id: 'bank-statement', label: 'Bank Statement', group: 'Bank & Expense', icon: 'reconcile' },
      { id: 'bank-brs', label: 'BRS Reconciliation', group: 'Bank & Expense', icon: 'statement' },
      { id: 'purchase-recon', label: 'Purchase Recon', group: 'Bank & Expense', icon: 'approve' },
      { id: 'recon-supplier', label: 'Recon Supplier', group: 'Bank & Expense', icon: 'supplier' },
      { id: 'tally-batches', label: 'Bill to Tally', group: 'Bill to Tally', icon: 'transfer' },
      { id: 'clients-directory', label: 'Clients Directory', group: 'Bill to Tally', icon: 'supplier' },
      { id: 'client-templates', label: 'Client Templates', group: 'Bill to Tally', icon: 'folder' },
      { id: 'general-ledger', label: 'General Ledger', group: 'Finance & Accounts', icon: 'ledger' },
      { id: 'financial-statements', label: 'Financial Statements', group: 'Finance & Accounts', icon: 'statement' },
      { id: 'aging-analysis', label: 'Aging Analysis', group: 'Finance & Accounts', icon: 'clock' },
      { id: 'settlements', label: 'Bill-by-Bill Settlements', group: 'Finance & Accounts', icon: 'payment' },
      { id: 'gst-compliance', label: 'GST Compliance', group: 'GST & Compliance', icon: 'tax' },
      { id: 'eway-bill', label: 'E-Way Bill & E-Invoice', group: 'GST & Compliance', icon: 'challan' },
      { id: 'automation', label: 'Automation Center', icon: 'activity' },
      { id: 'import', label: 'Data Import', icon: 'import' },
      { id: 'inventory', label: 'Inventory', icon: 'warehouse' },
      { id: 'barcode', label: 'Barcode Studio', icon: 'barcode' },
      { id: 'customers', label: 'CRM / Customers', icon: 'customer' },
      { id: 'suppliers', label: 'HRM / Suppliers', icon: 'supplier' },
      { id: 'reports', label: 'Reports', icon: 'statement' },
      { id: 'downloads', label: 'Downloads', icon: 'export' },
      { id: 'communications', label: 'Communication Center', icon: 'email' },
      { id: 'document-studio', label: 'Document Studio', icon: 'pdf' },
      { id: 'excel-studio', label: 'Excel Studio', icon: 'excel' },
      { id: 'maker-checker', label: 'Maker / Checker Queue', icon: 'makerChecker', badge: mcSummary.data?.totalPending },
      { id: 'access', label: 'User Access', icon: 'userCheck' },
      { id: 'audit-trail', label: 'Audit Trail', icon: 'audit' },
      { id: 'diagnostics', label: 'System Diagnostics', icon: 'diagnostic' },
      { id: 'collab', label: 'Communication & AI', icon: 'ai' },
      { id: 'settings', label: 'Settings', icon: 'settings' },
      { id: 'backup-restore', label: 'Backup & Restore', icon: 'database' },
      { id: 'superadmin', label: 'Super Admin & Cloud', icon: 'company' },
      { id: 'remote-access', label: 'Remote Branch Gateway', icon: 'transfer' },
      { id: 'server-telemetry', label: 'Server Telemetry', icon: 'activity' },
      { id: 'profile', label: session.displayName, icon: 'customer' },
      { id: 'ui-kit', label: 'UI Kit Sandbox', icon: 'layers' },
    ];
    return all.filter((item) => canView(item.id as AppView));
  }, [session.displayName, shellCounts.data, mcSummary.data?.totalPending, isSuperAdmin, isAdmin, hasPermission, glModuleEnabled, gstModuleEnabled, canViewRemote, canViewTelemetry, canViewUsers, canViewSettings]);

  const userMenuItems = useMemo<ActionMenuItem[]>(() => {
    const items: ActionMenuItem[] = [];
    if (isSuperAdmin) {
      items.push({ id: 'sa-registry', label: 'Master Client Registry', icon: 'company', onSelect: () => navigateView('superadmin') });
    }
    items.push(
      { id: 'my-profile', label: 'My Profile', icon: 'customer', dividerBefore: isSuperAdmin, onSelect: () => navigateView('profile') },
      { id: 'settings', label: 'Settings', icon: 'settings', onSelect: () => navigateView('settings') },
      { id: 'backup-restore', label: 'Backup & Restore', icon: 'database', onSelect: () => navigateView('backup-restore') },
      { id: 'downloads', label: 'Downloads & Transfers', icon: 'export', onSelect: () => navigateView('downloads') },
      ...(isSuperAdmin || isAdmin
        ? [{ id: 'remote-gateway', label: 'Remote Branch Gateway...', icon: 'transfer' as const, onSelect: () => navigateView('remote-access') }]
        : []),
      ...(isSuperAdmin
        ? [{ id: 'telemetry', label: 'Server Telemetry', icon: 'activity' as const, onSelect: () => navigateView('server-telemetry') }]
        : []),
      { id: 'reminders', label: 'Reminder Center', icon: 'clock', onSelect: () => navigateView('reminders') },
      ...(canViewUsers
        ? [{ id: 'user-access', label: 'User Access', icon: 'userCheck' as const, onSelect: () => navigateView('access') }]
        : []),
      { id: 'data-import', label: 'Data Import', icon: 'import', onSelect: () => navigateView('import') },
      { id: 'subscription', label: 'Subscription & Licensing', icon: 'key', dividerBefore: true, onSelect: () => setLicenseOpen(true) },
      { id: 'change-password', label: 'Change Password', icon: 'lock', onSelect: () => navigateView('profile') },
      { id: 'logout', label: 'Logout', icon: 'logout', dividerBefore: true, onSelect: onLogout }
    );
    return items;
  }, [isSuperAdmin, isAdmin, canViewUsers, navigateView, onLogout]);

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
      onSelectNav={(id) => navigateView(id as AppView)}
      onOpenSearch={shortcuts.onSearch}
      onNewSale={() => { setEditingSale(undefined); navigateView('sale-editor'); }}
      onOpenReminders={() => navigateView('reminders')}
      onOpenNotifications={() => setNotifOpen(true)}
      onOpenEmailCenter={() => navigateView('communications')}
      onOpenDiagnostics={isAdmin || hasPermission('SETTINGS.VIEW') ? () => navigateView('diagnostics') : undefined}
      onOpenMakerChecker={isAdmin || hasPermission('SETTINGS.VIEW') ? () => navigateView('maker-checker') : undefined}
      onOpenHelp={() => setHelpOpen(true)}
      onOpenShortcuts={() => setShortcutsOpen(true)}
      notificationCount={shellCounts.data?.notifications ?? 0}
      reminderCount={shellCounts.data?.reminders ?? 0}
      emailCount={shellCounts.data?.email ?? 0}
      makerCheckerCount={mcSummary.data?.totalPending ?? 0}
      userMenu={{
        displayName: session.displayName,
        username: session.username,
        avatarData: profileMeta.data?.avatarData ?? null,
        menuItems: userMenuItems,
      }}
    >
      <Suspense fallback={LOADING_FALLBACK}>
        {activeView === 'dashboard' ? <DashboardPage /> : null}
        {activeView === 'sales' ? <SalesRegisterPage onOpenEditor={(sale) => { setEditingSale(sale); navigateView('sale-editor'); }} onNavigate={(v) => navigateView(v)} /> : null}
        {activeView === 'sale-editor' ? <SaleEditorPage initialSale={editingSale} onDone={() => { setEditingSale(undefined); navigateView('sales'); }} /> : null}
        {activeView === 'quotations' ? <QuotationsPage /> : null}
        {activeView === 'enquiries' ? <EnquiriesPage /> : null}
        {activeView === 'sales-returns' ? <SalesReturnsPage /> : null}
        {activeView === 'credit-notes' ? <CreditNotesPage /> : null}
        {activeView === 'customers' ? <CustomersPage /> : null}
        {activeView === 'purchases' ? <PurchasesRegisterPage onOpenEditor={(p) => { setEditingPurchase(p); navigateView('purchase-editor'); }} /> : null}
        {activeView === 'purchase-editor' ? <PurchaseEditorPage initialPurchase={editingPurchase} onDone={() => { setEditingPurchase(undefined); navigateView('purchases'); }} /> : null}
        {activeView === 'purchase-returns' ? <PurchaseReturnsPage /> : null}
        {activeView === 'debit-notes' ? <DebitNotesPage /> : null}
        {activeView === 'suppliers' ? <SuppliersPage /> : null}
        {activeView === 'items' ? <ItemMasterPage /> : null}
        {activeView === 'inventory' ? <InventoryGodownPage /> : null}
        {activeView === 'barcode' ? <BarcodeStudioPage /> : null}
        {activeView === 'import' ? <DataImportPage /> : null}
        {activeView === 'finance' || activeView === 'general-ledger' ? <FinancePage key="GL" view="GL" /> : null}
        {activeView === 'financial-statements' ? <FinancePage key="STATEMENTS" view="STATEMENTS" /> : null}
        {activeView === 'aging-analysis' ? <FinancePage key="AGING" view="AGING" /> : null}
        {activeView === 'settlements' ? <FinancePage key="SETTLEMENTS" view="SETTLEMENTS" /> : null}
        {activeView === 'banking' || activeView === 'bank-statement' ? <BankingReconPage key="STATEMENT" view="STATEMENT" /> : null}
        {activeView === 'bank-brs' ? <BankingReconPage key="BRS" view="BRS" /> : null}
        {activeView === 'bank-entry' ? <BankingReconPage key="BANK_ENTRY" view="BANK_ENTRY" /> : null}
        {activeView === 'expense-entry' ? <BankingReconPage key="EXPENSE_ENTRY" view="EXPENSE_ENTRY" /> : null}
        {activeView === 'purchase-recon' ? <BankingReconPage key="PURCHASE_RECON" view="PURCHASE_RECON" /> : null}
        {activeView === 'recon-supplier' ? <BankingReconPage key="RECON_SUPPLIERS" view="RECON_SUPPLIERS" /> : null}
        {activeView === 'compliance' || activeView === 'gst-compliance' ? <ComplianceTallyPage key="GSTR2B" initialTab="GSTR2B" /> : null}
        {activeView === 'eway-bill' ? <ComplianceTallyPage key="EWAY" initialTab="EWAY" /> : null}
        {activeView === 'tally-batches' ? <ComplianceTallyPage key="TALLY" initialTab="TALLY" /> : null}
        {activeView === 'clients-directory' ? <ClientsDirectoryPage /> : null}
        {activeView === 'client-templates' ? <ClientTemplatesPage /> : null}
        {activeView === 'collab' ? <CollabAiPage /> : null}
        {activeView === 'maker-checker' ? <MakerCheckerPage /> : null}
        {activeView === 'reports' ? <ReportsPage /> : null}
        {activeView === 'document-studio' ? <TemplateStudiosPage key="DOCUMENT" mode="DOCUMENT" /> : null}
        {activeView === 'excel-studio' ? <TemplateStudiosPage key="EXCEL" mode="EXCEL" /> : null}
        {activeView === 'downloads' ? <DownloadsPage /> : null}
        {activeView === 'reminders' ? <RemindersPage /> : null}
        {activeView === 'communications' ? <CommunicationCenterPage /> : null}
        {activeView === 'governance' || activeView === 'audit-trail' ? <GovernancePage key="AUDIT" initialTab="AUDIT" /> : null}
        {activeView === 'automation' ? <GovernancePage key="AUTOMATION" initialTab="AUTOMATION" /> : null}
        {activeView === 'backup-restore' ? <GovernancePage key="BACKUPS" initialTab="BACKUPS" /> : null}
        {activeView === 'diagnostics' ? <GovernancePage key="DIAGNOSTICS" initialTab="DIAGNOSTICS" /> : null}
        {activeView === 'superadmin' ? (isSuperAdmin ? <SuperAdminPage key="CLIENTS" initialView="CLIENTS" /> : <div className="erp-card p-6 erp-tone-danger font-semibold">Access Restricted — Super Admin only.</div>) : null}
        {activeView === 'remote-access' ? (canViewRemote ? <SuperAdminPage key="REMOTE" initialView="REMOTE" /> : <div className="erp-card p-6 erp-tone-danger font-semibold">Access Restricted — Admin or Super Admin only.</div>) : null}
        {activeView === 'server-telemetry' ? (canViewTelemetry ? <SuperAdminPage key="TELEMETRY" initialView="TELEMETRY" /> : <div className="erp-card p-6 erp-tone-danger font-semibold">Access Restricted — Administrator permission required.</div>) : null}
        {activeView === 'settings' ? <SettingsPage /> : null}
        {activeView === 'masters' ? <MasterDataPage /> : null}
        {activeView === 'access' ? (canViewUsers ? <UserAccessPage /> : <div className="erp-card p-6 erp-tone-danger font-semibold">Access Restricted — USERS.VIEW permission required.</div>) : null}
        {activeView === 'profile' ? <ProfilePage onLogout={onLogout} onAvatarChanged={() => void qc.invalidateQueries({ queryKey: ['profile', 'avatar-meta'] })} /> : null}
        {activeView === 'ui-kit' ? <UiKitPage activeView={uiKitSubView} onSelectView={setUiKitSubView} /> : null}
      </Suspense>
      <GlobalSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />
      <NotificationCenterModal open={notifOpen} onClose={() => setNotifOpen(false)} />
      <LicenseActivationModal
        open={licenseOpen}
        license={licenseQuery.data ?? null}
        onRefreshed={() => void qc.invalidateQueries({ queryKey: ['license', 'status'] })}
        onClose={() => setLicenseOpen(false)}
      />
      <ScreenGuidanceModal
        open={helpOpen}
        {...getScreenGuide(activeView)}
        onClose={() => setHelpOpen(false)}
      />
      <ModalFrame open={shortcutsOpen} title="Keyboard Shortcuts" icon="key" size="sm" onClose={() => setShortcutsOpen(false)}>
        <div className="space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2"><span>Global Search</span><span className="erp-mono font-bold">Ctrl + K</span></div>
          <div className="flex items-center justify-between gap-2"><span>Toggle Sidebar Pin</span><span className="erp-mono font-bold">Ctrl + B</span></div>
          <div className="flex items-center justify-between gap-2"><span>Open Settings</span><span className="erp-mono font-bold">Ctrl + ,</span></div>
          <div className="flex items-center justify-between gap-2"><span>Switch Workspace Tab</span><span className="erp-mono font-bold">Ctrl + 1..9</span></div>
          <div className="flex items-center justify-between gap-2"><span>Close Active Modal</span><span className="erp-mono font-bold">Esc</span></div>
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
  const [activeView, setActiveView] = useState<AppView>(() => (parseHashRoute().view as AppView | null) ?? 'dashboard');
  const [startupDone, setStartupDone] = useState<boolean>(() => Boolean(getStoredToken()));
  const [startupProbe, setStartupProbe] = useState<StartupProbeResult | null>(null);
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
          <DeepLinkProvider onNavigateView={(v: DeepLinkView) => setActiveView(v as AppView)}>
            <AuthenticatedShell
              session={session}
              onLogout={() => void handleLogout()}
              onReauthRequired={handleReauthRequired}
              activeView={activeView}
              setActiveView={setActiveView}
            />
            <ReauthModal open={reauthOpen} username={session.username} onSuccess={() => { setReauthOpen(false); void qc.invalidateQueries(); }} onClose={() => setReauthOpen(false)} />
          </DeepLinkProvider>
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

  if (!startupDone) {
    return (
      <AuthProvider session={null}>
        <StartupSplash
          onReady={(probe) => {
            setStartupProbe(probe);
            setStartupDone(true);
          }}
        />
      </AuthProvider>
    );
  }

  return (
    <AuthProvider session={null}>
      <LoginPage
        initialLicense={startupProbe?.license ?? null}
        initialSetup={startupProbe?.setup ?? null}
        onAuthenticated={handleAuthenticated}
      />
    </AuthProvider>
  );
}

export function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <SettingsProvider>
          <ToastProvider>
            <AppDialogProvider>
              <AppRoot />
            </AppDialogProvider>
          </ToastProvider>
        </SettingsProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
