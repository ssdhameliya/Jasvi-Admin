import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ErpButton, ErpInput, ErpTextarea, FormField, StatusBadge } from '../../components/erp/ErpControls';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { useToast } from '../../components/erp/ToastProvider';
import { apiRequest } from '../../core/api/httpClient';

export interface SetupStatusDto {
  required?: boolean;
  userCount?: number;
  adminCount?: number;
  workspaceInitialized?: boolean;
  requiresWorkspaceSetup?: boolean;
  requiresAdminSetup?: boolean;
}

/**
 * 1:1 Web port of Jasvi-Desktop SetupWizard.fxml wired to:
 * - GET  /api/setup/status
 * - POST /api/setup/workspace
 * - POST /api/setup/bootstrap
 */
export function SetupWizardModal({
  open,
  onClose,
  onCompleted,
}: {
  open: boolean;
  onClose: () => void;
  onCompleted?: () => void;
}) {
  const { pushToast } = useToast();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [company, setCompany] = useState({
    companyName: '',
    phone: '',
    companyEmail: '',
    gstin: '',
    address: '',
  });
  const [admin, setAdmin] = useState({
    adminName: '',
    adminUsername: '',
    adminEmail: '',
    adminPhone: '',
    adminPassword: '',
    confirmPassword: '',
  });

  const statusQ = useQuery({
    queryKey: ['setup', 'status'],
    enabled: open,
    queryFn: async ({ signal }) => (await apiRequest<SetupStatusDto>('/api/setup/status', { signal })).data,
  });

  useEffect(() => {
    if (!open) return;
    setStep(1);
  }, [open]);

  const workspaceMut = useMutation({
    mutationFn: async () => {
      if (!company.companyName.trim()) throw new Error('Company Name is required.');
      return apiRequest<{ success?: boolean; message?: string }>('/api/setup/workspace', {
        method: 'POST',
        body: {
          companyName: company.companyName.trim(),
          phone: company.phone.trim(),
          companyEmail: company.companyEmail.trim(),
          gstin: company.gstin.trim().toUpperCase(),
          address: company.address.trim(),
        },
      });
    },
    onSuccess: (res) => {
      pushToast({ tone: 'success', title: 'Workspace Initialized', body: res.data?.message });
      void statusQ.refetch();
      if (statusQ.data?.requiresAdminSetup) {
        setStep(3);
      } else {
        onCompleted?.();
        onClose();
      }
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Workspace Setup Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const bootstrapMut = useMutation({
    mutationFn: async () => {
      if (!company.companyName.trim()) throw new Error('Company Name is required.');
      if (!admin.adminName.trim() || !admin.adminUsername.trim() || !admin.adminEmail.trim()) {
        throw new Error('Admin Name, Username, and Email are required.');
      }
      if (admin.adminPassword.length < 8) {
        throw new Error('Admin password must be at least 8 characters.');
      }
      if (admin.adminPassword !== admin.confirmPassword) {
        throw new Error('Passwords do not match.');
      }
      return apiRequest<{ success?: boolean; message?: string }>('/api/setup/bootstrap', {
        method: 'POST',
        body: {
          companyName: company.companyName.trim(),
          phone: company.phone.trim(),
          companyEmail: company.companyEmail.trim(),
          gstin: company.gstin.trim().toUpperCase(),
          address: company.address.trim(),
          adminName: admin.adminName.trim(),
          adminUsername: admin.adminUsername.trim(),
          adminEmail: admin.adminEmail.trim(),
          adminPhone: admin.adminPhone.trim() || company.phone.trim(),
          adminPassword: admin.adminPassword,
        },
      });
    },
    onSuccess: (res) => {
      pushToast({ tone: 'success', title: 'Setup Complete', body: res.data?.message ?? 'Primary admin created.' });
      void statusQ.refetch();
      onCompleted?.();
      onClose();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Admin Bootstrap Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const st = statusQ.data;
  const setupDone = st ? !st.required && st.workspaceInitialized !== false : false;

  return (
    <ModalFrame
      open={open}
      size="lg"
      tone={setupDone ? 'complete' : 'security'}
      kicker="FIRST-RUN SETUP WIZARD"
      icon="settings"
      title="ERP Workspace & Admin Setup Wizard"
      subtitle="Step-by-step cloud workspace initialization and primary administrator bootstrap"
      onClose={onClose}
    >
      <div className="space-y-4 text-xs">
        <div className="erp-stage-pills">
          <div className="erp-stage-pill" data-state={step === 1 ? 'active' : 'done'}>1. Environment Check</div>
          <div className="erp-stage-pill" data-state={step === 2 ? 'active' : step > 2 ? 'done' : 'pending'}>2. Company Workspace</div>
          <div className="erp-stage-pill" data-state={step === 3 ? 'active' : 'pending'}>3. Primary Admin</div>
        </div>

        {step === 1 ? (
          <div className="space-y-3">
            {statusQ.isLoading ? <p className="erp-fg-neutral m-0">Checking server setup status...</p> : null}
            {statusQ.isError ? <div className="erp-card p-3 erp-tone-danger">Could not fetch /api/setup/status.</div> : null}
            {st ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="erp-card p-3">
                  <div className="erp-fg-neutral">Workspace</div>
                  <div className="pt-1"><StatusBadge status={st.workspaceInitialized ? 'INITIALIZED' : 'PENDING'} tone={st.workspaceInitialized ? 'success' : 'warning'} /></div>
                </div>
                <div className="erp-card p-3">
                  <div className="erp-fg-neutral">Admin Setup</div>
                  <div className="pt-1"><StatusBadge status={st.requiresAdminSetup ? 'REQUIRED' : 'READY'} tone={st.requiresAdminSetup ? 'warning' : 'success'} /></div>
                </div>
                <div className="erp-card p-3">
                  <div className="erp-fg-neutral">Users</div>
                  <div className="erp-mono font-bold text-sm">{st.userCount ?? 0}</div>
                </div>
                <div className="erp-card p-3">
                  <div className="erp-fg-neutral">Admins</div>
                  <div className="erp-mono font-bold text-sm">{st.adminCount ?? 0}</div>
                </div>
              </div>
            ) : null}
            <div className="erp-modal-detail-card">
              <span>
                {setupDone
                  ? 'This environment is already initialized and active. Workspace and admin bootstrap APIs are protected against accidental overwrite.'
                  : 'Complete the remaining setup steps to initialize your company profile and primary administrator account.'}
              </span>
            </div>
            <div className="flex justify-end gap-2">
              <ErpButton roleVariant="ghost" onClick={onClose}>Close</ErpButton>
              <ErpButton roleVariant="secondary" icon="refresh" onClick={() => void statusQ.refetch()}>Re-check</ErpButton>
              <ErpButton roleVariant="primary" disabled={setupDone} onClick={() => setStep(2)}>Continue</ErpButton>
            </div>
          </div>
        ) : step === 2 ? (
          <form
            className="space-y-3"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              if (st?.requiresAdminSetup) {
                setStep(3);
              } else {
                workspaceMut.mutate();
              }
            }}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField label="Company Name" icon="company" required htmlFor="sw-co">
                <ErpInput id="sw-co" value={company.companyName} onChange={(e) => setCompany((p) => ({ ...p, companyName: e.target.value }))} />
              </FormField>
              <FormField label="GSTIN" icon="tax" htmlFor="sw-gst">
                <ErpInput id="sw-gst" value={company.gstin} placeholder="24ABCDE1234F1Z5" onChange={(e) => setCompany((p) => ({ ...p, gstin: e.target.value }))} />
              </FormField>
              <FormField label="Company Email" icon="email" htmlFor="sw-em">
                <ErpInput id="sw-em" type="email" value={company.companyEmail} onChange={(e) => setCompany((p) => ({ ...p, companyEmail: e.target.value }))} />
              </FormField>
              <FormField label="Phone" icon="phone" htmlFor="sw-ph">
                <ErpInput id="sw-ph" value={company.phone} onChange={(e) => setCompany((p) => ({ ...p, phone: e.target.value }))} />
              </FormField>
            </div>
            <FormField label="Registered Address" icon="company" htmlFor="sw-addr">
              <ErpTextarea id="sw-addr" rows={2} value={company.address} onChange={(e) => setCompany((p) => ({ ...p, address: e.target.value }))} />
            </FormField>
            <div className="flex justify-between gap-2">
              <ErpButton roleVariant="ghost" onClick={() => setStep(1)}>Back</ErpButton>
              <div className="flex gap-2">
                <ErpButton roleVariant="ghost" onClick={onClose}>Cancel</ErpButton>
                <ErpButton type="submit" roleVariant="save" disabled={workspaceMut.isPending}>
                  {st?.requiresAdminSetup ? 'Next: Primary Admin' : 'Initialize Workspace'}
                </ErpButton>
              </div>
            </div>
          </form>
        ) : (
          <form
            className="space-y-3"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              bootstrapMut.mutate();
            }}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField label="Admin Full Name" icon="customer" required htmlFor="sw-an">
                <ErpInput id="sw-an" value={admin.adminName} onChange={(e) => setAdmin((p) => ({ ...p, adminName: e.target.value }))} />
              </FormField>
              <FormField label="Admin Username" icon="key" required htmlFor="sw-au">
                <ErpInput id="sw-au" value={admin.adminUsername} onChange={(e) => setAdmin((p) => ({ ...p, adminUsername: e.target.value }))} />
              </FormField>
              <FormField label="Admin Email" icon="email" required htmlFor="sw-ae">
                <ErpInput id="sw-ae" type="email" value={admin.adminEmail} onChange={(e) => setAdmin((p) => ({ ...p, adminEmail: e.target.value }))} />
              </FormField>
              <FormField label="Admin Mobile" icon="phone" htmlFor="sw-ap">
                <ErpInput id="sw-ap" value={admin.adminPhone} onChange={(e) => setAdmin((p) => ({ ...p, adminPhone: e.target.value }))} />
              </FormField>
              <FormField label="Password" icon="lock" required htmlFor="sw-pw">
                <ErpInput id="sw-pw" type="password" value={admin.adminPassword} onChange={(e) => setAdmin((p) => ({ ...p, adminPassword: e.target.value }))} />
              </FormField>
              <FormField label="Confirm Password" icon="lock" required htmlFor="sw-pw2">
                <ErpInput id="sw-pw2" type="password" value={admin.confirmPassword} onChange={(e) => setAdmin((p) => ({ ...p, confirmPassword: e.target.value }))} />
              </FormField>
            </div>
            <div className="flex justify-between gap-2">
              <ErpButton roleVariant="ghost" onClick={() => setStep(2)}>Back</ErpButton>
              <div className="flex gap-2">
                <ErpButton roleVariant="ghost" onClick={onClose}>Cancel</ErpButton>
                <ErpButton type="submit" roleVariant="save" disabled={bootstrapMut.isPending}>Complete Bootstrap</ErpButton>
              </div>
            </div>
          </form>
        )}
      </div>
    </ModalFrame>
  );
}
