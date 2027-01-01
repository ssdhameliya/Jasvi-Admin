import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ActionMenu } from '../../components/erp/ActionMenu';
import {
  ErpButton,
  ErpInput,
  ErpSelect,
  ErpTextarea,
  ErpToggleSwitch,
  FormField,
  StatusBadge,
} from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { KpiCardRow } from '../../components/erp/KpiCardRow';
import { RegisterPageTemplate } from '../../components/templates/PageTemplates';
import { useToast } from '../../components/erp/ToastProvider';
import { useAppDialog } from '../../components/erp/dialogs/AppDialogProvider';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { useAuth } from '../../core/auth/permissions';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import { apiRequest } from '../../core/api/httpClient';
import { formatBusinessDateTime } from '../../core/clock/businessClock';

interface ClientProfileOption {
  id: number;
  clientName: string;
  gstin?: string;
}

interface TemplateVersionDto {
  id?: number | null;
  clientProfileId: number;
  templateName: string;
  versionCode: string;
  isActive: boolean;
  isLocked: boolean;
  vendorGstin?: string;
  matchingKeywords?: string;
  headerFieldsJson?: string;
  itemColumnsJson?: string;
  sampleFilePath?: string;
  createdAt?: string;
}

export function ClientTemplatesPage() {
  const { pushToast } = useToast();
  const { confirm } = useAppDialog();
  const qc = useQueryClient();
  const { isAdmin, hasPermission } = useAuth();
  const { pending, consumeForView, openDeepLink } = useDeepLink();
  const canEdit = isAdmin || hasPermission('TALLY.CREATE') || hasPermission('TALLY.EDIT');
  const canDelete = isAdmin || hasPermission('TALLY.DELETE') || hasPermission('TALLY.EDIT');

  const [selectedClientId, setSelectedClientId] = useState<string>('');
  const [gstinLookup, setGstinLookup] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [draft, setDraft] = useState<TemplateVersionDto>({
    id: null,
    clientProfileId: 0,
    templateName: '',
    versionCode: 'v1.0',
    isActive: true,
    isLocked: false,
    vendorGstin: '',
    matchingKeywords: '',
    headerFieldsJson: '[]',
    itemColumnsJson: '[]',
  });

  useEffect(() => {
    const dl = consumeForView('client-templates');
    if (dl?.recordId) {
      setSelectedClientId(String(dl.recordId));
    }
  }, [pending, consumeForView]);

  const clientsQ = useQuery({
    queryKey: ['tally', 'profiles'],
    queryFn: async ({ signal }) => {
      const res = await apiRequest<ClientProfileOption[]>('/api/tally-automation/profiles', { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  useEffect(() => {
    if (!selectedClientId && (clientsQ.data ?? []).length > 0) {
      setSelectedClientId(String(clientsQ.data?.[0]?.id ?? ''));
    }
  }, [clientsQ.data, selectedClientId]);

  const templatesQ = useQuery({
    queryKey: ['tally', 'templates', selectedClientId, gstinLookup],
    enabled: Boolean(selectedClientId) || gstinLookup.trim().length >= 10,
    queryFn: async ({ signal }) => {
      if (gstinLookup.trim().length >= 10) {
        const res = await apiRequest<TemplateVersionDto[]>(
          `/api/tally-automation/templates/by-gstin/${encodeURIComponent(gstinLookup.trim().toUpperCase())}`,
          { signal }
        );
        return Array.isArray(res.data) ? res.data : [];
      }
      const res = await apiRequest<TemplateVersionDto[]>(
        `/api/tally-automation/clients/${encodeURIComponent(selectedClientId)}/templates`,
        { signal }
      );
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const saveMut = useMutation({
    mutationFn: async () => {
      if (!draft.templateName.trim()) throw new Error('Template name is required.');
      const clientId = draft.clientProfileId || Number(selectedClientId);
      if (!clientId) throw new Error('Select a client profile first.');
      return apiRequest('/api/tally-automation/templates', {
        method: 'POST',
        body: { ...draft, clientProfileId: clientId, templateName: draft.templateName.trim(), vendorGstin: (draft.vendorGstin ?? '').trim().toUpperCase() },
      });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: draft.id ? 'Template Updated' : 'Template Created' });
      setModalOpen(false);
      void qc.invalidateQueries({ queryKey: ['tally', 'templates'] });
      void qc.invalidateQueries({ queryKey: ['tally', 'clients-directory'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const lockMut = useMutation({
    mutationFn: async (id: number) => apiRequest(`/api/tally-automation/templates/${id}/lock`, { method: 'POST' }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Template Locked' });
      void qc.invalidateQueries({ queryKey: ['tally', 'templates'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Lock Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const delMut = useMutation({
    mutationFn: async (id: number) => apiRequest(`/api/tally-automation/templates/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Template Deleted' });
      void qc.invalidateQueries({ queryKey: ['tally', 'templates'] });
      void qc.invalidateQueries({ queryKey: ['tally', 'clients-directory'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Delete Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const list = templatesQ.data ?? [];

  return (
    <>
      <RegisterPageTemplate
        title="Client Invoice Templates"
        subtitle="Configure vendor header/line-item extraction templates for Bill-to-Tally automation"
        icon="folder"
        actions={
          <div className="flex flex-wrap gap-2">
            <ErpButton size="sm" roleVariant="secondary" icon="supplier" onClick={() => openDeepLink({ moduleKey: 'CLIENTS_DIRECTORY', reference: '', source: 'Client Templates' })}>
              Clients Directory
            </ErpButton>
            <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void templatesQ.refetch()}>
              Refresh
            </ErpButton>
            {canEdit ? (
              <ErpButton
                size="sm"
                roleVariant="primary"
                icon="create"
                disabled={!selectedClientId}
                onClick={() => {
                  setDraft({
                    id: null,
                    clientProfileId: Number(selectedClientId),
                    templateName: '',
                    versionCode: 'v1.0',
                    isActive: true,
                    isLocked: false,
                    vendorGstin: '',
                    matchingKeywords: '',
                    headerFieldsJson: '[]',
                    itemColumnsJson: '[]',
                  });
                  setModalOpen(true);
                }}
              >
                New Template
              </ErpButton>
            ) : null}
          </div>
        }
        kpis={
          <KpiCardRow
            items={[
              { id: 'ct-tot', label: 'Templates', value: String(list.length), icon: 'folder', tone: 'primary' },
              { id: 'ct-act', label: 'Active', value: String(list.filter((t) => t.isActive).length), icon: 'approve', tone: 'success' },
              { id: 'ct-lck', label: 'Locked', value: String(list.filter((t) => t.isLocked).length), icon: 'lock', tone: 'warning' },
            ]}
          />
        }
        filters={
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-72">
              <ErpSelect aria-label="Client Profile" value={selectedClientId} onChange={(e) => { setGstinLookup(''); setSelectedClientId(e.target.value); }}>
                <option value="">Select client profile...</option>
                {(clientsQ.data ?? []).map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.clientName} {c.gstin ? `(${c.gstin})` : ''}
                  </option>
                ))}
              </ErpSelect>
            </div>
            <div className="w-60">
              <ErpInput
                aria-label="Lookup by Vendor GSTIN"
                placeholder="Or lookup by Vendor GSTIN..."
                value={gstinLookup}
                onChange={(e) => setGstinLookup(e.target.value.toUpperCase())}
              />
            </div>
          </div>
        }
        table={
          <ErpDataTable
            data={list.map((t, i) => ({ ...t, id: t.id ?? i }))}
            isLoading={templatesQ.isLoading}
            columns={[
              { accessorKey: 'templateName', header: 'Template Name', cell: ({ row }) => <span className="font-bold erp-fg-primary">{row.original.templateName}</span> },
              { accessorKey: 'versionCode', header: 'Version', meta: { align: 'center' }, cell: ({ row }) => <span className="erp-mono">{row.original.versionCode}</span> },
              { accessorKey: 'vendorGstin', header: 'Vendor GSTIN', cell: ({ row }) => <span className="erp-mono">{row.original.vendorGstin || '—'}</span> },
              { accessorKey: 'matchingKeywords', header: 'Matching Keywords', cell: ({ row }) => row.original.matchingKeywords || '—' },
              { accessorKey: 'isActive', header: 'Active', meta: { align: 'center' }, cell: ({ row }) => <StatusBadge status={row.original.isActive ? 'ACTIVE' : 'INACTIVE'} /> },
              { accessorKey: 'isLocked', header: 'Lock', meta: { align: 'center' }, cell: ({ row }) => <StatusBadge status={row.original.isLocked ? 'LOCKED' : 'EDITABLE'} /> },
              { accessorKey: 'createdAt', header: 'Created', cell: ({ row }) => (row.original.createdAt ? formatBusinessDateTime(new Date(row.original.createdAt)) : '—') },
              {
                id: 'actions',
                header: 'Actions',
                meta: { align: 'center' },
                cell: ({ row }) => {
                  const t = row.original;
                  return (
                    <ActionMenu
                      items={[
                        ...(canEdit && !t.isLocked
                          ? [{
                              id: 'edit',
                              label: 'Edit Template',
                              icon: 'edit' as const,
                              onSelect: () => {
                                setDraft({ ...t });
                                setModalOpen(true);
                              },
                            }]
                          : []),
                        ...(canEdit && !t.isLocked && t.id
                          ? [{
                              id: 'lock',
                              label: 'Lock Template',
                              icon: 'lock' as const,
                              onSelect: () => lockMut.mutate(Number(t.id)),
                            }]
                          : []),
                        ...(canDelete && t.id
                          ? [{
                              id: 'del',
                              label: 'Delete Template',
                              icon: 'delete' as const,
                              dividerBefore: true,
                              onSelect: async () => {
                                const ok = await confirm({
                                  title: 'Delete Template',
                                  message: `Delete template "${t.templateName}" (${t.versionCode})?`,
                                  confirmLabel: 'Delete',
                                });
                                if (ok) delMut.mutate(Number(t.id));
                              },
                            }]
                          : []),
                      ]}
                    />
                  );
                },
              },
            ]}
            emptyMessage="No extraction templates configured for this client."
          />
        }
      />

      <ModalFrame
        open={modalOpen}
        title={draft.id ? `Edit Template — ${draft.templateName}` : 'Create Extraction Template'}
        icon="folder"
        size="lg"
        onClose={() => setModalOpen(false)}
        footer={
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="secondary" onClick={() => setModalOpen(false)}>Cancel</ErpButton>
            <ErpButton roleVariant="save" icon="save" disabled={saveMut.isPending} onClick={() => saveMut.mutate()}>
              Save Template
            </ErpButton>
          </div>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <FormField label="Template Name *" icon="folder" htmlFor="ct-name">
            <ErpInput id="ct-name" value={draft.templateName} onChange={(e) => setDraft((p) => ({ ...p, templateName: e.target.value }))} />
          </FormField>
          <FormField label="Version Code" icon="audit" htmlFor="ct-ver">
            <ErpInput id="ct-ver" value={draft.versionCode} onChange={(e) => setDraft((p) => ({ ...p, versionCode: e.target.value }))} />
          </FormField>
          <FormField label="Vendor GSTIN" icon="key" htmlFor="ct-gstin">
            <ErpInput id="ct-gstin" value={draft.vendorGstin ?? ''} placeholder="24AAAAA0000A1Z5" onChange={(e) => setDraft((p) => ({ ...p, vendorGstin: e.target.value.toUpperCase() }))} />
          </FormField>
          <FormField label="Matching Keywords" icon="search" htmlFor="ct-kw">
            <ErpInput id="ct-kw" value={draft.matchingKeywords ?? ''} placeholder="comma-separated invoice keywords" onChange={(e) => setDraft((p) => ({ ...p, matchingKeywords: e.target.value }))} />
          </FormField>
          <div className="md:col-span-2">
            <ErpToggleSwitch checked={draft.isActive} onChange={(v) => setDraft((p) => ({ ...p, isActive: v }))} label="Active Template" tone="success" />
          </div>
          <div className="md:col-span-2">
            <FormField label="Header Fields JSON" icon="edit" htmlFor="ct-hdr">
              <ErpTextarea id="ct-hdr" rows={4} value={draft.headerFieldsJson ?? '[]'} onChange={(e) => setDraft((p) => ({ ...p, headerFieldsJson: e.target.value }))} />
            </FormField>
          </div>
          <div className="md:col-span-2">
            <FormField label="Item Columns JSON" icon="edit" htmlFor="ct-cols">
              <ErpTextarea id="ct-cols" rows={4} value={draft.itemColumnsJson ?? '[]'} onChange={(e) => setDraft((p) => ({ ...p, itemColumnsJson: e.target.value }))} />
            </FormField>
          </div>
        </div>
      </ModalFrame>
    </>
  );
}
