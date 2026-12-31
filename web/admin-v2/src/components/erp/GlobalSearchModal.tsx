import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ErpButton, ErpIcon, ErpInput, ErpPillTab, StatusBadge } from './ErpControls';
import { ModalFrame } from './dialogs/ErpModals';
import { useToast } from './ToastProvider';
import { apiRequest } from '../../core/api/httpClient';
import { useAuth } from '../../core/auth/permissions';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import type { IconKey } from '../../core/ui/iconRegistry';

export interface GlobalSearchHit {
  module?: string;
  moduleKey?: string;
  recordId?: number;
  reference?: string;
  description?: string;
  detail?: string;
  targetFxml?: string;
  permission?: string;
}

const ALL_MODULES = 'All Results';

function moduleIcon(moduleName: string): IconKey {
  const m = moduleName.toLowerCase();
  if (m.includes('sale') || m.includes('invoice')) return 'sales';
  if (m.includes('purchase') || m.includes('bill')) return 'purchase';
  if (m.includes('quot')) return 'quotation';
  if (m.includes('return')) return 'return';
  if (m.includes('credit') || m.includes('debit') || m.includes('payment')) return 'payment';
  if (m.includes('customer') || m.includes('party')) return 'customer';
  if (m.includes('supplier') || m.includes('vendor')) return 'supplier';
  if (m.includes('item') || m.includes('product')) return 'item';
  if (m.includes('stock') || m.includes('godown') || m.includes('warehouse')) return 'warehouse';
  if (m.includes('bank') || m.includes('expense')) return 'bank';
  if (m.includes('reminder')) return 'clock';
  if (m.includes('email')) return 'email';
  if (m.includes('whatsapp')) return 'whatsapp';
  if (m.includes('enquir')) return 'chat';
  return 'folder';
}

