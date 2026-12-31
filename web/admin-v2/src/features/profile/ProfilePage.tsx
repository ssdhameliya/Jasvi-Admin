import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ErpButton,
  ErpIcon,
  ErpInput,
  FormField,
  StatusBadge,
} from '../../components/erp/ErpControls';
import { KpiCardRow } from '../../components/erp/KpiCardRow';
import { useToast } from '../../components/erp/ToastProvider';
import { apiRequest } from '../../core/api/httpClient';
import { changeOwnPassword, setStoredToken } from '../../core/auth/authApi';
import { useAuth } from '../../core/auth/permissions';
import { formatBusinessDateTime } from '../../core/clock/businessClock';

export interface ProfileDto {
  id?: number;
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
  lastLogin?: string;
  rowVersion?: number;
  avatarData?: string;
  companyName?: string;
  companyCode?: string;
}

const MAX_AVATAR_BYTES = 512 * 1024;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function ProfilePage({ onLogout, onAvatarChanged }: { onLogout: () => void; onAvatarChanged?: () => void }) {
  const { session } = useAuth();
  const { pushToast } = useToast();
  const qc = useQueryClient();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [department, setDepartment] = useState('');
  const [branch, setBranch] = useState('');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPerms, setShowPerms] = useState(false);

  const profileQuery = useQuery({
    queryKey: ['profile'],
    queryFn: async ({ signal }) => (await apiRequest<ProfileDto>('/api/profile', { signal })).data,
  });

  const p = profileQuery.data;

  useEffect(() => {
    if (!p) return;
    setFullName(p.fullName ?? '');
    setEmail(p.email ?? '');
    setPhone(p.phone ?? '');
    setDepartment(p.department ?? '');
    setBranch(p.branch ?? '');
  }, [p]);

  const saveProfileMut = useMutation({
    mutationFn: async () => {
      if (!fullName.trim()) throw new Error('Full Name is required.');
      if (!EMAIL_RE.test(email.trim())) throw new Error('Enter a valid email address.');
      return apiRequest<ProfileDto>('/api/profile', {
        method: 'PUT',
        body: {
          fullName: fullName.trim(),
          email: email.trim(),
          phone: phone.trim(),
          department: department.trim(),
          branch: branch.trim(),
          rowVersion: p?.rowVersion ?? 0,
        },
      });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Profile Updated', body: 'Changes saved to server.' });
      void qc.invalidateQueries({ queryKey: ['profile'] });
      onAvatarChanged?.();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Update Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const uploadAvatarMut = useMutation({
    mutationFn: async (dataUrl: string) => apiRequest<ProfileDto>('/api/profile/avatar', { method: 'PUT', body: { avatarData: dataUrl } }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Profile Photo Updated' });
      void qc.invalidateQueries({ queryKey: ['profile'] });
      onAvatarChanged?.();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Avatar Upload Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const removeAvatarMut = useMutation({
    mutationFn: async () => apiRequest<ProfileDto>('/api/profile/avatar', { method: 'DELETE' }),
    onSuccess: () => {
      pushToast({ tone: 'info', title: 'Profile Photo Removed' });
      void qc.invalidateQueries({ queryKey: ['profile'] });
      onAvatarChanged?.();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Remove Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const pwdMut = useMutation({
    mutationFn: async () => {
      if (!p?.id) throw new Error('User ID is not loaded yet.');
      if (!currentPassword) throw new Error('Enter your current password.');
      if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
        throw new Error('New password must be at least 8 characters and include a letter and a number.');
      }
      if (newPassword !== confirmPassword) throw new Error('New password and confirmation do not match.');
      return changeOwnPassword(p.id, currentPassword, newPassword);
    },
    onSuccess: (res) => {
      if (res.accessToken) {
        setStoredToken(res.accessToken);
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      pushToast({ tone: 'success', title: 'Password Updated', body: 'Session token rotated cleanly.' });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Password Change Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const handleAvatarFile = (file: File | undefined) => {
    if (!file) return;
    if (!/\.(png|jpe?g)$/i.test(file.name)) {
      pushToast({ tone: 'warning', title: 'Invalid File', body: 'Only PNG, JPG, or JPEG images are allowed.' });
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      pushToast({ tone: 'warning', title: 'File Too Large', body: 'Avatar image must be 512 KB or smaller.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        uploadAvatarMut.mutate(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const statusLabel = p?.locked ? 'LOCKED' : p?.active === false ? 'INACTIVE' : 'ACTIVE';
  const companyLabel = p?.companyName
    ? `${p.companyName}${p.companyCode ? ` [${p.companyCode}]` : ''}`
    : 'Global / HQ Default (Unbound)';
  const perms = Array.from(session?.permissions ?? []).sort();

  const avatarSrc = p?.avatarData
    ? (p.avatarData.startsWith('data:') ? p.avatarData : `data:image/png;base64,${p.avatarData}`)
    : null;

  return (
    <div className="erp-page-fullwidth">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <ErpIcon name="customer" size={22} tone="primary" />
          <div>
            <h1 className="m-0 text-lg font-extrabold">My Profile</h1>
            <div className="text-xs erp-fg-neutral">1:1 Jasvi-Desktop account identity, avatar, security &amp; password (/api/profile)</div>
          </div>
        </div>
        <div className="flex gap-2">
          <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void profileQuery.refetch()}>Refresh</ErpButton>
          <ErpButton roleVariant="delete" size="sm" icon="cancel" onClick={onLogout}>Sign Out</ErpButton>
        </div>
      </div>

      <KpiCardRow items={[
        { id: 'role', label: 'Role', value: p?.role ?? session?.roles[0] ?? 'USER', icon: 'security', tone: 'indigo', sublabel: p?.accessLevel ?? 'STANDARD' },
        { id: 'stat', label: 'Account Status', value: statusLabel, icon: 'approve', tone: statusLabel === 'ACTIVE' ? 'success' : 'danger', sublabel: p?.username ?? session?.username },
        { id: 'mfa', label: 'MFA Protection', value: p?.mfaEnabled ? 'ENABLED' : 'DISABLED', icon: 'lock', tone: p?.mfaEnabled ? 'success' : 'warning' },
        { id: 'last', label: 'Last Login', value: p?.lastLogin ? formatBusinessDateTime(p.lastLogin) : 'Never', icon: 'clock', tone: 'teal' },
      ]} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <section className="erp-card p-5 space-y-4">
          <div className="flex items-center gap-3">
            {avatarSrc ? (
              <img src={avatarSrc} alt="Profile avatar" className="w-16 h-16 rounded-full object-cover border" />
            ) : (
              <div className="w-16 h-16 rounded-full border flex items-center justify-center font-extrabold text-lg erp-tone-primary">
                {(p?.fullName ?? session?.displayName ?? 'U').slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="font-extrabold text-base truncate">{p?.fullName ?? session?.displayName ?? 'User'}</div>
              <div className="text-xs erp-fg-neutral erp-mono truncate">{p?.username ?? session?.username}</div>
              <div className="mt-1"><StatusBadge status={statusLabel} tone={statusLabel === 'ACTIVE' ? 'success' : 'danger'} /></div>
            </div>
          </div>

          <div className="space-y-2 text-xs">
            <FormField label="Upload Photo (PNG/JPG, max 512 KB)" icon="import" htmlFor="prof-av">
              <ErpInput id="prof-av" type="file" accept=".png,.jpg,.jpeg" onChange={(e) => handleAvatarFile(e.target.files?.[0])} />
            </FormField>
            {avatarSrc ? (
              <ErpButton roleVariant="delete" size="sm" icon="delete" disabled={removeAvatarMut.isPending} onClick={() => removeAvatarMut.mutate()}>
                Remove Photo
              </ErpButton>
            ) : null}
          </div>

          <div className="erp-card p-3 space-y-1.5 text-xs">
            <div><span className="erp-fg-neutral font-semibold">Assigned Company: </span><strong>{companyLabel}</strong></div>
            <div><span className="erp-fg-neutral font-semibold">Access Level: </span><strong>{p?.accessLevel ?? 'STANDARD'}</strong></div>
            <div><span className="erp-fg-neutral font-semibold">Effective Permissions: </span><strong>{perms.length}</strong></div>
            <ErpButton roleVariant="secondary" size="sm" icon="security" onClick={() => setShowPerms((v) => !v)}>
              {showPerms ? 'Hide Permissions' : 'View My Permissions'}
            </ErpButton>
          </div>
        </section>

        <section className="lg:col-span-2 space-y-4">
          <form className="erp-card p-5 space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); saveProfileMut.mutate(); }}>
            <div className="font-bold text-sm flex items-center gap-2">
              <ErpIcon name="edit" size={16} tone="primary" />
              <span>Profile Details</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField label="Full Name" icon="customer" required htmlFor="pf-name">
                <ErpInput id="pf-name" value={fullName} onChange={(e) => setFullName(e.target.value)} />
              </FormField>
              <FormField label="Email Address" icon="email" required htmlFor="pf-email">
                <ErpInput id="pf-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              </FormField>
              <FormField label="Phone" icon="phone" htmlFor="pf-phone">
                <ErpInput id="pf-phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
              </FormField>
              <FormField label="Department" icon="layers" htmlFor="pf-dept">
                <ErpInput id="pf-dept" value={department} onChange={(e) => setDepartment(e.target.value)} />
              </FormField>
              <FormField label="Branch" icon="company" htmlFor="pf-branch">
                <ErpInput id="pf-branch" value={branch} onChange={(e) => setBranch(e.target.value)} />
              </FormField>
              <FormField label="Username (read-only)" icon="tag" htmlFor="pf-user">
                <ErpInput id="pf-user" value={p?.username ?? session?.username ?? ''} readOnly />
              </FormField>
            </div>
            <div className="flex justify-end">
              <ErpButton type="submit" roleVariant="save" size="sm" icon="save" disabled={saveProfileMut.isPending}>
                {saveProfileMut.isPending ? 'Saving...' : 'Save Profile'}
              </ErpButton>
            </div>
          </form>

          <form className="erp-card p-5 space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); pwdMut.mutate(); }}>
            <div className="font-bold text-sm flex items-center gap-2">
              <ErpIcon name="key" size={16} tone="warning" />
              <span>Change Password</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <FormField label="Current Password" icon="lock" required htmlFor="pw-cur">
                <ErpInput id="pw-cur" type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
              </FormField>
              <FormField label="New Password (8+, letter+digit)" icon="key" required htmlFor="pw-new">
                <ErpInput id="pw-new" type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
              </FormField>
              <FormField label="Confirm New Password" icon="key" required htmlFor="pw-cfm">
                <ErpInput id="pw-cfm" type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
              </FormField>
            </div>
            <div className="flex justify-end">
              <ErpButton type="submit" roleVariant="warning" size="sm" icon="key" disabled={pwdMut.isPending}>
                {pwdMut.isPending ? 'Updating...' : 'Update Password'}
              </ErpButton>
            </div>
          </form>
        </section>
      </div>

      {showPerms ? (
        <section className="erp-card p-4 space-y-2">
          <div className="font-bold text-sm">My Effective Permissions ({perms.length})</div>
          <div className="flex flex-wrap gap-1.5">
            {perms.map((perm) => (
              <StatusBadge key={perm} status={perm} tone="indigo" />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
