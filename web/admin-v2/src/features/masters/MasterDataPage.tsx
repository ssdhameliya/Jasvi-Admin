import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ErpButton, ErpIcon, ErpInput, ErpTextarea, FormField, StatusBadge } from '../../components/erp/ErpControls';
import { useToast } from '../../components/erp/ToastProvider';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { WorkspaceSplitTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';

interface CategoryRow {
  code?: string;
  name?: string;
  label?: string;
  active?: boolean;
}

interface LookupRow {
  id?: number | string;
  lookupType?: string;
  lookupCode?: string;
  lookupValue?: string;
  code?: string;
  label?: string;
  name?: string;
  description?: string;
  displayOrder?: number;
  active?: boolean;
  rowVersion?: number;
}

export function MasterDataPage() {
  const [selectedCategory, setSelectedCategory] = useState<string>('');
  const [lookupModal, setLookupModal] = useState<Partial<LookupRow> | null>(null);
  const { pushToast } = useToast();
  const qc = useQueryClient();

  const categoriesQuery = useQuery({
    queryKey: ['master', 'categories'],
    queryFn: async ({ signal }) => (await apiRequest<CategoryRow[]>('/api/master/categories', { signal })).data ?? [],
  });

  const activeCategory = selectedCategory || categoriesQuery.data?.[0]?.code || categoriesQuery.data?.[0]?.name || '';

  const lookupsQuery = useQuery({
    queryKey: ['master', 'lookups', activeCategory],
    enabled: Boolean(activeCategory),
    queryFn: async ({ signal }) =>
      (await apiRequest<LookupRow[]>(`/api/master/lookups/values/category/${encodeURIComponent(activeCategory)}`, { signal })).data ?? [],
  });

  const refFormatsQuery = useQuery({
    queryKey: ['master', 'reference-formats'],
    queryFn: async ({ signal }) => (await apiRequest<unknown[]>('/api/master/reference-formats', { signal })).data ?? [],
  });

  const saveLookupMut = useMutation({
    mutationFn: async (item: Partial<LookupRow>) =>
      apiRequest('/api/master/lookups', {
        method: item.id !== undefined ? 'PUT' : 'POST',
        body: {
          id: item.id,
          lookupType: item.lookupType || activeCategory,
          lookupCode: item.lookupCode || item.code,
          lookupValue: item.lookupValue || item.label || item.name,
          description: item.description ?? '',
          displayOrder: Number(item.displayOrder ?? 0),
          active: item.active ?? true,
          rowVersion: item.rowVersion ?? 0,
        },
      }),
    onSuccess: (res) => {
      pushToast({
        tone: res.staged ? 'warning' : 'success',
        title: res.staged ? 'Sent for Approval' : 'Lookup Saved',
        body: res.staged?.userMessage,
      });
      setLookupModal(null);
      void qc.invalidateQueries({ queryKey: ['master', 'lookups', activeCategory] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const toggleActiveMut = useMutation({
    mutationFn: async (item: LookupRow) =>
      apiRequest(
        `/api/master/lookups/${encodeURIComponent(String(item.id))}/active?active=${String(item.active === false)}&rowVersion=${String(item.rowVersion ?? -1)}`,
        { method: 'PUT' }
      ),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Status Updated' });
      void qc.invalidateQueries({ queryKey: ['master', 'lookups', activeCategory] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Toggle Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const deleteLookupMut = useMutation({
    mutationFn: async (id: number | string) =>
      apiRequest(`/api/master/lookups/${encodeURIComponent(String(id))}`, { method: 'DELETE' }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Lookup Deleted' });
      void qc.invalidateQueries({ queryKey: ['master', 'lookups', activeCategory] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Delete Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const syncRefsMut = useMutation({
    mutationFn: async () => apiRequest('/api/master/reference-formats/sync-all', { method: 'POST' }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Reference Formats Synced' });
      void qc.invalidateQueries({ queryKey: ['master', 'reference-formats'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Sync Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const errorMsg = categoriesQuery.error instanceof Error ? categoriesQuery.error.message : null;

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    if (lookupModal) saveLookupMut.mutate(lookupModal);
  };

  return (
    <>
      <WorkspaceSplitTemplate
        title="Master Data & Reference Formats"
        subtitle="Full CRUD via /api/master/lookups and /api/master/reference-formats"
        icon="folder"
        actions={
          <div className="flex gap-2">
            {activeCategory ? (
              <ErpButton roleVariant="create" size="sm" icon="create" onClick={() => setLookupModal({ lookupType: activeCategory, active: true, displayOrder: 0 })}>
                Add Value
              </ErpButton>
            ) : null}
            <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void qc.invalidateQueries({ queryKey: ['master'] })}>
              Refresh
            </ErpButton>
          </div>
        }
        listPane={
          <div className="space-y-1.5">
            <div className="text-xs font-bold erp-fg-neutral uppercase px-2">Categories ({categoriesQuery.data?.length ?? 0})</div>
            {(categoriesQuery.data ?? []).map((cat, idx) => {
              const code = cat.code ?? cat.name ?? String(idx);
              return (
                <ErpButton
                  key={code}
                  roleVariant={activeCategory === code ? 'primary' : 'ghost'}
                  size="sm"
                  className="w-full justify-start"
                  onClick={() => setSelectedCategory(code)}
                >
                  {cat.label ?? cat.name ?? code}
                </ErpButton>
              );
            })}
          </div>
        }
        editorPane={
          errorMsg ? (
            <div className="erp-card p-4 erp-tone-danger text-sm font-semibold">Failed to load master categories: {errorMsg}</div>
          ) : (
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-bold">
                    <ErpIcon name="tag" size={16} />
                    <span>Lookup Values — {activeCategory || 'Select a category'}</span>
                  </div>
                  <StatusBadge status={`${lookupsQuery.data?.length ?? 0} VALUES`} tone="indigo" />
                </div>
                {(lookupsQuery.data ?? []).length === 0 ? (
                  <p className="text-xs erp-fg-neutral m-0">No lookup values returned for this category.</p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {(lookupsQuery.data ?? []).map((item, idx) => (
                      <div key={String(item.id ?? item.lookupCode ?? item.code ?? idx)} className="erp-card p-3 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-xs font-bold">{item.lookupValue ?? item.label ?? item.name ?? item.code}</div>
                            <div className="text-xs erp-mono erp-fg-neutral">{item.lookupCode ?? item.code}</div>
                          </div>
                          <StatusBadge status={item.active === false ? 'INACTIVE' : 'ACTIVE'} />
                        </div>
                        {item.id !== undefined ? (
                          <div className="flex flex-wrap gap-1.5">
                            <ErpButton roleVariant="edit" size="sm" icon="edit" onClick={() => setLookupModal(item)}>Edit</ErpButton>
                            <ErpButton roleVariant="secondary" size="sm" onClick={() => toggleActiveMut.mutate(item)}>
                              {item.active === false ? 'Activate' : 'Deactivate'}
                            </ErpButton>
                            <ErpButton roleVariant="delete" size="sm" icon="delete" onClick={() => deleteLookupMut.mutate(item.id as number | string)}>Delete</ErpButton>
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2 pt-3 border-t">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-bold">
                    <ErpIcon name="sales" size={16} />
                    <span>Reference Formats ({Array.isArray(refFormatsQuery.data) ? refFormatsQuery.data.length : 0})</span>
                  </div>
                  <ErpButton roleVariant="save" size="sm" icon="refresh" disabled={syncRefsMut.isPending} onClick={() => syncRefsMut.mutate()}>
                    Sync All Schemes
                  </ErpButton>
                </div>
                <p className="text-xs erp-fg-neutral m-0">
                  Synchronizes all canonical reference numbering schemes from backend `/api/master/reference-formats/sync-all`.
                </p>
              </div>
            </div>
          )
        }
      />

      <ModalFrame
        open={Boolean(lookupModal)}
        title={lookupModal?.id !== undefined ? 'Edit Lookup Value' : 'Add Lookup Value'}
        icon="tag"
        onClose={() => setLookupModal(null)}
      >
        <form className="space-y-3" onSubmit={handleSave}>
          <FormField label="Code" icon="tag" required htmlFor="lk-code">
            <ErpInput
              id="lk-code"
              value={lookupModal?.lookupCode ?? lookupModal?.code ?? ''}
              onChange={(e) => setLookupModal((p) => ({ ...p, lookupCode: e.target.value, code: e.target.value }))}
            />
          </FormField>
          <FormField label="Display Value" icon="edit" required htmlFor="lk-val">
            <ErpInput
              id="lk-val"
              value={lookupModal?.lookupValue ?? lookupModal?.label ?? lookupModal?.name ?? ''}
              onChange={(e) => setLookupModal((p) => ({ ...p, lookupValue: e.target.value, label: e.target.value }))}
            />
          </FormField>
          <FormField label="Description" icon="folder" htmlFor="lk-desc">
            <ErpTextarea
              id="lk-desc"
              value={lookupModal?.description ?? ''}
              onChange={(e) => setLookupModal((p) => ({ ...p, description: e.target.value }))}
            />
          </FormField>
          <FormField label="Display Order" icon="layers" htmlFor="lk-order">
            <ErpInput
              id="lk-order"
              type="number"
              value={String(lookupModal?.displayOrder ?? 0)}
              onChange={(e) => setLookupModal((p) => ({ ...p, displayOrder: Number(e.target.value) }))}
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <ErpButton roleVariant="ghost" onClick={() => setLookupModal(null)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" icon="save" disabled={saveLookupMut.isPending}>
              {saveLookupMut.isPending ? 'Saving...' : 'Save'}
            </ErpButton>
          </div>
        </form>
      </ModalFrame>
    </>
  );
}