function splitTokens(detail: string | undefined): string[] {
  if (!detail) return [];
  return detail
    .split(/[•|]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export function GlobalSearchModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [inputText, setInputText] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [selectedModule, setSelectedModule] = useState<string>(ALL_MODULES);
  const { hasPermission } = useAuth();
  const { openDeepLink } = useDeepLink();
  const { pushToast } = useToast();

  // Debounced live remote search matching GlobalSearchController + RealtimeSearchSupport
  useEffect(() => {
    if (!open) return;
    const trimmed = inputText.trim();
    if (trimmed.length === 0) {
      setSubmittedQuery('');
      return;
    }
    if (trimmed.length < 2) return;
    const timer = window.setTimeout(() => {
      setSubmittedQuery(trimmed);
    }, 240);
    return () => window.clearTimeout(timer);
  }, [inputText, open]);

  const searchQuery = useQuery({
    queryKey: ['support', 'search', submittedQuery],
    enabled: open && submittedQuery.length >= 2,
    queryFn: async ({ signal }) =>
      (await apiRequest<GlobalSearchHit[]>(`/api/support/search?q=${encodeURIComponent(submittedQuery)}`, { signal })).data ?? [],
  });

  // Strict RBAC permission filter matching GlobalSearchService.java:20
  const permittedHits = useMemo(() => {
    const raw = searchQuery.data ?? [];
    return raw.filter((hit) => !hit.permission || hit.permission.trim() === '' || hasPermission(hit.permission));
  }, [searchQuery.data, hasPermission]);

  const moduleCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const hit of permittedHits) {
      const mod = hit.module?.trim() || 'Other';
      map.set(mod, (map.get(mod) ?? 0) + 1);
    }
    return map;
  }, [permittedHits]);

  const visibleHits = useMemo(() => {
    if (selectedModule === ALL_MODULES) return permittedHits;
    return permittedHits.filter((h) => (h.module?.trim() || 'Other') === selectedModule);
  }, [permittedHits, selectedModule]);

  const grouped = useMemo(() => {
    const map = new Map<string, GlobalSearchHit[]>();
    for (const hit of visibleHits) {
      const mod = hit.module?.trim() || 'Other';
      const arr = map.get(mod) ?? [];
      arr.push(hit);
      map.set(mod, arr);
    }
    return Array.from(map.entries());
  }, [visibleHits]);

  const triggerSearch = () => {
    const q = inputText.trim();
    if (!q) {
      setSubmittedQuery('');
      setSelectedModule(ALL_MODULES);
      return;
    }
    setSelectedModule(ALL_MODULES);
    setSubmittedQuery(q);
  };

  const clearSearch = () => {
    setInputText('');
    setSubmittedQuery('');
    setSelectedModule(ALL_MODULES);
  };

  const handleOpenHit = (hit: GlobalSearchHit) => {
    const ok = openDeepLink({
      moduleKey: hit.moduleKey ?? hit.module,
      targetFxml: hit.targetFxml,
      reference: hit.reference,
      recordId: hit.recordId,
      source: 'Global Search',
    });
    if (!ok) {
      pushToast({
        tone: 'warning',
        title: 'Route Unavailable',
        body: `Could not resolve ${hit.module ?? hit.reference ?? 'record'}.`,
      });
      return;
    }
    onClose();
  };

  const moduleEntries = Array.from(moduleCounts.entries());
  const effectiveSelected =
    selectedModule === ALL_MODULES || moduleCounts.has(selectedModule) ? selectedModule : ALL_MODULES;

  return (
    <ModalFrame
      open={open}
      size="workspace"
      title="Global Search"
      subtitle="Search every permitted ERP module, see every match and open the exact record."
      icon="search"
      onClose={onClose}
    >
      <div className="gs-shell">
        <div className="gs-query-bar">
          <ErpIcon name="search" size={18} tone="primary" />
          <ErpInput
            autoFocus
            value={inputText}
            placeholder="Search customer, supplier, item, invoice, purchase, return, payment, bank narration, reminder…"
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                triggerSearch();
              }
            }}
          />
          <ErpButton roleVariant="primary" size="sm" icon="search" disabled={searchQuery.isFetching} onClick={triggerSearch}>
            {searchQuery.isFetching ? 'Searching...' : 'Search'}
          </ErpButton>
          <ErpButton roleVariant="secondary" size="sm" icon="delete" onClick={clearSearch}>
            Clear
          </ErpButton>
        </div>

        <div className="gs-body">
          <aside className="gs-rail">
            <div className="erp-field-hint font-bold uppercase tracking-wider">SEARCH ACROSS</div>
            <div className="font-bold text-sm">Modules</div>
            <div className="gs-rail-list">
              <ErpPillTab
                active={effectiveSelected === ALL_MODULES}
                tone="primary"
                icon="search"
                onClick={() => setSelectedModule(ALL_MODULES)}
              >
                {`${ALL_MODULES} (${permittedHits.length})`}
              </ErpPillTab>
              {moduleEntries.map(([mod, count]) => (
                <ErpPillTab
                  key={mod}
                  active={effectiveSelected === mod}
                  tone="info"
                  icon={moduleIcon(mod)}
                  onClick={() => setSelectedModule(mod)}
                >
                  {`${mod} (${count})`}
                </ErpPillTab>
              ))}
            </div>
            <div className="erp-settings-impact mt-auto">
              Only modules allowed by your role are searched.
            </div>
          </aside>

          <section className="flex flex-col gap-2.5 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-sm">Search Results</span>
                <StatusBadge status={`${visibleHits.length} visible`} tone="primary" />
                <StatusBadge status={`${permittedHits.length} total results`} tone="info" />
                <StatusBadge status={`${moduleCounts.size} modules`} tone="indigo" />
              </div>
              <span className="erp-field-hint">Double-click any row or use View</span>
            </div>

            <div className="gs-results-scroll">
              {searchQuery.error ? (
                <div className="erp-settings-subcard erp-tone-danger text-sm font-semibold">
                  Search could not be completed: {searchQuery.error instanceof Error ? searchQuery.error.message : 'Server error'}
                </div>
              ) : !submittedQuery ? (
                <div className="erp-settings-subcard text-xs erp-fg-neutral">
                  Search invoices, orders, parties, items, returns, payments, bank transactions, reminders, communications and master data.
                </div>
              ) : searchQuery.isFetching && permittedHits.length === 0 ? (
                <div className="erp-settings-subcard text-xs erp-fg-neutral">Searching all permitted modules…</div>
              ) : visibleHits.length === 0 ? (
                <div className="erp-settings-subcard text-xs erp-fg-neutral">
                  {permittedHits.length === 0 ? 'No matching records found across permitted modules.' : 'No matching records in this module.'}
                </div>
              ) : (
                grouped.map(([mod, rows]) => (
                  <div key={mod} className="gs-group-card">
                    <div className="gs-group-header">
                      <span className="flex items-center gap-2">
                        <ErpIcon name={moduleIcon(mod)} size={15} tone="info" />
                        <span>{mod}</span>
                      </span>
                      <StatusBadge status={`${rows.length} match${rows.length === 1 ? '' : 'es'}`} tone="info" />
                    </div>
                    {rows.map((hit, idx) => {
                      const tokens = splitTokens(hit.detail);
                      return (
                        <div
                          key={`${mod}-${hit.reference ?? idx}`}
                          className="gs-row"
                          onDoubleClick={() => handleOpenHit(hit)}
                        >
                          <div className="gs-icon-well">
                            <ErpIcon name={moduleIcon(mod)} size={16} tone="primary" />
                          </div>
                          <div className="flex-1 min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold erp-mono text-xs erp-fg-primary">{hit.reference || '—'}</span>
                              <span className="text-xs erp-fg-secondary">{hit.description || ''}</span>
                            </div>
                            {tokens.length > 0 ? (
                              <div className="flex flex-wrap gap-1.5">
                                {tokens.map((tok, ti) => (
                                  <span key={String(ti)} className="gs-token">{tok}</span>
                                ))}
                              </div>
                            ) : null}
                          </div>
                          <ErpButton size="sm" roleVariant="view" icon="view" onClick={() => handleOpenHit(hit)}>
                            View
                          </ErpButton>
                        </div>
                      );
                    })}
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </div>
    </ModalFrame>
  );
}
