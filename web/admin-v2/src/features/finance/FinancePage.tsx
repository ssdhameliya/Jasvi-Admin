import { useState } from 'react';
import { ErpButton } from '../../components/erp/ErpControls';
import { WorkspaceSplitTemplate } from '../../components/templates/PageTemplates';
import { GeneralLedgerView } from './components/GeneralLedgerView';
import { FinancialStatementsView } from './components/FinancialStatementsView';
import { AgingAnalysisView, SettlementsView } from './components/AgingSettlementsView';

type FinWorkspace = 'GL' | 'STATEMENTS' | 'AGING' | 'SETTLEMENTS';

export function FinancePage() {
  const [ws, setWs] = useState<FinWorkspace>('GL');

  return (
    <WorkspaceSplitTemplate
      title="Finance, General Ledger & Statements"
      subtitle="1:1 Jasvi-Desktop GL (7 tabs), Financial Statements (5 tabs), AR/AP Aging, and Bill-by-Bill Settlements"
      icon="ledger"
      listPane={
        <div className="flex flex-col gap-1.5">
          {([
            ['GL', 'General Ledger (7 Tabs)'],
            ['STATEMENTS', 'Financial Statements (5)'],
            ['AGING', 'AR / AP Aging Analysis'],
            ['SETTLEMENTS', 'Bill-by-Bill Settlements'],
          ] as const).map(([k, lbl]) => (
            <ErpButton key={k} roleVariant={ws === k ? 'primary' : 'ghost'} size="sm" className="w-full justify-start" onClick={() => setWs(k)}>
              {lbl}
            </ErpButton>
          ))}
        </div>
      }
      editorPane={
        ws === 'GL' ? (
          <GeneralLedgerView />
        ) : ws === 'STATEMENTS' ? (
          <FinancialStatementsView />
        ) : ws === 'AGING' ? (
          <AgingAnalysisView />
        ) : (
          <SettlementsView />
        )
      }
    />
  );
}
