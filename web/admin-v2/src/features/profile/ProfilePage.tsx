import { useQuery } from '@tanstack/react-query';
import { ErpButton, ErpIcon, StatusBadge } from '../../components/erp/ErpControls';
import { MasterCrudTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import { useAuth } from '../../core/auth/permissions';

interface ProfileDto {
  username?: string;
  fullName?: string;
  email?: string;
  phone?: string;
  role?: string;
  department?: string;
  branch?: string;
  mfaEnabled?: boolean;
}

export function ProfilePage({ onLogout }: { onLogout: () => void }) {
  const { session } = useAuth();

  const profileQuery = useQuery({
    queryKey: ['profile'],
    queryFn: async ({ signal }) => (await apiRequest<ProfileDto>('/api/profile', { signal })).data,
  });

  const p = profileQuery.data;

  return (
    <MasterCrudTemplate
      title="My Profile"
      subtitle="Authenticated account details from /api/profile"
      icon="customer"
      actions={
        <ErpButton roleVariant="delete" size="sm" icon="cancel" onClick={onLogout}>
          Sign Out
        </ErpButton>
      }
      content={
        <div className="erp-card p-5 space-y-4 max-w-xl">
          <div className="flex items-center gap-3">
            <ErpIcon name="customer" size={24} />
            <div>
              <div className="text-lg font-bold">{p?.fullName ?? session?.displayName ?? 'User'}</div>
              <div className="text-xs erp-fg-neutral erp-mono">{p?.username ?? session?.username}</div>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="erp-card p-3">
              <div className="erp-fg-neutral font-semibold">Email</div>
              <div className="font-bold mt-1">{p?.email ?? '—'}</div>
            </div>
            <div className="erp-card p-3">
              <div className="erp-fg-neutral font-semibold">Phone</div>
              <div className="font-bold mt-1">{p?.phone ?? '—'}</div>
            </div>
            <div className="erp-card p-3">
              <div className="erp-fg-neutral font-semibold">Role</div>
              <div className="mt-1"><StatusBadge status={p?.role ?? session?.roles[0] ?? 'USER'} tone="indigo" /></div>
            </div>
            <div className="erp-card p-3">
              <div className="erp-fg-neutral font-semibold">MFA Status</div>
              <div className="mt-1"><StatusBadge status={p?.mfaEnabled ? 'ENABLED' : 'DISABLED'} tone={p?.mfaEnabled ? 'success' : 'warning'} /></div>
            </div>
          </div>
        </div>
      }
    />
  );
}
