import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import { useSettings } from '../settings/settingsStore';

/** Exact 6 role templates from PermissionCatalog.java (v12.0.24) */
export const ROLE_TEMPLATES = [
  'READ_ONLY',
  'SALES_STANDARD',
  'PURCHASE_STANDARD',
  'ACCOUNTS_STANDARD',
  'MANAGER_STANDARD',
  'BUSINESS_FULL',
] as const;

export type RoleTemplateKey = (typeof ROLE_TEMPLATES)[number];

/** Exact 51 module keys from PermissionCatalog.java (v12.0.24) */
export const PERMISSION_MODULES = [
  'DASHBOARD',
  'SALES',
  'SALES_CREATE',
  'SALES_RETURNS',
  'QUOTATION',
  'CUSTOMERS',
  'COMMUNICATION',
  'REMINDERS',
  'CREDIT_NOTE',
  'PURCHASE',
  'PURCHASE_CREATE',
  'PURCHASE_RETURNS',
  'SUPPLIERS',
  'DEBIT_NOTE',
  'ITEM_MASTER',
  'INVENTORY',
  'IMPORT',
  'BARCODE',
  'BANK_ENTRY',
  'EXPENSE_ENTRY',
  'BANK_STATEMENT',
  'BANK_EXPENSE',
  'GST_COMPLIANCE',
  'EWAY_BILL',
  'PURCHASE_RECON',
  'RECON_SUPPLIER',
  'GENERAL_LEDGER',
  'FINANCIAL_STATEMENTS',
  'AGING_ANALYSIS',
  'TALLY',
  'CLIENTS_DIRECTORY',
  'CLIENT_TEMPLATES',
  'MASTERS',
  'REPORTS',
  'DOWNLOADS',
  'DOCUMENT_STUDIO',
  'EXCEL_STUDIO',
  'ROLE_MANAGEMENT',
  'REGISTRATION_APPROVALS',
  'PERMISSION_MATRIX',
  'USERS',
  'SETTINGS',
  'BACKUP',
  'APPLICATION_UPDATES',
  'SAFE_ROLLBACK',
  'AUTOMATION',
  'AUDIT',
  'SYSTEM',
  'MULTI_BRANCH',
  'OFFLINE_SYNC',
  'MOBILE_APP',
  'WEB_ADMIN',
] as const;

export type PermissionModuleKey = (typeof PERMISSION_MODULES)[number];

export interface AuthSession {
  username: string;
  displayName: string;
  roles: readonly string[];
  permissions: ReadonlySet<string>;
}

interface AuthContextValue {
  session: AuthSession | null;
  hasPermission: (key: string) => boolean;
  allowedSubSection: (moduleKey: string, subKey: string) => boolean;
  isSuperAdmin: boolean;
  isAdmin: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ session, children }: { session: AuthSession | null; children: ReactNode }) {
  const isSuperAdmin = Boolean(session?.roles.includes('ROLE_SUPER_ADMIN'));
  const isAdmin = isSuperAdmin || Boolean(session?.roles.includes('ROLE_ADMIN'));

  const hasPermission = useCallback(
    (key: string) => {
      if (!session) return false;
      if (isSuperAdmin) return true;
      return session.permissions.has(key);
    },
    [session, isSuperAdmin]
  );

  const allowedSubSection = useCallback(
    (moduleKey: string, subKey: string) => {
      if (!session) return false;
      if (isSuperAdmin) return true;
      const prefix = `${moduleKey}.TAB_`;
      const explicitKey = `${prefix}${subKey}`;
      if (session.permissions.has(explicitKey)) return true;
      for (const perm of session.permissions) {
        if (perm.startsWith(prefix)) return false;
      }
      return session.permissions.has(`${moduleKey}.VIEW`);
    },
    [session, isSuperAdmin]
  );

  const value = useMemo(
    () => ({ session, hasPermission, allowedSubSection, isSuperAdmin, isAdmin }),
    [session, hasPermission, allowedSubSection, isSuperAdmin, isAdmin]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAccess(options: { permission?: string; flag?: string }): boolean {
  const { hasPermission } = useAuth();
  const { isFlagEnabled } = useSettings();
  if (options.flag && !isFlagEnabled(options.flag, true)) return false;
  if (options.permission && !hasPermission(options.permission)) return false;
  return true;
}

export function FeatureGate({
  permission,
  flag,
  fallback = null,
  children,
}: {
  permission?: string;
  flag?: string;
  fallback?: ReactNode;
  children: ReactNode;
}) {
  const allowed = useAccess({ permission, flag });
  return <>{allowed ? children : fallback}</>;
}
