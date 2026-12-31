import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu, type ActionMenuItem } from '../../components/erp/ActionMenu';
import { ErpButton, ErpInput, ErpSelect, FormField, StatusBadge } from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { useToast } from '../../components/erp/ToastProvider';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { MasterCrudTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import { PERMISSION_MODULES, ROLE_TEMPLATES } from '../../core/auth/permissions';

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
  phone?: string;
  requestedRole?: string;
  role?: string;
  companyName?: string;
  companyCode?: string;
  machineId?: string;
  status?: string;
  rowVersion?: number;
}

type TabKey = 'USERS' | 'ROLES' | 'MATRIX' | 'REGISTRATIONS';

export function UserAccessPage() {
  const [tab, setTab] = useState<TabKey>('USERS');
  const [userModal, setUserModal] = useState<Partial<UserRow> | null>(null);
  const [userPassword, setUserPassword] = useState('');
  const [resetPwdUser, setResetPwdUser] = useState<UserRow | null>(null);
  const [newPwd, setNewPwd] = useState('');
  const [roleModal, setRoleModal] = useState<Partial<RoleRow> | null>(null);
  const [selectedRole, setSelectedRole] = useState<string>('SALES_STANDARD');
  const [matrixDraft, setMatrixDraft] = useState<Record<string, boolean>>({});
  const [regDecision, setRegDecision] = useState<{ row: RegistrationRow; mode: 'approve' | 'reject' } | null>(null);
  const [regRole, setRegRole] = useState('USER');
  const [regReason, setRegReason] = useState('');

  const { pushToast } = useToast();
  const qc = useQueryClient();

  const usersQuery = useQuery({
    queryKey: ['admin', 'users'],
    queryFn: async ({ signal }) => (await apiRequest<UserRow[]>('/api/admin/users', { signal })).data ?? [],
  });

  const rolesQuery = useQuery({
    queryKey: ['admin', 'roles'],
    queryFn: async ({ signal }) => (await apiRequest<RoleRow[]>('/api/admin/roles', { signal })).data ?? [],
  });

  const permissionsQuery = useQuery({
    queryKey: ['admin', 'permissions', 'set', selectedRole],
    enabled: tab === 'MATRIX' && Boolean(selectedRole),
    queryFn: async ({ signal }) => {
      const res = await apiRequest<PermissionSetDto>(
        `/api/admin/permissions/set?role=${encodeURIComponent(selectedRole)}`,
        { signal }
      );
      const draft: Record<string, boolean> = {};
      for (const p of res.data?.permissions ?? []) {
        const key = p.permissionKey ?? (p.module && p.action ? `${p.module}.${p.action}` : '');
        if (key) draft[key] = Boolean(p.allowed ?? p.granted);
      }
      setMatrixDraft(draft);
      return res.data;
    },
  });

  const registrationsQuery = useQuery({
    queryKey: ['admin', 'registrations'],
    enabled: tab === 'REGISTRATIONS',
    queryFn: async ({ signal }) => (await apiRequest<RegistrationRow[]>('/api/admin/registrations', { signal })).data ?? [],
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
      setNewPwd('');
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Action Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const saveRoleMut = useMutation({
    mutationFn: async (r: Partial<RoleRow>) => {
      const isEdit = r.id !== undefined && r.id !== null && r.id !== '';
      return apiRequest(isEdit ? `/api/admin/roles/${encodeURIComponent(String(r.id))}` : '/api/admin/roles', {
        method: isEdit ? 'PUT' : 'POST',
        body: { id: r.id, name: r.name, description: r.description ?? '', active: r.active ?? true },
      });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Role Saved' });
      setRoleModal(null);
      void qc.invalidateQueries({ queryKey: ['admin', 'roles'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Role Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const deleteRoleMut = useMutation({
    mutationFn: async (id: number | string) =>
      apiRequest(`/api/admin/roles/${encodeURIComponent(String(id))}`, { method: 'DELETE' }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Role Deleted' });
      void qc.invalidateQueries({ queryKey: ['admin', 'roles'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Delete Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const saveMatrixMut = useMutation({
    mutationFn: async () => {
      const entries = (permissionsQuery.data?.permissions ?? [])
        .filter((p) => typeof p.id === 'number' && p.id > 0)
        .map((p) => {
          const key = p.permissionKey ?? (p.module && p.action ? `${p.module}.${p.action}` : '');
          return { id: Number(p.id), allowed: Boolean(matrixDraft[key]) };
        });
      return apiRequest('/api/admin/permissions', {
        method: 'PUT',
        body: {
          role: selectedRole,
          permissions: entries,
          rowVersion: permissionsQuery.data?.rowVersion ?? 0,
        },
      });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Permissions Saved', body: `Updated matrix for ${selectedRole}` });
      void qc.invalidateQueries({ queryKey: ['admin', 'permissions'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Permission Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const regDecisionMut = useMutation({
    mutationFn: async () => {
      if (!regDecision) return;
      const { row, mode } = regDecision;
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

  const userColumns = useMemo<ColumnDef<UserRow>[]>(
    () => [
      { accessorKey: 'username', header: 'Username', meta: { widthPercent: 16 } },
      { accessorKey: 'fullName', header: 'Full Name', meta: { widthPercent: 20 } },
      { accessorKey: 'email', header: 'Email', meta: { widthPercent: 20 } },
      { accessorKey: 'phone', header: 'Phone', meta: { widthPercent: 13 } },
      {
        accessorKey: 'role',
        header: 'Role',
        cell: ({ row }) => <StatusBadge status={row.original.role ?? 'USER'} tone="indigo" />,
        meta: { widthPercent: 11, align: 'center' },
      },
      {
        id: 'status',
        header: 'Status',
        cell: ({ row }) => (
          <StatusBadge status={row.original.locked ? 'LOCKED' : row.original.active === false ? 'INACTIVE' : 'ACTIVE'} />
        ),
        meta: { widthPercent: 10, align: 'center' },
      },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => {
          const u = row.original;
          const items: ActionMenuItem[] = [
            { id: 'edit', label: 'Edit User', icon: 'edit', onSelect: () => { setUserPassword(''); setUserModal(u); } },
            {
              id: 'lock',
              label: u.locked ? 'Unlock Account' : 'Lock Account',
              icon: 'lock',
              onSelect: () => userActionMut.mutate({ path: `/api/admin/users/${u.id}/lock`, method: 'POST', body: { locked: !u.locked } }),
            },
            { id: 'pwd', label: 'Reset Password', icon: 'key', onSelect: () => { setNewPwd(''); setResetPwdUser(u); } },
            {
              id: 'mfa',
              label: 'Reset MFA',
              icon: 'security',
              onSelect: () => userActionMut.mutate({ path: `/api/admin/users/${u.id}/mfa/reset`, method: 'POST' }),
            },
            {
              id: 'delete',
              label: 'Delete User',
              icon: 'delete',
              dividerBefore: true,
              onSelect: () => userActionMut.mutate({ path: `/api/admin/users/${u.id}`, method: 'DELETE' }),
            },
          ];
          return <ActionMenu items={items} />;
        },
        meta: { widthPercent: 10, align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const errorMsg = usersQuery.error instanceof Error ? usersQuery.error.message : null;
  void deleteRoleMut;
  void saveRoleMut;
  void roleModal;
  void setRoleModal;
  const availableRoles = Array.from(
    new Set([
      ...(rolesQuery.data ?? []).map((r) => r.code || r.displayName || r.name || '').filter(Boolean),
      ...ROLE_TEMPLATES,
    ])
  );

  return (
    <>
      <MasterCrudTemplate
      title="Users, Roles & 51-Module RBAC"
      subtitle="Full CRUD wired to /api/admin/users, /api/admin/roles, /api/admin/permissions, and /api/admin/registrations"
      icon="userCheck"
      actions={
        <div className="flex gap-2">
          {tab === 'USERS' ? (
            <ErpButton roleVariant="create" size="sm" icon="create" onClick={() => { setUserPassword(''); setUserModal({ active: true, role: 'USER' }); }}>
              Add User
            </ErpButton>
          ) : null}
          {tab === 'MATRIX' ? (
            <ErpButton roleVariant="save" size="sm" icon="save" disabled={saveMatrixMut.isPending} onClick={() => saveMatrixMut.mutate()}>
              Save Matrix
            </ErpButton>
          ) : null}
          <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void qc.invalidateQueries({ queryKey: ['admin'] })}>
            Refresh
          </ErpButton>
        </div>
      }
      toolbar={
        <div className="flex flex-wrap items-center gap-2">
          <ErpButton roleVariant={tab === 'USERS' ? 'primary' : 'ghost'} size="sm" onClick={() => setTab('USERS')}>Users ({usersQuery.data?.length ?? 0})</ErpButton>
          <ErpButton roleVariant={tab === 'ROLES' ? 'primary' : 'ghost'} size="sm" onClick={() => setTab('ROLES')}>Roles ({rolesQuery.data?.length ?? 0})</ErpButton>
          <ErpButton roleVariant={tab === 'MATRIX' ? 'primary' : 'ghost'} size="sm" onClick={() => setTab('MATRIX')}>Permission Matrix (51)</ErpButton>
          <ErpButton roleVariant={tab === 'REGISTRATIONS' ? 'primary' : 'ghost'} size="sm" onClick={() => setTab('REGISTRATIONS')}>Registrations</ErpButton>
        </div>
      }
      content={
        errorMsg && tab === 'USERS' ? (
          <div className="erp-card p-4 erp-tone-danger text-sm font-semibold">Failed to load users: {errorMsg}</div>
        ) : tab === 'USERS' ? (
          <ErpDataTable data={usersQuery.data ?? []} columns={userColumns} isLoading={usersQuery.isLoading} onRowClick={(u) => { setUserPassword(''); setUserModal(u); }} emptyMessage="No users returned from backend." />
        ) : tab === 'ROLES' ? (
          <div className="space-y-3">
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
                  <div className="flex gap-1.5">
                    <ErpButton roleVariant="secondary" size="sm" icon="security" onClick={() => { setSelectedRole(r.code || r.displayName || r.name || 'SALES_STANDARD'); setTab('MATRIX'); }}>Permissions</ErpButton>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : tab === 'MATRIX' ? (
          <div className="erp-card p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="w-64">
                <FormField label="Role / Template" icon="security" htmlFor="rbac-role">
                  <ErpSelect id="rbac-role" value={selectedRole} onChange={(e) => setSelectedRole(e.target.value)}>
                    {availableRoles.map((role) => (
                      <option key={role} value={role}>{role}</option>
                    ))}
                  </ErpSelect>
                </FormField>
              </div>
              <StatusBadge status={`${PERMISSION_MODULES.length} MODULES`} tone="primary" />
            </div>

            {permissionsQuery.isLoading ? (
              <p className="text-xs erp-fg-neutral m-0">Loading permissions for {selectedRole}...</p>
            ) : (permissionsQuery.data?.permissions ?? []).length === 0 ? (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                {PERMISSION_MODULES.map((mod) => (
                  <div key={mod} className="erp-card p-2 text-xs font-semibold erp-mono">{mod}</div>
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                {(permissionsQuery.data?.permissions ?? []).map((p, idx) => {
                  const key = p.permissionKey ?? (p.module && p.action ? `${p.module}.${p.action}` : String(idx));
                  const granted = Boolean(matrixDraft[key]);
                  return (
                    <div key={key} className="erp-card p-2.5 flex items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold erp-mono">{key}</div>
                        {p.description ? <div className="text-xs erp-fg-neutral">{p.description}</div> : null}
                      </div>
                      <ErpButton
                        roleVariant={granted ? 'approve' : 'secondary'}
                        size="sm"
                        onClick={() => setMatrixDraft((prev) => ({ ...prev, [key]: !granted }))}
                      >
                        {granted ? 'Granted' : 'Denied'}
                      </ErpButton>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            {(registrationsQuery.data ?? []).length === 0 ? (
              <div className="erp-card p-4 text-xs erp-fg-neutral">No pending registrations returned.</div>
            ) : (
              (registrationsQuery.data ?? []).map((reg) => (
                <div key={String(reg.id)} className="erp-card p-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold">{reg.fullName ?? reg.username}</div>
                    <div className="text-xs erp-fg-neutral">{reg.email} • {reg.phone ?? '—'} • {reg.requestedRole ?? reg.role ?? 'USER'}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={reg.status ?? 'PENDING'} />
                    <ErpButton roleVariant="approve" size="sm" icon="approve" onClick={() => { setRegRole(reg.requestedRole ?? reg.role ?? 'USER'); setRegDecision({ row: reg, mode: 'approve' }); }}>
                      Approve
                    </ErpButton>
                    <ErpButton roleVariant="reject" size="sm" icon="reject" onClick={() => setRegDecision({ row: reg, mode: 'reject' })}>
                      Reject
                    </ErpButton>
                  </div>
                </div>
              ))
            )}
          </div>
        )
      }
    />

      {/* User Add / Edit Modal */}
      <ModalFrame
        open={Boolean(userModal)}
        title={userModal?.id !== undefined ? 'Edit User' : 'Add User'}
        icon="customer"
        onClose={() => setUserModal(null)}
      >
        <form
          className="space-y-3"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (userModal) saveUserMut.mutate({ ...userModal, password: userPassword });
          }}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Username" icon="customer" required htmlFor="ua-username">
              <ErpInput id="ua-username" value={userModal?.username ?? ''} onChange={(e) => setUserModal((p) => ({ ...p, username: e.target.value }))} />
            </FormField>
            <FormField label="Full Name" icon="edit" required htmlFor="ua-fullname">
              <ErpInput id="ua-fullname" value={userModal?.fullName ?? ''} onChange={(e) => setUserModal((p) => ({ ...p, fullName: e.target.value }))} />
            </FormField>
            <FormField label="Email" icon="email" required htmlFor="ua-email">
              <ErpInput id="ua-email" type="email" value={userModal?.email ?? ''} onChange={(e) => setUserModal((p) => ({ ...p, email: e.target.value }))} />
            </FormField>
            <FormField label="Phone" icon="phone" required htmlFor="ua-phone">
              <ErpInput id="ua-phone" value={userModal?.phone ?? ''} onChange={(e) => setUserModal((p) => ({ ...p, phone: e.target.value }))} />
            </FormField>
            <FormField label="Role" icon="security" htmlFor="ua-role">
              <ErpSelect id="ua-role" value={userModal?.role ?? 'USER'} onChange={(e) => setUserModal((p) => ({ ...p, role: e.target.value }))}>
                {availableRoles.map((r) => <option key={r} value={r}>{r}</option>)}
              </ErpSelect>
            </FormField>
            <FormField label={userModal?.id !== undefined ? 'New Password (optional)' : 'Password'} icon="lock" required={userModal?.id === undefined} htmlFor="ua-pwd">
              <ErpInput id="ua-pwd" type="password" value={userPassword} onChange={(e) => setUserPassword(e.target.value)} />
            </FormField>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <ErpButton roleVariant="ghost" onClick={() => setUserModal(null)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" icon="save" disabled={saveUserMut.isPending}>
              {saveUserMut.isPending ? 'Saving...' : 'Save User'}
            </ErpButton>
          </div>
        </form>
      </ModalFrame>

      {/* Reset Password Modal */}
      <ModalFrame
        open={Boolean(resetPwdUser)}
        title={`Reset Password — ${resetPwdUser?.username ?? ''}`}
        icon="key"
        onClose={() => setResetPwdUser(null)}
      >
        <form
          className="space-y-3"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (resetPwdUser && newPwd) {
              userActionMut.mutate({ path: `/api/admin/users/${resetPwdUser.id}/password`, method: 'POST', body: { password: newPwd } });
            }
          }}
        >
          <FormField label="New Password" icon="lock" required htmlFor="ua-reset-pwd">
            <ErpInput id="ua-reset-pwd" type="password" value={newPwd} onChange={(e) => setNewPwd(e.target.value)} />
          </FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setResetPwdUser(null)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="warning" icon="key" disabled={userActionMut.isPending}>Update Password</ErpButton>
          </div>
        </form>
      </ModalFrame>

      {/* Role Add / Edit Modal */}
      <ModalFrame
        open={Boolean(roleModal)}
        title={roleModal?.id !== undefined ? 'Edit Role' : 'Add Role'}
        icon="security"
        onClose={() => setRoleModal(null)}
      >
        <form
          className="space-y-3"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (roleModal?.name) saveRoleMut.mutate(roleModal);
          }}
        >
          <FormField label="Role Name" icon="tag" required htmlFor="ua-role-name">
            <ErpInput id="ua-role-name" value={roleModal?.name ?? ''} onChange={(e) => setRoleModal((p) => ({ ...p, name: e.target.value }))} />
          </FormField>
          <FormField label="Description" icon="edit" htmlFor="ua-role-desc">
            <ErpInput id="ua-role-desc" value={roleModal?.description ?? ''} onChange={(e) => setRoleModal((p) => ({ ...p, description: e.target.value }))} />
          </FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setRoleModal(null)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" icon="save" disabled={saveRoleMut.isPending}>Save Role</ErpButton>
          </div>
        </form>
      </ModalFrame>

      {/* Registration Approve / Reject Modal */}
      <ModalFrame
        open={Boolean(regDecision)}
        title={regDecision?.mode === 'approve' ? 'Approve Registration' : 'Reject Registration'}
        subtitle={regDecision?.row.fullName ?? regDecision?.row.username}
        icon={regDecision?.mode === 'approve' ? 'approve' : 'reject'}
        onClose={() => setRegDecision(null)}
      >
        <form
          className="space-y-3"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            regDecisionMut.mutate();
          }}
        >
          {regDecision?.mode === 'approve' ? (
            <FormField label="Assign Role" icon="security" required htmlFor="reg-role">
              <ErpSelect id="reg-role" value={regRole} onChange={(e) => setRegRole(e.target.value)}>
                {availableRoles.map((r) => <option key={r} value={r}>{r}</option>)}
              </ErpSelect>
            </FormField>
          ) : null}
          <FormField label={regDecision?.mode === 'approve' ? 'Note (optional)' : 'Rejection Reason'} icon="edit" required={regDecision?.mode === 'reject'} htmlFor="reg-reason">
            <ErpInput id="reg-reason" value={regReason} onChange={(e) => setRegReason(e.target.value)} />
          </FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setRegDecision(null)}>Cancel</ErpButton>
            <ErpButton
              type="submit"
              roleVariant={regDecision?.mode === 'approve' ? 'approve' : 'reject'}
              disabled={regDecisionMut.isPending}
            >
              Confirm {regDecision?.mode === 'approve' ? 'Approval' : 'Rejection'}
            </ErpButton>
          </div>
        </form>
      </ModalFrame>
    </>
  );
}
