import { ErpIcon } from '../../components/erp/ErpControls';
import { GeneralLedgerView } from './components/GeneralLedgerView';
import { FinancialStatementsView } from './components/FinancialStatementsView';
import { AgingAnalysisView, SettlementsView } from './components/AgingSettlementsView';

export type FinWorkspaceKey = 'GL' | 'STATEMENTS' | 'AGING' | 'SETTLEMENTS';

const META: Record<FinWorkspaceKey, { title: string; subtitle: string }> = {
  GL: { title: 'General Ledger & Financial Accounting', subtitle: 'Double-entry journals, Chart of Accounts, Trial Balance, P&L, Balance Sheet, Day Book & Cost Centres' },
  STATEMENTS: { title: 'Financial Statements', subtitle: '3-Tier P&L, Balance Sheet, Cash Flow, Executive Ratio Health & Columnar Comparison' },
  AGING: { title: 'AR / AP Aging Analysis', subtitle: 'Receivables & payables aging buckets, risk profiling & overdue reminders' },
  SETTLEMENTS: { title: 'Bill-by-Bill Settlements', subtitle: 'Posted multi-bill receipts, supplier payments & advance allocations' },
};

export function FinancePage({ view = 'GL' }: { view?: FinWorkspaceKey }) {
  const meta = META[view];

  return (
    <div className="erp-page-fullwidth">
      <div className="flex items-center gap-2.5">
        <ErpIcon name="ledger" size={22} tone="indigo" />
        <div>
          <h1 className="m-0 text-lg font-extrabold">{meta.title}</h1>
          <div className="text-xs erp-fg-neutral">{meta.subtitle}</div>
        </div>
      </div>

      <section className="erp-card p-4">
        {view === 'GL' ? (
          <GeneralLedgerView />
        ) : view === 'STATEMENTS' ? (
          <FinancialStatementsView />
        ) : view === 'AGING' ? (
          <AgingAnalysisView />
        ) : (
          <SettlementsView />
        )}
      </section>
    </div>
  );
}
