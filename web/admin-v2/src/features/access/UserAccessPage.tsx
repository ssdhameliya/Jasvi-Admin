import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu, type ActionMenuItem } from '../../components/erp/ActionMenu';
import {
  ErpButton,
  ErpInput,
  ErpSelect,
  ErpToggleSwitch,
  FormField,
  StatusBadge,
} from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { ExportMenu } from '../../components/erp/ExportMenu';
import { KpiCardRow } from '../../components/erp/KpiCardRow';
import { useToast } from '../../components/erp/ToastProvider';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { MasterCrudTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import { PERMISSION_MODULES, ROLE_TEMPLATES, useAuth } from '../../core/auth/permissions';
import { formatBusinessDateTime } from '../../core/clock/businessClock';
import { triggerCsvDownload, triggerXlsxDownload } from '../../core/export/exportCsv';
import { openPrintableRegisterPdf, recordDownloadTransfer } from '../../core/export/exportRegister';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';

const SALES_TPL_MODULES = new Set(['DASHBOARD', 'SALES', 'SALES_CREATE', 'SALES_RETURNS', 'QUOTATION', 'CUSTOMERS', 'COMMUNICATION', 'REMINDERS', 'REPORTS', 'INVENTORY', 'CREDIT_NOTE']);
const PURCHASE_TPL_MODULES = new Set(['DASHBOARD', 'PURCHASE', 'PURCHASE_CREATE', 'PURCHASE_RETURNS', 'DEBIT_NOTE', 'SUPPLIERS', 'INVENTORY', 'ITEM_MASTER', 'BARCODE', 'PURCHASE_RECON', 'RECON_SUPPLIER', 'REPORTS']);
const ACCOUNTS_TPL_MODULES = new Set(['DASHBOARD', 'GENERAL_LEDGER', 'FINANCIAL_STATEMENTS', 'AGING_ANALYSIS', 'BANK_ENTRY', 'EXPENSE_ENTRY', 'BANK_STATEMENT', 'BANK_EXPENSE', 'GST_COMPLIANCE', 'EWAY_BILL', 'PURCHASE_RECON', 'RECON_SUPPLIER', 'TALLY', 'CLIENTS_DIRECTORY', 'CLIENT_TEMPLATES', 'SALES', 'PURCHASE', 'CREDIT_NOTE', 'DEBIT_NOTE', 'CUSTOMERS', 'SUPPLIERS', 'REPORTS']);
const ADMIN_TPL_MODULES = new Set(['USERS', 'ROLE_MANAGEMENT', 'REGISTRATION_APPROVALS', 'PERMISSION_MATRIX', 'SETTINGS', 'BACKUP', 'APPLICATION_UPDATES', 'SAFE_ROLLBACK', 'AUTOMATION', 'AUDIT', 'SYSTEM']);

/** Exact 1:1 mirror of PermissionCatalog.templateAllows() in Jasvi-Desktop v12.0.24 */
function templateAllows(templateKey: string, modRaw: string, actRaw: string): boolean {
  const m = modRaw.trim().toUpperCase();
  const a = actRaw.trim().toUpperCase();
  switch (templateKey.trim().toUpperCase()) {
    case 'READ_ONLY':
      return !ADMIN_TPL_MODULES.has(m) && a === 'VIEW';
    case 'SALES_STANDARD':
      if (!SALES_TPL_MODULES.has(m)) return false;
      if (m === 'DASHBOARD' || m === 'REPORTS' || m === 'INVENTORY') return a === 'VIEW' || a === 'EXPORT';
      if (m === 'REMINDERS') return ['VIEW', 'CREATE', 'EDIT', 'COMPLETE', 'SNOOZE'].includes(a);
      if (m === 'COMMUNICATION') return ['VIEW', 'CREATE', 'EDIT', 'RESEND'].includes(a);
      return ['VIEW', 'CREATE', 'EDIT', 'EXPORT'].includes(a);
    case 'PURCHASE_STANDARD':
      if (!PURCHASE_TPL_MODULES.has(m)) return false;
      if (m === 'DASHBOARD' || m === 'REPORTS' || m === 'PURCHASE_RECON' || m === 'RECON_SUPPLIER') return a === 'VIEW' || a === 'EXPORT';
      return ['VIEW', 'CREATE', 'EDIT', 'EXPORT', 'PRINT', 'RECORD_PAYMENT', 'SAVE_DRAFT', 'COST_VIEW', 'PRINT_BARCODE', 'REFUND_SETTLE', 'CANCEL', 'DUPLICATE'].includes(a);
    case 'ACCOUNTS_STANDARD':
      if (!ACCOUNTS_TPL_MODULES.has(m)) return false;
      if (m === 'SALES' || m === 'PURCHASE' || m === 'CUSTOMERS' || m === 'SUPPLIERS') return a === 'VIEW' || a === 'EXPORT' || a === 'PRINT';
      return a !== 'DELETE';
    case 'MANAGER_STANDARD':
      if (ADMIN_TPL_MODULES.has(m)) return false;
      if (m === 'DOCUMENT_STUDIO') return ['VIEW', 'CREATE', 'EDIT', 'EXPORT_PDF', 'MANAGE_TEMPLATES'].includes(a);
      if (m === 'BANK_EXPENSE') return ['VIEW', 'CREATE', 'EDIT', 'EXPORT', 'RECONCILE', 'APPROVE'].includes(a);
      if (m === 'GST_COMPLIANCE') return ['VIEW', 'EXPORT', 'RECONCILE', 'POST_GL'].includes(a);
      if (m === 'GENERAL_LEDGER') return ['VIEW', 'CREATE_JOURNAL', 'POST_JOURNAL', 'REVERSE_JOURNAL', 'CREATE_ACCOUNT', 'EDIT_ACCOUNT', 'EXPORT'].includes(a);
      return a !== 'DELETE' || ['SALES', 'PURCHASE', 'QUOTATION', 'CUSTOMERS', 'SUPPLIERS', 'INVENTORY', 'MASTERS'].includes(m);
    case 'BUSINESS_FULL':
      return !ADMIN_TPL_MODULES.has(m);
    default:
      return false;
  }
}

interface UserRow {
  id: number | string;
  username?: string;
  fullName?: string;
  email?: string;
  phone?: string;
  role?: string;
  department?: string;
  branch?: string;
  accessLevel?: string;
  active?: boolean;
  locked?: boolean;
  mfaEnabled?: boolean;
  mfaStatus?: string;
  lastLogin?: string;
  companyName?: string;
  companyCode?: string;
  mobileAccessEnabled?: boolean;
  webAccessEnabled?: boolean;
  rowVersion?: number;
}

interface RoleRow {
  id: number | string;
  code?: string;
  name?: string;
  displayName?: string;
  description?: string;
  active?: boolean;
  userCount?: number;
}

interface RegistrationRoleDto {
  code?: string;
  displayName?: string;
}

interface PermissionTargetDto {
  targetKey: string;
  targetType?: string;
  roleCode: string;
  companyCode?: string;
  companyName?: string;
  tier?: string;
  adminUsername?: string;
  userCount?: number;
  machineCount?: number;
  machineSummary?: string;
  modeSummary?: string;
}

interface PermissionEntryDto {
  id?: number;
  permissionKey?: string;
  module?: string;
  action?: string;
  description?: string;
  allowed?: boolean;
  granted?: boolean;
}

interface PermissionSetDto {
  rowVersion?: number;
  permissions?: PermissionEntryDto[];
}

interface RegistrationRow {
  id: number | string;
  username?: string;
  fullName?: string;
  email?: string;
  requestedRole?: string;
  role?: string;
  emailVerified?: boolean;
  mfaVerified?: boolean;
  companyName?: string;
  companyCode?: string;
  machineId?: string;
  notifiedAdmins?: string;
  requestedAt?: string;
  status?: string;
  rowVersion?: number;
}

type TabKey = 'USERS' | 'ROLES' | 'MATRIX' | 'REGISTRATIONS';

function permKeyOf(p: PermissionEntryDto, idx = 0): string {
  return p.permissionKey ?? (p.module && p.action ? `${p.module}.${p.action}` : String(idx));
}

export function UserAccessPage() {
  const [tab, setTab] = useState<TabKey>('USERS');
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState('');
  const [userModal, setUserModal] = useState<Partial<UserRow> | null>(null);
  const [userPassword, setUserPassword] = useState('');
  const [resetPwdUser, setResetPwdUser] = useState<UserRow | null>(null);
  const [newPwd, setNewPwd] = useState('');
  const [deleteUserTarget, setDeleteUserTarget] = useState<UserRow | null>(null);

  // Permission Matrix state
  const [selectedTargetKey, setSelectedTargetKey] = useState<string>('');
  const [selectedRole, setSelectedRole] = useState<string>('SALES_STANDARD');
  const [selectedCompanyCode, setSelectedCompanyCode] = useState<string>('');
  const [matrixDraft, setMatrixDraft] = useState<Record<string, boolean>>({});
  const [matrixBaseline, setMatrixBaseline] = useState<Record<string, boolean>>({});
  const [matrixSearch, setMatrixSearch] = useState('');
  const [grantedOnly, setGrantedOnly] = useState(false);
  const [copyFromRole, setCopyFromRole] = useState('');
  const [applyTemplateName, setApplyTemplateName] = useState('');

  // Registration state
  const [regStatusFilter, setRegStatusFilter] = useState('PENDING_ADMIN_APPROVAL');
  const [regDecision, setRegDecision] = useState<{ row: RegistrationRow; mode: 'approve' | 'reject' } | null>(null);
  const [regRole, setRegRole] = useState('USER');
  const [regReason, setRegReason] = useState('');

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { session, isAdmin, isSuperAdmin, hasPermission } = useAuth();
  const canCreateUser = isAdmin || hasPermission('USERS.CREATE');
  const canEditUser = isAdmin || hasPermission('USERS.EDIT');
  const canDeleteUser = isAdmin || hasPermission('USERS.DELETE');
  const canResetPwd = isAdmin || hasPermission('USERS.RESET_PASSWORD');
  const canManageRoles = isAdmin || hasPermission('USERS.MANAGE_ROLES');
  const canManagePerms = isAdmin || hasPermission('USERS.MANAGE_PERMISSIONS');
  const canApproveReg = isAdmin || hasPermission('USERS.APPROVE_REGISTRATION');
  const { consumeForView } = useDeepLink();

  useEffect(() => {
    const dl = consumeForView('access');
    if (!dl?.reference) return;
    const ref = dl.reference.trim();
    const upper = ref.toUpperCase();
    if (upper === 'REGISTRATIONS' || upper === 'APPROVALS') {
      setTab('REGISTRATIONS');
    } else if (upper === 'MATRIX' || upper === 'PERMISSIONS') {
      setTab('MATRIX');
    } else if (upper === 'ROLES') {
      setTab('ROLES');
    } else {
      setUserSearch(ref);
      setSelectedCompanyCode(ref);
      setTab('USERS');
    }
  }, [consumeForView]);

  const usersQuery = useQuery({
    queryKey: ['admin', 'users'],
    queryFn: async ({ signal }) => (await apiRequest<UserRow[]>('/api/admin/users', { signal })).data ?? [],
  });

  const rolesQuery = useQuery({
    queryKey: ['admin', 'roles'],
    queryFn: async ({ signal }) => (await apiRequest<RoleRow[]>('/api/admin/roles', { signal })).data ?? [],
  });

  const regRoleQuery = useQuery({
    queryKey: ['admin', 'registration-role'],
    enabled: tab === 'ROLES',
    queryFn: async ({ signal }) => (await apiRequest<RegistrationRoleDto>('/api/admin/registration-role', { signal })).data,
  });

  const targetsQuery = useQuery({
    queryKey: ['admin', 'permissions', 'targets'],
    enabled: tab === 'MATRIX',
    queryFn: async ({ signal }) => (await apiRequest<PermissionTargetDto[]>('/api/admin/permissions/targets', { signal })).data ?? [],
  });

  const permissionsQuery = useQuery({
    queryKey: ['admin', 'permissions', 'set', selectedRole, selectedCompanyCode],
    enabled: tab === 'MATRIX' && Boolean(selectedRole),
    queryFn: async ({ signal }) => {
      const qs = new URLSearchParams({ role: selectedRole });
      if (selectedCompanyCode) qs.set('companyCode', selectedCompanyCode);
      const res = await apiRequest<PermissionSetDto>(`/api/admin/permissions/set?${qs.toString()}`, { signal });
      const draft: Record<string, boolean> = {};
      (res.data?.permissions ?? []).forEach((p, i) => {
        draft[permKeyOf(p, i)] = Boolean(p.allowed ?? p.granted);
      });
      setMatrixDraft(draft);
      setMatrixBaseline(draft);
      return res.data;
    },
  });

  const registrationsQuery = useQuery({
    queryKey: ['admin', 'registrations', regStatusFilter],
    enabled: tab === 'REGISTRATIONS',
    queryFn: async ({ signal }) =>
      (await apiRequest<RegistrationRow[]>(`/api/admin/registrations?status=${encodeURIComponent(regStatusFilter)}`, { signal })).data ?? [],
  });

  const saveUserMut = useMutation({
    mutationFn: async (u: Partial<UserRow> & { password?: string }) => {
      const isEdit = u.id !== undefined && u.id !== null && u.id !== '';
      const path = isEdit ? `/api/admin/users/${encodeURIComponent(String(u.id))}` : '/api/admin/users';
      return apiRequest(path, {
        method: isEdit ? 'PUT' : 'POST',
        body: {
          id: u.id,
          username: u.username,
          password: u.password || undefined,
          fullName: u.fullName,
          email: u.email,
          phone: u.phone,
          role: u.role || 'USER',
          department: u.department ?? '',
          branch: u.branch ?? '',
          accessLevel: u.accessLevel ?? 'STANDARD',
          active: u.active ?? true,
          locked: u.locked ?? false,
          mfaEnabled: u.mfaEnabled ?? false,
          companyName: u.companyName ?? '',
          companyCode: u.companyCode ?? '',
          mobileAccessEnabled: u.mobileAccessEnabled ?? true,
          webAccessEnabled: u.webAccessEnabled ?? true,
          rowVersion: u.rowVersion ?? 0,
        },
      });
    },
    onSuccess: (res) => {
      pushToast({
        tone: res.staged ? 'warning' : 'success',
        title: res.staged ? 'Sent for Approval' : 'User Saved',
        body: res.staged?.userMessage,
      });
      setUserModal(null);
      setUserPassword('');
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const userActionMut = useMutation({
    mutationFn: async ({ path, method, body }: { path: string; method: 'POST' | 'DELETE'; body?: unknown }) =>
      apiRequest(path, { method, body }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Action Completed' });
      setResetPwdUser(null);
      setDeleteUserTarget(null);
      setNewPwd('');
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Action Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const saveRegRoleMut = useMutation({
    mutationFn: async (role: string) =>
      apiRequest('/api/admin/registration-role', { method: 'PUT', body: { role } }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Public Registration Role Updated' });
      void qc.invalidateQueries({ queryKey: ['admin', 'registration-role'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Update Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const saveMatrixMut = useMutation({
    mutationFn: async () => {
      const entries = (permissionsQuery.data?.permissions ?? [])
        .filter((p) => typeof p.id === 'number' && p.id > 0)
        .map((p, i) => ({ id: Number(p.id), allowed: Boolean(matrixDraft[permKeyOf(p, i)]) }));
      return apiRequest('/api/admin/permissions', {
        method: 'PUT',
        body: {
          role: selectedRole,
          permissions: entries,
          rowVersion: permissionsQuery.data?.rowVersion ?? 0,
          companyCode: selectedCompanyCode || null,
        },
      });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Permissions Saved', body: `Updated matrix for ${selectedRole}${selectedCompanyCode ? ` (${selectedCompanyCode})` : ''}` });
      setMatrixBaseline({ ...matrixDraft });
      void qc.invalidateQueries({ queryKey: ['admin', 'permissions'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Permission Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const regDecisionMut = useMutation({
    mutationFn: async () => {
      if (!regDecision) return;
      const { row, mode } = regDecision;
      if (mode === 'approve' && ['ADMIN', 'SUPER_ADMIN'].includes(regRole.trim().toUpperCase())) {
        throw new Error('Administrator roles cannot be granted via self-registration approval.');
      }
      return apiRequest(`/api/admin/registrations/${encodeURIComponent(String(row.id))}/${mode}`, {
        method: 'POST',
        body: { role: regRole, reason: regReason, rowVersion: row.rowVersion ?? 0 },
      });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: `Registration ${regDecision?.mode === 'approve' ? 'Approved' : 'Rejected'}` });
      setRegDecision(null);
      setRegReason('');
      void qc.invalidateQueries({ queryKey: ['admin', 'registrations'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Decision Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const applyTemplateIntoDraft = (templateKey: string) => {
    if (!templateKey) return;
    const perms = permissionsQuery.data?.permissions ?? [];
    if (perms.length === 0) {
      pushToast({ tone: 'warning', title: 'No Permissions Loaded', body: 'Select a target role before applying a template.' });
      return;
    }
    const next: Record<string, boolean> = {};
    perms.forEach((p, i) => {
      const k = permKeyOf(p, i);
      const [modFallback, actFallback] = k.split('.');
      next[k] = templateAllows(templateKey, p.module ?? modFallback ?? '', p.action ?? actFallback ?? '');
    });
    setMatrixDraft(next);
    pushToast({ tone: 'info', title: 'Template Applied', body: `Applied ${templateKey} preset into draft. Click Save Matrix to persist.` });
  };

  const loadRoleIntoDraft = async (roleName: string, label: string) => {
    if (!roleName) return;
    try {
      const qs = new URLSearchParams({ role: roleName });
      if (selectedCompanyCode) qs.set('companyCode', selectedCompanyCode);
      const res = await apiRequest<PermissionSetDto>(`/api/admin/permissions/set?${qs.toString()}`);
      const next: Record<string, boolean> = { ...matrixDraft };
      (res.data?.permissions ?? []).forEach((p, i) => {
        next[permKeyOf(p, i)] = Boolean(p.allowed ?? p.granted);
      });
      setMatrixDraft(next);
      pushToast({ tone: 'info', title: `${label} Loaded`, body: `Applied ${roleName} permissions into draft. Click Save Matrix to persist.` });
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Load Failed', body: err instanceof Error ? err.message : 'Error' });
    }
  };

  const allUsers = useMemo(
    () => (usersQuery.data ?? []).filter((u) => isSuperAdmin || (u.role ?? '').toUpperCase() !== 'SUPER_ADMIN'),
    [usersQuery.data, isSuperAdmin]
  );
  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return allUsers.filter((u) => {
      if (userRoleFilter && (u.role ?? '') !== userRoleFilter) return false;
      if (userStatusFilter === 'LOCKED' && !u.locked) return false;
      if (userStatusFilter === 'ACTIVE' && (u.locked || u.active === false)) return false;
      if (userStatusFilter === 'INACTIVE' && u.active !== false) return false;
      if (!q) return true;
      return `${u.username ?? ''} ${u.fullName ?? ''} ${u.email ?? ''} ${u.phone ?? ''} ${u.companyName ?? ''} ${u.department ?? ''}`.toLowerCase().includes(q);
    });
  }, [allUsers, userSearch, userRoleFilter, userStatusFilter]);

  const userColumns = useMemo<ColumnDef<UserRow>[]>(
    () => [
      { accessorKey: 'username', header: 'Username', cell: ({ row }) => <span className="erp-mono font-bold erp-fg-primary">{row.original.username}</span> },
      { accessorKey: 'fullName', header: 'Full Name' },
      { accessorKey: 'companyName', header: 'Company / ID', cell: ({ row }) => row.original.companyName || row.original.companyCode || '—' },
      { accessorKey: 'email', header: 'Email' },
      { accessorKey: 'phone', header: 'Phone' },
      { accessorKey: 'role', header: 'Role', cell: ({ row }) => <StatusBadge status={row.original.role ?? 'USER'} tone="indigo" />, meta: { align: 'center' } },
      { accessorKey: 'department', header: 'Department', cell: ({ row }) => row.original.department || '—' },
      { accessorKey: 'accessLevel', header: 'Access', cell: ({ row }) => row.original.accessLevel || 'STANDARD' },
      { accessorKey: 'branch', header: 'Branch', cell: ({ row }) => row.original.branch || '—' },
      { accessorKey: 'lastLogin', header: 'Last Login', cell: ({ row }) => (row.original.lastLogin ? formatBusinessDateTime(row.original.lastLogin) : '—') },
      { accessorKey: 'mfaStatus', header: 'MFA', cell: ({ row }) => <StatusBadge status={row.original.mfaStatus || (row.original.mfaEnabled ? 'ACTIVE' : 'OFF')} tone={row.original.mfaEnabled ? 'success' : 'neutral'} />, meta: { align: 'center' } },
      { accessorKey: 'mobileAccessEnabled', header: 'Mobile', cell: ({ row }) => <StatusBadge status={row.original.mobileAccessEnabled === false ? 'BLOCKED' : 'ON'} tone={row.original.mobileAccessEnabled === false ? 'danger' : 'teal'} />, meta: { align: 'center' } },
      { accessorKey: 'webAccessEnabled', header: 'Web Admin', cell: ({ row }) => <StatusBadge status={row.original.webAccessEnabled === false ? 'BLOCKED' : 'ON'} tone={row.original.webAccessEnabled === false ? 'danger' : 'info'} />, meta: { align: 'center' } },
      {
        id: 'status',
        header: 'Status',
        cell: ({ row }) => <StatusBadge status={row.original.locked ? 'LOCKED' : row.original.active === false ? 'INACTIVE' : 'ACTIVE'} />,
        meta: { align: 'center' },
      },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => {
          const u = row.original;
          const isSelf = Boolean(session?.username && u.username && u.username.toLowerCase() === session.username.toLowerCase());
          const targetRole = (u.role ?? '').toUpperCase();
          const protectedAdmin = !isSuperAdmin && (targetRole === 'ADMIN' || targetRole === 'SUPER_ADMIN');
          const items: ActionMenuItem[] = [
            { id: 'edit', label: 'Edit User', icon: 'edit', disabled: !canEditUser || protectedAdmin, onSelect: () => { setUserPassword(''); setUserModal(u); } },
            {
              id: 'active',
              label: u.active === false ? 'Activate User' : 'Deactivate User',
              icon: u.active === false ? 'approve' : 'cancel',
              disabled: !canEditUser || isSelf || protectedAdmin,
              onSelect: () => userActionMut.mutate({ path: `/api/admin/users/${u.id}`, method: 'POST', body: { ...u, active: u.active === false, rowVersion: u.rowVersion ?? 0 } }),
            },
            {
              id: 'lock',
              label: u.locked ? 'Unlock Account' : 'Lock Account',
              icon: 'lock',
              disabled: !canEditUser || isSelf || protectedAdmin,
              onSelect: () => userActionMut.mutate({ path: `/api/admin/users/${u.id}/lock`, method: 'POST', body: { locked: !u.locked } }),
            },
            { id: 'pwd', label: 'Reset Password', icon: 'key', disabled: !canResetPwd || protectedAdmin, onSelect: () => { setNewPwd(''); setResetPwdUser(u); } },
            {
              id: 'mfa',
              label: 'Reset MFA',
              icon: 'security',
              disabled: !canEditUser || protectedAdmin,
              onSelect: () => userActionMut.mutate({ path: `/api/admin/users/${u.id}/mfa/reset`, method: 'POST' }),
            },
            {
              id: 'delete',
              label: 'Delete User',
              icon: 'delete',
              disabled: !canDeleteUser || isSelf || protectedAdmin,
              dividerBefore: true,
              onSelect: () => setDeleteUserTarget(u),
            },
          ];
          return <ActionMenu items={items} />;
        },
        meta: { align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session?.username, isSuperAdmin, canEditUser, canDeleteUser, canResetPwd]
  );

  const regColumns = useMemo<ColumnDef<RegistrationRow>[]>(
    () => [
      { accessorKey: 'username', header: 'Username', cell: ({ row }) => <span className="erp-mono font-bold erp-fg-primary">{row.original.username}</span> },
      { accessorKey: 'fullName', header: 'Full Name' },
      { accessorKey: 'companyName', header: 'Company', cell: ({ row }) => row.original.companyName || row.original.companyCode || '—' },
      { accessorKey: 'email', header: 'Email' },
      { accessorKey: 'requestedRole', header: 'Requested Role', cell: ({ row }) => <StatusBadge status={row.original.requestedRole ?? row.original.role ?? 'USER'} tone="indigo" />, meta: { align: 'center' } },
      { accessorKey: 'emailVerified', header: 'Email OK', cell: ({ row }) => <StatusBadge status={row.original.emailVerified ? 'YES' : 'NO'} tone={row.original.emailVerified ? 'success' : 'warning'} />, meta: { align: 'center' } },
      { accessorKey: 'mfaVerified', header: 'MFA OK', cell: ({ row }) => <StatusBadge status={row.original.mfaVerified ? 'YES' : 'NO'} tone={row.original.mfaVerified ? 'success' : 'neutral'} />, meta: { align: 'center' } },
      { accessorKey: 'machineId', header: 'Machine ID', cell: ({ row }) => <span className="erp-mono">{row.original.machineId || '—'}</span> },
      { accessorKey: 'notifiedAdmins', header: 'Notified', cell: ({ row }) => row.original.notifiedAdmins || '—' },
      { accessorKey: 'requestedAt', header: 'Requested', cell: ({ row }) => (row.original.requestedAt ? formatBusinessDateTime(row.original.requestedAt) : '—') },
      { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'PENDING'} />, meta: { align: 'center' } },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => {
          const req = (row.original.requestedRole ?? row.original.role ?? 'USER').toUpperCase();
          const safeDefault = req === 'ADMIN' || req === 'SUPER_ADMIN' ? 'USER' : (row.original.requestedRole ?? row.original.role ?? 'USER');
          return (
            <ActionMenu items={[
              { id: 'app', label: 'Approve', icon: 'approve', disabled: !canApproveReg, onSelect: () => { setRegRole(safeDefault); setRegDecision({ row: row.original, mode: 'approve' }); } },
              { id: 'rej', label: 'Reject', icon: 'reject', disabled: !canApproveReg, onSelect: () => setRegDecision({ row: row.original, mode: 'reject' }) },
            ]} />
          );
        },
        meta: { align: 'center' },
      },
    ],
    [canApproveReg]
  );

  const errorMsg = usersQuery.error instanceof Error ? usersQuery.error.message : null;
  const roleCodes = (rolesQuery.data ?? []).map((r) => r.code || r.displayName || r.name || '').filter(Boolean);
  const availableRoles = Array.from(new Set([...roleCodes, ...ROLE_TEMPLATES]));
  const approvableRegRoles = availableRoles.filter((r) => r.toUpperCase() !== 'ADMIN' && r.toUpperCase() !== 'SUPER_ADMIN');
  const targets = targetsQuery.data ?? [];
  const activeTarget = targets.find((t) => t.targetKey === selectedTargetKey) ?? null;

  // Group permissions by module for matrix table & bulk controls
  const rawPerms = useMemo(() => permissionsQuery.data?.permissions ?? [], [permissionsQuery.data]);
  const allActions = useMemo(() => Array.from(new Set(rawPerms.map((p) => (p.action ?? '').toUpperCase()).filter(Boolean))), [rawPerms]);
  const groupedModules = useMemo(() => {
    const q = matrixSearch.trim().toLowerCase();
    const map = new Map<string, PermissionEntryDto[]>();
    rawPerms.forEach((p, idx) => {
      const key = permKeyOf(p, idx);
      const allowed = Boolean(matrixDraft[key]);
      if (grantedOnly && !allowed) return;
      if (q && !`${p.module ?? ''} ${p.action ?? ''} ${key} ${p.description ?? ''}`.toLowerCase().includes(q)) return;
      const mod = p.module || key.split('.')[0] || 'GENERAL';
      const arr = map.get(mod) ?? [];
      arr.push(p);
      map.set(mod, arr);
    });
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [rawPerms, matrixDraft, matrixSearch, grantedOnly]);

  const dirtyCount = useMemo(() => {
    let n = 0;
    rawPerms.forEach((p, i) => {
      const k = permKeyOf(p, i);
      if (Boolean(matrixDraft[k]) !== Boolean(matrixBaseline[k])) n += 1;
    });
    return n;
  }, [rawPerms, matrixDraft, matrixBaseline]);

  const exportUsers = (fmt: 'XLSX' | 'CSV' | 'PDF') => {
    const headers = ['Username', 'Full Name', 'Company', 'Email', 'Phone', 'Role', 'Department', 'Access Level', 'Branch', 'Last Login', 'MFA', 'Mobile', 'Web Admin', 'Status'];
    const rows = filteredUsers.map((u) => [u.username, u.fullName, u.companyName ?? u.companyCode ?? '', u.email, u.phone, u.role, u.department, u.accessLevel, u.branch, u.lastLogin, u.mfaStatus ?? u.mfaEnabled, u.mobileAccessEnabled === false ? 'BLOCKED' : 'ON', u.webAccessEnabled === false ? 'BLOCKED' : 'ON', u.locked ? 'LOCKED' : u.active === false ? 'INACTIVE' : 'ACTIVE']);
    if (fmt === 'XLSX') {
      triggerXlsxDownload('users-access.xlsx', 'Users', headers, rows);
      recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'XLSX', moduleName: 'USER_ACCESS', fileName: 'users-access.xlsx', status: 'COMPLETED' });
    } else if (fmt === 'CSV') {
      triggerCsvDownload('users-access.csv', headers, rows);
      recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'CSV', moduleName: 'USER_ACCESS', fileName: 'users-access.csv', status: 'COMPLETED' });
    } else {
      openPrintableRegisterPdf({ title: 'Users & Access Directory', subtitle: `${rows.length} user(s)`, headers: ['Username', 'Full Name', 'Company', 'Role', 'Department', 'Branch', 'MFA', 'Status'], rows: filteredUsers.map((u) => [u.username, u.fullName, u.companyName ?? u.companyCode ?? '', u.role, u.department, u.branch, u.mfaStatus ?? u.mfaEnabled, u.locked ? 'LOCKED' : u.active === false ? 'INACTIVE' : 'ACTIVE']), moduleName: 'USER_ACCESS' });
    }
  };

  const exportMatrix = (fmt: 'XLSX' | 'CSV' | 'PDF') => {
    const headers = ['Module', 'Action', 'Key', 'Allowed', 'Description'];
    const rows = rawPerms.map((p, i) => {
      const k = permKeyOf(p, i);
      return [p.module ?? '', p.action ?? '', k, matrixDraft[k] ? 'ALLOW' : 'DENY', p.description ?? ''];
    });
    const base = `permissions-${selectedRole}`;
    if (fmt === 'XLSX') {
      triggerXlsxDownload(`${base}.xlsx`, 'Permissions', headers, rows);
      recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'XLSX', moduleName: 'RBAC', fileName: `${base}.xlsx`, status: 'COMPLETED' });
    } else if (fmt === 'CSV') {
      triggerCsvDownload(`${base}.csv`, headers, rows);
      recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'CSV', moduleName: 'RBAC', fileName: `${base}.csv`, status: 'COMPLETED' });
    } else {
      openPrintableRegisterPdf({ title: `RBAC Matrix — ${selectedRole}`, subtitle: `${rows.length} permission(s)`, headers, rows, moduleName: 'RBAC' });
    }
  };

  const setBulkAction = (actionName: string, nextVal: boolean) => {
    setMatrixDraft((prev) => {
      const copy = { ...prev };
      rawPerms.forEach((p, i) => {
        if ((p.action ?? '').toUpperCase() === actionName) copy[permKeyOf(p, i)] = nextVal;
      });
      return copy;
    });
  };

  const setBulkModule = (modName: string, nextVal: boolean) => {
    setMatrixDraft((prev) => {
      const copy = { ...prev };
      rawPerms.forEach((p, i) => {
        if ((p.module || 'GENERAL') === modName) copy[permKeyOf(p, i)] = nextVal;
      });
      return copy;
    });
  };

  const totalAssignedUsers = (rolesQuery.data ?? []).reduce((s, r) => s + Number(r.userCount ?? 0), 0);

  return (
    <>
      <MasterCrudTemplate
        title="Users, Roles & 51-Module RBAC"
        subtitle="Full CRUD wired to /api/admin/users, /api/admin/roles, /api/admin/permissions, and /api/admin/registrations"
        icon="userCheck"
        actions={
          <div className="flex flex-wrap gap-2">
            {tab === 'USERS' ? (
              <>
                <ExportMenu onExportExcel={() => exportUsers('XLSX')} onExportCsv={() => exportUsers('CSV')} onExportPdf={() => exportUsers('PDF')} />
                {canCreateUser ? (
                  <ErpButton roleVariant="create" size="sm" icon="create" onClick={() => { setUserPassword(''); setUserModal({ active: true, role: 'USER', mobileAccessEnabled: true, webAccessEnabled: true }); }}>
                    Add User
                  </ErpButton>
                ) : null}
              </>
            ) : null}
            {tab === 'MATRIX' ? (
              <>
                <ExportMenu onExportExcel={() => exportMatrix('XLSX')} onExportCsv={() => exportMatrix('CSV')} onExportPdf={() => exportMatrix('PDF')} />
                <ErpButton roleVariant="save" size="sm" icon="save" disabled={!canManagePerms || saveMatrixMut.isPending} onClick={() => saveMatrixMut.mutate()}>
                  {dirtyCount > 0 ? `Save Matrix (${dirtyCount})` : 'Save Matrix'}
                </ErpButton>
              </>
            ) : null}
            <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void qc.invalidateQueries({ queryKey: ['admin'] })}>
              Refresh
            </ErpButton>
          </div>
        }
        toolbar={
          <div className="flex flex-wrap items-center gap-2">
            <ErpButton roleVariant={tab === 'USERS' ? 'primary' : 'ghost'} size="sm" onClick={() => setTab('USERS')}>Users ({allUsers.length})</ErpButton>
            {canManageRoles ? <ErpButton roleVariant={tab === 'ROLES' ? 'primary' : 'ghost'} size="sm" onClick={() => setTab('ROLES')}>Roles ({rolesQuery.data?.length ?? 0})</ErpButton> : null}
            {canManagePerms ? <ErpButton roleVariant={tab === 'MATRIX' ? 'primary' : 'ghost'} size="sm" onClick={() => setTab('MATRIX')}>Permission Matrix ({PERMISSION_MODULES.length})</ErpButton> : null}
            {canApproveReg ? <ErpButton roleVariant={tab === 'REGISTRATIONS' ? 'primary' : 'ghost'} size="sm" onClick={() => setTab('REGISTRATIONS')}>Registrations</ErpButton> : null}
          </div>
        }
        content={
          errorMsg && tab === 'USERS' ? (
            <div className="erp-card p-4 erp-tone-danger text-sm font-semibold">Failed to load users: {errorMsg}</div>
          ) : tab === 'USERS' ? (
            <div className="space-y-3">
              <KpiCardRow items={[
                { id: 'u-tot', label: 'Total Users', value: String(allUsers.length), icon: 'customer', tone: 'primary' },
                { id: 'u-act', label: 'Active', value: String(allUsers.filter((u) => !u.locked && u.active !== false).length), icon: 'approve', tone: 'success' },
                { id: 'u-lck', label: 'Locked', value: String(allUsers.filter((u) => u.locked).length), icon: 'lock', tone: 'danger' },
                { id: 'u-mfa', label: 'MFA Enabled', value: String(allUsers.filter((u) => u.mfaEnabled).length), icon: 'security', tone: 'purple' },
                { id: 'u-mob', label: 'Mobile Enabled', value: String(allUsers.filter((u) => u.mobileAccessEnabled !== false).length), icon: 'phone', tone: 'teal' },
                { id: 'u-web', label: 'Web Admin Enabled', value: String(allUsers.filter((u) => u.webAccessEnabled !== false).length), icon: 'link', tone: 'info' },
              ]} />
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex-1 min-w-52"><ErpInput placeholder="Search username, name, email, phone, company..." value={userSearch} onChange={(e) => setUserSearch(e.target.value)} /></div>
                <ErpSelect value={userRoleFilter} onChange={(e) => setUserRoleFilter(e.target.value)}>
                  <option value="">All Roles</option>
                  {availableRoles.map((r) => <option key={r} value={r}>{r}</option>)}
                </ErpSelect>
                <ErpSelect value={userStatusFilter} onChange={(e) => setUserStatusFilter(e.target.value)}>
                  <option value="">All Statuses</option>
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="LOCKED">LOCKED</option>
                  <option value="INACTIVE">INACTIVE</option>
                </ErpSelect>
                <ErpButton size="sm" roleVariant="secondary" icon="filter" onClick={() => { setUserSearch(''); setUserRoleFilter(''); setUserStatusFilter(''); }}>Reset</ErpButton>
              </div>
              <ErpDataTable data={filteredUsers} columns={userColumns} isLoading={usersQuery.isLoading} onRowClick={(u) => { setUserPassword(''); setUserModal(u); }} emptyMessage="No users match current filters." />
            </div>
          ) : tab === 'ROLES' ? (
            <div className="space-y-3">
              <KpiCardRow items={[
                { id: 'r-tot', label: 'Total Roles', value: String((rolesQuery.data ?? []).length), icon: 'security', tone: 'primary' },
                { id: 'r-act', label: 'Active Roles', value: String((rolesQuery.data ?? []).filter((r) => r.active !== false).length), icon: 'approve', tone: 'success' },
                { id: 'r-usr', label: 'Assigned Users', value: String(totalAssignedUsers), icon: 'customer', tone: 'teal' },
              ]} />
              <div className="erp-card p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <strong>Public Registration Default Role: </strong>
                  <span className="erp-fg-neutral">Assigned automatically when self-registered users are approved.</span>
                </div>
                <div className="flex items-center gap-2">
                  <ErpSelect
                    value={regRoleQuery.data?.code ?? 'USER'}
                    onChange={(e) => saveRegRoleMut.mutate(e.target.value)}
                  >
                    {roleCodes.map((r) => <option key={r} value={r}>{r}</option>)}
                  </ErpSelect>
                </div>
              </div>
              <div className="erp-card p-3 erp-tone-info text-xs font-semibold">
                Role definitions are read-only here — manage roles centrally in Master Data &gt; Role (matches Jasvi-Desktop).
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {(rolesQuery.data ?? []).map((r) => (
                  <div key={String(r.id)} className="erp-card p-4 flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <strong className="text-sm">{r.displayName || r.name || r.code}</strong>
                        <StatusBadge status={r.active === false ? 'INACTIVE' : 'ACTIVE'} />
                        {typeof r.userCount === 'number' ? <StatusBadge status={`${r.userCount} users`} tone="primary" /> : null}
                      </div>
                      <div className="text-xs erp-fg-neutral">{r.description ?? 'No description'}</div>
                    </div>
                    <ErpButton roleVariant="secondary" size="sm" icon="security" onClick={() => { setSelectedRole(r.code || r.displayName || r.name || 'SALES_STANDARD'); setSelectedCompanyCode(''); setSelectedTargetKey(''); setTab('MATRIX'); }}>Permissions</ErpButton>
                  </div>
                ))}
              </div>
            </div>
          ) : tab === 'MATRIX' ? (
            <div className="erp-card p-4 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                <FormField label="Target (Company / Role)" icon="company" htmlFor="rbac-target">
                  <ErpSelect
                    id="rbac-target"
                    value={selectedTargetKey}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSelectedTargetKey(val);
                      const t = targets.find((x) => x.targetKey === val);
                      if (t) {
                        setSelectedRole(t.roleCode);
                        setSelectedCompanyCode(t.companyCode ?? '');
                      }
                    }}
                  >
                    <option value="">Global Role Selector</option>
                    {targets.map((t) => (
                      <option key={t.targetKey} value={t.targetKey}>
                        {t.companyName ? `${t.companyName} (${t.roleCode})` : t.roleCode}
                      </option>
                    ))}
                  </ErpSelect>
                </FormField>
                <FormField label="Role" icon="security" htmlFor="rbac-role">
                  <ErpSelect id="rbac-role" value={selectedRole} onChange={(e) => { setSelectedRole(e.target.value); setSelectedTargetKey(''); }}>
                    {availableRoles.map((role) => (
                      <option key={role} value={role}>{role}</option>
                    ))}
                  </ErpSelect>
                </FormField>
                <FormField label="Apply Template" icon="layers" htmlFor="rbac-tpl">
                  <div className="flex gap-1.5">
                    <ErpSelect id="rbac-tpl" value={applyTemplateName} onChange={(e) => setApplyTemplateName(e.target.value)}>
                      <option value="">Select Template...</option>
                      {ROLE_TEMPLATES.map((t) => <option key={t} value={t}>{t}</option>)}
                    </ErpSelect>
                    <ErpButton size="sm" roleVariant="secondary" disabled={!applyTemplateName} onClick={() => applyTemplateIntoDraft(applyTemplateName)}>Apply</ErpButton>
                  </div>
                </FormField>
                <FormField label="Copy From Role" icon="duplicate" htmlFor="rbac-copy">
                  <div className="flex gap-1.5">
                    <ErpSelect id="rbac-copy" value={copyFromRole} onChange={(e) => setCopyFromRole(e.target.value)}>
                      <option value="">Select Role...</option>
                      {availableRoles.map((r) => <option key={r} value={r}>{r}</option>)}
                    </ErpSelect>
                    <ErpButton size="sm" roleVariant="secondary" disabled={!copyFromRole} onClick={() => void loadRoleIntoDraft(copyFromRole, 'Role')}>Copy</ErpButton>
                  </div>
                </FormField>
              </div>

              {activeTarget ? (
                <div className="erp-card p-2.5 flex flex-wrap items-center gap-2 text-xs">
                  <StatusBadge status={activeTarget.companyName || activeTarget.companyCode || 'GLOBAL'} tone="indigo" />
                  {activeTarget.tier ? <StatusBadge status={activeTarget.tier} tone="purple" /> : null}
                  <StatusBadge status={`${activeTarget.userCount ?? 0} Users`} tone="primary" />
                  <StatusBadge status={`${activeTarget.machineCount ?? 0} Machines`} tone="teal" />
                  {activeTarget.modeSummary ? <StatusBadge status={activeTarget.modeSummary} tone="info" /> : null}
                </div>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="w-64"><ErpInput placeholder="Search module or action..." value={matrixSearch} onChange={(e) => setMatrixSearch(e.target.value)} /></div>
                  <ErpToggleSwitch checked={grantedOnly} onChange={setGrantedOnly} label="Granted Only" />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={`${PERMISSION_MODULES.length} MODULES`} tone="primary" />
                  {dirtyCount > 0 ? <StatusBadge status={`${dirtyCount} UNSAVED`} tone="warning" /> : null}
                  <ErpButton size="sm" roleVariant="secondary" icon="return" disabled={dirtyCount === 0} onClick={() => setMatrixDraft({ ...matrixBaseline })}>Reset Changes</ErpButton>
                </div>
              </div>

              {allActions.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="erp-fg-neutral font-semibold">Bulk Column:</span>
                  {allActions.map((act) => (
                    <div key={act} className="flex items-center gap-1 erp-card px-2 py-1">
                      <span className="erp-mono font-bold">{act}</span>
                      <ErpButton size="sm" roleVariant="approve" onClick={() => setBulkAction(act, true)}>+</ErpButton>
                      <ErpButton size="sm" roleVariant="reject" onClick={() => setBulkAction(act, false)}>−</ErpButton>
                    </div>
                  ))}
                </div>
              ) : null}

              {permissionsQuery.isLoading ? (
                <p className="text-xs erp-fg-neutral m-0">Loading permissions for {selectedRole}...</p>
              ) : groupedModules.length === 0 ? (
                <div className="erp-card p-3 text-xs erp-fg-neutral">No permissions match current filters.</div>
              ) : (
                <div className="space-y-3">
                  {groupedModules.map(([modName, perms]) => (
                    <div key={modName} className="erp-card p-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <strong className="text-xs erp-mono erp-fg-primary">{modName}</strong>
                        <div className="flex gap-1.5">
                          <ErpButton size="sm" roleVariant="approve" onClick={() => setBulkModule(modName, true)}>All On</ErpButton>
                          <ErpButton size="sm" roleVariant="reject" onClick={() => setBulkModule(modName, false)}>All Off</ErpButton>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                        {perms.map((p, idx) => {
                          const key = permKeyOf(p, idx);
                          const granted = Boolean(matrixDraft[key]);
                          return (
                            <div key={key} className="erp-card p-2 flex items-center justify-between gap-2">
                              <div>
                                <div className="text-xs font-bold erp-mono">{p.action || key}</div>
                                {p.description ? <div className="text-xs erp-fg-neutral">{p.description}</div> : null}
                              </div>
                              <ErpToggleSwitch
                                checked={granted}
                                onChange={(next) => setMatrixDraft((prev) => ({ ...prev, [key]: next }))}
                                label={granted ? 'Allow' : 'Deny'}
                              />
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <ErpSelect value={regStatusFilter} onChange={(e) => setRegStatusFilter(e.target.value)}>
                  <option value="PENDING_ADMIN_APPROVAL">Pending Approval</option>
                  <option value="APPROVED">Approved</option>
                  <option value="REJECTED">Rejected</option>
                </ErpSelect>
                <StatusBadge status={`${(registrationsQuery.data ?? []).length} requests`} tone="warning" />
              </div>
              <ErpDataTable
                data={registrationsQuery.data ?? []}
                columns={regColumns}
                isLoading={registrationsQuery.isLoading}
                onRowClick={(reg) => {
                  const req = (reg.requestedRole ?? reg.role ?? 'USER').toUpperCase();
                  setRegRole(req === 'ADMIN' || req === 'SUPER_ADMIN' ? 'USER' : (reg.requestedRole ?? reg.role ?? 'USER'));
                  setRegDecision({ row: reg, mode: 'approve' });
                }}
                emptyMessage="No registration requests for selected status."
              />
            </div>
          )
        }
      />

      {/* User Add / Edit Modal */}
      <ModalFrame open={Boolean(userModal)} title={userModal?.id !== undefined ? 'Edit User' : 'Add User'} icon="customer" size="lg" onClose={() => setUserModal(null)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); if (userModal) saveUserMut.mutate({ ...userModal, password: userPassword }); }}>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <FormField label="Username" icon="customer" required htmlFor="ua-username"><ErpInput id="ua-username" value={userModal?.username ?? ''} onChange={(e) => setUserModal((p) => ({ ...p, username: e.target.value }))} /></FormField>
            <FormField label="Full Name" icon="edit" required htmlFor="ua-fullname"><ErpInput id="ua-fullname" value={userModal?.fullName ?? ''} onChange={(e) => setUserModal((p) => ({ ...p, fullName: e.target.value }))} /></FormField>
            <FormField label="Email" icon="email" required htmlFor="ua-email"><ErpInput id="ua-email" type="email" value={userModal?.email ?? ''} onChange={(e) => setUserModal((p) => ({ ...p, email: e.target.value }))} /></FormField>
            <FormField label="Phone" icon="phone" required htmlFor="ua-phone"><ErpInput id="ua-phone" value={userModal?.phone ?? ''} onChange={(e) => setUserModal((p) => ({ ...p, phone: e.target.value }))} /></FormField>
            <FormField label="Role" icon="security" htmlFor="ua-role">
              <ErpSelect id="ua-role" value={userModal?.role ?? 'USER'} onChange={(e) => setUserModal((p) => ({ ...p, role: e.target.value }))}>
                {availableRoles.map((r) => <option key={r} value={r}>{r}</option>)}
              </ErpSelect>
            </FormField>
            <FormField label={userModal?.id !== undefined ? 'New Password (optional)' : 'Password'} icon="lock" required={userModal?.id === undefined} htmlFor="ua-pwd"><ErpInput id="ua-pwd" type="password" value={userPassword} onChange={(e) => setUserPassword(e.target.value)} /></FormField>
            <FormField label="Department" icon="tag" htmlFor="ua-dept"><ErpInput id="ua-dept" value={userModal?.department ?? ''} onChange={(e) => setUserModal((p) => ({ ...p, department: e.target.value }))} /></FormField>
            <FormField label="Branch" icon="company" htmlFor="ua-branch"><ErpInput id="ua-branch" value={userModal?.branch ?? ''} onChange={(e) => setUserModal((p) => ({ ...p, branch: e.target.value }))} /></FormField>
            <FormField label="Access Level" icon="key" htmlFor="ua-level">
              <ErpSelect id="ua-level" value={userModal?.accessLevel ?? 'STANDARD'} onChange={(e) => setUserModal((p) => ({ ...p, accessLevel: e.target.value }))}>
                <option value="STANDARD">STANDARD</option>
                <option value="MANAGER">MANAGER</option>
                <option value="EXECUTIVE">EXECUTIVE</option>
                <option value="READ_ONLY">READ_ONLY</option>
              </ErpSelect>
            </FormField>
            <FormField label="Company Name" icon="company" htmlFor="ua-cname"><ErpInput id="ua-cname" value={userModal?.companyName ?? ''} onChange={(e) => setUserModal((p) => ({ ...p, companyName: e.target.value }))} /></FormField>
            <FormField label="Company Code" icon="tag" htmlFor="ua-ccode"><ErpInput id="ua-ccode" value={userModal?.companyCode ?? ''} onChange={(e) => setUserModal((p) => ({ ...p, companyCode: e.target.value }))} /></FormField>
          </div>
          <div className="flex flex-wrap gap-4 pt-1">
            <ErpToggleSwitch checked={userModal?.active !== false} onChange={(v) => setUserModal((p) => ({ ...p, active: v }))} label="Active" />
            <ErpToggleSwitch checked={Boolean(userModal?.locked)} onChange={(v) => setUserModal((p) => ({ ...p, locked: v }))} label="Locked" tone="danger" />
            <ErpToggleSwitch checked={Boolean(userModal?.mfaEnabled)} onChange={(v) => setUserModal((p) => ({ ...p, mfaEnabled: v }))} label="MFA Enabled" />
            <ErpToggleSwitch checked={userModal?.mobileAccessEnabled !== false} onChange={(v) => setUserModal((p) => ({ ...p, mobileAccessEnabled: v }))} label="Mobile App Access" />
            <ErpToggleSwitch checked={userModal?.webAccessEnabled !== false} onChange={(v) => setUserModal((p) => ({ ...p, webAccessEnabled: v }))} label="Web Admin Access (Jasvi-Admin)" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <ErpButton roleVariant="ghost" onClick={() => setUserModal(null)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" icon="save" disabled={saveUserMut.isPending}>{saveUserMut.isPending ? 'Saving...' : 'Save User'}</ErpButton>
          </div>
        </form>
      </ModalFrame>

      {/* Delete User Confirmation Modal */}
      <ModalFrame open={Boolean(deleteUserTarget)} title="Delete User" icon="warning" size="sm" onClose={() => setDeleteUserTarget(null)}>
        <div className="space-y-3 text-xs">
          <p className="m-0">Permanently delete user <strong>{deleteUserTarget?.username}</strong> ({deleteUserTarget?.fullName})?</p>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setDeleteUserTarget(null)}>Cancel</ErpButton>
            <ErpButton roleVariant="delete" disabled={userActionMut.isPending} onClick={() => { if (deleteUserTarget) userActionMut.mutate({ path: `/api/admin/users/${deleteUserTarget.id}`, method: 'DELETE' }); }}>Confirm Delete</ErpButton>
          </div>
        </div>
      </ModalFrame>

      {/* Reset Password Modal */}
      <ModalFrame open={Boolean(resetPwdUser)} title={`Reset Password — ${resetPwdUser?.username ?? ''}`} icon="key" onClose={() => setResetPwdUser(null)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); if (resetPwdUser && newPwd) userActionMut.mutate({ path: `/api/admin/users/${resetPwdUser.id}/password`, method: 'POST', body: { password: newPwd } }); }}>
          <FormField label="New Password" icon="lock" required htmlFor="ua-reset-pwd"><ErpInput id="ua-reset-pwd" type="password" value={newPwd} onChange={(e) => setNewPwd(e.target.value)} /></FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setResetPwdUser(null)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="warning" icon="key" disabled={userActionMut.isPending}>Update Password</ErpButton>
          </div>
        </form>
      </ModalFrame>

      {/* Registration Approve / Reject Modal */}
      <ModalFrame open={Boolean(regDecision)} title={regDecision?.mode === 'approve' ? 'Approve Registration' : 'Reject Registration'} subtitle={regDecision?.row.fullName ?? regDecision?.row.username} icon={regDecision?.mode === 'approve' ? 'approve' : 'reject'} onClose={() => setRegDecision(null)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); regDecisionMut.mutate(); }}>
          {regDecision?.mode === 'approve' ? (
            <FormField label="Assign Role" icon="security" required htmlFor="reg-role">
              <ErpSelect id="reg-role" value={regRole} onChange={(e) => setRegRole(e.target.value)}>
                {approvableRegRoles.map((r) => <option key={r} value={r}>{r}</option>)}
              </ErpSelect>
            </FormField>
          ) : null}
          <FormField label={regDecision?.mode === 'approve' ? 'Note (optional)' : 'Rejection Reason'} icon="edit" required={regDecision?.mode === 'reject'} htmlFor="reg-reason">
            <ErpInput id="reg-reason" value={regReason} onChange={(e) => setRegReason(e.target.value)} />
          </FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setRegDecision(null)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant={regDecision?.mode === 'approve' ? 'approve' : 'reject'} disabled={regDecisionMut.isPending}>Confirm {regDecision?.mode === 'approve' ? 'Approval' : 'Rejection'}</ErpButton>
          </div>
        </form>
      </ModalFrame>
    </>
  );
}
